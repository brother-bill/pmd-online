import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import type { WorldPhaseScope } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import { BALANCE } from '../../../../shared/config/balance.config';
import { pushLogKeys } from '../../../../../testing/log-text';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Every faint goes down through the one faint handler (Discord pass dec7,
 * owner 2026-12-06: "probably not the only ability with this issue").
 *
 * The report: a partner knocked out a foe with Aftermath, the blast took the
 * leader to 0 HP, the leader fainted on screen and the run went on, with the
 * player standing in the dungeon unable to act. The blast set HP and
 * stopped; the leader's down was only ever asked after an ENEMY's strike,
 * and with that foe gone there was none.
 *
 * One `describe` per faint source the owner named. Each one ends the same
 * way, through `handlePlayerDown` for the leader and `defeatEntity` for a
 * partner or a wild: the Reviver Seed (asked, for a partner), Aftermath,
 * the faint, the removal. `settleFaints` is what the round runs after each
 * phase for a faint nothing answered where it happened.
 */

/** The seeded stream pinned low: every accuracy roll lands. */
const ALWAYS_HITS = () => 0;

function body(
    id: string,
    at: { x: number; y: number },
    overrides: Partial<DungeonEntity> = {},
): DungeonEntity {
    return {
        id,
        speciesName: id,
        pokemonId: '0001',
        position: at,
        direction: 'down',
        stats: createEntityStats('Bulbasaur', 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
        ...overrides,
    } as DungeonEntity;
}

function withAbility(entity: DungeonEntity, ability: string): DungeonEntity {
    entity.stats = { ...entity.stats, ability, secondAbility: undefined };
    return entity;
}

function harness(opts: { seeds?: number; weather?: string | null } = {}) {
    let bag = opts.seeds ? [{ itemKey: 'reviver_seed', count: opts.seeds }] : [];
    const keys: string[] = [];
    const endReasons: string[] = [];
    let active = true;
    const store = {
        inventory: () => bag,
        removeFromInventory: vi.fn((key: string) => {
            bag = bag
                .map(item => (item.itemKey === key ? { ...item, count: item.count - 1 } : item))
                .filter(item => item.count > 0);
        }),
        belly: () => 100,
        maxBelly: () => 100,
        restoreBelly: () => undefined,
        depleteBelly: () => undefined,
        tickWeather: () => opts.weather ?? null,
        floorNumber: () => 1,
        currentWeather: () => opts.weather ?? null,
        turnNumber: () => BALANCE.damagingWeatherTickEvery,
        phase: () => 'enemy',
        allyTacticFor: () => 'normal' as const,
        addMessage: pushLogKeys(keys),
        addDamageTrace: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: () => undefined,
        setEndReason: (reason: string) => void endReasons.push(reason),
        endDungeon: () => void (active = false),
        dungeonActive: () => active,
        showFloorBanner: () => undefined,
    };
    const grid = new EntityGrid();
    // The row y = 2: leader (2,2) · foe (3,2) · partner (4,2).
    const leader = body('Pikachu', { x: 2, y: 2 }, { isPlayer: true, direction: 'right' });
    Object.assign(leader, { lockInput: () => undefined });
    const partner = body('Bulbasaur', { x: 4, y: 2 }, { isAlly: true, direction: 'left' });
    grid.add(leader);
    grid.add(partner);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
        leader as never,
        { getStairLocations: () => [] } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(
        pos => pos.x >= 0 && pos.x < 8 && pos.y >= 0 && pos.y < 5,
    );
    engine.localPeerId = () => 'self';
    (engine as never as { running: boolean }).running = true;
    const internal = engine as unknown as {
        ppTracker: PPTracker;
        performEntityAttack(attacker: DungeonEntity, action: EntityAction): Promise<void>;
        settleFaints(): Promise<boolean>;
        processWorldPhase(scope?: WorldPhaseScope): Promise<void>;
        applyTrapDamage(target: DungeonEntity, amount: number): Promise<boolean>;
    };
    internal.ppTracker.initEntity(leader.id, leader.moves);
    internal.ppTracker.initEntity(partner.id, partner.moves);
    const asked: string[] = [];
    let answer = true;
    engine.onConfirmAllyRevive = async fallen => {
        asked.push(fallen.id);
        return answer;
    };
    const foes: DungeonEntity[] = [];
    return {
        engine,
        internal,
        grid,
        store,
        keys,
        endReasons,
        leader,
        partner,
        asked,
        answerWith: (value: boolean) => void (answer = value),
        /** A wild on the board (between the leader and the partner by default). */
        foe(id = 'enemy-foe', at = { x: 3, y: 2 }, ability?: string): DungeonEntity {
            const foe = body(id, at, { speciesName: 'Rattata', direction: 'left' });
            foe.stats = { ...createEntityStats('Rattata', 20) };
            if (ability) withAbility(foe, ability);
            grid.add(foe);
            foes.push(foe);
            engine.setEnemies([...foes]);
            internal.ppTracker.initEntity(foe.id, foe.moves);
            return foe;
        },
        /** The blast a fallen Aftermath holder sets off: a quarter of its max HP. */
        blastOf: (foe: DungeonEntity) => Math.max(1, Math.round(foe.stats.maxHp * 0.25)),
        /** The engine's own loop flag (`isRunning` is the walk's run mode). */
        live: () => (engine as never as { running: boolean }).running,
        runOver: () =>
            !(engine as never as { running: boolean }).running && !active && endReasons.includes('defeat'),
    };
}

type Harness = ReturnType<typeof harness>;

/** The partner (east of the foe, facing it) lands a Tackle. */
function partnerStrikes(h: Harness): Promise<void> {
    return h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'left', moveName: 'Tackle' });
}

