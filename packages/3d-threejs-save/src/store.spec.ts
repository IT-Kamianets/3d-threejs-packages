import { afterEach, describe, expect, it } from 'vitest';
import {
	engineEvents,
	engineServices,
	MemoryStorage,
	resetEngine,
	storageKey,
	type StorageAdapter,
} from '@wawjs/3d-threejs-core';
import { SaveStore, validateSave, type SavePayload } from './index.js';

afterEach(() => resetEngine());

const make = (storage: StorageAdapter = new MemoryStorage(), payloadVersion = 1): SaveStore =>
	new SaveStore({ gameId: 'hippodrome', payloadVersion, storage });

/** Throws on the Nth write (setString or delete), counting from 1; every later write works. */
class FailingStorage extends MemoryStorage {
	writes = 0;
	constructor(public failAt = 0) {
		super();
	}
	private tick(): void {
		this.writes++;
		if (this.writes === this.failAt) throw new Error(`write ${this.writes} failed`);
	}
	override setString(key: string, value: string): void {
		this.tick();
		super.setString(key, value);
	}
	override delete(key: string): void {
		this.tick();
		super.delete(key);
	}
}

/** A write that dies halfway: it keeps a torn prefix of the text and throws. */
class TornStorage extends MemoryStorage {
	tearKeyPart = '';
	/** Tear only the first matching write (the interrupted one); the restore after it works. */
	once = false;
	override setString(key: string, value: string): void {
		if (this.tearKeyPart && key.includes(this.tearKeyPart)) {
			if (this.once) this.tearKeyPart = '';
			super.setString(key, value.slice(0, 10));
			throw new Error('torn write');
		}
		super.setString(key, value);
	}
}

describe('save and load', () => {
	it('round-trips a payload and writes a valid envelope', () => {
		const storage = new MemoryStorage();
		const store = make(storage);
		const saved = store.save('default', { wins: 2, best: 21.4 });

		expect(saved.ok).toBe(true);
		expect(
			validateSave(JSON.parse(storage.getString('save.hippodrome.main.default') ?? '')),
		).toEqual({
			valid: true,
		});

		const loaded = store.load<{ wins: number; best: number }>('default');

		expect(loaded.status).toBe('ok');
		expect(loaded.status === 'ok' && loaded.payload).toEqual({ wins: 2, best: 21.4 });
		expect(loaded.status === 'ok' && loaded.envelope).toMatchObject({
			schemaVersion: 1,
			gameId: 'hippodrome',
			slotId: 'default',
			payloadVersion: 1,
		});
	});

	it('uses the clock option for savedAt', () => {
		const store = new SaveStore({
			gameId: 'hippodrome',
			storage: new MemoryStorage(),
			now: () => new Date('2026-10-29T12:00:00Z'),
		});
		const saved = store.save('default', {});

		expect(saved.ok && saved.envelope.savedAt).toBe('2026-10-29T12:00:00.000Z');
	});

	it('reports a missing slot', () => {
		expect(make().load('default')).toEqual({ status: 'missing' });
	});

	it('keeps unknown envelope fields when reading and can write them', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		store.save(
			'default',
			{ a: 1 },
			{ extra: { cloudRevision: 7, slotId: 'evil', payload: 5 } },
		);

		const loaded = store.load('default');

		expect(loaded.status === 'ok' && loaded.envelope['cloudRevision']).toBe(7);
		expect(loaded.status === 'ok' && loaded.envelope.slotId).toBe('default');

		storage.setString(
			'save.hippodrome.main.other',
			JSON.stringify({
				schemaVersion: 1,
				gameId: 'hippodrome',
				slotId: 'other',
				savedAt: '2026-10-29T12:00:00Z',
				payloadVersion: 1,
				payload: {},
				fromUnity: true,
			}),
		);

		const other = store.load('other');

		expect(other.status === 'ok' && other.envelope['fromUnity']).toBe(true);
	});

	it('refuses a payload that is not an object or not JSON', () => {
		const store = make();
		const circular: SavePayload = {};

		circular['self'] = circular;

		for (const payload of [null, [], 'x', 3, circular] as unknown as SavePayload[]) {
			const result = store.save('default', payload);

			expect(result.ok).toBe(false);
			expect(!result.ok && result.reason).toBe('invalid-payload');
		}

		expect(store.exists('default')).toBe(false);
	});

	it('uses the engine storage by default, read at every call', () => {
		const first = new MemoryStorage();
		const store = new SaveStore({ gameId: 'hippodrome' });

		engineServices.replace(storageKey, first);
		store.save('default', { a: 1 });
		expect(first.hasKey('save.hippodrome.main.default')).toBe(true);

		const second = new MemoryStorage();

		engineServices.replace(storageKey, second);
		expect(store.exists('default')).toBe(false);
	});

	it('keeps games apart', () => {
		const storage = new MemoryStorage();

		make(storage).save('default', { a: 1 });

		const other = new SaveStore({ gameId: 'escape', storage });

		expect(other.load('default')).toEqual({ status: 'missing' });
		expect(other.list()).toEqual([]);
	});

	it('refuses a game id the schema does not allow', () => {
		expect(() => new SaveStore({ gameId: 'Bad Id' })).toThrow();
		expect(() => new SaveStore({ gameId: 'ok', payloadVersion: 0 })).toThrow();
	});
});

