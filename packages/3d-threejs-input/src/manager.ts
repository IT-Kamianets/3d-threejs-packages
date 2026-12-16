import {
	engineEvents,
	engineLog,
	engineStorage,
	type StorageAdapter,
} from '@wawjs/3d-threejs-core';
import { defaultActions, schemeOf } from './bindings.js';
import { GamepadSource, type GamepadOptions } from './gamepad.js';
import { KeyboardMouseSource } from './keyboard-mouse.js';
import {
	bindingsKey,
	effectiveBindings,
	equalsDefaults,
	loadOverrides,
	saveOverrides,
	type BindingOverrides,
} from './store.js';
import { TouchControls } from './touch.js';
import type {
	ActionDefinition,
	Binding,
	GetGamepads,
	InputScheme,
	InputTarget,
	Vec2,
	XrSessionLike,
} from './types.js';
import { XrSource } from './xr.js';

const logCategory = 'Input';

/** What decides the scheme before the player has used anything. */
export interface SchemeEnvironment {
	userAgent?: string;
	maxTouchPoints?: number;
	/** An immersive WebXR session is already running. */
	xrActive?: boolean;
}

/**
 * The scheme to start in: XR on a headset (a Quest browser) or with a running XR session, touch on phones and
 * tablets, otherwise keyboard and mouse. Pure: pass what you know.
 */
export function initialScheme(environment: SchemeEnvironment): InputScheme {
	const agent = environment.userAgent ?? '';

	if (environment.xrActive || /quest|oculus/i.test(agent)) return 'xr';

	// iPadOS reports a Mac, but has a touch screen.
	if (
		/android|iphone|ipad|ipod|mobile/i.test(agent) ||
		(/macintosh/i.test(agent) && (environment.maxTouchPoints ?? 0) > 1)
	) {
		return 'touch';
	}

	return 'keyboard-mouse';
}

export interface InputManagerOptions {
	/** Where keyboard, mouse and wheel listeners go. Default `window` when there is one. */
	target?: InputTarget;
	/** Default `navigator.getGamepads()` when there is one. */
	getGamepads?: GetGamepads;
	/** Where the player's bindings are saved. Default `engineStorage()`. */
	storage?: StorageAdapter;
	/** Save and load the player's bindings. Default true. */
	persist?: boolean;
	/** The actions to define. Default `defaultActions`; pass `[]` for none. */
	actions?: readonly ActionDefinition[];
	/** Use your own touch controls object. Default a new one (`manager.touch`). */
	touch?: TouchControls;
	/** Mouse movement turns the view only while this is true (usually `document.pointerLockElement !== null`). */
	isPointerLocked?: () => boolean;
	/** The height of the screen in pixels, to make a touch drag the same on every phone. Default `window.innerHeight`. */
	screenHeight?: () => number;
	/** The scheme to start in. Default from `initialScheme` and the browser. */
	initialScheme?: InputScheme;
	gamepad?: GamepadOptions;
	/** Look rotation per pixel of mouse or touch movement, in degrees. Default 0.1. */
	pointerDegreesPerPixel?: number;
	/** Touch look speed relative to the mouse, after scaling to a 1080 pixel tall screen. Default 1.5. */
	touchLookScale?: number;
	/** Look rotation with a stick or key held fully over, in degrees per second. Default 180. */
	stickDegreesPerSecond?: number;
	invertY?: boolean;
}

export interface RebindOptions {
	/** Which binding of that scheme to replace, counting from 0. Default 0. A new binding is added if there is none. */
	index?: number;
}

interface ActionState {
	definition: ActionDefinition;
	bindings: Binding[];
	active: boolean;
	wasActive: boolean;
	axis: number;
	vector: Vec2;
}

interface RebindState {
	action: string;
	scheme: InputScheme;
	index: number;
	resolve: (binding: Binding | null) => void;
	stopCapture?: () => void;
}

const rebindableKinds = new Set(['key', 'mouse-button', 'gamepad-button', 'xr-button']);

/** Binding kinds that deliver a position change or a tilt that depends on time. */
const continuousKinds = new Set(['keys2d', 'gamepad-stick', 'xr-stick', 'touch-stick']);

const schemePriority: readonly InputScheme[] = ['xr', 'gamepad', 'touch', 'keyboard-mouse'];

