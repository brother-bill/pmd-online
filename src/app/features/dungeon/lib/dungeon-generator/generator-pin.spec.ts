import { SEEDED_GENERATOR_PINS, SEEDED_LIVE_GENERATOR_PATH, SeededLiveGeneratorSchema, seededGeneratorVersionFor } from '@singularity/pmd-contracts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GENERATOR_VERSION } from './generator-version';

/**
 * How api-time learns which floors this build carries (doc 87 §12).
 *
 * A Daily Descent or Weekly Trial is played on one floor generator, and a
 * client on another refuses it by name. api-time takes a new one into use
 * when the game carrying it is live: it reads `public/generator.json` from
 * the deployed site. A bump that forgets the file ships a build whose
 * players are turned away from both runs, so it goes red here. The fix is
 * to write the new `GENERATOR_VERSION` there, and nothing else: no date, and
 * no change in pmd-contracts.
 */
describe('the generator the live game says it carries', () => {
    it('is GENERATOR_VERSION, in the file api-time reads', () => {
        const file = readFileSync(resolve(process.cwd(), 'public', `.${SEEDED_LIVE_GENERATOR_PATH}`), 'utf8');
        expect(SeededLiveGeneratorSchema.parse(JSON.parse(file))).toEqual({ generator: GENERATOR_VERSION });
    });

    it('is no longer dated ahead of its deploy: the pin table is closed at 22', () => {
        expect(SEEDED_GENERATOR_PINS.at(-1)).toEqual({ fromDay: '2026-12-27', version: 22 });
        expect(GENERATOR_VERSION).toBeGreaterThanOrEqual(22);
        // Never played: 18 shipped inside 19, and 20's day was never reached (#7345).
        for (const never of [18, 20]) expect(SEEDED_GENERATOR_PINS.map(pin => pin.version)).not.toContain(never);
        expect(seededGeneratorVersionFor('2026-12-26')).toBe(21);
    });

    it('plays generator 23 from 2026-12-31, the game day after its deploy (doc 109)', () => {
        const v23 = SEEDED_GENERATOR_PINS.find(pin => pin.version === 23);
        expect(v23?.fromDay).toBe('2026-12-31');
        expect(seededGeneratorVersionFor('2026-12-30')).toBe(22);
        expect(seededGeneratorVersionFor('2026-12-31')).toBe(23);
    });
});
