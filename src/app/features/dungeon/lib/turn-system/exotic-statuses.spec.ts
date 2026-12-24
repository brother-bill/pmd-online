import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { resolveDefenderOnHit } from './ability-engine';
import { CombatResolver } from './combat-resolver';
import { EnemyAI } from './enemy-ai';
import { ItemUseHandler } from './item-use-handler';
import { MOVE_INFLICTED_STATUSES, isMoveImplemented } from './move-support';
import {
    SLEEPLESS_BLOCKS,
    STATUS_META,
    StatusEngine,
    floatsOverGround,
    getStatuses,
    hasAfflictingStatus,
    hasStatus,
    isAsleep,
    isBlinded,
    isEmbargoed,
    isExposed,
    isInvisibleToEnemies,
    isMuzzled,
    isSleepless,
    mapDexStatus,
    statusAccuracyStages,
    terrifiedBlocksMove,
} from './status-engine';
import type { StatusTickEnv } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { visibleTiles } from '../visibility';
import { pushLog } from '../../../../../testing/log-text';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { specRooms } from '../../../../../testing/spec-rooms';

/**
 * G4d — the EXOTIC half of doc 30 §1.1's "not in `StatusType`" list: Napping,
 * Nightmare, Blinker, Terrified, Muzzled, Exposed, Invisible and Magnet Rise.
 *
 * What separates these from G4c is the PRODUCER. G4c's four all had a dex
 * volatile waiting to be whitelisted; three of these do (Nightmare,
 * Foresight/Odor Sleuth, Magnet Rise) and the other five had to be given one
 * — a move the dex cannot describe (Rest), two seeds, an orb, a mouthful of
 * rotten food and two abilities that were declined for want of exactly this.
 * So every block below tests a state AND the thing that causes it; a state
 * with a green consumer and no producer is the failure mode this ticket
 * exists to avoid.
 *
 * Same discipline as `unhidden-statuses.spec.ts`: every number is pinned to a
 * BALANCE knob rather than a literal, and every roll is pinned, so the
 * assertions are about the RULE and never about the draw.
 *
 * The last three blocks are the three G4d's audit named and left unbuilt —
 * Whiffer, Sleepless and Embargo — each with its move producer. Their
 * durations are rows in STATUS_META rather than BALANCE knobs, so those are
 * what the numbers here are pinned to.
 */

/** Pinned roll: every `chance(p)` below resolves as 0.5 < p. */
const PINNED_RANDOM = 0.5;

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    level = 20,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, level),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

/** A context with a REAL StatusEngine behind `applyStatusToEntity`. */
function makeContext(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getEntitiesById: id => entities.find(e => e.id === id),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        getAllAllies: () => entities.filter(e => e.isAlly && e.stats.hp > 0),
    };
    const env: StatusTickEnv = {
        getEntitiesById: id => entities.find(e => e.id === id),
    };
    return { context, env, messages, statusEngine, entities };
}

function cast(user: DungeonEntity, moveName: string, context: TurnEngineContext) {
    return CombatResolver.resolve(user, { type: 'attack', moveName }, context);
}

/** Run `count` world ticks and total the HP the ticking entity lost. */
function tickTimes(
    statusEngine: StatusEngine,
    entity: DungeonEntity,
    count: number,
    env?: StatusTickEnv,
    messages?: string[],
): number {
    let total = 0;
    for (let i = 0; i < count; i++) {
        const { damage } = statusEngine.tick(entity, messages && pushLog(messages), env);
        entity.stats.hp -= damage;
        total += damage;
    }
    return total;
}

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('the three dex volatiles that were simply unmapped', () => {
    it('maps them, and leaves the ones with no state still refused', () => {
        expect(mapDexStatus('nightmare')).toBe('nightmare');
        // Foresight and Odor Sleuth share one volatile, so one row unhides
        // both moves — which is why neither is named in move-support.ts.
        expect(mapDexStatus('foresight')).toBe('exposed');
        expect(mapDexStatus('magnetrise')).toBe('magnetRise');

        // EoS has an Embargo status of its own ("can't use items"), and it
        // is Embargo that the volatile names — never the narrower Muzzled.
        expect(mapDexStatus('embargo')).toBe('embargo');
        // Smokescreen's is Whiffer, not Blinker, and it comes off the move
        // table rather than a volatile (the dex's is a stat drop).
        expect(MOVE_INFLICTED_STATUSES['Smokescreen']).toBe('whiffer');
        // Dungeon moves 2/2 mapped Heal Block's volatile; Imprison's stays
        // unmapped, because EoS lays a Paused on the enemy instead.
        expect(mapDexStatus('healblock')).toBe('healBlock');
        expect(mapDexStatus('imprison')).toBeNull();
    });
});

