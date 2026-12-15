import { afterEach, describe, expect, it } from 'vitest';
import {
	ServiceAlreadyRegisteredError,
	ServiceNotRegisteredError,
	ServiceRegistry,
	createServiceKey,
	engineServices,
} from './services.js';
import { resetEngine } from './reset.js';

interface Clock {
	now(): number;
}

const clockKey = createServiceKey<Clock>('clock');

afterEach(() => resetEngine());

describe('ServiceRegistry', () => {
	it('registers and gets a service', () => {
		const registry = new ServiceRegistry();
		const clock: Clock = { now: () => 1 };

		registry.register(clockKey, clock);

		expect(registry.get(clockKey)).toBe(clock);
		expect(registry.tryGet(clockKey)).toBe(clock);
		expect(registry.has(clockKey)).toBe(true);
	});

	it('get throws a clear error for a missing service', () => {
		const registry = new ServiceRegistry();

		expect(() => registry.get(clockKey)).toThrow(ServiceNotRegisteredError);
		expect(() => registry.get(clockKey)).toThrow(/"clock"/);
	});

	it('tryGet returns undefined for a missing service', () => {
		expect(new ServiceRegistry().tryGet(clockKey)).toBeUndefined();
	});

	it('register throws when the key is taken', () => {
		const registry = new ServiceRegistry();

		registry.register(clockKey, { now: () => 1 });

		expect(() => registry.register(clockKey, { now: () => 2 })).toThrow(
			ServiceAlreadyRegisteredError,
		);
		expect(() => registry.register(clockKey, { now: () => 2 })).toThrow(/replace/);
	});

	it('replace sets the service and returns the previous one', () => {
		const registry = new ServiceRegistry();
		const first: Clock = { now: () => 1 };
		const second: Clock = { now: () => 2 };

		expect(registry.replace(clockKey, first)).toBeUndefined();
		expect(registry.replace(clockKey, second)).toBe(first);
		expect(registry.get(clockKey)).toBe(second);
	});

	it('rejects null and undefined services', () => {
		const registry = new ServiceRegistry();

		expect(() => registry.register(clockKey, null as unknown as Clock)).toThrow(TypeError);
		expect(() => registry.replace(clockKey, undefined as unknown as Clock)).toThrow(/remove/);
	});

	it('two keys with the same name are different services', () => {
		const registry = new ServiceRegistry();
		const other = createServiceKey<Clock>('clock');

		registry.register(clockKey, { now: () => 1 });

		expect(registry.has(other)).toBe(false);
	});

	it('remove and clear forget services', () => {
		const registry = new ServiceRegistry();
		const other = createServiceKey<string>('name');

		registry.register(clockKey, { now: () => 1 });
		registry.register(other, 'x');

		expect(registry.remove(clockKey)).toBe(true);
		expect(registry.remove(clockKey)).toBe(false);

		registry.clear();

		expect(registry.has(other)).toBe(false);
	});

	it('falsy services such as 0 are kept', () => {
		const registry = new ServiceRegistry();
		const key = createServiceKey<number>('zero');

		registry.register(key, 0);

		expect(registry.get(key)).toBe(0);
	});
});

describe('engineServices', () => {
	it('is cleared by resetEngine', () => {
		engineServices.register(clockKey, { now: () => 1 });
		resetEngine();

		expect(engineServices.has(clockKey)).toBe(false);
	});
});
