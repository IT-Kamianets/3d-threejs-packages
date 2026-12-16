import type { Binding, InputTarget } from './types.js';

export interface KeyboardMouseOptions {
	/** Where the listeners go: `window`, `document` or the canvas. */
	target: InputTarget;
	/**
	 * Mouse movement turns the view only while this returns true (usually `document.pointerLockElement` is set).
	 * Without it the mouse always turns the view.
	 */
	isPointerLocked?: () => boolean;
}

interface KeyLike {
	code: string;
	repeat?: boolean;
	target?: unknown;
}

interface PointerLike {
	pointerType: string;
	button: number;
	movementX?: number;
	movementY?: number;
}

interface WheelLike {
	deltaY: number;
	deltaMode?: number;
}

/** What the player is typing in: the game must not react to those keys. */
function isTextField(target: unknown): boolean {
	if (typeof target !== 'object' || target === null) return false;

	const element = target as { tagName?: string; isContentEditable?: boolean };

	return (
		element.isContentEditable === true ||
		element.tagName === 'INPUT' ||
		element.tagName === 'TEXTAREA' ||
		element.tagName === 'SELECT'
	);
}

/** The result of a rebind capture: a new binding, or `null` when the player cancelled with Escape. */
export type CaptureResult = Binding | null;

/**
 * Keyboard, mouse and wheel. It only listens: the state is read by the `InputManager` once per frame. Keys are
 * `KeyboardEvent.code` values (`KeyW`, `Space`), so a key stays where it is on any layout. Touch screens also send
 * mouse events after a tap; those are ignored because only pointer events of type `mouse` and `pen` count.
 */
export class KeyboardMouseSource {
	private readonly keys = new Set<string>();
	private readonly keyLatch = new Set<string>();
	private readonly buttons = new Set<number>();
	private readonly buttonLatch = new Set<number>();
	private deltaX = 0;
	private deltaY = 0;
	private wheelTotal = 0;
	private active = false;
	private capture: ((result: CaptureResult) => void) | undefined;
	private readonly removers: Array<() => void> = [];
	private readonly isPointerLocked: () => boolean;

	constructor(options: KeyboardMouseOptions) {
		this.isPointerLocked = options.isPointerLocked ?? (() => true);

		const on = (type: string, handler: (event: Event) => void): void => {
			options.target.addEventListener(type, handler);
			this.removers.push(() => options.target.removeEventListener(type, handler));
		};

		on('keydown', e => this.keyDown(e as unknown as KeyLike));
		on('keyup', e => this.keyUp(e as unknown as KeyLike));
		on('pointerdown', e => this.pointerDown(e as unknown as PointerLike));
		on('pointerup', e => this.pointerUp(e as unknown as PointerLike));
		on('pointermove', e => this.pointerMove(e as unknown as PointerLike));
		on('wheel', e => this.onWheel(e as unknown as WheelLike));
		on('blur', () => this.releaseAll());
	}

	isKeyDown(code: string): boolean {
		return this.keys.has(code) || this.keyLatch.has(code);
	}

	isMouseButtonDown(button: number): boolean {
		return this.buttons.has(button) || this.buttonLatch.has(button);
	}

	/** Mouse movement since the last `endFrame`, in pixels (x right, y down). Zero while the pointer is not locked. */
	get mouseDelta(): { x: number; y: number } {
		return this.isPointerLocked() ? { x: this.deltaX, y: this.deltaY } : { x: 0, y: 0 };
	}

	/** Wheel movement since the last `endFrame`: positive is away from the player (scroll up). About 1 per notch. */
	get wheel(): number {
		return this.wheelTotal;
	}

	/** True when a key, a button, the mouse or the wheel did something since the last `endFrame`. */
	get used(): boolean {
		return this.active;
	}

	/** Reports the next key or mouse button the player presses. Escape reports `null`. Returns a cancel function. */
	captureNext(done: (result: CaptureResult) => void): () => void {
		this.capture = done;

		return () => {
			if (this.capture === done) this.capture = undefined;
		};
	}

	endFrame(): void {
		this.deltaX = 0;
		this.deltaY = 0;
		this.wheelTotal = 0;
		this.keyLatch.clear();
		this.buttonLatch.clear();
		this.active = false;
	}

	/** Lets go of every key and button, for example when the page loses focus. */
	releaseAll(): void {
		this.keys.clear();
		this.buttons.clear();
	}

	dispose(): void {
		for (const remove of this.removers.splice(0)) remove();

		this.releaseAll();
		this.capture = undefined;
	}

	private finishCapture(result: CaptureResult): void {
		const done = this.capture;

		this.capture = undefined;
		done?.(result);
	}

	private keyDown(event: KeyLike): void {
		if (isTextField(event.target)) return;

		if (this.capture) {
			if (!event.repeat)
				this.finishCapture(
					event.code === 'Escape' ? null : { kind: 'key', code: event.code },
				);

			return;
		}

		this.active = true;

		if (event.repeat) return;

		this.keys.add(event.code);
		this.keyLatch.add(event.code);
	}

	private keyUp(event: KeyLike): void {
		this.keys.delete(event.code);
	}

	private isMouseLike(event: PointerLike): boolean {
		return event.pointerType === 'mouse' || event.pointerType === 'pen';
	}

	private pointerDown(event: PointerLike): void {
		if (!this.isMouseLike(event)) return;

		if (this.capture) {
			this.finishCapture({ kind: 'mouse-button', button: event.button });

			return;
		}

		this.active = true;
		this.buttons.add(event.button);
		this.buttonLatch.add(event.button);
	}

	private pointerUp(event: PointerLike): void {
		if (this.isMouseLike(event)) this.buttons.delete(event.button);
	}

	private pointerMove(event: PointerLike): void {
		if (!this.isMouseLike(event)) return;

		const x = event.movementX ?? 0;
		const y = event.movementY ?? 0;

		if (x === 0 && y === 0) return;

		this.active = true;
		this.deltaX += x;
		this.deltaY += y;
	}

	private onWheel(event: WheelLike): void {
		if (event.deltaY === 0) return;

		// deltaMode 0 is pixels (about 100 per notch), 1 is lines (about 3 per notch).
		const notches = event.deltaMode === 1 ? event.deltaY / 3 : event.deltaY / 100;

		this.active = true;
		this.wheelTotal -= notches;
	}
}