describe('invalid ids', () => {
	it('never reads, writes or deletes with a bad slot', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		for (const slot of ['', '../x', 'a/b', '..', 'a..b']) {
			expect(store.load(slot).status).toBe('invalid-id');
			expect(store.loadBackup(slot).status).toBe('invalid-id');

			const saved = store.save(slot, { a: 1 });

			expect(!saved.ok && saved.reason).toBe('invalid-id');
			expect(store.exists(slot)).toBe(false);
			expect(store.delete(slot)).toBe(false);
		}

		expect(storage.hasKey('save.hippodrome.index')).toBe(false);
	});

	it('reports a save that belongs to another game as invalid-id and leaves it', () => {
		const storage = new MemoryStorage();

		make(storage).save('default', { a: 1 });
		storage.setString(
			'save.hippodrome.main.default',
			(storage.getString('save.hippodrome.main.default') ?? '').replace(
				'"hippodrome"',
				'"escape"',
			),
		);

		const loaded = make(storage).load('default');

		expect(loaded.status).toBe('invalid-id');
		expect(storage.hasKey('save.hippodrome.corrupt.default')).toBe(false);
	});
});

describe('corrupt and newer saves', () => {
	it('reports damaged text as corrupt, keeps it aside and never throws', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		storage.setString('save.hippodrome.main.default', '{"schemaVersion":1,"gameI');

		const loaded = store.load('default');

		expect(loaded.status).toBe('corrupt');
		expect(loaded.status === 'corrupt' && loaded.backupAvailable).toBe(false);
		expect(storage.getString('save.hippodrome.corrupt.default')).toBe(
			'{"schemaVersion":1,"gameI',
		);
	});

	it.each([
		['null', 'null'],
		['an array', '[]'],
		['no schemaVersion', '{"gameId":"hippodrome"}'],
		[
			'a payload that is not an object',
			'{"schemaVersion":1,"gameId":"hippodrome","slotId":"d","savedAt":"x","payloadVersion":1,"payload":3}',
		],
		[
			'a payloadVersion of 0',
			'{"schemaVersion":1,"gameId":"hippodrome","slotId":"d","savedAt":"x","payloadVersion":0,"payload":{}}',
		],
	])('reports %s as corrupt', (_name, text) => {
		const storage = new MemoryStorage();

		storage.setString('save.hippodrome.main.default', text);
		expect(make(storage).load('default').status).toBe('corrupt');
	});

	it('offers the backup of a damaged save', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		store.save('default', { v: 1 });
		store.save('default', { v: 2 });
		storage.setString('save.hippodrome.main.default', 'garbage');

		const loaded = store.load('default');

		expect(loaded.status === 'corrupt' && loaded.backupAvailable).toBe(true);

		const backup = store.loadBackup('default');

		expect(backup.status === 'ok' && backup.payload).toEqual({ v: 1 });
	});

	it('reports a newer payload or envelope version and leaves the file', () => {
		const storage = new MemoryStorage();
		const newerPayload = make(storage, 2);

		newerPayload.save('default', { a: 1 });
		expect(make(storage, 1).load('default')).toMatchObject({
			status: 'newer-version',
			payloadVersion: 2,
		});
		expect(storage.hasKey('save.hippodrome.corrupt.default')).toBe(false);

		storage.setString(
			'save.hippodrome.main.future',
			JSON.stringify({ schemaVersion: 2, payloadVersion: 1, somethingNew: true }),
		);
		expect(make(storage).load('future')).toMatchObject({
			status: 'newer-version',
			schemaVersion: 2,
		});
		expect(storage.hasKey('save.hippodrome.corrupt.future')).toBe(false);
	});

	it('never throws when the storage itself throws on read', () => {
		const storage = new MemoryStorage();

		storage.getString = () => {
			throw new Error('denied');
		};
		storage.hasKey = () => {
			throw new Error('denied');
		};

		const store = make(storage);

		expect(store.load('default').status).toBe('corrupt');
		expect(store.exists('default')).toBe(false);
		expect(store.list()).toEqual([]);
	});
});

