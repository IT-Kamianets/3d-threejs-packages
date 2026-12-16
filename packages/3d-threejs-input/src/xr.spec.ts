import { describe, expect, it, vi } from 'vitest';
import type { GamepadLike, XrInputSourceLike } from './types.js';
import { XrSource } from './xr.js';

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

class FakeSession extends EventTarget {
	inputSources: XrInputSourceLike[] = [];
	end(): void {
		this.dispatchEvent(new Event('end'));
	}
}

/** xr-standard: buttons 0 trigger, 1 squeeze, 2 touchpad, 3 thumbstick, 4 primary, 5 secondary; axes 2 and 3 thumbstick. */
const controller = (
	handedness: string,
	buttons: Record<number, number> = {},
	axes = [0, 0, 0, 0],
): XrInputSourceLike => ({
	handedness,
	gamepad: makePad(buttons, axes),
});

describe('XrSource', () => {
	it('reads buttons per hand', () => {
		const session = new FakeSession();
		const xr = new XrSource(session);

		session.inputSources = [controller('left', { 1: 1 }), controller('right', { 0: 1, 4: 1 })];
		xr.poll();

		expect(xr.isButtonDown('trigger', 'right')).toBe(true);
		expect(xr.isButtonDown('trigger', 'left')).toBe(false);
		expect(xr.isButtonDown('squeeze', 'left')).toBe(true);
		expect(xr.isButtonDown('squeeze', 'any')).toBe(true);
		expect(xr.isButtonDown('primary', 'right')).toBe(true);
		expect(xr.isButtonDown('secondary', 'any')).toBe(false);
	});

	it('reads the thumbstick from axes 2 and 3 with up positive, and a two axis pad from axes 0 and 1', () => {
		const session = new FakeSession();
		const xr = new XrSource(session);

		session.inputSources = [
			controller('left', {}, [0, 0, 0, -1]),
			{ handedness: 'right', gamepad: makePad({}, [-1, 0]) },
		];
		xr.poll();

		expect(xr.stick('left').x).toBe(0);
		expect(xr.stick('left').y).toBe(1);
		expect(xr.stick('right')).toEqual({ x: -1, y: 0 });
	});

	it('ignores tracked hands: no gamepad, no input, no use', () => {
		const session = new FakeSession();
		const xr = new XrSource(session);

		session.inputSources = [
			{ handedness: 'left', hand: {} },
			{ handedness: 'right', gamepad: null, hand: {} },
		];
		xr.poll();

		expect(xr.used).toBe(false);
		expect(xr.stick('left')).toEqual({ x: 0, y: 0 });
		expect(xr.isButtonDown('trigger', 'any')).toBe(false);
	});

	it('reports use and the newly pressed control once', () => {
		const session = new FakeSession();
		const xr = new XrSource(session);

		xr.poll();

		expect(xr.used).toBe(false);

		session.inputSources = [controller('right', { 5: 1 })];
		xr.poll();

		expect(xr.used).toBe(true);
		expect(xr.newlyPressed).toEqual({ control: 'secondary', hand: 'right' });

		xr.endFrame();
		xr.poll();

		expect(xr.newlyPressed).toBeUndefined();
	});

	it('tells the app when the session ends and then reads nothing', () => {
		const session = new FakeSession();
		const onEnd = vi.fn();
		const xr = new XrSource(session, { onEnd });

		session.inputSources = [controller('right', { 0: 1 })];
		xr.poll();
		session.end();
		xr.poll();

		expect(onEnd).toHaveBeenCalledOnce();
		expect(xr.isButtonDown('trigger', 'right')).toBe(false);
	});

	it('stops listening on dispose', () => {
		const session = new FakeSession();
		const onEnd = vi.fn();
		const xr = new XrSource(session, { onEnd });

		xr.dispose();
		session.end();

		expect(onEnd).not.toHaveBeenCalled();
	});
});
