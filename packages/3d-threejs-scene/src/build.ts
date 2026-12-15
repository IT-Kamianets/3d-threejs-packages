import { Group, type Object3D } from 'three';
import { engineEvents, engineLog } from '@wawjs/3d-threejs-core';
import type { SceneBuildOptions } from './content.js';
import './events.js';
import { captureDocument } from './capture.js';
import { SCENE_HEADER_KEY } from './info.js';
import { assignSceneIds } from './ids.js';
import { LoadedScene } from './loaded-scene.js';
import type { SceneDocument, SceneObjectData } from './model.js';
import { applyTransform, buildContent, createNode, resolveNodeAsset } from './nodes.js';
import { SCHEMA_VERSION, schemaVersionProblem } from './versions.js';

const LOG = 'Scene';

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isAncestor = (maybeAncestor: Object3D, node: Object3D): boolean => {
	for (let current = node.parent; current; current = current.parent) {
		if (current === maybeAncestor) return true;
	}

	return false;
};

/** An empty document: no objects, the origin at zero, the current schema version. */
export const createEmptyScene = (sceneId = 'scene'): SceneDocument => ({
	schemaVersion: SCHEMA_VERSION,
	sceneId,
	units: 'meters',
	coordinateSystem: 'right-handed-y-up',
	origin: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
	objects: [],
});

/**
 * Builds a scene document into a `THREE.Group` hierarchy, the way the Unity `SceneLoader.Load` builds GameObjects.
 * It never throws for bad data: it builds what it can and logs the rest.
 *
 * - One Group per object, in the document's hierarchy (`parentId`), named after the object. The scene root carries
 *   the document's `origin`; every transform is relative to the parent, as in the document. The schema's space is
 *   the Three.js one (meters, right-handed, Y-up, forward is -Z), so nothing is converted.
 * - Every object gets a unique id, kept in `userData` (see `getSceneObjectInfo`): a missing or repeated one is
 *   replaced (`assignSceneIds`) and logged. An unknown `parentId` places the object at the root, with a warning.
 * - Surfaces (from `boundary`) and, when asked, volumes become meshes; hooks in the options replace them.
 * - `asset` ids go to `options.resolveAsset`; this package never loads assets itself.
 * - The document is copied: changing it afterwards does not change the scene. Fields this version does not know are
 *   kept for {@link captureScene}.
 *
 * Publishes `scene:loaded`. Dispose the result with `scene.dispose()`.
 */
export const buildScene = (
	document: SceneDocument,
	options: SceneBuildOptions = {},
): LoadedScene => {
	const source = (
		isRecord(document) ? structuredClone(document) : createEmptyScene()
	) as SceneDocument;
	const objects: unknown[] = Array.isArray(source.objects) ? source.objects : [];
	const { objects: _objects, ...header } = source;
	const sceneId =
		typeof source.sceneId === 'string' && source.sceneId !== '' ? source.sceneId : 'scene';
	const problem = schemaVersionProblem(source.schemaVersion);

	if (problem !== null) engineLog.warning(LOG, `Scene '${sceneId}': ${problem}.`);

	const root = new Group();

	root.name = sceneId;
	root.userData[SCENE_HEADER_KEY] = header;
	applyTransform(root, source.origin);

	const scene = new LoadedScene(root, options);
	// Entries that are not objects cannot be built: they are skipped, not counted.
	const entries = objects.filter(isRecord) as unknown as SceneObjectData[];

	if (entries.length !== objects.length) {
		engineLog.warning(
			LOG,
			`Scene '${sceneId}': ${objects.length - entries.length} entries of "objects" are not objects and were skipped.`,
		);
	}

	const { ids, changes } = assignSceneIds(entries);

	for (const change of changes) {
		engineLog.warning(
			LOG,
			`Scene '${sceneId}': object without a unique id (${change.from ?? 'null'}) is now '${change.to}'.`,
		);
	}

	// Create everything first, then parent: a child may come before its parent in the list.
	const nodes = entries.map((data, index) => createNode(data, ids[index] as string, index));
	const created = new Map<string, Group>();

	nodes.forEach((node, index) => {
		created.set(ids[index] as string, node);
		root.add(node);
	});

	nodes.forEach((node, index) => {
		const data = entries[index] as SceneObjectData;
		const parentId = data.parentId;

		if (typeof parentId !== 'string' || parentId === '') return;

		// A repeated parent id means its first holder, which kept the id.
		const parent = created.get(parentId);

		if (parent && parent !== node && !isAncestor(node, parent)) {
			parent.add(node);
		} else {
			engineLog.warning(
				LOG,
				`Scene '${sceneId}': parent '${parentId}' of '${ids[index]}' not found; placed at the root.`,
			);
		}
	});

	// Transforms are local to the parent, so apply them once the hierarchy is final.
	nodes.forEach((node, index) => {
		const data = entries[index] as SceneObjectData;

		applyTransform(node, data.transform);
		buildContent(scene, node, data);
		resolveNodeAsset(scene, node);
	});

	options.parent?.add(root);
	engineEvents.publish('scene:loaded', { scene });

	return scene;
};

/**
 * Builds the scene again, in place. Use it when the document changed a lot (a level reloaded from the server) or
 * to start from the saved state. With no `document` the current state of `scene` is captured and built again.
 * The old scene is disposed; the new root takes its place under the same parent. Returns the new scene.
 */
export const rebuildScene = (
	scene: LoadedScene,
	document?: SceneDocument,
	options?: SceneBuildOptions,
): LoadedScene => {
	// Captured before the old scene goes, without announcing a save nobody asked for.
	const next = document ?? captureDocument(scene);
	const parent = scene.root.parent ?? undefined;
	const rebuilt = buildScene(next, { ...scene.options, ...options, parent });

	scene.dispose();

	return rebuilt;
};
