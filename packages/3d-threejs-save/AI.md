# AI usage guide for @wawjs/3d-threejs-save

Context for Codex, Claude Code, Cursor and other coding agents in a project that depends on
`@wawjs/3d-threejs-save`. It is the TypeScript port of the Unity package `3d-unity-save`, and it writes the envelope
of `3d-save-schema` (the source of truth for the data). Runtime dependencies: `@wawjs/3d-threejs-core`, `ajv`,
`ajv-formats`. It does not import `three`.

## Agent instructions

Copy these notes into the project's `AGENTS.md` or `CLAUDE.md`:

```md
- Game progress is saved with `SaveStore` from `@wawjs/3d-threejs-save`, never with `localStorage` directly.
  Settings (volumes, key bindings) stay in `engineStorage()` from core.
- Always switch on `result.status` of `load`. `ok` has the payload; `missing`, `corrupt`, `newer-version`,
  `invalid-id` have none. Never overwrite a `newer-version` save.
- The payload is a plain object owned by the game. Raise `payloadVersion` when its shape changes and register
  `store.migrate(from, to, fn)` for the old version.
- Slot names: letters, digits, `.`, `_`, `-`, at most 64 characters. Game ids: `^[a-z0-9][a-z0-9-]*$`.
- Tests use `MemoryStorage` from core and call `resetEngine()` in `afterEach`.
```

## Public API (`src/index.ts`)

### Store (`store.ts`)

```ts
interface SaveStoreOptions {
	gameId: string;                      // ^[a-z0-9][a-z0-9-]*$, else the constructor throws
	payloadVersion?: number;             // the version this build writes and understands, default 1
	storage?: StorageAdapter;            // default: engineStorage(), read on every call
	events?: Pick<typeof engineEvents, 'publish'>;   // default: engineEvents
	log?: Logger;                        // default: engineLog
	now?: () => Date;                    // tests
}

class SaveStore {
	readonly gameId: string;
	readonly payloadVersion: number;
	constructor(options: SaveStoreOptions);
	migrate(from: number, to: number, fn: (payload: SavePayload) => SavePayload): this;   // throws on a bad registration
	save(slot: string, payload: SavePayload, options?: { payloadVersion?: number; extra?: Record<string, unknown> }): SaveResult;
	load<T extends object = SavePayload>(slot: string): LoadResult<T>;
	loadBackup<T extends object = SavePayload>(slot: string): LoadResult<T>;
	exists(slot: string): boolean;
	backupExists(slot: string): boolean;
	list(): string[];                    // slots with a save, sorted
	delete(slot: string): boolean;       // false for a bad slot or a failure
}

type SaveResult =
	| { ok: true; envelope: SaveEnvelope }
	| { ok: false; reason: 'invalid-id' | 'invalid-payload' | 'write-failed'; message: string };

type LoadResult<T> =
	| { status: 'ok'; payload: T; envelope: SaveEnvelope; migratedFrom?: number }
	| { status: 'missing' }
	| { status: 'corrupt'; reason: string; backupAvailable: boolean }
	| { status: 'newer-version'; schemaVersion: number; payloadVersion: number; message: string }
	| { status: 'invalid-id'; message: string };
```

### Envelope and validation (`envelope.ts`, `saveSchema.ts`)

```ts
const SAVE_SCHEMA_VERSION = 1;
type SavePayload = Record<string, unknown>;
interface SaveEnvelope<T extends object = SavePayload> {
	schemaVersion: number; gameId: string; slotId: string; savedAt: string; payloadVersion: number; payload: T;
	[unknown: string]: unknown;          // unknown fields are kept
}
type SaveValidation = { valid: true } | { valid: false; errors: string[] };
function validateSave(value: unknown): SaveValidation;   // Ajv 2020-12 against the bundled schema; strict
function isValidGameId(value: unknown): value is string;
function isValidSlot(value: unknown): value is string;
function isPayload(value: unknown): value is SavePayload;
const saveSchema;                        // the bundled schemas/save.schema.json
```

