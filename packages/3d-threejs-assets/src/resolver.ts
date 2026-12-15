import { createServiceKey, engineLog, engineServices } from '@wawjs/3d-threejs-core';
import type { Object3D } from 'three';
import { AssetLoader } from './loader.js';
import { buildPlaceholder } from './placeholder.js';

/**
 * The hook shape the scene package calls to put the model of an asset id into a scene object. It always resolves: a
 * model that cannot load gives its placeholder, or a magenta stand-in. Release the object with
 * `loader.release(object)` when the scene object is destroyed.
 */
export type AssetResolver = (id: string) => Promise<Object3D>;

/** Register the app's loader under this key: `engineServices.register(assetLoaderKey, loader)`. */
export const assetLoaderKey = createServiceKey<AssetLoader>('assets.loader');

/** A resolver that loads from `loader` (`acquire`) and falls back to a placeholder. */
export function createAssetResolver(loader: AssetLoader): AssetResolver {
	return async id => {
		const result = await loader.acquire(id);
		if (result.status === 'loaded') return result.handle.object;
		return loader.acquirePlaceholder(id).object;
	};
}

/**
 * The resolver of the loader registered under `assetLoaderKey`: `(id: string) => Promise<THREE.Object3D>`. With no
 * loader registered it logs an error and gives a magenta stand-in (not tracked by any loader).
 */
export const resolveAsset: AssetResolver = async id => {
	const loader = engineServices.tryGet(assetLoaderKey);
	if (!loader) {
		engineLog.error(
			'Assets',
			`resolveAsset('${id}'): no AssetLoader is registered under assetLoaderKey.`,
		);
		return buildPlaceholder(undefined, true);
	}
	return createAssetResolver(loader)(id);
};
