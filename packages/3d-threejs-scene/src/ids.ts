/** One id that was missing or repeated and the id the object got instead. */
export interface IdChange {
	/** The id in the document, or null when it had none. */
	from: string | null;
	to: string;
}

export interface AssignedIds {
	/** The id to use for each object, in document order. */
	ids: string[];
	changes: IdChange[];
}

const idOf = (item: unknown): string | undefined => {
	const id = (item as { id?: unknown } | null | undefined)?.id;

	return typeof id === 'string' && id !== '' ? id : undefined;
};

/**
 * Makes every object id of a document unique before it is built. The first holder of an id keeps it; a repeated id
 * becomes `id~2`, `id~3`, and a missing one becomes `object-1`, `object-2`, skipping ids already taken.
 */
export const assignSceneIds = (objects: readonly unknown[] | null | undefined): AssignedIds => {
	const ids: string[] = [];
	const changes: IdChange[] = [];

	if (!objects) return { ids, changes };

	const taken = new Set<string>();

	for (const item of objects) {
		const id = idOf(item);

		if (id !== undefined) taken.add(id);
	}

	const firstSeen = new Set<string>();
	let unnamed = 0;

	for (const item of objects) {
		const id = idOf(item);

		if (id !== undefined && !firstSeen.has(id)) {
			firstSeen.add(id);
			ids.push(id);
			continue;
		}

		let fresh: string;

		if (id === undefined) {
			do fresh = `object-${++unnamed}`;
			while (taken.has(fresh));
		} else {
			let n = 1;

			do fresh = `${id}~${++n}`;
			while (taken.has(fresh));
		}

		taken.add(fresh);
		changes.push({ from: id ?? null, to: fresh });
		ids.push(fresh);
	}

	return { ids, changes };
};