describe('Napping (Rest)', () => {
    function napper(hp?: number) {
        const user = makeEntity({
            id: 'player',
            speciesName: 'Snorlax',
            isPlayer: true,
            moves: ['Rest'],
        });
        if (hp !== undefined) user.stats.hp = hp;
        return { user, ...makeContext([user]) };
    }

    it('lays the nap and heals NOTHING on the turn it is cast', () => {
        const { user, context } = napper(5);
        cast(user, 'Rest', context);
        expect(hasStatus(user, 'napping')).toBe(true);
        // The dex would have healed to full here. The nap's payout is the
        // nap's, and the turns asleep are what buys it.
        expect(user.stats.hp).toBe(5);
    });

    it('blocks acting while it runs', () => {
        const { user, statusEngine, messages } = napper();
        statusEngine.apply(user, 'napping');
        expect(statusEngine.canAct(user, pushLog(messages))).toBe(false);
        // Its own line, not sleep's: a nap and a nightmare end very
        // differently and the player has to be able to tell which is on.
        expect(messages.join('\n')).toContain('napping soundly');
    });

    it('pays out on the last tick: full HP and every affliction gone', () => {
        const { user, statusEngine, env } = napper(1);
        statusEngine.apply(user, 'napping');
        // Something else is wrong with it too — a burn it lay down with.
        statusEngine.apply(user, 'burn');
        expect(getStatuses(user)[0].turnsLeft).toBe(BALANCE.nappingTurns);

        tickTimes(statusEngine, user, BALANCE.nappingTurns - 1, env);
        expect(hasStatus(user, 'napping')).toBe(true);
        expect(user.stats.hp).toBeLessThan(user.stats.maxHp);

        tickTimes(statusEngine, user, 1, env);
        expect(hasStatus(user, 'napping')).toBe(false);
        expect(user.stats.hp).toBe(user.stats.maxHp);
        expect(hasStatus(user, 'burn')).toBe(false);
    });

    it('leaves a boon standing — "status problems healed" is the afflictions', () => {
        const { user, statusEngine, env } = napper(1);
        statusEngine.apply(user, 'napping');
        statusEngine.apply(user, 'reflect');
        tickTimes(statusEngine, user, BALANCE.nappingTurns, env);
        expect(hasStatus(user, 'reflect')).toBe(true);
    });

    it('a hit wakes it EARLY and the sleeper gets nothing', () => {
        const { user, messages } = napper(1);
        // A wake roll that PASSES — `wakeOnHitChance` is the same knob the
        // ordinary sleep uses, and the point here is the forfeited heal, not
        // the odds, so the engine that owns the draw is built with them
        // pinned under it rather than at PINNED_RANDOM's boundary.
        const statusEngine = new StatusEngine(() => 0);
        statusEngine.apply(user, 'napping');
        statusEngine.onDamaged(user, pushLog(messages));
        expect(hasStatus(user, 'napping')).toBe(false);
        expect(user.stats.hp).toBe(1);
        expect(messages.join('\n')).toContain('jolted awake');
    });
});

describe('Nightmare', () => {
    function dreamer() {
        const caster = makeEntity({
            id: 'enemy-0',
            speciesName: 'Darkrai',
            position: { x: 2, y: 1 },
            direction: 'left',
            moves: ['Nightmare'],
        });
        const victim = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        return { caster, victim, ...makeContext([caster, victim]) };
    }

    it('the move lands it, off its dex volatile and no table', () => {
        const { caster, victim, context } = dreamer();
        cast(caster, 'Nightmare', context);
        expect(hasStatus(victim, 'nightmare')).toBe(true);
        expect(isAsleep(victim)).toBe(true);
    });

    it('bleeds nightmareDamage every nightmareEveryTurns ticks', () => {
        const { victim, statusEngine, env } = dreamer();
        statusEngine.apply(victim, 'nightmare');

        expect(tickTimes(statusEngine, victim, BALANCE.nightmareEveryTurns - 1, env)).toBe(0);
        expect(tickTimes(statusEngine, victim, 1, env)).toBe(BALANCE.nightmareDamage);
    });

    it('blocks acting, and a hit does NOT wake it', () => {
        const { victim, statusEngine, messages } = dreamer();
        statusEngine.apply(victim, 'nightmare');
        expect(statusEngine.canAct(victim, pushLog(messages))).toBe(false);
        // Sleep and Napping both roll to wake on a hit at PINNED_RANDOM.
        // A nightmare is slept through — that is what makes it the worse one.
        statusEngine.onDamaged(victim, pushLog(messages));
        expect(hasStatus(victim, 'nightmare')).toBe(true);
    });

    it('REPLACES an ordinary sleep instead of bouncing off the one-major rule', () => {
        const { victim, statusEngine } = dreamer();
        statusEngine.apply(victim, 'sleep');
        expect(statusEngine.apply(victim, 'nightmare')).toBe(true);
        expect(hasStatus(victim, 'sleep')).toBe(false);
        expect(hasStatus(victim, 'nightmare')).toBe(true);
        // One major at a time still holds — it swapped, it did not stack.
        expect(getStatuses(victim)).toHaveLength(1);
    });

    it('Bad Dreams is its second producer: a sleeper in range starts dreaming', () => {
        const { engine, sleeper } = makeAuraEngine();
        engine.applyStatusToEntity(sleeper, 'sleep');
        expect(hasStatus(sleeper, 'sleep')).toBe(true);

        tickAuras(engine);
        expect(hasStatus(sleeper, 'nightmare')).toBe(true);
        expect(hasStatus(sleeper, 'sleep')).toBe(false);
    });

    it('Bad Dreams bills a dreamer NOTHING — the nightmare is doing the work', () => {
        const { engine, sleeper } = makeAuraEngine();
        engine.applyStatusToEntity(sleeper, 'nightmare');
        const before = sleeper.stats.hp;
        tickAuras(engine);
        // The flat aura damage is for the sleepers it could not convert, so
        // an already-dreaming victim must not be charged twice a turn.
        expect(sleeper.stats.hp).toBe(before);
    });

    it('Bad Dreams leaves anyone awake alone', () => {
        const { engine, sleeper } = makeAuraEngine();
        const before = sleeper.stats.hp;
        tickAuras(engine);
        expect(hasStatus(sleeper, 'nightmare')).toBe(false);
        expect(sleeper.stats.hp).toBe(before);
    });

    it('expires after nightmareTurns', () => {
        const { victim, statusEngine, env } = dreamer();
        statusEngine.apply(victim, 'nightmare');
        expect(getStatuses(victim)[0].turnsLeft).toBe(BALANCE.nightmareTurns);
        tickTimes(statusEngine, victim, BALANCE.nightmareTurns, env);
        expect(hasStatus(victim, 'nightmare')).toBe(false);
    });
});

