import { vi } from 'vitest';

// The resolver's module graph reaches EventBus, which wraps a Phaser
// emitter; the package comes from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { bodyMoveRank, moveRankPpBonus, moveRankPpBonuses, strikeMoveRank } from './body-move-ranks';
import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { PPTracker } from './pp-tracker';
import { strikeDamageContext, strikeHitChance, strikeMoveAccuracy } from './strike-inputs';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Move ranks in combat (doc 87 §3, §4, MR-3): the rank a body fights a
 * move at, the accuracy and max PP it adds, and the resolver reading it.
 * The power half is `pmd-damage-move-rank.spec.ts`.
 */

function body(id: string, speciesName: string, x: number, extra: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id,
        pokemonId: '0000',
        speciesName,
        position: { x, y: 1 },
        direction: 'right',
        stats: createEntityStats(speciesName, 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...extra,
    };
}

/** The leader with these ranks, on tile 1, facing right. */
function leader(moveRanks?: Record<string, number>, moves = ['Stone Edge', 'Tackle']): DungeonEntity {
    return body('player', 'Pikachu', 1, { isPlayer: true, moves, ...(moveRanks ? { moveRanks } : {}) });
}

function harness(entities: DungeonEntity[], weather: string | null = null): TurnEngineContext {
    return {
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: () => undefined,
        removeEntity: () => undefined,
        getWeather: () => weather,
    };
}

describe('bodyMoveRank (doc 87 §4)', () => {
    it("reads a team body's record by dex id or display name, absent as rank 1", () => {
        const player = leader({ stoneedge: 5, thunderbolt: 3 });
        expect(bodyMoveRank(player, 'Stone Edge')).toBe(5);
        expect(bodyMoveRank(player, 'stoneedge')).toBe(5);
        expect(bodyMoveRank(player, 'Thunderbolt')).toBe(3);
        expect(bodyMoveRank(player, 'Tackle')).toBe(1);
        expect(bodyMoveRank(leader(), 'Stone Edge')).toBe(1);
    });

    it('holds a record off the wire or a save to 1..5', () => {
        const player = leader({ a: 0, b: 9, c: 2.7, d: Number.NaN, e: -4 });
        expect(['a', 'b', 'c', 'd', 'e'].map(id => bodyMoveRank(player, id))).toEqual([1, 5, 2, 1, 1]);
    });

    it("reads a partner's and a peer's own record", () => {
        expect(bodyMoveRank(body('ally-0', 'Eevee', 2, { isAlly: true, moveRanks: { tackle: 4 } }), 'Tackle')).toBe(4);
        expect(bodyMoveRank(body('peer-x', 'Eevee', 2, { isAlly: true, isRemotePeer: true, moveRanks: { tackle: 2 } }), 'Tackle')).toBe(2);
    });

    it('holds a wild body, a boss and a decoy at rank 1 whatever their record says', () => {
        const ranks = { tackle: 5 };
        expect(bodyMoveRank(body('enemy-0', 'Rattata', 2, { moveRanks: ranks }), 'Tackle')).toBe(1);
        expect(bodyMoveRank(body('boss-0', 'Rattata', 2, { isAlly: true, isBoss: true, moveRanks: ranks }), 'Tackle')).toBe(1);
        expect(bodyMoveRank(body('raid-0', 'Rattata', 2, { isAlly: true, isRaidBoss: true, moveRanks: ranks }), 'Tackle')).toBe(1);
        expect(bodyMoveRank(body('decoy-0', 'Rattata', 2, { isAlly: true, isDecoy: true, moveRanks: ranks }), 'Tackle')).toBe(1);
    });

    it('holds a called move at rank 1', () => {
        const player = leader({ stoneedge: 5 });
        expect(strikeMoveRank(player, 'Stone Edge')).toBe(5);
        expect(strikeMoveRank(player, 'Stone Edge', {})).toBe(5);
        expect(strikeMoveRank(player, 'Stone Edge', { calledMove: true })).toBe(1);
    });
});