/**
 * The one place input comes from. Other packages read actions (`select`, `move`, `look`, `jump`) from it and never
 * read a device. Create one per game, call `update(dt)` once per frame, and `dispose()` when the game ends.
 *
 * - Every device is live at the same time; the active scheme only says which prompts to show.
 * - The scheme follows the last real use: a key, a click, a touch, a gamepad button or a stick left the dead zone,
 *   a controller button. Poses of tracked hands never switch it. Starting an XR session selects `xr`.
 * - Bindings the player changed are saved through the core storage (`input.bindings`). Actions defined later still
 *   get the saved keys, and schemes the player never touched keep the defaults.
 */
export class InputManager {
	/** The touch controls the `touch-*` bindings read. Feed them with `attachTouchRegions` or by hand. */
	readonly touch: TouchControls;

	/** Look rotation per pixel of mouse or touch movement, in degrees. */
	pointerDegreesPerPixel: number;
	touchLookScale: number;
	stickDegreesPerSecond: number;
	invertY: boolean;

	private readonly states = new Map<string, ActionState>();
	private readonly keyboardMouse: KeyboardMouseSource | undefined;
	private readonly gamepad: GamepadSource;
	private xr: XrSource | undefined;
	private currentScheme: InputScheme;
	private schemeBeforeXr: InputScheme | undefined;
	private overrides: BindingOverrides = {};
	private rebinding: RebindState | undefined;
	/** After a gamepad or XR rebind: the captured press must not also act, so actions wait until it is let go. */
	private holdOff = false;
	private enabledFlag = true;
	private disposed = false;
	private readonly options: InputManagerOptions;

	constructor(options: InputManagerOptions = {}) {
		this.options = options;
		this.touch = options.touch ?? new TouchControls();
		this.pointerDegreesPerPixel = options.pointerDegreesPerPixel ?? 0.1;
		this.touchLookScale = options.touchLookScale ?? 1.5;
		this.stickDegreesPerSecond = options.stickDegreesPerSecond ?? 180;
		this.invertY = options.invertY ?? false;

		const target = options.target ?? (typeof window === 'undefined' ? undefined : window);

		this.keyboardMouse = target
			? new KeyboardMouseSource({
					target,
					...(options.isPointerLocked
						? { isPointerLocked: options.isPointerLocked }
						: {}),
				})
			: undefined;
		this.gamepad = new GamepadSource(
			options.getGamepads ?? defaultGetGamepads,
			options.gamepad,
		);
		this.currentScheme =
			options.initialScheme ??
			initialScheme(
				typeof navigator === 'undefined'
					? {}
					: { userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints },
			);

		if (this.persist) this.overrides = loadOverrides(this.storage);

		for (const definition of options.actions ?? defaultActions) this.defineAction(definition);
	}

	/** The kind of device the player used last. */
	get scheme(): InputScheme {
		return this.currentScheme;
	}

	/** Gameplay input on or off. Off while a menu is open: every action reads as zero and ends. */
	get enabled(): boolean {
		return this.enabledFlag;
	}

	set enabled(value: boolean) {
		this.enabledFlag = value;
	}

	/** True while the app waits for the player to press a new key (`startRebind`). */
	get isRebinding(): boolean {
		return this.rebinding !== undefined;
	}

	/** The names of the defined actions. */
	get actionNames(): string[] {
		return [...this.states.keys()];
	}

	/**
	 * Adds an action. Throws if the name is taken. Keys the player saved for this name are applied, and schemes the
	 * player never changed keep the defaults of `definition`, so an action added in a later version works.
	 */
	defineAction(definition: ActionDefinition): void {
		this.assertAlive();

		if (!definition.name) throw new Error('An input action needs a name.');

		if (this.states.has(definition.name))
			throw new Error(`Input action '${definition.name}' is already defined.`);

		this.states.set(definition.name, {
			definition,
			bindings: effectiveBindings(definition, this.overrides[definition.name]),
			active: false,
			wasActive: false,
			axis: 0,
			vector: { x: 0, y: 0 },
		});
	}

	hasAction(name: string): boolean {
		return this.states.has(name);
	}

	/** Held now (buttons), or away from zero (axes and vectors). */
	isDown(name: string): boolean {
		return this.state(name).active;
	}

	/** Went down in the last `update`. Also true for one frame when a tap was shorter than a frame. */
	wasPressed(name: string): boolean {
		const state = this.state(name);

		return state.active && !state.wasActive;
	}

	/** Went up in the last `update`. */
	wasReleased(name: string): boolean {
		const state = this.state(name);

		return !state.active && state.wasActive;
	}

