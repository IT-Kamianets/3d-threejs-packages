import type { Object3D } from 'three';
import type { LoadedScene } from './loaded-scene.js';
import type { SceneDocument } from './model.js';

/** The events this package publishes on `engineEvents`. Names are `scene:<event>`. */
export interface SceneEventMap {
	/** A scene was built by `buildScene`. Asset content may still be arriving: await `scene.ready`. */
	'scene:loaded': { scene: LoadedScene };
	/** An object was added with `scene.addObject`. */
	'scene:object-added': { scene: LoadedScene; object: Object3D; id: string };
	/** An object (and the objects below it) was removed with `scene.removeObject`. */
	'scene:object-removed': { scene: LoadedScene; id: string };
	/** `captureScene` wrote a document. */
	'scene:saved': { sceneId: string; document: SceneDocument };
	/** `scene.dispose()` ran. */
	'scene:disposed': { sceneId: string };
}

declare module '@wawjs/3d-threejs-core' {
	interface EngineEventMap extends SceneEventMap {}
}
