import { BALANCE } from '../../../../shared/config/balance.config';
import { MOVE_RANK_POINTS_CAP } from '../../../../shared/lib/pokemon-data';
import { MoveRankLedger, parkedMoveRankPoints } from './move-rank-ledger';

/**
 * A run's move rank points (doc 87 §3.4, §5): earned one per damaging use,
 * at most `maxPointsPerMovePerFloor` a move a floor, stopping at rank 5's
 * threshold; banked into the profile by handing the unbanked share over.
 */
describe('MoveRankLedger', () => {
    const perFloor = BALANCE.moveRanks.maxPointsPerMovePerFloor;
    const [, rank2, rank3] = BALANCE.moveRanks.thresholds;

    it('earns one point per use for a move that ranks, by its dex id', () => {
        const ledger = new MoveRankLedger();
        expect(ledger.earn('Thunderbolt')).toEqual({ moveId: 'thunderbolt', points: 1, fromRank: 1, toRank: 1 });
        expect(ledger.points('thunderbolt')).toBe(1);
        expect(ledger.unbankedPoints()).toEqual({ thunderbolt: 1 });
    });

    it('earns nothing for a move that does not rank (status, fixed damage, Struggle)', () => {
        const ledger = new MoveRankLedger();
        expect(ledger.earn('Growl')).toBeNull();
        expect(ledger.earn('Seismic Toss')).toBeNull();
        expect(ledger.earn('Struggle')).toBeNull();
        expect(ledger.unbankedPoints()).toEqual({});
    });

    it('stops a move at its per-floor share, and a new floor opens it again', () => {
        const ledger = new MoveRankLedger();
        for (let i = 0; i < perFloor; i++) expect(ledger.earn('Tackle')).not.toBeNull();
        expect(ledger.earn('Tackle')).toBeNull();
        // Another move has a share of its own on the same floor
        expect(ledger.earn('Ember')).not.toBeNull();
        expect(ledger.points('tackle')).toBe(perFloor);
        ledger.startFloor();
        expect(ledger.earn('Tackle')?.points).toBe(perFloor + 1);
    });

    it('stops counting at rank 5, banked and unbanked together', () => {
        const ledger = new MoveRankLedger({ tackle: MOVE_RANK_POINTS_CAP - 1 });
        expect(ledger.earn('Tackle')).toEqual({ moveId: 'tackle', points: MOVE_RANK_POINTS_CAP, fromRank: 4, toRank: 5 });
        expect(ledger.earn('Tackle')).toBeNull();
        expect(ledger.points('tackle')).toBe(MOVE_RANK_POINTS_CAP);
    });

    it('reports a rank-up when a point crosses a threshold, and the team\'s ranks follow', () => {
        const ledger = new MoveRankLedger({ thunderbolt: rank2 - 1, tackle: rank3 });
        expect(ledger.ranks()).toEqual({ tackle: 3 });
        const earned = ledger.earn('Thunderbolt');
        expect(earned).toMatchObject({ fromRank: 1, toRank: 2, points: rank2 });
        expect(ledger.rank('Thunderbolt')).toBe(2);
        expect(ledger.ranks()).toEqual({ thunderbolt: 2, tackle: 3 });
    });

    it('starts from a parked run\'s unbanked points on top of the profile\'s', () => {
        const ledger = new MoveRankLedger({}, { tackle: 4 });
        expect(ledger.loaded).toBe(false);
        ledger.loadBanked({ tackle: rank2 - 4, ember: 2 });
        expect(ledger.loaded).toBe(true);
        expect(ledger.points('tackle')).toBe(rank2);
        expect(ledger.rank('tackle')).toBe(2);
        // Only the unbanked share is the run's to bank
        expect(ledger.unbankedPoints()).toEqual({ tackle: 4 });
    });

    it('reads a damaged record as fewer points, never a throw', () => {
        const ledger = new MoveRankLedger(['tackle'], { tackle: 'many', ember: -3, Flamethrower: 7.9 });
        expect(ledger.unbankedPoints()).toEqual({ flamethrower: 7 });
        ledger.loadBanked(null);
        expect(ledger.ranks()).toEqual({});
    });

    it('hands over what to bank at once, so a later quicksave does not carry it again', () => {
        const ledger = new MoveRankLedger({ tackle: 10 });
        ledger.earn('Tackle');
        ledger.earn('Ember');
        expect(ledger.takeUnbanked()).toEqual({ tackle: 1, ember: 1 });
        expect(ledger.unbankedPoints()).toEqual({});
        expect(parkedMoveRankPoints(ledger)).toEqual({});
        // Still the team's: the total does not move with the bank
        expect(ledger.points('tackle')).toBe(11);
        expect(ledger.takeUnbanked()).toBeNull();
    });

    it('takes points back, unbanked, when the bank never reached the profile', () => {
        const ledger = new MoveRankLedger({ tackle: 10 });
        ledger.earn('Tackle');
        const taken = ledger.takeUnbanked()!;
        ledger.returnUnbanked(taken);
        expect(ledger.unbankedPoints()).toEqual({ tackle: 1 });
        expect(ledger.points('tackle')).toBe(11);
        expect(parkedMoveRankPoints(ledger)).toEqual({ moveRankPoints: { tackle: 1 } });
    });

    it('parks nothing without a ledger or without unbanked points', () => {
        expect(parkedMoveRankPoints(null)).toEqual({});
        expect(parkedMoveRankPoints(new MoveRankLedger({ tackle: 30 }))).toEqual({});
    });
});