describe('Blinker', () => {
    /** A 9×9 floor whose middle column is one room; everything else a hall. */
    const state = (blinded: boolean, extra: Record<string, unknown> = {}) => ({
        darkness: 'dark' as const,
        blinded,
        width: 9,
        height: 9,
        roomIndexAt: () => 3,
        ...extra,
    });

    it('shrinks the sight box to blinkerSightTiles and drops the lit room', () => {
        const dark = visibleTiles(state(false), { x: 4, y: 4 });
        const blind = visibleTiles(state(true), { x: 4, y: 4 });

        expect(blind.radius).toBe(BALANCE.blinkerSightTiles);
        expect(blind.radius).toBeLessThan(dark.radius);
        // The floor is one room, so an unblinded viewer sees all of it.
        expect(dark.roomTiles.size).toBeGreaterThan(0);
        expect(blind.roomTiles.size).toBe(0);
        expect(blind.tiles.size).toBeLessThan(dark.tiles.size);
    });

    it('darkens a floor with no darkness, and survives a Luminous Orb', () => {
        // Both of these answer `unlimited` for everybody else.
        expect(visibleTiles(state(false, { darkness: 'none' }), { x: 4, y: 4 }).unlimited).toBe(
            true,
        );
        expect(visibleTiles(state(false, { lit: true }), { x: 4, y: 4 }).unlimited).toBe(true);

        for (const extra of [{ darkness: 'none' as const }, { lit: true }]) {
            const blind = visibleTiles(state(true, extra), { x: 4, y: 4 });
            expect(blind.unlimited).toBe(false);
            expect(blind.radius).toBe(BALANCE.blinkerSightTiles);
        }
    });

    it('the engine hands the flag through, over a LIT floor', () => {
        const { engine, ghost } = makeWallEngine({ darkness: 'dark', lit: true });
        // A lit floor hides nothing from anybody else.
        expect(engine.visibleArea({ x: 6, y: 5 })).toBeNull();

        ghost.statuses = [{ type: 'blinker', turnsLeft: 5 } as EntityStatus];
        const area = engine.visibleArea({ x: 6, y: 5 });
        expect(area?.unlimited).toBe(false);
        expect(area?.radius).toBe(BALANCE.blinkerSightTiles);
    });

    it('the Blinker Seed lays it and the Eyedrop Seed takes it off', async () => {
        const eater = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        const { handler, context } = makeItemHarness(['blinker_seed', 'eyedrop_seed'], eater);

        expect(await handler.useItem('blinker_seed', eater, context)).toBe(true);
        expect(isBlinded(eater)).toBe(true);

        expect(await handler.useItem('eyedrop_seed', eater, context)).toBe(true);
        expect(isBlinded(eater)).toBe(false);
    });
});

