import { describe, expect, it } from 'vitest';
import { buildReel, drawIndex, reelLength, reelStop, shuffled } from './roulette';

/** Repeats the given numbers, as a predictable stand-in for `Math.random`. */
function sequence(...values: number[]) {
	let index = 0;
	return () => values[index++ % values.length] ?? 0;
}

describe('roulette', () => {
	it('draws every index and never one past the end', () => {
		expect(drawIndex(4, () => 0)).toBe(0);
		expect(drawIndex(4, () => 0.5)).toBe(2);
		expect(drawIndex(4, () => 0.999999)).toBe(3);
		expect(drawIndex(4, () => 1)).toBe(3);
	});

	it('shuffles without losing or changing items', () => {
		const items = ['a', 'b', 'c', 'd', 'e'];
		const result = shuffled(items, sequence(0.1, 0.7, 0.3, 0.9));
		expect([...result].sort()).toEqual(items);
		expect(items).toEqual(['a', 'b', 'c', 'd', 'e']);
	});

	it('fills the reel and stops on the drawn work', () => {
		const reel = buildReel(['a', 'b', 'c'], 'b', sequence(0.2, 0.8, 0.5));
		expect(reel).toHaveLength(reelLength);
		expect(reel[reelStop]).toBe('b');
		expect(reel.filter((item, index) => item === 'b' && index !== reelStop)).toEqual([]);
	});

	it('repeats the only work of a pool of one', () => {
		const reel = buildReel(['a'], 'a', Math.random);
		expect(reel).toHaveLength(reelLength);
		expect(new Set(reel)).toEqual(new Set(['a']));
	});

	it('leaves the reel empty without any work', () => {
		expect(buildReel([], 'a', Math.random)).toEqual([]);
	});
});
