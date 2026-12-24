import {
	engineEvents,
	engineLog,
	engineStorage,
	type Logger,
	type StorageAdapter,
} from '@wawjs/3d-threejs-core';
import './events.js';
import {
	isPayload,
	isValidGameId,
	isValidSlot,
	SAVE_SCHEMA_VERSION,
	type SaveEnvelope,
	type SavePayload,
} from './envelope.js';

const LOG = 'Save';

/** Turns the payload of `from` into the payload of `to`. Return a new object or change and return the given one. */
export type SaveMigration = (payload: SavePayload) => SavePayload;

export interface SaveStoreOptions {
	/** Id of the game, as 3d-save-schema allows it (`hippodrome`). */
	gameId: string;
	/** The payload version this build of the game writes and understands. Default 1. */
	payloadVersion?: number;
	/** Where saves are kept. Default: {@link engineStorage}, read on every call so a replaced storage is used. */
	storage?: StorageAdapter;
	/** Default: the shared `engineEvents`. */
	events?: Pick<typeof engineEvents, 'publish'>;
	/** Default: the shared `engineLog`. */
	log?: Logger;
	/** The clock, for tests. Default: `() => new Date()`. */
	now?: () => Date;
}

export interface SaveOptions {
	/** Version of the payload being written. Default: the store's `payloadVersion`. */
	payloadVersion?: number;
	/** Extra envelope fields to write (unknown to the schema); they cannot replace the known ones. */
	extra?: Record<string, unknown>;
}

export type SaveResult =
	| { ok: true; envelope: SaveEnvelope }
	| { ok: false; reason: 'invalid-id' | 'invalid-payload' | 'write-failed'; message: string };

/** What reading a slot gave. Check `status` first; `payload` is only there for `ok`. */
export type LoadResult<TPayload extends object = SavePayload> =
	| {
			status: 'ok';
			payload: TPayload;
			/** The envelope as stored (its `payload` is the stored one, not the migrated one). Unknown fields are kept. */
			envelope: SaveEnvelope;
			/** The payload version found in the file, when a migration ran. */
			migratedFrom?: number;
	  }
	| { status: 'missing' }
	/** The text is damaged or the payload could not be migrated. `backupAvailable`: try {@link SaveStore.loadBackup}. */
	| { status: 'corrupt'; reason: string; backupAvailable: boolean }
	/** Written by a newer game or envelope version. The file is left alone. */
	| { status: 'newer-version'; schemaVersion: number; payloadVersion: number; message: string }
	/** The slot name is not valid, or the save belongs to another game. Nothing was read or changed. */
	| { status: 'invalid-id'; message: string };

const describe = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

type Parsed =
	| { kind: 'ok'; envelope: SaveEnvelope }
	| { kind: 'corrupt'; reason: string }
	| { kind: 'newer'; schemaVersion: number; payloadVersion: number }
	| { kind: 'other-game'; gameId: string };

const parseEnvelope = (text: string, gameId: string): Parsed => {
	let value: unknown;

	try {
		value = JSON.parse(text);
	} catch (error) {
		return { kind: 'corrupt', reason: `not JSON: ${describe(error)}` };
	}

	if (!isPayload(value)) return { kind: 'corrupt', reason: 'the save is not an object' };

	const { schemaVersion, payloadVersion } = value;

	if (!Number.isInteger(schemaVersion) || (schemaVersion as number) < 1)
		return { kind: 'corrupt', reason: 'no valid schemaVersion' };

	if (!Number.isInteger(payloadVersion) || (payloadVersion as number) < 1)
		return { kind: 'corrupt', reason: 'no valid payloadVersion' };

	if ((schemaVersion as number) > SAVE_SCHEMA_VERSION)
		return {
			kind: 'newer',
			schemaVersion: schemaVersion as number,
			payloadVersion: payloadVersion as number,
		};

	if (typeof value['gameId'] !== 'string') return { kind: 'corrupt', reason: 'no gameId' };
	if (typeof value['slotId'] !== 'string') return { kind: 'corrupt', reason: 'no slotId' };
	if (typeof value['savedAt'] !== 'string') return { kind: 'corrupt', reason: 'no savedAt' };
	if (!isPayload(value['payload']))
		return { kind: 'corrupt', reason: 'the payload is not an object' };
	if (value['gameId'] !== gameId) return { kind: 'other-game', gameId: value['gameId'] };

	return { kind: 'ok', envelope: value as SaveEnvelope };
};

