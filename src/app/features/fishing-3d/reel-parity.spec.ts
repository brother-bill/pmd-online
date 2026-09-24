import { describe, expect, it } from 'vitest';

import type { Fish3dTier } from '../../shared/lib/fishing/fishing-machine-3d';
import {
    type ParityRow,
    Player,
    REACTION_MODELS,
    type ReactionModel,
    formatParityTable,
    parityTable,
    simulate2dCast,
    simulate3dCast,
} from '../../../testing/fishing-reel-sim';

/**
 * Doc 44 §2.3, "Balance against the 2D reel": the Lakeside reel must not be
 * the better way to fish, nor the worse one. A simulated player plays both
 * reels with ONE reaction model (`src/testing/fishing-reel-sim.ts`), cast for
 * cast on the same machine seed, and per tier the 3D land rate has to sit
 * within `AGREED_GAP_PTS` of the 2D one. If it drifts, the fix is the 3D
 * reel's `fish3d*` knobs — never the roll.
 *
 * The gap is asserted for the `typical` player. The sharp and slow players
 * are printed beside it: the 2D reel is the same fight whatever bit, while
 * the 3D one grows harder by tier on purpose (reps, window, turn rate), so a
 * slow player's rare fish are where the two reels part, and a reviewer
 * should see by how much. That is accepted (owner, 2026-09-24) because
 * Patient fishing and Simple reel give the same odds without the fight, and
 * the lake names them after two rare-or-better losses
 * (`FishingService.settingsHint`); the fights are not to be lengthened.
 */

/** "Within a few points" (§2.3), as the owner set it on 2026-09-24. */
const AGREED_GAP_PTS = 3;
/** Enough casts that one lucky cast moves a rate by a quarter point. */
const CASTS_PER_TIER = 400;
const TIERS: readonly Fish3dTier[] = ['junk', 'common', 'uncommon', 'rare', 'veryRare', 'legendary'];

/** Each player's table is played once and shared by the tests that read it. */
const tables = new Map<ReactionModel, ParityRow[]>();
function tableFor(model: ReactionModel): ParityRow[] {
    let rows = tables.get(model);
    if (!rows) {
        rows = parityTable(model, TIERS, CASTS_PER_TIER);
        tables.set(model, rows);
    }
    return rows;
}

describe('reel parity: 2D pond vs Lakeside 3D (doc 44 §2.3, F3D-5)', () => {
    const typical = REACTION_MODELS.find(model => model.name === 'typical')!;

    it(`the typical player lands every tier within ${AGREED_GAP_PTS} points on both reels`, () => {
        const rows = tableFor(typical);
        // The table the PR body carries; printed so a knob change shows it.
        console.info(`\n${formatParityTable(typical, rows)}\n`);
        for (const row of rows) {
            expect(Math.abs(row.gapPts), `${row.tier}: 2D ${row.rate2d}, 3D ${row.rate3d}`).toBeLessThanOrEqual(
                AGREED_GAP_PTS,
            );
        }
    });

    for (const model of REACTION_MODELS.filter(m => m.name !== 'typical')) {
        it(`prints the ${model.name} player beside it (diagnostic, not asserted)`, () => {
            const rows = tableFor(model);
            console.info(`\n${formatParityTable(model, rows)}\n`);
            expect(rows).toHaveLength(TIERS.length);
        });
    }

    it('a rarer fish is never easier to land on the 3D reel (slow player)', () => {
        // The tiering is the point of the 3D reel: a rarer fish is never
        // EASIER to land than a commoner one.
        const slow = REACTION_MODELS.find(model => model.name === 'slow')!;
        const rows = tableFor(slow).filter(row => row.tier !== 'junk');
        for (let i = 1; i < rows.length; i++) {
            expect(rows[i].rate3d, `${rows[i].tier} vs ${rows[i - 1].tier}`).toBeLessThanOrEqual(
                rows[i - 1].rate3d + 0.01,
            );
        }
    });

    it('the sim is a replay: the same seeds give the same outcome on both reels', () => {
        const a = [simulate2dCast(42, new Player(typical, 7)), simulate3dCast(42, 'rare', new Player(typical, 7))];
        const b = [simulate2dCast(42, new Player(typical, 7)), simulate3dCast(42, 'rare', new Player(typical, 7))];
        expect(b).toEqual(a);
    });

    it('a player who never reacts misses the strike on both reels — the strike is shared', () => {
        const frozen = new Player({ name: 'frozen', latencyMs: 60_000, latencyJitterMs: 0, timingJitterMs: 0 }, 1);
        expect(simulate2dCast(9, frozen)).toBe('missed');
        expect(simulate3dCast(9, 'common', frozen)).toBe('missed');
    });
});
