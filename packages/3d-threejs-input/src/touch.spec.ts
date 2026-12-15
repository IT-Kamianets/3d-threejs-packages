import { describe, expect, it } from 'vitest';
import { attachTouchRegions, TouchControls } from './touch.js';

const pointer = (
	type: string,
	pointerId: number,
	clientX: number,
	clientY: number,
	pointerType = 'touch',
): Event => Object.assign(new Event(type), { pointerId, pointerType, clientX, clientY });

describe('TouchControls', () => {
	it('moves the stick relative to where the finger landed, y up', () => {
		const touch = new TouchControls({ stickRadius: 100 });

		touch.beginStick(1, 200, 500);
		touch.moveStick(1, 250, 450);

		expect(touch.stick.x).toBeCloseTo(0.5);
		expect(touch.stick.y).toBeCloseTo(0.5);
	});

	it('limits the stick to length 1 and resets on release', () => {
		const touch = new TouchControls({ stickRadius: 50 });

		touch.beginStick(1, 0, 0);
		touch.moveStick(1, 300, -400);

		expect(Math.hypot(touch.stick.x, touch.stick.y)).toBeCloseTo(1);

		touch.endStick(1);

		expect(touch.stick).toEqual({ x: 0, y: 0 });
	});

	it('follows one finger per stick and ignores the others', () => {
		const touch = new TouchControls({ stickRadius: 100 });

		touch.beginStick(1, 0, 0);
		touch.beginStick(2, 500, 500);
		touch.moveStick(2, 600, 500);

		expect(touch.stick).toEqual({ x: 0, y: 0 });

		touch.endStick(2);
		touch.moveStick(1, 100, 0);

		expect(touch.stick.x).toBeCloseTo(1);
	});

	it('adds up the look drag until the frame ends', () => {
		const touch = new TouchControls();

		touch.beginLook(3, 10, 10);
		touch.moveLook(3, 20, 15);
		touch.moveLook(3, 30, 25);

		expect(touch.lookDelta).toEqual({ x: 20, y: 15 });

		touch.endFrame();

		expect(touch.lookDelta).toEqual({ x: 0, y: 0 });
	});

	it('keeps a tap shorter than a frame', () => {
		const touch = new TouchControls();

		touch.setButton('jump', true);
		touch.setButton('jump', false);

		expect(touch.isDown('jump')).toBe(true);

		touch.endFrame();

		expect(touch.isDown('jump')).toBe(false);
	});

	it('reports use until the frame ends, and reset lets go of everything', () => {
		const touch = new TouchControls();

		expect(touch.used).toBe(false);

		touch.setButton('select', true);

		expect(touch.used).toBe(true);

		touch.endFrame();

		expect(touch.used).toBe(false);
		expect(touch.isDown('select')).toBe(true);

		touch.beginStick(1, 0, 0);
		touch.reset();

		expect(touch.isDown('select')).toBe(false);
		expect(touch.stick).toEqual({ x: 0, y: 0 });
	});
});

describe('attachTouchRegions', () => {
	it('feeds the controls from pointer events and removes every listener', () => {
		const controls = new TouchControls({ stickRadius: 100 });
		const stick = new EventTarget();
		const look = new EventTarget();
		const button = new EventTarget();
		const detach = attachTouchRegions(controls, { stick, look, buttons: { jump: button } });

		stick.dispatchEvent(pointer('pointerdown', 1, 100, 100));
		stick.dispatchEvent(pointer('pointermove', 1, 150, 100));
		look.dispatchEvent(pointer('pointerdown', 2, 0, 0));
		look.dispatchEvent(pointer('pointermove', 2, 12, 8));
		button.dispatchEvent(pointer('pointerdown', 3, 0, 0));

		expect(controls.stick.x).toBeCloseTo(0.5);
		expect(controls.lookDelta).toEqual({ x: 12, y: 8 });
		expect(controls.isDown('jump')).toBe(true);

		button.dispatchEvent(pointer('pointerup', 3, 0, 0));
		controls.endFrame();

		expect(controls.isDown('jump')).toBe(false);

		detach();
		stick.dispatchEvent(pointer('pointermove', 1, 200, 100));

		// Released on detach, and the events after it are not heard.
		expect(controls.stick).toEqual({ x: 0, y: 0 });
	});

	it('lets go of held fingers and buttons when detached, so nothing stays stuck', () => {
		const controls = new TouchControls({ stickRadius: 100 });
		const stick = new EventTarget();
		const look = new EventTarget();
		const button = new EventTarget();
		const detach = attachTouchRegions(controls, { stick, look, buttons: { jump: button } });

		stick.dispatchEvent(pointer('pointerdown', 1, 0, 0));
		stick.dispatchEvent(pointer('pointermove', 1, 100, 0));
		look.dispatchEvent(pointer('pointerdown', 2, 0, 0));
		button.dispatchEvent(pointer('pointerdown', 3, 0, 0));
		detach();
		controls.endFrame();

		expect(controls.stick).toEqual({ x: 0, y: 0 });
		expect(controls.isDown('jump')).toBe(false);

		// The finger ids are free again for new regions.
		const next = new EventTarget();

		attachTouchRegions(controls, { stick: next });
		next.dispatchEvent(pointer('pointerdown', 9, 0, 0));
		next.dispatchEvent(pointer('pointermove', 9, 50, 0));

		expect(controls.stick.x).toBeCloseTo(0.5);
	});

	it('ignores the mouse unless asked', () => {
		const controls = new TouchControls();
		const button = new EventTarget();

		attachTouchRegions(controls, { buttons: { jump: button } });
		button.dispatchEvent(pointer('pointerdown', 1, 0, 0, 'mouse'));

		expect(controls.isDown('jump')).toBe(false);

		attachTouchRegions(controls, { buttons: { jump: button } }, { pointerTypes: ['mouse'] });
		button.dispatchEvent(pointer('pointerdown', 1, 0, 0, 'mouse'));

		expect(controls.isDown('jump')).toBe(true);
	});

	it('captures the pointer so a drag that leaves the element continues', () => {
		const controls = new TouchControls();
		const captured: number[] = [];
		const stick = Object.assign(new EventTarget(), {
			setPointerCapture: (id: number) => captured.push(id),
		});

		attachTouchRegions(controls, { stick });
		stick.dispatchEvent(pointer('pointerdown', 7, 0, 0));

		expect(captured).toEqual([7]);
	});
});