describe('Terrified', () => {
    it('is Taunt read backwards: status moves only', () => {
        const scared = makeEntity({ id: 'e', speciesName: 'Rattata' });
        scared.statuses = [{ type: 'terrified', turnsLeft: 3 } as EntityStatus];
        expect(terrifiedBlocksMove(scared, 'Physical')).toBe(true);
        expect(terrifiedBlocksMove(scared, 'Special')).toBe(true);
        expect(terrifiedBlocksMove(scared, 'Status')).toBe(false);
        // Nothing is blocked without the state.
        expect(terrifiedBlocksMove(makeEntity({ id: 'f', speciesName: 'Rattata' }), 'Physical'))
            .toBe(false);
    });

    it('refuses the REGULAR attack too — the one move the gate never sees', () => {
        const attacker = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        const target = makeEntity({
            id: 'enemy-0',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
        });
        const { context, messages } = makeContext([attacker, target]);
        attacker.statuses = [{ type: 'terrified', turnsLeft: 3 } as EntityStatus];

        const results = CombatResolver.resolve(attacker, { type: 'attack' }, context);
        expect(results[0].hit).toBe(false);
        expect(results[0].damage).toBe(0);
        expect(target.stats.hp).toBe(target.stats.maxHp);
        expect(messages.join('\n')).toContain('too terrified to attack');
    });

    it('rides the one gate: damaging moves refused, status moves kept', () => {
        const { engine, ghost } = makeWallEngine();
        const internals = engine as never as {
            ppTracker: { initEntity(id: string, moves: string[]): void };
        };
        ghost.moves = ['Tackle', 'Growl'];
        internals.ppTracker.initEntity(ghost.id, ghost.moves);
        expect(engine.canEntityUseMove('player', 'Tackle')).toBe(true);

        ghost.statuses = [{ type: 'terrified', turnsLeft: 3 } as EntityStatus];
        expect(engine.canEntityUseMove('player', 'Tackle')).toBe(false);
        // Taunt's exact inverse: the status move is the one that survives.
        expect(engine.canEntityUseMove('player', 'Growl')).toBe(true);
    });

    it('backs away rather than spending the turn being refused', () => {
        const scared = makeEntity({
            id: 'enemy-0',
            speciesName: 'Rattata',
            position: { x: 3, y: 3 },
            direction: 'left',
        });
        const foe = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 2, y: 3 },
            isPlayer: true,
        });
        const { context } = makeContext([scared, foe]);

        expect(EnemyAI.decide(scared, context).type).toBe('attack');

        scared.statuses = [{ type: 'terrified', turnsLeft: 3 } as EntityStatus];
        const action = EnemyAI.decide(scared, context);
        expect(action.type).toBe('move');
        // Away from the foe, which is what the state is named for.
        expect(action.direction).toBe('right');
    });

    it('Stench terrifies whoever hit its holder', () => {
        const attacker = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        const holder = makeEntity({
            id: 'enemy-0',
            speciesName: 'Grimer',
            position: { x: 2, y: 1 },
        });
        holder.stats.ability = 'Stench';
        const { statusEngine, messages } = makeContext([attacker, holder]);

        // PINNED_RANDOM sits above the 12% chance, so the roll must FAIL
        // first — the assertion is about the rule, never about the draw.
        resolveOnHit(holder, attacker, statusEngine, messages, 0.9);
        expect(hasStatus(attacker, 'terrified')).toBe(false);
        resolveOnHit(holder, attacker, statusEngine, messages, 0.01);
        expect(hasStatus(attacker, 'terrified')).toBe(true);
    });

    it('Run Away frightens a pinched ALLY, and never the leader', () => {
        const attacker = makeEntity({ id: 'enemy-0', speciesName: 'Machop' });
        for (const isPlayer of [false, true]) {
            const holder = makeEntity({
                id: isPlayer ? 'player' : 'ally-0',
                speciesName: 'Rattata',
                position: { x: 2, y: 1 },
                isPlayer,
                isAlly: !isPlayer,
            });
            holder.stats.ability = 'Run Away';
            holder.stats.hp = Math.floor(holder.stats.maxHp * BALANCE.runAwayHpFraction) - 1;
            const { statusEngine, messages } = makeContext([attacker, holder]);
            resolveOnHit(holder, attacker, statusEngine, messages, PINNED_RANDOM);
            // The ability is a certainty, not a roll — the only thing that
            // decides it is who is being steered.
            expect(hasStatus(holder, 'terrified'), `isPlayer=${isPlayer}`).toBe(!isPlayer);
        }
    });

    it('does nothing to an ally still above the threshold', () => {
        const attacker = makeEntity({ id: 'enemy-0', speciesName: 'Machop' });
        const holder = makeEntity({
            id: 'ally-0',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
            isAlly: true,
        });
        holder.stats.ability = 'Run Away';
        const { statusEngine, messages } = makeContext([attacker, holder]);
        resolveOnHit(holder, attacker, statusEngine, messages, PINNED_RANDOM);
        expect(hasStatus(holder, 'terrified')).toBe(false);
    });
});

describe('Muzzled', () => {
    async function tryEat(itemKey: string, muzzled: boolean): Promise<boolean> {
        const eater = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        eater.stats.hp = 1;
        if (muzzled) eater.statuses = [{ type: 'muzzled', turnsLeft: 5 } as EntityStatus];
        const { handler, context } = makeItemHarness([itemKey], eater);
        return handler.useItem(itemKey, eater, context);
    }

    it('shuts the mouth: food, berries, seeds and drinks are all refused', async () => {
        for (const key of ['apple_red', 'oran_berry', 'blast_seed', 'max_elixir']) {
            expect(await tryEat(key, false), `${key} unmuzzled`).toBe(true);
            expect(await tryEat(key, true), `${key} muzzled`).toBe(false);
        }
    });

    it('leaves everything that is not eaten alone — an orb still works', async () => {
        expect(await tryEat('escape_orb', true)).toBe(true);
    });

    it('is the third thing a mouthful of Grimy Food can leave', async () => {
        const eater = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        const { handler, context } = makeItemHarness(['grimy_food'], eater);
        // Two draws, in the order the handler spends them: the first passes
        // `grimyStatusChance`, the second indexes `pick` onto the last of the
        // three outcomes. Scripted rather than constant, because a single
        // value cannot be both under 0.3 and in the top third.
        const draws = [0.1, 0.99];
        let i = 0;
        setGameplayRng(() => draws[Math.min(i++, draws.length - 1)]);

        expect(await handler.useItem('grimy_food', eater, context)).toBe(true);
        expect(isMuzzled(eater)).toBe(true);
        // Exactly two draws — a third would mean the outcome list grew a
        // roll of its own and the seeded stream shifted under the goldens.
        expect(i).toBe(2);
    });
});

describe('Exposed', () => {
    it('only a Ghost can be exposed — everyone else is refused outright', () => {
        const ghost = makeEntity({ id: 'g', speciesName: 'Gastly' });
        const solid = makeEntity({ id: 's', speciesName: 'Machop' });
        const { statusEngine, messages } = makeContext([ghost, solid]);

        expect(statusEngine.apply(ghost, 'exposed', pushLog(messages))).toBe(true);
        expect(isExposed(ghost)).toBe(true);
        expect(statusEngine.apply(solid, 'exposed', pushLog(messages))).toBe(false);
        expect(isExposed(solid)).toBe(false);
    });

    it('is untimed, like Torment — being seen does not wear off', () => {
        const ghost = makeEntity({ id: 'g', speciesName: 'Gastly' });
        const { statusEngine, env } = makeContext([ghost]);
        statusEngine.apply(ghost, 'exposed');
        expect(getStatuses(ghost)[0].turnsLeft).toBe(-1);
        tickTimes(statusEngine, ghost, 30, env);
        expect(isExposed(ghost)).toBe(true);
    });

    it('takes the walls away and leaves the rest of being a Ghost alone', () => {
        const { engine, ghost } = makeWallEngine();
        const wall = { x: 5, y: 5 };
        const floor = { x: 6, y: 5 };
        expect(engine.isWalkableFor(ghost, wall)).toBe(true);

        ghost.statuses = [{ type: 'exposed', turnsLeft: -1 } as EntityStatus];
        expect(engine.isWalkableFor(ghost, wall)).toBe(false);
        expect(engine.isWalkableFor(ghost, floor)).toBe(true);
    });

    it('never lands on a Ghost standing INSIDE a wall — it would seal it in', () => {
        const { engine, ghost } = makeWallEngine();
        ghost.position = { x: 5, y: 5 }; // the wall tile
        expect(engine.applyStatusToEntity(ghost, 'exposed')).toBe(false);
        expect(isExposed(ghost)).toBe(false);

        ghost.position = { x: 6, y: 5 }; // back on the floor
        expect(engine.applyStatusToEntity(ghost, 'exposed')).toBe(true);
    });
});

