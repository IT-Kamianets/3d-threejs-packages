import { engineEvents, MemoryStorage, resetEngine } from '@wawjs/3d-threejs-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Actions, defaultActions } from './bindings.js';
import type { InputActionEvent, InputSchemeChangedEvent } from './events.js';
import { initialScheme, InputManager, type InputManagerOptions } from './manager.js';
import { bindingsKey } from './store.js';
import type { ActionDefinition, GamepadLike, XrInputSourceLike } from './types.js';

type Add = EventListenerOrEventListenerObject | null;

/** A target that counts its listeners, to prove dispose leaves none. */
class CountingTarget extends EventTarget {
	count = 0;

	override addEventListener(
		type: string,
		listener: Add,
		options?: boolean | AddEventListenerOptions,
	): void {
		this.count++;
		super.addEventListener(type, listener, options);
	}

	override removeEventListener(
		type: string,
		listener: Add,
		options?: boolean | EventListenerOptions,
	): void {
		this.count--;
		super.removeEventListener(type, listener, options);
	}
}

class FakeSession extends CountingTarget {
	inputSources: XrInputSourceLike[] = [];

	get listeners(): number {
		return this.count;
	}

	end(): void {
		this.dispatchEvent(new Event('end'));
	}
}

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

const frame = 1 / 60;

let target: CountingTarget;
let storage: MemoryStorage;
let pads: GamepadLike[];
let manager: InputManager;

const make = (options: InputManagerOptions = {}): InputManager =>
	new InputManager({
		target,
		storage,
		getGamepads: () => pads,
		initialScheme: 'keyboard-mouse',
		screenHeight: () => 1080,
		...options,
	});

const key = (type: 'keydown' | 'keyup', code: string): void => {
	target.dispatchEvent(Object.assign(new Event(type), { code, repeat: false }));
};

const mouse = (
	type: string,
	init: { button?: number; movementX?: number; movementY?: number; pointerType?: string } = {},
): void => {
	target.dispatchEvent(
		Object.assign(new Event(type), { pointerType: 'mouse', button: 0, ...init }),
	);
};

const controller = (
	handedness: string,
	buttons: Record<number, number> = {},
	axes = [0, 0, 0, 0],
): XrInputSourceLike => ({ handedness, gamepad: makePad(buttons, axes) });

beforeEach(() => {
	target = new CountingTarget();
	storage = new MemoryStorage();
	pads = [];
	manager = make();
});

afterEach(() => {
	manager.dispose();
	resetEngine();
});

describe('defaults', () => {
	it('define select, move, look and jump', () => {
		for (const name of [Actions.select, Actions.move, Actions.look, Actions.jump]) {
			expect(manager.hasAction(name)).toBe(true);
		}
	});

	it('can start with no actions', () => {
		const empty = make({ actions: [] });

		expect(empty.actionNames).toEqual([]);

		empty.dispose();
	});

	it('throw for an unknown action instead of reading zero', () => {
		expect(() => manager.isDown('shoot')).toThrow(/Unknown input action 'shoot'/);
	});

	it('refuse to define an action twice', () => {
		expect(() => manager.defineAction(defaultActions[0] as ActionDefinition)).toThrow(
			/already defined/,
		);
	});
});

