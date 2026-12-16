// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KeyboardMouseSource, type CaptureResult } from './keyboard-mouse.js';

const key = (
	type: 'keydown' | 'keyup',
	code: string,
	init: KeyboardEventInit = {},
	on: EventTarget = window,
): void => {
	on.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, ...init }));
};

const pointer = (
	type: string,
	init: { pointerType?: string; button?: number; movementX?: number; movementY?: number } = {},
): void => {
	window.dispatchEvent(
		Object.assign(new Event(type), { pointerType: 'mouse', button: 0, ...init }),
	);
};

let source: KeyboardMouseSource;
let locked = true;

beforeEach(() => {
	locked = true;
	source = new KeyboardMouseSource({ target: window, isPointerLocked: () => locked });
});

afterEach(() => source.dispose());

describe('keyboard', () => {
	it('holds a key from keydown to keyup', () => {
		key('keydown', 'KeyW');
		source.endFrame();

		expect(source.isKeyDown('KeyW')).toBe(true);

		key('keyup', 'KeyW');

		expect(source.isKeyDown('KeyW')).toBe(false);
	});

	it('keeps a tap shorter than a frame for that frame', () => {
		key('keydown', 'Space');
		key('keyup', 'Space');

		expect(source.isKeyDown('Space')).toBe(true);

		source.endFrame();

		expect(source.isKeyDown('Space')).toBe(false);
	});

	it('ignores keys typed into a text field but still releases keys', () => {
		const input = document.createElement('input');

		document.body.appendChild(input);
		key('keydown', 'KeyW', {}, input);

		expect(source.isKeyDown('KeyW')).toBe(false);
		expect(source.used).toBe(false);

		key('keydown', 'KeyW');
		source.endFrame();

		expect(source.isKeyDown('KeyW')).toBe(true);

		// A key released while a text field has focus must not stay stuck down.
		key('keyup', 'KeyW', {}, input);

		expect(source.isKeyDown('KeyW')).toBe(false);
		input.remove();
	});

	it('does not count key repeat as new use but keeps the key held', () => {
		key('keydown', 'KeyA');
		source.endFrame();
		key('keydown', 'KeyA', { repeat: true });

		expect(source.isKeyDown('KeyA')).toBe(true);
		expect(source.used).toBe(true);
	});

	it('lets go of everything when the page loses focus', () => {
		key('keydown', 'KeyW');
		pointer('pointerdown');
		source.endFrame();
		window.dispatchEvent(new Event('blur'));

		expect(source.isKeyDown('KeyW')).toBe(false);
		expect(source.isMouseButtonDown(0)).toBe(false);
	});
});

describe('mouse', () => {
	it('tracks buttons', () => {
		pointer('pointerdown', { button: 2 });
		source.endFrame();

		expect(source.isMouseButtonDown(2)).toBe(true);

		pointer('pointerup', { button: 2 });

		expect(source.isMouseButtonDown(2)).toBe(false);
	});

	it('adds up movement until the frame ends', () => {
		pointer('pointermove', { movementX: 3, movementY: -2 });
		pointer('pointermove', { movementX: 4, movementY: 1 });

		expect(source.mouseDelta).toEqual({ x: 7, y: -1 });

		source.endFrame();

		expect(source.mouseDelta).toEqual({ x: 0, y: 0 });
	});

	it('gives no movement while the pointer is not locked, but the mouse still counts as used', () => {
		locked = false;
		pointer('pointermove', { movementX: 5, movementY: 5 });

		expect(source.mouseDelta).toEqual({ x: 0, y: 0 });
		expect(source.used).toBe(true);
	});

	it('ignores touch pointers, which browsers follow with mouse like events', () => {
		pointer('pointerdown', { pointerType: 'touch' });
		pointer('pointermove', { pointerType: 'touch', movementX: 9, movementY: 9 });

		expect(source.isMouseButtonDown(0)).toBe(false);
		expect(source.mouseDelta).toEqual({ x: 0, y: 0 });
		expect(source.used).toBe(false);
	});

	it('reads the wheel as notches, scroll up positive', () => {
		window.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: -100, deltaMode: 0 }));
		window.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: -3, deltaMode: 1 }));

		expect(source.wheel).toBeCloseTo(2);

		source.endFrame();

		expect(source.wheel).toBe(0);
	});
});

describe('captureNext', () => {
	it('reports the next key once and swallows it', () => {
		const results: CaptureResult[] = [];

		source.captureNext(result => results.push(result));
		key('keydown', 'KeyJ');
		key('keydown', 'KeyK');

		expect(results).toEqual([{ kind: 'key', code: 'KeyJ' }]);
		expect(source.isKeyDown('KeyJ')).toBe(false);
	});

	it('reports a mouse button, and null for Escape', () => {
		const results: CaptureResult[] = [];

		source.captureNext(result => results.push(result));
		pointer('pointerdown', { button: 1 });
		source.captureNext(result => results.push(result));
		key('keydown', 'Escape');

		expect(results).toEqual([{ kind: 'mouse-button', button: 1 }, null]);
	});

	it('can be cancelled', () => {
		const results: CaptureResult[] = [];
		const cancel = source.captureNext(result => results.push(result));

		cancel();
		key('keydown', 'KeyJ');

		expect(results).toEqual([]);
	});
});

describe('dispose', () => {
	it('removes every listener', () => {
		source.dispose();
		key('keydown', 'KeyW');
		pointer('pointerdown');
		pointer('pointermove', { movementX: 1 });

		expect(source.isKeyDown('KeyW')).toBe(false);
		expect(source.isMouseButtonDown(0)).toBe(false);
		expect(source.mouseDelta).toEqual({ x: 0, y: 0 });
		expect(source.used).toBe(false);
	});
});