describe('Invisible', () => {
    it('the Invisify Orb hides the whole team, leader and allies alike', async () => {
        const leader = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        const ally = makeEntity({
            id: 'ally-0',
            speciesName: 'Pikachu',
            position: { x: 2, y: 1 },
            isAlly: true,
        });
        const { handler, context } = makeItemHarness(['invisify_orb'], leader, [], 0.9, [ally]);
        expect(await handler.useItem('invisify_orb', leader, context)).toBe(true);
        expect(isInvisibleToEnemies(leader)).toBe(true);
        expect(isInvisibleToEnemies(ally)).toBe(true);
    });

    it('is a boon — the AI must not read it as a debuff', () => {
        const leader = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        const { statusEngine } = makeContext([leader]);
        statusEngine.apply(leader, 'invisible');
        expect(hasAfflictingStatus(leader)).toBe(false);
    });

    it('an enemy standing right next to it finds nothing to aim at', () => {
        const hidden = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        const hunter = makeEntity({
            id: 'enemy-0',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
            direction: 'left',
        });
        const { context } = makeContext([hidden, hunter]);

        // Seen: an adjacent foe is swung at.
        expect(EnemyAI.decide(hunter, context).type).toBe('attack');

        hidden.statuses = [{ type: 'invisible', turnsLeft: 5 } as EntityStatus];
        expect(EnemyAI.decide(hunter, context).type).not.toBe('attack');
    });
});

describe('Magnet Rise', () => {
    function floater() {
        const user = makeEntity({
            id: 'player',
            speciesName: 'Magnemite',
            isPlayer: true,
            moves: ['Magnet Rise'],
        });
        return { user, ...makeContext([user]) };
    }

    it('the move lifts its USER, off its dex volatile', () => {
        const { user, context } = floater();
        cast(user, 'Magnet Rise', context);
        expect(hasStatus(user, 'magnetRise')).toBe(true);
    });

    it('the predicate is about Ground and nothing else', () => {
        const { user, statusEngine } = floater();
        statusEngine.apply(user, 'magnetRise');
        expect(floatsOverGround(user, 'Ground')).toBe(true);
        expect(floatsOverGround(user, 'Rock')).toBe(false);
        // A typeless regular attack has no type at all and still connects.
        expect(floatsOverGround(user, undefined)).toBe(false);
    });

    it('a Ground move passes underneath for no damage', () => {
        const attacker = makeEntity({
            id: 'enemy-0',
            speciesName: 'Sandshrew',
            position: { x: 2, y: 1 },
            direction: 'left',
            moves: ['Mud-Slap'],
        });
        const target = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        const { context, statusEngine, messages } = makeContext([attacker, target]);

        const landed = cast(attacker, 'Mud-Slap', context);
        expect(landed[0].damage).toBeGreaterThan(0);

        target.stats.hp = target.stats.maxHp;
        statusEngine.apply(target, 'magnetRise');
        const floated = cast(attacker, 'Mud-Slap', context);
        expect(floated[0].damage).toBe(0);
        expect(target.stats.hp).toBe(target.stats.maxHp);
        expect(messages.join('\n')).toContain('passed harmlessly under');
    });

    it('is a boon and expires after magnetRiseTurns', () => {
        const { user, statusEngine, env } = floater();
        statusEngine.apply(user, 'magnetRise');
        expect(hasAfflictingStatus(user)).toBe(false);
        expect(getStatuses(user)[0].turnsLeft).toBe(BALANCE.magnetRiseTurns);
        tickTimes(statusEngine, user, BALANCE.magnetRiseTurns, env);
        expect(hasStatus(user, 'magnetRise')).toBe(false);
    });
});

/**
 * The two rules the ticket holds all three new states to, the way the table
 * already holds the others: a boss takes the halved, capped duration, and a
 * held item that lists the state keeps it off entirely. No shipped item
 * lists these three, so the immunity is proved by lending one to a Pecha
 * Scarf for the length of the assertion — the gate is `immuneStatuses`,
 * whoever carries it.
 */
function expectBossCapAndHeldImmunity(type: StatusType): void {
    const boss = makeEntity({ id: 'boss-0', speciesName: 'Machop', isBoss: true });
    const { statusEngine } = makeContext([boss]);
    expect(statusEngine.apply(boss, type)).toBe(true);
    const full = STATUS_META[type].duration![0];
    expect(getStatuses(boss)[0].turnsLeft).toBe(
        Math.min(Math.ceil(full / 2), BALANCE.defensiveStatusBossMaxTurns),
    );

    const held = getItemDef('pecha_scarf')!.held!;
    const before = held.immuneStatuses;
    held.immuneStatuses = [...(before ?? []), type];
    try {
        const holder = makeEntity({ id: 'h', speciesName: 'Machop', heldItem: 'pecha_scarf' });
        expect(statusEngine.apply(holder, type)).toBe(false);
        expect(hasStatus(holder, type)).toBe(false);
    } finally {
        held.immuneStatuses = before;
    }
}

