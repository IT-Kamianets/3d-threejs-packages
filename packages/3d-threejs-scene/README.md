# @wawjs/3d-threejs-scene

Scene documents for Three.js, the web counterpart of
[`3d-unity-scene`](https://github.com/IT-Kamianets/3d-unity-scene). It reads and writes scenes described by
[`3d-scene-schema`](https://github.com/IT-Kamianets/3d-scene-schema) (the same JSON Unity, Unreal and the tools
use), turns them into a `THREE.Group` hierarchy and writes the changes back.

```sh
npm i @wawjs/3d-threejs-scene three
```

`three` is a peer dependency (`^0.187.0`). Everything else comes with the package, including the JSON Schemas.

**Scene document -> Three.js scene -> scene document.** The scene schema stays the source of truth; Three.js is
one runtime that shows it.

## Read and check a document

Bad data never throws. You get a result.

```ts
import { parseScene, validateScene } from '@wawjs/3d-threejs-scene';

const result = parseScene(jsonText); // JSON text or an already parsed value
if (!result.ok) {
	console.warn(result.reason, result.message); // 'invalid-json' | 'not-an-object' | 'unsupported-version'
} else {
	result.valid; // does it follow the schema exactly?
	result.issues; // when not: where and why (path, message, keyword)
	result.scene; // the document, unknown fields included
}

validateScene(value); // { valid: true } or { valid: false, errors: [...] }, Ajv 2020-12 against the bundled schema
```

A document of a newer schema major is refused (`unsupported-version`). A newer minor is read and its extra fields
are kept.

## Build a scene

```ts
import { buildScene } from '@wawjs/3d-threejs-scene';

const level = buildScene(result.scene, {
	parent: threeScene,
	resolveAsset: id => assets.load(id), // Object3D or a Promise of one
});
await level.ready; // the async assets have arrived

for (const spawn of level.findByTag('spawn')) {
	getTagValue(spawn, 'team'); // 'a' for the tag "team:a"
}
level.findById('floor');
```

- One `Group` per object, in the document's hierarchy. Positions are relative to the parent, as in the document.
- Every object has a unique id, kept in `userData` (`getSceneObjectInfo(node)`). A missing or repeated id is replaced
  and logged.
- Surfaces (`boundary`) become meshes, volumes become wireframe boxes when you ask (`buildVolumes: true`). Replace
  either with `createSurface` and `createVolume`, or set `surfaceMaterial` and `surfaceMaterialFor`.
- An object's `asset` is an id only: your game or `@wawjs/3d-threejs-assets` turns it into an `Object3D` in
  `resolveAsset`. This package does not load assets.
- No conversion between the document and Three.js: both are meters, right-handed, Y-up, and an object faces its
  local -Z.

## Change and save

```ts
import { captureScene } from '@wawjs/3d-threejs-scene';

level.findById('crate')?.position.set(4, 0, 2);
level.removeObject('barrel');
level.addObject({ type: 'MARKER', metadata: { tags: ['spawn'] } }, 'spawns');

const document = captureScene(level); // or level.capture()
```

Moved objects are saved with their new transforms, removed ones are left out, added ones are included. Ids,
boundaries, volumes, metadata and every field this version does not know survive the round trip.

## Events

`scene:loaded`, `scene:object-added`, `scene:object-removed`, `scene:saved` and `scene:disposed` go through the
event bus of `@wawjs/3d-threejs-core`:

```ts
import { engineEvents } from '@wawjs/3d-threejs-core';

const stop = engineEvents.on('scene:loaded', ({ scene }) => hud.show(scene.sceneId));
```

## Tests and the schemas

The schemas are in `schemas/v1` (also importable as `@wawjs/3d-threejs-scene/schemas/v1/scene.schema.json`). A spec
checks them against the `3d-scene-schema` repository when it sits next to this one.

## Versions

`0.<three minor>.y`: `0.187.x` goes with three.js 0.187. See the repository `AGENTS.md`.
