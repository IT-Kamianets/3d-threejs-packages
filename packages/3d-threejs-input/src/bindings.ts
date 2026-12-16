import type { ActionDefinition, Binding, InputScheme, Vec2 } from './types.js';

/** Names of the built-in actions. */
export const Actions = {
	/** Fire, pick, press (mouse left, gamepad right trigger, XR right trigger). */
	select: 'select',
	/** Walk: x right, y forward, length 0..1. */
	move: 'move',
	/** Turn the view, in degrees this frame: x right, y up. Same size on every device. */
	look: 'look',
	jump: 'jump',
	sprint: 'sprint',
	crouch: 'crouch',
	interact: 'interact',
} as const;

const key = (code: string): Binding => ({ kind: 'key', code });
const pad = (index: number): Binding => ({ kind: 'gamepad-button', index });
const xr = (
	control: 'trigger' | 'squeeze' | 'thumbstick' | 'primary' | 'secondary',
	hand: 'left' | 'right',
): Binding => ({
	kind: 'xr-button',
	control,
	hand,
});
const touch = (name: string): Binding => ({ kind: 'touch-button', name });

/**
 * The actions every game gets, with the same defaults as the Unity package `3d-unity-input`. Games add their own
 * with `InputManager.defineAction`.
 */
export const defaultActions: readonly ActionDefinition[] = [
	{
		name: Actions.select,
		kind: 'button',
		bindings: [
			{ kind: 'mouse-button', button: 0 },
			pad(7),
			xr('trigger', 'right'),
			touch('select'),
		],
	},
	{
		name: Actions.move,
		kind: 'vector2',
		clamp: true,
		bindings: [
			{ kind: 'keys2d', up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
			{
				kind: 'keys2d',
				up: 'ArrowUp',
				down: 'ArrowDown',
				left: 'ArrowLeft',
				right: 'ArrowRight',
			},
			{ kind: 'gamepad-stick', stick: 'left' },
			{ kind: 'xr-stick', hand: 'left' },
			{ kind: 'touch-stick' },
		],
	},
	{
		name: Actions.look,
		kind: 'vector2',
		look: true,
		bindings: [
			{ kind: 'mouse-delta' },
			{ kind: 'touch-look' },
			{ kind: 'gamepad-stick', stick: 'right' },
			{ kind: 'xr-stick', hand: 'right' },
		],
	},
	{
		name: Actions.jump,
		kind: 'button',
		bindings: [key('Space'), pad(0), xr('primary', 'right'), touch('jump')],
	},
	{
		name: Actions.sprint,
		kind: 'button',
		bindings: [key('ShiftLeft'), pad(10), xr('thumbstick', 'left'), touch('sprint')],
	},
	{
		name: Actions.crouch,
		kind: 'button',
		bindings: [key('ControlLeft'), pad(1), xr('secondary', 'right'), touch('crouch')],
	},
	{
		name: Actions.interact,
		kind: 'button',
		bindings: [key('KeyE'), pad(2), xr('squeeze', 'right'), touch('interact')],
	},
];

/** The scheme a binding belongs to. */
export function schemeOf(binding: Binding): InputScheme {
	switch (binding.kind) {
		case 'key':
		case 'keys2d':
		case 'mouse-button':
		case 'mouse-delta':
		case 'wheel':
			return 'keyboard-mouse';
		case 'touch-stick':
		case 'touch-look':
		case 'touch-button':
			return 'touch';
		case 'gamepad-button':
		case 'gamepad-stick':
			return 'gamepad';
		case 'xr-button':
		case 'xr-stick':
			return 'xr';
	}
}

/** Two bindings are the same control. */
export function sameBinding(a: Binding, b: Binding): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Round stick dead zone. Inside `deadZone` the result is zero; outside, the length is rescaled so it still reaches
 * 1 at the rim, which avoids a jump when the stick leaves the dead zone. The result has length at most 1.
 */
export function applyDeadZone(x: number, y: number, deadZone: number): Vec2 {
	const length = Math.hypot(x, y);

	if (length <= deadZone || length === 0) return { x: 0, y: 0 };

	const scaled = Math.min(1, (length - deadZone) / (1 - deadZone));

	return { x: (x / length) * scaled, y: (y / length) * scaled };
}

const keyNames: Record<string, string> = {
	Space: 'Space',
	ShiftLeft: 'Shift',
	ShiftRight: 'Shift',
	ControlLeft: 'Ctrl',
	ControlRight: 'Ctrl',
	AltLeft: 'Alt',
	AltRight: 'Alt',
	ArrowUp: 'Up',
	ArrowDown: 'Down',
	ArrowLeft: 'Left',
	ArrowRight: 'Right',
	Enter: 'Enter',
	Escape: 'Esc',
	Tab: 'Tab',
};

const gamepadNames = [
	'A',
	'B',
	'X',
	'Y',
	'LB',
	'RB',
	'LT',
	'RT',
	'Back',
	'Start',
	'L3',
	'R3',
	'D-pad Up',
	'D-pad Down',
	'D-pad Left',
	'D-pad Right',
	'Home',
];

const xrNames: Record<string, string> = {
	trigger: 'Trigger',
	squeeze: 'Grip',
	touchpad: 'Touchpad',
	thumbstick: 'Thumbstick click',
	primary: 'A / X',
	secondary: 'B / Y',
};

/**
 * A short label for a binding, for a controls screen: `Space`, `W`, `Mouse 1`, `RT`, `Trigger`. Games with their
 * own art replace it.
 */
export function describeBinding(binding: Binding): string {
	switch (binding.kind) {
		case 'key':
			return keyNames[binding.code] ?? binding.code.replace(/^(Key|Digit|Numpad)/, '');
		case 'keys2d':
			return [binding.up, binding.left, binding.down, binding.right]
				.map(code => keyNames[code] ?? code.replace(/^Key/, ''))
				.join('');
		case 'mouse-button':
			return `Mouse ${binding.button + 1}`;
		case 'mouse-delta':
			return 'Mouse';
		case 'wheel':
			return 'Wheel';
		case 'touch-stick':
			return 'Left stick';
		case 'touch-look':
			return 'Drag';
		case 'touch-button':
			return binding.name;
		case 'gamepad-button':
			return gamepadNames[binding.index] ?? `Button ${binding.index}`;
		case 'gamepad-stick':
			return binding.stick === 'left' ? 'Left stick' : 'Right stick';
		case 'xr-button':
			return `${xrNames[binding.control] ?? binding.control}${binding.hand === 'any' ? '' : ` (${binding.hand})`}`;
		case 'xr-stick':
			return `Thumbstick (${binding.hand})`;
	}
}