describe('Whiffer (Smokescreen)', () => {
    function duel() {
        const attacker = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            isPlayer: true,
            moves: ['Tackle', 'Aerial Ace', 'Smokescreen'],
        });
        // Guts alone: Machop's other ability, No Guard, would ignore the
        // accuracy Whiffer takes off (EoS), which is not this spec's subject.
        delete attacker.stats.secondAbility;
        const target = makeEntity({ id: 'enemy-0', speciesName: 'Rattata', position: { x: 2, y: 1 } });
        return { attacker, target, ...makeContext([attacker, target]) };
    }

    it('Smokescreen lays Whiffer — and no longer lowers an accuracy stage too', () => {
        const { attacker, target, context } = duel();
        const [result] = cast(attacker, 'Smokescreen', context);
        expect(result.statusApplied).toEqual(['whiffer']);
        expect(hasStatus(target, 'whiffer')).toBe(true);
        // The dex's `boosts: { accuracy: -1 }` is the move it REPLACED.
        expect(target.stats.statStages.accuracy).toBe(10);
        expect(isMoveImplemented('Smokescreen')).toBe(true);
    });

    it('takes accuracy stages off the holder at the roll, never out of statStages', () => {
        const { attacker } = duel();
        attacker.statuses = [{ type: 'whiffer', turnsLeft: 5 } as EntityStatus];
        expect(statusAccuracyStages(attacker)).toBe(STATUS_META.whiffer.accuracyStages);
        expect(statusAccuracyStages(attacker)).toBeLessThan(0);
        expect(attacker.stats.statStages.accuracy).toBe(10);
    });

    it('a roll that lands unafflicted misses under it — move and regular attack alike', () => {
        // PINNED_RANDOM is 0.5: a 100-accuracy Tackle lands, and the same
        // roll against a quarter of that does not.
        for (const moveName of ['Tackle', undefined]) {
            const { attacker, target, context } = duel();
            expect(CombatResolver.resolve(attacker, { type: 'attack', moveName }, context)[0].hit)
                .toBe(true);

            target.stats.hp = target.stats.maxHp;
            attacker.statuses = [{ type: 'whiffer', turnsLeft: 5 } as EntityStatus];
            const [whiffed] = CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
            expect(whiffed.hit, String(moveName)).toBe(false);
            expect(target.stats.hp).toBe(target.stats.maxHp);
        }
    });

    it('leaves a sure-hit move sure, as a Sand Attack stage would', () => {
        const { attacker, context } = duel();
        attacker.statuses = [{ type: 'whiffer', turnsLeft: 5 } as EntityStatus];
        expect(cast(attacker, 'Aerial Ace', context)[0].hit).toBe(true);
    });

    it('expires on its table duration', () => {
        const { target, statusEngine, env } = duel();
        statusEngine.apply(target, 'whiffer');
        const turns = STATUS_META.whiffer.duration![0];
        expect(getStatuses(target)[0].turnsLeft).toBe(turns);
        tickTimes(statusEngine, target, turns - 1, env);
        expect(hasStatus(target, 'whiffer')).toBe(true);
        tickTimes(statusEngine, target, 1, env);
        expect(hasStatus(target, 'whiffer')).toBe(false);
    });

    it('is capped on bosses and kept off by a held immunity', () => {
        expectBossCapAndHeldImmunity('whiffer');
    });
});

