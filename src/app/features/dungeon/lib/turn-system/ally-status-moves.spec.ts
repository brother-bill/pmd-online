import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { StatusEngine, statusRefused } from './status-engine';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { eosMoveAiWeight } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, EntityAction, EntityStatus, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import type { StatusType } from '../../../../shared/types/status';

/**
 * A partner spends a turn on a status move only when it can land and is
 * worth it (#5608). One open room:
 * ```
 *      x: 1 2 3 4 5 6 7 8 9
 *   y=1   . . . . . . . . .
 *   y=2   . @ P F . . . . .      @ leader, P partner, F the foe
 *   y=3   . . . . . . . . .
 * ```
 * Every case decides DECIDES times on one seeded stream and counts the
 * picks, so "never" means never across that many score-weighted draws, and
 * each "never" has a twin that shows the same kit does cast the move when
 * the reason is gone (or when the caster is an enemy).
 */

const ROOM = { minX: 1, maxX: 9, minY: 1, maxY: 3 };
const DECIDES = 60;

interface BodySpec {
    species: string;
    level?: number;
    moves?: string[];
    hpShare?: number;
    ability?: string;
    statuses?: EntityStatus[];
    /** Stat stages on the PMD 0–20 scale, neutral 10. */
    stages?: Partial<Record<'atk' | 'def' | 'spAtk' | 'spDef' | 'accuracy' | 'evasion', number>>;
}

