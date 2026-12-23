import { vi } from 'vitest';

// Same reason as ability-behaviour.spec.ts: EventBus wraps a Phaser emitter
// and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { StatusEngine } from './status-engine';
import {
    abilityAfflictedSpeed,
    abilityFloorEntryFoeDrop,
    abilityFloorEntrySlow,
    abilityFloorEntryStages,
    abilitySpeedBoostInterval,
} from './ability-engine';
import {
    addTimedTravelSpeed,
    hasAbilityTravelSpeed,
    holdTravelSpeed,
    resetTravelSpeed,
    tickTravelSpeedChanges,
} from './travel-speed';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { pushLog, pushLogKeys } from '../../../../../testing/log-text';

/**
 * Travel speed and floor entry (#6486, part 10): Quick Feet holds its
 * holder a level faster while it has a harmful status; Slow Start lays a
 * timed slow as its holder arrives on a floor; Intrepid Sword and Dauntless
 * Shield raise a stage there; Supersweet Syrup takes a stage of evasion off
 * the foes in its reach. Speed Boost raises a team body a level there, then
 * again every interval it spends on the floor (2026-12-19).
 */

/** The seeded stream pinned: a duration roll lands mid-range, and nothing here draws. */
const PINNED_RANDOM = 0.5;

/** One main-series stage on the engine's 0–20 scale. */
const STAGE = BALANCE.pmdStagesPerMainlineStage;

const TUNING = BALANCE.abilities;

type Side = 'player' | 'ally' | 'foe';

