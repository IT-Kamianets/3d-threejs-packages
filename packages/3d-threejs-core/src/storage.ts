import { createServiceKey, engineServices } from './services.js';
import { engineLog } from './log.js';

/**
 * Where a player's own settings are kept on this device: key bindings, volumes, sensitivity. Keys are namespaced
 * by package, for example `'input.bindings'` or `'audio.volume.music'`. Not for progress shared between devices.
 *
 * The API is synchronous, as the Unity `IEngineStorage` is: `localStorage` is synchronous too. Storage that has
 * to wait for a network (a cloud save) belongs in `@wawjs/3d-threejs-save`, not behind this interface.
 */
export interface StorageAdapter {
	hasKey(key: string): boolean;
	getString(key: string, fallback?: string): string | undefined;
	setString(key: string, value: string): void;
	/** A number; JavaScript has no separate float and int. A stored value that is not a number gives the fallback. */
	getNumber(key: string, fallback?: number): number;
	setNumber(key: string, value: number): void;
	delete(key: string): void;
	/** Writes pending changes. The adapters here write at once, so it does nothing; a buffered adapter flushes. */
	save(): void;
}

/** Reads a boolean saved with {@link setBoolean}. */
export const getBoolean = (storage: StorageAdapter, key: string, fallback = false): boolean =>
	storage.getNumber(key, fallback ? 1 : 0) !== 0;

export const setBoolean = (storage: StorageAdapter, key: string, value: boolean): void =>
	storage.setNumber(key, value ? 1 : 0);

/** Reads a value saved with {@link setJson}. A missing or unreadable value gives the fallback. */
export const getJson = <T>(storage: StorageAdapter, key: string, fallback: T): T => {
	const text = storage.getString(key);

	if (!text) return fallback;

	try {
		return JSON.parse(text) as T;
	} catch {
		return fallback;
	}
};

/** Saves any JSON-serializable value as text. */
export const setJson = (storage: StorageAdapter, key: string, value: unknown): void =>
	storage.setString(key, JSON.stringify(value));

const toNumber = (text: string | undefined, fallback: number): number => {
	if (text === undefined || text.trim() === '') return fallback;

	const value = Number(text);

	return Number.isNaN(value) ? fallback : value;
};

/** Settings kept in memory: lost on reload. The default where there is no `localStorage`, and the test double. */
export class MemoryStorage implements StorageAdapter {
	protected readonly values = new Map<string, string>();

	hasKey(key: string): boolean {
		return this.values.has(key);
	}

	getString(key: string, fallback?: string): string | undefined {
		return this.values.get(key) ?? fallback;
	}

	setString(key: string, value: string): void {
		this.values.set(key, value);
	}

	getNumber(key: string, fallback = 0): number {
		return toNumber(this.values.get(key), fallback);
	}

	setNumber(key: string, value: number): void {
		this.values.set(key, String(value));
	}

	delete(key: string): void {
		this.values.delete(key);
	}

	save(): void {}
}

/** The part of the DOM `Storage` that {@link LocalStorageAdapter} uses; any object with these works (tests, `sessionStorage`). */
export interface StorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

export interface LocalStorageOptions {
	/** Put before every key, so several games on one origin do not collide. Default: none. */
	prefix?: string;
	/** The backing store. Default: `globalThis.localStorage`. */
	storage?: StorageLike;
}

/** The browser's `localStorage`, or undefined when there is none (Node, a worker) or access is blocked. */
export const getLocalStorage = (): StorageLike | undefined => {
	try {
		// Node 25+ has an experimental getter that prints a warning on access: only browsers (a window) are asked.
		const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

		if (typeof window === 'undefined' && descriptor?.get) return undefined;

		const storage = (globalThis as { localStorage?: StorageLike }).localStorage;

		if (!storage) return undefined;

		// Safari private mode and blocked cookies throw on write, not on access: probe once.
		const probe = '__3d-threejs-core-probe__';

		storage.setItem(probe, '1');
		storage.removeItem(probe);

		return storage;
	} catch {
		return undefined;
	}
};

/**
 * Settings kept in `localStorage`. Be honest about what the web does: writes can fail (a full quota, private
 * mode). A failed write is logged as a warning and the value is kept in memory for this session, so the game keeps
 * working but the value is lost on reload. Reads that throw give the fallback.
 */
export class LocalStorageAdapter implements StorageAdapter {
	private readonly prefix: string;
	private readonly store: StorageLike;
	// Values whose write failed, so they still read back; and keys deleted although removal failed.
	private readonly session = new Map<string, string | null>();

	constructor(options: LocalStorageOptions = {}) {
		const store = options.storage ?? getLocalStorage();

		if (!store) {
			throw new Error(
				'localStorage is not available here. Use MemoryStorage, or createDefaultStorage() to choose automatically.',
			);
		}

		this.store = store;
		this.prefix = options.prefix ?? '';
	}

	hasKey(key: string): boolean {
		return this.read(key) !== undefined;
	}

	getString(key: string, fallback?: string): string | undefined {
		return this.read(key) ?? fallback;
	}

	setString(key: string, value: string): void {
		const name = this.prefix + key;

		try {
			this.store.setItem(name, value);
			this.session.delete(name);
		} catch (error) {
			this.session.set(name, value);
			engineLog.warning(
				'Storage',
				`Could not write "${name}" to localStorage; it is kept in memory for this session.`,
				error,
			);
		}
	}

	getNumber(key: string, fallback = 0): number {
		return toNumber(this.read(key), fallback);
	}

	setNumber(key: string, value: number): void {
		this.setString(key, String(value));
	}

	delete(key: string): void {
		const name = this.prefix + key;

		try {
			this.store.removeItem(name);
			this.session.delete(name);
		} catch (error) {
			this.session.set(name, null);
			engineLog.warning('Storage', `Could not remove "${name}" from localStorage.`, error);
		}
	}

	save(): void {}

	private read(key: string): string | undefined {
		const name = this.prefix + key;

		if (this.session.has(name)) return this.session.get(name) ?? undefined;

		try {
			return this.store.getItem(name) ?? undefined;
		} catch {
			return undefined;
		}
	}
}

/** `LocalStorageAdapter` when `localStorage` works, otherwise `MemoryStorage`. */
export const createDefaultStorage = (options: { prefix?: string } = {}): StorageAdapter => {
	const store = getLocalStorage();

	return store ? new LocalStorageAdapter({ ...options, storage: store }) : new MemoryStorage();
};

/** The key a game registers its own storage under (a cloud storage, a test double). */
export const storageKey = createServiceKey<StorageAdapter>('storage');

let fallback: StorageAdapter | undefined;

/**
 * The storage packages use: the one registered under {@link storageKey}, otherwise a default made on first use
 * ({@link createDefaultStorage}) and kept.
 */
export const engineStorage = (): StorageAdapter =>
	engineServices.tryGet(storageKey) ?? (fallback ??= createDefaultStorage());

/** Forgets the default storage, so the next {@link engineStorage} call makes a new one. Used by {@link resetEngine}. */
export const resetDefaultStorage = (): void => {
	fallback = undefined;
};
