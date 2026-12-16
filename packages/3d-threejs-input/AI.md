# AI usage guide for @wawjs/3d-threejs-input

Context for Codex, Claude Code, Cursor and other coding agents in a project or package that depends on
`@wawjs/3d-threejs-input`. It is the TypeScript port of the Unity package `3d-unity-input`: one set of input
actions for mouse and keyboard, touch, gamepad and WebXR controllers, so other packages never read a device. It
depends only on `@wawjs/3d-threejs-core` and does not import `three` (no `three` peer dependency).

## Agent instructions

Copy these notes into the project's `AGENTS.md` or `CLAUDE.md`:

```md
- Input comes from one `InputManager` (`@wawjs/3d-threejs-input`). Read actions (`Actions.move`, `Actions.look`,
  `Actions.jump`, `Actions.select`), never `KeyboardEvent`, `navigator.getGamepads()` or `XRInputSource` in game code.
- Call `input.update(dt)` exactly once per frame, before anything reads an action. Call `input.dispose()` on teardown.
- `look` is already in degrees for this frame. Do not multiply by a per pixel factor again.
- A new key or button is a new action (`defineAction`) with bindings, never a new `addEventListener`.
- Tests inject a fake event target, fake gamepads and a fake XR session; they never need a real device.
```

## Public API (`src/index.ts`)

### Values and bindings (`types.ts`)

```ts
interface Vec2 {
	x: number;
	y: number;
} // a THREE.Vector2 can be passed wherever a Vec2 is expected
type InputScheme = 'keyboard-mouse' | 'touch' | 'gamepad' | 'xr';
const inputSchemes: readonly InputScheme[];
type ActionKind = 'button' | 'axis' | 'vector2';
type XrButton = 'trigger' | 'squeeze' | 'touchpad' | 'thumbstick' | 'primary' | 'secondary';
type XrHand = 'left' | 'right' | 'any';

type Binding =
	// plain JSON data; the scheme follows from `kind`
	| { kind: 'key'; code: string } // KeyboardEvent.code: 'KeyW', 'Space'
	| { kind: 'keys2d'; up; down; left; right: string }
	| { kind: 'mouse-button'; button: number }
	| { kind: 'mouse-delta' }
	| { kind: 'wheel' }
	| { kind: 'touch-stick' }
	| { kind: 'touch-look' }
	| { kind: 'touch-button'; name: string }
	| { kind: 'gamepad-button'; index: number }
	| { kind: 'gamepad-stick'; stick: 'left' | 'right' }
	| { kind: 'xr-button'; control: XrButton; hand: XrHand }
	| { kind: 'xr-stick'; hand: 'left' | 'right' };

interface ActionDefinition {
	name: string;
	kind: ActionKind;
	bindings: readonly Binding[];
	clamp?: boolean; // vector2: limit the length to 1 (move)
	look?: boolean; // vector2: value is degrees for this frame (see below)
}

interface GamepadLike {
	connected?: boolean;
	buttons: ReadonlyArray<{ pressed: boolean; value: number }>;
	axes: ReadonlyArray<number>;
}
interface XrInputSourceLike {
	handedness: string;
	gamepad?: GamepadLike | null;
	hand?: unknown;
}
interface XrSessionLike {
	inputSources: Iterable<XrInputSourceLike>;
	addEventListener(type: 'end', l: () => void): void;
	removeEventListener(type: 'end', l: () => void): void;
}
type InputTarget = EventTarget;
type GetGamepads = () => ReadonlyArray<GamepadLike | null | undefined>;
```

A real `Gamepad`, `XRInputSource` and `XRSession` fit these structural types.

### Default actions and helpers (`bindings.ts`)

```ts
const Actions: { select; move; look; jump; sprint; crouch; interact }; // the names, as string literals
const defaultActions: readonly ActionDefinition[]; // select, move, look, jump, sprint, crouch, interact
function schemeOf(binding: Binding): InputScheme;
function sameBinding(a: Binding, b: Binding): boolean;
function applyDeadZone(x: number, y: number, deadZone: number): Vec2; // round dead zone, rescaled, length <= 1
function describeBinding(binding: Binding): string; // 'Space', 'W', 'Mouse 1', 'RT', 'Trigger (right)'
```

### `InputManager` (`manager.ts`)