describe('Sleepless (Uproar, Worry Seed)', () => {
    it('Worry Seed lays it on the foe it reaches, at range', () => {
        const caster = makeEntity({
            id: 'enemy-0',
            speciesName: 'Oddish',
            position: { x: 4, y: 1 },
            direction: 'left',
            moves: ['Worry Seed'],
        });
        const target = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        const { context } = makeContext([caster, target]);
        expect(isMoveImplemented('Worry Seed')).toBe(true);
        cast(caster, 'Worry Seed', context);
        expect(isSleepless(target)).toBe(true);
        // The dex's ability swap is not what EoS does, and did not happen.
        expect(target.stats.ability).not.toBe('Insomnia');
    });

    it('Worry Seed does not affect Truant, per its own description', () => {
        const caster = makeEntity({
            id: 'enemy-0',
            speciesName: 'Oddish',
            position: { x: 2, y: 1 },
            direction: 'left',
            moves: ['Worry Seed'],
        });
        const target = makeEntity({ id: 'player', speciesName: 'Slakoth', isPlayer: true });
        target.stats.ability = 'Truant';
        const { context, messages } = makeContext([caster, target]);
        cast(caster, 'Worry Seed', context);
        expect(isSleepless(target)).toBe(false);
        expect(messages.join('\n')).toContain('unaffected');
    });

    it('Uproar is a status move: no damage, and the user and its room team stay awake', () => {
        expect(getPMDMove('Uproar').category).toBe('Status');
        const user = makeEntity({ id: 'player', speciesName: 'Whismur', isPlayer: true });
        const ally = makeEntity({
            id: 'ally-0',
            speciesName: 'Pikachu',
            position: { x: 2, y: 1 },
            isAlly: true,
        });
        const foe = makeEntity({ id: 'enemy-0', speciesName: 'Rattata', position: { x: 3, y: 1 } });
        const { context, statusEngine, messages } = makeContext([user, ally, foe]);
        const roomed: TurnEngineContext = { ...context, getRoomIndex: specRooms(1) };
        statusEngine.apply(ally, 'sleep');

        const results = cast(user, 'Uproar', roomed);
        // It used to be a 90-power attack aimed at its own party.
        expect(results.every(r => r.damage === 0)).toBe(true);
        expect(user.stats.hp).toBe(user.stats.maxHp);
        expect(ally.stats.hp).toBe(ally.stats.maxHp);
        expect(isSleepless(user)).toBe(true);
        expect(isSleepless(ally)).toBe(true);
        expect(isSleepless(foe)).toBe(false);
        // "It also awakens sleeping team members."
        expect(isAsleep(ally)).toBe(false);
        expect(messages.join('\n')).toContain("can't get back to sleep");
    });

    it('shuts out every sleep and the drowsiness that leads to one', () => {
        const mon = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        const { statusEngine } = makeContext([mon]);
        statusEngine.apply(mon, 'sleepless');
        expect([...SLEEPLESS_BLOCKS].sort()).toEqual(['napping', 'nightmare', 'sleep', 'yawn']);
        for (const type of SLEEPLESS_BLOCKS) {
            expect(statusEngine.apply(mon, type), type).toBe(false);
        }
        expect(isAsleep(mon)).toBe(false);
        // Anything else still lands — it is a sleep slot, not a Safeguard.
        expect(statusEngine.apply(mon, 'burn')).toBe(true);
    });

    it('laid on a sleeper, it WAKES it — the one sleep slot is overwritten', () => {
        for (const slept of SLEEPLESS_BLOCKS) {
            const mon = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
            const { statusEngine } = makeContext([mon]);
            expect(statusEngine.apply(mon, slept), slept).toBe(true);
            expect(statusEngine.apply(mon, 'sleepless'), slept).toBe(true);
            expect(hasStatus(mon, slept), slept).toBe(false);
            expect(getStatuses(mon).map(s => s.type)).toEqual(['sleepless']);
        }
    });

    it('a nap it ends pays nothing, like a nap ended by a hit', () => {
        const mon = makeEntity({ id: 'player', speciesName: 'Snorlax', isPlayer: true });
        mon.stats.hp = 1;
        const { statusEngine, env } = makeContext([mon]);
        statusEngine.apply(mon, 'napping');
        statusEngine.apply(mon, 'sleepless');
        tickTimes(statusEngine, mon, BALANCE.nappingTurns, env);
        expect(mon.stats.hp).toBe(1);
    });

    it('expires on its table duration, and sleep can land again after', () => {
        const mon = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        const { statusEngine, env } = makeContext([mon]);
        statusEngine.apply(mon, 'sleepless');
        const turns = STATUS_META.sleepless.duration![0];
        expect(getStatuses(mon)[0].turnsLeft).toBe(turns);
        tickTimes(statusEngine, mon, turns, env);
        expect(isSleepless(mon)).toBe(false);
        expect(statusEngine.apply(mon, 'sleep')).toBe(true);
    });

    it('is capped on bosses and kept off by a held immunity', () => {
        expectBossCapAndHeldImmunity('sleepless');
    });

    it('the enemy AI never casts Uproar — it would keep its own team awake', () => {
        const foe = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 2, y: 3 },
            isPlayer: true,
        });
        const shouter = makeEntity({
            id: 'enemy-0',
            speciesName: 'Whismur',
            position: { x: 3, y: 3 },
            direction: 'left',
            moves: ['Uproar', 'Pound'],
        });
        const { context } = makeContext([shouter, foe]);
        for (let i = 0; i < 5; i++) {
            expect(EnemyAI.decide(shouter, context).moveName).not.toBe('Uproar');
        }
    });
});

describe('Embargo', () => {
    it('the move lays it, off its dex volatile', () => {
        const caster = makeEntity({
            id: 'enemy-0',
            speciesName: 'Sneasel',
            position: { x: 2, y: 1 },
            direction: 'left',
            moves: ['Embargo'],
        });
        const target = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        const { context } = makeContext([caster, target]);
        expect(isMoveImplemented('Embargo')).toBe(true);
        cast(caster, 'Embargo', context);
        expect(isEmbargoed(target)).toBe(true);
    });

    it('refuses every use — food and orb alike — without spending the item', async () => {
        for (const key of ['apple_red', 'escape_orb']) {
            const user = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
            user.statuses = [{ type: 'embargo', turnsLeft: 5 } as EntityStatus];
            const { handler, context, messages, inventory } = makeItemHarness([key], user);
            expect(await handler.useItem(key, user, context), key).toBe(false);
            expect(inventory[0].count, key).toBe(3);
            expect(messages.join('\n')).toContain('under an Embargo');
        }
    });

    it('refuses a throw too — a hurled seed is still an item used', async () => {
        const user = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        user.statuses = [{ type: 'embargo', turnsLeft: 5 } as EntityStatus];
        const { handler, context, messages, inventory } = makeItemHarness(['blast_seed'], user);
        expect(await handler.throwItem('blast_seed', user, context)).toBe(false);
        expect(inventory[0].count).toBe(3);
        expect(messages.join('\n')).toContain('under an Embargo');
    });

    it('leaves an unembargoed Pokémon alone — the same item still works', async () => {
        const user = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        user.stats.hp = 1;
        const { handler, context } = makeItemHarness(['oran_berry'], user);
        expect(await handler.useItem('oran_berry', user, context)).toBe(true);
    });

    it('expires on its table duration', () => {
        const mon = makeEntity({ id: 'player', speciesName: 'Machop', isPlayer: true });
        const { statusEngine, env } = makeContext([mon]);
        statusEngine.apply(mon, 'embargo');
        const turns = STATUS_META.embargo.duration![0];
        expect(getStatuses(mon)[0].turnsLeft).toBe(turns);
        tickTimes(statusEngine, mon, turns, env);
        expect(isEmbargoed(mon)).toBe(false);
    });

    it('is capped on bosses and kept off by a held immunity', () => {
        expectBossCapAndHeldImmunity('embargo');
    });
});

