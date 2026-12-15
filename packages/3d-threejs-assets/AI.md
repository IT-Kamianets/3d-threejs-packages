# AI usage guide for @wawjs/3d-threejs-assets

Context for Codex, Claude Code, Cursor and other coding agents in a project or package that depends on
`@wawjs/3d-threejs-assets`. It is the Three.js port of the Unity package `3d-unity-assets`. It reads asset
libraries of `3d-asset-schema` v1 and loads glTF/GLB models, textures and materials. Dependencies:
`@wawjs/3d-threejs-core`, `ajv`, `ajv-formats`; peer `three` `^0.187.0`.

## Agent instructions

Copy these notes into the project's `AGENTS.md` or `CLAUDE.md`:

```md
- Assets come from `@wawjs/3d-threejs-assets`: an `AssetLibrary` of asset ids and an `AssetLoader`.
- Read a library with `parseAssetLibrary` or `library.addFromUrl`. Both give a result value, never throw.
- Place a model with `loader.acquire(id)` and give it back with `loader.release(handle)`. Never `dispose`
  geometries or materials of a loaded asset yourself and never `scene.remove` without `release`.
- Check `result.status` of every load: `loaded`, `not-found`, `blocked-source`, `failed`, `cancelled`.
- Keep `three` as a peer: one copy of three.js in the app.
```

## Public API (`src/index.ts`)

### Types of the schema (`types.ts`)

`AssetKind` (`'model' | 'material' | 'texture' | 'audio'`), `AssetFormat`, `Vector3Data`, `Bounds3DData`,
`ColorData` (sRGB 0..1, optional `a`), `AssetMetadata`, `AssetSource { uri, format }`, `AssetMaterialData`
(`baseColor`, `baseColorTexture`, `metallic`, `roughness`, `emission`, `transparent`), `PlaceholderShape`,
`AssetPlaceholder { shape, color? }`, `AssetDefinition { id, name?, kind, source?, material?, materials?, bounds?,
placeholder?, metadata? }`, `AssetLibraryData { schemaVersion: '1.0.0', libraryId, units: 'meters', assets, metadata? }`.
They follow `schema/v1/*.json`; change the schema first.

### Validation (`validate.ts`)

```ts
interface AssetValidationIssue {
	path: string;
	message: string;
	keyword: string;
} // path is a JSON Pointer
interface AssetValidationResult {
	valid: boolean;
	errors: AssetValidationIssue[];
	warnings: AssetValidationIssue[];
}
type ParseAssetLibraryResult =
	| { ok: true; library: AssetLibraryData; warnings: AssetValidationIssue[] }
	| { ok: false; errors: AssetValidationIssue[] };

function validateAssetLibrary(data: unknown): AssetValidationResult; // never throws
function parseAssetLibrary(input: unknown): ParseAssetLibraryResult; // JSON text or a parsed value; never throws
const assetSchemas: readonly Record<string, unknown>[]; // the bundled schemas (common, asset, library)
```

Unknown fields break the schema (`additionalProperties: false`) but are reported as `warnings` and stay in the
returned object, so a library written by a newer tool still loads. `valid` is false when there are warnings.

### Sources (`sources.ts`)

```ts
type ResolveSourceResult = { ok: true; url: string } | { ok: false; reason: string };
function resolveSource(baseUrl: string | undefined, uri: string): ResolveSourceResult;
function hasScheme(text: string): boolean;
function folderOf(url: string): string; // 'https://h/a/lib.json' gives 'https://h/a/'
```

A relative `uri` must stay inside `baseUrl` (a folder path or an absolute URL); an absolute one must be `https:`.
Blocked: `file:`, `http:`, `data:`, `blob:`, `javascript:`, `//host`, rooted paths (`/x`), drive paths, `..` escapes
(also encoded as `%2e%2e` or `%2f`), a missing base for a relative path.

### Library (`library.ts`)

