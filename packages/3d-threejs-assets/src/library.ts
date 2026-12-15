import { engineEvents, engineLog } from '@wawjs/3d-threejs-core';
import type { AssetFailureStatus } from './events.js';
import './events.js';
import { folderOf, resolveSource } from './sources.js';
import type { AssetDefinition, AssetKind, AssetLibraryData } from './types.js';
import { parseAssetLibrary } from './validate.js';
import type { AssetValidationIssue } from './validate.js';

const LOG = 'Assets';

export interface AddLibraryResult {
	libraryId: string;
	/** Ids that are now defined by this library. */
	added: string[];
	/** Ids that were defined by an earlier library: the new definition wins. */
	replaced: string[];
	/** Assets that cannot be used, with the reason. */
	skipped: { id: string; reason: string }[];
	/** Sources that were blocked (the asset stays defined; loading it answers `blocked-source`). */
	blockedSources: { id: string; reason: string }[];
}

export type ResolveAssetResult =
	| { ok: true; definition: AssetDefinition; url: string | undefined }
	| {
			ok: false;
			status: Extract<AssetFailureStatus, 'not-found' | 'blocked-source'>;
			reason: string;
	  };

export type LibraryLoadResult =
	| {
			status: 'loaded';
			library: AssetLibraryData;
			result: AddLibraryResult;
			warnings: AssetValidationIssue[];
	  }
	| { status: 'invalid'; errors: AssetValidationIssue[] }
	| { status: 'failed'; reason: string }
	| { status: 'cancelled' };

export interface LoadLibraryOptions {
	/** Defaults to `globalThis.fetch`. */
	fetch?: typeof fetch;
	signal?: AbortSignal;
}

interface Entry {
	definition: AssetDefinition;
	libraryId: string;
	/** The checked location, or undefined when there is no source or it is blocked. */
	url: string | undefined;
	blocked: string | undefined;
}

/** Why a definition cannot be used, or undefined when it is fine. */
function checkDefinition(asset: AssetDefinition): string | undefined {
	if (asset === null || typeof asset !== 'object') return 'it is empty';
	if (typeof asset.id !== 'string' || asset.id === '') return 'it has no id';
	if (!['model', 'material', 'texture', 'audio'].includes(asset.kind)) {
		return `unknown kind '${String(asset.kind)}'`;
	}
	const hasUri = asset.source !== undefined && asset.source.uri !== '';
	if ((asset.kind === 'texture' || asset.kind === 'audio') && !hasUri) {
		return 'a texture or sound needs a source file';
	}
	if (asset.source !== undefined && !hasUri) return 'its source has no uri';
	if (asset.kind === 'material' && asset.material === undefined)
		return 'a material needs its values';
	return undefined;
}

/**
 * The asset definitions of one or more libraries, by id. It resolves an id to its metadata and to a checked source
 * location. It loads nothing: `AssetLoader` does. Ids are unique across libraries; a later library replaces an
 * earlier definition with a warning (as in 3d-unity-assets).
 */
export class AssetLibrary {
	private readonly entries = new Map<string, Entry>();
	private readonly listeners = new Set<(ids: readonly string[]) => void>();

	/** Number of defined assets. */
	get size(): number {
		return this.entries.size;
	}

	/**
	 * Adds the assets of a library document. Relative sources are resolved against `baseUrl` (a folder path or URL),
	 * and the rules of `resolveSource` apply. Assets that cannot be used are skipped and listed in the result, the
	 * rest are added.
	 */
	add(library: AssetLibraryData, baseUrl: string | undefined): AddLibraryResult {
		const result: AddLibraryResult = {
			libraryId: library.libraryId,
			added: [],
			replaced: [],
			skipped: [],
			blockedSources: [],
		};
		const changed: string[] = [];
		for (const definition of Array.isArray(library.assets) ? library.assets : []) {
			const problem = checkDefinition(definition);
			if (problem !== undefined) {
				const id =
					typeof definition?.id === 'string' && definition.id !== ''
						? definition.id
						: '(no id)';
				result.skipped.push({ id, reason: problem });
				engineLog.warning(
					LOG,
					`Asset '${id}' in library '${library.libraryId}' is skipped: ${problem}.`,
				);
				continue;
			}
			const previous = this.entries.get(definition.id);
			if (previous) {
				result.replaced.push(definition.id);
				engineLog.warning(
					LOG,
					`Asset '${definition.id}' is defined again by library '${library.libraryId}'; the new definition wins.`,
				);
				changed.push(definition.id);
			}
			let url: string | undefined;
			let blocked: string | undefined;
			if (definition.source) {
				const resolved = resolveSource(baseUrl, definition.source.uri);
				if (resolved.ok) url = resolved.url;
				else {
					blocked = resolved.reason;
					result.blockedSources.push({ id: definition.id, reason: resolved.reason });
					engineLog.warning(
						LOG,
						`Asset '${definition.id}': source '${definition.source.uri}' is blocked (${resolved.reason}).`,
					);
				}
			}
			this.entries.set(definition.id, {
				definition,
				libraryId: library.libraryId,
				url,
				blocked,
			});
			result.added.push(definition.id);
		}
		engineLog.debug(LOG, `Library '${library.libraryId}': ${result.added.length} assets.`);
		engineEvents.publish('assets:library-added', {
			libraryId: library.libraryId,
			added: result.added.length,
			skipped: result.skipped.length,
		});
		if (changed.length > 0) this.notify(changed);
		return result;
	}

