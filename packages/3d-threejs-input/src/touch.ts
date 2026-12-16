import type { Vec2 } from './types.js';

export interface TouchControlsOptions {
	/** How far a finger moves from where it landed to push the stick fully over, in pixels. Default 60. */
	stickRadius?: number;
}

/**
 * The logic of on-screen controls, without any widget: a virtual move stick, a look drag and named buttons.
 * A game draws its own layout and tells this object what the fingers do (by hand, or with `attachTouchRegions`).
 * The `touch-*` bindings of the `InputManager` read it, so a phone drives the same actions as a keyboard.
 *
 * The stick is relative: it is centered where the finger landed. Every finger is tracked by its own id, so a stick,
 * a look drag and a button work together.
 */
export class TouchControls {
	stickRadius: number;

	private stickId: number | undefined;
	private stickOrigin: Vec2 = { x: 0, y: 0 };
	private stickValue: Vec2 = { x: 0, y: 0 };
	private lookId: number | undefined;
	private lookLast: Vec2 = { x: 0, y: 0 };
	private lookPixels: Vec2 = { x: 0, y: 0 };
	private readonly held = new Set<string>();
	private readonly latched = new Set<string>();
	private active = false;

	constructor(options: TouchControlsOptions = {}) {
		this.stickRadius = options.stickRadius ?? 60;
	}

	/** The stick now: x right, y forward (up on the screen), length 0..1. */
	get stick(): Vec2 {
		return { x: this.stickValue.x, y: this.stickValue.y };
	}

	/** A finger landed on the move area at screen position (x, y). Ignored when a finger already holds the stick. */
	beginStick(id: number, x: number, y: number): void {
		if (this.stickId !== undefined) return;

		this.stickId = id;
		this.stickOrigin = { x, y };
		this.stickValue = { x: 0, y: 0 };
		this.active = true;
	}

	moveStick(id: number, x: number, y: number): void {
		if (id !== this.stickId) return;

		const dx = (x - this.stickOrigin.x) / this.stickRadius;
		// The screen's y grows downwards; forward is up.
		const dy = -(y - this.stickOrigin.y) / this.stickRadius;
		const length = Math.hypot(dx, dy);
		const scale = length > 1 ? 1 / length : 1;

		this.stickValue = { x: dx * scale, y: dy * scale };
		this.active = true;
	}

	endStick(id: number): void {
		if (id !== this.stickId) return;

		this.stickId = undefined;
		this.stickValue = { x: 0, y: 0 };
	}

	/** A finger landed on the look area. Ignored when a finger already holds it. */
	beginLook(id: number, x: number, y: number): void {
		if (this.lookId !== undefined) return;

		this.lookId = id;
		this.lookLast = { x, y };
		this.active = true;
	}

	moveLook(id: number, x: number, y: number): void {
		if (id !== this.lookId) return;

		this.lookPixels = {
			x: this.lookPixels.x + (x - this.lookLast.x),
			y: this.lookPixels.y + (y - this.lookLast.y),
		};
		this.lookLast = { x, y };
		this.active = true;
	}

	endLook(id: number): void {
		if (id === this.lookId) this.lookId = undefined;
	}

	/** Press or release a named button (`select`, `jump`, or a game's own). */
	setButton(name: string, down: boolean): void {
		if (down) {
			this.held.add(name);
			this.latched.add(name);
		} else {
			this.held.delete(name);
		}

		this.active = true;
	}

	/** Held now, or pressed and released since the last frame (so a quick tap is never lost). */
	isDown(name: string): boolean {
		return this.held.has(name) || this.latched.has(name);
	}

	/** The look drag since the last `endFrame`, in screen pixels (x right, y down). */
	get lookDelta(): Vec2 {
		return { x: this.lookPixels.x, y: this.lookPixels.y };
	}

	/** True when a finger did something since the last `endFrame`. */
	get used(): boolean {
		return this.active;
	}