/**
 * The save slots of one game, kept in a core {@link StorageAdapter}.
 *
 * One slot is the envelope of `3d-save-schema` as JSON text under the key `save.<gameId>.main.<slot>`. A write goes
 * to `.tmp.`, is read back, the previous good save is copied to `.backup.`, and only then replaces `.main.`; if any
 * step fails the previous save is put back and the failure is returned, never thrown. `load` never throws either.
 *
 * The storage has no key listing, so the slots of a game are also recorded in `save.<gameId>.index`.
 */
export class SaveStore {
	readonly gameId: string;
	readonly payloadVersion: number;

	private readonly options: SaveStoreOptions;
	private readonly migrations = new Map<number, { to: number; fn: SaveMigration }>();

	constructor(options: SaveStoreOptions) {
		if (!isValidGameId(options.gameId))
			throw new Error(
				`gameId must match ^[a-z0-9][a-z0-9-]*$ (3d-save-schema), got "${options.gameId}"`,
			);

		const version = options.payloadVersion ?? 1;

		if (!Number.isInteger(version) || version < 1)
			throw new Error('payloadVersion must be an integer >= 1');

		this.options = options;
		this.gameId = options.gameId;
		this.payloadVersion = version;
	}

	/**
	 * Registers the step that turns payload version `from` into `to` (`to > from`). {@link load} chains the steps
	 * from the version in the file up to the store's `payloadVersion`. One step per `from`.
	 */
	migrate(from: number, to: number, fn: SaveMigration): this {
		if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to <= from)
			throw new Error(
				`migrate(from, to): need integers with 1 <= from < to, got ${from} and ${to}`,
			);

		if (this.migrations.has(from))
			throw new Error(`A migration from payload version ${from} is already registered`);

		this.migrations.set(from, { to, fn });