describe('keyboard and mouse', () => {
	it('moves with WASD, forward is positive y', () => {
		key('keydown', 'KeyW');
		manager.update(frame);

		expect(manager.getVector(Actions.move)).toEqual({ x: 0, y: 1 });

		key('keydown', 'KeyA');
		manager.update(frame);

		expect(manager.getVector(Actions.move).x).toBeCloseTo(-Math.SQRT1_2);
		expect(manager.getVector(Actions.move).y).toBeCloseTo(Math.SQRT1_2);
	});

	it('moves with the arrows, and opposite keys cancel', () => {
		key('keydown', 'ArrowRight');
		manager.update(frame);

		expect(manager.getVector(Actions.move)).toEqual({ x: 1, y: 0 });

		key('keydown', 'ArrowLeft');
		manager.update(frame);

		expect(manager.getVector(Actions.move)).toEqual({ x: 0, y: 0 });
	});

	it('gives press and release edges for one frame each', () => {
		key('keydown', 'Space');
		manager.update(frame);

		expect(manager.isDown(Actions.jump)).toBe(true);
		expect(manager.wasPressed(Actions.jump)).toBe(true);

		manager.update(frame);

		expect(manager.isDown(Actions.jump)).toBe(true);
		expect(manager.wasPressed(Actions.jump)).toBe(false);

		key('keyup', 'Space');
		manager.update(frame);

		expect(manager.wasReleased(Actions.jump)).toBe(true);
		expect(manager.isDown(Actions.jump)).toBe(false);

		manager.update(frame);

		expect(manager.wasReleased(Actions.jump)).toBe(false);
	});

	it('does not lose a tap shorter than a frame', () => {
		key('keydown', 'Space');
		key('keyup', 'Space');
		manager.update(frame);

		expect(manager.wasPressed(Actions.jump)).toBe(true);

		manager.update(frame);

		expect(manager.wasReleased(Actions.jump)).toBe(true);
	});

	it('selects with the left mouse button', () => {
		mouse('pointerdown');
		manager.update(frame);

		expect(manager.wasPressed(Actions.select)).toBe(true);

		mouse('pointerup');
		manager.update(frame);

		expect(manager.isDown(Actions.select)).toBe(false);
	});

	it('turns the view by degrees: 0.1 per pixel, up positive', () => {
		mouse('pointermove', { movementX: 20, movementY: -10 });
		manager.update(frame);

		expect(manager.getVector(Actions.look).x).toBeCloseTo(2);
		expect(manager.getVector(Actions.look).y).toBeCloseTo(1);

		manager.update(frame);

		expect(manager.getVector(Actions.look)).toEqual({ x: 0, y: 0 });
	});

	it('inverts the vertical look and scales with the settings', () => {
		manager.invertY = true;
		manager.pointerDegreesPerPixel = 0.5;
		mouse('pointermove', { movementX: 0, movementY: -10 });
		manager.update(frame);

		expect(manager.getVector(Actions.look).y).toBeCloseTo(-5);
	});

	it('looks only while the pointer is locked when asked to', () => {
		let locked = false;
		const gated = make({ isPointerLocked: () => locked });

		mouse('pointermove', { movementX: 10 });
		gated.update(frame);

		expect(gated.getVector(Actions.look).x).toBe(0);

		locked = true;
		mouse('pointermove', { movementX: 10 });
		gated.update(frame);

		expect(gated.getVector(Actions.look).x).toBeCloseTo(1);

		gated.dispose();
	});

	it('writes into a vector you pass, for example a THREE.Vector2', () => {
		const out = { x: 9, y: 9, extra: true };

		key('keydown', 'KeyD');
		manager.update(frame);

		expect(manager.getVector(Actions.move, out)).toBe(out);
		expect(out).toEqual({ x: 1, y: 0, extra: true });
	});
});

describe('gamepad', () => {
	it('moves with the left stick through the dead zone, up is forward', () => {
		pads = [makePad({}, [0, -1, 0, 0])];
		manager.update(frame);

		expect(manager.getVector(Actions.move)).toEqual({ x: 0, y: 1 });

		pads = [makePad({}, [0.05, 0.05, 0, 0])];
		manager.update(frame);

		expect(manager.getVector(Actions.move)).toEqual({ x: 0, y: 0 });
	});

	it('turns the view at 180 degrees a second with the right stick held over', () => {
		pads = [makePad({}, [0, 0, 1, 0])];
		manager.update(0.5);

		expect(manager.getVector(Actions.look).x).toBeCloseTo(90);
	});

	it('jumps with A and selects with the right trigger', () => {
		pads = [makePad({ 0: 1, 7: 0.9 })];
		manager.update(frame);

		expect(manager.wasPressed(Actions.jump)).toBe(true);
		expect(manager.wasPressed(Actions.select)).toBe(true);
	});

	it('adds a keyboard and a stick move together without going over 1', () => {
		key('keydown', 'KeyW');
		pads = [makePad({}, [0, -1, 0, 0])];
		manager.update(frame);

		expect(manager.getVector(Actions.move)).toEqual({ x: 0, y: 1 });
	});
});

