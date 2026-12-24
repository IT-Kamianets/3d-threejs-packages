import { engineEvents, engineLog } from '@wawjs/3d-threejs-core';
import {
	Group,
	LoadingManager,
	Material,
	MeshStandardMaterial,
	Object3D,
	SRGBColorSpace,
	Texture,
	TextureLoader,
} from 'three';
import type { AnimationClip, BufferGeometry, Mesh, SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneWithSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import './events.js';
import type { AssetFailureStatus } from './events.js';
import { AssetLibrary } from './library.js';
import { buildPlaceholder, toThreeColor } from './placeholder.js';
import { folderOf } from './sources.js';
import type { AssetDefinition } from './types.js';

const LOG = 'Assets';

/** The part of `THREE.TextureLoader` that is used. Replace it to load textures another way (or in a test). */
export interface TextureLoaderLike {
	load(
		url: string,
		onLoad: (texture: Texture) => void,
		onProgress?: undefined,
		onError?: (error: unknown) => void,
	): unknown;
}

/** The part of `GLTFLoader` that is used. Give your own instance to set up Draco, KTX2 or Meshopt decoders. */
export interface GltfLoaderLike {
	parse(
		data: ArrayBuffer | string,
		path: string,
		onLoad: (gltf: GLTF) => void,
		onError?: (error: unknown) => void,
	): void;
}

export interface AssetLoaderOptions {
	/** The definitions to load from. Default: a new empty library, available as `loader.library`. */
	library?: AssetLibrary;
	/** Used for models. Default `globalThis.fetch`. */
	fetch?: typeof fetch;
	/** How long a load may take, in milliseconds. Default 30000. 0 means no limit. */
	timeoutMs?: number;
	/**
	 * Your own glTF loader, for example one with `setDRACOLoader`, `setKTX2Loader` or `setMeshoptDecoder` called.
	 * Draco, KTX2 and Meshopt are not dependencies of this package. Default: a `GLTFLoader` that refuses nested
	 * files outside the model's folder (see AI.md).
	 */
	gltfLoader?: GltfLoaderLike;
	/** Called once with the default `GLTFLoader` this package makes, to set up decoders on it. */
	configureGltfLoader?: (loader: GLTFLoader) => void;
	/** Default: `new THREE.TextureLoader()`. */
	textureLoader?: TextureLoaderLike;
	/** Free a model once its last placed instance is released. Default true. */
	unloadWhenUnused?: boolean;
	/** Where `assets:*` events go. Default `engineEvents`. */
	events?: Pick<typeof engineEvents, 'publish'>;
}

export interface LoadOptions {
	/** Aborting answers this call with `cancelled`. Other callers waiting for the same asset are not affected. */
	signal?: AbortSignal;
	/** Overrides the loader's `timeoutMs` for a load this call starts. */
	timeoutMs?: number;
}

interface LoadedBase {
	status: 'loaded';
	id: string;
	/** True when the asset was already in the cache. */
	cached: boolean;
	/** The location it was read from; absent for a material made from values and a placeholder-only model. */
	url?: string;
}

/**
 * A loaded asset. The values are owned by the loader and shared: read them, do not change or dispose them. A model
 * value is the prototype: place a model with `acquire`, which clones it.
 */
export type LoadedAsset =
	| (LoadedBase & { kind: 'model'; value: Object3D; animations: readonly AnimationClip[] })
	| (LoadedBase & { kind: 'texture'; value: Texture })
	| (LoadedBase & { kind: 'material'; value: Material });

export interface LoadFailure {
	status: AssetFailureStatus;
	id: string;
	reason: string;
	error?: unknown;
}

/** Every load answers with one of these; it never hangs and never throws. */
export type LoadResult = LoadedAsset | LoadFailure;

/** One placed use of a model. Give it back with `AssetLoader.release`. */
export interface AssetHandle {
	readonly id: string;
	/** The clone to add to the scene. */
	readonly object: Object3D;
	/** The animation clips of the glTF file (shared, not cloned). */
	readonly animations: readonly AnimationClip[];
	/** True when `object` is a placeholder or a missing-asset stand-in, not the model. */
	readonly placeholder: boolean;
	readonly released: boolean;
}

export type AcquireResult = { status: 'loaded'; id: string; handle: AssetHandle } | LoadFailure;

interface CacheEntry {
	kind: 'model' | 'texture' | 'material';
	value: Object3D | Texture | Material;
	animations: readonly AnimationClip[];
	url: string | undefined;
}

type Outcome = { entry: CacheEntry } | LoadFailure;

interface Inflight {
	promise: Promise<Outcome>;
	controller: AbortController;
	waiters: number;
	reason: 'cancelled' | 'timeout' | 'replaced' | 'unloaded' | 'disposed';
}

class HandleImpl implements AssetHandle {
	released = false;
	constructor(
		readonly id: string,
		readonly object: Object3D,
		readonly animations: readonly AnimationClip[],
		readonly placeholder: boolean,
	) {}
}

const failure = (
	id: string,
	status: AssetFailureStatus,
	reason: string,
	error?: unknown,
): LoadFailure => (error === undefined ? { status, id, reason } : { status, id, reason, error });

const messageOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

// Does a nested file of a glTF (a .bin, an image) stay inside the model's folder, or is it embedded or https?
function isAllowedNestedUrl(url: string, folder: string): boolean {
	if (url.startsWith('data:') || url.startsWith('blob:')) return true;
	if (/^https:\/\//i.test(url)) return !hasParentSegment(url);
	return url.startsWith(folder) && !hasParentSegment(url.slice(folder.length));
}

function hasParentSegment(path: string): boolean {
	const clean = path.replace(/[?#].*$/, '');
	return clean.split(/[\\/]/).some(part => {
		try {
			return decodeURIComponent(part) === '..';
		} catch {
			return true;
		}
	});
}

interface Resources {
	geometries: Set<BufferGeometry>;
	materials: Set<Material>;
	textures: Set<Texture>;
	skeletons: Set<{ dispose(): void }>;
}

function collectResources(root: Object3D): Resources {
	const found: Resources = {
		geometries: new Set(),
		materials: new Set(),
		textures: new Set(),
		skeletons: new Set(),
	};
	root.traverse(object => {
		const mesh = object as Partial<Mesh> & Partial<SkinnedMesh>;
		if (mesh.geometry) found.geometries.add(mesh.geometry);
		if (mesh.skeleton) found.skeletons.add(mesh.skeleton);
		const materials = Array.isArray(mesh.material)
			? mesh.material
			: mesh.material
				? [mesh.material]
				: [];
		for (const material of materials) {
			found.materials.add(material);
			for (const value of Object.values(material)) {
				if (value instanceof Texture) found.textures.add(value);
			}
		}
	});
	return found;
}

/**
 * Loads the assets of an `AssetLibrary` into three.js objects.
 *
 * - `load(id)`: a model (glTF/GLB, the prototype), a texture or a material. Always answers with a result.
 * - `acquire(id)` / `release(handle)`: placed models with reference counting. A model's geometries, materials and
 *   textures are disposed when the last handle goes away.
 *
 * Source rules are enforced by the library (inside the library base path, or https). Requests for the same asset are
 * merged while loading and cached afterwards.
 */
export class AssetLoader {
	readonly library: AssetLibrary;
	/** Free a model once its last placed instance is released. */
	unloadWhenUnused: boolean;
	/** Default time limit of a load in milliseconds; 0 for none. */
	timeoutMs: number;

	private readonly fetchFn: typeof fetch | undefined;
	private readonly events: Pick<typeof engineEvents, 'publish'>;
	private readonly options: AssetLoaderOptions;
	private readonly cache = new Map<string, CacheEntry>();
	private readonly inflight = new Map<string, Inflight>();
	private readonly handles = new Map<string, Set<HandleImpl>>();
	private readonly byObject = new WeakMap<Object3D, HandleImpl>();
	private readonly pending = new Map<string, number>();
	// Materials and textures that are assets of their own: shared by many models, freed only by `unload(id)`.
	private readonly shared = new Set<unknown>();
	private readonly stopWatching: () => void;
	private textureLoader: TextureLoaderLike | undefined;
	private disposed = false;

	constructor(options: AssetLoaderOptions = {}) {
		this.options = options;
		this.library = options.library ?? new AssetLibrary();
		this.fetchFn = options.fetch;
		this.timeoutMs = options.timeoutMs ?? 30000;
		this.unloadWhenUnused = options.unloadWhenUnused ?? true;
		this.events = options.events ?? engineEvents;
		this.stopWatching = this.library.onChange(ids => {
			// What was loaded for an old definition is not this asset any more.
			for (const id of ids) this.unload(id, 'replaced');
		});
	}

	// ---- Loading ----

	/** True when `id` is in the cache. */
	isLoaded(id: string): boolean {
		return this.cache.has(id);
	}

	/** How many placed instances of a model are alive (handles from `acquire` that are not released). */
	referenceCount(id: string): number {
		return this.handles.get(id)?.size ?? 0;
	}

	/**
	 * Loads an asset by id. A model gives its prototype (use `acquire` to place it), a texture gives a `Texture`, a
	 * material is built from the library values. Audio is not loaded here (use `library.resolve(id).url`).
	 * Answers `loaded`, `not-found`, `blocked-source`, `failed` (also on timeout) or `cancelled`.
	 */
	async load(id: string, options: LoadOptions = {}): Promise<LoadResult> {
		try {
			return await this.loadInner(id, options);
		} catch (error) {
			// Not expected: every step below answers. Kept so the promise can never reject.
			engineLog.error(LOG, `Loading '${id}' threw: ${messageOf(error)}`);
			return this.fail(id, 'failed', messageOf(error), error);
		}
	}

	private async loadInner(id: string, options: LoadOptions): Promise<LoadResult> {
		if (this.disposed) return failure(id, 'failed', 'the asset loader is disposed');
		if (options.signal?.aborted) return failure(id, 'cancelled', 'the request was cancelled');
		const cached = this.cache.get(id);
		if (cached) return this.toLoaded(id, cached, true);

		const resolved = this.library.resolve(id);
		if (!resolved.ok) return this.fail(id, resolved.status, resolved.reason);

		let inflight = this.inflight.get(id);
		if (!inflight) inflight = this.start(id, resolved.definition, resolved.url, options);
		const shared = inflight;
		shared.waiters++;

		const outcome = await new Promise<Outcome | 'aborted'>(resolve => {
			const signal = options.signal;
			const onAbort = (): void => {
				shared.waiters--;
				if (shared.waiters === 0) {
					// Nobody wants it any more: stop the work and let a later call start fresh.
					if (this.inflight.get(id) === shared) this.inflight.delete(id);
					shared.reason = 'cancelled';
					shared.controller.abort();
				}
				resolve('aborted');
			};
			signal?.addEventListener('abort', onAbort, { once: true });
			void shared.promise.then(result => {
				signal?.removeEventListener('abort', onAbort);
				resolve(result);
			});
		});

		if (outcome === 'aborted') return failure(id, 'cancelled', 'the request was cancelled');
		if ('entry' in outcome) return this.toLoaded(id, outcome.entry, false);
		return outcome;
	}

	private toLoaded(id: string, entry: CacheEntry, cached: boolean): LoadedAsset {
		const base = {
			status: 'loaded' as const,
			id,
			cached,
			...(entry.url ? { url: entry.url } : {}),
		};
		if (entry.kind === 'model') {
			return {
				...base,
				kind: 'model',
				value: entry.value as Object3D,
				animations: entry.animations,
			};
		}
		if (entry.kind === 'texture')
			return { ...base, kind: 'texture', value: entry.value as Texture };
		return { ...base, kind: 'material', value: entry.value as Material };
	}

	private fail(
		id: string,
		status: AssetFailureStatus,
		reason: string,
		error?: unknown,
	): LoadFailure {
		return this.report(failure(id, status, reason, error));
	}

	// Logs a failure and tells the subscribers, once per failed request.
	private report(result: LoadFailure): LoadFailure {
		engineLog.warning(
			LOG,
			`Asset '${result.id}' did not load (${result.status}): ${result.reason}`,
		);
		this.events.publish('assets:failed', {
			id: result.id,
			status: result.status,
			reason: result.reason,
		});
		return result;
	}

	private start(
		id: string,
		definition: AssetDefinition,
		url: string | undefined,
		options: LoadOptions,
	): Inflight {
		const controller = new AbortController();
		// Assigned below; the callbacks only read it after the work has started.
		let inflight!: Inflight;
		const limit = options.timeoutMs ?? this.timeoutMs;
		const timer =
			limit > 0
				? setTimeout(() => {
						inflight.reason = 'timeout';
						controller.abort();
					}, limit)
				: undefined;
		// The work may not watch the signal everywhere (a glTF parse does not), so it is raced with the abort: a
		// timeout or a cancel always answers.
		const work = this.run(id, definition, url, controller.signal);
		const abortedFirst = new Promise<'aborted'>(resolve => {
			controller.signal.addEventListener('abort', () => resolve('aborted'), { once: true });
		});
		const promise = Promise.race([work, abortedFirst])
			.then(outcome => {
				if (outcome === 'aborted') {
					// What the work makes after it was given up is freed.
					void work.then(
						late => {
							if ('entry' in late) this.disposeEntry(id, late.entry);
						},
						() => undefined,
					);
					return this.abortOutcome(id, inflight, limit);
				}
				if ('entry' in outcome) {
					if (this.disposed) {
						this.disposeEntry(id, outcome.entry);
						return this.abortOutcome(id, inflight, limit);
					}
					this.cache.set(id, outcome.entry);
					if (outcome.entry.kind !== 'model') this.shared.add(outcome.entry.value);
					engineLog.debug(LOG, `Loaded '${id}'.`);
					this.events.publish('assets:loaded', {
						id,
						kind: outcome.entry.kind,
						...(outcome.entry.url ? { url: outcome.entry.url } : {}),
					});
					return outcome;
				}
				return outcome.status === 'cancelled'
					? this.abortOutcome(id, inflight, limit)
					: this.report(outcome);
			})
			.catch(error => this.fail(id, 'failed', messageOf(error), error))
			.finally(() => {
				if (timer !== undefined) clearTimeout(timer);
				if (this.inflight.get(id) === inflight) this.inflight.delete(id);
			});
		inflight = { promise, controller, waiters: 0, reason: 'cancelled' };
		this.inflight.set(id, inflight);
		return inflight;
	}

	private abortOutcome(id: string, inflight: Inflight, limit: number): LoadFailure {
		if (inflight.reason === 'timeout')
			return this.fail(id, 'failed', `timed out after ${limit} ms`);
		const reason =
			inflight.reason === 'cancelled'
				? 'the request was cancelled'
				: `the load was stopped: ${inflight.reason}`;
		return this.report(failure(id, 'cancelled', reason));
	}

	// ---- Reading files ----

	private async run(
		id: string,
		definition: AssetDefinition,
		url: string | undefined,
		signal: AbortSignal,
	): Promise<Outcome> {
		try {
			switch (definition.kind) {
				case 'model':
					return await this.runModel(id, definition, url, signal);
				case 'texture':
					return await this.runTexture(id, definition, url, signal);
				case 'material':
					return await this.runMaterial(id, definition, signal);
				default:
					return failure(
						id,
						'failed',
						'audio assets are not loaded by this package: use library.resolve(id).url',
					);
			}
		} catch (error) {
			if (signal.aborted) return failure(id, 'cancelled', 'the request was cancelled');
			return failure(id, 'failed', messageOf(error), error);
		}
	}

	private async runModel(
		id: string,
		definition: AssetDefinition,
		url: string | undefined,
		signal: AbortSignal,
	): Promise<Outcome> {
		if (url === undefined) {
			// A model that is not made yet: only its placeholder (or a missing stand-in), nothing to fetch.
			const root = new Group();
			root.name = id;
			root.add(buildPlaceholder(definition, definition.placeholder === undefined));
			return { entry: { kind: 'model', value: root, animations: [], url: undefined } };
		}
		const format = definition.source?.format;
		if (format !== 'glb' && format !== 'gltf') {
			return failure(
				id,
				'failed',
				`a model needs a glb or gltf source, not '${String(format)}'`,
			);
		}
		const doFetch = this.fetchFn ?? globalThis.fetch?.bind(globalThis);
		if (!doFetch) return failure(id, 'failed', 'there is no fetch function');

		const response = await doFetch(url, { signal });
		if (!response.ok) return failure(id, 'failed', `HTTP ${response.status} for ${url}`);
		const data = format === 'glb' ? await response.arrayBuffer() : await response.text();
		if (signal.aborted) return failure(id, 'cancelled', 'the request was cancelled');

		// After a redirect the model lives at the final URL, and its buffers and images are relative to that folder.
		const folder = folderOf(response.url || url);
		const gltf = await new Promise<GLTF>((resolve, reject) => {
			this.makeGltfLoader(folder).parse(data, folder, resolve, reject);
		});
		const root = gltf.scene;
		const entry: CacheEntry = { kind: 'model', value: root, animations: gltf.animations, url };

		if (definition.materials && definition.materials.length > 0) {
			await this.applyMaterials(root, definition.materials, signal);
		}
		return { entry };
	}

	private makeGltfLoader(folder: string): GltfLoaderLike {
		if (this.options.gltfLoader) return this.options.gltfLoader;
		// Nested files (buffers, images) of a glTF are read through the manager: keep them inside the model's folder,
		// or https, or embedded. A blocked URL cannot load, so the model answers `failed`.
		const manager = new LoadingManager();
		manager.setURLModifier(nested =>
			isAllowedNestedUrl(nested, folder)
				? nested
				: 'about:blank#blocked-by-3d-threejs-assets',
		);
		const loader = new GLTFLoader(manager);
		this.options.configureGltfLoader?.(loader);
		return loader;
	}

	// Replaces the model's own materials with material assets, per mesh slot, in order.
	private async applyMaterials(
		root: Object3D,
		ids: readonly string[],
		signal: AbortSignal,
	): Promise<void> {
		const replacements: (Material | undefined)[] = [];
		for (const materialId of ids) {
			const result = await this.load(materialId, { signal });
			if (result.status === 'loaded' && result.kind === 'material')
				replacements.push(result.value);
			else {
				replacements.push(undefined);
				engineLog.warning(
					LOG,
					`Material '${materialId}' is not available; the model keeps its own.`,
				);
			}
		}
		const replaced = new Set<Material>();
		root.traverse(object => {
			const mesh = object as Partial<Mesh>;
			if (!mesh.material) return;
			if (Array.isArray(mesh.material)) {
				const slots = mesh.material.slice();
				slots.forEach((current, slot) => {
					const next = replacements[slot];
					if (next) {
						replaced.add(current);
						slots[slot] = next;
					}
				});
				mesh.material = slots;
			} else {
				const next = replacements[0];
				if (next) {
					replaced.add(mesh.material);
					mesh.material = next;
				}
			}
		});
		for (const material of replaced) material.dispose();
	}

	private async runTexture(
		id: string,
		definition: AssetDefinition,
		url: string | undefined,
		signal: AbortSignal,
	): Promise<Outcome> {
		if (url === undefined) return failure(id, 'failed', 'a texture needs a source file');
		const format = definition.source?.format;
		if (format !== 'png' && format !== 'jpg') {
			return failure(
				id,
				'failed',
				`a texture needs a png or jpg source, not '${String(format)}'`,
			);
		}
		const loader = (this.textureLoader ??= this.options.textureLoader ?? new TextureLoader());
		const texture = await new Promise<Texture>((resolve, reject) => {
			let settled = false;
			signal.addEventListener(
				'abort',
				() => {
					settled = true;
					reject(new Error('aborted'));
				},
				{ once: true },
			);
			loader.load(
				url,
				loaded => {
					// A texture that arrives after the request was given up is freed at once.
					if (settled) loaded.dispose();
					else {
						settled = true;
						resolve(loaded);
					}
				},
				undefined,
				error => {
					if (!settled) {
						settled = true;
						reject(
							error instanceof Error
								? error
								: new Error(`could not read the image ${url}`),
						);
					}
				},
			);
		});
		texture.colorSpace = SRGBColorSpace;
		texture.name = definition.name ?? id;
		return { entry: { kind: 'texture', value: texture, animations: [], url } };
	}

	private async runMaterial(
		id: string,
		definition: AssetDefinition,
		signal: AbortSignal,
	): Promise<Outcome> {
		const values = definition.material;
		if (!values) return failure(id, 'failed', 'a material needs its values');
		const material = new MeshStandardMaterial({
			name: definition.name ?? id,
			metalness: values.metallic ?? 0,
			roughness: values.roughness ?? 0.5,
		});
		if (values.baseColor) {
			material.color = toThreeColor(values.baseColor);
			if (values.transparent) {
				material.transparent = true;
				material.opacity = values.baseColor.a ?? 1;
			}
		} else if (values.transparent) {
			material.transparent = true;
		}
		if (values.emission) material.emissive = toThreeColor(values.emission);
		if (values.baseColorTexture) {
			const texture = await this.load(values.baseColorTexture, { signal });
			if (texture.status === 'loaded' && texture.kind === 'texture')
				material.map = texture.value;
			else if (signal.aborted) {
				material.dispose();
				return failure(id, 'cancelled', 'the request was cancelled');
			} else {
				engineLog.warning(
					LOG,
					`Material '${id}': texture '${values.baseColorTexture}' is not available, so it has no texture.`,
				);
			}
		}
		return { entry: { kind: 'material', value: material, animations: [], url: undefined } };
	}

	// ---- Placing models ----

	/**
	 * Loads a model and gives a clone of it to place in the scene. Every handle counts as one reference: give it
	 * back with `release`. The clone shares geometries, materials and textures with the prototype and the other
	 * clones, so they are disposed only when the last reference is released. Answers like `load`; an id that is
	 * not a model answers `failed`.
	 */
	async acquire(id: string, options: LoadOptions = {}): Promise<AcquireResult> {
		// Count it before waiting, so a release of another handle cannot free the model under this call.
		this.pending.set(id, (this.pending.get(id) ?? 0) + 1);
		let result: LoadResult;
		try {
			result = await this.load(id, options);
		} finally {
			const left = (this.pending.get(id) ?? 1) - 1;
			if (left > 0) this.pending.set(id, left);
			else this.pending.delete(id);
		}
		if (result.status !== 'loaded') {
			this.freeIfUnused(id);
			return result;
		}
		if (result.kind !== 'model') {
			return this.fail(
				id,
				'failed',
				`asset '${id}' is a ${result.kind}, only models can be acquired`,
			);
		}
		const entry = this.cache.get(id);
		if (!entry || entry.value !== result.value) {
			return failure(id, 'cancelled', 'the asset was unloaded while it was acquired');
		}
		const object = cloneWithSkeleton(result.value);
		const handle = new HandleImpl(id, object, result.animations, false);
		this.track(handle);
		return { status: 'loaded', id, handle };
	}

	/**
	 * A handle that shows the placeholder of `id`, or a magenta stand-in when the asset is unknown or has none. Never
	 * fails. Use it while a model loads or when it cannot: `release` disposes it.
	 */
	acquirePlaceholder(id: string): AssetHandle {
		const definition = this.library.get(id);
		const object = buildPlaceholder(definition, definition?.placeholder === undefined);
		const handle = new HandleImpl(id, object, [], true);
		this.byObject.set(object, handle);
		this.track(handle, false);
		return handle;
	}

	private track(handle: HandleImpl, counted = true): void {
		this.byObject.set(handle.object, handle);
		if (!counted) return;
		let set = this.handles.get(handle.id);
		if (!set) this.handles.set(handle.id, (set = new Set()));
		set.add(handle);
	}

	/**
	 * Gives back a handle (or the object of one). Removes the object from its parent. When it was the last reference
	 * of its model, the model's geometries, materials and textures are disposed and the model leaves the cache (if
	 * `unloadWhenUnused`). Returns false when it was not a live handle of this loader (already released, for one).
	 */
	release(target: AssetHandle | Object3D): boolean {
		const handle =
			target instanceof Object3D ? this.byObject.get(target) : (target as HandleImpl);
		if (!(handle instanceof HandleImpl) || handle.released) return false;
		handle.released = true;
		handle.object.removeFromParent();
		this.byObject.delete(handle.object);
		if (handle.placeholder) {
			this.disposeResources(handle.object);
			return true;
		}
		// The clone's own skeletons (bone textures) are not shared with the prototype.
		for (const skeleton of collectResources(handle.object).skeletons) skeleton.dispose();
		const set = this.handles.get(handle.id);
		set?.delete(handle);
		if (set && set.size === 0) this.handles.delete(handle.id);
		this.freeIfUnused(handle.id);
		return true;
	}

	private freeIfUnused(id: string): void {
		if (!this.unloadWhenUnused) return;
		if (this.handles.has(id) || this.pending.has(id)) return;
		const entry = this.cache.get(id);
		// Only models are freed by use: textures and materials stay until `unload`.
		if (entry?.kind === 'model') this.unload(id, 'unloaded');
	}

	// ---- Unloading ----

	/**
	 * Frees an asset now: stops its load, disposes what the cache holds and forgets it. A model's live handles stay
	 * usable as objects but no longer count (the clones share the disposed resources: release them too). Returns true
	 * when something was freed.
	 */
	unload(id: string, reason: 'unloaded' | 'replaced' = 'unloaded'): boolean {
		const inflight = this.inflight.get(id);
		let changed = false;
		if (inflight) {
			this.inflight.delete(id);
			inflight.reason = reason;
			inflight.controller.abort();
			changed = true;
		}
		const entry = this.cache.get(id);
		if (entry) {
			this.cache.delete(id);
			this.shared.delete(entry.value);
			this.disposeEntry(id, entry);
			this.handles.delete(id);
			changed = true;
		}
		if (changed) this.events.publish('assets:unloaded', { id });
		return changed;
	}

	/** Frees every asset. */
	unloadAll(): void {
		for (const id of new Set([...this.cache.keys(), ...this.inflight.keys()])) this.unload(id);
	}

	/** Frees everything, stops every load and stops listening to the library. The loader answers `failed` after. */
	dispose(): void {
		if (this.disposed) return;
		this.unloadAll();
		this.disposed = true;
		this.stopWatching();
	}

	private disposeEntry(id: string, entry: CacheEntry): void {
		if (entry.kind === 'model') this.disposeResources(entry.value as Object3D);
		else (entry.value as Texture | Material).dispose();
		engineLog.debug(LOG, `Freed '${id}'.`);
	}

	// Disposes the geometries, materials and textures under `root`, except those that are assets of their own.
	private disposeResources(root: Object3D): void {
		const found = collectResources(root);
		for (const geometry of found.geometries) geometry.dispose();
		for (const material of found.materials) if (!this.shared.has(material)) material.dispose();
		for (const texture of found.textures) if (!this.shared.has(texture)) texture.dispose();
		for (const skeleton of found.skeletons) skeleton.dispose();
	}
}
