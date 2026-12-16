/** A 2D value. A `THREE.Vector2` can be passed where a `Vec2` is expected. */
export interface Vec2 {
	x: number;
	y: number;
}

/** The kind of device the player used last. Used to show the right prompts ("Space" or "A"). */
export type InputScheme = 'keyboard-mouse' | 'touch' | 'gamepad' | 'xr';

export const inputSchemes: readonly InputScheme[] = ['keyboard-mouse', 'touch', 'gamepad', 'xr'];

/** What an action carries: a held button, one number (a wheel), or a 2D value (move, look). */
export type ActionKind = 'button' | 'axis' | 'vector2';

/** Buttons of an `xr-standard` controller (`XRInputSource.gamepad`). */
export type XrButton = 'trigger' | 'squeeze' | 'touchpad' | 'thumbstick' | 'primary' | 'secondary';

export type XrHand = 'left' | 'right' | 'any';

/**
 * One physical control. A binding is plain data, so bindings can be saved as JSON and rebound by the player. The
 * device (and so the scheme) follows from `kind`.
 */
export type Binding =
	// Keyboard and mouse
	| { kind: 'key'; code: string }
	| { kind: 'keys2d'; up: string; down: string; left: string; right: string }
	| { kind: 'mouse-button'; button: number }
	| { kind: 'mouse-delta' }
	| { kind: 'wheel' }
	// Touch (fed by `TouchControls`)
	| { kind: 'touch-stick' }
	| { kind: 'touch-look' }
	| { kind: 'touch-button'; name: string }
	// Gamepad (standard mapping)
	| { kind: 'gamepad-button'; index: number }
	| { kind: 'gamepad-stick'; stick: 'left' | 'right' }
	// WebXR controllers (xr-standard mapping)
	| { kind: 'xr-button'; control: XrButton; hand: XrHand }
	| { kind: 'xr-stick'; hand: 'left' | 'right' };

export interface ActionDefinition {
	/** Unique name, for example `jump`. Custom actions use their own names (`shop`). */
	name: string;
	kind: ActionKind;
	/** Default bindings, any mix of schemes. */
	bindings: readonly Binding[];
	/** `vector2` only: limit the length to 1 (a move with a keyboard and a stick at once). Default false. */
	clamp?: boolean;
	/**
	 * `vector2` only: the value is a rotation in degrees for this frame (x right, y up), the same on every device.
	 * Mouse and touch drags are scaled per pixel, sticks and keys per second. Default false: raw values (pixels for
	 * a drag, -1..1 for sticks and keys).
	 */
	look?: boolean;
}

/** The part of a `Gamepad` that is read. A `Gamepad` fits. */
export interface GamepadLike {
	connected?: boolean;
	buttons: ReadonlyArray<{ pressed: boolean; value: number }>;
	axes: ReadonlyArray<number>;
}

/** The part of an `XRInputSource` that is read. An `XRInputSource` fits. */
export interface XrInputSourceLike {
	handedness: string;
	/** Absent for tracked hands: hand poses never count as input and never switch the scheme. */
	gamepad?: GamepadLike | null;
	hand?: unknown;
}

/** The part of an `XRSession` that is read. An `XRSession` fits. */
export interface XrSessionLike {
	inputSources: Iterable<XrInputSourceLike>;
	addEventListener(type: 'end', listener: () => void): void;
	removeEventListener(type: 'end', listener: () => void): void;
}

/** What keyboard, mouse and touch listeners are added to: `window`, `document` or an element. */
export type InputTarget = EventTarget;

export type GetGamepads = () => ReadonlyArray<GamepadLike | null | undefined>;
