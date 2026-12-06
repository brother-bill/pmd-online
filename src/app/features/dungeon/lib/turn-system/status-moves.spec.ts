import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import { STATUS_META, StatusEngine, hasStatus } from './status-engine';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    EOS_STATUS_MOVE_ACCURACY,
    EOS_STATUS_PERCENT,
    EOS_STATUS_UNSOURCED,
    getMoveMechanics,
    getPMDMove,
    pmdGenerations,
} from '../../../../shared/lib/pokemon-data';
import { PMD_MOVE_DATA } from '../../../../shared/lib/pokemon-data/pmd-move-data.generated';
import { mapDexStatus } from '../../../../shared/lib/pokemon-data/move-rules/dex-status';
import type { StatusType } from '../../../../shared/types/status';
import { setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Status moves and status side effects at Explorers of Sky's numbers, and no
 * sleep or paralysis lock (#5461's status category ticket, doc 83 §3.11,
 * §4.1 and §5.1).
 *
 * The strikes are the real `CombatResolver.resolve` with the gameplay RNG
 * pinned (the `cringe-moves.spec.ts` pattern) and a real `StatusEngine`
 * behind `applyStatusToEntity`, whose own RNG is pinned separately. Pinned at
 * `r`, every gameplay draw is `r`: the strike hits when `r` is under its
 * accuracy, is critical under the critical rate (0.12), and each secondary
 * lands when `r` is under its chance. Each pin sits a hair either side of
 * one number and clear of the critical rate, so only that verdict moves.
 *
 * Where the numbers come from:
 *  - a status move's accuracy is Bulbapedia's Mystery Dungeon table, the
 *    Explorers row (`EOS_STATUS_MOVE_ACCURACY`);
 *  - a damaging move's status chance is the ROM constant pmdsky-debug names
 *    (`EOS_STATUS_PERCENT`), and a move EoS never had is held to
 *    `BALANCE.nonEosStatusChanceCap` (doc 83 §4.1);
 *  - durations are Bulbapedia's status pages for the Explorers games.
 *
 * The chain guard is doc 83 §5.1's, because Explorers of Sky has none to
 * follow: Bulbapedia's Sleep and Paralysis pages describe no immunity after
 * waking in the Explorers games, and pmdsky-debug names no re-sleep check
 * among the move handlers (`DoMoveSleep` in `overlay29/move_effects.yml`).
 * In EoS a Pokémon woken on one turn could be put straight back to sleep
 * before it acted. Here it always gets a turn first.
 */

const EPSILON = 0.001;

function body(id: string, species: string, x: number, flags: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, 20);
    // No ability: Serene Grace, Shield Dust, Insomnia or Static would move
    // the verdict this spec is about.
    stats.ability = undefined;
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

/** A one-row room, x 0 to 6: the attacker at 1, `targets` after it. */
function board(targets: DungeonEntity[], engineRoll = 0.5) {
    const attacker = body('attacker', 'Meowth', 1, { isPlayer: true });
    const entities = [attacker, ...targets];
    const engine = new StatusEngine(() => engineRoll);
    const messages: string[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: pos => pos.y === 1 && pos.x >= 0 && pos.x <= 6,
        getRoomIndex: () => 1,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getEntitiesById: id => entities.find(e => e.id === id),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (who, status, source, data) =>
            engine.apply(who, status, pushLog(messages), source, data),
    };
    return { attacker, engine, context, messages };
}

/** One use with every gameplay draw pinned at `r`: did it hit, and what is the target left with. */
function strike(moveName: string, r: number, target = body('target', 'Rattata', 2), engineRoll = 0.5) {
    const { attacker, context } = board([target], engineRoll);
    setGameplayRng(() => r);
    const [result] = CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
    return { hit: result?.hit === true, target };
}

describe('status moves: EoS accuracy', () => {
    it('gives each status move of the ticket its Explorers accuracy, not mainline’s', () => {
        const expected: Record<string, number> = {
            Spore: 88,
            'Sleep Powder': 80,
            Hypnosis: 88,
            Sing: 87,
            'Lovely Kiss': 88,
            'Grass Whistle': 88,
            'Thunder Wave': 65,
            'Stun Spore': 88,
            Toxic: 88,
            'Will-O-Wisp': 100,
            'Confuse Ray': 100,
            Supersonic: 100,
            Swagger: 100,
            Attract: 75,
        };
        for (const [name, accuracy] of Object.entries(expected)) {
            expect(getPMDMove(name).accuracy, name).toBe(accuracy);
            expect(getMoveMechanics(name).sources.accuracy, name).toBe('eos');
        }
    });

    it('holds the table to EoS status moves with no generated sure hit', () => {
        for (const id of Object.keys(EOS_STATUS_MOVE_ACCURACY)) {
            expect(PMD_MOVE_DATA[id], id).toBeDefined();
            expect(PMD_MOVE_DATA[id]?.pmdAccuracy, id).toBeUndefined();
            expect(pmdGenerations.get(9).moves.get(id)?.category, id).toBe('Status');
        }
    });

    it("lands Thunder Wave just under EoS's 65% and misses just over it (mainline's 90 would hit)", () => {
        const under = strike('Thunder Wave', 0.65 - EPSILON);
        expect(under.hit).toBe(true);
        expect(hasStatus(under.target, 'paralysis')).toBe(true);
        const over = strike('Thunder Wave', 0.65 + EPSILON);
        expect(over.hit).toBe(false);
        expect(hasStatus(over.target, 'paralysis')).toBe(false);
    });

    it("lands Swagger at a roll mainline's 85% would miss", () => {
        const { hit, target } = strike('Swagger', 0.9);
        expect(hit).toBe(true);
        expect(hasStatus(target, 'confusion')).toBe(true);
    });
});

describe('status side effects: EoS chances and the non-EoS cap', () => {
    it('gives every EoS move with a dex status secondary an EoS chance, or names why not', () => {
        const missing: string[] = [];
        for (const move of pmdGenerations.get(9).moves) {
            if (move.category === 'Status' || !(move.id in PMD_MOVE_DATA)) continue;
            for (const secondary of move.secondaries ?? []) {
                const lays = secondary.status ?? secondary.volatileStatus;
                const status = lays ? mapDexStatus(String(lays)) : null;
                if (!status || status === 'cringe' || status === 'immobilized') continue;
                const own = EOS_STATUS_PERCENT[move.id]?.[status];
                if (own === undefined && !EOS_STATUS_UNSOURCED.includes(move.id)) missing.push(move.id);
                const effect = getMoveMechanics(move.id).effects.find(e => e.lays === status);
                if (own !== undefined) expect(effect?.chance, move.id).toBeCloseTo(own / 100);
            }
        }
        expect(missing).toEqual([]);
    });

    it("paralyzes with Thunderbolt just under EoS's 15% and not just over it (the dex says 10%)", () => {
        expect(hasStatus(strike('Thunderbolt', 0.15 - EPSILON).target, 'paralysis')).toBe(true);
        expect(hasStatus(strike('Thunderbolt', 0.15 + EPSILON).target, 'paralysis')).toBe(false);
    });

    it("freezes with Ice Beam just under EoS's 15%", () => {
        expect(hasStatus(strike('Ice Beam', 0.15 - EPSILON).target, 'freeze')).toBe(true);
        expect(hasStatus(strike('Ice Beam', 0.15 + EPSILON).target, 'freeze')).toBe(false);
    });

    it('holds Nuzzle’s 100% paralysis to the non-EoS cap', () => {
        const cap = BALANCE.nonEosStatusChanceCap;
        expect(cap).toBe(0.3);
        expect(hasStatus(strike('Nuzzle', cap - EPSILON).target, 'paralysis')).toBe(true);
        expect(hasStatus(strike('Nuzzle', cap + EPSILON).target, 'paralysis')).toBe(false);
    });

    it("rolls Dire Claw's one-of-three under the cap, and lays one of its three", () => {
        const cap = BALANCE.nonEosStatusChanceCap;
        const landed = strike('Dire Claw', cap - EPSILON).target;
        const laid = (['poison', 'paralysis', 'sleep'] as StatusType[]).filter(s => hasStatus(landed, s));
        expect(laid).toHaveLength(1);
        const missed = strike('Dire Claw', cap + EPSILON).target;
        expect(missed.statuses).toEqual([]);
    });

    it('lists the ticket’s five gen-8 and gen-9 status moves under doc 83’s rule', () => {
        // Turn-costing: capped. Poison costs no turn (§4.1): the dex chance stands.
        expect(getMoveMechanics('Nuzzle').effects[0]).toMatchObject({ chance: 0.3, source: 'rule' });
        expect(getMoveMechanics('Dire Claw').effects[0]).toMatchObject({ chance: 0.3, source: 'rule' });
        expect(getMoveMechanics('Barb Barrage').effects[0]).toMatchObject({ lays: 'poison', chance: 0.5, source: 'dex' });
        expect(getMoveMechanics('Mortal Spin').effects[0]).toMatchObject({ lays: 'poison', chance: 1, source: 'dex' });
        // A status move: its poison is its accuracy, no chance at all.
        const toxicThread = getMoveMechanics('Toxic Thread');
        expect(toxicThread.effects).toEqual([]);
        expect(toxicThread.status).toBe('psn');
    });
});

describe('status durations: Explorers of Sky', () => {
    it('rolls each timed state within its EoS span', () => {
        expect(STATUS_META.sleep.duration).toEqual([3, 6]);
        expect(STATUS_META.confusion.duration).toEqual([7, 12]);
        expect(STATUS_META.freeze.duration).toEqual([1, 3]);
        expect(STATUS_META.yawn.duration).toEqual([3, 3]);
        expect(STATUS_META.infatuation.duration).toEqual([5, 6]);
        // Burn and poison last until cured, as EoS's (BURN_TURN_RANGE, POISONED_TURN_RANGE: 127, infinite).
        expect(STATUS_META.burn.duration).toBeNull();
        expect(STATUS_META.poison.duration).toBeNull();
    });

    it('confuses for 7 turns at the bottom roll and 12 at the top, through Confuse Ray', () => {
        const short = strike('Confuse Ray', 0.5, body('target', 'Rattata', 2), 0).target;
        expect(short.statuses?.find(s => s.type === 'confusion')?.turnsLeft).toBe(7);
        const long = strike('Confuse Ray', 0.5, body('target', 'Rattata', 2), 0.999).target;
        expect(long.statuses?.find(s => s.type === 'confusion')?.turnsLeft).toBe(12);
    });

    it('puts a target to sleep for 3 to 6 turns through Hypnosis', () => {
        expect(strike('Hypnosis', 0.5, body('target', 'Rattata', 2), 0).target.statuses?.[0]?.turnsLeft).toBe(3);
        expect(strike('Hypnosis', 0.5, body('target', 'Rattata', 2), 0.999).target.statuses?.[0]?.turnsLeft).toBe(6);
    });
});

/**
 * `rounds` of one attacker using `moveName` on the target every turn, before
 * the target's own turn (the worst case: a faster foe), then the world tick.
 * Returns, per round, whether the target got to act.
 */
function lockAttempt(moveName: string, rounds: number, engineRoll: number, targets?: DungeonEntity[]): boolean[][] {
    const bodies = targets ?? [body('target', 'Rattata', 2)];
    const { attacker, engine, context } = board(bodies, engineRoll);
    setGameplayRng(() => 0.01);
    const acted: boolean[][] = bodies.map(() => []);
    for (let round = 0; round < rounds; round++) {
        CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
        bodies.forEach((target, i) => {
            acted[i]!.push(engine.canAct(target));
            engine.tick(target);
        });
    }
    return acted;
}

/** The longest run of turns lost in a row. */
function longestLock(acted: boolean[]): number {
    let longest = 0;
    let run = 0;
    for (const turn of acted) {
        run = turn ? 0 : run + 1;
        longest = Math.max(longest, run);
    }
    return longest;
}

describe('no sleep or paralysis lock (doc 83 §5.1)', () => {
    it('lets a target woken from Hypnosis act before it can be put back to sleep', () => {
        const [acted] = lockAttempt('Hypnosis', 24, 0);
        // Three turns asleep, one awake, over and over: never kept down for good.
        expect(acted).toEqual(Array.from({ length: 24 }, (_, i) => i % 4 === 3));
    });

    it('does the same for every body a room-wide Spore reaches', () => {
        const targets = [body('a', 'Rattata', 2), body('b', 'Zigzagoon', 3), body('c', 'Bidoof', 4)];
        for (const acted of lockAttempt('Spore', 24, 0, targets)) {
            expect(longestLock(acted)).toBe(3);
            expect(acted.filter(Boolean).length).toBe(6);
        }
    });

    it('refuses the sleep, a Nightmare and a Yawn to a body that just woke, until its own turn starts', () => {
        const { engine } = board([]);
        const target = body('target', 'Rattata', 2);
        expect(engine.apply(target, 'sleep')).toBe(true);
        expect(engine.cure(target, 'sleep')).toBe(true);
        expect(engine.apply(target, 'sleep')).toBe(false);
        expect(engine.apply(target, 'nightmare')).toBe(false);
        expect(engine.apply(target, 'yawn')).toBe(false);
        // Paralysis is another state: it still lands.
        expect(engine.apply(target, 'paralysis')).toBe(true);
        // Its own turn starts (the paralysis roll of 0.5 spares it), and
        // the guard is gone.
        expect(engine.canAct(target)).toBe(true);
        expect(target.stats.statusRecovery).toBeUndefined();
        expect(engine.apply(target, 'yawn')).toBe(true);
    });

    it('never skips two paralyzed turns running, even on a roll that always skips', () => {
        // Engine roll 0: every paralysis roll says "skip", every duration is 4.
        const [acted] = lockAttempt('Thunder Wave', 24, 0);
        expect(longestLock(acted!)).toBe(1);
        expect(acted!.filter(Boolean).length).toBeGreaterThanOrEqual(12);
    });

    it('still draws the paralysis roll on the turn it spares, so the seeded stream does not move', () => {
        let draws = 0;
        const engine = new StatusEngine(() => {
            draws++;
            return 0;
        });
        const target = body('target', 'Rattata', 2);
        engine.apply(target, 'paralysis'); // one draw for the duration
        expect(engine.canAct(target)).toBe(false);
        expect(engine.canAct(target)).toBe(true);
        expect(engine.canAct(target)).toBe(false);
        expect(draws).toBe(4);
    });

    it('starts a new floor with no recovery guard', () => {
        const { engine } = board([]);
        const target = body('target', 'Rattata', 2);
        engine.apply(target, 'sleep');
        engine.cure(target, 'sleep');
        engine.clearAll(target);
        expect(target.stats.statusRecovery).toBeUndefined();
        expect(engine.apply(target, 'sleep')).toBe(true);
    });
});
