import { describe, expect, it } from 'vitest';
import { GamepadSource, readStick, strongest } from './gamepad.js';
import type { GamepadLike } from './types.js';

/** A standard pad: 17 buttons, 4 axes. */
const makePad = (
	buttons: Record<number, number> = {},
	axes: number[] = [0, 0, 0, 0],
): GamepadLike => ({
	connected: true,
	buttons: Array.from({ length: 17 }, (_, i) => ({
		pressed: (buttons[i] ?? 0) >= 1,
		value: buttons[i] ?? 0,
	})),
	axes,
});

describe('readStick', () => {
	it('flips the y axis so up is positive', () => {
		expect(readStick(makePad({}, [0, -1, 0, 0]), 0, 0.1).y).toBe(1);
	});

	it('reads the right stick from axes 2 and 3', () => {
		expect(readStick(makePad({}, [0, 0, 1, 0]), 2, 0.1)).toEqual({ x: 1, y: 0 });
	});

	it('applies the dead zone', () => {
		expect(readStick(makePad({}, [0.1, 0.1, 0, 0]), 0, 0.2)).toEqual({ x: 0, y: 0 });
	});
});

describe('strongest', () => {
	it('picks the longest stick, zero for none', () => {
		expect(strongest([])).toEqual({ x: 0, y: 0 });
		expect(
			strongest([
				{ x: 0.2, y: 0 },
				{ x: 0, y: -0.9 },
			]),
		).toEqual({ x: 0, y: -0.9 });
	});
});

describe('GamepadSource', () => {
	it('reads buttons and the analog value of triggers', () => {
		const pads = [makePad({ 0: 1, 7: 0.8 })];
		const source = new GamepadSource(() => pads);

		source.poll();

		expect(source.isButtonDown(0)).toBe(true);
		expect(source.isButtonDown(7)).toBe(true);
		expect(source.isButtonDown(6)).toBe(false);
	});

	it('does not count a half pulled trigger', () => {
		const source = new GamepadSource(() => [makePad({ 7: 0.3 })]);

		source.poll();

		expect(source.isButtonDown(7)).toBe(false);
		expect(source.used).toBe(false);
	});

	it('uses the dead zone for sticks and for the used flag', () => {
		let pad = makePad({}, [0.1, 0, 0, 0]);
		const source = new GamepadSource(() => [pad], { deadZone: 0.2 });

		source.poll();

		expect(source.stick('left')).toEqual({ x: 0, y: 0 });
		expect(source.used).toBe(false);

		pad = makePad({}, [1, 0, 0, -1]);
		source.poll();

		expect(source.stick('left')).toEqual({ x: 1, y: 0 });
		expect(source.stick('right')).toEqual({ x: 0, y: 1 });
		expect(source.used).toBe(true);

		source.endFrame();

		expect(source.used).toBe(false);
	});

	it('reports a newly pressed button once, the lowest index first', () => {
		let pad = makePad({});
		const source = new GamepadSource(() => [pad]);

		source.poll();

		expect(source.newlyPressed).toBeUndefined();

		pad = makePad({ 3: 1, 1: 1 });
		source.poll();

		expect(source.newlyPressed).toBe(1);

		source.poll();

		expect(source.newlyPressed).toBeUndefined();
	});

	it('skips missing and disconnected pads, and combines the rest', () => {
		const source = new GamepadSource(() => [
			null,
			undefined,
			{ ...makePad({ 0: 1 }), connected: false },
			makePad({ 1: 1 }),
		]);

		source.poll();

		expect(source.isButtonDown(0)).toBe(false);
		expect(source.isButtonDown(1)).toBe(true);
	});

	it('copes with a pad that has fewer buttons than the standard one', () => {
		const source = new GamepadSource(() => [
			{ buttons: [{ pressed: true, value: 1 }], axes: [] },
		]);

		source.poll();

		expect(source.isButtonDown(0)).toBe(true);
		expect(source.stick('left')).toEqual({ x: 0, y: 0 });
	});
});