const count = (keys: readonly string[], key: string) => keys.filter(k => k === key).length;

afterEach(() => resetGameplayRng());

describe('Aftermath — the report: a partner\'s KO blows up next to the leader', () => {
    it('ends a solo run there and then, instead of leaving the leader standing at 0 HP', async () => {
        setGameplayRng(ALWAYS_HITS);
        const h = harness();
        const foe = h.foe('enemy-foe', { x: 3, y: 2 }, 'Aftermath');
        foe.stats.hp = 1;
        h.leader.stats.hp = 1;

        await partnerStrikes(h);

        expect(h.keys).toContain('dungeon.log.ability.aftermath');
        expect(h.leader.stats.hp).toBe(0);
        expect(h.runOver()).toBe(true);
        expect(count(h.keys, 'dungeon.log.party.leader-defeated')).toBe(1);
        // The foe went down through the same pipeline: off the board.
        expect(h.engine.findEnemyBody(foe.id)).toBeUndefined();
    });

    it('spends the leader\'s Reviver Seed, as any other faint does', async () => {
        setGameplayRng(ALWAYS_HITS);
        const h = harness({ seeds: 1 });
        const foe = h.foe('enemy-foe', { x: 3, y: 2 }, 'Aftermath');
        foe.stats.hp = 1;
        h.leader.stats.hp = 1;

        await partnerStrikes(h);

        expect(h.store.removeFromInventory).toHaveBeenCalledWith('reviver_seed', 1, { used: true });
        expect(h.leader.stats.hp).toBe(h.leader.stats.maxHp);
        expect(h.live()).toBe(true);
        expect(h.endReasons).toEqual([]);
    });

    it('downs a party leader once, however many checks ask about it afterwards', async () => {
        setGameplayRng(ALWAYS_HITS);
        const h = harness();
        h.engine.mpSpectatorDown = () => true;
        h.engine.puppetEnemyPhase = () => false;
        const foe = h.foe('enemy-foe', { x: 3, y: 2 }, 'Aftermath');
        foe.stats.hp = 1;
        h.leader.stats.hp = 1;

        await partnerStrikes(h);
        // The round's own checks come after: the phase settle, the next
        // enemy's strike. Each one is asked; none says it again.
        expect(await h.internal.settleFaints()).toBe(true);
        expect(await h.internal.settleFaints()).toBe(true);

        expect(h.leader.stats.hp).toBe(0);
        expect(count(h.keys, 'dungeon.log.party.leader-down')).toBe(1);
        expect(h.live()).toBe(true);

        // A revive stands it up, and the NEXT down is a down of its own.
        h.engine.reviveDownedPlayer(1);
        h.leader.stats.hp = 0;
        expect(await h.internal.settleFaints()).toBe(true);
        expect(count(h.keys, 'dungeon.log.party.leader-down')).toBe(2);
    });

    it('faints every other body the blast fells through the same pipeline', async () => {
        setGameplayRng(ALWAYS_HITS);
        const h = harness({ seeds: 1 });
        const foe = h.foe('enemy-foe', { x: 3, y: 2 }, 'Aftermath');
        // A second wild above the first, inside the blast.
        const bystander = h.foe('enemy-bystander', { x: 3, y: 1 });
        foe.stats.hp = 1;
        bystander.stats.hp = 1;
        // The partner that struck is caught too, and asked about.
        h.partner.stats.hp = h.blastOf(foe);
        h.answerWith(false);

        await partnerStrikes(h);

        expect(h.engine.findEnemyBody(bystander.id)).toBeUndefined();
        expect(bystander.destroy).toHaveBeenCalled();
        expect(h.asked).toEqual([h.partner.id]);
        expect(h.grid.getById(h.partner.id)).toBeUndefined();
        expect(count(h.keys, 'dungeon.log.combat.fainted')).toBeGreaterThanOrEqual(3);
        // The leader stood in the blast too, with HP to spare.
        expect(h.leader.stats.hp).toBeGreaterThan(0);
        expect(h.live()).toBe(true);
    });

    it('a Damp holder on the floor still stops it', async () => {
        setGameplayRng(ALWAYS_HITS);
        const h = harness();
        const foe = h.foe('enemy-foe', { x: 3, y: 2 }, 'Aftermath');
        h.foe('enemy-damp', { x: 7, y: 4 }, 'Damp');
        foe.stats.hp = 1;
        h.leader.stats.hp = 1;

        await partnerStrikes(h);

        expect(h.leader.stats.hp).toBe(1);
        expect(h.live()).toBe(true);
    });
});