	/** Called by the manager after each frame: clears the drag, the tap latches and the activity flag. */
	endFrame(): void {
		this.lookPixels = { x: 0, y: 0 };
		this.latched.clear();
		this.active = false;
	}

	/** Lets go of every finger and button, for example when the page loses focus. */
	reset(): void {
		this.stickId = undefined;
		this.stickValue = { x: 0, y: 0 };
		this.lookId = undefined;
		this.lookPixels = { x: 0, y: 0 };
		this.held.clear();
		this.latched.clear();
	}
}

/** The part of a pointer event that is read. A `PointerEvent` fits. */
interface PointerLike {
	pointerId: number;
	pointerType: string;
	clientX: number;
	clientY: number;
}

interface PointerTarget extends EventTarget {
	setPointerCapture?(id: number): void;
}

export interface TouchRegions {
	/** The area where a finger starts the move stick. */
	stick?: PointerTarget;
	/** The area where a drag turns the view. */
	look?: PointerTarget;
	/** One element per button name. */
	buttons?: Record<string, PointerTarget>;
}

export interface AttachTouchOptions {
	/** Pointer types that count. Default `['touch']`; add `'mouse'` to try the controls on a desktop. */
	pointerTypes?: readonly string[];
}

/**
 * Connects pointer events on the elements you pass to a `TouchControls`. It creates no DOM and no CSS: you draw
 * the stick and the buttons. Returns a function that removes every listener.
 */
export function attachTouchRegions(
	controls: TouchControls,
	regions: TouchRegions,
	options: AttachTouchOptions = {},
): () => void {
	const types = options.pointerTypes ?? ['touch'];
	const removers: Array<() => void> = [];

	const listen = (
		target: PointerTarget,
		handlers: {
			down: (e: PointerLike) => void;
			move?: (e: PointerLike) => void;
			up: (e: PointerLike) => void;
			/** Lets go of what a finger that is still down on this element holds. */
			release: (id: number) => void;
		},
	): void => {
		const owned = new Set<number>();
		const wrap = (handler: (e: PointerLike) => void) => (event: Event) => {
			const pointer = event as unknown as PointerLike;

			if (types.includes(pointer.pointerType)) handler(pointer);
		};
		const down = wrap(e => {
			try {
				target.setPointerCapture?.(e.pointerId);
			} catch {
				// The pointer may be gone already; the drag still works while it stays inside the element.
			}

			owned.add(e.pointerId);
			handlers.down(e);
		});
		const move = wrap(e => handlers.move?.(e));
		const up = wrap(e => {
			owned.delete(e.pointerId);
			handlers.up(e);
		});
		const pairs: Array<[string, (event: Event) => void]> = [
			['pointerdown', down],
			['pointermove', move],
			['pointerup', up],
			['pointercancel', up],
		];

		for (const [type, listener] of pairs) {
			target.addEventListener(type, listener);
			removers.push(() => target.removeEventListener(type, listener));
		}

		// Detaching removes the only listeners that could see the release: let go now, or the stick or the
		// button would stay held for good.
		removers.push(() => {
			for (const id of owned) handlers.release(id);

			owned.clear();
		});
	};

	if (regions.stick) {
		listen(regions.stick, {
			down: e => controls.beginStick(e.pointerId, e.clientX, e.clientY),
			move: e => controls.moveStick(e.pointerId, e.clientX, e.clientY),
			up: e => controls.endStick(e.pointerId),
			release: id => controls.endStick(id),
		});
	}

	if (regions.look) {
		listen(regions.look, {
			down: e => controls.beginLook(e.pointerId, e.clientX, e.clientY),
			move: e => controls.moveLook(e.pointerId, e.clientX, e.clientY),
			up: e => controls.endLook(e.pointerId),
			release: id => controls.endLook(id),
		});
	}

	for (const [name, element] of Object.entries(regions.buttons ?? {})) {
		listen(element, {
			down: () => controls.setButton(name, true),
			up: () => controls.setButton(name, false),
			release: () => controls.setButton(name, false),
		});
	}

	return () => {
		for (const remove of removers.splice(0)) remove();
	};
}