describe('touch', () => {
	it('moves with the virtual stick and presses buttons', () => {
		manager.touch.stickRadius = 100;
		manager.touch.beginStick(1, 100, 100);
		manager.touch.moveStick(1, 100, 50);
		manager.touch.setButton('jump', true);
		manager.update(frame);

		expect(manager.getVector(Actions.move)).toEqual({ x: 0, y: 0.5 });
		expect(manager.wasPressed(Actions.jump)).toBe(true);
	});

	it('scales a look drag to a 1080 pixel screen so every phone turns the same', () => {
		const tall = make({ screenHeight: () => 2160 });

		tall.touch.beginLook(1, 0, 0);
		tall.touch.moveLook(1, 100, -100);
		tall.update(frame);

		// 100 px on a 2160 px screen is 50 px at 1080; times 0.1 degrees per pixel times 1.5.
		expect(tall.getVector(Actions.look).x).toBeCloseTo(7.5);
		expect(tall.getVector(Actions.look).y).toBeCloseTo(7.5);

		tall.dispose();
	});
});

describe('xr controllers', () => {
	it('select with the right trigger, move with the left stick, jump with A', () => {
		const session = new FakeSession();

		manager.setXrSession(session);
		session.inputSources = [
			controller('right', { 0: 1, 4: 1 }),
			controller('left', {}, [0, 0, 0, -1]),
		];
		manager.update(frame);

		expect(manager.isDown(Actions.select)).toBe(true);
		expect(manager.isDown(Actions.jump)).toBe(true);
		expect(manager.getVector(Actions.move)).toEqual({ x: 0, y: 1 });
	});
});

describe('active scheme', () => {
	let changes: InputSchemeChangedEvent[];

	beforeEach(() => {
		changes = [];
		engineEvents.on('input:scheme-changed', event => changes.push(event));
	});

	it('guesses the start from the device: a Quest starts in XR, a phone in touch', () => {
		expect(
			initialScheme({
				userAgent: 'Mozilla/5.0 (X11; Linux x86_64) OculusBrowser/30.0 Quest 3 VR',
			}),
		).toBe('xr');
		expect(
			initialScheme({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile' }),
		).toBe('touch');
		expect(
			initialScheme({
				userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)',
				maxTouchPoints: 5,
			}),
		).toBe('touch');
		expect(
			initialScheme({
				userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)',
				maxTouchPoints: 0,
			}),
		).toBe('keyboard-mouse');
		expect(initialScheme({ userAgent: 'Mozilla/5.0 (Windows NT 10.0)' })).toBe(
			'keyboard-mouse',
		);
		expect(initialScheme({ xrActive: true })).toBe('xr');
		expect(initialScheme({})).toBe('keyboard-mouse');
	});

	it('follows the last real use and publishes it', () => {
		pads = [makePad({ 0: 1 })];
		manager.update(frame);

		expect(manager.scheme).toBe('gamepad');
		expect(changes).toEqual([{ scheme: 'gamepad', previous: 'keyboard-mouse' }]);

		key('keydown', 'KeyW');
		manager.update(frame);

		expect(manager.scheme).toBe('keyboard-mouse');

		manager.touch.setButton('jump', true);
		manager.update(frame);

		expect(manager.scheme).toBe('touch');
		expect(changes.map(c => c.scheme)).toEqual(['gamepad', 'keyboard-mouse', 'touch']);
	});

	it('stays put when the current device is still used', () => {
		key('keydown', 'KeyW');
		pads = [makePad({ 0: 1 })];
		manager.update(frame);

		expect(manager.scheme).toBe('keyboard-mouse');
		expect(changes).toEqual([]);
	});

	it('does not switch for a stick inside the dead zone', () => {
		pads = [makePad({}, [0.05, 0.05, 0, 0])];
		manager.update(frame);

		expect(manager.scheme).toBe('keyboard-mouse');
	});

	it('does not switch for touch pointers that browsers follow with mouse events', () => {
		manager.touch.setButton('jump', true);
		manager.update(frame);
		mouse('pointermove', { movementX: 3, pointerType: 'touch' });
		manager.update(frame);

		expect(manager.scheme).toBe('touch');
	});

	it('selects xr when an XR session starts and returns when it ends', () => {
		const session = new FakeSession();

		manager.setXrSession(session);

		expect(manager.scheme).toBe('xr');
		expect(changes).toEqual([{ scheme: 'xr', previous: 'keyboard-mouse' }]);

		session.end();

		expect(manager.scheme).toBe('keyboard-mouse');
		expect(session.listeners).toBe(0);
	});

	it('does not count the click that started the session as use of the mouse', () => {
		const session = new FakeSession();

		mouse('pointerdown');
		manager.setXrSession(session);
		manager.update(frame);

		expect(manager.scheme).toBe('xr');
	});

	it('never switches for hand poses', () => {
		const session = new FakeSession();

		manager.setXrSession(session);
		key('keydown', 'KeyW');
		manager.update(frame);

		expect(manager.scheme).toBe('keyboard-mouse');

		session.inputSources = [
			{ handedness: 'left', hand: {} },
			{ handedness: 'right', gamepad: null, hand: {} },
		];

		for (let i = 0; i < 5; i++) manager.update(frame);

		expect(manager.scheme).toBe('keyboard-mouse');
	});

	it('switches to xr when a controller is really used', () => {
		const session = new FakeSession();

		manager.setXrSession(session);
		key('keydown', 'KeyW');
		manager.update(frame);
		key('keyup', 'KeyW');
		session.inputSources = [controller('right', { 0: 1 })];
		manager.update(frame);

		expect(manager.scheme).toBe('xr');
	});

	it('replaces one session with another and lets go of the old one', () => {
		const first = new FakeSession();
		const second = new FakeSession();

		manager.setXrSession(first);
		manager.setXrSession(second);

		expect(first.listeners).toBe(0);

		first.end();

		expect(manager.scheme).toBe('xr');

		manager.setXrSession(null);

		expect(second.listeners).toBe(0);
		expect(manager.scheme).toBe('keyboard-mouse');
	});
});