```ts
class AssetLibrary {
	readonly size: number;
	add(library: AssetLibraryData, baseUrl: string | undefined): AddLibraryResult;
	addFromUrl(
		url: string,
		options?: { fetch?: typeof fetch; signal?: AbortSignal },
	): Promise<LibraryLoadResult>;
	has(id: string): boolean;
	get(id: string): AssetDefinition | undefined;
	ids(kind?: AssetKind): string[];
	libraryOf(id: string): string | undefined;
	resolve(id: string): ResolveAssetResult; // { ok: true, definition, url } | { ok: false, status: 'not-found' | 'blocked-source', reason }
	onChange(handler: (ids: readonly string[]) => void): () => void; // replaced or removed ids; returns unsubscribe
	removeLibrary(libraryId: string): string[];
	clear(): void;
}
interface AddLibraryResult {
	libraryId;
	added: string[];
	replaced: string[];
	skipped: { id; reason }[];
	blockedSources: { id; reason }[];
}
type LibraryLoadResult =
	| { status: 'loaded'; library; result: AddLibraryResult; warnings }
	| { status: 'invalid'; errors }
	| { status: 'failed'; reason }
	| { status: 'cancelled' };
```

Ids are unique across libraries: a later library replaces an earlier definition with a warning. An asset that cannot
be used (no id, unknown kind, texture or sound without a source, material without values) is skipped and listed. A
blocked source keeps the asset defined; loading it answers `blocked-source`. `addFromUrl` resolves sources against
the URL's folder. `resolve(id).url` is `undefined` for a model that has only a placeholder.

### Loader (`loader.ts`)

```ts
class AssetLoader {
	constructor(options?: AssetLoaderOptions);
	readonly library: AssetLibrary;
	unloadWhenUnused: boolean; // default true
	timeoutMs: number; // default 30000, 0 = no limit
	load(id: string, options?: LoadOptions): Promise<LoadResult>;
	acquire(id: string, options?: LoadOptions): Promise<AcquireResult>;
	acquirePlaceholder(id: string): AssetHandle; // never fails
	release(target: AssetHandle | Object3D): boolean; // false when it is not a live handle (for example twice)
	referenceCount(id: string): number;
	isLoaded(id: string): boolean;
	unload(id: string): boolean;
	unloadAll(): void;
	dispose(): void;
}
interface AssetLoaderOptions {
	library?: AssetLibrary;
	fetch?: typeof fetch;
	timeoutMs?: number;
	gltfLoader?: GltfLoaderLike; // your own, with Draco/KTX2/Meshopt set up
	configureGltfLoader?: (loader: GLTFLoader) => void; // or set them up on the default one
	textureLoader?: TextureLoaderLike; // default THREE.TextureLoader
	unloadWhenUnused?: boolean;
	events?: Pick<typeof engineEvents, 'publish'>;
}
interface LoadOptions {
	signal?: AbortSignal;
	timeoutMs?: number;
}

type LoadResult = LoadedAsset | LoadFailure;
type LoadedAsset =
	// all have status 'loaded', id, cached, url?
	| { kind: 'model'; value: Object3D; animations: readonly AnimationClip[] }
	| { kind: 'texture'; value: Texture }
	| { kind: 'material'; value: Material };
interface LoadFailure {
	status: 'not-found' | 'blocked-source' | 'failed' | 'cancelled';
	id: string;
	reason: string;
	error?: unknown;
}
type AcquireResult = { status: 'loaded'; id: string; handle: AssetHandle } | LoadFailure;
interface AssetHandle {
	readonly id;
	readonly object: Object3D;
	readonly animations;
	readonly placeholder: boolean;
	readonly released: boolean;
}
```

What `load` does by kind: model gives the cached prototype; texture gives a `Texture` (sRGB); material builds a
`MeshStandardMaterial` from the library values (metallic default 0, roughness default 0.5, `baseColorTexture` loaded
as a texture asset); audio answers `failed` (use `library.resolve(id).url` and your own audio code). A model's
`materials` list replaces its own materials: material `i` goes to slot `i` of each mesh. A model with only a
placeholder gives a `Group` holding the placeholder mesh.

### Resolver (`resolver.ts`)

