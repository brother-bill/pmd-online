import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import { StatusEngine } from './status-engine';
import { applyCombatSheet, RemotePeerEntity } from './remote-peer-entity';
import { applyUnburdenOnItemLoss } from './ability-engine';
import {
    addTimedTravelSpeed,
    raiseTimedTravelSpeedTo,
    raiseTravelSpeedBase,
    resetTravelSpeed,
    tickTravelSpeedChanges,
} from './travel-speed';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { logTexts, pushLog } from '../../../../../testing/log-text';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';

/**
 * Timed travel speed (owner playtest 2026-10-06): "X is moving too slowly to
 * act!" kept coming because a String Shot or a Slow Trap wrote
 * `travelSpeed` and nothing ever wrote it back. In EoS every speed change
 * carries its own counter, several slows never go below half speed, and
 * each one wears off on its own. Every count below is a BALANCE knob.
 */

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 5),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

function makeContext(entities: DungeonEntity[], messages: string[]): TurnEngineContext {
    return {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: () => true,
    };
}

/** `count` world ticks of the holder's own clock, through the real engine. */
function tick(engine: StatusEngine, entity: DungeonEntity, count: number, messages: string[] = []) {
    for (let i = 0; i < count; i++) engine.tick(entity, pushLog(messages));
    return messages;
}

const SLOW = BALANCE.travelSpeedSlowTurns;
const BOOST = BALANCE.travelSpeedBoostTurns;

