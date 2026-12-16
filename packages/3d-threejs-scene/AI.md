# AI usage guide for @wawjs/3d-threejs-scene

Context for Codex, Claude Code, Cursor and other coding agents in a project that depends on
`@wawjs/3d-threejs-scene`. It is the TypeScript port of the Unity package `3d-unity-scene`, for scenes described by
`3d-scene-schema` (schema 1.1.0, 1.0.0 documents are read too). It depends on `@wawjs/3d-threejs-core`, `ajv`,
`ajv-formats` and has the peer dependency `three` (`^0.187.0`). It does not depend on the assets package.

## Agent instructions

Copy these notes into the project's `AGENTS.md` or `CLAUDE.md`:

```md
- Scenes are JSON documents of `3d-scene-schema`. Read them with `parseScene(text)` (a result, never a throw),
  build them with `buildScene(doc, options)`, save them with `captureScene(level)`.
- Check `result.ok` first. `ok: false` has a `reason` ('invalid-json', 'not-an-object', 'unsupported-version').
- Object ids are unique inside a built scene and live in `userData` (`getSceneObjectInfo(node).id`). Look objects up
  with `level.findById/findByTag/findByType`, not by name.
- An object's `asset` is an id this package only carries. Give `resolveAsset` to `buildScene`.
- Dispose a scene with `level.dispose()`. Await `level.ready` before relying on async assets.
- The schema space is the Three.js space: no handedness or axis conversion. Never convert.
- Tests call `resetEngine()` from core in `afterEach`.
```

## Convention: no conversion

The schema is meters, right-handed, Y-up, and an object faces its local -Z. That is the Three.js convention, so a
position, a quaternion and a scale in a document are copied into the `Object3D` as they are, and back. The Unity
package flips Z (Unity is left-handed, forward is +Z); here `CoordinateConversion` has no twin. A surface
(`boundary`) lies in the object's local X/Y plane and faces local -Z: a floor is rotated so its local -Z points up.
The generated surface geometry already has its normals and winding that way (and the default material is
double-sided). A test (`build.spec.ts`) checks a spawn marker facing the arena center and a floor facing up.

## Public API (`src/index.ts`)

### Types (`model.ts`)

```ts
interface UnknownFields { [field: string]: unknown }       // what the schema does not name is kept as unknown
interface Vector2Data { x; y }  interface Vector3Data { x; y; z }  interface QuaternionData { x; y; z; w }
interface Bounds3DData { min: Vector3Data; max: Vector3Data }
interface TransformData extends UnknownFields { position; rotation; scale? }
interface MetadataData extends UnknownFields { tags?: string[]; properties?: Record<string, unknown> }
const SEMANTIC_LABELS: readonly [...]                       // ROOM ... OTHER, GROUP, MARKER, PROP
type SemanticLabel
interface SceneObjectData extends UnknownFields {
	id: string; name?: string; type: SemanticLabel; parentId?: string | null; transform: TransformData;
	boundary?: Vector2Data[]; volume?: Bounds3DData; asset?: string; metadata?: MetadataData;
}
interface SceneHeader extends UnknownFields { schemaVersion; sceneId; createdAt?; updatedAt?; units: 'meters';
	coordinateSystem: 'right-handed-y-up'; origin: TransformData; metadata?: MetadataData }
interface SceneDocument extends SceneHeader { objects: SceneObjectData[] }
```

### Reading and validating (`validate.ts`)

```ts
interface SceneIssue { path: string; message: string; keyword?: string }       // path is a JSON Pointer
type ValidationResult = { valid: true } | { valid: false; errors: SceneIssue[] };
function validateScene(data: unknown): ValidationResult;                      // strict, Ajv 2020-12, all errors

type SceneParseFailure = 'invalid-json' | 'not-an-object' | 'unsupported-version';
type SceneParseResult =
	| { ok: true; scene: SceneDocument; valid: boolean; issues: SceneIssue[]; warnings: string[] }
	| { ok: false; reason: SceneParseFailure; message: string; issues: SceneIssue[] };
function parseScene(input: unknown): SceneParseResult;                        // string (JSON text) or a value
```