describe('events', () => {
	it('publishes input:action when an action starts and ends', () => {
		const events: InputActionEvent[] = [];

		engineEvents.on('input:action', event => events.push(event));
		key('keydown', 'Space');
		manager.update(frame);
		manager.update(frame);
		key('keyup', 'Space');
		manager.update(frame);

		expect(events).toEqual([
			{ action: 'jump', kind: 'button', phase: 'started', value: 1 },
			{ action: 'jump', kind: 'button', phase: 'ended', value: 0 },
		]);
	});

	it('publishes vector actions when they leave and return to zero, not every frame', () => {
		const events: InputActionEvent[] = [];

		engineEvents.on('input:action', event => events.push(event));
		key('keydown', 'KeyW');
		manager.update(frame);
		manager.update(frame);
		manager.update(frame);

		expect(events).toEqual([
			{ action: 'move', kind: 'vector2', phase: 'started', value: { x: 0, y: 1 } },
		]);
	});
});

describe('enabled', () => {
	it('reads zero and ends held actions while off', () => {
		const events: InputActionEvent[] = [];

		key('keydown', 'Space');
		manager.update(frame);
		engineEvents.on('input:action', event => events.push(event));
		manager.enabled = false;
		manager.update(frame);

		expect(manager.isDown(Actions.jump)).toBe(false);
		expect(events.map(e => e.phase)).toEqual(['ended']);

		manager.enabled = true;
		manager.update(frame);

		expect(manager.isDown(Actions.jump)).toBe(true);
	});
});

