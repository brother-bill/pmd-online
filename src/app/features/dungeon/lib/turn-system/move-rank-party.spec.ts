import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import { combatSheetOf } from './combat-sheet';
import { RemotePeerEntity, applyCombatSheet } from './remote-peer-entity';
import { bodyMoveRank, moveRankPpBonuses } from './body-move-ranks';
import { BALANCE } from '../../../../shared/config/balance.config';
import { MoveRankLedger } from '../progression/move-rank-ledger';
import { parseCombatSheet } from '../../../multiplayer/lib/parse';

/**
 * Move ranks in a co-op party (doc 87 §6, MR-5). The owner's ranks ride its
 * `CombatSheet` slot for slot, the floor host folds them onto its mirror
 * and resolves at them (the ranked case of `party-strike.golden.spec.ts`
 * pins the numbers), and the owner, never the host, earns its own points
 * from the host's word on which moves hurt a foe.
 */

const [, RANK_2, RANK_3] = BALANCE.moveRanks.thresholds;

function body(id: string, side: 'player' | 'foe', moves: string[], x: number): DungeonEntity {
    return {
        id, isPlayer: side === 'player', isAlly: false, speciesName: 'Spearow', pokemonId: '0021',
        position: { x, y: 1 },
        direction: side === 'player' ? 'right' : 'left',
        stats: createEntityStats('Spearow', side === 'foe' ? 5 : 50),
        moves,
        statuses: [],
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: vi.fn(() => Promise.resolve()),
        destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

describe('the sheet carries the owner’s own ranks (doc 87 §6)', () => {
    it('sends each slot’s rank in move order, once one stands above rank 1', () => {
        const leader = body('player', 'player', ['Peck', 'Leer', 'Rock Throw', 'Wing Attack'], 1);
        leader.moveRanks = { peck: 3, rockthrow: 5 };
        expect(combatSheetOf(leader).moveRanks).toEqual([3, 1, 5, 1]);
    });

    it('sends no ranks at rank 1, which is what a build from before them sends', () => {
        const leader = body('player', 'player', ['Peck', 'Leer'], 1);
        expect(combatSheetOf(leader)).not.toHaveProperty('moveRanks');
        leader.moveRanks = {};
        expect(combatSheetOf(leader)).not.toHaveProperty('moveRanks');
    });
});

describe('the floor host folds a sheet’s ranks onto its mirror (doc 87 §6)', () => {
    const mirror = () => new RemotePeerEntity('bbb-peer', 'Spearow', 20, { x: 1, y: 1 });

    it('reads each slot’s rank under its move, which the strike resolves at', () => {
        const peer = mirror();
        applyCombatSheet(peer, { moves: ['Peck', 'Rock Throw', 'Wing Attack'], moveRanks: [5, 1, 3] });
        expect(peer.moveRanks).toEqual({ peck: 5, wingattack: 3 });
        expect(bodyMoveRank(peer, 'Peck')).toBe(5);
        expect(bodyMoveRank(peer, 'Rock Throw')).toBe(1);
        expect(bodyMoveRank(peer, 'Wing Attack')).toBe(3);
    });

    it('takes a sheet with no ranks as every move at rank 1, whatever the strike before said', () => {
        const peer = mirror();
        applyCombatSheet(peer, { moves: ['Peck'], moveRanks: [5] });
        applyCombatSheet(peer, { moves: ['Peck'] });
        expect(peer.moveRanks).toBeUndefined();
        expect(bodyMoveRank(peer, 'Peck')).toBe(1);
    });

    it('reads the moves the sheet left out from the mirror’s own moveset', () => {
        const peer = mirror();
        applyCombatSheet(peer, { moves: ['Peck', 'Rock Throw'] });
        applyCombatSheet(peer, { moveRanks: [1, 4] });
        expect(peer.moveRanks).toEqual({ rockthrow: 4 });
    });

    it('holds a forged rank to 1..5 on the way in, and a rank past the moveset to nothing', () => {
        const peer = mirror();
        const sheet = parseCombatSheet({ moves: ['Peck', 'Rock Throw'], moveRanks: [99, -4, 5, 5, 5, 5, 5] })!;
        applyCombatSheet(peer, sheet);
        expect(peer.moveRanks).toEqual({ peck: 5 });
        // A sheet that skipped the parse is clamped by the fold too.
        applyCombatSheet(peer, { moves: ['Peck'], moveRanks: [12] });
        expect(peer.moveRanks).toEqual({ peck: 5 });
    });

    it('adds no max PP on the host: that rides `pp.max`, which the owner computes', () => {
        const peer = mirror();
        applyCombatSheet(peer, { moves: ['Peck'], moveRanks: [5], pp: [{ current: 37, max: 37 }] });
        expect(peer.movePp['Peck']).toEqual({ current: 37, max: 37 });
    });

    it('lets a co-op teammate’s mirror rank, as a roster body does (doc 87 §4)', () => {
        const peer = mirror();
        applyCombatSheet(peer, { moves: ['Peck'], moveRanks: [5] });
        expect(moveRankPpBonuses(peer)).toEqual([2]);
    });
});

describe('the owner earns its own points from the host’s outcome (doc 87 §6)', () => {
    afterEach(() => vi.restoreAllMocks());

    function harness(ledger: MoveRankLedger | null = new MoveRankLedger()) {
        const player = body('player', 'player', ['Peck', 'Rock Throw', 'Wing Attack'], 2);
        const enemy = body('enemy-0', 'foe', ['Peck'], 3);
        player.moveRanks = ledger?.ranks() ?? {};
        const grid = new EntityGrid();
        grid.add(player);
        grid.add(enemy);
        const store = {
            inventory: () => [], currentWeather: () => null, turnNumber: () => 1, belly: () => 100,
            phase: () => 'player', addMessage: vi.fn(), addDamageTrace: vi.fn(),
            syncEntities: vi.fn(), setEndReason: vi.fn(), endDungeon: vi.fn(),
            allyTacticFor: () => 'normal' as const,
        };
        const engine = new TurnEngine(store as never, grid, {} as never, player as never, {} as never);
        engine.setEnemies([enemy]);
        engine.setMoveRankLedger(ledger);
        const internal = engine as unknown as { ppTracker: PPTracker };
        internal.ppTracker.initEntity(player.id, player.moves);
        const cast = (moveName: string, extra: Partial<EntityAction> = {}): EntityAction =>
            ({ type: 'attack', direction: 'right', moveName, ...extra });
        const slot = (move: string) => internal.ppTracker.getMoveSlotsForEntity(player.id)?.find(s => s.name === move);
        return { engine, player, ledger, store, cast, slot };
    }

    it('earns one point for the move the host says hurt a foe', () => {
        const h = harness();
        h.engine.earnHostStrikeRanks(h.cast('Peck'), ['Peck']);
        expect(h.ledger!.unbankedPoints()).toEqual({ peck: 1 });
    });

    it('earns nothing without the host’s word: a miss, or a host from before the field', () => {
        const h = harness();
        h.engine.earnHostStrikeRanks(h.cast('Peck'), undefined);
        h.engine.earnHostStrikeRanks(h.cast('Peck'), []);
        expect(h.ledger!.unbankedPoints()).toEqual({});
    });

    it('earns each move of a linked chain the host names, once, and nothing it did not cast', () => {
        const h = harness();
        h.engine.setMoveLinks(h.player.id, [true, false]);
        h.engine.earnHostStrikeRanks(h.cast('Peck'), ['Peck', 'Rock Throw', 'Peck', 'Wing Attack']);
        // Wing Attack is not linked to Peck: this action never cast it.
        expect(h.ledger!.unbankedPoints()).toEqual({ peck: 1, rockthrow: 1 });
    });

    it('earns nothing for the regular attack, a called move, or a run with no ledger (a spar, the dojo)', () => {
        const h = harness();
        h.engine.earnHostStrikeRanks({ type: 'attack', direction: 'right' }, ['Peck']);
        h.engine.earnHostStrikeRanks(h.cast('Peck', { calledMove: true }), ['Peck']);
        expect(h.ledger!.unbankedPoints()).toEqual({});
        const spar = harness(null);
        expect(() => spar.engine.earnHostStrikeRanks(spar.cast('Peck'), ['Peck'])).not.toThrow();
        expect(spar.store.addMessage).not.toHaveBeenCalled();
    });

    it('keeps to the per-floor cap, through the same ledger as a strike it resolved itself', () => {
        const h = harness();
        for (let i = 0; i < BALANCE.moveRanks.maxPointsPerMovePerFloor + 5; i++) {
            h.engine.earnHostStrikeRanks(h.cast('Peck'), ['Peck']);
        }
        expect(h.ledger!.unbankedPoints()).toEqual({ peck: BALANCE.moveRanks.maxPointsPerMovePerFloor });
    });

    it('ranks up at once: the next sheet carries the rank, and the max PP it adds rides `pp.max`', () => {
        const ledger = new MoveRankLedger();
        ledger.loadBanked({ peck: RANK_3 - 1 });
        const h = harness(ledger);
        expect(combatSheetOf(h.player).moveRanks).toEqual([2, 1, 1]);
        const before = h.slot('Peck')!;
        h.engine.earnHostStrikeRanks(h.cast('Peck'), ['Peck']);
        expect(h.store.addMessage).toHaveBeenCalledWith('dungeon.log.move.rank-up', { move: 'Peck', rank: 3 });
        expect(combatSheetOf(h.player).moveRanks).toEqual([3, 1, 1]);
        const after = h.slot('Peck')!;
        expect(after.maxPp - before.maxPp).toBe(1);
        expect(after.currentPp - before.currentPp).toBe(1);
    });

    it('starts from rank 1 for a team with no points', () => {
        const ledger = new MoveRankLedger();
        ledger.loadBanked({ peck: RANK_2 - 1 });
        const h = harness(ledger);
        expect(combatSheetOf(h.player)).not.toHaveProperty('moveRanks');
        h.engine.earnHostStrikeRanks(h.cast('Peck'), ['Peck']);
        expect(combatSheetOf(h.player).moveRanks).toEqual([2, 1, 1]);
    });
});
