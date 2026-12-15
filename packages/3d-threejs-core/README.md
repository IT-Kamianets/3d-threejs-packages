# @wawjs/3d-threejs-core

The foundation of the IT Kamianets 3D Engine for Three.js, the web counterpart of
[`3d-unity-core`](https://github.com/IT-Kamianets/3d-unity-core). Every other `@wawjs/3d-threejs-*` package builds
on it. It has no dependencies and does not need `three`.

```sh
npm i @wawjs/3d-threejs-core
```

- **Events:** a typed event bus. Parts that should not know each other (the game core and the HUD) talk through it.
- **Logging:** a category and a minimum level, with a sink you can replace.
- **Services:** a small registry, so a game replaces a default (a cloud storage, a test double) in one line.
- **Storage:** the player's own settings on this device (key bindings, volumes) in memory or `localStorage`.

## Events

```ts
import { engineEvents } from '@wawjs/3d-threejs-core';

// Describe your events once; the types are then checked everywhere.
declare module '@wawjs/3d-threejs-core' {
	interface EngineEventMap {
		'round:ended': { winner: number };
	}
}

const stop = engineEvents.on('round:ended', ({ winner }) => showWinner(winner));
engineEvents.publish('round:ended', { winner: 1 });
stop(); // when the HUD is destroyed
```

A failing subscriber is logged and does not stop the others. Subscribing or unsubscribing inside a handler takes
effect from the next publish. Events stay on this page; they do not cross the network.

## Logging

```ts
import { engineLog } from '@wawjs/3d-threejs-core';

engineLog.info('Arena', 'Round 3 started'); // [Arena] Round 3 started
engineLog.minimumLevel = 'warning'; // debug, info, warning, error, none
engineLog.sink = entry => send(entry.line); // default: console
```

The level starts at `debug`, or `info` when `process.env.NODE_ENV` is `production`.

## Services

```ts
import { createServiceKey, engineServices } from '@wawjs/3d-threejs-core';

const clockKey = createServiceKey<{ now(): number }>('clock');

engineServices.register(clockKey, { now: () => performance.now() });
engineServices.get(clockKey).now(); // throws ServiceNotRegisteredError if missing
engineServices.tryGet(clockKey); // undefined if missing
engineServices.replace(clockKey, fakeClock); // on purpose, for example in a test
```

## Storage

```ts
import { engineStorage, getJson, setJson } from '@wawjs/3d-threejs-core';

const storage = engineStorage(); // localStorage, or memory where there is none
storage.setNumber('camera.sensitivity', 1.4);
setJson(storage, 'input.bindings', { jump: 'Space' });
getJson(storage, 'input.bindings', {});
```

To use your own storage, register it: `engineServices.register(storageKey, myStorage)`. Writes to `localStorage`
can fail (full quota, private mode): the adapter logs a warning and keeps the value for this session.

## Tests

Call `resetEngine()` in `afterEach`: it clears subscribers and services and restores the log level, as the Unity
packages do when Play mode starts.

## Versions

`0.<three minor>.y`: `0.187.x` goes with three.js 0.187. See the repository `AGENTS.md`.
