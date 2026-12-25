import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import { StatusEngine, getStatuses, hasStatus, statusRefused, type StatusTickEnv } from './status-engine';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    EOS_TRAPS,
    NON_EOS_TRAP_MOVE_IDS,
    getMoveMechanics,
    pmdGenerations,
} from '../../../../shared/lib/pokemon-data';
import { PMD_MOVE_DATA } from '../../../../shared/lib/pokemon-data/pmd-move-data.generated';
import { setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Trapping (doc 83 §3.9, parent #5461): Bind, Wrap and the binding family
 * as Explorers of Sky lays them, and no chained lock.
 *
 * EoS's facts are the ROM's (pret's decompilation of the move handlers and
 * `TryInflict…Status`, with pmdsky-debug's names; `move-rules/trapping.ts`
 * cites each): Bind, Clamp, Fire Spin, Whirlpool, Sand Tomb and Magma Storm
 * constrict at `WHIRLPOOL_CONSTRICTION_CHANCE`, 10%, for 3 to 5 turns; Wrap
 * always wraps, for 2 to 4; Mean Look, Block and Spider Web always lay a
 * Shadow Hold, for 2 to 4. A move EoS never had binds at doc 83 §4.1's
 * status cap.
 *
 * The chain: EoS never lays a hold over one that still holds, but nothing in
 * it refuses a body that was JUST freed, so a sure trap (Wrap, Mean Look)
 * from a user that acts before its target lands again before the target
 * ever moves. Doc 83 §5.1's guard closes that: a freed body cannot be held
 * again until it starts a turn of its own (`RECOVERY_GUARDS`, the same
 * guard sleep and paralysis use, cleared by `StatusEngine.canAct`).
 *
 * The strikes are the real `CombatResolver.resolve` with the gameplay RNG
 * pinned and a real `StatusEngine` behind `applyStatusToEntity`. Pinned at
 * `r`, every combat draw is `r`: the strike hits when `r` is under the
 * move's accuracy, and the trap lands when `r` is under its chance. The
 * status engine has its own pinned stream, which only the hold's length
 * reads (0 is the shortest, just under 1 the longest).
 */

const EPSILON = 0.001;
const SHORTEST = 0;
const LONGEST = 0.999;

function body(id: string, species: string, x: number, flags: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, 20);
    // No ability unless a test gives one: Serene Grace or a contact
    // reaction would move the draws this spec is about. Both slots: a body
    // has its species' second ability too (Explorers of Sky).
    stats.ability = undefined;
    delete stats.secondAbility;
    stats.maxHp = stats.hp = 999;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: 'right',
        stats,
        statuses: [],
        moves: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

function board(durationRoll = SHORTEST, target = body('target', 'Rattata', 2)) {
    const attacker = body('attacker', 'Ekans', 1, { isPlayer: true });
    const entities = [attacker, target];
    const engine = new StatusEngine(() => durationRoll);
    engine.getFloorBodies = () => entities;
    const messages: string[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getEntitiesById: id => entities.find(e => e.id === id),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (who, status, source, data, options) =>
            engine.apply(who, status, pushLog(messages), source, data, options),
    };
    // What the world tick asks of the board: where the binder is.
    const tickEnv: StatusTickEnv = { getEntitiesById: id => entities.find(e => e.id === id) };
    return { attacker, target, engine, context, tickEnv, messages };
}

/** One use of `moveName` with every combat draw pinned at `r`. */
function strike(moveName: string, r: number, env = board()) {
    setGameplayRng(() => r);
    CombatResolver.resolve(env.attacker, { type: 'attack', moveName }, env.context);
    return env;
}

/** The state a move's hold is: Wrap's own, or a plain hold. */
const holdOf = (moveName: string) => (moveName === 'Wrap' ? 'wrapped' : 'immobilized');

/** The target's hold after one use, or `undefined` when none landed. */
function holdAfter(moveName: string, r: number, durationRoll = SHORTEST) {
    const { target } = strike(moveName, r, board(durationRoll));
    return getStatuses(target).find(s => s.type === holdOf(moveName));
}

/** How many combat draws one use of `moveName` makes, every one at `r`. */
function drawsFor(moveName: string, r: number): number {
    const env = board();
    let draws = 0;
    setGameplayRng(() => {
        draws++;
        return r;
    });
    CombatResolver.resolve(env.attacker, { type: 'attack', moveName }, env.context);
    return draws;
}

/** Every dex move whose top-level volatile is the trap, by id. */
function dexTrapMoves(): string[] {
    const found: string[] = [];
    for (const move of pmdGenerations.get(9).moves) {
        if (move.volatileStatus === 'partiallytrapped') found.push(move.id);
    }
    return found.sort();
}

const CONSTRICTORS = ['bind', 'clamp', 'firespin', 'whirlpool', 'sandtomb', 'magmastorm'];

describe('trapping moves: the table', () => {
    it("gives every dex trap EoS has EoS's hold, and every other one doc 83's rule", () => {
        const dex = dexTrapMoves();
        expect(dex.length).toBeGreaterThan(0);
        for (const id of dex) {
            if (id in PMD_MOVE_DATA) expect(Object.keys(EOS_TRAPS), id).toContain(id);
            else expect(NON_EOS_TRAP_MOVE_IDS, id).toContain(id);
        }
        // The EoS table only holds EoS moves, and the rule only the others.
        for (const id of Object.keys(EOS_TRAPS)) expect(PMD_MOVE_DATA, id).toHaveProperty(id);
        for (const id of NON_EOS_TRAP_MOVE_IDS) expect(PMD_MOVE_DATA, id).not.toHaveProperty(id);
    });

    it('constricts at 10% for 3 to 5 turns: Bind, Clamp, Fire Spin, Whirlpool, Sand Tomb, Magma Storm', () => {
        for (const id of CONSTRICTORS) {
            const m = getMoveMechanics(id);
            expect(m.trap, id).toEqual({ kind: 'bind', chance: 0.1, turns: [3, 5] });
            expect(m.sources.trap, id).toBe('eos');
            expect(m.categories, id).toContain('trapping');
        }
    });

    it('wraps every time for 2 to 4, and Mean Look, Block and Spider Web hold every time for 2 to 4', () => {
        expect(getMoveMechanics('wrap').trap).toEqual({ kind: 'wrap', chance: 1, turns: [2, 4] });
        for (const id of ['meanlook', 'block', 'spiderweb']) {
            expect(getMoveMechanics(id).trap, id).toEqual({ kind: 'hold', chance: 1, turns: [2, 4] });
            expect(getMoveMechanics(id).sources.trap, id).toBe('eos');
        }
    });

    it('keeps the dex accuracy: none is a sure hit in EoS, and its bars are not imported', () => {
        const accuracy = (id: string) => getMoveMechanics(id).accuracy;
        for (const id of ['bind', 'clamp', 'firespin', 'whirlpool', 'sandtomb']) expect(accuracy(id), id).toBe(85);
        expect(accuracy('wrap')).toBe(90);
        expect(accuracy('magmastorm')).toBe(75);
        for (const id of ['meanlook', 'block', 'spiderweb']) expect(accuracy(id), id).toBe(100);
    });

    it("holds a non-EoS damaging trap to doc 83's status cap, in EoS's shapes", () => {
        const cap = BALANCE.nonEosStatusChanceCap;
        expect(cap).toBe(0.3);
        for (const id of ['infestation', 'snaptrap', 'thundercage']) {
            expect(getMoveMechanics(id).trap, id).toEqual({ kind: 'bind', chance: cap, turns: [3, 5] });
            expect(getMoveMechanics(id).sources.trap, id).toBe('rule');
        }
        // Spirit Shackle and Anchor Shot: the dex's trap is an `onHit`, read
        // out by hand, and it is a "cannot escape", so a Shadow Hold.
        for (const id of ['spiritshackle', 'anchorshot']) {
            expect(getMoveMechanics(id).trap, id).toEqual({ kind: 'hold', chance: cap, turns: [2, 4] });
            expect(getMoveMechanics(id).categories, id).toContain('trapping');
        }
        // Fairy Lock is a status move: its hold is the whole move.
        expect(getMoveMechanics('fairylock').trap).toEqual({ kind: 'hold', chance: 1, turns: [2, 4] });
    });

    it('lays no trap from a move that has none', () => {
        expect(getMoveMechanics('tackle').trap).toBeNull();
        expect(getMoveMechanics('tackle').sources.trap).toBe('dex');
    });
});

describe('trapping moves: real strikes', () => {
    it("Bind constricts just under EoS's 10% and not just over it, remembering its binder", () => {
        const held = holdAfter('Bind', 0.1 - EPSILON);
        expect(held?.data?.sourceId).toBe('attacker');
        expect(holdAfter('Bind', 0.1 + EPSILON)).toBeUndefined();
    });

    it('Fire Spin, Whirlpool and Sand Tomb roll the same 10%', () => {
        for (const move of ['Fire Spin', 'Whirlpool', 'Sand Tomb']) {
            expect(holdAfter(move, 0.1 - EPSILON), move).toBeDefined();
            expect(holdAfter(move, 0.1 + EPSILON), move).toBeUndefined();
        }
    });

    it('a constriction lasts 3 to 5 turns, a wrap and a Shadow Hold 2 to 4', () => {
        expect(holdAfter('Bind', SHORTEST, SHORTEST)?.turnsLeft).toBe(3);
        expect(holdAfter('Bind', SHORTEST, LONGEST)?.turnsLeft).toBe(5);
        expect(holdAfter('Wrap', SHORTEST, SHORTEST)?.turnsLeft).toBe(2);
        expect(holdAfter('Wrap', SHORTEST, LONGEST)?.turnsLeft).toBe(4);
        expect(holdAfter('Mean Look', SHORTEST, SHORTEST)?.turnsLeft).toBe(2);
        expect(holdAfter('Mean Look', SHORTEST, LONGEST)?.turnsLeft).toBe(4);
    });

    it('Wrap wraps whenever it lands, and its accuracy is the one number it draws', () => {
        // Just under Wrap's 90 accuracy, far over every trap chance.
        expect(holdAfter('Wrap', 0.85)?.data?.sourceId).toBe('attacker');
        // No damage, so no critical hit and no variance; a sure trap draws
        // nothing for its chance, as Mean Look's does not.
        expect(drawsFor('Wrap', 0.05)).toBe(1);
        expect(drawsFor('Mean Look', 0.05)).toBe(1);
    });

    it("Mean Look's Shadow Hold has no author, so nobody squeezes it", () => {
        const held = holdAfter('Mean Look', 0.5);
        expect(held).toBeDefined();
        expect(held?.data?.sourceId).toBeUndefined();
    });

    it('a non-EoS trap binds just under the cap and not just over it', () => {
        const cap = BALANCE.nonEosStatusChanceCap;
        expect(holdAfter('Infestation', cap - EPSILON)?.data?.sourceId).toBe('attacker');
        expect(holdAfter('Infestation', cap + EPSILON)).toBeUndefined();
        // Anchor Shot's is a Shadow Hold: no binder. (Spirit Shackle's is
        // the same row, but it is a Ghost move and the target a Normal type.)
        const anchored = holdAfter('Anchor Shot', cap - EPSILON);
        expect(anchored).toBeDefined();
        expect(anchored?.data?.sourceId).toBeUndefined();
        expect(holdAfter('Anchor Shot', cap + EPSILON)).toBeUndefined();
    });

    it('Serene Grace doubles the 10%', () => {
        const env = board();
        env.attacker.stats.ability = 'Serene Grace';
        strike('Bind', 0.15, env);
        expect(hasStatus(env.target, 'immobilized')).toBe(true);
    });
});

describe('trapping moves: no chained lock', () => {
    /**
     * A user that acts before its target (the leader binding an enemy: the
     * player phase runs first) uses `moveName` every round, every combat draw
     * at `r`; then the target's own turn starts (`canAct`, which is what
     * spends a recovery guard), and the round ends with the world tick.
     * Returns, per round, whether the target was held when its turn came.
     */
    function heldAtTargetTurn(moveName: string, r: number, rounds: number): boolean[] {
        const env = board(LONGEST);
        const held: boolean[] = [];
        for (let round = 0; round < rounds; round++) {
            // Wrap holds its own user too, which then has no turn to use it on.
            if (env.engine.canAct(env.attacker)) strike(moveName, r, env);
            held.push(hasStatus(env.target, holdOf(moveName)));
            env.engine.canAct(env.target);
            env.engine.tick(env.attacker, pushLog(env.messages), env.tickEnv);
            env.engine.tick(env.target, pushLog(env.messages), env.tickEnv);
        }
        return held;
    }

    function longestRun(held: readonly boolean[]): number {
        let longest = 0;
        let run = 0;
        for (const h of held) {
            run = h ? run + 1 : 0;
            longest = Math.max(longest, run);
        }
        return longest;
    }

    it('a Wrap every round never keeps its target held: it is free a turn after each wrap ends', () => {
        const held = heldAtTargetTurn('Wrap', 0.5, 30);
        // Wrap's longest hold is 4 turns; then the guard frees the target.
        expect(longestRun(held)).toBe(4);
        expect(held.slice(0, 6)).toEqual([true, true, true, true, false, true]);
        expect(held.filter(h => !h).length).toBe(6);
    });

    it('a Bind that always lands (pinned under its 10%) is held to 5 turns at a time', () => {
        const held = heldAtTargetTurn('Bind', 0.05, 30);
        expect(longestRun(held)).toBe(5);
        expect(held.slice(0, 7)).toEqual([true, true, true, true, true, false, true]);
    });

    it('Mean Look every round is held to 4 turns at a time', () => {
        const held = heldAtTargetTurn('Mean Look', 0.5, 30);
        expect(longestRun(held)).toBe(4);
        expect(held).toContain(false);
    });

    it('refuses the re-lay out loud, from any source, until the freed body has had a turn', () => {
        const env = board(SHORTEST);
        strike('Wrap', 0.5, env);
        // Two ticks run out a 2-turn wrap.
        env.engine.tick(env.target, undefined, env.tickEnv);
        env.engine.tick(env.target, undefined, env.tickEnv);
        expect(hasStatus(env.target, 'wrapped')).toBe(false);
        // The partner AI reads the same refusal (`statusRefused`).
        expect(statusRefused(env.target, 'wrapped')).toBe(true);
        expect(statusRefused(env.target, 'immobilized')).toBe(true);
        // A sourceless hold (Arena Trap's) is refused too.
        expect(env.engine.apply(env.target, 'immobilized')).toBe(false);
        env.messages.length = 0;
        strike('Wrap', 0.5, env);
        expect(hasStatus(env.target, 'wrapped')).toBe(false);
        expect(hasStatus(env.attacker, 'wrapping')).toBe(false);
        expect(env.messages.join('\n')).toMatch(/unaffected/i);
        // The target's own turn spends the guard; after it, a wrap lands again.
        env.engine.canAct(env.target);
        expect(statusRefused(env.target, 'wrapped')).toBe(false);
        strike('Wrap', 0.5, env);
        expect(hasStatus(env.target, 'wrapped')).toBe(true);
    });

    it('frees the body the same way when the binder walks off, and a new floor clears the guard', () => {
        const env = board(LONGEST);
        strike('Wrap', 0.5, env);
        env.attacker.position = { x: 5, y: 5 };
        env.engine.tick(env.target, undefined, env.tickEnv);
        expect(hasStatus(env.target, 'wrapped')).toBe(false);
        expect(hasStatus(env.attacker, 'wrapping')).toBe(false);
        expect(statusRefused(env.target, 'immobilized')).toBe(true);
        env.engine.clearAll(env.target);
        expect(statusRefused(env.target, 'immobilized')).toBe(false);
    });

    it('never lays a hold over one that still holds (EoS: "already" held), so the length is not refreshed', () => {
        const env = board(SHORTEST);
        strike('Wrap', 0.5, env);
        env.engine.tick(env.target, undefined, env.tickEnv);
        strike('Wrap', 0.5, env);
        expect(getStatuses(env.target).filter(s => s.type === 'wrapped')).toEqual([
            expect.objectContaining({ turnsLeft: 1 }),
        ]);
    });
});