```ts
class InputManager {
	constructor(options?: InputManagerOptions);
	readonly touch: TouchControls;
	pointerDegreesPerPixel: number; // 0.1
	touchLookScale: number; // 1.5
	stickDegreesPerSecond: number; // 180
	invertY: boolean;
	readonly scheme: InputScheme;
	enabled: boolean; // false: every action reads zero (a menu is open)
	readonly isRebinding: boolean;
	readonly actionNames: string[];

	update(dt: number): void; // once per frame; dt in seconds
	defineAction(definition: ActionDefinition): void; // throws if the name exists
	hasAction(name: string): boolean;
	isDown(name: string): boolean; // held (button), or away from zero (axis, vector)
	wasPressed(name: string): boolean; // edge, true for one update
	wasReleased(name: string): boolean;
	getAxis(name: string): number;
	getVector<T extends Vec2 = Vec2>(name: string, out?: T): T; // out may be a THREE.Vector2

	getBindings(name: string, scheme?: InputScheme): Binding[];
	setBindings(name: string, scheme: InputScheme, bindings: readonly Binding[]): void; // saves
	resetBindings(name?: string): void; // saves
	startRebind(
		name: string,
		scheme: InputScheme,
		options?: { index?: number },
	): Promise<Binding | null>;
	cancelRebind(): void;

	setXrSession(session: XrSessionLike | null): void;
	dispose(): void; // removes every listener; safe twice
}

interface InputManagerOptions {
	target?: InputTarget; // default window
	getGamepads?: GetGamepads; // default navigator.getGamepads
	storage?: StorageAdapter; // default engineStorage()
	persist?: boolean; // default true
	actions?: readonly ActionDefinition[]; // default defaultActions; [] for none
	touch?: TouchControls;
	isPointerLocked?: () => boolean; // mouse look only while true
	screenHeight?: () => number; // default window.innerHeight
	initialScheme?: InputScheme; // default initialScheme(navigator)
	gamepad?: { deadZone?: number; buttonThreshold?: number }; // 0.15, 0.5
	pointerDegreesPerPixel?;
	touchLookScale?;
	stickDegreesPerSecond?;
	invertY?;
}

function initialScheme(env: {
	userAgent?: string;
	maxTouchPoints?: number;
	xrActive?: boolean;
}): InputScheme;
```

### Touch (`touch.ts`)

```ts
class TouchControls {
	// logic only, no DOM
	constructor(options?: { stickRadius?: number }); // 60 px
	stickRadius: number;
	readonly stick: Vec2; // y up
	beginStick(id, x, y): void;
	moveStick(id, x, y): void;
	endStick(id): void;
	beginLook(id, x, y): void;
	moveLook(id, x, y): void;
	endLook(id): void;
	setButton(name: string, down: boolean): void;
	isDown(name: string): boolean;
	readonly lookDelta: Vec2; // pixels since the last frame, y down
	reset(): void;
}
function attachTouchRegions(
	controls: TouchControls,
	regions: { stick?; look?; buttons?: Record<string, EventTarget> },
	options?: { pointerTypes?: readonly string[] },
): () => void; // default ['touch']; returns detach
```

### Devices (`keyboard-mouse.ts`, `gamepad.ts`, `xr.ts`)

`KeyboardMouseSource`, `GamepadSource`, `XrSource`, `readStick`, `strongest`, `xrButtonIndex` are exported for
tests and for apps that need one device without the manager. Games use the `InputManager`.

### Saved keys (`store.ts`)

```ts
const bindingsKey = 'input.bindings';
type BindingOverrides = Record<string, Partial<Record<InputScheme, Binding[]>>>;
function loadOverrides(storage): BindingOverrides;
function saveOverrides(storage, overrides): void;
function effectiveBindings(definition, override): Binding[];
function isBinding(value: unknown): value is Binding;
```

### Events (`events.ts`, merged into `EngineEventMap`)

```ts
'input:action':           { action: string; kind: ActionKind; phase: 'started' | 'ended'; value: number | Vec2 }
'input:scheme-changed':   { scheme: InputScheme; previous: InputScheme }
'input:bindings-changed': { action: string | null }       // null: every action
```

`input:action` fires when a button goes down or up, and when a vector or axis leaves or returns to zero. It does
not fire every frame: read values with `getVector` / `getAxis`.

