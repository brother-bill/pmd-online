import { describe, expect, it } from 'vitest';
import { isChordedPress } from './chorded-press';

describe('isChordedPress', () => {
    it.each([
        ['left alone', 0, 1, false],
        ['right alone', 2, 2, false],
        ['middle alone', 1, 4, false],
        ['left with the right held', 0, 3, true],
        ['right with the left held', 2, 3, true],
        ['left with the middle held', 0, 5, true],
    ])('%s', (_name, button, buttons, chorded) => {
        expect(isChordedPress(new MouseEvent('mousedown', { button, buttons }))).toBe(chorded);
    });
});
