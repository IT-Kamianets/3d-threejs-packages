import { MemoryStorage, setJson } from '@wawjs/3d-threejs-core';
import { describe, expect, it } from 'vitest';
import type { ActionDefinition } from './types.js';
import {
	bindingsKey,
	effectiveBindings,
	equalsDefaults,
	isBinding,
	loadOverrides,
	saveOverrides,
} from './store.js';

const jump: ActionDefinition = {
	name: 'jump',
	kind: 'button',
	bindings: [
		{ kind: 'key', code: 'Space' },
		{ kind: 'gamepad-button', index: 0 },
	],
};

describe('isBinding', () => {
	it('accepts every shape and rejects broken ones', () => {
		expect(isBinding({ kind: 'key', code: 'KeyA' })).toBe(true);
		expect(isBinding({ kind: 'keys2d', up: 'a', down: 'b', left: 'c', right: 'd' })).toBe(true);
		expect(isBinding({ kind: 'xr-button', control: 'trigger', hand: 'any' })).toBe(true);
		expect(isBinding({ kind: 'mouse-delta' })).toBe(true);
		expect(isBinding({ kind: 'key' })).toBe(false);
		expect(isBinding({ kind: 'gamepad-button', index: 'x' })).toBe(false);
		expect(isBinding({ kind: 'nope' })).toBe(false);
		expect(isBinding(null)).toBe(false);
		expect(isBinding('key')).toBe(false);
	});
});

describe('overrides', () => {
	it('round trip through storage', () => {
		const storage = new MemoryStorage();

		saveOverrides(storage, { jump: { 'keyboard-mouse': [{ kind: 'key', code: 'KeyJ' }] } });

		expect(loadOverrides(storage)).toEqual({
			jump: { 'keyboard-mouse': [{ kind: 'key', code: 'KeyJ' }] },
		});
	});

	it('survive missing, broken and hostile data', () => {
		const storage = new MemoryStorage();

		expect(loadOverrides(storage)).toEqual({});

		storage.setString(bindingsKey, '{not json');

		expect(loadOverrides(storage)).toEqual({});

		// Valid JSON that is not an object: null, a number, a list.
		for (const value of ['null', '5', '[]', '"text"']) {
			storage.setString(bindingsKey, value);

			expect(loadOverrides(storage)).toEqual({});
		}

		setJson(storage, bindingsKey, {
			version: 1,
			actions: {
				jump: {
					'keyboard-mouse': [
						{ kind: 'key', code: 'KeyJ' },
						{ kind: 'junk' },
						{ kind: 'gamepad-button', index: 1 },
					],
					gamepad: 'not a list',
				},
				bad: 5,
			},
		});

		// The junk entry and the gamepad binding saved under keyboard-mouse are dropped.
		expect(loadOverrides(storage)).toEqual({
			jump: { 'keyboard-mouse': [{ kind: 'key', code: 'KeyJ' }] },
		});
	});
});

describe('effectiveBindings', () => {
	it('is the defaults without an override', () => {
		expect(effectiveBindings(jump, undefined)).toEqual(jump.bindings);
	});

	it('replaces only the schemes the player changed', () => {
		const result = effectiveBindings(jump, {
			'keyboard-mouse': [{ kind: 'key', code: 'KeyJ' }],
		});

		expect(result).toEqual([
			{ kind: 'gamepad-button', index: 0 },
			{ kind: 'key', code: 'KeyJ' },
		]);
	});

	it('lets the player clear a scheme', () => {
		expect(effectiveBindings(jump, { gamepad: [] })).toEqual([{ kind: 'key', code: 'Space' }]);
	});
});

describe('equalsDefaults', () => {
	it('compares a scheme with its defaults', () => {
		expect(equalsDefaults(jump, 'keyboard-mouse', [{ kind: 'key', code: 'Space' }])).toBe(true);
		expect(equalsDefaults(jump, 'keyboard-mouse', [{ kind: 'key', code: 'KeyJ' }])).toBe(false);
		expect(equalsDefaults(jump, 'touch', [])).toBe(true);
	});
});