describe('slots', () => {
	it('lists, checks and deletes slots', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		store.save('b', { a: 1 });
		store.save('a', { a: 1 });
		store.save('a', { a: 2 });

		expect(store.list()).toEqual(['a', 'b']);
		expect(store.exists('a')).toBe(true);
		expect(store.backupExists('a')).toBe(true);
		expect(store.backupExists('b')).toBe(false);

		expect(store.delete('a')).toBe(true);
		expect(store.exists('a')).toBe(false);
		expect(store.backupExists('a')).toBe(false);
		expect(store.list()).toEqual(['b']);
		expect(store.load('a')).toEqual({ status: 'missing' });
	});

	it('ignores slots in the index that have no save', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		storage.setString('save.hippodrome.index', JSON.stringify(['ghost', '../x', 7]));
		expect(store.list()).toEqual([]);
		storage.setString('save.hippodrome.index', 'not json');
		expect(store.list()).toEqual([]);
	});

	it('leaves no temporary key behind and keeps one-step backup', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		store.save('default', { v: 1 });
		expect(storage.hasKey('save.hippodrome.tmp.default')).toBe(false);
		expect(storage.hasKey('save.hippodrome.backup.default')).toBe(false);

		store.save('default', { v: 2 });
		store.save('default', { v: 3 });

		const backup = store.loadBackup('default');

		expect(backup.status === 'ok' && backup.payload).toEqual({ v: 2 });
	});

	it('does not replace a good backup with a damaged save', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		store.save('default', { v: 1 });
		store.save('default', { v: 2 });
		storage.setString('save.hippodrome.main.default', 'garbage');
		store.save('default', { v: 3 });

		const backup = store.loadBackup('default');

		expect(backup.status === 'ok' && backup.payload).toEqual({ v: 1 });
	});
});

describe('durable writes', () => {
	it('keeps the previous save when the Nth write fails, for every N', () => {
		const probe = new FailingStorage();
		const probeStore = make(probe);

		probeStore.save('default', { v: 1 });

		const before = probe.writes;

		probeStore.save('default', { v: 2 });

		const total = probe.writes - before;

		expect(total).toBeGreaterThan(3);

		for (let n = 1; n <= total; n++) {
			const storage = new FailingStorage();
			const store = make(storage);

			store.save('default', { v: 1 });
			storage.writes = 0;
			storage.failAt = n;

			const result = store.save('default', { v: 2 });
			const loaded = store.load<{ v: number }>('default');

			expect(loaded.status, `write ${n}`).toBe('ok');

			// A failure after the last data write (the tmp cleanup) still leaves a complete, newer save.
			if (result.ok) expect(loaded.status === 'ok' && loaded.payload.v).toBe(2);
			else expect(loaded.status === 'ok' && loaded.payload.v).toBe(1);

			expect(storage.hasKey('save.hippodrome.tmp.default') && !result.ok).toBe(false);
		}
	});

	it('returns write-failed and never throws, for a first save too', () => {
		const storage = new FailingStorage(2);
		const store = make(storage);
		const result = store.save('default', { v: 1 });

		expect(result).toMatchObject({ ok: false, reason: 'write-failed' });
		expect(store.load('default')).toEqual({ status: 'missing' });
	});

	it('restores the previous save after a torn write to the main key', () => {
		const storage = new TornStorage();
		const store = make(storage);

		store.save('default', { v: 1 });
		storage.tearKeyPart = '.main.';
		storage.once = true;

		const result = store.save('default', { v: 2 });

		expect(result.ok).toBe(false);

		const loaded = store.load<{ v: number }>('default');

		expect(loaded.status === 'ok' && loaded.payload.v).toBe(1);
	});

	it('still has the previous save in the backup when the restore fails too', () => {
		const storage = new TornStorage();
		const store = make(storage);

		store.save('default', { v: 1 });
		store.save('default', { v: 2 });
		storage.tearKeyPart = 'main';
		expect(store.save('default', { v: 3 }).ok).toBe(false);

		const backup = store.loadBackup<{ v: number }>('default');

		expect(backup.status === 'ok' && backup.payload.v).toBe(2);
	});

	it('detects a storage that does not keep what it was given', () => {
		const storage = new MemoryStorage();

		storage.getString = () => undefined;

		const result = make(storage).save('default', { v: 1 });

		expect(result).toMatchObject({ ok: false, reason: 'write-failed' });
	});
});