describe('custom actions', () => {
	it('adds an axis action on the wheel', () => {
		manager.defineAction({ name: 'zoom', kind: 'axis', bindings: [{ kind: 'wheel' }] });
		target.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: -200, deltaMode: 0 }));
		manager.update(frame);

		expect(manager.getAxis('zoom')).toBeCloseTo(2);

		manager.update(frame);

		expect(manager.getAxis('zoom')).toBe(0);
	});

	it('adds a button action', () => {
		manager.defineAction({
			name: 'shop',
			kind: 'button',
			bindings: [{ kind: 'key', code: 'KeyB' }],
		});
		key('keydown', 'KeyB');
		manager.update(frame);

		expect(manager.wasPressed('shop')).toBe(true);
	});

	it('adds a raw vector action with no degrees conversion', () => {
		manager.defineAction({ name: 'pan', kind: 'vector2', bindings: [{ kind: 'mouse-delta' }] });
		mouse('pointermove', { movementX: 10, movementY: 4 });
		manager.update(frame);

		expect(manager.getVector('pan')).toEqual({ x: 10, y: -4 });
	});
});

describe('rebinding', () => {
	it('waits for a key, replaces the binding, saves it and stops the key from acting', async () => {
		const pending = manager.startRebind(Actions.jump, 'keyboard-mouse');

		expect(manager.isRebinding).toBe(true);

		key('keydown', 'KeyJ');

		await expect(pending).resolves.toEqual({ kind: 'key', code: 'KeyJ' });

		expect(manager.isRebinding).toBe(false);
		expect(manager.getBindings(Actions.jump, 'keyboard-mouse')).toEqual([
			{ kind: 'key', code: 'KeyJ' },
		]);
		expect(storage.hasKey(bindingsKey)).toBe(true);

		key('keyup', 'KeyJ');
		key('keydown', 'Space');
		manager.update(frame);

		expect(manager.isDown(Actions.jump)).toBe(false);

		key('keyup', 'Space');
		key('keydown', 'KeyJ');
		manager.update(frame);

		expect(manager.isDown(Actions.jump)).toBe(true);
	});

	it('reads every action as zero while waiting', () => {
		void manager.startRebind(Actions.jump, 'keyboard-mouse');
		key('keydown', 'KeyW');
		manager.update(frame);

		expect(manager.getVector(Actions.move)).toEqual({ x: 0, y: 0 });
	});

	it('cancels with Escape and keeps the binding', async () => {
		const pending = manager.startRebind(Actions.jump, 'keyboard-mouse');

		key('keydown', 'Escape');

		await expect(pending).resolves.toBeNull();
		expect(manager.getBindings(Actions.jump, 'keyboard-mouse')).toEqual([
			{ kind: 'key', code: 'Space' },
		]);
		expect(storage.hasKey(bindingsKey)).toBe(false);
	});

	it('takes a mouse button for a keyboard and mouse binding', async () => {
		const pending = manager.startRebind(Actions.jump, 'keyboard-mouse', { index: 1 });

		mouse('pointerdown', { button: 2 });

		await expect(pending).resolves.toEqual({ kind: 'mouse-button', button: 2 });
		expect(manager.getBindings(Actions.jump, 'keyboard-mouse')).toEqual([
			{ kind: 'key', code: 'Space' },
			{ kind: 'mouse-button', button: 2 },
		]);
	});

	it('rebinds a gamepad button on the next press', async () => {
		const pending = manager.startRebind(Actions.jump, 'gamepad');

		manager.update(frame);
		pads = [makePad({ 3: 1 })];
		manager.update(frame);

		await expect(pending).resolves.toEqual({ kind: 'gamepad-button', index: 3 });

		pads = [];
		manager.update(frame);
		pads = [makePad({ 3: 1 })];
		manager.update(frame);

		expect(manager.isDown(Actions.jump)).toBe(true);
	});

	it('does not let the captured gamepad press act until it is let go', async () => {
		const pending = manager.startRebind(Actions.jump, 'gamepad');

		manager.update(frame);
		pads = [makePad({ 0: 1 })];
		manager.update(frame);

		await expect(pending).resolves.toEqual({ kind: 'gamepad-button', index: 0 });

		expect(manager.wasPressed(Actions.jump)).toBe(false);

		manager.update(frame);

		expect(manager.isDown(Actions.jump)).toBe(false);

		pads = [];
		manager.update(frame);
		pads = [makePad({ 0: 1 })];
		manager.update(frame);

		expect(manager.wasPressed(Actions.jump)).toBe(true);
	});

	it('does not let the captured XR press act until it is let go', async () => {
		const session = new FakeSession();

		manager.setXrSession(session);

		const pending = manager.startRebind(Actions.jump, 'xr');

		session.inputSources = [controller('right', { 4: 1 })];
		manager.update(frame);

		await expect(pending).resolves.toEqual({
			kind: 'xr-button',
			control: 'primary',
			hand: 'right',
		});

		manager.update(frame);

		expect(manager.isDown(Actions.jump)).toBe(false);

		session.inputSources = [];
		manager.update(frame);
		session.inputSources = [controller('right', { 4: 1 })];
		manager.update(frame);

		expect(manager.isDown(Actions.jump)).toBe(true);
	});

	it('rebinds an XR controller button', async () => {
		const session = new FakeSession();

		manager.setXrSession(session);

		const pending = manager.startRebind(Actions.jump, 'xr');

		session.inputSources = [controller('left', { 5: 1 })];
		manager.update(frame);

		await expect(pending).resolves.toEqual({
			kind: 'xr-button',
			control: 'secondary',
			hand: 'left',
		});
	});

	it('a second rebind cancels the first', async () => {
		const first = manager.startRebind(Actions.jump, 'keyboard-mouse');
		const second = manager.startRebind(Actions.select, 'keyboard-mouse');

		await expect(first).resolves.toBeNull();

		key('keydown', 'KeyQ');

		await expect(second).resolves.toEqual({ kind: 'key', code: 'KeyQ' });
	});

	it('cancelRebind resolves with null', async () => {
		const pending = manager.startRebind(Actions.jump, 'keyboard-mouse');

		manager.cancelRebind();

		await expect(pending).resolves.toBeNull();
		expect(manager.isRebinding).toBe(false);
	});

	it('refuses vectors and touch', () => {
		expect(() => manager.startRebind(Actions.move, 'keyboard-mouse')).toThrow(/button/);
		expect(() => manager.startRebind(Actions.jump, 'touch')).toThrow(/Touch/);
	});

	it('publishes input:bindings-changed', () => {
		const changed: Array<string | null> = [];

		engineEvents.on('input:bindings-changed', event => changed.push(event.action));
		manager.setBindings(Actions.jump, 'keyboard-mouse', [{ kind: 'key', code: 'KeyJ' }]);
		manager.resetBindings(Actions.jump);
		manager.resetBindings();

		expect(changed).toEqual(['jump', 'jump', null]);
	});

	it('refuses a binding of another scheme', () => {
		expect(() =>
			manager.setBindings(Actions.jump, 'gamepad', [{ kind: 'key', code: 'KeyJ' }]),
		).toThrow(/does not belong/);
	});

	it('forgets an override that equals the defaults again', () => {
		manager.setBindings(Actions.jump, 'keyboard-mouse', [{ kind: 'key', code: 'KeyJ' }]);
		manager.setBindings(Actions.jump, 'keyboard-mouse', [{ kind: 'key', code: 'Space' }]);

		expect(JSON.parse(storage.getString(bindingsKey) ?? '{}')).toEqual({
			version: 1,
			actions: {},
		});
	});

	it('can clear every binding of a scheme', () => {
		manager.setBindings(Actions.jump, 'keyboard-mouse', []);
		key('keydown', 'Space');
		manager.update(frame);

		expect(manager.isDown(Actions.jump)).toBe(false);
	});
});