```ts
type AssetResolver = (id: string) => Promise<Object3D>;
const assetLoaderKey: ServiceKey<AssetLoader>;
function createAssetResolver(loader: AssetLoader): AssetResolver;
const resolveAsset: AssetResolver; // uses the loader registered under assetLoaderKey
```

This is the hook the scene package calls. It always resolves: the model clone, else the placeholder, else a magenta
box. Release the object with `loader.release(object)`.

### Placeholder (`placeholder.ts`)

```ts
function buildPlaceholder(definition: AssetDefinition | undefined, missing: boolean): Mesh;
function toThreeColor(color: ColorData): Color; // sRGB schema color to a three.js color
```

### Events (`events.ts`), merged into `EngineEventMap`

`assets:loaded { id, kind, url? }` (once per real load, not for cache hits), `assets:failed { id, status, reason }`,
`assets:unloaded { id }`, `assets:library-added { libraryId, added, skipped }`.

## Usage rules

- Place a model only through `acquire` (or `resolveAsset`) and give it back with `release`. The clones share
  geometries, materials and textures; the last `release` of an id disposes them and drops the model from the cache.
- Do not change or dispose the values `load` returns: they are shared and owned by the loader.
- Read `status` of every result. `cancelled` and `failed` are normal outcomes (a scene was closed, the network went
  away), not bugs.
- One `AssetLoader` per app, registered under `assetLoaderKey`. Call `loader.dispose()` on teardown.
- Tests: use a fake `fetch` and a fake `textureLoader` (options), and call `resetEngine()` in `afterEach`. No
  network or WebGL is needed.
- Subscribe to events through `engineEvents` and keep the unsubscribe function.

## Differences from `3d-unity-assets`

- Same ideas: ids resolve through libraries, sources stay inside the library or are https, every load answers,
  placed models are reference counted, a later library replaces an id, the placeholder shows for a model that is
  not made or cannot load.
- `acquire` / `release` with handles instead of `Instantiate` and a component on the object; `unloadWhenUnused`
  keeps its name.
- Results are values (`status`), not callbacks with `null`.
- Cancel with `AbortSignal` and a `timeoutMs`; overlapping requests for one id are merged.
- Y is up and +Z is the front in both; three.js is right handed like glTF, so there is no x flip.
- Skipped on purpose: `AssetCatalog` (Unity prefabs, materials and clips made in the editor), the Unity Editor
  tools and tests, glTFast, URP shaders and keywords, `StreamingAssets` and `jar:file://` paths, the MonoBehaviour
  runner, and loading AudioClips (an `audio` package comes later; use `library.resolve(id)` for the URL).

## Traps

- `three` must be one copy: `instanceof` checks (`release(object)`) fail across two copies.
- A glTF file can reference other files (`.bin`, images). With the default loader a nested URL is allowed only when
  it is `data:`, `blob:`, `https:` or inside the model's folder without `..`; anything else cannot load and the
  model answers `failed`. A loader you pass in with `gltfLoader` is not filtered: you take that on.
- `addFromUrl` follows a redirect of the library file: its sources resolve against the final URL. A model's nested
  files resolve against the URL the library declared, not against a redirect target.
- Textures are read with `THREE.TextureLoader` (an `<img>`), which cannot be aborted: a cancelled or timed out
  texture answers at once and the image, when it arrives, is disposed.
- A glTF parse cannot be aborted either; a timeout answers `failed` at once and a model that finishes later is freed.
- `unload(id)` on a model with live handles frees the shared resources under them. Release the handles too.
- Material and texture assets are not reference counted; they stay until `unload(id)` or `dispose()`.
- Animations are returned as clips, not cloned; create your own `AnimationMixer` per handle.
- A library `libraryId`, `units` and `schemaVersion` are checked by the schema only: `parseAssetLibrary` fails for
  another `schemaVersion`.
- The bundled schemas are generated into `src/schemas.ts` (`npm run schemas -w @wawjs/3d-threejs-assets`, then
  prettier) after `schemas/*.json` change; a spec fails when they differ.
- Not here: audio loading, LOD, Draco/KTX2 decoders, an HTTP cache of your own (the browser cache is used).