	/** An axis action (a wheel), or 1 and 0 for a button, or the x of a vector. */
	getAxis(name: string): number {
		return this.state(name).axis;
	}

	/** A vector action (`move`, `look`). Pass `out` (a plain object or a `THREE.Vector2`) to avoid an allocation. */
	getVector<T extends Vec2 = Vec2>(name: string, out?: T): T {
		const vector = this.state(name).vector;
		const result = out ?? ({ x: 0, y: 0 } as T);

		result.x = vector.x;
		result.y = vector.y;

		return result;
	}

	/** The bindings an action has now, of one scheme or all. A copy. */
	getBindings(name: string, scheme?: InputScheme): Binding[] {
		const { bindings } = this.state(name);

		return (scheme ? bindings.filter(binding => schemeOf(binding) === scheme) : bindings).map(
			binding => ({ ...binding }),
		);
	}

	/** Replaces the bindings of one scheme of an action and saves them. Every binding must belong to `scheme`. */
	setBindings(name: string, scheme: InputScheme, bindings: readonly Binding[]): void {
		const state = this.state(name);

		for (const binding of bindings) {
			if (schemeOf(binding) !== scheme)
				throw new Error(`Binding '${binding.kind}' does not belong to scheme '${scheme}'.`);
		}

		const copy = bindings.map(binding => ({ ...binding }));
		const override = { ...this.overrides[name] };

		if (equalsDefaults(state.definition, scheme, copy)) {
			delete override[scheme];
		} else {
			override[scheme] = copy;
		}

		if (Object.keys(override).length === 0) {
			delete this.overrides[name];
		} else {
			this.overrides[name] = override;
		}

		state.bindings = effectiveBindings(state.definition, this.overrides[name]);
		this.save();
		engineEvents.publish('input:bindings-changed', { action: name });
	}

	/** Back to the defaults of one action, or of all (also keys saved for actions that are not defined yet). */
	resetBindings(name?: string): void {
		if (name === undefined) {
			this.overrides = {};

			for (const state of this.states.values())
				state.bindings = [...state.definition.bindings];
		} else {
			const state = this.state(name);

			delete this.overrides[name];
			state.bindings = [...state.definition.bindings];
		}

		this.save();
		engineEvents.publish('input:bindings-changed', { action: name ?? null });
	}

	/**
	 * Waits for the player to press a new control for one button binding. Resolves with the new binding (already
	 * saved), or with `null` when the player pressed Escape (keyboard), or the app called `cancelRebind`. Only button
	 * actions of the schemes `keyboard-mouse`, `gamepad` and `xr` can be rebound. While waiting, every action reads
	 * as zero, so the pressed key does not also act.
	 */
	startRebind(
		name: string,
		scheme: InputScheme,
		options: RebindOptions = {},
	): Promise<Binding | null> {
		const state = this.state(name);

		if (state.definition.kind !== 'button')
			throw new Error(
				`Only button actions can be rebound; '${name}' is ${state.definition.kind}.`,
			);

		if (scheme === 'touch')
			throw new Error('Touch controls are drawn by the game and are not rebound here.');

		this.cancelRebind();

		return new Promise(resolve => {
			const rebind: RebindState = {
				action: name,
				scheme,
				index: options.index ?? 0,
				resolve,
			};

			this.rebinding = rebind;

			if (scheme === 'keyboard-mouse') {
				rebind.stopCapture = this.keyboardMouse?.captureNext(result =>
					this.finishRebind(rebind, result),
				);
			}
		});
	}

	/** Stops waiting for a new key. The pending `startRebind` resolves with `null`. */
	cancelRebind(): void {
		if (this.rebinding) this.finishRebind(this.rebinding, null);
	}

	/**
	 * Gives the manager the running WebXR session (or `null` for none). A session selects the `xr` scheme; when it
	 * ends the scheme goes back to what it was. The app starts and ends the session; this only reads its controllers.
	 */
	setXrSession(session: XrSessionLike | null): void {
		this.assertAlive();

		const previous = this.xr;

		if (previous && previous.session === session) return;

		this.xr = undefined;
		previous?.dispose();

		if (!session) {
			this.leaveXr();

			return;
		}

		const source: XrSource = new XrSource(session, {
			...(this.options.gamepad ?? {}),
			onEnd: () => {
				if (this.xr !== source) return;

				source.dispose();
				this.xr = undefined;
				this.leaveXr();
			},
		});

		this.xr = source;

		// The click that started the session must not count as the use of another device.
		this.keyboardMouse?.endFrame();
		this.touch.endFrame();
		this.gamepad.endFrame();

		if (this.currentScheme !== 'xr') this.schemeBeforeXr = this.currentScheme;

		this.changeScheme('xr');
	}

