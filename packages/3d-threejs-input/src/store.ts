import { getJson, setJson, type StorageAdapter } from '@wawjs/3d-threejs-core';
import { sameBinding, schemeOf } from './bindings.js';
import { inputSchemes, type ActionDefinition, type Binding, type InputScheme } from './types.js';

/** Storage key of the player's changed bindings. */
export const bindingsKey = 'input.bindings';

/** What the player changed: per action, per scheme, the full list of bindings that replaces the default list. */
export type BindingOverrides = Record<string, Partial<Record<InputScheme, Binding[]>>>;

interface SavedBindings {
	version: 1;
	actions: BindingOverrides;
}

const isString = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number =>
	typeof value === 'number' && Number.isFinite(value);
const isHand = (value: unknown): boolean => value === 'left' || value === 'right';

/** True when `value` has the shape of a `Binding`. Saved data is untrusted: a broken entry is dropped. */
export function isBinding(value: unknown): value is Binding {
	if (typeof value !== 'object' || value === null) return false;

	const b = value as Record<string, unknown>;

	switch (b['kind']) {
		case 'key':
			return isString(b['code']);
		case 'keys2d':
			return ['up', 'down', 'left', 'right'].every(side => isString(b[side]));
		case 'mouse-button':
			return isNumber(b['button']);
		case 'mouse-delta':
		case 'wheel':
		case 'touch-stick':
		case 'touch-look':
			return true;
		case 'touch-button':
			return isString(b['name']);
		case 'gamepad-button':
			return isNumber(b['index']);
		case 'gamepad-stick':
			return isHand(b['stick']);
		case 'xr-button':
			return isString(b['control']) && (isHand(b['hand']) || b['hand'] === 'any');
		case 'xr-stick':
			return isHand(b['hand']);
		default:
			return false;
	}
}

/** Reads the saved overrides. Missing, unparsable or half broken data gives what could be read. */
export function loadOverrides(storage: StorageAdapter): BindingOverrides {
	const saved = getJson<Partial<SavedBindings> | null>(storage, bindingsKey, {});
	const result: BindingOverrides = {};

	// Valid JSON can still be null, a number or a list.
	if (typeof saved !== 'object' || saved === null) return result;

	if (typeof saved.actions !== 'object' || saved.actions === null) return result;

	for (const [action, schemes] of Object.entries(saved.actions)) {
		if (typeof schemes !== 'object' || schemes === null) continue;

		const entry: Partial<Record<InputScheme, Binding[]>> = {};

		for (const scheme of inputSchemes) {
			const list = (schemes as Record<string, unknown>)[scheme];

			if (!Array.isArray(list)) continue;

			// A binding saved under the wrong scheme is dropped too.
			entry[scheme] = list.filter(isBinding).filter(binding => schemeOf(binding) === scheme);
		}

		result[action] = entry;
	}

	return result;
}

export function saveOverrides(storage: StorageAdapter, overrides: BindingOverrides): void {
	const saved: SavedBindings = { version: 1, actions: overrides };

	setJson(storage, bindingsKey, saved);
	storage.save();
}

/**
 * The bindings an action really has: its defaults, except for the schemes the player changed. A scheme the player
 * never touched keeps the defaults, also the ones a newer version of the game added.
 */
export function effectiveBindings(
	definition: ActionDefinition,
	override: Partial<Record<InputScheme, Binding[]>> | undefined,
): Binding[] {
	if (!override) return [...definition.bindings];

	const kept = definition.bindings.filter(binding => override[schemeOf(binding)] === undefined);
	const changed = inputSchemes.flatMap(scheme => override[scheme] ?? []);

	return [...kept, ...changed];
}

/** True when a list of bindings equals the defaults of a scheme. */
export function equalsDefaults(
	definition: ActionDefinition,
	scheme: InputScheme,
	bindings: readonly Binding[],
): boolean {
	const defaults = definition.bindings.filter(binding => schemeOf(binding) === scheme);

	return (
		defaults.length === bindings.length &&
		defaults.every((binding, index) => sameBinding(binding, bindings[index] as Binding))
	);
}
