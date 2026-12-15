import type { Object3D } from 'three';
import type { SceneHeader, SceneObjectData } from './model.js';

/** `userData` key of the scene data on each object that stands for a scene object. */
export const SCENE_OBJECT_KEY = 'itkpScene';
/** `userData` key on the scene root: the document without its objects (units, origin, unknown fields...). */
export const SCENE_HEADER_KEY = 'itkpSceneHeader';
/** `userData` flag on the root of an object that `resolveAsset` returned. Scene objects inside it are not saved. */
export const ASSET_CONTENT_KEY = 'itkpAssetContent';
/** `userData` flag on the meshes this package generated (surfaces, volumes). */
export const GENERATED_KEY = 'itkpGenerated';

/** What an Object3D knows about the scene object it stands for. Stored in `userData[SCENE_OBJECT_KEY]`. */
export interface SceneObjectInfo {
	/** Unique in its scene. */
	id: string;
	type: string;
	/** The asset id, only carried: the game or the assets package turns it into an object. */
	asset?: string;
	/** The roles a game reads (`spawn`, `team:a`). Edit it to change what is saved. */
	tags: string[];
	/** Position in the loaded document, to save in the same order. Absent for objects added at runtime. */
	order?: number;
	/** The object as loaded. Boundaries, volumes, metadata properties and unknown fields are saved from it. */
	source?: SceneObjectData;
}

/** The scene data of an object, or undefined when it is not a scene object. */
export const getSceneObjectInfo = (node: Object3D): SceneObjectInfo | undefined => {
	const info = node.userData[SCENE_OBJECT_KEY] as SceneObjectInfo | undefined;

	return info && typeof info.id === 'string' ? info : undefined;
};

/** The scene root's header, or undefined when the object is not the root of a built scene. */
export const getSceneHeader = (root: Object3D): SceneHeader | undefined =>
	root.userData[SCENE_HEADER_KEY] as SceneHeader | undefined;

/** True when the object has the tag, such as `spawn`. */
export const hasTag = (node: Object3D, tag: string): boolean =>
	getSceneObjectInfo(node)?.tags.includes(tag) ?? false;

/** The value of a `key:value` tag: `getTagValue(node, 'team')` is `'a'` for the tag `team:a`. */
export const getTagValue = (node: Object3D, key: string): string | undefined => {
	const prefix = `${key}:`;
	const tag = getSceneObjectInfo(node)?.tags.find(item => item.startsWith(prefix));

	return tag === undefined ? undefined : tag.slice(prefix.length);
};

/** The scene objects below `root` (not `root` itself), parents before children, asset content left out. */
export const collectSceneObjects = (root: Object3D): Object3D[] => {
	const found: Object3D[] = [];
	const visit = (node: Object3D): void => {
		for (const child of node.children) {
			if (child.userData[ASSET_CONTENT_KEY] === true) continue;

			if (getSceneObjectInfo(child)) found.push(child);

			visit(child);
		}
	};

	visit(root);

	return found;
};
