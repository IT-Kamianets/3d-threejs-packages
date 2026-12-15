import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	LocalStorageAdapter,
	MemoryStorage,
	createDefaultStorage,
	engineStorage,
	getBoolean,
	getJson,
	getLocalStorage,
	setBoolean,
	setJson,
	storageKey,
	type StorageAdapter,
	type StorageLike,
} from './storage.js';
import { engineLog } from './log.js';
import { engineServices } from './services.js';
import { resetEngine } from './reset.js';

class FakeStorage implements StorageLike {
	readonly data = new Map<string, string>();
	failWrites = false;

	getItem(key: string): string | null {
		return this.data.get(key) ?? null;
	}

	setItem(key: string, value: string): void {
		if (this.failWrites) throw new Error('QuotaExceededError');

		this.data.set(key, value);
	}

	removeItem(key: string): void {
		this.data.delete(key);
	}
}

afterEach(() => {
	resetEngine();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const behavesLikeStorage = (name: string, make: () => StorageAdapter): void => {
	describe(name, () => {
		it('stores and reads strings with a fallback', () => {
			const storage = make();

			expect(storage.hasKey('a')).toBe(false);
			expect(storage.getString('a')).toBeUndefined();
			expect(storage.getString('a', 'x')).toBe('x');

			storage.setString('a', 'hello');

			expect(storage.hasKey('a')).toBe(true);
			expect(storage.getString('a', 'x')).toBe('hello');
		});

		it('stores numbers, and a non-number gives the fallback', () => {
			const storage = make();

			expect(storage.getNumber('n')).toBe(0);
			expect(storage.getNumber('n', 5)).toBe(5);

			storage.setNumber('n', 1.4);

			expect(storage.getNumber('n')).toBe(1.4);

			storage.setString('n', 'abc');

			expect(storage.getNumber('n', 7)).toBe(7);

			storage.setString('n', '');

			expect(storage.getNumber('n', 7)).toBe(7);
		});

		it('deletes a key', () => {
			const storage = make();

			storage.setString('a', '1');
			storage.delete('a');
			storage.delete('missing');

			expect(storage.hasKey('a')).toBe(false);
		});

		it('keeps an empty string as a value', () => {
			const storage = make();

			storage.setString('a', '');

			expect(storage.hasKey('a')).toBe(true);
			expect(storage.getString('a', 'x')).toBe('');
		});

		it('has booleans and JSON helpers', () => {
			const storage = make();

			expect(getBoolean(storage, 'b')).toBe(false);
			expect(getBoolean(storage, 'b', true)).toBe(true);

			setBoolean(storage, 'b', true);

			expect(getBoolean(storage, 'b')).toBe(true);

			setBoolean(storage, 'b', false);

			expect(getBoolean(storage, 'b', true)).toBe(false);

			expect(getJson(storage, 'j', { a: 1 })).toEqual({ a: 1 });

			setJson(storage, 'j', { keys: ['w', 'a'] });

			expect(getJson(storage, 'j', {})).toEqual({ keys: ['w', 'a'] });

			storage.setString('j', '{broken');

			expect(getJson(storage, 'j', 'fallback')).toBe('fallback');
		});

		it('save does not throw', () => {
			expect(() => make().save()).not.toThrow();
		});
	});
};

behavesLikeStorage('MemoryStorage', () => new MemoryStorage());
behavesLikeStorage(
	'LocalStorageAdapter',
	() => new LocalStorageAdapter({ storage: new FakeStorage() }),
);

describe('LocalStorageAdapter', () => {
	it('puts the prefix before every key', () => {
		const fake = new FakeStorage();
		const storage = new LocalStorageAdapter({ storage: fake, prefix: 'game:' });

		storage.setString('input.bindings', 'x');

		expect([...fake.data.keys()]).toEqual(['game:input.bindings']);
		expect(storage.getString('input.bindings')).toBe('x');
	});

	it('keeps a value in memory and warns when a write fails', () => {
		const fake = new FakeStorage();
		const storage = new LocalStorageAdapter({ storage: fake });
		const lines: string[] = [];

		engineLog.sink = entry => lines.push(entry.line);
		fake.failWrites = true;
		storage.setString('a', 'kept');

		expect(storage.getString('a')).toBe('kept');
		expect(fake.data.size).toBe(0);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain('[Storage]');

		fake.failWrites = false;
		storage.setString('a', 'saved');

		expect(fake.data.get('a')).toBe('saved');
		expect(storage.getString('a')).toBe('saved');
	});

	it('a failed removal still reads as deleted', () => {
		const fake = new FakeStorage();
		const storage = new LocalStorageAdapter({ storage: fake });

		engineLog.sink = () => {};
		storage.setString('a', '1');
		fake.removeItem = () => {
			throw new Error('blocked');
		};
		storage.delete('a');

		expect(storage.hasKey('a')).toBe(false);
	});

	it('reads give the fallback when the store throws', () => {
		const fake = new FakeStorage();
		const storage = new LocalStorageAdapter({ storage: fake });

		fake.getItem = () => {
			throw new Error('blocked');
		};

		expect(storage.getString('a', 'x')).toBe('x');
	});

	it('throws a clear error when there is no localStorage', () => {
		expect(() => new LocalStorageAdapter()).toThrow(/localStorage is not available/);
	});

	it('uses globalThis.localStorage when there is one', () => {
		const fake = new FakeStorage();

		vi.stubGlobal('localStorage', fake);

		const storage = new LocalStorageAdapter();

		storage.setString('a', '1');

		expect(fake.data.get('a')).toBe('1');
	});
});

describe('getLocalStorage and createDefaultStorage', () => {
	it('find nothing in Node and fall back to memory', () => {
		expect(getLocalStorage()).toBeUndefined();
		expect(createDefaultStorage()).toBeInstanceOf(MemoryStorage);
	});

	it('treat a localStorage that throws on write as unavailable', () => {
		const fake = new FakeStorage();

		fake.failWrites = true;
		vi.stubGlobal('localStorage', fake);

		expect(getLocalStorage()).toBeUndefined();
		expect(createDefaultStorage()).toBeInstanceOf(MemoryStorage);
	});

	it('use localStorage when it works, and leave no probe key', () => {
		const fake = new FakeStorage();

		vi.stubGlobal('localStorage', fake);

		expect(createDefaultStorage({ prefix: 'p:' })).toBeInstanceOf(LocalStorageAdapter);
		expect(fake.data.size).toBe(0);
	});
});

describe('engineStorage', () => {
	it('returns one default storage until reset', () => {
		const first = engineStorage();

		expect(engineStorage()).toBe(first);

		resetEngine();

		expect(engineStorage()).not.toBe(first);
	});

	it('prefers the storage registered under storageKey', () => {
		const custom = new MemoryStorage();

		engineServices.register(storageKey, custom);

		expect(engineStorage()).toBe(custom);

		engineServices.remove(storageKey);

		expect(engineStorage()).not.toBe(custom);
	});
});
