# @wawjs/3d-threejs-save

Save games for the IT Kamianets 3D Engine on Three.js, the web counterpart of
[`3d-unity-save`](https://github.com/IT-Kamianets/3d-unity-save). One versioned JSON save per slot, written
safely, with a clear answer when a save is missing, damaged or from a newer version. It does not need `three`.

```sh
npm i @wawjs/3d-threejs-save
```

A save is the **envelope** of [`3d-save-schema`](https://github.com/IT-Kamianets/3d-save-schema) (`schemaVersion`,
`gameId`, `slotId`, `savedAt`, `payloadVersion`, `payload`), so a save made by the Unity game has the same shape.
The **payload** is yours: this package never looks inside it.

## Use

```ts
import { SaveStore } from '@wawjs/3d-threejs-save';

const saves = new SaveStore({ gameId: 'hippodrome', payloadVersion: 2 });

saves.save('default', { wins: 2, bestLapSeconds: 21.4 });

const result = saves.load<{ wins: number; bestLapSeconds: number }>('default');

switch (result.status) {
	case 'ok':
		start(result.payload);
		break;
	case 'missing': // nothing saved yet
		startFresh();
		break;
	case 'corrupt': // damaged; the text is kept aside, result.backupAvailable says if loadBackup can help
		startFresh();
		break;
	case 'newer-version': // saved by a newer game: do not overwrite it
		tellThePlayer(result.message);
		break;
	case 'invalid-id': // a bad slot name, or the save belongs to another game
		break;
}
```

`save` and `load` never throw. `save` returns `{ ok: true, envelope }` or `{ ok: false, reason, message }`.

## Safe writes

On the web a write can fail (a full quota) or be cut off (the tab closes). A save is written under a temporary key
and read back, the previous good save is copied to a backup key, and only then the new save replaces the old one.
If a step fails, the previous save is put back. So the player loses at most the newest save, never the old one.
`loadBackup(slot)` reads the previous save; `delete(slot)` removes the save, the backup and the leftovers.

## Old saves

```ts
saves
	.migrate(1, 2, payload => ({ ...payload, coins: 0 }))
	.load('default'); // a version 1 file comes back as version 2
```

A load does not rewrite the file; call `save` to store the migrated payload.

## Validate

`validateSave(value)` checks an envelope against the bundled `schemas/save.schema.json` (JSON Schema 2020-12, Ajv).
It is strict (an unknown field is an error); reading a save keeps unknown fields instead.

## Where saves live

In the core `StorageAdapter`: `engineStorage()` by default (`localStorage`, or memory where there is none), or your
own through `new SaveStore({ gameId, storage })` or by registering it under core's `storageKey`. The core storage is
synchronous, so a cloud or IndexedDB save is not part of this package yet.

Events on the core bus: `save:saved`, `save:loaded`, `save:corrupt`, `save:failed`, `save:deleted`.

See `AI.md` for the full API.