describe('saved keys', () => {
	const shop: ActionDefinition = {
		name: 'shop',
		kind: 'button',
		bindings: [
			{ kind: 'key', code: 'KeyB' },
			{ kind: 'gamepad-button', index: 3 },
		],
	};

	it('survive a restart', () => {
		manager.setBindings(Actions.jump, 'keyboard-mouse', [{ kind: 'key', code: 'KeyJ' }]);

		const next = make();

		expect(next.getBindings(Actions.jump, 'keyboard-mouse')).toEqual([
			{ kind: 'key', code: 'KeyJ' },
		]);
		expect(next.getBindings(Actions.jump, 'gamepad')).toEqual([
			{ kind: 'gamepad-button', index: 0 },
		]);

		next.dispose();
	});

	it('reach an action that is defined after they were loaded, and the defaults fill the rest', () => {
		const first = make({ actions: [] });

		first.defineAction(shop);
		first.setBindings('shop', 'keyboard-mouse', [{ kind: 'key', code: 'KeyN' }]);
		first.dispose();

		// Next run: the action is added after the saved keys were loaded, and the game added a touch button.
		const second = make({ actions: [] });

		expect(second.hasAction('shop')).toBe(false);

		second.defineAction({
			...shop,
			bindings: [...shop.bindings, { kind: 'touch-button', name: 'shop' }],
		});

		expect(second.getBindings('shop', 'keyboard-mouse')).toEqual([
			{ kind: 'key', code: 'KeyN' },
		]);
		expect(second.getBindings('shop', 'gamepad')).toEqual([
			{ kind: 'gamepad-button', index: 3 },
		]);
		expect(second.getBindings('shop', 'touch')).toEqual([
			{ kind: 'touch-button', name: 'shop' },
		]);

		second.dispose();
	});

	it('keep the keys of actions that are not defined yet when others are saved', () => {
		const first = make({ actions: [] });

		first.defineAction(shop);
		first.setBindings('shop', 'keyboard-mouse', [{ kind: 'key', code: 'KeyN' }]);
		first.dispose();

		const second = make();

		second.setBindings(Actions.jump, 'keyboard-mouse', [{ kind: 'key', code: 'KeyJ' }]);
		second.dispose();

		const third = make({ actions: [shop] });

		expect(third.getBindings('shop', 'keyboard-mouse')).toEqual([
			{ kind: 'key', code: 'KeyN' },
		]);

		third.dispose();
	});

	it('are reset to the defaults', () => {
		manager.setBindings(Actions.jump, 'keyboard-mouse', [{ kind: 'key', code: 'KeyJ' }]);
		manager.resetBindings();

		expect(manager.getBindings(Actions.jump, 'keyboard-mouse')).toEqual([
			{ kind: 'key', code: 'Space' },
		]);

		const next = make();

		expect(next.getBindings(Actions.jump, 'keyboard-mouse')).toEqual([
			{ kind: 'key', code: 'Space' },
		]);

		next.dispose();
	});

	it('are not read or written with persist off', () => {
		const volatile = make({ persist: false });

		volatile.setBindings(Actions.jump, 'keyboard-mouse', [{ kind: 'key', code: 'KeyJ' }]);

		expect(storage.hasKey(bindingsKey)).toBe(false);

		volatile.dispose();
	});

	it('use the core engine storage when none is given', () => {
		const shared = new InputManager({
			target,
			getGamepads: () => pads,
			initialScheme: 'touch',
		});

		shared.setBindings(Actions.jump, 'keyboard-mouse', [{ kind: 'key', code: 'KeyJ' }]);

		const other = new InputManager({ target, getGamepads: () => pads });

		expect(other.getBindings(Actions.jump, 'keyboard-mouse')).toEqual([
			{ kind: 'key', code: 'KeyJ' },
		]);

		shared.dispose();
		other.dispose();
	});
});

describe('dispose', () => {
	it('removes every listener', () => {
		expect(target.count).toBeGreaterThan(0);

		manager.dispose();

		expect(target.count).toBe(0);
	});

	it('leaves no listeners after many create and dispose cycles', () => {
		manager.dispose();

		for (let i = 0; i < 20; i++) make().dispose();

		expect(target.count).toBe(0);
	});

	it('removes the XR session listener and refuses new work', () => {
		const session = new FakeSession();

		manager.setXrSession(session);

		expect(session.listeners).toBe(1);

		manager.dispose();

		expect(session.listeners).toBe(0);

		key('keydown', 'Space');
		manager.update(frame);

		expect(() => manager.setXrSession(session)).toThrow(/disposed/);
	});

	it('resolves a pending rebind with null and can be called twice', async () => {
		const pending = manager.startRebind(Actions.jump, 'keyboard-mouse');

		manager.dispose();
		manager.dispose();

		await expect(pending).resolves.toBeNull();
	});
});