## Usage rules

- One `InputManager` per game. Create it after the page exists, call `update(dt)` first in the frame, `dispose()`
  on teardown (also in tests: `afterEach(() => input.dispose())`).
- Conventions: `move` x right, y forward (W is +y), length at most 1. `look` x right, y up, in degrees. Every 2D
  value from a pointer or a stick has y up; raw pixel values (a non `look` action on `mouse-delta`) have y up too.
- Every device is live at the same time. `scheme` only chooses prompts; it does not mute other devices.
- Character code: build the movement command from actions: `move.x` and `move.y` become the local right and
  forward amounts (Unity `CharacterCommand.Move` is a world vector with x and z), `jump` from `wasPressed`
  (the character buffers it), `sprint` and `crouch` from `isDown`, yaw from the accumulated `look.x`.
- A custom action needs a stable name: saved keys are stored by name. A game adds its actions at startup, before or
  after the manager loads; saved keys apply either way.
- Rebinding: only `button` actions, schemes `keyboard-mouse` (next key or mouse button, Esc cancels), `gamepad` and
  `xr` (next button). Touch buttons belong to the game's layout. Rebinding replaces one binding of the scheme
  (`index`, default 0); it does not detect two actions on one key.
- XR: pass the session you started (`navigator.xr.requestSession`) to `setXrSession`; the app owns its lifetime.
  Hand tracking (an input source without `gamepad`) is ignored: it never acts and never switches the scheme.
- Pointer lock is the app's job (`canvas.requestPointerLock()` on a click); pass `isPointerLocked`.
- Tests: use `new EventTarget()` as `target`, dispatch `Object.assign(new Event('keydown'), { code: 'KeyW' })`
  (pointer events: `pointerType`, `button`, `movementX`, `movementY`), pass `getGamepads: () => fakePads` and a
  fake session; `// @vitest-environment jsdom` only for specs that need a real DOM.

## Traps

- Reading an action before `update` (or after `dispose`) gives zero; reading an unknown name throws.
- `wasPressed` is per `update`, not per event: call `update` once per frame and read all actions after it.
- Key repeat is ignored. Keys typed into an `input`, `textarea`, `select` or content editable element are ignored
  (a key release is always honored, so nothing sticks).
- Touch screens fire mouse events after a tap; only pointer events of type `mouse` and `pen` count for the mouse,
  so a tap does not switch the scheme to `keyboard-mouse`.
- Gamepad API needs a secure context and a button press before a pad shows up. `getGamepads` is polled each
  `update`; there are no connect events here.
- The standard mapping is assumed (0 A, 1 B, 2 X, 3 Y, 6 and 7 triggers, 10 and 11 stick clicks; axes 0 to 3).
  A pad with another mapping needs its own bindings.
- A saved scheme override replaces the defaults of that scheme only. Clearing a scheme (`setBindings(name, scheme,
[])`) is saved too.
- `LocalStorageAdapter` may keep values only in memory when writes fail; see core.
- Reaching `three`: nothing here does. Copy into `THREE.Vector2` with `getVector(name, vector2)`.

## Not ported from the Unity package (and why)

- `InputActionAsset`, maps and groups: the web has no Input System asset. Actions and schemes are plain data.
- The UI map (`Navigate`, `Point`, `Click`, ...) and `EngineInput.UI`: the browser DOM already handles UI input.
- XR poses (`TryReadHandAim`, `TryReadHead`, tracked pose actions): three.js reads poses from `XRFrame` and the
  `WebXRManager`; a future `3d-threejs-xr` package owns that. Haptics and `DominantHand` also belong there.
- `Turn` (XR body turn) and the numbered hotbar `Slot1..N` / `NextSlot`, `ToggleView`, `Pause`: add them as custom
  actions where a game needs them (`look` on an XR stick gives the turn).
- `EngineTouchControls` (a virtual Input System device) and `TouchLookArea` (a uGUI component): replaced by
  `TouchControls` and `attachTouchRegions`.
- Stable binding GUIDs and `LoadBindingOverridesFromJson`: bindings are plain JSON, saved per action name and
  scheme.
- Simulator aliases and `Application.isMobilePlatform`: replaced by `initialScheme` over the user agent.
- Interactive rebinding of vector actions and of touch controls.