	/** Reads every device once and refreshes the actions. Call once per frame. `dt` is the frame time in seconds. */
	update(dt: number): void {
		if (this.disposed) return;

		this.gamepad.poll();
		this.xr?.poll();

		const used = {
			'keyboard-mouse': this.keyboardMouse?.used ?? false,
			touch: this.touch.used,
			gamepad: this.gamepad.used,
			xr: this.xr?.used ?? false,
		};

		this.checkRebindCapture();

		if (this.holdOff && !this.gamepad.anyButtonDown && !this.xr?.anyButtonDown)
			this.holdOff = false;

		const live = this.enabledFlag && this.rebinding === undefined && !this.holdOff;

		for (const [name, state] of this.states) {
			state.wasActive = state.active;
			this.evaluate(state, live, dt);

			if (state.active !== state.wasActive) {
				engineEvents.publish('input:action', {
					action: name,
					kind: state.definition.kind,
					phase: state.active ? 'started' : 'ended',
					value: state.definition.kind === 'vector2' ? { ...state.vector } : state.axis,
				});
			}
		}

		if (!used[this.currentScheme]) {
			const next = schemePriority.find(scheme => used[scheme]);

			if (next) this.changeScheme(next);
		}

		this.keyboardMouse?.endFrame();
		this.touch.endFrame();
		this.gamepad.endFrame();
		this.xr?.endFrame();
	}

	/** Removes every listener and forgets the session. Safe to call twice. */
	dispose(): void {
		if (this.disposed) return;

		this.cancelRebind();
		this.disposed = true;
		this.keyboardMouse?.dispose();
		this.xr?.dispose();
		this.xr = undefined;
		this.touch.reset();
		this.states.clear();
	}

	private get persist(): boolean {
		return this.options.persist !== false;
	}

	private get storage(): StorageAdapter {
		return this.options.storage ?? engineStorage();
	}

	private assertAlive(): void {
		if (this.disposed) throw new Error('The InputManager is disposed.');
	}

	private state(name: string): ActionState {
		const state = this.states.get(name);

		if (!state)
			throw new Error(`Unknown input action '${name}'. Define it with defineAction first.`);

		return state;
	}

	private save(): void {
		if (!this.persist) return;

		try {
			saveOverrides(this.storage, this.overrides);
		} catch (error) {
			engineLog.warning(
				logCategory,
				`Could not save the key bindings (${bindingsKey}): ${String(error)}`,
			);
		}
	}

	private changeScheme(scheme: InputScheme): void {
		if (scheme === this.currentScheme) return;

		const previous = this.currentScheme;

		this.currentScheme = scheme;
		engineEvents.publish('input:scheme-changed', { scheme, previous });
	}

	private leaveXr(): void {
		const back = this.schemeBeforeXr;

		this.schemeBeforeXr = undefined;

		if (this.currentScheme === 'xr' && back) this.changeScheme(back);
	}

	private finishRebind(rebind: RebindState, result: Binding | null): void {
		if (this.rebinding !== rebind) return;

		this.rebinding = undefined;
		rebind.stopCapture?.();

		// A controller button is polled, not an event: the press that was captured is still down.
		if (result && (rebind.scheme === 'gamepad' || rebind.scheme === 'xr')) this.holdOff = true;

		const state = this.states.get(rebind.action);
		let accepted = result;

		if (accepted && (!state || !this.isAcceptable(accepted, rebind.scheme))) accepted = null;

		if (accepted && state) {
			const current = this.getBindings(rebind.action, rebind.scheme);
			const index = Math.min(rebind.index, current.length);

			current[index] = accepted;
			this.setBindings(rebind.action, rebind.scheme, current);
		}

		rebind.resolve(accepted);
	}

	private isAcceptable(binding: Binding, scheme: InputScheme): boolean {
		return rebindableKinds.has(binding.kind) && schemeOf(binding) === scheme;
	}

	private checkRebindCapture(): void {
		const rebind = this.rebinding;

		if (!rebind) return;

		if (rebind.scheme === 'gamepad') {
			const index = this.gamepad.newlyPressed;

			if (index !== undefined) this.finishRebind(rebind, { kind: 'gamepad-button', index });
		} else if (rebind.scheme === 'xr') {
			const pressed = this.xr?.newlyPressed;

			if (pressed)
				this.finishRebind(rebind, {
					kind: 'xr-button',
					control: pressed.control,
					hand: pressed.hand,
				});
		}
	}

