import { expect } from '@jest/globals';
import { count_graphemes } from '../handler/v1/helpers.ts';

describe('count graphemes', () => {
    it('returns 0 for empty', () => {
        expect(count_graphemes('')).toBe(0);
    });

    it('single ASCII or Unicode', () => {
        expect(count_graphemes('a')).toBe(1);
        expect(count_graphemes('é')).toBe(1);
        expect(count_graphemes('e\u0301')).toBe(1);
    });

    it('simple emoji', () => {
        expect(count_graphemes('👍')).toBe(1);
        expect(count_graphemes('🔥')).toBe(1);
        expect(count_graphemes('❤️')).toBe(1);
        expect(count_graphemes('🥺')).toBe(1);
    });

    it('complex emoji', () => {
        expect(count_graphemes('👍🏽')).toBe(1); // skin-tone
        expect(count_graphemes('🇬🇧')).toBe(1); // flag pair
        expect(count_graphemes('🏴󠁧󠁢󠁷󠁬󠁳󠁿')).toBe(1); // tag sequence
        expect(count_graphemes('1️⃣')).toBe(1); // keycap sequence
        expect(count_graphemes('👨‍👩‍👧‍👦')).toBe(1); // ZWJ family sequence
        expect(count_graphemes('👩‍🔬')).toBe(1); // ZWJ profession sequence
        expect(count_graphemes('🧑🏽‍🤝‍🧑🏻')).toBe(1); // ZWJ with multiple skin tones
    });

    it('longer strings', () => {
        expect(count_graphemes('Crag')).toBe(4);
        expect(count_graphemes('👍👍')).toBe(2);
        expect(count_graphemes('🇬🇧🏴󠁧󠁢󠁷󠁬󠁳󠁿')).toBe(2);
        expect(count_graphemes('👨‍👩‍👧‍👦🔥')).toBe(2);
        expect(count_graphemes('hi 👋🏽')).toBe(4);
        expect(count_graphemes("uWu")).toBe(3);
    });
});