describe('ability recoil — a body felled by what it struck', () => {
    it('a wild felled by Rough Skin faints through the pipeline, Aftermath and all', async () => {
        setGameplayRng(ALWAYS_HITS);
        const h = harness();
        withAbility(h.leader, 'Rough Skin');
        h.leader.stats.hp = h.leader.stats.maxHp = 500;
        const foe = h.foe('enemy-foe', { x: 3, y: 2 }, 'Aftermath');
        foe.stats.hp = 1;

        await h.internal.performEntityAttack(foe, { type: 'attack', direction: 'left', moveName: 'Tackle' });
        // The strike leaves the attacker at 0 HP; nothing on its path faints it.
        expect(foe.stats.hp).toBe(0);
        const before = h.leader.stats.hp;

        expect(await h.internal.settleFaints()).toBe(true);

        expect(h.engine.findEnemyBody(foe.id)).toBeUndefined();
        expect(foe.destroy).toHaveBeenCalled();
        expect(h.keys).toContain('dungeon.log.ability.aftermath');
        expect(h.leader.stats.hp).toBe(before - h.blastOf(foe));
    });

    it('a partner felled by its own strike is asked about the Reviver Seed', async () => {
        setGameplayRng(ALWAYS_HITS);
        const h = harness({ seeds: 1 });
        const foe = h.foe('enemy-foe', { x: 3, y: 2 }, 'Rough Skin');
        foe.stats.hp = foe.stats.maxHp = 500;
        h.partner.stats.hp = 1;

        await partnerStrikes(h);
        expect(h.partner.stats.hp).toBeLessThanOrEqual(0);

        expect(await h.internal.settleFaints()).toBe(true);

        expect(h.asked).toEqual([h.partner.id]);
        expect(h.partner.stats.hp).toBe(h.partner.stats.maxHp);
        expect(h.grid.getById(h.partner.id)).toBe(h.partner);
    });
});

describe('Destiny Bond — a share the partner\'s blow passes on', () => {
    it('downs the bonded leader when the phase settles, with no enemy left to swing', async () => {
        setGameplayRng(ALWAYS_HITS);
        const h = harness();
        const foe = h.foe();
        foe.stats.hp = foe.stats.maxHp = 500;
        h.leader.stats.hp = 1;
        h.leader.statuses = [
            { type: 'destinyBond', turnsLeft: BALANCE.destinyBondTurns, data: { sourceId: foe.id } },
        ];

        await partnerStrikes(h);
        expect(h.keys).toContain('dungeon.log.status.destinyBond.shared');
        expect(h.leader.stats.hp).toBe(0);

        expect(await h.internal.settleFaints()).toBe(false);
        expect(h.runOver()).toBe(true);
    });
});

