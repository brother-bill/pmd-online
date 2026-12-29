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

    it('never plays generator 20, which shipped but whose day was never reached (#7345)', () => {
        // 20 shipped in build 2026.12.19+579d11c while its row said
        // 2026-12-23, so every live client refused the days still pinned to
        // 19. A client plays only its own GENERATOR_VERSION, so the row was
        // dropped before its day, as 18's was, and 21 took the day.
        expect(SEEDED_GENERATOR_PINS.map(pin => pin.version)).not.toContain(20);
        expect(seededGeneratorVersionFor('2026-12-20')).toBe(19);
    });

    it('plays generator 21 on 2026-12-22, the game day after its deploy (#7345)', () => {
        const v21 = SEEDED_GENERATOR_PINS.find(pin => pin.version === 21);
        expect(v21?.fromDay).toBe('2026-12-22');
        expect(seededGeneratorVersionFor(v21?.fromDay ?? '')).toBe(21);
        expect(seededGeneratorVersionFor('2026-12-21')).toBe(19);
    });

    it('plays generator 22 from 2026-12-27, the game day after its deploy', () => {
        const v22 = SEEDED_GENERATOR_PINS.find(pin => pin.version === 22);
        expect(v22?.fromDay).toBe('2026-12-27');
        expect(seededGeneratorVersionFor('2026-12-26')).toBe(21);
        expect(seededGeneratorVersionFor('2026-12-27')).toBe(22);
    });

    it('plays generator 23 from 2026-12-31, the game day after its deploy (doc 109)', () => {
        const v23 = SEEDED_GENERATOR_PINS.find(pin => pin.version === 23);
        expect(v23?.fromDay).toBe('2026-12-31');
        expect(seededGeneratorVersionFor('2026-12-30')).toBe(22);
        expect(seededGeneratorVersionFor('2026-12-31')).toBe(23);
    });
});