function body(id: string, speciesName: string, x: number, side: Side, ability = 'Synchronize', y = 5): DungeonEntity {
    const stats = createEntityStats(speciesName, 30);
    stats.ability = ability;
    delete stats.secondAbility;
    return {
        id,
        pokemonId: '0000',
        speciesName,
        position: { x, y },
        direction: side === 'foe' ? 'left' : 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('the rules (ability-engine)', () => {
    it('Quick Feet: one level while afflicted, none otherwise, nothing for a body without it', () => {
        const holder = body('player', 'Ursaring', 1, 'player', 'Quick Feet');
        expect(abilityAfflictedSpeed(holder, true)).toEqual({ ability: 'Quick Feet', levels: 1 });
        expect(abilityAfflictedSpeed(holder, false)).toEqual({ ability: 'Quick Feet', levels: 0 });
        expect(abilityAfflictedSpeed(body('player', 'Mew', 1, 'player'), true)).toBeUndefined();
    });

    it('Slow Start: the tuned count of turns', () => {
        expect(abilityFloorEntrySlow(body('enemy-0', 'Regigigas', 2, 'foe', 'Slow Start'))).toEqual({
            ability: 'Slow Start',
            turns: TUNING.slowStartTurns,
        });
        expect(abilityFloorEntrySlow(body('enemy-0', 'Mew', 2, 'foe'))).toBeUndefined();
    });

    it.each([
        ['Intrepid Sword', 'Zacian', { atk: 1 }],
        ['Dauntless Shield', 'Zamazenta', { def: 1 }],
    ] as const)('%s raises its stat one stage', (ability, species, stages) => {
        expect(abilityFloorEntryStages(body('player', species, 1, 'player', ability))).toEqual([{ ability, stages }]);
    });

    it('Supersweet Syrup reaches a foe in its reach, never a teammate, a body out of reach or a fallen one', () => {
        const holder = body('enemy-0', 'Dipplin', 5, 'foe', 'Supersweet Syrup');
        const near = body('player', 'Mew', 5 - TUNING.supersweetSyrupRadius, 'player');
        const far = body('ally-1', 'Mew', 4 - TUNING.supersweetSyrupRadius, 'ally');
        const friend = body('enemy-1', 'Rattata', 6, 'foe');
        expect(abilityFloorEntryFoeDrop(near, [holder])).toMatchObject({ holder, ability: 'Supersweet Syrup', stages: { evasion: -1 } });
        expect(abilityFloorEntryFoeDrop(far, [holder])).toBeUndefined();
        expect(abilityFloorEntryFoeDrop(friend, [holder])).toBeUndefined();
        holder.stats.hp = 0;
        expect(abilityFloorEntryFoeDrop(near, [holder])).toBeUndefined();
    });
});

describe('an ability’s travel-speed change (travel-speed.ts)', () => {
    it('a held change never counts down, and lifting it puts the level back', () => {
        const stats = createEntityStats('Ursaring', 30);
        expect(holdTravelSpeed(stats, 'Quick Feet', 1)).toBe(1);
        expect(stats.travelSpeed).toBe(2);
        for (let turn = 0; turn < 50; turn++) tickTravelSpeedChanges(stats);
        expect(stats.travelSpeed).toBe(2);
        expect(holdTravelSpeed(stats, 'Quick Feet', 1)).toBe(0);
        expect(holdTravelSpeed(stats, 'Quick Feet', 0)).toBe(-1);
        expect(stats.travelSpeed).toBe(1);
        expect(stats.travelSpeedChanges).toBeUndefined();
    });

    it('a slow under a held rise wears off on its own clock, and the rise stays', () => {
        const stats = createEntityStats('Ursaring', 30);
        holdTravelSpeed(stats, 'Quick Feet', 1);
        expect(addTimedTravelSpeed(stats, -1, 2)).toBe(-1);
        expect(stats.travelSpeed).toBe(1);
        tickTravelSpeedChanges(stats);
        tickTravelSpeedChanges(stats);
        expect(stats.travelSpeed).toBe(2);
        expect(hasAbilityTravelSpeed(stats, 'Quick Feet')).toBe(true);
    });

    it('a rise held at the top still counts once a slow uncovers it', () => {
        const stats = createEntityStats('Ursaring', 30);
        stats.travelSpeed = 4;
        holdTravelSpeed(stats, 'Quick Feet', 1);
        expect(stats.travelSpeed).toBe(4);
        addTimedTravelSpeed(stats, -1, 1);
        expect(stats.travelSpeed).toBe(4);
        tickTravelSpeedChanges(stats);
        holdTravelSpeed(stats, 'Quick Feet', 0);
        expect(stats.travelSpeed).toBe(4);
    });

    it('a timed change carries its ability’s name until it wears off', () => {
        const stats = createEntityStats('Regigigas', 30);
        addTimedTravelSpeed(stats, -1, 2, 'Slow Start');
        expect(hasAbilityTravelSpeed(stats, 'Slow Start')).toBe(true);
        tickTravelSpeedChanges(stats);
        tickTravelSpeedChanges(stats);
        expect(hasAbilityTravelSpeed(stats, 'Slow Start')).toBe(false);
        expect(stats.travelSpeed).toBe(1);
    });
});

describe('Quick Feet: the status engine lays and lifts the rise', () => {
    function holder() {
        const statuses = new StatusEngine(() => PINNED_RANDOM);
        const lines: string[] = [];
        const say = pushLog(lines);
        return { statuses, lines, say, ursaring: body('player', 'Ursaring', 1, 'player', 'Quick Feet') };
    }

    it('a harmful status moves it a level faster, and the cure takes the rise away', () => {
        const { statuses, lines, say, ursaring } = holder();
        expect(statuses.apply(ursaring, 'poison', say)).toBe(true);
        expect(ursaring.stats.travelSpeed).toBe(2);
        expect(lines.some(line => /Quick Feet raised its movement speed/.test(line))).toBe(true);
        statuses.cure(ursaring, 'poison', say);
        expect(ursaring.stats.travelSpeed).toBe(1);
        expect(ursaring.stats.travelSpeedChanges).toBeUndefined();
    });

    it('a second affliction adds nothing, and the rise lasts until the last one goes', () => {
        const { statuses, say, ursaring } = holder();
        statuses.apply(ursaring, 'poison', say);
        statuses.apply(ursaring, 'confusion', say);
        expect(ursaring.stats.travelSpeed).toBe(2);
        statuses.cure(ursaring, 'poison', say);
        expect(ursaring.stats.travelSpeed).toBe(2);
        statuses.cure(ursaring, 'confusion', say);
        expect(ursaring.stats.travelSpeed).toBe(1);
    });

    it('a paralyzed holder is faster too, and paralysis still costs it its turns', () => {
        const { statuses, say, ursaring } = holder();
        statuses.apply(ursaring, 'paralysis', say);
        expect(ursaring.stats.travelSpeed).toBe(2);
        // The seeded draw lands under the skip chance: the turn is lost,
        // as it is for any paralyzed body.
        const paralyzed = new StatusEngine(() => BALANCE.paralysisSkipChance / 2);
        expect(paralyzed.canAct(ursaring, say)).toBe(false);
    });

    it('its own beneficial states are no affliction', () => {
        const { statuses, say, ursaring } = holder();
        statuses.apply(ursaring, 'reflect', say);
        expect(ursaring.stats.travelSpeed).toBe(1);
    });

    it('a Wonder Tile’s wipe is put right on the next speed tick, and Gastro Acid lifts it', () => {
        const { statuses, say, ursaring } = holder();
        statuses.apply(ursaring, 'poison', say);
        resetTravelSpeed(ursaring.stats, 1);
        expect(ursaring.stats.travelSpeed).toBe(1);
        statuses.tickTravelSpeed(ursaring, say);
        expect(ursaring.stats.travelSpeed).toBe(2);
        ursaring.statuses!.push({ type: 'gastroAcid', turnsLeft: -1 });
        statuses.tickTravelSpeed(ursaring, say);
        expect(ursaring.stats.travelSpeed).toBe(1);
    });

    it('a body without it is never sped up', () => {
        const { statuses, say } = holder();
        const mew = body('player', 'Mew', 1, 'player');
        statuses.apply(mew, 'poison', say);
        expect(mew.stats.travelSpeed).toBe(1);
        expect(mew.stats.travelSpeedChanges).toBeUndefined();
    });

    it('a floor’s clear takes the rise with the statuses', () => {
        const { statuses, say, ursaring } = holder();
        statuses.apply(ursaring, 'burn', say);
        statuses.clearAll(ursaring);
        expect(ursaring.stats.travelSpeed).toBe(1);
    });
});

/** A bare engine on one floor: the leader, a partner, a grid. */
function makeEngine(leaderAbility = 'Synchronize', partnerAbility = 'Synchronize') {
    const messages: string[] = [];
    const keys: string[] = [];
    const log = pushLog(messages);
    const logKey = pushLogKeys(keys);
    const store = {
        inventory: () => [],
        addMessage: (key: string, params?: Record<string, unknown>) => {
            log(key, params as never);
            logKey(key, params as never);
        },
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
        // The raise record's clock (`TurnEngine.noteStatsRose`).
        turnNumber: () => 1,
        setPhase: () => undefined,
        allyTacticFor: () => 'normal' as const,
    };
    const grid = new EntityGrid();
    const leader = body('player', 'Zacian', 1, 'player', leaderAbility);
    const partner = body('ally-1', 'Ursaring', 2, 'ally', partnerAbility);
    const floor = { getTileAt: (x: number, y: number) => (x >= 0 && y >= 0 && x < 30 && y < 30 ? { type: 2 } : null) };
    const engine = new TurnEngine(store as never, grid, floor as never, leader as never, {} as never);
    (engine as never as { running: boolean }).running = true;
    grid.add(leader);
    grid.add(partner);
    const reported: { id: string; boosts: Record<string, number> }[] = [];
    engine.onEnemyEffectApplied = (id, _statuses, boosts) => reported.push({ id, boosts });
    const enterFloor = (arrivals: DungeonEntity[]) =>
        (engine as unknown as { applyFloorEntryAbilities(arrivals: DungeonEntity[]): void }).applyFloorEntryAbilities(arrivals);
    return { engine, leader, partner, messages, keys, reported, enterFloor };
}

describe('on floor entry (TurnEngine.applyFloorEntryAbilities)', () => {
    it('Intrepid Sword and Dauntless Shield raise their stage once, on the stage path', () => {
        const { leader, partner, keys, enterFloor } = makeEngine('Intrepid Sword', 'Dauntless Shield');
        enterFloor([leader, partner]);
        expect(leader.stats.statStages.atk).toBe(10 + STAGE);
        expect(partner.stats.statStages.def).toBe(10 + STAGE);
        expect(keys.filter(key => key === 'dungeon.log.ability.entry-stats')).toHaveLength(2);
    });

    it('Contrary turns the rise round, as it does a move’s', () => {
        const { leader, enterFloor } = makeEngine('Intrepid Sword');
        leader.stats.secondAbility = 'Contrary';
        enterFloor([leader]);
        expect(leader.stats.statStages.atk).toBe(10 - STAGE);
    });

    it('Slow Start slows its holder for the tuned count of its own turns, and leaves Attack alone', () => {
        const { leader, keys, enterFloor } = makeEngine('Slow Start');
        enterFloor([leader]);
        expect(leader.stats.travelSpeed).toBe(0.5);
        expect(leader.stats.statStages.atk).toBe(10);
        expect(keys).toContain('dungeon.log.ability.slow-start');
        const statuses = new StatusEngine(() => PINNED_RANDOM);
        for (let turn = 1; turn < TUNING.slowStartTurns; turn++) statuses.tickTravelSpeed(leader);
        expect(leader.stats.travelSpeed).toBe(0.5);
        statuses.tickTravelSpeed(leader);
        expect(leader.stats.travelSpeed).toBe(1);
    });

    it('a wild that arrives with Intrepid Sword rises, and the host tells its party', () => {
        const { engine, reported } = makeEngine();
        const wild = body('enemy-0', 'Zacian', 12, 'foe', 'Intrepid Sword');
        expect(engine.addEnemy(wild)).toBe(true);
        expect(wild.stats.statStages.atk).toBe(10 + STAGE);
        expect(reported).toEqual([{ id: 'enemy-0', boosts: { atk: STAGE } }]);
    });

    it('a puppet leaves a wild holder’s stage and its Slow Start to the floor host', () => {
        const { engine, enterFloor } = makeEngine();
        engine.puppetEnemyPhase = () => true;
        const sword = body('enemy-0', 'Zacian', 12, 'foe', 'Intrepid Sword');
        const slow = body('enemy-1', 'Regigigas', 14, 'foe', 'Slow Start');
        engine.setEnemies([sword, slow]);
        enterFloor([sword, slow]);
        expect(sword.stats.statStages.atk).toBe(10);
        expect(slow.stats.travelSpeed).toBe(1);
    });

    it('Supersweet Syrup takes a stage of evasion off each foe in reach, once, and none off its own side', () => {
        const { engine, leader, partner, keys, enterFloor } = makeEngine();
        const syrup = body('enemy-0', 'Hydrapple', 3, 'foe', 'Supersweet Syrup');
        const second = body('enemy-1', 'Dipplin', 2, 'foe', 'Supersweet Syrup', 6);
        const wild = body('enemy-2', 'Rattata', 4, 'foe');
        engine.setEnemies([syrup, second, wild]);
        enterFloor([leader, partner, syrup, second, wild]);
        expect(leader.stats.statStages.evasion).toBe(10 - STAGE);
        expect(partner.stats.statStages.evasion).toBe(10 - STAGE);
        expect(wild.stats.statStages.evasion).toBe(10);
        expect(keys.filter(key => key === 'dungeon.log.ability.syrup')).toHaveLength(2);
    });

    it('Clear Body keeps it off; a foe out of reach is untouched', () => {
        const { engine, leader, partner, enterFloor } = makeEngine('Clear Body');
        // The leader stands at the edge of the holder's reach, the partner a tile past it.
        const syrup = body('enemy-0', 'Dipplin', 1 + TUNING.supersweetSyrupRadius, 'foe', 'Supersweet Syrup');
        engine.setEnemies([syrup]);
        partner.position = { x: 1 + 2 * TUNING.supersweetSyrupRadius + 1, y: 5 };
        enterFloor([leader, partner, syrup]);
        expect(leader.stats.statStages.evasion).toBe(10);
        expect(partner.stats.statStages.evasion).toBe(10);
        // Without Clear Body the same leader is reached.
        leader.stats.ability = 'Synchronize';
        enterFloor([leader, partner, syrup]);
        expect(leader.stats.statStages.evasion).toBe(10 - STAGE);
        expect(partner.stats.statStages.evasion).toBe(10);
    });

    it('the team’s Syrup lowers a wild’s evasion and the host tells its party; a puppet leaves it', () => {
        const host = makeEngine('Supersweet Syrup');
        const wild = body('enemy-0', 'Rattata', 2, 'foe');
        host.engine.setEnemies([wild]);
        host.enterFloor([host.leader, host.partner, wild]);
        expect(wild.stats.statStages.evasion).toBe(10 - STAGE);
        expect(host.reported).toEqual([{ id: 'enemy-0', boosts: { evasion: -STAGE } }]);

        const puppet = makeEngine('Supersweet Syrup');
        puppet.engine.puppetEnemyPhase = () => true;
        const mirrorWild = body('enemy-0', 'Rattata', 2, 'foe');
        puppet.engine.setEnemies([mirrorWild]);
        puppet.enterFloor([puppet.leader, puppet.partner, mirrorWild]);
        expect(mirrorWild.stats.statStages.evasion).toBe(10);
    });

    it('a wild that turns up with Syrup partway through reaches the team already there', () => {
        const { engine, leader, partner } = makeEngine();
        expect(engine.addEnemy(body('enemy-0', 'Dipplin', 3, 'foe', 'Supersweet Syrup'))).toBe(true);
        expect(leader.stats.statStages.evasion).toBe(10 - STAGE);
        expect(partner.stats.statStages.evasion).toBe(10 - STAGE);
    });

    it('draws nothing from the seeded stream', () => {
        const draws = vi.fn(() => PINNED_RANDOM);
        setGameplayRng(draws);
        const { engine, leader, partner, enterFloor } = makeEngine('Slow Start', 'Intrepid Sword');
        const syrup = body('enemy-0', 'Dipplin', 3, 'foe', 'Supersweet Syrup');
        engine.setEnemies([syrup]);
        enterFloor([leader, partner, syrup]);
        expect(draws).not.toHaveBeenCalled();
    });
});

describe('Speed Boost: a level on arrival, then one every interval on the floor', () => {
    const SPEED_BOOST = 'dungeon.log.ability.speed-boost';
    const INTERVAL = 250;

    interface SpeedBoostEngine { tickSpeedBoost(member: DungeonEntity): void }
    const tick = (engine: TurnEngine, member: DungeonEntity, turns: number) => {
        for (let turn = 0; turn < turns; turn++) (engine as unknown as SpeedBoostEngine).tickSpeedBoost(member);
    };

    it('the ability data is the interval this spec walks', () => {
        const { leader } = makeEngine('Speed Boost');
        expect(abilitySpeedBoostInterval(leader)).toBe(INTERVAL);
    });

    it('arrival: one level and one line; the second comes 250 turns later, not one sooner', () => {
        const { engine, leader, keys, enterFloor } = makeEngine('Speed Boost');
        enterFloor([leader]);
        expect(leader.stats.travelSpeed).toBe(2);
        expect(keys.filter(key => key === SPEED_BOOST)).toHaveLength(1);

        tick(engine, leader, INTERVAL - 1);
        expect(leader.stats.travelSpeed).toBe(2);
        tick(engine, leader, 1);
        expect(leader.stats.travelSpeed).toBe(3);
        expect(keys.filter(key => key === SPEED_BOOST)).toHaveLength(2);
    });

    it('a new floor starts again with the arrival level', () => {
        const first = makeEngine('Speed Boost');
        first.enterFloor([first.leader]);
        tick(first.engine, first.leader, INTERVAL);
        expect(first.leader.stats.travelSpeed).toBe(3);

        // The stairs: a fresh engine, and the body rebuilt at its permanent level.
        const next = makeEngine('Speed Boost');
        next.enterFloor([next.leader]);
        expect(next.leader.stats.travelSpeed).toBe(2);
        expect(next.keys.filter(key => key === SPEED_BOOST)).toHaveLength(1);
        tick(next.engine, next.leader, INTERVAL);
        expect(next.leader.stats.travelSpeed).toBe(3);
    });

    it('a partner holds it too; a body without it, a wild holder and a fallen one do not rise', () => {
        const { engine, leader, partner, keys, enterFloor } = makeEngine('Synchronize', 'Speed Boost');
        const wild = body('enemy-0', 'Yanmega', 12, 'foe', 'Speed Boost');
        engine.setEnemies([wild]);
        enterFloor([leader, partner, wild]);
        expect(partner.stats.travelSpeed).toBe(2);
        expect(leader.stats.travelSpeed).toBe(1);
        expect(wild.stats.travelSpeed).toBe(1);
        expect(keys.filter(key => key === SPEED_BOOST)).toHaveLength(1);

        const down = makeEngine('Speed Boost');
        down.leader.stats.hp = 0;
        down.enterFloor([down.leader]);
        expect(down.leader.stats.travelSpeed).toBe(1);
    });

    it('stops at the fastest speed, saying nothing there', () => {
        const { engine, leader, keys, enterFloor } = makeEngine('Speed Boost');
        leader.stats.travelSpeed = 4;
        enterFloor([leader]);
        tick(engine, leader, INTERVAL);
        expect(leader.stats.travelSpeed).toBe(4);
        expect(keys).not.toContain(SPEED_BOOST);
    });

    it('goes under a timed slow, so the arrival level outlasts it', () => {
        const { leader, enterFloor } = makeEngine('Speed Boost');
        addTimedTravelSpeed(leader.stats, -1, 1);
        enterFloor([leader]);
        expect(leader.stats.travelSpeed).toBe(1);
        tickTravelSpeedChanges(leader.stats);
        expect(leader.stats.travelSpeed).toBe(2);
    });
});
