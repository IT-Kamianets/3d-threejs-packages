import { Group, type Material, type Mesh, type Object3D } from 'three';
import { engineEvents, engineLog } from '@wawjs/3d-threejs-core';
import { captureScene, type CaptureOptions } from './capture.js';
import { createDefaultSurfaceMaterial, type SceneBuildOptions } from './content.js';
import './events.js';
import {
	GENERATED_KEY,
	collectSceneObjects,
	getSceneHeader,
	getSceneObjectInfo,
	type SceneObjectInfo,
} from './info.js';
import type { SceneDocument, SceneObjectData, SemanticLabel } from './model.js';
import { assignSceneIds } from './ids.js';
import {
	applyTransform,
	buildContent,
	createNode,
	resolveNodeAsset,
	type BuildContext,
} from './nodes.js';

/** An object to add to a built scene. Everything but `type` is optional. */
export type NewSceneObject = Partial<Omit<SceneObjectData, 'type'>> & { type: SemanticLabel };

const isUnder = (node: Object3D, root: Object3D): boolean => {
	for (let current: Object3D | null = node; current; current = current.parent) {
		if (current === root) return true;
	}

	return false;
};

/**
 * A scene built from a document: a `THREE.Group` (`root`) with one Group per scene object in the document's
 * hierarchy. Each object's id, type, asset and tags are in `userData` (see {@link getSceneObjectInfo}). Make one
 * with `buildScene`.
 */
export class LoadedScene implements BuildContext {
	private readonly owned = new Set<{ dispose(): void }>();
	private readonly pending: Promise<void>[] = [];
	private readonly byId = new Map<string, Object3D>();
	private defaultMaterial: Material | undefined;
	private disposed = false;

	/** Use `buildScene`; this is for it. */
	constructor(
		/** The scene root: place it in your scene. It carries the document's `origin` as its transform. */
		readonly root: Group,
		readonly options: SceneBuildOptions,
	) {}

	/** The scene's `sceneId`. */
	get sceneId(): string {
		return getSceneHeader(this.root)?.sceneId ?? this.root.name;
	}

	/** Resolves when the assets that `resolveAsset` returned as promises have arrived (or failed). Never rejects. */
	get ready(): Promise<void> {
		return Promise.all(this.pending).then(() => undefined);
	}

	/** The scene objects now in the scene, parents before children: the loaded ones, and the ones added since. */
	get objects(): Object3D[] {
		return collectSceneObjects(this.root);
	}

	/** The object with this id, or undefined. */
	findById(id: string): Object3D | undefined {
		const known = this.byId.get(id);

		if (known && isUnder(known, this.root) && getSceneObjectInfo(known)?.id === id)
			return known;

		this.byId.delete(id);

		for (const node of this.objects) {
			const info = getSceneObjectInfo(node) as SceneObjectInfo;

			this.byId.set(info.id, node);

			if (info.id === id) return node;
		}

		return undefined;
	}

	/** Every object with this tag, such as `spawn`. */
	findByTag(tag: string): Object3D[] {
		return this.objects.filter(node => getSceneObjectInfo(node)?.tags.includes(tag));
	}

	/** Every object of this type, such as `MARKER`. */
	findByType(type: SemanticLabel): Object3D[] {
		return this.objects.filter(node => getSceneObjectInfo(node)?.type === type);
	}

	/**
	 * Adds an object under the one with `parentId` (the scene root when omitted or not found). The id is kept when
	 * it is free and made unique when it is not; a missing one is generated. Publishes `scene:object-added`.
	 */
	addObject(init: NewSceneObject, parentId?: string | null): Group {
		const existing = this.objects.map(node => ({
			id: (getSceneObjectInfo(node) as SceneObjectInfo).id,
		}));
		const data = {
			...init,
			id: init.id ?? '',
			transform: init.transform ?? {
				position: { x: 0, y: 0, z: 0 },
				rotation: { x: 0, y: 0, z: 0, w: 1 },
			},
		} as SceneObjectData;
		const id = assignSceneIds([...existing, data]).ids[existing.length] as string;
		const node = createNode({ ...data, id }, id);
		let parent: Object3D = this.root;

		if (parentId) {
			const found = this.findById(parentId);

			if (found) parent = found;
			else
				engineLog.warning(
					'Scene',
					`Scene '${this.sceneId}': parent '${parentId}' of '${id}' not found; placed at the root.`,
				);
		}

		parent.add(node);
		applyTransform(node, data.transform);
		buildContent(this, node, data);
		resolveNodeAsset(this, node);
		this.byId.set(id, node);
		engineEvents.publish('scene:object-added', { scene: this, object: node, id });

		return node;
	}

	/**
	 * Removes the object with this id and the objects below it, and disposes the geometry and the volume materials
	 * this package made for them. Returns false when there is no such object. Publishes `scene:object-removed` for
	 * each removed object.
	 */
	removeObject(id: string): boolean {
		const node = this.findById(id);

		if (!node) return false;

		const removed = [node, ...collectSceneObjects(node)].map(
			item => (getSceneObjectInfo(item) as SceneObjectInfo).id,
		);

		node.traverse(item => {
			if (item.userData[GENERATED_KEY] !== true) return;

			const { geometry, material } = item as Mesh;

			if (geometry && this.owned.delete(geometry)) geometry.dispose();

			// A volume has a material of its own. The shared default surface material stays until `dispose()`,
			// and a material a hook or the caller supplied is never in `owned`.
			for (const entry of Array.isArray(material) ? material : [material])
				if (entry && entry !== this.defaultMaterial && this.owned.delete(entry))
					entry.dispose();
		});
		node.removeFromParent();

		for (const removedId of removed) {
			this.byId.delete(removedId);
			engineEvents.publish('scene:object-removed', { scene: this, id: removedId });
		}

		return true;
	}

	/** The objects as they are now, as a document. See {@link captureScene}. */
	capture(options?: CaptureOptions): SceneDocument {
		return captureScene(this, options);
	}

	/**
	 * Removes the root from its parent and disposes what this package made (surface geometry, the default
	 * material). Asset content belongs to whoever resolved it. Safe to call twice. Publishes `scene:disposed`.
	 */
	dispose(): void {
		if (this.disposed) return;

		this.disposed = true;
		this.root.removeFromParent();

		for (const resource of this.owned) resource.dispose();

		this.owned.clear();
		this.byId.clear();
		engineEvents.publish('scene:disposed', { sceneId: this.sceneId });
	}

	// BuildContext, for the builders in nodes.ts.

	/** @internal */
	own(resource: { dispose(): void }): void {
		this.owned.add(resource);
	}

	/** @internal */
	defaultSurfaceMaterial(): Material {
		if (!this.defaultMaterial) {
			this.defaultMaterial = createDefaultSurfaceMaterial();
			this.own(this.defaultMaterial);
		}

		return this.defaultMaterial;
	}

	/** @internal */
	track(pending: Promise<void>): void {
		this.pending.push(pending);
	}

	/** @internal */
	isDisposed(): boolean {
		return this.disposed;
	}
}