describe('strikeMoveAccuracy with a rank (doc 87 §3.2)', () => {
    const foe = body('enemy-0', 'Rattata', 2);
    const at = (name: string, rank: number | undefined, use?: { calledMove?: boolean }, weather?: string) =>
        strikeMoveAccuracy(getPMDMove(name), leader(rank ? { [name.toLowerCase().replace(/[^a-z0-9]/g, '')]: rank } : undefined), foe, weather, use);

    it('adds +1 a rank to a 70–95 move', () => {
        expect(getPMDMove('Stone Edge').accuracy).toBe(80);
        expect([1, 2, 3, 4, 5].map(r => at('Stone Edge', r))).toEqual([80, 81, 82, 83, 84]);
        expect(at('Fire Blast', 5)).toBe(89);
        expect(at('Blizzard', 5)).toBe(74);
    });

    it('never lifts a move above 95, and leaves a 100 and a sure hit alone', () => {
        expect(getPMDMove('Fire Fang').accuracy).toBe(95);
        expect(at('Fire Fang', 5)).toBe(95);
        expect(at('Thunderbolt', 5)).toBe(100);
        expect(getPMDMove('Swift').accuracy).toBe(0);
        expect(at('Swift', 5)).toBe(0);
    });

    it('leaves a weather sure hit sure (Blizzard in hail)', () => {
        expect(at('Blizzard', 5, undefined, 'hail')).toBe(0);
    });

    it('gives a called move and a wild body their base accuracy', () => {
        expect(at('Stone Edge', 5, { calledMove: true })).toBe(80);
        const wild = body('enemy-1', 'Rattata', 0, { moveRanks: { stoneedge: 5 } });
        expect(strikeMoveAccuracy(getPMDMove('Stone Edge'), wild, foe)).toBe(80);
    });

    it('carries into the hit chance, which the partner scorer reads too', () => {
        const ranked = at('Stone Edge', 5)!;
        expect(strikeHitChance(ranked, leader(), foe)).toBeCloseTo(0.84, 10);
    });
});

describe('strikeDamageContext with a rank (doc 87 §3.1)', () => {
    const foe = body('enemy-0', 'Rattata', 2);

    it('writes the rank only above 1', () => {
        const ranked = leader({ stoneedge: 4 });
        const context = harness([ranked, foe]);
        expect(strikeDamageContext(ranked, foe, 'Stone Edge', {}, context, false).moveRank).toBe(4);
        expect('moveRank' in strikeDamageContext(ranked, foe, 'Tackle', {}, context, false)).toBe(false);
        expect('moveRank' in strikeDamageContext(leader(), foe, 'Stone Edge', {}, context, false)).toBe(false);
    });

    it('writes none for a called move or the regular attack wearing Tackle', () => {
        const ranked = leader({ stoneedge: 5, tackle: 5 });
        const context = harness([ranked, foe]);
        expect('moveRank' in strikeDamageContext(ranked, foe, 'Stone Edge', { calledMove: true }, context, false)).toBe(false);
        expect('moveRank' in strikeDamageContext(ranked, foe, 'Tackle', {}, context, false, true)).toBe(false);
    });
});

describe('max PP with a rank (doc 87 §3.3)', () => {
    it('adds +1 at rank 3 and +2 at rank 5, per slot', () => {
        const player = leader({ stoneedge: 5, thunderbolt: 3, tackle: 2 }, ['Stone Edge', 'Thunderbolt', 'Tackle', 'Growl']);
        expect(moveRankPpBonuses(player)).toEqual([2, 1, 0, 0]);
        expect(moveRankPpBonus(player, 'Stone Edge')).toBe(2);
        // A move that does not rank adds nothing at any record.
        expect(moveRankPpBonus(leader({ seismictoss: 5 }), 'Seismic Toss')).toBe(0);
        expect(moveRankPpBonuses(body('enemy-0', 'Rattata', 2, { moveRanks: { tackle: 5 } }))).toEqual([0]);
    });

    it('PPTracker.initEntity takes the per-slot bonus beside Multitalent, both topped off', () => {
        const pp = new PPTracker();
        const moves = ['Stone Edge', 'Thunderbolt', 'Tackle'];
        pp.initEntity('player', moves, 5, [2, 1]);
        const base = moves.map(name => getPMDMove(name).maxPp);
        expect(pp.getMoveSlotsForEntity('player')).toEqual([
            { name: 'Stone Edge', currentPp: base[0] + 7, maxPp: base[0] + 7 },
            { name: 'Thunderbolt', currentPp: base[1] + 6, maxPp: base[1] + 6 },
            { name: 'Tackle', currentPp: base[2] + 5, maxPp: base[2] + 5 },
        ]);
    });

    it('PPTracker.initEntity with no slot bonus is what it always was', () => {
        const a = new PPTracker();
        const b = new PPTracker();
        a.initEntity('x', ['Stone Edge', 'Tackle'], 5);
        b.initEntity('x', ['Stone Edge', 'Tackle'], 5, []);
        expect(b.getMoveSlotsForEntity('x')).toEqual(a.getMoveSlotsForEntity('x'));
    });

    it('a move learned mid-run takes its rank bonus, full', () => {
        const pp = new PPTracker();
        pp.initEntity('player', ['Tackle']);
        pp.addMove('player', 'Stone Edge', 2);
        pp.replaceMove('player', 'Tackle', 'Thunderbolt', 1);
        expect(pp.getMoveSlotsForEntity('player')).toEqual([
            { name: 'Thunderbolt', currentPp: getPMDMove('Thunderbolt').maxPp + 1, maxPp: getPMDMove('Thunderbolt').maxPp + 1 },
            { name: 'Stone Edge', currentPp: getPMDMove('Stone Edge').maxPp + 2, maxPp: getPMDMove('Stone Edge').maxPp + 2 },
        ]);
    });
});

