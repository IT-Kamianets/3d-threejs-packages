import { Group, Mesh, type Material, type Object3D } from 'three';
import { engineLog } from '@wawjs/3d-threejs-core';
import {
	createDefaultSurfaceMaterial,
	createSurfaceGeometry,
	createVolumeMesh,
	type SceneBuildOptions,
} from './content.js';
import {
	ASSET_CONTENT_KEY,
	GENERATED_KEY,
	SCENE_OBJECT_KEY,
	getSceneObjectInfo,
	type SceneObjectInfo,
} from './info.js';
import type { SceneObjectData, TransformData } from './model.js';

const LOG = 'Scene';

/** What the node builders need from a scene. `LoadedScene` implements it. */
export interface BuildContext {
	readonly options: SceneBuildOptions;
	readonly sceneId: string;
	/** Disposed with the scene. */
	own(resource: { dispose(): void }): void;
	/** The shared default surface material, made on first use. */
	defaultSurfaceMaterial(): Material;
	/** An asset that may still arrive; `scene.ready` waits for it. */
	track(pending: Promise<void>): void;
	isDisposed(): boolean;
}

const num = (value: unknown, fallback: number): number =>
	typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * Sets the local transform from a document transform. A missing part is no change: no position is the origin, no
 * rotation (or an all-zero one, which is not a rotation) is identity, no scale is one. The document's numbers are
 * used as they are, so the same document writes back the same numbers.
 */
export const applyTransform = (
	target: Object3D,
	data: Partial<TransformData> | undefined,
): void => {
	if (!data) return;

	const p = data.position;

	target.position.set(num(p?.x, 0), num(p?.y, 0), num(p?.z, 0));

	const q = data.rotation;
	const x = num(q?.x, 0);
	const y = num(q?.y, 0);
	const z = num(q?.z, 0);
	const w = num(q?.w, 0);

	if (x === 0 && y === 0 && z === 0 && w === 0) target.quaternion.identity();
	else target.quaternion.set(x, y, z, w);

	if (data.scale)
		target.scale.set(num(data.scale.x, 1), num(data.scale.y, 1), num(data.scale.z, 1));
};

/** One Group for a scene object, with its scene data in `userData`. The transform is applied later. */
export const createNode = (data: SceneObjectData, id: string, order?: number): Group => {
	const node = new Group();
	const type = typeof data.type === 'string' ? data.type : 'OTHER';
	const tags = Array.isArray(data.metadata?.tags)
		? data.metadata.tags.filter((tag): tag is string => typeof tag === 'string')
		: [];
	const info: SceneObjectInfo = { id, type, tags, source: structuredClone(data) };

	if (typeof data.asset === 'string' && data.asset !== '') info.asset = data.asset;

	if (order !== undefined) info.order = order;

	node.name =
		typeof data.name === 'string' && data.name !== '' ? data.name : placeholderName(type, id);
	node.userData[SCENE_OBJECT_KEY] = info;

	return node;
};

/** The name an unnamed object gets. Saving leaves such a name out again. */
export const placeholderName = (type: string, id: string): string => `${type} ${id}`;

const markGenerated = (object: Object3D): void => {
	object.userData[GENERATED_KEY] = true;
};

const isPoint3 = (point: unknown): boolean => {
	const p = point as Partial<Record<'x' | 'y' | 'z', unknown>> | null | undefined;

	return !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
};

/** A volume with a finite `min` and `max` corner. Anything else is skipped, never built. */
const isUsableVolume = (volume: { min?: unknown; max?: unknown }): boolean =>
	isPoint3(volume.min) && isPoint3(volume.max);

/** Builds the surface and the volume of an object. Hooks decide; without one the defaults are used. */
export const buildContent = (ctx: BuildContext, node: Object3D, data: SceneObjectData): void => {
	const info = getSceneObjectInfo(node) as SceneObjectInfo;
	const { options } = ctx;
	const material = (): Material =>
		options.surfaceMaterialFor?.(info) ??
		options.surfaceMaterial ??
		ctx.defaultSurfaceMaterial();

	if (
		options.buildSurfaces !== false &&
		Array.isArray(data.boundary) &&
		data.boundary.length >= 3
	) {
		const request = {
			id: info.id,
			type: info.type,
			data,
			boundary: data.boundary,
			material: material(),
		};
		const custom = options.createSurface?.(request);

		if (custom) {
			node.add(custom);
		} else if (custom === undefined) {
			const geometry = createSurfaceGeometry(data.boundary);

			if (geometry) {
				ctx.own(geometry);

				const mesh = new Mesh(geometry, request.material);

				mesh.name = `Surface ${info.id}`;
				markGenerated(mesh);
				// Invisible walls exist for collisions and raycasts, not for the eye.
				if (info.type === 'INVISIBLE_WALL_FACE') mesh.visible = false;

				node.add(mesh);
			} else {
				engineLog.warning(
					LOG,
					`Scene '${ctx.sceneId}': object '${info.id}' has no usable boundary.`,
				);
			}
		}
	}

	if (options.buildVolumes === true && data.volume && !isUsableVolume(data.volume)) {
		engineLog.warning(LOG, `Scene '${ctx.sceneId}': object '${info.id}' has no usable volume.`);
	} else if (options.buildVolumes === true && data.volume) {
		const request = {
			id: info.id,
			type: info.type,
			data,
			volume: data.volume,
			material: material(),
		};
		const custom = options.createVolume?.(request);

		if (custom) {
			node.add(custom);
		} else if (custom === undefined) {
			const mesh = createVolumeMesh(data.volume);

			ctx.own(mesh.geometry);
			ctx.own(mesh.material as Material);
			mesh.name = `Volume ${info.id}`;
			markGenerated(mesh);
			node.add(mesh);
		}
	}
};

/** Asks the resolver for the object's asset. Sync results are added now, async ones when they arrive. */
export const resolveNodeAsset = (ctx: BuildContext, node: Object3D): void => {
	const info = getSceneObjectInfo(node);
	const resolve = ctx.options.resolveAsset;

	if (!info?.asset || !resolve) return;

	const attach = (content: Object3D | null | undefined): void => {
		if (!content || ctx.isDisposed()) return;

		content.userData[ASSET_CONTENT_KEY] = true;
		node.add(content);
	};
	const fail = (error: unknown): void =>
		engineLog.warning(
			LOG,
			`Scene '${ctx.sceneId}': asset '${info.asset}' of '${info.id}' failed: ${
				error instanceof Error ? error.message : String(error)
			}`,
			error,
		);

	try {
		const result = resolve(info.asset, info);

		if (
			result instanceof Promise ||
			typeof (result as { then?: unknown } | null)?.then === 'function'
		) {
			ctx.track(
				Promise.resolve(result as Promise<Object3D | null | undefined>).then(attach, fail),
			);
		} else {
			attach(result as Object3D | null | undefined);
		}
	} catch (error) {
		fail(error);
	}
};