describe('rollback with a failing storage', () => {
	it('does not touch the slot when the previous save could not be read', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		store.save('default', { v: 1 });

		const read = storage.getString.bind(storage);

		storage.getString = (key: string, fallback?: string) => {
			if (key === 'save.hippodrome.main.default') throw new Error('read failed');
			return read(key, fallback);
		};

		expect(store.save('default', { v: 2 }).ok).toBe(false);
		expect(storage.hasKey('save.hippodrome.main.default')).toBe(true);

		storage.getString = read;
		expect(store.load('default')).toMatchObject({ status: 'ok', payload: { v: 1 } });
	});

	it('returns write-failed, not a throw, when reads fail during the rollback', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		store.save('default', { v: 1 });

		const read = storage.getString.bind(storage);
		let reads = 0;

		storage.getString = (key: string, fallback?: string) => {
			if (++reads > 1) throw new Error('read failed');
			return read(key, fallback);
		};

		expect(store.save('default', { v: 2 })).toMatchObject({
			ok: false,
			reason: 'write-failed',
		});
		storage.getString = read;
		expect(store.load('default')).toMatchObject({ status: 'ok', payload: { v: 1 } });
	});
});

describe('an unreadable slot index', () => {
	const failIndexReads = (storage: MemoryStorage): (() => void) => {
		const read = storage.getString.bind(storage);

		storage.getString = (key: string, fallback?: string) => {
			if (key === 'save.hippodrome.index') throw new Error('read failed');
			return read(key, fallback);
		};

		return () => {
			storage.getString = read;
		};
	};

	it('keeps the other slots listed when saving fails to read the index', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		store.save('a', { v: 1 });
		store.save('b', { v: 1 });

		const restore = failIndexReads(storage);

		expect(store.save('b', { v: 2 })).toMatchObject({ ok: false, reason: 'write-failed' });
		restore();
		expect(store.list()).toEqual(['a', 'b']);
		expect(store.load('b')).toMatchObject({ status: 'ok', payload: { v: 1 } });
	});

	it('deletes nothing and reports failure when delete cannot read the index', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		store.save('a', { v: 1 });
		store.save('b', { v: 1 });

		const restore = failIndexReads(storage);

		expect(store.delete('a')).toBe(false);
		restore();
		expect(store.list()).toEqual(['a', 'b']);
		expect(store.exists('a')).toBe(true);
	});

	it('lists nothing, without throwing, while the index cannot be read', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		store.save('a', { v: 1 });
		failIndexReads(storage);

		expect(store.list()).toEqual([]);
	});

	it('still treats an index that is not valid JSON as empty', () => {
		const storage = new MemoryStorage();
		const store = make(storage);

		storage.setString('save.hippodrome.index', '{not json');

		expect(store.list()).toEqual([]);
		expect(store.save('a', { v: 1 }).ok).toBe(true);
		expect(store.list()).toEqual(['a']);
	});
});

