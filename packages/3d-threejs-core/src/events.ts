import { engineLog, type Logger } from './log.js';

/** Stops a subscription. Calling it again does nothing. */
export type Unsubscribe = () => void;

/** The shape of a bus: event name to message type. */
export type EventMap = object;

/**
 * Packages add their events here by declaration merging, so `engineEvents.publish('scene:loaded', ...)` is
 * type checked everywhere:
 *
 * ```ts
 * declare module '@wawjs/3d-threejs-core' {
 *     interface EngineEventMap {
 *         'scene:loaded': { id: string };
 *     }
 * }
 * ```
 */
export interface EngineEventMap {}

interface Subscription<TMessage> {
	handler: (message: TMessage) => void;
	active: boolean;
}

/**
 * Typed events between parts that should not know each other: the game core publishes `round:ended`, the HUD and
 * audio subscribe. The event name is the channel. Local to this page; it does not cross the network.
 *
 * - `publish` does not allocate: the subscribers of a name are kept as an array that is rebuilt when someone
 *   subscribes or unsubscribes, never when someone publishes.
 * - One failing subscriber is logged and does not stop the others.
 * - Subscribing or unsubscribing inside a handler takes effect from the next publish.
 */
export class EventBus<TEvents extends EventMap = Record<string, unknown>> {
	// Handlers are stored with the message type erased; the public methods keep them typed.
	private readonly lists = new Map<keyof TEvents, readonly Subscription<never>[]>();

	constructor(private readonly log: Logger = engineLog) {}

	/** Subscribes to `type`. Returns the function that stops it; subscribing the same handler twice calls it twice. */
	on<K extends keyof TEvents & string>(
		type: K,
		handler: (message: TEvents[K]) => void,
	): Unsubscribe {
		const subscription: Subscription<TEvents[K]> = { handler, active: true };

		this.lists.set(type, [...(this.lists.get(type) ?? []), subscription]);

		return () => this.remove(type, subscription);
	}

	/** Like {@link on}, but stops itself after the first message. */
	once<K extends keyof TEvents & string>(
		type: K,
		handler: (message: TEvents[K]) => void,
	): Unsubscribe {
		const stop: Unsubscribe = this.on(type, message => {
			stop();
			handler(message);
		});

		return stop;
	}

	/** Stops the first subscription of `handler` to `type`, if there is one. Prefer the function `on` returns. */
	off<K extends keyof TEvents & string>(type: K, handler: (message: TEvents[K]) => void): void {
		const found = this.lists.get(type)?.find(item => item.handler === handler);

		if (found) this.remove(type, found);
	}

	/** Calls every subscriber of `type` with `message`, in the order they subscribed. */
	publish<K extends keyof TEvents & string>(type: K, message: TEvents[K]): void {
		const list = this.lists.get(type);

		if (!list) return;

		for (let i = 0; i < list.length; i++) {
			const subscription = list[i] as Subscription<never>;

			try {
				subscription.handler(message as never);
			} catch (error) {
				this.log.error(
					'Events',
					`A subscriber of "${type}" threw: ${describe(error)}`,
					error,
				);
			}
		}
	}

	/** How many subscribers `type` has. */
	listenerCount<K extends keyof TEvents & string>(type: K): number {
		return this.lists.get(type)?.length ?? 0;
	}

	/** Removes every subscriber of `type`, or of every name when called without one. */
	clear<K extends keyof TEvents & string>(type?: K): void {
		const lists = type === undefined ? [...this.lists.values()] : [this.lists.get(type) ?? []];

		for (const list of lists) for (const subscription of list) subscription.active = false;

		if (type === undefined) this.lists.clear();
		else this.lists.delete(type);
	}

	private remove(type: keyof TEvents, subscription: Subscription<never>): void {
		if (!subscription.active) return;

		subscription.active = false;

		// A new array, so a publish in progress keeps walking the old one.
		const remaining = (this.lists.get(type) ?? []).filter(item => item !== subscription);

		if (remaining.length) this.lists.set(type, remaining);
		else this.lists.delete(type);
	}
}

const describe = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

/** The bus every package uses. Event names and messages come from {@link EngineEventMap}. */
export const engineEvents = new EventBus<EngineEventMap & Record<string, unknown>>();
