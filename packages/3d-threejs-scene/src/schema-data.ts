// Generated copy of schemas/v1/*.json (3d-scene-schema), so the package validates in the browser without reading
// files. schema-data.spec.ts fails when it drifts from the JSON files; regenerate it from them, do not edit it.
//
// The $ids are kept, so the $refs between the files resolve.

const commonSchema = {
	$schema: 'https://json-schema.org/draft/2020-12/schema',
	$id: 'common.schema.json',
	title: 'Common definitions',
	description: 'Shared primitive types reused across the VRoom scene schema.',
	$defs: {
		Vector2: {
			type: 'object',
			properties: {
				x: {
					type: 'number',
				},
				y: {
					type: 'number',
				},
			},
			required: ['x', 'y'],
			additionalProperties: false,
		},
		Vector3: {
			type: 'object',
			properties: {
				x: {
					type: 'number',
				},
				y: {
					type: 'number',
				},
				z: {
					type: 'number',
				},
			},
			required: ['x', 'y', 'z'],
			additionalProperties: false,
		},
		Quaternion: {
			type: 'object',
			properties: {
				x: {
					type: 'number',
				},
				y: {
					type: 'number',
				},
				z: {
					type: 'number',
				},
				w: {
					type: 'number',
				},
			},
			required: ['x', 'y', 'z', 'w'],
			additionalProperties: false,
		},
		Polygon2D: {
			description:
				"Ordered boundary points of a planar surface, in the object's local X/Y plane (x along local X, y along local Y). The surface faces the object's local -Z (right-handed; +Z / forward in left-handed engines such as Unity), as Meta Quest scene anchors do: a floor's local -Z points up.",
			type: 'array',
			items: {
				$ref: '#/$defs/Vector2',
			},
			minItems: 3,
		},
		Bounds3D: {
			description:
				'Axis-aligned local-space bounding box, used for volumetric (non-planar) objects.',
			type: 'object',
			properties: {
				min: {
					$ref: '#/$defs/Vector3',
				},
				max: {
					$ref: '#/$defs/Vector3',
				},
			},
			required: ['min', 'max'],
			additionalProperties: false,
		},
		Metadata: {
			type: 'object',
			properties: {
				tags: {
					type: 'array',
					items: {
						type: 'string',
					},
				},
				properties: {
					type: 'object',
					additionalProperties: true,
				},
			},
			additionalProperties: false,
		},
	},
} as const;

const transformSchema = {
	$schema: 'https://json-schema.org/draft/2020-12/schema',
	$id: 'transform.schema.json',
	title: 'Transform',
	description:
		"Position/rotation/scale of an object, in its parent's local space. Right-handed, Y-up, units in meters. Engine adapters (e.g. 3d-unity-scene) are responsible for converting to/from their own engine's handedness.",
	$defs: {
		Transform: {
			type: 'object',
			properties: {
				position: {
					$ref: 'common.schema.json#/$defs/Vector3',
				},
				rotation: {
					$ref: 'common.schema.json#/$defs/Quaternion',
				},
				scale: {
					$ref: 'common.schema.json#/$defs/Vector3',
				},
			},
			required: ['position', 'rotation'],
			additionalProperties: false,
		},
	},
} as const;