describe('the resolver reads the rank (doc 87 §4)', () => {
    afterEach(() => setGameplayRng(Math.random));

    /** One strike right at a Rattata, every draw `roll`, with the draws counted. */
    function strike(attacker: DungeonEntity, action: EntityAction, roll: number) {
        const foe = body('enemy-0', 'Rattata', 2);
        foe.stats.hp = foe.stats.maxHp = 999;
        let draws = 0;
        setGameplayRng(() => {
            draws++;
            return roll;
        });
        const results = CombatResolver.resolve(attacker, action, harness([attacker, foe]));
        const hit = results.find(r => r.targetId === foe.id);
        return { hit: hit?.hit ?? false, damage: hit?.damage ?? 0, draws, hp: foe.stats.hp };
    }

    const stoneEdge: EntityAction = { type: 'attack', moveName: 'Stone Edge', direction: 'right' };

    it('lands at rank 5 the roll that misses at rank 1', () => {
        // 0.82: past Stone Edge's 80, short of its rank-5 84.
        expect(strike(leader(), stoneEdge, 0.82).hit).toBe(false);
        expect(strike(leader({ stoneedge: 5 }), stoneEdge, 0.82).hit).toBe(true);
    });

    it('hits harder at rank 5 and draws exactly what rank 1 draws', () => {
        const r1 = strike(leader(), stoneEdge, 0.5);
        const r5 = strike(leader({ stoneedge: 5 }), stoneEdge, 0.5);
        expect(r1.hit && r5.hit).toBe(true);
        expect(r5.damage).toBeGreaterThan(r1.damage);
        expect(r5.draws).toBe(r1.draws);
    });

    it('resolves a called move at rank 1 (Copycat)', () => {
        const copycat: EntityAction = { type: 'attack', moveName: 'Copycat', direction: 'right' };
        const withFront = (attacker: DungeonEntity, roll = 0.82) => {
            const foe = body('enemy-0', 'Rattata', 2);
            foe.stats.hp = foe.stats.maxHp = 999;
            foe.stats.lastMoveUsed = 'Stone Edge';
            setGameplayRng(() => roll);
            const results = CombatResolver.resolve(attacker, copycat, harness([attacker, foe]));
            return results.find(r => r.targetId === foe.id);
        };
        // The copy reaches the foe and lands on a roll any Stone Edge lands on…
        expect(withFront(leader({ stoneedge: 5 }), 0.5)?.hit).toBe(true);
        // …but the team's rank-5 Stone Edge would land on 0.82, and the copied one is rank 1 and misses.
        expect(withFront(leader({ stoneedge: 5 }))?.hit).toBe(false);
        expect(strike(leader({ stoneedge: 5 }), stoneEdge, 0.82).hit).toBe(true);
    });

    it("gives a wild body's record nothing", () => {
        const wild = body('enemy-9', 'Pikachu', 1, { moves: ['Stone Edge'], moveRanks: { stoneedge: 5 } });
        expect(strike(wild, stoneEdge, 0.82).hit).toBe(false);
    });
});