`parseScene` is tolerant like the Unity `Load`: a document that breaks the schema still comes back (`valid:
false`, `issues` say why) so a game can load what it understands. It refuses only non-JSON, a non-object, and a
newer schema major. A missing `schemaVersion` or a newer minor gives `warnings` (also logged) and unknown fields
stay in `scene`. `validateScene` is strict: unknown fields fail there (`additionalProperties`).

### Versions and ids (`versions.ts`, `ids.ts`, `schema-data.ts`)

```ts
const SCHEMA_VERSION = '1.1.0';  const SUPPORTED_SCHEMA_VERSIONS: readonly string[];
function schemaMajor(version: unknown): number;                                // -1 when unreadable
function schemaVersionProblem(version: unknown, known?: string): string | null; // null when readable
function assignSceneIds(objects): { ids: string[]; changes: { from: string | null; to: string }[] };
const sceneSchemaFiles: readonly Record<string, unknown>[];  const sceneSchemaId: string;  // the bundled schemas
```

`assignSceneIds`: the first holder of an id keeps it, a repeat becomes `id~2`, `id~3`, a missing id becomes
`object-1`, `object-2`, skipping taken ids.

### Building (`build.ts`, `content.ts`, `loaded-scene.ts`, `info.ts`)

```ts
function buildScene(document: SceneDocument, options?: SceneBuildOptions): LoadedScene;   // never throws
function rebuildScene(scene: LoadedScene, document?: SceneDocument, options?: SceneBuildOptions): LoadedScene;
function createEmptyScene(sceneId?: string): SceneDocument;

interface SceneBuildOptions {
	parent?: Object3D;                       // the root is added here
	buildSurfaces?: boolean;                 // default true
	buildVolumes?: boolean;                  // default false (wireframe boxes)
	surfaceMaterial?: Material;              // default: a shared grey double-sided MeshStandardMaterial
	surfaceMaterialFor?: (info: SceneObjectInfo) => Material | null | undefined;
	createSurface?: (r: SurfaceRequest) => Object3D | null | undefined;   // object = use it, null = none, undefined = default
	createVolume?: (r: VolumeRequest) => Object3D | null | undefined;
	resolveAsset?: AssetResolver;            // (assetId, info) => Object3D | null | undefined | Promise<...>
}

class LoadedScene {
	readonly root: Group;                    // carries the document's origin; place it in your scene
	readonly options: SceneBuildOptions;
	get sceneId(): string;
	get ready(): Promise<void>;              // async assets arrived or failed; never rejects
	get objects(): Object3D[];               // scene objects, parents first, asset content left out
	findById(id: string): Object3D | undefined;
	findByTag(tag: string): Object3D[];
	findByType(type: SemanticLabel): Object3D[];
	addObject(init: NewSceneObject, parentId?: string | null): Group;   // publishes scene:object-added
	removeObject(id: string): boolean;                                  // with its children; scene:object-removed
	capture(options?: CaptureOptions): SceneDocument;
	dispose(): void;                         // idempotent; scene:disposed
}

interface SceneObjectInfo { id; type: string; asset?: string; tags: string[]; order?: number; source?: SceneObjectData }
function getSceneObjectInfo(node: Object3D): SceneObjectInfo | undefined;   // userData['itkpScene']
function hasTag(node, tag): boolean;  function getTagValue(node, key): string | undefined;   // 'team:a' -> 'a'
function collectSceneObjects(root: Object3D): Object3D[];
function createSurfaceGeometry(boundary: readonly Vector2Data[]): BufferGeometry | null;
function createVolumeMesh(volume: Bounds3DData, material?: Material): Mesh;
function createDefaultSurfaceMaterial(): Material;
const SCENE_OBJECT_KEY, SCENE_HEADER_KEY, ASSET_CONTENT_KEY, GENERATED_KEY;   // userData keys
```

