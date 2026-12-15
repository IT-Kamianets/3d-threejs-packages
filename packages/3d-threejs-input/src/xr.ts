import { readStick, strongest } from './gamepad.js';
import type { Vec2, XrButton, XrHand, XrInputSourceLike, XrSessionLike } from './types.js';

/** Button index of each control on an `xr-standard` gamepad. */
export const xrButtonIndex: Record<XrButton, number> = {
	trigger: 0,
	squeeze: 1,
	touchpad: 2,
	thumbstick: 3,
	primary: 4,
	secondary: 5,
};

const xrButtons = Object.keys(xrButtonIndex) as XrButton[];
const keyOf = (control: XrButton, hand: 'left' | 'right' | 'none'): string => `${control}:${hand}`;

export interface XrOptions {
	deadZone?: number;
	buttonThreshold?: number;
	/** Called when the session ends. */
	onEnd?: () => void;
}

/**
 * WebXR controllers through an `XRSession` the app passes in (the app creates and ends the session). Controllers
 * are read like gamepads, once per frame by `poll`. Tracked hands (input sources with no `gamepad`) are ignored on
 * purpose: a headset reports hand poses every frame whether or not the player uses them, so poses never count as
 * input and never switch the active scheme.
 */
export class XrSource {
	private down = new Set<string>();
	private sticks = new Map<string, Vec2>();
	private active = false;
	private pressedNow: { control: XrButton; hand: 'left' | 'right' } | undefined;
	private readonly deadZone: number;
	private readonly threshold: number;
	private readonly onEnd: () => void;
	private ended = false;

	constructor(
		readonly session: XrSessionLike,
		options: XrOptions = {},
	) {
		this.deadZone = options.deadZone ?? 0.15;
		this.threshold = options.buttonThreshold ?? 0.5;
		this.onEnd = () => {
			this.ended = true;
			this.down.clear();
			this.sticks.clear();
			options.onEnd?.();
		};
		session.addEventListener('end', this.onEnd);
	}

	poll(): void {
		if (this.ended) return;

		const down = new Set<string>();
		const sticks = new Map<string, Vec2[]>();
		let pressed: { control: XrButton; hand: 'left' | 'right' } | undefined;

		for (const source of Array.from(this.session.inputSources) as XrInputSourceLike[]) {
			const pad = source.gamepad;

			if (!pad || pad.connected === false) continue;

			const hand =
				source.handedness === 'left' || source.handedness === 'right'
					? source.handedness
					: 'none';

			for (const control of xrButtons) {
				const button = pad.buttons[xrButtonIndex[control]];

				if (!button || !(button.pressed || button.value > this.threshold)) continue;

				const key = keyOf(control, hand);

				down.add(key);

				if (!this.down.has(key) && hand !== 'none' && !pressed) pressed = { control, hand };
			}

			// xr-standard: axes 0 and 1 are the touchpad, 2 and 3 the thumbstick. Some controllers report only two.
			const first = pad.axes.length >= 4 ? 2 : 0;
			const list = sticks.get(hand) ?? [];

			list.push(readStick(pad, first, this.deadZone));
			sticks.set(hand, list);
		}

		this.sticks = new Map([...sticks].map(([hand, list]) => [hand, strongest(list)]));
		this.pressedNow = pressed;
		this.down = down;
		this.active =
			this.active ||
			pressed !== undefined ||
			[...this.sticks.values()].some(s => s.x !== 0 || s.y !== 0);
	}

	isButtonDown(control: XrButton, hand: XrHand): boolean {
		if (hand === 'any') {
			return (
				this.down.has(keyOf(control, 'left')) ||
				this.down.has(keyOf(control, 'right')) ||
				this.down.has(keyOf(control, 'none'))
			);
		}

		return this.down.has(keyOf(control, hand));
	}

	stick(hand: 'left' | 'right'): Vec2 {
		const stick = this.sticks.get(hand) ?? { x: 0, y: 0 };

		return { x: stick.x, y: stick.y };
	}

	/** True while any controller button is held. */
	get anyButtonDown(): boolean {
		return this.down.size > 0;
	}

	/** The first control that went down in the last `poll`, for rebinding. */
	get newlyPressed(): { control: XrButton; hand: 'left' | 'right' } | undefined {
		return this.pressedNow;
	}

	get used(): boolean {
		return this.active;
	}

	endFrame(): void {
		this.active = false;
	}

	dispose(): void {
		this.session.removeEventListener('end', this.onEnd);
		this.down.clear();
		this.sticks.clear();
	}
}
