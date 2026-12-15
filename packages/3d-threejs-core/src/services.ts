declare const serviceType: unique symbol;

/**
 * The name of a service and its type. Make one with {@link createServiceKey} and share it from the module that
 * defines the service; two keys with the same name are still two different services.
 */
export interface ServiceKey<T> {
	readonly name: string;
	/** Only carries the type `T`; never set at runtime. */
	readonly [serviceType]?: T;
}

/** Makes a key for a service of type `T`. */
export const createServiceKey = <T>(name: string): ServiceKey<T> => Object.freeze({ name });

/** `get` found nothing registered under the key. */
export class ServiceNotRegisteredError extends Error {
	constructor(readonly key: ServiceKey<unknown>) {
		super(
			`No service "${key.name}" is registered. Register it with engineServices.register(key, service).`,
		);
		this.name = 'ServiceNotRegisteredError';
	}
}

/** `register` found a service already under the key. Use `replace` to change it on purpose. */
export class ServiceAlreadyRegisteredError extends Error {
	constructor(readonly key: ServiceKey<unknown>) {
		super(
			`A service "${key.name}" is already registered. Use engineServices.replace(key, service) to change it.`,
		);
		this.name = 'ServiceAlreadyRegisteredError';
	}
}

/**
 * A small registry of replaceable services, one instance per key. Packages use a default when nothing is
 * registered (the in-memory or `localStorage` storage, for example), so a game registers only what it wants to
 * change: a cloud storage, a test double.
 */
export class ServiceRegistry {
	private readonly services = new Map<ServiceKey<unknown>, unknown>();

	/** Adds a service. Throws {@link ServiceAlreadyRegisteredError} when the key is taken. */
	register<T>(key: ServiceKey<T>, service: T): void {
		assertService(key, service);

		if (this.services.has(key)) throw new ServiceAlreadyRegisteredError(key);

		this.services.set(key, service);
	}

	/** Sets the service for the key, whether or not there was one. Returns the previous service, if any. */
	replace<T>(key: ServiceKey<T>, service: T): T | undefined {
		assertService(key, service);

		const previous = this.services.get(key) as T | undefined;

		this.services.set(key, service);

		return previous;
	}

	/** The service for the key. Throws {@link ServiceNotRegisteredError} when there is none. */
	get<T>(key: ServiceKey<T>): T {
		if (!this.services.has(key)) throw new ServiceNotRegisteredError(key);

		return this.services.get(key) as T;
	}

	/** The service for the key, or `undefined`. */
	tryGet<T>(key: ServiceKey<T>): T | undefined {
		return this.services.get(key) as T | undefined;
	}

	has(key: ServiceKey<unknown>): boolean {
		return this.services.has(key);
	}

	/** Removes the service. Returns true when there was one. */
	remove(key: ServiceKey<unknown>): boolean {
		return this.services.delete(key);
	}

	/** Removes every service. */
	clear(): void {
		this.services.clear();
	}
}

const assertService = (key: ServiceKey<unknown>, service: unknown): void => {
	if (service === null || service === undefined) {
		throw new TypeError(
			`Cannot register ${String(service)} as "${key.name}". Use remove(key) to remove a service.`,
		);
	}
};

/** The registry every package uses. */
export const engineServices = new ServiceRegistry();
