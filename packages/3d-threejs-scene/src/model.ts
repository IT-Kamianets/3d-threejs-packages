/**
 * TypeScript types of `3d-scene-schema` v1 (schema 1.1.0; 1.0.0 documents are valid too). The JSON Schemas in
 * `schemas/` are the source of truth: change them first, then these types.
 *
 * Space: meters, right-handed, Y-up, an object faces its local -Z. That is the Three.js convention, so a document
 * and a THREE object share coordinates and nothing is converted (the Unity package flips Z).
 */

/** Fields this version does not know are typed `unknown` and kept through load and save. */
export interface UnknownFields {
	[field: string]: unknown;
}

export interface Vector2Data {
	x: number;
	y: number;
}

export interface Vector3Data {
	x: number;
	y: number;
	z: number;
}

export interface QuaternionData {
	x: number;
	y: number;
	z: number;
	w: number;
}

/** Axis-aligned local-space box of a volumetric object. */
export interface Bounds3DData {
	min: Vector3Data;
	max: Vector3Data;
}

/** Position, rotation and scale in the parent's space. `scale` is one when absent. */
export interface TransformData extends UnknownFields {
	position: Vector3Data;
	rotation: QuaternionData;
	scale?: Vector3Data;
}

export interface MetadataData extends UnknownFields {
	/** The roles a game reads, such as `spawn` or `team:a`. */
	tags?: string[];
	properties?: Record<string, unknown>;
}

/** Everything a scene object can be. ROOM to OTHER are scan elements; GROUP, MARKER and PROP are since 1.1.0. */
export const SEMANTIC_LABELS = [
	'ROOM',
	'FLOOR',
	'CEILING',
	'WALL_FACE',
	'INVISIBLE_WALL_FACE',
	'DOOR_FRAME',
	'WINDOW_FRAME',
	'TABLE',
	'COUCH',
	'BED',
	'STORAGE',
	'SCREEN',
	'LAMP',
	'PLANT',
	'WALL_ART',
	'OTHER',
	'GROUP',
	'MARKER',
	'PROP',
] as const;

export type SemanticLabel = (typeof SEMANTIC_LABELS)[number];

/** One element of a scene. */
export interface SceneObjectData extends UnknownFields {
	/** Stable id. Unique inside the scene once the scene is built (see {@link assignSceneIds}). */
	id: string;
	name?: string;
	type: SemanticLabel;
	/** The id of the containing object, or null for a top-level one. */
	parentId?: string | null;
	transform: TransformData;
	/** Outline of a planar surface in the object's local X/Y plane; the surface faces local -Z. */
	boundary?: Vector2Data[];
	/** Local-space box of a volumetric object. */
	volume?: Bounds3DData;
	/** Since 1.1.0: the id of the asset (`3d-asset-schema`) the object is shown with. Only carried here. */
	asset?: string;
	metadata?: MetadataData;
}

/** A document without its objects: what the scene root keeps of it. */
export interface SceneHeader extends UnknownFields {
	schemaVersion: string;
	sceneId: string;
	createdAt?: string;
	updatedAt?: string;
	units: 'meters';
	coordinateSystem: 'right-handed-y-up';
	/** This scene's transform inside a shared parent frame; identity when it stands alone. */
	origin: TransformData;
	metadata?: MetadataData;
}

/** The root document. */
export interface SceneDocument extends SceneHeader {
	objects: SceneObjectData[];
}