### Events (merged into `EngineEventMap`)

```ts
'save:saved':   { gameId; slot; payloadVersion; savedAt }
'save:loaded':  { gameId; slot; payloadVersion; migratedFrom? }
'save:corrupt': { gameId; slot; reason }
'save:failed':  { gameId; slot; reason }      // save refused or write failed
'save:deleted': { gameId; slot }
```

## How it stores

Keys in the core storage: `save.<gameId>.main.<slot>` (the envelope as JSON text), `.backup.`, `.tmp.`, `.corrupt.`
(same pattern) and `save.<gameId>.index` (a JSON array of slot names, because `StorageAdapter` cannot list keys).
Slot names cannot contain `/` or `..`, and the kind is a fixed segment, so a slot can never reach another key.

`save` order: record the slot in the index, write `.tmp.` and read it back, copy the previous main text to `.backup.`
(only when it parses as a valid save, so a damaged file never replaces a good backup), write `.main.` and read it
back, delete `.tmp.`. Any throw, or a read-back that differs, restores the previous main text and returns
`write-failed`. If the restore fails too, the previous good save is in `.backup.` (`loadBackup`).

`load`: damaged text (not JSON, not an object, bad `schemaVersion`/`payloadVersion`/`gameId`/`slotId`/`savedAt`/
`payload`) is copied to `.corrupt.` (the latest one, never deleted) and reported as `corrupt`. A `schemaVersion` or
`payloadVersion` above what this build knows is `newer-version`, left alone. Another game's `gameId` is
`invalid-id`. An older payload goes through the migration chain; a missing step, a throwing step or a non-object
result is `corrupt` (with the reason) and the file is not moved aside. A load never writes the migrated payload back.

## Usage rules

- Import only from `@wawjs/3d-threejs-save`. Keep one `SaveStore` per game.
- Check `status`; do not read `payload` without it. `T` in `load<T>` is a promise you make: the payload is not
  checked against it.
- Payloads must be JSON-serializable objects (no `Map`, `Date`, functions, class instances you need back).
- Raise `payloadVersion` on every payload shape change and register the migration in the same change.
- Per-device settings go to core `engineStorage()`; saves go here.

## Traps

- `save` and `load` do not throw, but the constructor and `migrate` do (programmer errors).
- `localStorage` writes can fail on a full quota: `save` then returns `write-failed`; show it to the player. Core's
  `LocalStorageAdapter` keeps a failed write in memory for the session and logs a warning instead of throwing, so
  the read-back check passes and the save is lost on reload. Use a storage that throws if you need to know.
- `list()` trusts the index; a save written by other code under a `main` key is found by `load`, not by `list`.
- `validateSave` is strict (`additionalProperties: false`) while `load` keeps unknown fields: a save with extra
  fields loads but does not validate.
- The bundled `schemas/save.schema.json` and `src/saveSchema.ts` must equal the one in `3d-save-schema`; change
  the schema repository first, then copy it (a spec checks this when the repository sits next to this one).

## Not ported from `3d-unity-save`, and why

- Persistent data path and files (`PathFor`, `BackupPathFor`, directories): the web has no files, keys in the core
  storage replace them.
- `IoError` and `PayloadMismatch` statuses: a storage failure on read is reported as `corrupt` (and on write as
  `write-failed`), a payload that does not fit your type is not checked here (`T` is trusted), and a migration
  failure is `corrupt`.
- `keepBackup` switch: the backup is always kept (one step), it costs one key.
- Timestamped `.corrupt-<time>` files: one `.corrupt.` key per slot, the latest.
- IndexedDB or cloud storage: the core `StorageAdapter` is synchronous, and an async path would not fit it, so
  none is invented here. A cloud save belongs in a later package (`firebase`) that sends the same envelope.
