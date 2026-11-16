import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    SLEEPER_FLOAT_LOOP_MS,
    SLEEPER_LABEL_KEY,
    SLEEPER_LINE_KEY,
    SQUARE_SLEEPER_KEY,
    sleeperInteractable,
    sleeperLetter,
    liveDisplayHeight,
    speciesForDexId,
} from './square-sleeper';

/**
 * The sleeper under the tree on square v4 (owner 2026-10-22): a Pokémon
 * asleep, floating zzZ; walking up and pressing the button shows a "zzZ…"
 * bubble. No dialogue, no state: the same answer every time.
 */

const packs = ['en', 'es', 'ja'].map(lang => [lang, JSON.parse(readFileSync(`public/i18n/${lang}.json`, 'utf8'))] as const);

describe('who is asleep', () => {
    it('the contract\'s dex id names the species; nonsense names nobody', () => {
        expect(speciesForDexId('0143')).toEqual({ name: 'Snorlax', dexNo: 143 });
        expect(speciesForDexId('0000')).toBeNull();
        expect(speciesForDexId('abcd')).toBeNull();
    });

    it('is an interactable on the sleeper\'s spot, labelled "<name> (asleep)"', () => {
        const row = sleeperInteractable({ species: '0143', x: 428, y: 470, facing: 'down' }, 'Snorlax');
        expect(row).toMatchObject({ key: SQUARE_SLEEPER_KEY, x: 428, y: 470, label: { key: SLEEPER_LABEL_KEY, speciesParams: { name: 'Snorlax' } } });
    });
});

describe('the answer is i18n\'d, in every pack', () => {
    it.each(packs)('%s has the label and the line', (_lang, pack) => {
        const sleeper = pack.story.square.sleeper;
        expect(sleeper.label).toContain('{{name}}');
        expect(sleeper.zzz).toMatch(/z/i);
        expect(SLEEPER_LINE_KEY).toBe('story.square.sleeper.zzz');
    });
});

describe('the floating letters', () => {
    it('each rises and fades in a loop, a third of a loop behind the one before', () => {
        const at = (i: number, t: number) => sleeperLetter(i, t, false);
        expect(at(0, 0)).toEqual({ dx: 0, dy: -0, alpha: 0 });
        expect(at(1, 0)).toEqual(at(0, SLEEPER_FLOAT_LOOP_MS / 3));
        expect(at(0, SLEEPER_FLOAT_LOOP_MS * 0.5).alpha).toBe(1);
        expect(at(0, SLEEPER_FLOAT_LOOP_MS * 0.5).dy).toBe(-7);
        expect(at(0, SLEEPER_FLOAT_LOOP_MS * 0.99).alpha).toBeLessThan(0.1);
        for (let t = 0; t < SLEEPER_FLOAT_LOOP_MS; t += 37) {
            const letter = at(2, t);
            expect(letter.alpha).toBeGreaterThanOrEqual(0);
            expect(letter.alpha).toBeLessThanOrEqual(1);
            expect(letter.dy).toBeLessThanOrEqual(0);
            expect(letter.dy).toBeGreaterThanOrEqual(-14);
        }
    });

    it('reduced motion: still, all three showing, stepped like a printed zzZ', () => {
        for (const t of [0, 1234]) {
            expect([0, 1, 2].map(i => sleeperLetter(i, t, true))).toEqual([
                { dx: 0, dy: -0, alpha: 1 },
                { dx: 5, dy: -5, alpha: 1 },
                { dx: 10, dy: -10, alpha: 1 },
            ]);
        }
    });
});

describe('its height, read every frame for the letters', () => {
    it('is the drawn height while the atlas is live', () => {
        expect(liveDisplayHeight({ frame: { texture: {} }, displayHeight: 40 })).toBe(40);
    });

    it('is null once the next scene evicted its atlas, instead of throwing in the game loop', () => {
        // A removed texture leaves the sprite holding a destroyed Frame
        // (`texture` and `data` null), and Phaser's `displayHeight` getter then throws.
        const evicted = {
            frame: { texture: null },
            get displayHeight(): number {
                throw new TypeError("Cannot read properties of null (reading 'sourceSize')");
            },
        };
        expect(liveDisplayHeight(evicted)).toBeNull();
        expect(liveDisplayHeight({ frame: null, displayHeight: 0 })).toBeNull();
    });
});
