import {
	BoxGeometry,
	BufferGeometry,
	DoubleSide,
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
	Shape,
	ShapeGeometry,
	type Material,
	type Object3D,
} from 'three';
import type { Bounds3DData, SceneObjectData, Vector2Data } from './model.js';
import type { SceneObjectInfo } from './info.js';

/** What a content factory is asked to make. */
export interface ContentRequest {
	/** The object's id (unique in the scene). */
	id: string;
	type: string;
	data: SceneObjectData;
	/** The material the scene would use: `surfaceMaterialFor`, then `surfaceMaterial`, then a shared default. */
	material: Material;
}

export interface SurfaceRequest extends ContentRequest {
	boundary: Vector2Data[];
}

export interface VolumeRequest extends ContentRequest {
	volume: Bounds3DData;
}

/**
 * Turns an asset id into an object. Sync or async. Return `null` or `undefined` when there is nothing to show.
 * A throw or a rejection is logged and the scene goes on without that content. The returned object is added as a
 * child of the scene object; the caller (not this package) owns and disposes it.
 */
export type AssetResolver = (
	assetId: string,
	info: SceneObjectInfo,
) => Object3D | null | undefined | Promise<Object3D | null | undefined>;

export interface SceneBuildOptions {
	/** Where the scene root is added. Omit to add it nowhere (`scene.root` is yours to place). */
	parent?: Object3D;
	/** Build a mesh from each `boundary`. Default true. */
	buildSurfaces?: boolean;
	/** Build a wireframe box from each `volume`. Default false. */
	buildVolumes?: boolean;
	/** One material for every surface. Default: a shared grey double-sided MeshStandardMaterial. */
	surfaceMaterial?: Material;
	/** A material per surface (stone floors, plaster walls). Falls back to `surfaceMaterial`. */
	surfaceMaterialFor?: (info: SceneObjectInfo) => Material | null | undefined;
	/**
	 * Replaces the generated surface. Return an object to use it, `null` for no surface, `undefined` for the
	 * default one. What you return is not disposed by the scene.
	 */
	createSurface?: (request: SurfaceRequest) => Object3D | null | undefined;
	/** Replaces the generated volume, with the same rules as `createSurface`. */
	createVolume?: (request: VolumeRequest) => Object3D | null | undefined;
	/** Fills in assets. Called for each object that has an `asset`. */
	resolveAsset?: AssetResolver;
}

const isPoint = (point: unknown): point is Vector2Data => {
	const p = point as Partial<Vector2Data> | null;

	return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
};

/**
 * A two-sided mesh geometry of a boundary: the polygon in the local X/Y plane (concave outlines are
 * triangulated), facing local -Z as the schema says, with UVs in meters. Null when fewer than three valid
 * points remain.
 */
export const createSurfaceGeometry = (boundary: readonly Vector2Data[]): BufferGeometry | null => {
	const points = boundary.filter(isPoint);

	if (points.length < 3) return null;

	const first = points[0] as Vector2Data;
	const shape = new Shape();

	shape.moveTo(first.x, first.y);

	for (const point of points.slice(1)) shape.lineTo(point.x, point.y);

	// ShapeGeometry faces +Z whatever the winding of the outline. The schema's surface faces -Z: reverse the
	// triangles and the normals.
	const geometry = new ShapeGeometry(shape);
	const index = geometry.getIndex();

	if (index) {
		for (let i = 0; i < index.count; i += 3) {
			const b = index.getX(i + 1);

			index.setX(i + 1, index.getX(i + 2));
			index.setX(i + 2, b);
		}

		index.needsUpdate = true;
	}

	const normal = geometry.getAttribute('normal');

	for (let i = 0; i < normal.count; i++) normal.setZ(i, -1);

	normal.needsUpdate = true;

	return geometry;
};

/** The default look of a surface: grey, lit, visible from both sides. */
export const createDefaultSurfaceMaterial = (): Material =>
	new MeshStandardMaterial({ color: 0x9aa0a6, side: DoubleSide });

/** A mesh of a local-space box (a wireframe, so it shows without hiding what is inside). */
export const createVolumeMesh = (volume: Bounds3DData, material?: Material): Mesh => {
	const { min, max } = volume;
	const geometry = new BoxGeometry(
		Math.abs(max.x - min.x),
		Math.abs(max.y - min.y),
		Math.abs(max.z - min.z),
	);
	const mesh = new Mesh(
		geometry,
		material ?? new MeshBasicMaterial({ color: 0x4dabf7, wireframe: true }),
	);

	mesh.position.set((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);

	return mesh;
};