describe('Perish Song — the count reaching zero', () => {
    it('a wild\'s perish is a faint: its Aftermath reaches the leader beside it', async () => {
        const h = harness();
        const foe = h.foe('enemy-foe', { x: 3, y: 2 }, 'Aftermath');
        foe.statuses = [{ type: 'perishSong', turnsLeft: 1 }];
        h.leader.stats.hp = 1;

        await h.internal.processWorldPhase('shared');

        expect(h.engine.findEnemyBody(foe.id)).toBeUndefined();
        expect(h.keys).toContain('dungeon.log.ability.aftermath');
        expect(h.runOver()).toBe(true);
    });

    it('the leader\'s own perish ends the run', async () => {
        const h = harness();
        h.leader.statuses = [{ type: 'perishSong', turnsLeft: 1 }];

        await h.internal.processWorldPhase('personal');

        expect(h.leader.stats.hp).toBe(0);
        expect(h.runOver()).toBe(true);
    });

    it('a partner\'s perish is asked about the Reviver Seed', async () => {
        const h = harness({ seeds: 1 });
        h.partner.statuses = [{ type: 'perishSong', turnsLeft: 1 }];

        await h.internal.processWorldPhase('personal');

        expect(h.asked).toEqual([h.partner.id]);
        expect(h.partner.stats.hp).toBe(h.partner.stats.maxHp);
    });
});

describe('weather — the chip on its beat', () => {
    it('a wild the sandstorm fells sets off its Aftermath, and the leader goes down', async () => {
        const h = harness({ weather: 'sandstorm' });
        const foe = h.foe('enemy-foe', { x: 3, y: 2 }, 'Aftermath');
        foe.stats.hp = BALANCE.damagingWeatherDamage;
        h.leader.stats.hp = 1;

        await h.internal.processWorldPhase('shared');

        expect(h.keys).toContain('dungeon.log.weather.fainted');
        expect(h.engine.findEnemyBody(foe.id)).toBeUndefined();
        expect(h.runOver()).toBe(true);
    });
});

describe('traps — damage under the stepper', () => {
    it('a partner a trap fells is asked about the Reviver Seed, not just taken off', async () => {
        const h = harness({ seeds: 1 });

        expect(await h.internal.applyTrapDamage(h.partner, 9999)).toBe(false);

        expect(h.asked).toEqual([h.partner.id]);
        expect(h.partner.stats.hp).toBe(h.partner.stats.maxHp);
        expect(h.grid.getById(h.partner.id)).toBe(h.partner);
    });

    it('a wild a trap fells sets off its Aftermath, and reports the run over', async () => {
        const h = harness();
        const foe = h.foe('enemy-foe', { x: 3, y: 2 }, 'Aftermath');
        h.leader.stats.hp = 1;

        expect(await h.internal.applyTrapDamage(foe, 9999)).toBe(true);

        expect(h.engine.findEnemyBody(foe.id)).toBeUndefined();
        expect(h.runOver()).toBe(true);
    });

    it('the leader a trap fells ends the run', async () => {
        const h = harness();

        expect(await h.internal.applyTrapDamage(h.leader, 9999)).toBe(true);
        expect(h.runOver()).toBe(true);
    });
});

describe('status — damage over time', () => {
    it('a wild that poison fells faints through the pipeline, Aftermath and all', async () => {
        const h = harness();
        const foe = h.foe('enemy-foe', { x: 3, y: 2 }, 'Aftermath');
        foe.statuses = [{ type: 'poison', turnsLeft: -1 }];
        foe.stats.hp = 1;
        h.leader.stats.hp = 1;

        for (let tick = 0; tick < 10 && h.live(); tick++) {
            await h.internal.processWorldPhase('shared');
        }

        expect(h.engine.findEnemyBody(foe.id)).toBeUndefined();
        expect(h.keys).toContain('dungeon.log.ability.aftermath');
        expect(h.runOver()).toBe(true);
    });

    it('a body nothing fainted where it fell goes down at the next settle', async () => {
        const h = harness({ seeds: 1 });
        const foe = h.foe();
        foe.stats.hp = 0;
        h.partner.stats.hp = 0;
        h.answerWith(false);

        expect(await h.internal.settleFaints()).toBe(true);

        expect(h.engine.findEnemyBody(foe.id)).toBeUndefined();
        expect(h.grid.getById(h.partner.id)).toBeUndefined();
        expect(h.asked).toEqual([h.partner.id]);
    });
});