`rebuildScene` captures the current state when no document is given, disposes the old scene and builds a new one
under the same parent (it publishes `scene:loaded` and `scene:disposed`, not `scene:saved`).

### Saving (`capture.ts`)

```ts
interface CaptureOptions { now?: Date }                                       // the updatedAt time, for tests
function captureScene(input: LoadedScene | Object3D, options?: CaptureOptions): SceneDocument;   // scene:saved
function captureSceneJson(input: LoadedScene | Object3D, options?: CaptureOptions): string;
```

### Events (`events.ts`)

Merged into core's `EngineEventMap` by module augmentation (`SceneEventMap`):

```ts
'scene:loaded':         { scene: LoadedScene }
'scene:object-added':   { scene: LoadedScene; object: Object3D; id: string }
'scene:object-removed': { scene: LoadedScene; id: string }          // once per removed object, children included
'scene:saved':          { sceneId: string; document: SceneDocument }
'scene:disposed':       { sceneId: string }
```

## Usage rules

- Import only from `@wawjs/3d-threejs-scene`. Keep `three` as one copy in the app (it is a peer dependency).
- Check `parseScene(...).ok` before `buildScene`; `buildScene` itself accepts any document and repairs what it can.
- Put the root in the scene with `options.parent` or `scene.add(level.root)`. Call `level.dispose()` when the
  level goes away: it disposes the geometry and the default material this package made. Asset content belongs to
  whoever resolved it.
- A hook result (`createSurface`, `createVolume`, `resolveAsset`) is never disposed by the scene.
- Change what is saved through the objects: `position`, `quaternion`, `scale`, `name`, `getSceneObjectInfo(node).tags`
  and `.asset`, `addObject`, `removeObject`. Boundaries, volumes, metadata properties and unknown fields are saved
  from the loaded document.
- Transforms are saved relative to the nearest ancestor that is a scene object (or the root), also when a plain
  `Object3D` sits between them. Keep the root's own transform as the document's `origin`.
- New objects get ids from `addObject`; never write `userData` ids by hand.

## Traps

- `userData` holds a copy of the loaded object (`source`). Changing the original document after `buildScene` does
  not change the scene.
- `scene.ready` waits for the assets requested so far; an asset that fails is logged (`[Scene]`, warning) and the
  object stays empty.
- `findById` is a cache with a check: a node removed by hand with `removeFromParent()` is not found any more, but
  no `scene:object-removed` is published (use `removeObject`).
- Scale is saved only when it is not one, or when the loaded object had a scale. An unnamed object stays unnamed.
- `updatedAt` is written in UTC to the second. `createdAt` is kept.
- Scene objects inside content that `resolveAsset` returned (flagged with `ASSET_CONTENT_KEY`) are not objects of
  the document.
- Unknown `type` strings are built and saved as they are.
- The bundled schemas are `schemas/v1/*.json`, byte copies of `3d-scene-schema`; `src/schema-data.ts` mirrors them
  for browsers (a spec checks that they match). When the schema changes, copy the files, regenerate the mirror and
  update the types in `model.ts`.

## What the Unity package has that this one skips

- `CoordinateConversion` (left-handed Unity space): not needed, the spaces are the same.
- Colliders (`MeshCollider`, `BoxCollider`, triggers for markers): Three.js has no physics. The surface and volume
  meshes are there for your physics or raycasting library; invisible walls are meshes with `visible = false`.
- `PolygonTriangulator`: `THREE.ShapeGeometry` triangulates concave outlines.
- `SceneObject` as a component and `LoadedScene` as a MonoBehaviour: here plain `userData` and a plain class.
- `ISceneAssetResolver`: the `resolveAsset` function option (async allowed).
- Unity Editor tooling and Editor tests, and "inactive objects are left out of a save" (a Three.js `visible = false`
  object is hidden, not deleted, so it is saved).
- Not here, as in the Unity package: cameras, lights, materials, behaviors, partial scene updates.