describe('migrations', () => {
	const old = (storage: MemoryStorage, version: number, payload: SavePayload): void => {
		make(storage, version).save('default', payload);
	};

	it('chains the steps from the version in the file', () => {
		const storage = new MemoryStorage();

		old(storage, 1, { name: 'x' });

		const store = make(storage, 3)
			.migrate(1, 2, p => ({ ...p, coins: 0 }))
			.migrate(2, 3, p => ({ ...p, level: 1 }));
		const loaded = store.load('default');

		expect(loaded).toMatchObject({
			status: 'ok',
			payload: { name: 'x', coins: 0, level: 1 },
			migratedFrom: 1,
		});
		// The file is not rewritten by a load.
		expect(make(storage, 1).load('default').status).toBe('ok');
	});

	it('leaves the returned envelope as stored when a step changes the payload in place', () => {
		const storage = new MemoryStorage();

		old(storage, 1, { a: 1 });

		const loaded = make(storage, 2)
			.migrate(1, 2, p => {
				p['migrated'] = true;
				return p;
			})
			.load('default');

		expect(loaded.status === 'ok' && loaded.payload).toEqual({ a: 1, migrated: true });
		expect(loaded.status === 'ok' && loaded.envelope.payload).toEqual({ a: 1 });
	});

	it('allows a step that jumps over versions', () => {
		const storage = new MemoryStorage();

		old(storage, 1, {});

		const loaded = make(storage, 4)
			.migrate(1, 4, p => ({ ...p, jumped: true }))
			.load('default');

		expect(loaded.status === 'ok' && loaded.payload).toEqual({ jumped: true });
	});

	it('reports corrupt, and leaves the file, when a step is missing, throws or returns a non-object', () => {
		const storage = new MemoryStorage();

		old(storage, 1, { a: 1 });

		expect(make(storage, 2).load('default')).toMatchObject({ status: 'corrupt' });
		expect(
			make(storage, 2)
				.migrate(1, 2, () => {
					throw new Error('boom');
				})
				.load('default'),
		).toMatchObject({ status: 'corrupt', reason: expect.stringContaining('boom') });
		expect(
			make(storage, 2)
				.migrate(1, 2, () => null as unknown as SavePayload)
				.load('default'),
		).toMatchObject({ status: 'corrupt' });
		expect(storage.hasKey('save.hippodrome.corrupt.default')).toBe(false);
		expect(make(storage, 1).load('default').status).toBe('ok');
	});

	it('reports corrupt when the steps end at the wrong version', () => {
		const storage = new MemoryStorage();

		old(storage, 1, {});
		expect(
			make(storage, 3)
				.migrate(1, 2, p => p)
				.load('default').status,
		).toBe('corrupt');
	});

	it('refuses bad registrations', () => {
		const store = make();

		expect(() => store.migrate(2, 2, p => p)).toThrow();
		expect(() => store.migrate(0, 1, p => p)).toThrow();
		store.migrate(1, 2, p => p);
		expect(() => store.migrate(1, 3, p => p)).toThrow();
	});
});

describe('events', () => {
	it('publishes saved, loaded, corrupt, failed and deleted on the engine bus', () => {
		const seen: string[] = [];
		const storage = new MemoryStorage();
		const store = make(storage);

		for (const name of [
			'save:saved',
			'save:loaded',
			'save:corrupt',
			'save:failed',
			'save:deleted',
		] as const)
			engineEvents.on(name, message => seen.push(`${name}:${message.slot}`));

		store.save('a', { v: 1 });
		store.load('a');
		storage.setString('save.hippodrome.main.a', 'garbage');
		store.load('a');
		store.save('../x', {});
		store.delete('a');

		expect(seen).toEqual([
			'save:saved:a',
			'save:loaded:a',
			'save:corrupt:a',
			'save:failed:../x',
			'save:deleted:a',
		]);
	});

	it('reports the migration in save:loaded', () => {
		const storage = new MemoryStorage();
		const messages: unknown[] = [];

		make(storage, 1).save('a', {});
		engineEvents.on('save:loaded', message => messages.push(message));
		make(storage, 2)
			.migrate(1, 2, p => p)
			.load('a');

		expect(messages).toEqual([
			{ gameId: 'hippodrome', slot: 'a', payloadVersion: 2, migratedFrom: 1 },
		]);
	});

	it('uses the bus given in the options', () => {
		const published: string[] = [];
		const store = new SaveStore({
			gameId: 'hippodrome',
			storage: new MemoryStorage(),
			events: { publish: type => void published.push(type) },
		});

		store.save('a', {});
		expect(published).toEqual(['save:saved']);
	});
});
