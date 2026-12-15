import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventBus, engineEvents } from './events.js';
import { Logger, type LogEntry } from './log.js';
import { resetEngine } from './reset.js';

interface Events {
	'round:ended': { winner: number };
	tick: number;
}

const quietLogger = (): { logger: Logger; entries: LogEntry[] } => {
	const logger = new Logger();
	const entries: LogEntry[] = [];

	logger.sink = entry => entries.push(entry);

	return { logger, entries };
};

afterEach(() => resetEngine());

describe('EventBus', () => {
	it('calls every subscriber with the message, in subscription order', () => {
		const bus = new EventBus<Events>();
		const calls: string[] = [];

		bus.on('round:ended', message => calls.push(`a${message.winner}`));
		bus.on('round:ended', message => calls.push(`b${message.winner}`));
		bus.publish('round:ended', { winner: 1 });

		expect(calls).toEqual(['a1', 'b1']);
	});

	it('keeps names apart', () => {
		const bus = new EventBus<Events>();
		const handler = vi.fn();

		bus.on('tick', handler);
		bus.publish('round:ended', { winner: 1 });

		expect(handler).not.toHaveBeenCalled();
	});

	it('publishing with no subscribers does nothing', () => {
		expect(() => new EventBus<Events>().publish('tick', 1)).not.toThrow();
	});

	it('on returns a function that stops the subscription, and calling it twice is safe', () => {
		const bus = new EventBus<Events>();
		const handler = vi.fn();
		const stop = bus.on('tick', handler);

		bus.publish('tick', 1);
		stop();
		stop();
		bus.publish('tick', 2);

		expect(handler).toHaveBeenCalledTimes(1);
		expect(bus.listenerCount('tick')).toBe(0);
	});

	it('stopping one of two subscriptions of the same handler leaves the other', () => {
		const bus = new EventBus<Events>();
		const handler = vi.fn();
		const stopFirst = bus.on('tick', handler);

		bus.on('tick', handler);
		stopFirst();
		stopFirst();
		bus.publish('tick', 1);

		expect(handler).toHaveBeenCalledTimes(1);
		expect(bus.listenerCount('tick')).toBe(1);
	});

	it('off removes one subscription of a handler', () => {
		const bus = new EventBus<Events>();
		const handler = vi.fn();

		bus.on('tick', handler);
		bus.on('tick', handler);
		bus.off('tick', handler);
		bus.off('round:ended', () => {});
		bus.publish('tick', 1);

		expect(handler).toHaveBeenCalledTimes(1);
	});

	it('once calls the handler a single time', () => {
		const bus = new EventBus<Events>();
		const handler = vi.fn();

		bus.once('tick', handler);
		bus.publish('tick', 1);
		bus.publish('tick', 2);

		expect(handler).toHaveBeenCalledExactlyOnceWith(1);
	});

	it('a failing subscriber is logged and does not stop the others', () => {
		const { logger, entries } = quietLogger();
		const bus = new EventBus<Events>(logger);
		const after = vi.fn();

		bus.on('tick', () => {
			throw new Error('boom');
		});
		bus.on('tick', after);
		bus.publish('tick', 1);

		expect(after).toHaveBeenCalledWith(1);
		expect(entries).toHaveLength(1);
		expect(entries[0]?.level).toBe('error');
		expect(entries[0]?.line).toContain('boom');
	});

	it('subscribing inside a handler takes effect from the next publish', () => {
		const bus = new EventBus<Events>();
		const late = vi.fn();

		bus.once('tick', () => {
			bus.on('tick', late);
		});
		bus.publish('tick', 1);

		expect(late).not.toHaveBeenCalled();

		bus.publish('tick', 2);

		expect(late).toHaveBeenCalledWith(2);
	});

	it('unsubscribing inside a handler does not skip the other subscribers of that publish', () => {
		const bus = new EventBus<Events>();
		const second = vi.fn();
		const stop = bus.on('tick', () => stop());

		bus.on('tick', second);
		bus.publish('tick', 1);
		bus.publish('tick', 2);

		expect(second).toHaveBeenCalledTimes(2);
	});

	it('keeps the same subscriber list between publishes (no allocation on the hot path)', () => {
		const bus = new EventBus<Events>();
		const lists = (bus as unknown as { lists: Map<string, unknown> }).lists;

		bus.on('tick', () => {});

		const before = lists.get('tick');

		bus.publish('tick', 1);
		bus.publish('tick', 2);

		expect(lists.get('tick')).toBe(before);

		bus.on('tick', () => {});

		expect(lists.get('tick')).not.toBe(before);
	});

	it('clear removes the subscribers of one name or of all names', () => {
		const bus = new EventBus<Events>();
		const tick = vi.fn();
		const ended = vi.fn();
		const stop = bus.on('tick', tick);

		bus.on('round:ended', ended);
		bus.clear('tick');
		bus.publish('tick', 1);
		bus.publish('round:ended', { winner: 1 });

		expect(tick).not.toHaveBeenCalled();
		expect(ended).toHaveBeenCalledTimes(1);

		bus.clear();
		bus.publish('round:ended', { winner: 2 });
		stop();

		expect(ended).toHaveBeenCalledTimes(1);
		expect(bus.listenerCount('round:ended')).toBe(0);
	});

	it('a cleared subscription cannot remove a newer one of the same handler', () => {
		const bus = new EventBus<Events>();
		const handler = vi.fn();
		const stopOld = bus.on('tick', handler);

		bus.clear();
		bus.on('tick', handler);
		stopOld();
		bus.publish('tick', 1);

		expect(handler).toHaveBeenCalledTimes(1);
	});
});

describe('engineEvents', () => {
	it('is cleared by resetEngine', () => {
		const handler = vi.fn();

		engineEvents.on('anything', handler);
		resetEngine();
		engineEvents.publish('anything', 1);

		expect(handler).not.toHaveBeenCalled();
	});
});