		return this;
	}

	/** Writes `payload` (an object) to `slot`. Returns the result; never throws. */
	save(slot: string, payload: SavePayload, options: SaveOptions = {}): SaveResult {
		if (!isValidSlot(slot))
			return this.fail(slot, 'invalid-id', `"${String(slot)}" is not a valid slot name`);

		if (!isPayload(payload))
			return this.fail(slot, 'invalid-payload', 'the payload must be an object');

		const payloadVersion = options.payloadVersion ?? this.payloadVersion;

		if (!Number.isInteger(payloadVersion) || payloadVersion < 1)
			return this.fail(slot, 'invalid-payload', 'payloadVersion must be an integer >= 1');

		const envelope: SaveEnvelope = {
			...options.extra,
			schemaVersion: SAVE_SCHEMA_VERSION,
			gameId: this.gameId,
			slotId: slot,
			savedAt: (this.options.now?.() ?? new Date()).toISOString(),
			payloadVersion,
			payload,
		};

		let text: string;

		try {
			text = JSON.stringify(envelope);
		} catch (error) {
			return this.fail(
				slot,
				'invalid-payload',
				`the payload is not JSON: ${describe(error)}`,
			);
		}

		const storage = this.storage();
		const main = this.key('main', slot);
		let previous: string | undefined;
		let previousKnown = false;

		try {
			previous = storage.getString(main);
			previousKnown = true;
			this.addToIndex(storage, slot);
			this.writeAndVerify(storage, this.key('tmp', slot), text);

			if (previous !== undefined && parseEnvelope(previous, this.gameId).kind === 'ok')
				storage.setString(this.key('backup', slot), previous);

			this.writeAndVerify(storage, main, text);
			storage.delete(this.key('tmp', slot));
			storage.save();
		} catch (error) {
			this.rollback(storage, slot, previousKnown, previous);

			return this.fail(slot, 'write-failed', describe(error), error);
		}

		this.publish('save:saved', {
			gameId: this.gameId,
			slot,
			payloadVersion,
			savedAt: envelope.savedAt,
		});

		return { ok: true, envelope };
	}

	/**
	 * Reads `slot`. Never throws. A damaged file is kept aside under `.corrupt.` (not deleted) and reported as
	 * `corrupt`; a save from a newer version is left alone; an older payload goes through the registered migrations.
	 * `TPayload` is what you expect the payload to be: it is not checked here, the game owns the payload.
	 */
	load<TPayload extends object = SavePayload>(slot: string): LoadResult<TPayload> {
		return this.read<TPayload>(slot, 'main');
	}

	/** Reads the backup of `slot`, the previous good save. Same results as {@link load}; a damaged backup is not moved. */
	loadBackup<TPayload extends object = SavePayload>(slot: string): LoadResult<TPayload> {
		return this.read<TPayload>(slot, 'backup');
	}

	/** Whether `slot` has a save (it may still turn out to be damaged). */
	exists(slot: string): boolean {
		return (
			isValidSlot(slot) &&
			this.safely(() => this.storage().hasKey(this.key('main', slot)), false)
		);
	}

	/** Whether `slot` has a backup. */
	backupExists(slot: string): boolean {
		return (
			isValidSlot(slot) &&
			this.safely(() => this.storage().hasKey(this.key('backup', slot)), false)
		);
	}

	/** The slots of this game that have a save, sorted. */
	list(): string[] {
		return this.safely(() => {
			const storage = this.storage();

			return this.readIndex(storage)
				.filter(slot => storage.hasKey(this.key('main', slot)))
				.sort();
		}, []);
	}

	/** Removes the save, its backup and any leftovers of `slot`. Returns false for an invalid slot or a failure. */
	delete(slot: string): boolean {
		if (!isValidSlot(slot)) return false;

		try {
			const storage = this.storage();
			// Read the index first: if it cannot be read, nothing is deleted and the call reports failure.
			const slots = this.readIndex(storage).filter(item => item !== slot);

			for (const kind of ['main', 'backup', 'tmp', 'corrupt'] as const)
				storage.delete(this.key(kind, slot));

			this.writeIndex(storage, slots);
			storage.save();
		} catch (error) {
			this.log().error(LOG, `Could not delete slot "${slot}": ${describe(error)}`, error);

			return false;
		}

		this.publish('save:deleted', { gameId: this.gameId, slot });

		return true;
	}

	private read<TPayload extends object>(
		slot: string,
		kind: 'main' | 'backup',
	): LoadResult<TPayload> {
		if (!isValidSlot(slot))
			return { status: 'invalid-id', message: `"${String(slot)}" is not a valid slot name` };

		let storage: StorageAdapter;
		let text: string | undefined;

		try {
			storage = this.storage();
			text = storage.getString(this.key(kind, slot));
		} catch (error) {
			return this.corrupt(slot, `the storage could not be read: ${describe(error)}`, false);
		}

		if (text === undefined) return { status: 'missing' };

		const parsed = parseEnvelope(text, this.gameId);

		if (parsed.kind === 'corrupt') {
			if (kind === 'main') this.setAside(storage, slot, text);

			return this.corrupt(slot, parsed.reason, this.backupExists(slot));
		}

		if (parsed.kind === 'newer') {
			return {
				status: 'newer-version',
				schemaVersion: parsed.schemaVersion,
				payloadVersion: parsed.payloadVersion,
				message: `saved by a newer version (schema ${parsed.schemaVersion}, payload ${parsed.payloadVersion})`,
			};
		}

		if (parsed.kind === 'other-game')
			return { status: 'invalid-id', message: `saved by another game ("${parsed.gameId}")` };

		const { envelope } = parsed;

		if (envelope.payloadVersion > this.payloadVersion) {
			return {
				status: 'newer-version',
				schemaVersion: envelope.schemaVersion,
				payloadVersion: envelope.payloadVersion,
				message: `saved by a newer version (schema ${envelope.schemaVersion}, payload ${envelope.payloadVersion})`,
			};
		}

		if (envelope.payloadVersion === this.payloadVersion) {
			this.publish('save:loaded', {
				gameId: this.gameId,
				slot,
				payloadVersion: envelope.payloadVersion,
			});

			return { status: 'ok', payload: envelope.payload as TPayload, envelope };
		}

		// The file is good but older: the file stays where it is whatever happens to the migration.
		const migrated = this.runMigrations(
			structuredClone(envelope.payload),
			envelope.payloadVersion,
		);

		if (typeof migrated === 'string')
			return this.corrupt(slot, migrated, this.backupExists(slot));

		this.publish('save:loaded', {
			gameId: this.gameId,
			slot,
			payloadVersion: this.payloadVersion,
			migratedFrom: envelope.payloadVersion,
		});

		return {
			status: 'ok',
			payload: migrated as TPayload,
			envelope,
			migratedFrom: envelope.payloadVersion,
		};
	}

	/** The migrated payload, or a message saying why it could not be migrated. */
	private runMigrations(payload: SavePayload, from: number): SavePayload | string {
		let version = from;
		let current = payload;

		while (version < this.payloadVersion) {
			const step = this.migrations.get(version);

			if (!step)
				return `no migration from payload version ${version} to ${this.payloadVersion}`;

			try {
				const next = step.fn(current);

				if (!isPayload(next))
					return `the migration from payload version ${version} did not return an object`;

				current = next;
			} catch (error) {
				return `the migration from payload version ${version} failed: ${describe(error)}`;
			}

			version = step.to;
		}

		return version === this.payloadVersion
			? current
			: `the migrations ended at payload version ${version}, not ${this.payloadVersion}`;
	}

	private corrupt(slot: string, reason: string, backupAvailable: boolean): LoadResult<never> {
		this.log().warning(LOG, `Slot "${slot}" of "${this.gameId}" is damaged: ${reason}`);
		this.publish('save:corrupt', { gameId: this.gameId, slot, reason });

		return { status: 'corrupt', reason, backupAvailable };
	}

	private fail(
		slot: string,
		reason: 'invalid-id' | 'invalid-payload' | 'write-failed',
		message: string,
		error?: unknown,
	): SaveResult {
		this.log().error(
			LOG,
			`Could not save slot "${String(slot)}" of "${this.gameId}": ${message}`,
			error,
		);
		this.publish('save:failed', { gameId: this.gameId, slot: String(slot), reason });

		return { ok: false, reason, message };
	}

	/** Writes the text, reads it back and throws when it is not what was written. */
	private writeAndVerify(storage: StorageAdapter, key: string, text: string): void {
		storage.setString(key, text);

		if (storage.getString(key) !== text)
			throw new Error(`the write to "${key}" could not be read back`);
	}

	/** Puts the previous save back after a failed write, as far as the storage allows. The backup is untouched. */
	private rollback(
		storage: StorageAdapter,
		slot: string,
		previousKnown: boolean,
		previous: string | undefined,
	): void {
		const attempt = (action: () => void): void => {
			try {
				action();
			} catch {
				// The storage is failing already; the backup key still holds the previous good save.
			}
		};

		attempt(() => storage.delete(this.key('tmp', slot)));

		// When the previous text could not even be read, the slot is left as it is.
		if (!previousKnown) return;

		if (previous === undefined) attempt(() => storage.delete(this.key('main', slot)));
		else attempt(() => storage.setString(this.key('main', slot), previous));
	}

	/** Keeps the damaged text under `.corrupt.` so a person can look at it; one per slot, the latest. */
	private setAside(storage: StorageAdapter, slot: string, text: string): void {
		try {
			storage.setString(this.key('corrupt', slot), text);
		} catch (error) {
			this.log().warning(
				LOG,
				`Could not keep the damaged save of "${slot}" aside: ${describe(error)}`,
			);
		}
	}

	private key(kind: 'main' | 'backup' | 'tmp' | 'corrupt', slot: string): string {
		return `save.${this.gameId}.${kind}.${slot}`;
	}

	private get indexKey(): string {
		return `save.${this.gameId}.index`;
	}

	/**
	 * The slot index. A storage read that throws propagates, so a caller never mistakes an unreadable index for an
	 * empty one and overwrites it. Only text that is not a valid index counts as empty.
	 */
	private readIndex(storage: StorageAdapter): string[] {
		const text = storage.getString(this.indexKey);

		try {
			const value: unknown = JSON.parse(text ?? '[]');

			return Array.isArray(value) ? value.filter(isValidSlot) : [];
		} catch {
			return [];
		}
	}

	private writeIndex(storage: StorageAdapter, slots: string[]): void {
		storage.setString(this.indexKey, JSON.stringify(slots));
	}

	private addToIndex(storage: StorageAdapter, slot: string): void {
		const slots = this.readIndex(storage);

		if (!slots.includes(slot)) this.writeIndex(storage, [...slots, slot]);
	}

	private storage(): StorageAdapter {
		return this.options.storage ?? engineStorage();
	}

	private log(): Logger {
		return this.options.log ?? engineLog;
	}

	private publish: typeof engineEvents.publish = (type, message) =>
		(this.options.events ?? engineEvents).publish(type, message);

	private safely<T>(action: () => T, fallback: T): T {
		try {
			return action();
		} catch {
			return fallback;
		}
	}
}