	/**
	 * Reads a library file from a URL (its sources are relative to the URL's folder) and adds it. Always answers:
	 * `loaded`, `invalid` (the document breaks the schema), `failed` (network or HTTP) or `cancelled`.
	 */
	async addFromUrl(url: string, options: LoadLibraryOptions = {}): Promise<LibraryLoadResult> {
		const doFetch = options.fetch ?? globalThis.fetch?.bind(globalThis);
		if (!doFetch) return { status: 'failed', reason: 'there is no fetch function' };
		let text: string;
		// After a redirect the library lives at the final URL, and its sources are relative to that folder.
		let location = url;
		try {
			const init: RequestInit = options.signal ? { signal: options.signal } : {};
			const response = await doFetch(url, init);
			if (!response.ok) return { status: 'failed', reason: `HTTP ${response.status}` };
			text = await response.text();
			if (response.url) location = response.url;
		} catch (error) {
			if (options.signal?.aborted) return { status: 'cancelled' };
			return {
				status: 'failed',
				reason: error instanceof Error ? error.message : String(error),
			};
		}
		if (options.signal?.aborted) return { status: 'cancelled' };
		const parsed = parseAssetLibrary(text);
		if (!parsed.ok) {
			engineLog.warning(
				LOG,
				`Library ${url} is not valid: ${parsed.errors[0]?.message ?? 'unknown error'}.`,
			);
			return { status: 'invalid', errors: parsed.errors };
		}
		const result = this.add(parsed.library, folderOf(location));
		return { status: 'loaded', library: parsed.library, result, warnings: parsed.warnings };
	}

	has(id: string): boolean {
		return this.entries.has(id);
	}

	get(id: string): AssetDefinition | undefined {
		return this.entries.get(id)?.definition;
	}

	/** Every defined id, in the order added. */
	ids(kind?: AssetKind): string[] {
		const ids: string[] = [];
		for (const [id, entry] of this.entries) {
			if (kind === undefined || entry.definition.kind === kind) ids.push(id);
		}
		return ids;
	}

	/** The id of the library that defines `id`. */
	libraryOf(id: string): string | undefined {
		return this.entries.get(id)?.libraryId;
	}

	/**
	 * Resolves an id to its definition and the checked location of its file. `not-found` for an unknown id,
	 * `blocked-source` when the source breaks the rules. A model with only a placeholder resolves with `url: undefined`.
	 */
	resolve(id: string): ResolveAssetResult {
		const entry = this.entries.get(id);
		if (!entry)
			return {
				ok: false,
				status: 'not-found',
				reason: `asset '${id}' is not in any library`,
			};
		if (entry.blocked !== undefined) {
			return { ok: false, status: 'blocked-source', reason: entry.blocked };
		}
		return { ok: true, definition: entry.definition, url: entry.url };
	}

	/** Calls `handler` with the ids whose definition was replaced or removed. Returns the unsubscribe function. */
	onChange(handler: (ids: readonly string[]) => void): () => void {
		this.listeners.add(handler);
		return () => {
			this.listeners.delete(handler);
		};
	}

	/** Removes every asset of one library. Returns the removed ids. */
	removeLibrary(libraryId: string): string[] {
		const removed: string[] = [];
		for (const [id, entry] of this.entries) {
			if (entry.libraryId === libraryId) removed.push(id);
		}
		for (const id of removed) this.entries.delete(id);
		if (removed.length > 0) this.notify(removed);
		return removed;
	}

	clear(): void {
		const ids = [...this.entries.keys()];
		this.entries.clear();
		if (ids.length > 0) this.notify(ids);
	}

	private notify(ids: readonly string[]): void {
		for (const listener of [...this.listeners]) {
			try {
				listener(ids);
			} catch (error) {
				engineLog.error(LOG, `A library change subscriber threw: ${String(error)}`);
			}
		}
	}
}
