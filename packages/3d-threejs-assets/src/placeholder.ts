import {
	BoxGeometry,
	CapsuleGeometry,
	Color,
	Mesh,
	MeshBasicMaterial,
	SphereGeometry,
	SRGBColorSpace,
} from 'three';
import type { BufferGeometry } from 'three';
import type { AssetDefinition, ColorData } from './types.js';

/** A schema color (sRGB, 0..1) as a three.js color in the renderer's working space. */
export function toThreeColor(color: ColorData): Color {
	return new Color().setRGB(color.r, color.g, color.b, SRGBColorSpace);
}

/**
 * Builds the stand-in of a model: its placeholder (a box, sphere or capsule with a color, sized to the bounds), or
 * with `missing` a magenta unit box, so a missing asset is obvious and not invisible. The model's origin is at the
 * bottom center, so a box without bounds sits on y = 0. The mesh owns its geometry and material: dispose them when
 * the mesh goes away (`AssetLoader.release` does).
 */
export function buildPlaceholder(definition: AssetDefinition | undefined, missing: boolean): Mesh {
	const placeholder = missing ? undefined : definition?.placeholder;
	const shape = placeholder?.shape ?? 'box';
	let size = { x: 1, y: 1, z: 1 };
	let center = { x: 0, y: 0.5, z: 0 };
	const bounds = definition?.bounds;
	if (bounds) {
		const { min, max } = bounds;
		size = {
			x: Math.abs(max.x - min.x),
			y: Math.abs(max.y - min.y),
			z: Math.abs(max.z - min.z),
		};
		center = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
	}
	let geometry: BufferGeometry;
	const mesh = new Mesh();
	if (shape === 'sphere') {
		geometry = new SphereGeometry(0.5, 24, 16);
		mesh.scale.set(size.x, size.y, size.z);
	} else if (shape === 'capsule') {
		// 1 m wide, 2 m tall at scale 1 (radius 0.5, cylinder 1): scaled to the box; height is halved.
		geometry = new CapsuleGeometry(0.5, 1, 8, 16);
		mesh.scale.set(size.x, size.y * 0.5, size.z);
	} else {
		geometry = new BoxGeometry(1, 1, 1);
		mesh.scale.set(size.x, size.y, size.z);
	}
	mesh.geometry = geometry;
	const color = missing
		? new Color(1, 0, 1)
		: placeholder?.color
			? toThreeColor(placeholder.color)
			: new Color(0.5, 0.5, 0.5);
	mesh.material = new MeshBasicMaterial({ color, name: 'Placeholder' });
	mesh.position.set(center.x, center.y, center.z);
	mesh.name = missing ? 'Missing asset' : 'Placeholder';
	mesh.userData['assetPlaceholder'] = true;
	return mesh;
}
