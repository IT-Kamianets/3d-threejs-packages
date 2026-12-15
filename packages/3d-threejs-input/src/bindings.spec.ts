import { describe, expect, it } from 'vitest';
import {
	Actions,
	applyDeadZone,
	defaultActions,
	describeBinding,
	sameBinding,
	schemeOf,
} from './bindings.js';
import { inputSchemes } from './types.js';

describe('applyDeadZone', () => {
	it('is zero inside the dead zone', () => {
		expect(applyDeadZone(0.1, 0.1, 0.2)).toEqual({ x: 0, y: 0 });
		expect(applyDeadZone(0, 0, 0)).toEqual({ x: 0, y: 0 });
	});

	it('starts from zero at the rim of the dead zone and reaches 1 at full tilt', () => {
		const half = applyDeadZone(0.6, 0, 0.2);

		expect(half.x).toBeCloseTo(0.5);
		expect(applyDeadZone(1, 0, 0.2)).toEqual({ x: 1, y: 0 });
		expect(applyDeadZone(0, -1, 0.2)).toEqual({ x: 0, y: -1 });
	});

	it('keeps the direction and never exceeds 1 (a square gate corner)', () => {
		const corner = applyDeadZone(1, 1, 0.15);

		expect(Math.hypot(corner.x, corner.y)).toBeCloseTo(1);
		expect(corner.x).toBeCloseTo(corner.y);
	});
});

describe('schemeOf', () => {
	it('maps every binding kind to its device', () => {
		expect(schemeOf({ kind: 'key', code: 'KeyW' })).toBe('keyboard-mouse');
		expect(schemeOf({ kind: 'mouse-delta' })).toBe('keyboard-mouse');
		expect(schemeOf({ kind: 'wheel' })).toBe('keyboard-mouse');
		expect(schemeOf({ kind: 'touch-stick' })).toBe('touch');
		expect(schemeOf({ kind: 'touch-button', name: 'jump' })).toBe('touch');
		expect(schemeOf({ kind: 'gamepad-button', index: 0 })).toBe('gamepad');
		expect(schemeOf({ kind: 'gamepad-stick', stick: 'left' })).toBe('gamepad');
		expect(schemeOf({ kind: 'xr-button', control: 'trigger', hand: 'any' })).toBe('xr');
		expect(schemeOf({ kind: 'xr-stick', hand: 'left' })).toBe('xr');
	});
});

describe('defaultActions', () => {
	it('define the four core actions with a binding for every scheme', () => {
		for (const name of [Actions.select, Actions.move, Actions.look, Actions.jump]) {
			const definition = defaultActions.find(action => action.name === name);

			expect(definition, name).toBeDefined();

			for (const scheme of inputSchemes) {
				expect(
					definition?.bindings.some(binding => schemeOf(binding) === scheme),
					`${name} has ${scheme}`,
				).toBe(true);
			}
		}
	});

	it('have unique names', () => {
		const names = defaultActions.map(action => action.name);

		expect(new Set(names).size).toBe(names.length);
	});

	it('use the kinds the character needs', () => {
		expect(defaultActions.find(a => a.name === Actions.move)).toMatchObject({
			kind: 'vector2',
			clamp: true,
		});
		expect(defaultActions.find(a => a.name === Actions.look)).toMatchObject({
			kind: 'vector2',
			look: true,
		});
		expect(defaultActions.find(a => a.name === Actions.jump)?.kind).toBe('button');
	});
});

describe('sameBinding and describeBinding', () => {
	it('compares bindings by value', () => {
		expect(sameBinding({ kind: 'key', code: 'A' }, { kind: 'key', code: 'A' })).toBe(true);
		expect(sameBinding({ kind: 'key', code: 'A' }, { kind: 'key', code: 'B' })).toBe(false);
	});

	it('gives short labels for prompts', () => {
		expect(describeBinding({ kind: 'key', code: 'KeyW' })).toBe('W');
		expect(describeBinding({ kind: 'key', code: 'Space' })).toBe('Space');
		expect(describeBinding({ kind: 'key', code: 'Digit1' })).toBe('1');
		expect(describeBinding({ kind: 'mouse-button', button: 0 })).toBe('Mouse 1');
		expect(describeBinding({ kind: 'gamepad-button', index: 0 })).toBe('A');
		expect(describeBinding({ kind: 'gamepad-button', index: 7 })).toBe('RT');
		expect(describeBinding({ kind: 'gamepad-button', index: 40 })).toBe('Button 40');
		expect(describeBinding({ kind: 'xr-button', control: 'trigger', hand: 'right' })).toBe(
			'Trigger (right)',
		);
		expect(
			describeBinding({
				kind: 'keys2d',
				up: 'KeyW',
				down: 'KeyS',
				left: 'KeyA',
				right: 'KeyD',
			}),
		).toBe('WASD');
	});
});
