/** Number of posters on the reel of the roulette. */
export const reelLength = 40;
/** Place on the reel where the drawn work stops, leaving posters after it. */
export const reelStop = 33;

/** A source of numbers from 0 included to 1 excluded, such as `Math.random`. */
export type Random = () => number;

/** Index of an element of a list of `count` elements, drawn with `random`. */
export function drawIndex(count: number, random: Random): number {
	return Math.min(count - 1, Math.floor(random() * count));
}

/** Copy of `items` in a random order. */
export function shuffled<T>(items: readonly T[], random: Random): T[] {
	const copy = [...items];
	for (let index = copy.length - 1; index > 0; index--) {
		const other = drawIndex(index + 1, random);
		[copy[index], copy[other]] = [copy[other] as T, copy[index] as T];
	}
	return copy;
}

/**
 * Posters shown on the reel: the pool in a random order, repeated to fill the reel, with the drawn
 * work at `reelStop` and never next to itself when the pool allows it.
 */
export function buildReel<T>(pool: readonly T[], winner: T, random: Random): T[] {
	if (pool.length === 0) return [];
	const others = pool.filter((item) => item !== winner);
	const filler = others.length > 0 ? others : [winner];
	const reel: T[] = [];
	let round: T[] = [];
	while (reel.length < reelLength) {
		if (round.length === 0) round = shuffled(filler, random);
		reel.push(round.pop() as T);
	}
	reel[reelStop] = winner;
	return reel;
}
