# AI usage guide for @wawjs/3d-threejs-core

Context for Codex, Claude Code, Cursor and other coding agents in a project or package that depends on
`@wawjs/3d-threejs-core`. It is the TypeScript port of the Unity package `3d-unity-core` (same ideas, TypeScript
names). It has no dependencies and does not import `three`.

## Agent instructions

Copy these notes into the project's `AGENTS.md` or `CLAUDE.md`:

```md
- Shared engine services come from `@wawjs/3d-threejs-core`: events, logging, services, storage.
- Events: `engineEvents.on(name, handler)` returns an unsubscribe function: call it when the owner is destroyed.
  `engineEvents.publish(name, message)`. Event names are `<package>:<event>` (`scene:loaded`). Declare them by
  merging into `EngineEventMap`.
- Logging: `engineLog.info(category, message)`, never `console.log` in packages.
- Services: a service has a key (`createServiceKey<T>(name)`). `get` throws when it is missing, `tryGet` does not.
- Settings: `engineStorage()`, never `localStorage` directly. Keys are namespaced by package (`input.bindings`).
- Tests call `resetEngine()` in `afterEach`.
```

## Public API (`src/index.ts`)

### Events (`events.ts`)

```ts
type Unsubscribe = () => void;
type EventMap = object;
interface EngineEventMap {}          // merge your events into it (declaration merging)

class EventBus<TEvents extends EventMap = Record<string, unknown>> {
	constructor(log?: Logger);       // default engineLog; used to report failing subscribers
	on<K extends keyof TEvents & string>(type: K, handler: (message: TEvents[K]) => void): Unsubscribe;
	once<K ...>(type: K, handler: (message: TEvents[K]) => void): Unsubscribe;
	off<K ...>(type: K, handler: (message: TEvents[K]) => void): void;   // first subscription of the handler
	publish<K ...>(type: K, message: TEvents[K]): void;
	listenerCount<K ...>(type: K): number;
	clear<K ...>(type?: K): void;    // one name, or all
}

const engineEvents: EventBus<EngineEventMap & Record<string, unknown>>;
```

### Logging (`log.ts`)

```ts
type LogLevel = 'debug' | 'info' | 'warning' | 'error' | 'none';
interface LogEntry { level: Exclude<LogLevel, 'none'>; category: string; message: string; line: string; context?: unknown }
type LogSink = (entry: LogEntry) => void;

class Logger {
	minimumLevel: LogLevel;          // starts at defaultLogLevel()
	sink: LogSink;                   // starts as consoleSink
	reset(): void;                   // level and sink back to the defaults
	isEnabled(level: LogLevel): boolean;
	debug(category: string, message: string, context?: unknown): void;
	info(...): void; warning(...): void; error(...): void;
}

const engineLog: Logger;
const consoleSink: LogSink;
function defaultLogLevel(): LogLevel;   // 'info' when process.env.NODE_ENV === 'production', else 'debug'
```

### Services (`services.ts`)

```ts
interface ServiceKey<T> { readonly name: string }
function createServiceKey<T>(name: string): ServiceKey<T>;

class ServiceRegistry {
	register<T>(key: ServiceKey<T>, service: T): void;            // throws ServiceAlreadyRegisteredError
	replace<T>(key: ServiceKey<T>, service: T): T | undefined;    // set or overwrite, returns the previous one
	get<T>(key: ServiceKey<T>): T;                                // throws ServiceNotRegisteredError
	tryGet<T>(key: ServiceKey<T>): T | undefined;
	has(key: ServiceKey<unknown>): boolean;
	remove(key: ServiceKey<unknown>): boolean;
	clear(): void;
}

const engineServices: ServiceRegistry;
class ServiceNotRegisteredError extends Error { readonly key }
class ServiceAlreadyRegisteredError extends Error { readonly key }
```

### Storage (`storage.ts`)

```ts
interface StorageAdapter {
	hasKey(key: string): boolean;
	getString(key: string, fallback?: string): string | undefined;
	setString(key: string, value: string): void;
	getNumber(key: string, fallback?: number): number;    // fallback default 0
	setNumber(key: string, value: number): void;
	delete(key: string): void;
	save(): void;                                          // flush; a no-op for the adapters here
}

function getBoolean(storage, key, fallback = false): boolean;   // stored as 1 / 0
function setBoolean(storage, key, value): void;
function getJson<T>(storage, key, fallback: T): T;               // missing or unparsable gives the fallback
function setJson(storage, key, value: unknown): void;

class MemoryStorage implements StorageAdapter {}
class LocalStorageAdapter implements StorageAdapter {
	constructor(options?: { prefix?: string; storage?: StorageLike });   // throws if there is no localStorage
}
interface StorageLike { getItem; setItem; removeItem }          // the part of Storage that is used
function getLocalStorage(): StorageLike | undefined;            // undefined in Node, workers, blocked or full-quota-at-probe
function createDefaultStorage(options?: { prefix?: string }): StorageAdapter;   // local if it works, else memory

const storageKey: ServiceKey<StorageAdapter>;   // register your own storage under it
function engineStorage(): StorageAdapter;       // registered one, else a default made once
function resetDefaultStorage(): void;
```

### Reset (`reset.ts`)

```ts
function resetEngine(): void;   // clears engineEvents and engineServices, resets engineLog, forgets the default storage
```

## Usage rules

- Import only from `@wawjs/3d-threejs-core`, never from `dist/` or `src/`.
- Keep the unsubscribe function `on` returns and call it on teardown. A subscription made in a constructor or a
  `load` call and never stopped is a leak and a stale subscriber.
- Subscribers must not throw on purpose: a throw is logged at `error` and the other subscribers still run.
- Register a service once at startup. `register` twice throws; use `replace` only to swap on purpose (tests).
- Packages with a default (storage) read it through the function (`engineStorage()`), not a copy taken at import.
- Storage keys are `<package>.<name>`. Storage is for the player's own settings; progress and saves belong to
  `@wawjs/3d-threejs-save`.

## Traps

- Handlers are called in subscription order. Subscribing or unsubscribing inside a handler takes effect from the
  next publish: a handler removed during a publish may still be called once in that publish.
- Two `createServiceKey('x')` calls make two different keys. Share one key from one module.
- `LocalStorageAdapter` keeps a value in memory when a write fails (quota, private mode) and logs a warning; the
  value is lost on reload. `getLocalStorage()` returns `undefined` in Node, so `engineStorage()` is memory there.
- `resetEngine()` does not clear data already in `localStorage`.
- The `EngineEventMap` merge needs `declare module '@wawjs/3d-threejs-core'` in a file that is part of the
  compilation; without it `publish` accepts any name with `unknown` messages.
- Not here: the network, three.js objects, asynchronous storage.
