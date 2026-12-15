// TypeScript types of 3d-asset-schema v1 (schema/v1/*.json). The schema is the source of truth: change it first.

/** What an asset is. */
export type AssetKind = 'model' | 'material' | 'texture' | 'audio';

/** File formats of a source: glb/gltf for models, png/jpg for textures, wav/ogg/mp3 for audio. */
export type AssetFormat = 'glb' | 'gltf' | 'png' | 'jpg' | 'wav' | 'ogg' | 'mp3';

export interface Vector3Data {
	x: number;
	y: number;
	z: number;
}

/** Axis-aligned box in the asset's own space, meters. */
export interface Bounds3DData {
	min: Vector3Data;
	max: Vector3Data;
}

/** sRGB color, each channel 0..1. Alpha defaults to 1. */
export interface ColorData {
	r: number;
	g: number;
	b: number;
	a?: number;
}

export interface AssetMetadata {
	tags?: string[];
	properties?: Record<string, unknown>;
}

/** The file an asset is made from: `uri` is relative to the library file or an absolute https URL. */
export interface AssetSource {
	uri: string;
	format: AssetFormat;
}

/** A metallic/roughness surface, the same model as glTF's. */
export interface AssetMaterialData {
	baseColor?: ColorData;
	/** Id of a texture asset, multiplied with `baseColor`. */
	baseColorTexture?: string;
	metallic?: number;
	roughness?: number;
	emission?: ColorData;
	/** Blend with what is behind, using the alpha of `baseColor`. */
	transparent?: boolean;
}

export type PlaceholderShape = 'box' | 'sphere' | 'capsule';

/** Shown while the asset loads, or instead of it when it cannot be loaded. Sized to the asset's bounds. */
export interface AssetPlaceholder {
	shape: PlaceholderShape;
	color?: ColorData;
}

/** What one asset id resolves to. */
export interface AssetDefinition {
	/** Stable, lowercase, path-like: `props/crate-wood`. */
	id: string;
	name?: string;
	kind: AssetKind;
	source?: AssetSource;
	/** Set for kind `material`. */
	material?: AssetMaterialData;
	/** Model only: material asset ids that replace the model's own materials, in order (per mesh slot). */
	materials?: string[];
	/** Model only: the space it takes. */
	bounds?: Bounds3DData;
	placeholder?: AssetPlaceholder;
	metadata?: AssetMetadata;
}

/** The root document: a set of assets shipped together. */
export interface AssetLibraryData {
	schemaVersion: '1.0.0';
	libraryId: string;
	units: 'meters';
	assets: AssetDefinition[];
	metadata?: AssetMetadata;
}