describe('a speed change wears off (EoS: one counter per change)', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    it("String Shot's slow ends after travelSpeedSlowTurns ticks, and says so", () => {
        const player = makeEntity({ id: 'p', speciesName: 'Pikachu', isPlayer: true, position: { x: 2, y: 1 } });
        const caster = makeEntity({ id: 'e', speciesName: 'Caterpie' });
        const messages: string[] = [];
        CombatResolver.resolve(caster, { type: 'attack', moveName: 'String Shot' }, makeContext([caster, player], messages));
        expect(player.stats.travelSpeed).toBe(0.5);
        expect(player.stats.travelSpeedChanges).toEqual([{ stages: -1, turnsLeft: SLOW }]);

        const engine = new StatusEngine(() => 0.5);
        const lines = tick(engine, player, SLOW - 1);
        expect(player.stats.travelSpeed).toBe(0.5);
        expect(lines).toEqual([]);

        tick(engine, player, 1, lines);
        expect(player.stats.travelSpeed).toBe(1);
        expect(lines).toEqual(["Pikachu's movement speed returned to normal!"]);
        // Nothing timed left: the body is back to the plain stat it always was.
        expect(player.stats.travelSpeedChanges).toBeUndefined();
        expect(player.stats.travelSpeedBase).toBeUndefined();
    });

    it('the Slow Trap (the replicated `speed` delta) is timed the same way', () => {
        const victim = makeEntity({ id: 'p', speciesName: 'Pikachu' });
        const lines: LogLine[] = [];
        expect(CombatResolver.applyStatStageDeltas(victim, { speed: -1 }, lines)).toEqual({ speed: -1 });
        expect(victim.stats.travelSpeed).toBe(0.5);
        expect(logTexts(lines).join(' ')).toMatch(/every other turn/);
        tick(new StatusEngine(), victim, SLOW);
        expect(victim.stats.travelSpeed).toBe(1);
    });

    it('a speed-up wears off too, and four is the ceiling', () => {
        const pikachu = makeEntity({ id: 'p', speciesName: 'Pikachu', isPlayer: true });
        const messages: string[] = [];
        const context = makeContext([pikachu], messages);
        for (let i = 0; i < 4; i++) {
            CombatResolver.resolve(pikachu, { type: 'attack', moveName: 'Agility' }, context);
        }
        expect(pikachu.stats.travelSpeed).toBe(4);
        expect(pikachu.stats.travelSpeedChanges).toHaveLength(3);
        expect(messages.at(-1)).toMatch(/can't get any faster/);

        const lines = tick(new StatusEngine(), pikachu, BOOST);
        // The three that landed were cast on the same tick, so they end on one.
        expect(pikachu.stats.travelSpeed).toBe(1);
        expect(lines).toEqual(["Pikachu's movement speed returned to normal!"]);
    });

    it('two slows never go below half speed, and each ends on its own clock', () => {
        const engine = new StatusEngine();
        const quick = makeEntity({ id: 'p', speciesName: 'Pikachu' });
        quick.stats.travelSpeed = 2;

        expect(addTimedTravelSpeed(quick.stats, -1)).toBe(-1); // 2 → 1, tick 0
        tick(engine, quick, 3);
        expect(addTimedTravelSpeed(quick.stats, -1)).toBe(-1); // 1 → 0.5, tick 3
        expect(quick.stats.travelSpeed).toBe(0.5);
        // A third finds it at the floor: refused, and no counter laid for it.
        expect(addTimedTravelSpeed(quick.stats, -1)).toBe(0);
        expect(quick.stats.travelSpeedChanges).toHaveLength(2);

        const lines = tick(engine, quick, SLOW - 3);
        expect(quick.stats.travelSpeed).toBe(1);
        tick(engine, quick, 3, lines);
        expect(quick.stats.travelSpeed).toBe(2);
        expect(lines).toEqual([
            "Pikachu's movement speed returned to normal!",
            'Pikachu is no longer slowed down!',
        ]);
    });

    it('ends at the permanent level whatever order the counters run out in', () => {
        const stats = makeEntity({ id: 'p', speciesName: 'Pikachu' }).stats;
        // A short boost, then two long slows: the boost ends first, while
        // the slows are still holding the level at the floor.
        addTimedTravelSpeed(stats, 1, 2);
        addTimedTravelSpeed(stats, -1, 5);
        addTimedTravelSpeed(stats, -1, 5);
        expect(stats.travelSpeed).toBe(0.5);
        const seen: number[] = [];
        for (let i = 0; i < 5; i++) {
            tickTravelSpeedChanges(stats);
            seen.push(stats.travelSpeed);
        }
        expect(Math.min(...seen)).toBe(0.5);
        expect(stats.travelSpeed).toBe(1);
    });

    it('a permanent speed-up under a slow outlasts it (Unburden)', () => {
        const holder = makeEntity({ id: 'p', speciesName: 'Pikachu' });
        holder.stats.ability = 'Unburden';
        addTimedTravelSpeed(holder.stats, -1);
        expect(holder.stats.travelSpeed).toBe(0.5);
        expect(applyUnburdenOnItemLoss(holder)).toBe(true);
        expect(holder.stats.travelSpeed).toBe(1);
        tick(new StatusEngine(), holder, SLOW);
        expect(holder.stats.travelSpeed).toBe(2);
    });

    it('a permanent raise with nothing timed running just moves the level', () => {
        const stats = makeEntity({ id: 'p', speciesName: 'Pikachu' }).stats;
        stats.travelSpeed = 0.5;
        expect(raiseTravelSpeedBase(stats, 1)).toBe(0.5);
        expect(stats.travelSpeed).toBe(1);
        expect(stats.travelSpeedChanges).toBeUndefined();
    });

    it('an item raise (Quick Seed, All-Mach Orb) is one counter for the whole climb', () => {
        const stats = makeEntity({ id: 'p', speciesName: 'Pikachu' }).stats;
        addTimedTravelSpeed(stats, -1, SLOW);
        expect(raiseTimedTravelSpeedTo(stats, BALANCE.itemTravelSpeedLevel)).toBe(true);
        expect(stats.travelSpeed).toBe(BALANCE.itemTravelSpeedLevel);
        expect(raiseTimedTravelSpeedTo(stats, BALANCE.itemTravelSpeedLevel)).toBe(false);
        for (let i = 0; i < Math.max(SLOW, BOOST); i++) tickTravelSpeedChanges(stats);
        expect(stats.travelSpeed).toBe(1);
    });

    it('a Wonder Tile or a new floor wipes the counters with the level', () => {
        const stats = makeEntity({ id: 'p', speciesName: 'Pikachu' }).stats;
        addTimedTravelSpeed(stats, -1);
        resetTravelSpeed(stats);
        expect(stats.travelSpeed).toBe(1);
        expect(stats.travelSpeedChanges).toBeUndefined();
        expect(tickTravelSpeedChanges(stats)).toBeNull();
    });

    it('draws nothing from the seeded stream, so a puppet may run it on an enemy copy', () => {
        const rng = vi.fn(() => 0.5);
        const engine = new StatusEngine(rng);
        const enemy = makeEntity({ id: 'enemy-1', speciesName: 'Rattata' });
        addTimedTravelSpeed(enemy.stats, -1);
        for (let i = 0; i < SLOW; i++) engine.tickTravelSpeed(enemy);
        expect(enemy.stats.travelSpeed).toBe(1);
        expect(rng).not.toHaveBeenCalled();
    });
});

describe('timed speed in co-op: the owner runs the counters', () => {
    it("the host's mirror takes the level from the sheet and drops the counters it laid", () => {
        const mirror = new RemotePeerEntity('peer', 'Pikachu', 5, { x: 1, y: 1 });
        // The floor host resolved a String Shot on the mirror: the step lands
        // here too (and replicates to the owner as a `speed` delta).
        CombatResolver.applyStatStageDeltas(mirror, { speed: -1 }, []);
        expect(mirror.stats.travelSpeedChanges).toHaveLength(1);

        // The owner's next sheet: its own counter has run out.
        applyCombatSheet(mirror, { travelSpeed: 1 });
        expect(mirror.stats.travelSpeed).toBe(1);
        expect(mirror.stats.travelSpeedChanges).toBeUndefined();
    });

    it("the owner's copy lays the replicated delta as its own timed change", () => {
        const owner = makeEntity({ id: 'p', speciesName: 'Pikachu', isPlayer: true });
        CombatResolver.applyStatStageDeltas(owner, { speed: -1 }, []);
        const engine = new StatusEngine();
        tick(engine, owner, SLOW - 1);
        expect(owner.stats.travelSpeed).toBe(0.5);
        tick(engine, owner, 1);
        expect(owner.stats.travelSpeed).toBe(1);
    });
});
