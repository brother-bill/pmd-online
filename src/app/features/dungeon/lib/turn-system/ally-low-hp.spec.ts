import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { lowHpStepBack } from './ally-positioning';
import { allyTacticRules, type AllyTactic } from './ally-tactics';
import { strikeDamageContext } from './strike-inputs';
import { calculatePMDDamage } from '../../../../shared/lib/pokemon-data';
import { randInt, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * A partner at low HP (#5608): it heals, or steps back beside the leader,
 * instead of trading blows. One rule a case, each on one open room:
 * ```
 *      x: 1 2 3 4 5 6 7 8 9
 *   y=1   . . . . . . . . .
 *   y=2   . . . . . . . . .
 *   y=3   . . . . . . . . .
 * ```
 * Leader at (2,2) and the partner at (3,2) unless a case says otherwise.
 */

const ROOM = { minX: 1, maxX: 9, minY: 1, maxY: 3 };

function body(
    id: string,
    pos: GridPosition,
    opts: { isPlayer?: boolean; isAlly?: boolean; species?: string; moves?: string[]; hpShare?: number } = {},
): DungeonEntity {
    const stats = createEntityStats(opts.species ?? 'Rattata', 10);
    if (opts.hpShare !== undefined) stats.hp = Math.max(1, Math.floor(stats.maxHp * opts.hpShare));
    return {
        id,
        speciesName: opts.species ?? 'Rattata',
        pokemonId: '0000',
        position: { ...pos },
        direction: 'right',
        stats,
        moves: opts.moves ?? ['Tackle'],
        isPlayer: opts.isPlayer ?? false,
        isAlly: opts.isAlly ?? false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

interface Board {
    context: TurnEngineContext;
    leader: DungeonEntity;
    ally: DungeonEntity;
    foes: DungeonEntity[];
    decide(): EntityAction;
}

function board(opts: {
    allyMoves: string[];
    allyHp?: number;
    leaderHp?: number;
    allyAt?: GridPosition;
    leaderAt?: GridPosition;
    foes: { at: GridPosition; hp?: number }[];
    tactic?: AllyTactic;
    walkable?: (pos: GridPosition) => boolean;
    refuse?: string[];
}): Board {
    const leader = body('player', opts.leaderAt ?? { x: 2, y: 2 }, {
        isPlayer: true,
        species: 'Pikachu',
        hpShare: opts.leaderHp,
    });
    const ally = body('ally-1', opts.allyAt ?? { x: 3, y: 2 }, {
        isAlly: true,
        species: 'Chansey',
        moves: opts.allyMoves,
        hpShare: opts.allyHp,
    });
    const foes = opts.foes.map((f, i) => {
        // Not a Rock type: one resists Tackle, and the typeless regular
        // attack would rightly outscore it.
        const foe = body(`enemy-${i}`, f.at, { species: 'Sandshrew' });
        if (f.hp !== undefined) foe.stats.hp = f.hp;
        return foe;
    });
    const entities = [leader, ally, ...foes];
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    const inRoom = (pos: GridPosition) =>
        pos.x >= ROOM.minX && pos.x <= ROOM.maxX && pos.y >= ROOM.minY && pos.y <= ROOM.maxY;
    const isWalkable = (pos: GridPosition) => inRoom(pos) && (opts.walkable?.(pos) ?? true);
    const context = {
        isWalkable,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        getAllCombatants: () => entities,
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            if (!isWalkable(pos)) return false;
            const occupant = grid.getAt(pos);
            return !occupant || occupant.id === entity.id;
        },
        canEntityUseMove: (_id: string, move: string) => !(opts.refuse ?? []).includes(move),
        getAllyTactic: (id: string) => (id === ally.id ? opts.tactic : undefined),
    } as unknown as TurnEngineContext;
    return { context, leader, ally, foes, decide: () => EnemyAI.decide(ally, context) };
}

const LOW = BALANCE.allyLowHpFraction * 0.75;
const HIGH = Math.min(1, BALANCE.allyLowHpFraction * 2);

beforeEach(() => seedGameplayRng(20261204));

describe('ally low HP — rule 1: a heal outranks a swing', () => {
    it('a low partner with Recover heals rather than hit the foe beside it', () => {
        const b = board({ allyMoves: ['Tackle', 'Recover'], allyHp: LOW, foes: [{ at: { x: 4, y: 2 } }] });
        expect(b.decide()).toMatchObject({ type: 'attack', moveName: 'Recover' });
    });

    it('the same partner above the fraction trades blows as before', () => {
        const b = board({ allyMoves: ['Tackle', 'Recover'], allyHp: HIGH, foes: [{ at: { x: 4, y: 2 } }] });
        for (let i = 0; i < 10; i++) {
            expect(b.decide()).toMatchObject({ type: 'attack', moveName: 'Tackle' });
        }
    });

    it('a sure knockout of the only adjacent foe beats the heal', () => {
        const b = board({ allyMoves: ['Recover', 'Tackle'], allyHp: LOW, foes: [{ at: { x: 4, y: 2 }, hp: 1 }] });
        expect(b.decide()).toMatchObject({ type: 'attack', moveName: 'Tackle', direction: 'right' });
    });

    it.each([
        ['Double Kick', 2],
        ['Fury Swipes', 2],
        ['Fury Cutter', 2],
        ['Triple Dive', 3],
    ])('%s is a sure knockout for its fewest strikes (%i), no more', (moveName, strikes) => {
        const at = { x: 4, y: 2 };
        const probe = board({ allyMoves: [moveName], allyHp: LOW, foes: [{ at }] });
        const strike = Math.min(...calculatePMDDamage(
            'Chansey', 'Sandshrew', moveName,
            strikeDamageContext(probe.ally, probe.foes[0]!, moveName, {}, probe.context, false),
        ).damageRolls);
        const sure = strike * strikes;
        const decide = (hp: number) =>
            board({ allyMoves: ['Recover', moveName], allyHp: LOW, foes: [{ at, hp }] }).decide();
        expect(decide(sure)).toMatchObject({ type: 'attack', moveName });
        expect(decide(sure + 1)).toMatchObject({ type: 'attack', moveName: 'Recover' });
    });

    it('with a second foe beside it, the knockout no longer beats the heal', () => {
        const b = board({
            allyMoves: ['Recover', 'Tackle'],
            allyHp: LOW,
            foes: [{ at: { x: 4, y: 2 }, hp: 1 }, { at: { x: 4, y: 3 } }],
        });
        expect(b.decide()).toMatchObject({ type: 'attack', moveName: 'Recover' });
    });

    it('a foe the move cannot finish is no reason to skip the heal', () => {
        const b = board({ allyMoves: ['Recover', 'Tackle'], allyHp: LOW, foes: [{ at: { x: 4, y: 2 } }] });
        expect(b.decide()).toMatchObject({ moveName: 'Recover' });
    });

    it('a tabled heal (MOVE_HEALS) counts: Moonlight reaches the team on the floor', () => {
        const b = board({ allyMoves: ['Tackle', 'Moonlight'], allyHp: LOW, foes: [{ at: { x: 4, y: 2 } }] });
        expect(b.decide()).toMatchObject({ type: 'attack', moveName: 'Moonlight' });
    });

    it('Swallow with nothing stored is no heal', () => {
        const b = board({ allyMoves: ['Tackle', 'Swallow'], allyHp: LOW, foes: [{ at: { x: 5, y: 2 } }] });
        expect(b.decide()).not.toMatchObject({ moveName: 'Swallow' });
    });

    it('a heal the engine refuses (Heal Block, no PP) is skipped', () => {
        const b = board({
            allyMoves: ['Tackle', 'Recover'],
            allyHp: LOW,
            foes: [{ at: { x: 4, y: 2 } }],
            refuse: ['Recover'],
        });
        expect(b.decide()).not.toMatchObject({ moveName: 'Recover' });
    });

    it('a hurt LEADER gets the team heal from a healthy partner', () => {
        const b = board({
            allyMoves: ['Tackle', 'Moonlight'],
            leaderHp: LOW,
            foes: [{ at: { x: 4, y: 2 } }],
        });
        expect(b.decide()).toMatchObject({ type: 'attack', moveName: 'Moonlight' });
    });

    it('a heal that only reaches the user does nothing for a hurt leader', () => {
        const b = board({ allyMoves: ['Tackle', 'Recover'], leaderHp: LOW, foes: [{ at: { x: 4, y: 2 } }] });
        for (let i = 0; i < 10; i++) {
            expect(b.decide()).toMatchObject({ type: 'attack', moveName: 'Tackle' });
        }
    });
});

describe('ally low HP — rule 2: no heal, step back beside the leader', () => {
    it('steps to a tile next to no foe and still beside the leader', () => {
        const b = board({ allyMoves: ['Tackle'], allyHp: LOW, foes: [{ at: { x: 4, y: 2 } }] });
        const action = b.decide();
        expect(action.type).toBe('move');
        const to = action.targetPosition!;
        expect(chebyshev(to, b.leader.position)).toBeLessThanOrEqual(1);
        expect(chebyshev(to, b.foes[0]!.position)).toBeGreaterThan(1);
    });

    // Under "Go after foes", the one order that closes on a foe only in
    // sight: "Let's go together" leaves a foe beside neither it nor the
    // leader alone at any HP (its engagement set, ally-tactics.spec.ts).
    it('with the foe only in sight, it stays by the leader rather than walk into it', () => {
        const b = board({
            allyMoves: ['Tackle'],
            allyHp: BALANCE.allyLowHpFightFraction * 0.5,
            tactic: 'go-after-foes',
            foes: [{ at: { x: 6, y: 2 } }],
        });
        expect(b.decide()).toEqual({ type: 'wait' });
    });

    it('the same partner above the fraction closes on that foe', () => {
        const b = board({ allyMoves: ['Tackle'], allyHp: HIGH, tactic: 'go-after-foes', foes: [{ at: { x: 6, y: 2 } }] });
        expect(b.decide()).toMatchObject({ type: 'move', targetPosition: { x: 4 } });
    });

    it('cornered (every tile beside the leader is next to a foe), it fights', () => {
        // Leader in the corner at (1,1), partner at (2,1): the only free
        // tiles beside the leader are (1,2) and (2,2), and foes on (3,1)
        // and (3,2) leave (2,2) next to a foe; (1,2) is walled off.
        const b = board({
            allyMoves: ['Tackle'],
            allyHp: LOW,
            leaderAt: { x: 1, y: 1 },
            allyAt: { x: 2, y: 1 },
            foes: [{ at: { x: 3, y: 1 } }, { at: { x: 3, y: 2 } }],
            walkable: pos => !(pos.x === 1 && pos.y === 2),
        });
        expect(b.decide().type).toBe('attack');
    });

    it("'Wait there' never moves; it fights where it stands", () => {
        const b = board({ allyMoves: ['Tackle'], allyHp: LOW, tactic: 'wait-there', foes: [{ at: { x: 4, y: 2 } }] });
        expect(b.decide().type).toBe('attack');
    });

    it("'Wait there' still heals, since a heal is not a step", () => {
        const b = board({
            allyMoves: ['Tackle', 'Recover'],
            allyHp: LOW,
            tactic: 'wait-there',
            foes: [{ at: { x: 4, y: 2 } }],
        });
        expect(b.decide()).toMatchObject({ moveName: 'Recover' });
    });
});

describe("ally low HP — rule 3: 'Go after foes' fights on", () => {
    const between = (BALANCE.allyLowHpFightFraction + BALANCE.allyLowHpFraction) / 2;

    it('keeps swinging between the two fractions', () => {
        const b = board({
            allyMoves: ['Tackle', 'Recover'],
            allyHp: between,
            tactic: 'go-after-foes',
            foes: [{ at: { x: 4, y: 2 } }],
        });
        for (let i = 0; i < 10; i++) {
            expect(b.decide()).toMatchObject({ type: 'attack', moveName: 'Tackle' });
        }
    });

    it('heals at or under the fight fraction', () => {
        const b = board({
            allyMoves: ['Tackle', 'Recover'],
            allyHp: BALANCE.allyLowHpFightFraction * 0.5,
            tactic: 'go-after-foes',
            foes: [{ at: { x: 4, y: 2 } }],
        });
        expect(b.decide()).toMatchObject({ moveName: 'Recover' });
    });

    it('is the only order that does', () => {
        expect(allyTacticRules('go-after-foes').fightsLow).toBe(true);
        for (const tactic of ['together', 'avoid-front', 'get-away', 'wait-there', 'avoid-trouble', 'group-safety'] as const) {
            expect(allyTacticRules(tactic).fightsLow).toBe(false);
        }
    });
});

describe('ally low HP — what it leaves alone', () => {
    it('a low-HP ENEMY carries no orders: it never steps back the way a partner does', () => {
        const b = board({ allyMoves: ['Tackle'], foes: [{ at: { x: 4, y: 2 } }] });
        const foe = b.foes[0]!;
        foe.moves = ['Tackle', 'Recover'];
        foe.stats.hp = 1;
        // A wild Pokémon's turn is EoS's draw (wild-move-draw.spec.ts): Tackle,
        // Recover or the regular attack, every one of them a turn in the fight.
        for (let i = 0; i < 10; i++) {
            expect(EnemyAI.decide(foe, b.context).type).toBe('attack');
        }
    });

    it('draws no RNG of its own: a heal turn leaves the stream where it was', () => {
        const b = board({ allyMoves: ['Tackle', 'Recover'], allyHp: LOW, foes: [{ at: { x: 4, y: 2 } }] });
        seedGameplayRng(7);
        const untouched = randInt(1_000_000);
        seedGameplayRng(7);
        expect(b.decide()).toMatchObject({ moveName: 'Recover' });
        expect(randInt(1_000_000)).toBe(untouched);
    });
});

describe('lowHpStepBack (ally-positioning.ts)', () => {
    const free = () => true;
    const foesAt = (...tiles: GridPosition[]) => (pos: GridPosition) => tiles.some(t => t.x === pos.x && t.y === pos.y);

    it('picks a tile beside the leader that no foe touches, furthest from the foe', () => {
        const step = lowHpStepBack({ x: 3, y: 2 }, { x: 2, y: 2 }, free, foesAt({ x: 4, y: 2 }));
        expect(step).not.toBeNull();
        expect(chebyshev(step!, { x: 2, y: 2 })).toBe(1);
        expect(chebyshev(step!, { x: 4, y: 2 })).toBe(2);
    });

    it('never picks the leader’s own tile', () => {
        const step = lowHpStepBack({ x: 3, y: 2 }, { x: 2, y: 2 }, free, foesAt({ x: 4, y: 2 }));
        expect(step).not.toEqual({ x: 2, y: 2 });
    });

    it('returns null when cornered', () => {
        const step = lowHpStepBack({ x: 3, y: 2 }, { x: 2, y: 2 }, () => false, foesAt({ x: 4, y: 2 }));
        expect(step).toBeNull();
    });

    it('with no leader on the floor, any foe-free neighbor will do', () => {
        const step = lowHpStepBack({ x: 3, y: 2 }, undefined, free, foesAt({ x: 4, y: 2 }));
        expect(step).not.toBeNull();
        expect(chebyshev(step!, { x: 4, y: 2 })).toBeGreaterThan(1);
    });
});