function body(id: string, pos: GridPosition, spec: BodySpec, side: { isPlayer?: boolean; isAlly?: boolean }): DungeonEntity {
    const stats = createEntityStats(spec.species, spec.level ?? 10);
    if (spec.hpShare !== undefined) stats.hp = Math.max(1, Math.floor(stats.maxHp * spec.hpShare));
    if (spec.ability !== undefined) {
        // The ability under test, alone: a second one could answer for it.
        stats.ability = spec.ability;
        delete stats.secondAbility;
    }
    if (spec.stages) Object.assign(stats.statStages, spec.stages);
    return {
        id,
        speciesName: spec.species,
        pokemonId: '0000',
        position: { ...pos },
        direction: 'right',
        stats,
        moves: spec.moves ?? ['Tackle'],
        statuses: spec.statuses ? spec.statuses.map(s => ({ ...s })) : [],
        isPlayer: side.isPlayer ?? false,
        isAlly: side.isAlly ?? false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function contextFor(entities: DungeonEntity[], weather: string | null = null): TurnEngineContext {
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    const isWalkable = (pos: GridPosition) =>
        pos.x >= ROOM.minX && pos.x <= ROOM.maxX && pos.y >= ROOM.minY && pos.y <= ROOM.maxY;
    return {
        isWalkable,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        getAllCombatants: () => entities,
        getWeather: () => weather,
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            if (!isWalkable(pos)) return false;
            const occupant = grid.getAt(pos);
            return !occupant || occupant.id === entity.id;
        },
    } as unknown as TurnEngineContext;
}

/** The partner's picks against one foe beside it, counted by move name. */
function partnerPicks(partner: BodySpec, foe: BodySpec, weather: string | null = null): Map<string, number> {
    const leader = body('player', { x: 2, y: 2 }, { species: 'Pikachu' }, { isPlayer: true });
    const ally = body('ally-1', { x: 3, y: 2 }, partner, { isAlly: true });
    const wild = body('enemy-1', { x: 4, y: 2 }, foe, {});
    const context = contextFor([leader, ally, wild], weather);
    return tally(() => EnemyAI.decide(ally, context));
}

/** The same kit on a WILD caster, against the leader beside it. */
function enemyPicks(caster: BodySpec, leaderSpec: BodySpec): Map<string, number> {
    const leader = body('player', { x: 3, y: 2 }, leaderSpec, { isPlayer: true });
    const wild = body('enemy-1', { x: 4, y: 2 }, caster, {});
    const context = contextFor([leader, wild]);
    return tally(() => EnemyAI.decide(wild, context));
}

/**
 * The boss-fight shape the report describes: the leader is on the foe and
 * the partner stands FAR_TILES back in the same room, so under the default
 * "Let's go together" the foe is in its engagement set (beside the leader).
 * ```
 *      x: 1 2 3 4 5 6 7 8 9
 *   y=1   . . . . . . @ . .
 *   y=2   . . P . . . F . .
 * ```
 */
const FAR_TILES = 4;
function partnerPicksAtRange(partner: BodySpec, foe: BodySpec): Map<string, number> {
    const leader = body('player', { x: 3 + FAR_TILES, y: 1 }, { species: 'Pikachu' }, { isPlayer: true });
    const ally = body('ally-1', { x: 3, y: 2 }, partner, { isAlly: true });
    const wild = body('enemy-1', { x: 3 + FAR_TILES, y: 2 }, foe, {});
    const context = contextFor([leader, ally, wild]);
    return tally(() => EnemyAI.decide(ally, context));
}

/** The same kit on a WILD caster, FAR_TILES from the leader. */
function enemyPicksAtRange(caster: BodySpec, leaderSpec: BodySpec): Map<string, number> {
    const leader = body('player', { x: 2, y: 2 }, leaderSpec, { isPlayer: true });
    const wild = body('enemy-1', { x: 2 + FAR_TILES, y: 2 }, caster, {});
    const context = contextFor([leader, wild]);
    return tally(() => EnemyAI.decide(wild, context));
}

function tally(decide: () => EntityAction): Map<string, number> {
    const picks = new Map<string, number>();
    for (let i = 0; i < DECIDES; i++) {
        const action = decide();
        const name = action.type === 'attack' ? (action.moveName ?? '(regular)') : `(${action.type})`;
        picks.set(name, (picks.get(name) ?? 0) + 1);
    }
    return picks;
}

const PIKACHU: BodySpec = { species: 'Pikachu', moves: ['Thunder Wave', 'Quick Attack'] };

beforeEach(() => seedGameplayRng(20261204));

describe('a partner casts no status move its target would refuse', () => {
    it('Thunder Wave at a Ground type too: no type is immune to another (owner 2026-12-10)', () => {
        expect(partnerPicks(PIKACHU, { species: 'Sandshrew' }).get('Thunder Wave') ?? 0).toBeGreaterThan(0);
    });

    it('…and it Thunder Waves any other foe it can paralyze', () => {
        expect(partnerPicks(PIKACHU, { species: 'Rattata' }).get('Thunder Wave') ?? 0).toBeGreaterThan(0);
    });

    it('no Toxic at a Steel type (nor a Poison type)', () => {
        const kit: BodySpec = { species: 'Ekans', moves: ['Toxic', 'Wrap'] };
        expect(partnerPicks(kit, { species: 'Magnemite' }).get('Toxic') ?? 0).toBe(0);
        expect(partnerPicks(kit, { species: 'Grimer' }).get('Toxic') ?? 0).toBe(0);
        expect(partnerPicks(kit, { species: 'Rattata' }).get('Toxic') ?? 0).toBeGreaterThan(0);
    });

    it('no burn at a Fire type, no Leech Seed at a Grass type, no powder at a Grass type', () => {
        expect(partnerPicks({ species: 'Vulpix', moves: ['Will-O-Wisp', 'Quick Attack'] }, { species: 'Charmander' }).get('Will-O-Wisp') ?? 0).toBe(0);
        expect(partnerPicks({ species: 'Bulbasaur', moves: ['Leech Seed', 'Tackle'] }, { species: 'Oddish' }).get('Leech Seed') ?? 0).toBe(0);
        expect(partnerPicks({ species: 'Oddish', moves: ['Stun Spore', 'Absorb'] }, { species: 'Bellsprout' }).get('Stun Spore') ?? 0).toBe(0);
        expect(partnerPicks({ species: 'Oddish', moves: ['Stun Spore', 'Absorb'] }, { species: 'Rattata' }).get('Stun Spore') ?? 0).toBeGreaterThan(0);
    });

    it('no status an ability refuses (Limber, Insomnia)', () => {
        expect(partnerPicks(PIKACHU, { species: 'Rattata', ability: 'Limber' }).get('Thunder Wave') ?? 0).toBe(0);
        const hypno: BodySpec = { species: 'Drowzee', moves: ['Hypnosis', 'Pound'] };
        expect(partnerPicks(hypno, { species: 'Rattata', ability: 'Insomnia' }).get('Hypnosis') ?? 0).toBe(0);
        expect(partnerPicks(hypno, { species: 'Rattata', ability: 'Run Away' }).get('Hypnosis') ?? 0).toBeGreaterThan(0);
    });

    it('no status move at a foe whose ability turns it away (Good as Gold, Magic Bounce, Overcoat)', () => {
        expect(partnerPicks(PIKACHU, { species: 'Rattata', ability: 'Good as Gold' }).get('Thunder Wave') ?? 0).toBe(0);
        expect(partnerPicks(PIKACHU, { species: 'Rattata', ability: 'Magic Bounce' }).get('Thunder Wave') ?? 0).toBe(0);
        const oddish: BodySpec = { species: 'Oddish', moves: ['Stun Spore', 'Absorb'] };
        expect(partnerPicks(oddish, { species: 'Rattata', ability: 'Overcoat' }).get('Stun Spore') ?? 0).toBe(0);
        // A Mold Breaker's move walks through, so it is still worth the turn.
        const breaker: BodySpec = { ...PIKACHU, ability: 'Mold Breaker' };
        expect(partnerPicks(breaker, { species: 'Rattata', ability: 'Good as Gold' }).get('Thunder Wave') ?? 0).toBeGreaterThan(0);
    });

    it('no paralysis at a Leaf Guard in the sun, and one under clear skies', () => {
        const leafGuard: BodySpec = { species: 'Rattata', ability: 'Leaf Guard' };
        expect(partnerPicks(PIKACHU, leafGuard, 'sunny').get('Thunder Wave') ?? 0).toBe(0);
        expect(partnerPicks(PIKACHU, leafGuard).get('Thunder Wave') ?? 0).toBeGreaterThan(0);
    });

    it('no major status through a Safeguard, or onto a foe that already has one', () => {
        const safeguard: EntityStatus = { type: 'safeguard', turnsLeft: 5 };
        expect(partnerPicks(PIKACHU, { species: 'Rattata', statuses: [safeguard] }).get('Thunder Wave') ?? 0).toBe(0);
        const poisoned: EntityStatus = { type: 'poison', turnsLeft: -1 };
        expect(partnerPicks(PIKACHU, { species: 'Rattata', statuses: [poisoned] }).get('Thunder Wave') ?? 0).toBe(0);
        const paralyzed: EntityStatus = { type: 'paralysis', turnsLeft: 5 };
        expect(partnerPicks(PIKACHU, { species: 'Rattata', statuses: [paralyzed] }).get('Thunder Wave') ?? 0).toBe(0);
    });
});

describe('a partner casts no status move when the turn is better spent', () => {
    it('a damaging KO this turn beats Leech Seed', () => {
        // Level 30 Vine Whip into a level 3 Rattata: its lowest roll covers the HP.
        const kit: BodySpec = { species: 'Bulbasaur', level: 30, moves: ['Leech Seed', 'Vine Whip'] };
        const picks = partnerPicks(kit, { species: 'Rattata', level: 3 });
        expect(picks.get('Leech Seed') ?? 0).toBe(0);
        // Both strikes knock it out, so the scorer's PP tie-break
        // (ally-move-scoring.ts) may take the regular attack over Vine Whip:
        // either way every turn is the KO.
        expect((picks.get('Vine Whip') ?? 0) + (picks.get('(regular)') ?? 0)).toBe(DECIDES);
    });

    it('…and without the KO the same partner seeds', () => {
        const kit: BodySpec = { species: 'Bulbasaur', level: 10, moves: ['Leech Seed', 'Vine Whip'] };
        expect(partnerPicks(kit, { species: 'Rattata', level: 10 }).get('Leech Seed') ?? 0).toBeGreaterThan(0);
    });

    it(`no status at a foe under allyStatusMinTargetHp (${BALANCE.allyStatusMinTargetHp}) of its max HP`, () => {
        // A level 5 partner cannot KO a level 30 foe even this low, so this is the HP rule alone.
        const kit: BodySpec = { species: 'Pikachu', level: 5, moves: ['Thunder Wave', 'Quick Attack'] };
        const low = BALANCE.allyStatusMinTargetHp * 0.8;
        expect(partnerPicks(kit, { species: 'Rattata', level: 30, hpShare: low }).get('Thunder Wave') ?? 0).toBe(0);
        expect(partnerPicks(kit, { species: 'Rattata', level: 30, hpShare: 0.9 }).get('Thunder Wave') ?? 0).toBeGreaterThan(0);
    });

    it('no setup either against a foe that low (Focus Energy)', () => {
        const kit: BodySpec = { species: 'Scyther', level: 5, moves: ['Focus Energy', 'Quick Attack'] };
        const low = BALANCE.allyStatusMinTargetHp * 0.8;
        expect(partnerPicks(kit, { species: 'Rattata', level: 30, hpShare: low }).get('Focus Energy') ?? 0).toBe(0);
        expect(partnerPicks(kit, { species: 'Rattata', level: 30, hpShare: 0.9 }).get('Focus Energy') ?? 0).toBeGreaterThan(0);
    });
});

describe('a partner uses its support moves from range (owner 2026-12-09)', () => {
    const RATTATA: BodySpec = { species: 'Rattata', moves: ['Tackle'] };
    /** One Scyther's Pin Missile does not knock out (a knockout in hand casts nothing else). */
    const STURDY: BodySpec = { species: 'Rattata', level: 20, moves: ['Tackle'] };

    it('Growl across the room with no damaging move that reaches', () => {
        const picks = partnerPicksAtRange({ species: 'Eevee', moves: ['Growl', 'Tackle'] }, RATTATA);

        expect(picks.get('Growl') ?? 0).toBeGreaterThan(0);
        // The rest of the turns it does what it did before: closes in or holds.
        expect(DECIDES - (picks.get('Growl') ?? 0)).toBeGreaterThan(0);
    });

    it('Growl beside a ranged shot that reaches (Bubble down the row)', () => {
        const picks = partnerPicksAtRange({ species: 'Squirtle', moves: ['Growl', 'Bubble'] }, RATTATA);
        expect(picks.get('Growl') ?? 0).toBeGreaterThan(0);
        expect(picks.get('Bubble') ?? 0).toBeGreaterThan(0);
    });

    it('Swords Dance beside a physical shot that reaches (Pin Missile)', () => {
        const picks = partnerPicksAtRange({ species: 'Scyther', moves: ['Swords Dance', 'Pin Missile'] }, STURDY);
        expect(picks.get('Swords Dance') ?? 0).toBeGreaterThan(0);
        expect(picks.get('Pin Missile') ?? 0).toBeGreaterThan(0);
    });

    it('…and no Swords Dance for a special shot (Bubble)', () => {
        const picks = partnerPicksAtRange({ species: 'Squirtle', moves: ['Swords Dance', 'Bubble'] }, RATTATA);
        expect(picks.get('Swords Dance') ?? 0).toBe(0);
    });

    it('Reflect against a physical foe, with and without a shot that reaches', () => {
        const shooting = partnerPicksAtRange({ species: 'Scyther', moves: ['Reflect', 'Pin Missile'] }, STURDY);
        expect(shooting.get('Reflect') ?? 0).toBeGreaterThan(0);
        const walking = partnerPicksAtRange({ species: 'Mr. Mime', moves: ['Reflect', 'Pound'] }, RATTATA);
        expect(walking.get('Reflect') ?? 0).toBeGreaterThan(0);
    });

    it('no move whose own range does not reach: Sand Attack is the tile in front', () => {
        const kit: BodySpec = { species: 'Sandshrew', moves: ['Sand Attack', 'Scratch'] };
        expect(partnerPicksAtRange(kit, RATTATA).get('Sand Attack') ?? 0).toBe(0);
        expect(partnerPicks(kit, RATTATA).get('Sand Attack') ?? 0).toBeGreaterThan(0);
    });

    it('no Growl at range while a shot from there knocks the foe out', () => {
        const kit: BodySpec = { species: 'Squirtle', level: 30, moves: ['Growl', 'Bubble'] };
        const picks = partnerPicksAtRange(kit, { species: 'Rattata', level: 3 });
        expect(picks.get('Growl') ?? 0).toBe(0);
        expect((picks.get('Bubble') ?? 0) + (picks.get('(regular)') ?? 0)).toBe(DECIDES);
    });

    it(`no Growl at a foe whose Attack is down to allyDebuffMinStage (${BALANCE.allyDebuffMinStage}), at range or beside it`, () => {
        const kit: BodySpec = { species: 'Eevee', moves: ['Growl', 'Tackle'] };
        const floored: BodySpec = { ...RATTATA, stages: { atk: BALANCE.allyDebuffMinStage } };
        expect(partnerPicksAtRange(kit, floored).get('Growl') ?? 0).toBe(0);
        expect(partnerPicks(kit, floored).get('Growl') ?? 0).toBe(0);
        const once: BodySpec = { ...RATTATA, stages: { atk: BALANCE.allyDebuffMinStage + 1 } };
        expect(partnerPicksAtRange(kit, once).get('Growl') ?? 0).toBeGreaterThan(0);
    });

    it('beside a foe it still takes the knockout over Growl', () => {
        const kit: BodySpec = { species: 'Bulbasaur', level: 30, moves: ['Growl', 'Vine Whip'] };
        const picks = partnerPicks(kit, { species: 'Rattata', level: 3 });
        expect(picks.get('Growl') ?? 0).toBe(0);
        expect((picks.get('Vine Whip') ?? 0) + (picks.get('(regular)') ?? 0)).toBe(DECIDES);
    });

    // A wild Pokémon does not take this rule. Since #2554 (owner 2026-12-09,
    // docs/audit/wild-move-variance.md §7) it draws as Explorers of Sky's AI
    // does: one weighted draw over its moves and the regular attack, then a
    // reach check. Growl hits every foe in the room, so it is cast from range
    // on the turns the draw lands on it, and the drawn Tackle or regular
    // attack, which cannot reach, is a step instead. wild-move-draw.spec.ts
    // pins that draw.
    it('an enemy Growls from range only on the turns its Explorers of Sky draw lands on Growl', () => {
        const kit: BodySpec = { species: 'Eevee', moves: ['Growl', 'Tackle'] };
        const picks = enemyPicksAtRange(kit, { species: 'Pikachu' });
        const growls = picks.get('Growl') ?? 0;
        // Each move at its EoS weight (Growl 10, Tackle 25).
        const growl = eosMoveAiWeight('growl')!;
        const share = growl / (growl + eosMoveAiWeight('tackle')! + BALANCE.enemyRegularAttackWeights[2]!);
        expect(growls).toBeGreaterThan(DECIDES * share * 0.5);
        expect(growls).toBeLessThan(DECIDES * share * 1.5);
        expect(picks.get('Tackle') ?? 0).toBe(0);
        expect(picks.get('(regular)') ?? 0).toBe(0);
        expect(picks.get('(move)') ?? 0).toBe(DECIDES - growls);
    });
});

describe('enemies are unchanged', () => {
    it('a wild Pikachu still Thunder Waves a Ground-type leader', () => {
        expect(enemyPicks(PIKACHU, { species: 'Sandshrew' }).get('Thunder Wave') ?? 0).toBeGreaterThan(0);
    });

    it('a wild Pikachu Thunder Waves no Good as Gold or Magic Bounce leader, and still swings at it', () => {
        for (const ability of ['Good as Gold', 'Magic Bounce']) {
            const picks = enemyPicks(PIKACHU, { species: 'Rattata', ability });
            expect(picks.get('Thunder Wave') ?? 0, ability).toBe(0);
            expect((picks.get('Quick Attack') ?? 0) + (picks.get('(regular)') ?? 0), ability).toBeGreaterThan(0);
        }
    });

    it('a wild caster still spends a status turn on a nearly-downed leader', () => {
        const kit: BodySpec = { species: 'Pikachu', level: 5, moves: ['Thunder Wave', 'Quick Attack'] };
        const low = BALANCE.allyStatusMinTargetHp * 0.8;
        expect(enemyPicks(kit, { species: 'Rattata', level: 30, hpShare: low }).get('Thunder Wave') ?? 0).toBeGreaterThan(0);
    });
});

describe('statusRefused is apply\'s own refusal rule', () => {
    const cases: { name: string; target: BodySpec; type: StatusType; source?: boolean; data?: EntityStatus['data'] }[] = [
        { name: 'Electric vs paralysis', target: { species: 'Pikachu' }, type: 'paralysis' },
        { name: 'Steel vs poison', target: { species: 'Magnemite' }, type: 'badPoison' },
        { name: 'Fire vs burn', target: { species: 'Charmander' }, type: 'burn' },
        { name: 'Ice vs freeze', target: { species: 'Snorunt' }, type: 'freeze' },
        { name: 'Grass vs Leech Seed', target: { species: 'Oddish' }, type: 'leechSeed', source: true },
        { name: 'a Leech Seed with no seeder', target: { species: 'Rattata' }, type: 'leechSeed' },
        { name: 'Limber vs paralysis', target: { species: 'Rattata', ability: 'Limber' }, type: 'paralysis' },
        { name: 'Insomnia vs sleep', target: { species: 'Rattata', ability: 'Insomnia' }, type: 'sleep' },
        { name: 'Safeguard vs a major', target: { species: 'Rattata', statuses: [{ type: 'safeguard', turnsLeft: 5 }] }, type: 'sleep' },
        { name: 'Safeguard vs Yawn (lands)', target: { species: 'Rattata', statuses: [{ type: 'safeguard', turnsLeft: 5 }] }, type: 'yawn' },
        { name: 'the same state up', target: { species: 'Rattata', statuses: [{ type: 'confusion', turnsLeft: 3 }] }, type: 'confusion' },
        { name: 'a second major', target: { species: 'Rattata', statuses: [{ type: 'poison', turnsLeft: -1 }] }, type: 'paralysis' },
        { name: 'Nightmare on a sleeper (lands)', target: { species: 'Rattata', statuses: [{ type: 'sleep', turnsLeft: 3 }] }, type: 'nightmare' },
        { name: 'a Disable naming no move', target: { species: 'Rattata' }, type: 'disable' },
        { name: 'a Disable naming one (lands)', target: { species: 'Rattata' }, type: 'disable', data: { moveName: 'Tackle' } },
        { name: 'a plain paralysis (lands)', target: { species: 'Rattata' }, type: 'paralysis' },
    ];

    for (const c of cases) {
        it(c.name, () => {
            const target = body('enemy-1', { x: 4, y: 2 }, c.target, {});
            const source = c.source ? body('ally-1', { x: 3, y: 2 }, { species: 'Bulbasaur' }, { isAlly: true }) : undefined;
            const before = JSON.stringify(target.statuses);
            const refused = statusRefused(target, c.type, source, c.data);
            // A pure read: nothing on the body moved.
            expect(JSON.stringify(target.statuses)).toBe(before);
            expect(new StatusEngine(() => 0.5).apply(target, c.type, undefined, source, c.data)).toBe(!refused);
        });
    }
});
