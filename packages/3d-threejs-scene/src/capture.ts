import { Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import { engineEvents } from '@wawjs/3d-threejs-core';
import './events.js';
import {
	collectSceneObjects,
	getSceneHeader,
	getSceneObjectInfo,
	type SceneObjectInfo,
} from './info.js';
import type { LoadedScene } from './loaded-scene.js';
import type {
	MetadataData,
	SceneDocument,
	SceneObjectData,
	TransformData,
	Vector3Data,
} from './model.js';
import { placeholderName } from './nodes.js';
import { SCHEMA_VERSION } from './versions.js';

export interface CaptureOptions {
	/** The time written to `updatedAt`. Default: now. */
	now?: Date;
}

const isOne = (v: Vector3): boolean =>
	Math.abs(v.x - 1) < 1e-9 && Math.abs(v.y - 1) < 1e-9 && Math.abs(v.z - 1) < 1e-9;

/** The numbers of `v` on top of the loaded component, so a field inside it that this version does not know stays. */
const vec = (v: Vector3, loaded?: Vector3Data): Vector3Data => ({
	...loaded,
	x: v.x,
	y: v.y,
	z: v.z,
});

/**
 * A transform from numbers. The loaded transform's unknown fields stay; `scale` is written when it is not one, or
 * when the loaded document had one.
 */
const toTransformData = (
	position: Vector3,
	rotation: Quaternion,
	scale: Vector3,
	loaded: TransformData | undefined,
): TransformData => {
	const data = {
		...(loaded ?? {}),
		position: vec(position, loaded?.position),
		rotation: {
			...loaded?.rotation,
			x: rotation.x,
			y: rotation.y,
			z: rotation.z,
			w: rotation.w,
		},
	} as TransformData;

	if (!isOne(scale) || loaded?.scale !== undefined) data.scale = vec(scale, loaded?.scale);
	else delete data.scale;

	return data;
};

/**
 * The transform of `node` as seen from `relativeTo`. When `relativeTo` is the node's parent these are the local
 * numbers, exactly. Otherwise (a plain Object3D lies between, or the node was moved under another) it is worked
 * out from the world matrices.
 */
const relativeTransform = (
	node: Object3D,
	relativeTo: Object3D,
	loaded: TransformData | undefined,
): TransformData => {
	if (node.parent === relativeTo) {
		return toTransformData(node.position, node.quaternion, node.scale, loaded);
	}

	relativeTo.updateWorldMatrix(true, false);
	node.updateWorldMatrix(true, false);

	const matrix = new Matrix4().copy(relativeTo.matrixWorld).invert().multiply(node.matrixWorld);
	const position = new Vector3();
	const rotation = new Quaternion();
	const scale = new Vector3();

	matrix.decompose(position, rotation, scale);

	return toTransformData(position, rotation, scale, loaded);
};

const metadataFor = (
	info: SceneObjectInfo,
	loaded: MetadataData | undefined,
): MetadataData | undefined => {
	const hasOther = !!loaded && Object.keys(loaded).some(key => key !== 'tags');

	if (info.tags.length === 0 && !hasOther && loaded?.tags === undefined) return undefined;

	const metadata: MetadataData = { ...loaded };

	if (info.tags.length > 0 || loaded?.tags !== undefined) metadata.tags = [...info.tags];

	return metadata;
};

/** The `updatedAt` text: UTC, to the second (`2026-12-16T10:00:00Z`). */
const timestamp = (date: Date): string => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

const rootOf = (input: LoadedScene | Object3D): Object3D =>
	'root' in input && 'findById' in input ? input.root : input;

/**
 * Writes the objects as they are now back into a document: the round trip `document -> THREE -> document`.
 *
 * - Moved objects get their new transforms, removed ones are left out, objects added with `scene.addObject` are
 *   included. Transforms are relative to the parent scene object (or the scene root), whatever Object3D lies
 *   between them. Objects inside asset content are not objects of the document.
 * - Ids, types, assets, tags and names come from the objects; boundaries, volumes, metadata properties and every
 *   field this version does not know come from the document that was loaded, so they survive.
 * - The document keeps the schema version it was read in, and `createdAt`. `updatedAt` is now.
 *
 * Takes a `LoadedScene` or the root Group of one. Publishes `scene:saved`.
 */
export const captureScene = (
	input: LoadedScene | Object3D,
	options: CaptureOptions = {},
): SceneDocument => {
	const document = captureDocument(input, options);

	engineEvents.publish('scene:saved', { sceneId: document.sceneId, document });

	return document;
};

/** {@link captureScene} without the event. */
export const captureDocument = (
	input: LoadedScene | Object3D,
	options: CaptureOptions = {},
): SceneDocument => {
	const root = rootOf(input);
	const header = structuredClone(getSceneHeader(root));
	const sceneId = header?.sceneId ?? root.name;
	const document: SceneDocument = {
		...header,
		schemaVersion: header?.schemaVersion || SCHEMA_VERSION,
		sceneId,
		units: 'meters',
		coordinateSystem: 'right-handed-y-up',
		updatedAt: timestamp(options.now ?? new Date()),
		// The origin is the root's own transform, not relative to a parent that is not part of the scene.
		origin: toTransformData(root.position, root.quaternion, root.scale, header?.origin),
		objects: [],
	};

	const nodes = collectSceneObjects(root)
		.map((node, index) => ({ node, index, order: getSceneObjectInfo(node)?.order ?? Infinity }))
		.sort((a, b) => (a.order === b.order ? a.index - b.index : a.order - b.order));

	for (const { node } of nodes) {
		const info = getSceneObjectInfo(node) as SceneObjectInfo;
		const source = structuredClone(info.source);
		let parentNode: Object3D | null = node.parent;

		while (parentNode && parentNode !== root && !getSceneObjectInfo(parentNode)) {
			parentNode = parentNode.parent;
		}

		const parentInfo =
			parentNode && parentNode !== root ? getSceneObjectInfo(parentNode) : undefined;
		const entry = {
			...source,
			id: info.id,
			type: info.type,
			transform: relativeTransform(
				node,
				parentInfo ? (parentNode as Object3D) : root,
				source?.transform,
			),
		} as SceneObjectData;

		// An unnamed object got a placeholder name when it was loaded: keep it unnamed.
		if (source?.name === undefined && node.name === placeholderName(info.type, info.id)) {
			delete entry.name;
		} else {
			entry.name = node.name;
		}

		if (parentInfo) entry.parentId = parentInfo.id;
		else if (source === undefined || 'parentId' in source) entry.parentId = null;
		else delete entry.parentId;

		if (info.asset) entry.asset = info.asset;
		else delete entry.asset;

		const metadata = metadataFor(info, source?.metadata);

		if (metadata) entry.metadata = metadata;
		else delete entry.metadata;

		document.objects.push(entry);
	}

	return document;
};

/** {@link captureScene} as JSON text, two-space indented as the example documents are. */
export const captureSceneJson = (input: LoadedScene | Object3D, options?: CaptureOptions): string =>
	JSON.stringify(captureScene(input, options), null, 2);
