# @wawjs/3d-threejs-assets

The asset layer of the IT Kamianets 3D Engine for Three.js, the web counterpart of
[`3d-unity-assets`](https://github.com/IT-Kamianets/3d-unity-assets). It reads asset libraries written to
[`3d-asset-schema`](https://github.com/IT-Kamianets/3d-asset-schema), so a library made for Unity loads in the
browser and the other way round, and it loads the models and textures they describe.

```sh
npm i @wawjs/3d-threejs-assets three
```

Peer dependency: `three` `^0.187.0`. Depends on `@wawjs/3d-threejs-core`.

- **Libraries:** `parseAssetLibrary` and `validateAssetLibrary` check a document against the bundled JSON Schema
  (Ajv, 2020-12). A bad document gives a result, not an exception. Unknown fields are kept.
- **Ids:** `AssetLibrary` resolves an asset id such as `props/crate-wood` to its metadata and its file.
- **Loading:** `AssetLoader` loads glTF/GLB models, textures and materials. Every load answers: `loaded`,
  `not-found`, `blocked-source`, `failed` or `cancelled`. It never hangs and never throws.
- **Safe sources:** a file must be inside the library's base path or an `https:` URL. `file:`, `http:`, `data:`,
  `../` and rooted paths are blocked.
- **No leaks:** models you place are reference counted. The geometries, materials and textures are disposed when
  the last instance is released.

## Load a library and a model

```ts
import { AssetLibrary, AssetLoader } from '@wawjs/3d-threejs-assets';

const library = new AssetLibrary();
const result = await library.addFromUrl('/assets/props.library.json'); // sources are relative to that folder
if (result.status !== 'loaded') console.warn(result);

const loader = new AssetLoader({ library, timeoutMs: 15000 });

const crate = await loader.acquire('props/crate-wood');
if (crate.status === 'loaded') {
	scene.add(crate.handle.object); // a clone: place it, move it, scale it
	// later, when it leaves the scene:
	loader.release(crate.handle);
} else {
	console.warn(crate.status, crate.reason); // not-found, blocked-source, failed or cancelled
}
```

A library that is already in memory is added with `library.add(data, '/assets/')`. The second argument is the base
path that relative sources are resolved against.

## Placeholders

A model can have a `placeholder` (a box, sphere or capsule sized to its `bounds`). A model with only a
placeholder loads at once. `loader.acquirePlaceholder(id)` gives the stand-in of any id (a magenta box when the
asset is unknown), for showing something while a model loads or when it fails.

## Cancel, timeout, cache

```ts
const controller = new AbortController();
const pending = loader.load('textures/wood', { signal: controller.signal, timeoutMs: 5000 });
controller.abort(); // pending resolves with { status: 'cancelled' }
```

- Requests for one id that overlap are merged into one network request. Cancelling one caller does not stop the
  others; the work stops when nobody waits.
- A timeout answers `failed` with the reason `timed out after N ms`.
- A loaded asset stays cached. A model is freed when its last placed instance is released
  (`unloadWhenUnused`, on by default). `loader.unload(id)` frees one now, `loader.dispose()` frees all.

## For the scene package

`resolveAsset` has the shape `(id: string) => Promise<THREE.Object3D>` that the scene loader calls to put a model
into a scene object. It always resolves (a placeholder or a stand-in when the model cannot load).

```ts
import { engineServices } from '@wawjs/3d-threejs-core';
import { assetLoaderKey, createAssetResolver, resolveAsset } from '@wawjs/3d-threejs-assets';

engineServices.register(assetLoaderKey, loader);
const object = await resolveAsset('props/crate-wood'); // or createAssetResolver(loader)
loader.release(object); // when the scene object is destroyed
```

## Events

`assets:loaded`, `assets:failed`, `assets:unloaded` and `assets:library-added` go through the core event bus
(`engineEvents.on('assets:failed', ...)`), typed by merging into `EngineEventMap`.

## Draco, KTX2, Meshopt

They are not dependencies. Set them up on your own loader and pass it in, or configure the default one:

```ts
const loader = new AssetLoader({
	library,
	configureGltfLoader: gltf => gltf.setDRACOLoader(myDracoLoader),
});
```

## Schemas

The JSON Schemas of `3d-asset-schema` v1 are bundled in `schemas/` with their original `$id`s. A spec checks that
they are identical to the ones in the schema repository and that every example of it validates.

## Versions

`0.<three minor>.y`: `0.187.x` goes with three.js 0.187. See the repository `AGENTS.md`.