const sceneObjectSchema = {
	$schema: 'https://json-schema.org/draft/2020-12/schema',
	$id: 'scene-object.schema.json',
	title: 'SceneObject',
	description:
		"A single element of a scene: a scanned surface (wall/floor/ceiling/door/window) or detected physical object, modeled after Meta Quest's Scene API / MRUK semantic classifications but kept engine-neutral; or, since 1.1.0, an authored element of a level: a group, a marker, or a prop shown with an asset.",
	$defs: {
		SemanticLabel: {
			type: 'string',
			description:
				'What the object represents. ROOM ... OTHER are real-world elements of a scan. Since 1.1.0: GROUP (a container with no content of its own), MARKER (a point whose meaning is in metadata.tags, e.g. a spawn point), PROP (an object shown with its asset).',
			enum: [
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
			],
		},
		SceneObject: {
			type: 'object',
			properties: {
				id: {
					type: 'string',
					description: 'Stable identifier, e.g. the originating spatial anchor UUID.',
				},
				name: {
					type: 'string',
				},
				type: {
					$ref: '#/$defs/SemanticLabel',
				},
				parentId: {
					type: ['string', 'null'],
					description:
						'id of the containing object (e.g. a room), or null for top-level objects.',
				},
				transform: {
					$ref: 'transform.schema.json#/$defs/Transform',
				},
				boundary: {
					$ref: 'common.schema.json#/$defs/Polygon2D',
					description: 'Set for planar surfaces (floor, ceiling, walls, doors, windows).',
				},
				volume: {
					$ref: 'common.schema.json#/$defs/Bounds3D',
					description:
						'Set for volumetric objects (furniture) instead of, or in addition to, boundary.',
				},
				asset: {
					type: 'string',
					description:
						'Since 1.1.0. Id of the asset (3d-asset-schema) the object is shown with: a model, a light, a sound. Resolved by the engine, e.g. 3d-unity-assets.',
				},
				metadata: {
					$ref: 'common.schema.json#/$defs/Metadata',
					description:
						'metadata.tags carry the roles a game reads, e.g. ["spawn", "team:a"] on a MARKER.',
				},
			},
			required: ['id', 'type', 'transform'],
			additionalProperties: false,
		},
	},
} as const;

const sceneSchema = {
	$schema: 'https://json-schema.org/draft/2020-12/schema',
	$id: 'scene.schema.json',
	title: 'Scene (v1)',
	description:
		'Root scene document. Engine- and product-independent: no Unity/Unreal fields, and no knowledge of what is being scanned, stored, or organized (that belongs to the application consuming this schema, e.g. vroom-sync).',
	type: 'object',
	properties: {
		schemaVersion: {
			type: 'string',
			enum: ['1.0.0', '1.1.0'],
			description:
				"Version of this schema the document conforms to. 1.1.0 adds asset references and the GROUP, MARKER and PROP types; every 1.0.0 document is also valid 1.1.0. Bump per the versioning/migration rules in this repo's README.",
		},
		sceneId: {
			type: 'string',
		},
		createdAt: {
			type: 'string',
			format: 'date-time',
		},
		updatedAt: {
			type: 'string',
			format: 'date-time',
		},
		units: {
			type: 'string',
			const: 'meters',
		},
		coordinateSystem: {
			type: 'string',
			const: 'right-handed-y-up',
		},
		origin: {
			allOf: [
				{
					$ref: 'transform.schema.json#/$defs/Transform',
				},
			],
			description:
				"This scene's transform relative to whatever shared parent frame the caller composes it within (e.g. when several scenes were captured in one continuous, spatially-consistent session and need to be stitched back together). Composing `origin` with an object's own `transform` places that object in the parent frame. Identity (zero position, no rotation) if this scene stands alone or has not yet been aligned to a parent frame. The schema makes no assumption about what that parent frame represents \u2014 that meaning is defined by whatever application organizes scenes, not by this schema.",
		},
		objects: {
			type: 'array',
			items: {
				$ref: 'scene-object.schema.json#/$defs/SceneObject',
			},
		},
		metadata: {
			$ref: 'common.schema.json#/$defs/Metadata',
		},
	},
	required: ['schemaVersion', 'sceneId', 'units', 'coordinateSystem', 'origin', 'objects'],
	additionalProperties: false,
} as const;

/** The schema files of schema v1, in the order they can be added to a validator. */
export const sceneSchemaFiles: readonly Record<string, unknown>[] = [
	commonSchema,
	transformSchema,
	sceneObjectSchema,
	sceneSchema,
];

/** The `$id` of the root scene schema. */
export const sceneSchemaId = 'scene.schema.json';