	private evaluate(state: ActionState, live: boolean, dt: number): void {
		const { definition } = state;
		let down = false;
		let axis = 0;
		let x = 0;
		let y = 0;

		if (live) {
			for (const binding of state.bindings) {
				if (this.readButton(binding)) down = true;

				const value = this.readAxis(binding);

				if (Math.abs(value) > Math.abs(axis)) axis = value;

				if (definition.kind === 'vector2') {
					const vector = this.readVector(binding, definition, dt);

					x += vector.x;
					y += vector.y;
				}
			}
		}

		if (definition.kind === 'button') {
			state.active = down;
			state.axis = down ? 1 : 0;
			state.vector.x = state.axis;
			state.vector.y = 0;

			return;
		}

		if (definition.kind === 'axis') {
			state.axis = axis === 0 && down ? 1 : axis;
			state.active = state.axis !== 0;
			state.vector.x = state.axis;
			state.vector.y = 0;

			return;
		}

		if (definition.clamp) {
			const length = Math.hypot(x, y);

			if (length > 1) {
				x /= length;
				y /= length;
			}
		}

		state.vector.x = x;
		state.vector.y = y;
		state.axis = x;
		state.active = x !== 0 || y !== 0;
	}

	private readButton(binding: Binding): boolean {
		switch (binding.kind) {
			case 'key':
				return this.keyboardMouse?.isKeyDown(binding.code) ?? false;
			case 'mouse-button':
				return this.keyboardMouse?.isMouseButtonDown(binding.button) ?? false;
			case 'touch-button':
				return this.touch.isDown(binding.name);
			case 'gamepad-button':
				return this.gamepad.isButtonDown(binding.index);
			case 'xr-button':
				return this.xr?.isButtonDown(binding.control, binding.hand) ?? false;
			default:
				return false;
		}
	}

	private readAxis(binding: Binding): number {
		switch (binding.kind) {
			case 'wheel':
				return this.keyboardMouse?.wheel ?? 0;
			case 'gamepad-stick':
				return this.gamepad.stick(binding.stick).x;
			case 'xr-stick':
				return this.xr?.stick(binding.hand).x ?? 0;
			default:
				return 0;
		}
	}

	private readVector(binding: Binding, definition: ActionDefinition, dt: number): Vec2 {
		const raw = this.readRawVector(binding);

		if (!definition.look) return raw;

		// A look action is in degrees for this frame, the same on every device.
		let scale: number;

		if (binding.kind === 'mouse-delta') {
			scale = this.pointerDegreesPerPixel;
		} else if (binding.kind === 'touch-look') {
			const height = Math.max(1, (this.options.screenHeight ?? defaultScreenHeight)());

			scale = (1080 / height) * this.pointerDegreesPerPixel * this.touchLookScale;
		} else if (continuousKinds.has(binding.kind)) {
			scale = this.stickDegreesPerSecond * dt;
		} else {
			scale = 1;
		}

		return { x: raw.x * scale, y: raw.y * scale * (this.invertY ? -1 : 1) };
	}

	/** Raw value of a vector binding: pixels for a pointer or a drag (y up), -1..1 for sticks and keys. */
	private readRawVector(binding: Binding): Vec2 {
		switch (binding.kind) {
			case 'keys2d': {
				const down = (code: string): number =>
					this.keyboardMouse?.isKeyDown(code) ? 1 : 0;

				return {
					x: down(binding.right) - down(binding.left),
					y: down(binding.up) - down(binding.down),
				};
			}
			case 'mouse-delta': {
				const delta = this.keyboardMouse?.mouseDelta ?? { x: 0, y: 0 };

				return { x: delta.x, y: -delta.y };
			}
			case 'touch-stick':
				return this.touch.stick;
			case 'touch-look': {
				const delta = this.touch.lookDelta;

				return { x: delta.x, y: -delta.y };
			}
			case 'gamepad-stick':
				return this.gamepad.stick(binding.stick);
			case 'xr-stick':
				return this.xr?.stick(binding.hand) ?? { x: 0, y: 0 };
			default:
				return { x: 0, y: 0 };
		}
	}
}

const defaultGetGamepads: GetGamepads = () =>
	typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
		? navigator.getGamepads()
		: [];

const defaultScreenHeight = (): number =>
	typeof window === 'undefined' ? 1080 : window.innerHeight;
