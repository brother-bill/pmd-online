import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import { xpForLevel } from '../../../../shared/lib/xp-engine/xp-engine';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { RECRUIT_KNOCKOUTS, type RecruitKnockout } from '../progression/recruitment';

/**
 * `RECRUIT_KNOCKOUTS` is the table the wiki's Recruiting line is written
 * from (owner 2026-12-19: documented, and kept in sync). Every row is
 * played here through the real engine, and the row's `recruits` must be
 * whether the wild asked to join. A change to the game's rule fails this
 * file until the table, and with it the page, says the same.
 *
 * Each knockout reaches the defeat pipeline the way it does in play: the
 * leader's move and regular attacks through `executeAttackStrike` and the
 * resolver, a thrown item as `item-use-handler` calls `defeatEntity`, a
 * partner's blow as `handleDefeatedEntities` does, a trap through
 * `applyTrapDamage`, a status tick through `faintOnFloorClock`.
 *
 * The gameplay stream is pinned at 0, so any recruit roll that runs
 * passes: an offer means the knockout rolled, and no offer means it did
 * not.
 */

const LEADER_LEVEL = 50;
const QUARRY_LEVEL = 5;
const QUARRY_HP = 400;

function body(id: string, role: 'leader' | 'partner' | 'wild', level: number, moves: string[], x: number): DungeonEntity {
    return {
        id, isPlayer: role === 'leader', isAlly: role === 'partner', speciesName: 'Spearow', pokemonId: '0021',
        position: { x, y: 1 },
        direction: role === 'wild' ? 'left' : 'right',
        stats: createEntityStats('Spearow', level),
        moves,
        statuses: [],
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: vi.fn(() => Promise.resolve()),
        getAttackHitDelayMs: () => 0,
        destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

function harness() {
    const leader = body('player', 'leader', LEADER_LEVEL, ['Peck'], 1);
    leader.stats.xp = xpForLevel(LEADER_LEVEL);
    const quarry = body('enemy-0', 'wild', QUARRY_LEVEL, ['Peck'], 2);
    quarry.stats.maxHp = QUARRY_HP;
    quarry.stats.hp = QUARRY_HP;
    // A second wild far off keeps the floor from emptying when the quarry falls.
    const bystander = body('enemy-1', 'wild', QUARRY_LEVEL, ['Peck'], 9);
    const partner = body('ally-0', 'partner', QUARRY_LEVEL, ['Peck'], 3);
    const grid = new EntityGrid();
    for (const entity of [leader, quarry, bystander, partner]) grid.add(entity);
    const store = {
        inventory: () => [], currentWeather: () => null, turnNumber: () => 1, belly: () => 100,
        phase: () => 'player', addMessage: vi.fn(), addDamageTrace: vi.fn(),
        syncEntities: vi.fn(), setEndReason: vi.fn(), endDungeon: vi.fn(),
        allyTacticFor: () => 'normal' as const,
    };
    const engine = new TurnEngine(store as never, grid, {} as never, leader as never, { getTileStateAt: () => undefined } as never);
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    engine.setEnemies([quarry, bystander]);
    const offered: string[] = [];
    const internal = engine as unknown as {
        running: boolean;
        ppTracker: PPTracker;
        onWildRecruit?: (candidate: { species: string }) => Promise<'party' | 'storage' | null>;
        executeAttackStrike(action: EntityAction, deductPp: boolean): Promise<void>;
        applyTrapDamage(target: DungeonEntity, amount: number): Promise<boolean>;
        faintOnFloorClock(enemy: DungeonEntity, line: string, cause: 'status'): Promise<void>;
    };
    internal.running = true;
    internal.onWildRecruit = candidate => {
        offered.push(candidate.species);
        return Promise.resolve(null);
    };
    internal.ppTracker.initEntity(leader.id, leader.moves);
    internal.ppTracker.initEntity(quarry.id, quarry.moves);

    const strike = async (moveName?: string) => {
        const pending = internal.executeAttackStrike(
            { type: 'attack', direction: 'right', ...(moveName ? { moveName } : {}) },
            true,
        );
        await vi.runAllTimersAsync();
        await pending;
    };
    const alive = () => engine.getAllEnemies().includes(quarry);
    return { engine, internal, leader, quarry, partner, strike, alive, offered };
}

type Harness = ReturnType<typeof harness>;

/** How each knockout in the table is dealt in play. */
const KNOCKOUT: Record<RecruitKnockout, (h: Harness) => Promise<void>> = {
    'leader-move': async h => {
        h.quarry.stats.hp = 1;
        await h.strike('Peck');
    },
    'leader-thrown-item': async h => {
        h.quarry.stats.hp = 0;
        await h.engine.defeatEntity(h.quarry, h.leader);
    },
    'leader-regular-attacks-only': async h => {
        // Bounded: a stuck loop is a failure, not a hang.
        for (let i = 0; i < 400 && h.alive(); i++) await h.strike();
    },
    partner: async h => {
        h.quarry.stats.hp = 0;
        await h.engine.defeatEntity(h.quarry, h.partner, 'Peck', true);
    },
    status: async h => {
        await h.internal.faintOnFloorClock(h.quarry, 'dungeon.log.combat.fainted', 'status');
    },
    trap: async h => {
        await h.internal.applyTrapDamage(h.quarry, QUARRY_HP);
    },
};

describe('the wiki’s recruit knockouts are the engine’s (RECRUIT_KNOCKOUTS)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setGameplayRng(() => 0);
    });
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it.each(RECRUIT_KNOCKOUTS)('$blow: recruits = $recruits', async ({ blow, recruits }) => {
        const h = harness();
        await KNOCKOUT[blow](h);
        expect(h.alive()).toBe(false);
        expect(h.offered).toEqual(recruits ? ['Spearow'] : []);
    });

    it('a foe that only ever took regular attacks still recruits (no "a move must hit" rule, as in Explorers of Sky)', () => {
        expect(RECRUIT_KNOCKOUTS.find(row => row.blow === 'leader-regular-attacks-only')?.recruits).toBe(true);
    });
});

describe('the recruit offer carries what the fallen wild wore', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setGameplayRng(() => 0);
    });
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    async function offerFor(spotSeed?: number): Promise<{ species: string; spotSeed?: number } | undefined> {
        const h = harness();
        if (spotSeed !== undefined) h.quarry.spotSeed = spotSeed;
        let offer: { species: string; spotSeed?: number } | undefined;
        h.internal.onWildRecruit = (candidate: { species: string; spotSeed?: number }) => {
            offer = candidate;
            return Promise.resolve(null);
        };
        await KNOCKOUT['leader-thrown-item'](h);
        return offer;
    }

    it("a wild Spinda's spot seed (doc 94 §7), so the recruit keeps its spots", async () => {
        expect((await offerFor(0x2c05_809a))?.spotSeed).toBe(0x2c05_809a);
    });

    it('no seed from a body that had none', async () => {
        const offer = await offerFor();
        expect(offer).toBeDefined();
        expect(offer).not.toHaveProperty('spotSeed');
    });
});