// ─── harnesses ───

/**
 * Run the defender's on-hit ability reactions with a pinned roll. The rng is
 * an argument rather than the ambient one so a 12% chance can be tested from
 * both sides in one spec without the draw deciding the outcome.
 */
// Goes through the module the engine itself calls, so this exercises the
// real switch rather than a copy of its rules.
function resolveOnHit(
    defender: DungeonEntity,
    attacker: DungeonEntity,
    statusEngine: StatusEngine,
    messages: string[],
    roll: number,
): void {
    resolveDefenderOnHit(attacker, defender, null, 5, {
        rng: () => roll,
        applyStatus: (entity, status, source) =>
            statusEngine.apply(entity, status, pushLog(messages), source),
        dealRecoil: () => undefined,
        addMessage: pushLog(messages),
    });
}

/** An ItemUseHandler over a bag, with a real StatusEngine behind it. */
function makeItemHarness(
    itemKeys: string[],
    entity: DungeonEntity,
    enemies: DungeonEntity[] = [],
    rng = 0.9,
    allies: DungeonEntity[] = [],
) {
    const inventory = itemKeys.map(itemKey => ({ itemKey, count: 3 }));
    const store = {
        inventory: () => inventory,
        removeFromInventory: (key: string) => {
            const entry = inventory.find(i => i.itemKey === key);
            if (entry) entry.count -= 1;
        },
        restoreBelly: () => undefined,
        setEndReason: () => undefined,
        terrainData: () => [[1, 1], [1, 1]],
        markExplored: () => undefined,
    } as unknown as DungeonTurnStore;
    // A Max Elixir is a DRINK, which is the fourth eaten category, so the
    // harness needs a PP tracker for it to succeed unmuzzled — otherwise
    // "refused" and "had nothing to restore" look the same.
    const ppTracker = {
        getMoveSlotsForEntity: () => [{ name: 'Tackle', currentPp: 1, maxPp: 30 }],
        restorePP: () => undefined,
        restoreAllPP: () => undefined,
        addMove: () => undefined,
    } as unknown as ConstructorParameters<typeof ItemUseHandler>[1];
    const statusEngine = new StatusEngine(() => rng);
    const handler = new ItemUseHandler(store, ppTracker, statusEngine);
    const messages: string[] = [];
    const context = {
        getEntityAt: (pos: { x: number; y: number }) =>
            [...enemies, ...allies].find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllEnemies: () => enemies,
        getAllAllies: () => allies,
        applyStatusToEntity: (target: DungeonEntity, status: EntityStatus['type']) =>
            statusEngine.apply(target, status, pushLog(messages)),
    } as unknown as TurnEngineContext;
    return { handler, context, messages, statusEngine, inventory };
}

/** Drive the engine's world-phase sleep auras once. */
function tickAuras(engine: TurnEngine): void {
    (engine as never as { applySleepAuras(): void }).applySleepAuras();
}

/**
 * A TurnEngine holding a Bad Dreams carrier and a body next to it. The aura
 * runs in the world phase over everyone on the floor, so the grid is the
 * whole setup — nothing about it is a stub of the rule under test.
 */
function makeAuraEngine() {
    const messages: string[] = [];
    const store = {
        inventory: () => [],
        addMessage: pushLog(messages),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
        turnNumber: () => 1,
    };
    const grid = new EntityGrid();
    const sleeper = makeEntity({
        id: 'player',
        speciesName: 'Machop',
        position: { x: 1, y: 1 },
        isPlayer: true,
    });
    const holder = makeEntity({
        id: 'enemy-0',
        speciesName: 'Darkrai',
        position: { x: 2, y: 1 },
    });
    holder.stats.ability = 'Bad Dreams';
    grid.add(sleeper);
    grid.add(holder);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 2 }) } as never,
        sleeper as never,
        { getTileStateAt: () => null } as never,
    );
    // `everyoneOnFloor` reads the engine's own enemy roster, not the grid.
    engine.setEnemies([holder]);
    return { engine, holder, sleeper, messages };
}

/**
 * A TurnEngine over a floor with ONE wall tile at (5,5), which is what the
 * Exposed rule is actually about — `isWalkableFor` is the gate, and it needs
 * a real tile to answer over.
 */
function makeWallEngine(floor: { darkness?: string; lit?: boolean } = {}) {
    const messages: string[] = [];
    const store = {
        inventory: () => [],
        addMessage: pushLog(messages),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
        turnNumber: () => 1,
        floorDarkness: () => floor.darkness ?? 'none',
        floorLit: () => floor.lit ?? false,
        terrainData: () => Array.from({ length: 9 }, () => new Array(9).fill(2)),
    };
    const grid = new EntityGrid();
    const ghost = makeEntity({
        id: 'player',
        speciesName: 'Gastly',
        position: { x: 6, y: 5 },
        isPlayer: true,
    });
    grid.add(ghost);
    const engine = new TurnEngine(
        store as never,
        grid,
        {
            getTileAt: (x: number, y: number) => ({ type: x === 5 && y === 5 ? 0 : 2 }),
        } as never,
        ghost as never,
        { getTileStateAt: () => null } as never,
    );
    return { engine, ghost, messages };
}
