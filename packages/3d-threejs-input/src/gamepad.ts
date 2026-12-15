import { applyDeadZone } from './bindings.js';
import type { GamepadLike, GetGamepads, Vec2 } from './types.js';

export interface GamepadOptions {
	/** Stick dead zone, 0..1. Default 0.15. */
	deadZone?: number;
	/** An analog button (a trigger) counts as pressed above this value. Default 0.5. */
	buttonThreshold?: number;
}

const zero = (): Vec2 => ({ x: 0, y: 0 });

/** Which buttons of one pad are down. A trigger counts through its analog value too. */
function pressedButtons(pad: GamepadLike, threshold: number): Set<number> {
	const down = new Set<number>();

	pad.buttons.forEach((button, index) => {
		if (button.pressed || button.value > threshold) down.add(index);
	});

	return down;
}

/** A stick of a pad with the dead zone applied; up is positive y (the API reports up as negative). */
export function readStick(pad: GamepadLike, firstAxis: number, deadZone: number): Vec2 {
	const x = pad.axes[firstAxis] ?? 0;
	const y = pad.axes[firstAxis + 1] ?? 0;
	const stick = applyDeadZone(x, -y, deadZone);

	// Avoid -0, which shows up in comparisons and logs.
	return { x: stick.x + 0, y: stick.y + 0 };
}

/** The stick with the longest tilt: with two pads, the one the player pushes wins. */
export function strongest(sticks: readonly Vec2[]): Vec2 {
	let best = zero();

	for (const stick of sticks) {
		if (Math.hypot(stick.x, stick.y) > Math.hypot(best.x, best.y)) best = stick;
	}

	return best;
}

/**
 * Gamepads through the Gamepad API (standard mapping: 0 A, 1 B, 2 X, 3 Y, 6 and 7 triggers, 10 and 11 stick
 * clicks; axes 0 and 1 left stick, 2 and 3 right stick). The API has no events for values, so the manager calls
 * `poll` once per frame. All connected pads count together.
 */
export class GamepadSource {
	private readonly deadZone: number;
	private readonly threshold: number;
	private down = new Set<number>();
	private left = zero();
	private right = zero();
	private active = false;
	private pressedNow: number | undefined;

	constructor(
		private readonly getGamepads: GetGamepads,
		options: GamepadOptions = {},
	) {
		this.deadZone = options.deadZone ?? 0.15;
		this.threshold = options.buttonThreshold ?? 0.5;
	}

	poll(): void {
		const pads = Array.from(this.getGamepads()).filter(
			(pad): pad is GamepadLike =>
				pad !== null && pad !== undefined && pad.connected !== false,
		);
		const down = new Set<number>();

		for (const pad of pads) {
			for (const index of pressedButtons(pad, this.threshold)) down.add(index);
		}

		this.left = strongest(pads.map(pad => readStick(pad, 0, this.deadZone)));
		this.right = strongest(pads.map(pad => readStick(pad, 2, this.deadZone)));

		let pressed: number | undefined;

		for (const index of down) {
			if (!this.down.has(index)) {
				pressed = pressed === undefined ? index : Math.min(pressed, index);
			}
		}

		this.pressedNow = pressed;
		this.down = down;
		this.active =
			this.active ||
			pressed !== undefined ||
			this.left.x !== 0 ||
			this.left.y !== 0 ||
			this.right.x !== 0 ||
			this.right.y !== 0;
	}

	isButtonDown(index: number): boolean {
		return this.down.has(index);
	}

	stick(which: 'left' | 'right'): Vec2 {
		const stick = which === 'left' ? this.left : this.right;

		return { x: stick.x, y: stick.y };
	}

	/** True while any button is held. */
	get anyButtonDown(): boolean {
		return this.down.size > 0;
	}

	/** The lowest button index that went down in the last `poll`, for rebinding. */
	get newlyPressed(): number | undefined {
		return this.pressedNow;
	}

	/** True when a button was pressed or a stick left the dead zone since the last `endFrame`. */
	get used(): boolean {
		return this.active;
	}

	endFrame(): void {
		this.active = false;
	}
}
