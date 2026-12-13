import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { MoveRankLedger, parkedMoveRankPoints } from '../lib/progression/move-rank-ledger';

/**
 * Move rank points bank where the run banks its experience (doc 87 §5):
 * `persistLeader`, which a floor advance, a Rest, the run's end and the
 * tutorial's return call. Through the scene's own method, on a bare object
 * holding what it reads.
 */

const persistLeader = DungeonScene.prototype['persistLeader'];

function scene(ledger: MoveRankLedger | null, opts: { pit?: boolean; bank?: () => Promise<void> } = {}) {
    const bankMoveRankPoints = vi.fn(opts.bank ?? (async () => undefined));
    const reported = vi.fn();
    const double = {
        run: { isPit: () => opts.pit === true, isDojo: () => false, moveRankLedger: () => ledger },
        saveService: { bankMoveRankPoints, updateRosterEntry: vi.fn(async () => undefined) },
        crashReports: { reportRejection: () => reported },
        entityGrid: { getAllAllies: () => [] },
        allyRoster: new Map(),
    } as unknown as DungeonScene;
    return { double, bankMoveRankPoints, reported };
}

describe('banking move rank points (doc 87 §5)', () => {
    it('folds the run\'s unbanked points into the profile, and the quicksave after it parks none', async () => {
        const ledger = new MoveRankLedger({ tackle: 3 });
        ledger.earn('Tackle');
        ledger.earn('Ember');
        const { double, bankMoveRankPoints } = scene(ledger);

        const persisting = persistLeader.call(double);
        // Taken before the first await: a quicksave written now carries nothing twice
        expect(parkedMoveRankPoints(ledger)).toEqual({});
        await persisting;

        expect(bankMoveRankPoints).toHaveBeenCalledExactlyOnceWith({ tackle: 1, ember: 1 });
        expect(ledger.points('tackle')).toBe(4);
    });

    it('banks in the Pit too, which writes no roster progress', async () => {
        const ledger = new MoveRankLedger();
        ledger.earn('Tackle');
        const { double, bankMoveRankPoints } = scene(ledger, { pit: true });

        await persistLeader.call(double);

        expect(bankMoveRankPoints).toHaveBeenCalledExactlyOnceWith({ tackle: 1 });
    });

    it('writes nothing when the run earned nothing, or has no ledger (a dojo bout, a spar)', async () => {
        const quiet = scene(new MoveRankLedger({ tackle: 30 }));
        await persistLeader.call(quiet.double);
        expect(quiet.bankMoveRankPoints).not.toHaveBeenCalled();

        const dojo = scene(null);
        await persistLeader.call(dojo.double);
        expect(dojo.bankMoveRankPoints).not.toHaveBeenCalled();
    });

    it('a bank that fails is reported and leaves the points unbanked, for the next bank or quicksave', async () => {
        const ledger = new MoveRankLedger();
        ledger.earn('Tackle');
        const failure = new Error('disk full');
        const { double, reported } = scene(ledger, { bank: async () => { throw failure; } });

        await persistLeader.call(double);

        expect(reported).toHaveBeenCalledExactlyOnceWith(failure);
        expect(parkedMoveRankPoints(ledger)).toEqual({ moveRankPoints: { tackle: 1 } });
    });
});
