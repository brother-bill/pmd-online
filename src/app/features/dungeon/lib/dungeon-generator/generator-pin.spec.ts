import { SEEDED_GENERATOR_PINS, seededGeneratorVersionFor } from '@singularity/pmd-contracts';
import { GENERATOR_VERSION } from './generator-version';

/**
 * The seeded runs' generator pin keeps up with this build (doc 87 §4.3 and
 * §9.2.4).
 *
 * A Daily Descent or Weekly Trial names the floor generator it is played on
 * (`SEEDED_GENERATOR_PINS` in pmd-contracts' `seeded-gen.ts`), and a client
 * on another version refuses the run by name. The pin is a table in the
 * contracts lib, which cannot import `GENERATOR_VERSION`, so nothing tied
 * the two together: version 16 shipped on 2026-12-12 with the table still
 * ending at 15, and every current build would have refused the daily.
 *
 * So the newest row has to be this build's version. A bump that forgets
 * the row goes red here; the fix is to append
 * `{ fromDay: <the game day after it lands>, version: GENERATOR_VERSION }`
 * in pmd-contracts (append only) and point `libs/pmd-shared` at it.
 */
describe('the seeded-run generator pin', () => {
    it('ends at GENERATOR_VERSION', () => {
        const newest = SEEDED_GENERATOR_PINS.at(-1);
        expect(newest?.version).toBe(GENERATOR_VERSION);
    });

    it('never plays generator 18, which no deploy carried (owner 2026-12-17)', () => {
        // 18's changes (Monster Houses, the modern wild movesets) shipped
        // inside 19, so the table goes 17 → 19, both rows rising.
        expect(SEEDED_GENERATOR_PINS.map(pin => pin.version)).not.toContain(18);
        for (let i = 1; i < SEEDED_GENERATOR_PINS.length; i++) {
            expect(SEEDED_GENERATOR_PINS[i].version).toBeGreaterThan(SEEDED_GENERATOR_PINS[i - 1].version);
            expect(SEEDED_GENERATOR_PINS[i].fromDay > SEEDED_GENERATOR_PINS[i - 1].fromDay).toBe(true);
        }
    });

    it('plays generator 20 from 2026-12-23, after a deploy carrying it is live (owner 2026-12-19)', () => {
        // Generator 20 keeps buried items out of rock nothing can open. Every
        // seeded run of a day is played on one generator, and the deploy that
        // carries 20 had no date when it was pinned, so its row was moved from
        // 2026-12-21 to 2026-12-23: a day before it still plays 19.
        expect(SEEDED_GENERATOR_PINS.find(pin => pin.version === 20)).toEqual({ fromDay: '2026-12-23', version: 20 });
        expect(seededGeneratorVersionFor('2026-12-22')).toBe(19);
        expect(seededGeneratorVersionFor('2026-12-23')).toBe(20);
    });

    it('plays generator 21 (a Monster House lays at most two traps) from 2026-12-24, the day after 20 starts', () => {
        // 20 shipped on 2026-12-19, so the cap took a version of its own
        // (player report 2026-12-19), and 2026-12-23 was already 20's.
        expect(SEEDED_GENERATOR_PINS.find(pin => pin.version === 21)).toEqual({ fromDay: '2026-12-24', version: 21 });
        expect(seededGeneratorVersionFor('2026-12-23')).toBe(20);
        expect(seededGeneratorVersionFor('2026-12-24')).toBe(21);
    });
});
