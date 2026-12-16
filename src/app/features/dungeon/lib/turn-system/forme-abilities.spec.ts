import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../../shared/config/balance.config';
import {
    abilityFormePair,
    battleFormeSpecies,
    formeFormVariant,
    getPMDSpecies,
    isBattleFormeOf,
} from '../../../../shared/lib/pokemon-data';
import { PMD_ABILITY_EFFECTS } from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { calculatePMDDamage } from '../../../../shared/lib/pokemon-data/pmd-damage';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';
import { abilityBlocksStatus, abilityFormeAt, abilityStanceForme } from './ability-engine';
import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { sealedForme } from './sealed-fighter';
import { strikeDamageContext, strikeMoveType, strikeSpeciesOf } from './strike-inputs';
import { TurnEngine } from './turn-engine';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import type { SealDeclaration } from '../../../multiplayer/lib/dojo-seal';

/**
 * Formes that change mid-floor (#6486, part 18): Schooling, Shields Down,
 * Hunger Switch, Zero to Hero, Stance Change and Tera Shift switch their
 * holder between the two formes battle-formes.ts's ability table names,
 * through the engine's one door (`changeForme`), at the moment each row's
 * `when` names. Only a party-side body changes, as with Relic Song.
 */

const LEVEL = 30;

function body(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, LEVEL),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

function leaderOf(species: string, moves: string[] = ['Tackle']): DungeonEntity {
    return body({ id: 'player', speciesName: species, isPlayer: true, position: { x: 2, y: 2 }, moves });
}

function rattata(x = 3, y = 2): DungeonEntity {
    return body({ id: 'foe', speciesName: 'Rattata', position: { x, y }, direction: 'left' });
}

/** A real engine over a small board, the context wired as the engine wires its own. */
function makeEngine(leader: DungeonEntity, others: DungeonEntity[] = []) {
    const entities = [leader, ...others];
    const grid = new EntityGrid();
    for (const entity of entities) grid.add(entity);
    const messages: string[] = [];
    const store = { inventory: () => [], addMessage: pushLog(messages), syncEntities: vi.fn(), setPhase: vi.fn() };
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => null } as never, leader as never, {} as never);
    engine.setEnemies(others.filter(entity => !entity.isAlly && !entity.isPlayer));
    const changed: string[] = [];
    engine.onFormeChanged = (entity, quiet) => changed.push(`${entity.id}:${entity.formeSpecies ?? 'base'}${quiet ? ':quiet' : ''}`);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getRoomIndex: () => 1,
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        changeForme: (target, formeSpecies, quiet) => engine.changeForme(target, formeSpecies, quiet),
    };
    /** The engine's own private ability hook, as its turn and floor code calls it. */
    const formeAt = (entity: DungeonEntity, moment: 'turnEnd' | 'floorEntry' | 'leavingFloor'): boolean =>
        (engine as unknown as { applyFormeAbility(b: DungeonEntity, m: string): boolean }).applyFormeAbility(entity, moment);
    return { engine, context, messages, changed, formeAt };
}

/** Set a body's HP to a share of its maximum. */
function atShare(entity: DungeonEntity, share: number): DungeonEntity {
    entity.stats.hp = Math.max(1, Math.floor(entity.stats.maxHp * share));
    return entity;
}

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('the rows', () => {
    it.each([
        ['Schooling', { kind: 'formeChange', when: 'hpAbove', fraction: BALANCE.abilities.schoolingHpFraction }],
        ['Shields Down', { kind: 'formeChange', when: 'hpAbove', fraction: BALANCE.abilities.shieldsDownHpFraction }],
        ['Hunger Switch', { kind: 'formeChange', when: 'eachTurn' }],
        ['Zero to Hero', { kind: 'formeChange', when: 'leavingFloor' }],
        ['Stance Change', { kind: 'formeChange', when: 'stance', baseMove: "King's Shield" }],
        ['Tera Shift', { kind: 'formeChange', when: 'floorEntry' }],
    ] as const)('%s switches its holder between its pair', (name, mechanic) => {
        expect(PMD_ABILITY_EFFECTS[name]?.mechanic).toEqual(mechanic);
        const pair = abilityFormePair(name);
        expect(pair?.ability).toBe(name);
        // Both formes are dex species, and the dex gives each this ability
        // (Terastal's is Tera Shell: Tera Shift is a one-way door).
        for (const forme of [pair!.base.species, pair!.alternate.species]) expect(getPMDSpecies(forme), forme).toBeDefined();
        expect(Object.values(getPMDSpecies(pair!.base.species)!.abilities)).toContain(name);
    });

    it('allows every ability forme on the wire, in the table spelling, beside Relic Song', () => {
        for (const forme of ['Wishiwashi-School', 'Minior-Meteor', 'Morpeko-Hangry', 'Palafin-Hero', 'Aegislash-Blade', 'Terapagos-Terastal']) {
            expect(battleFormeSpecies(forme.toLowerCase()), forme).toBe(forme);
        }
        expect(battleFormeSpecies('Meloetta-Pirouette')).toBe('Meloetta-Pirouette');
        expect(battleFormeSpecies('Minior-Blue')).toBeUndefined();
        expect(isBattleFormeOf('Aegislash', 'Aegislash-Blade')).toBe(true);
        expect(isBattleFormeOf('Pikachu', 'Aegislash-Blade')).toBe(false);
    });

    it('draws each forme in its own art where SpriteCollab has it, Minior-Meteor as its Core', () => {
        for (const forme of ['Wishiwashi-School', 'Morpeko-Hangry', 'Palafin-Hero', 'Aegislash-Blade', 'Terapagos-Terastal']) {
            expect(formeFormVariant(forme), forme).not.toBeNull();
        }
        expect(formeFormVariant('Minior-Meteor')).toBeNull();
    });
});

describe('Schooling and Shields Down read the HP', () => {
    it('a Wishiwashi schools above a quarter and goes back to Solo at a quarter or below', () => {
        const leader = leaderOf('Wishiwashi');
        const { formeAt, messages, changed } = makeEngine(leader);
        const solo = createEntityStats('Wishiwashi', LEVEL);

        expect(formeAt(leader, 'floorEntry')).toBe(true);
        expect(leader.formeSpecies).toBe('Wishiwashi-School');
        expect(leader.stats.atk).toBeGreaterThan(solo.atk * 3);
        expect(leader.stats.hp).toBe(leader.stats.maxHp);
        expect(messages).toContain('Wishiwashi changed into its School Form!');

        atShare(leader, BALANCE.abilities.schoolingHpFraction);
        expect(formeAt(leader, 'turnEnd')).toBe(true);
        expect(leader.formeSpecies).toBeUndefined();
        expect(leader.stats.atk).toBe(solo.atk);
        expect(messages).toContain('Wishiwashi changed into its Solo Form!');
        // Nothing more at the same HP.
        expect(formeAt(leader, 'turnEnd')).toBe(false);
        expect(changed).toEqual(['player:Wishiwashi-School', 'player:base']);
    });

    it('a Minior is a Meteor above half, and only the Meteor keeps a major status off', () => {
        const leader = leaderOf('Minior');
        const { formeAt } = makeEngine(leader);
        expect(abilityBlocksStatus(leader, 'poison')).toBe(false);
        expect(formeAt(leader, 'turnEnd')).toBe(true);
        expect(leader.formeSpecies).toBe('Minior-Meteor');
        expect(abilityBlocksStatus(leader, 'poison')).toBe(true);
        expect(abilityBlocksStatus(leader, 'napping')).toBe(true);
        expect(abilityBlocksStatus(leader, 'confusion')).toBe(false);
        atShare(leader, BALANCE.abilities.shieldsDownHpFraction);
        expect(formeAt(leader, 'turnEnd')).toBe(true);
        expect(leader.formeSpecies).toBeUndefined();
        expect(abilityBlocksStatus(leader, 'poison')).toBe(false);
    });

    it('a wild holder stays in the forme it appeared in', () => {
        const leader = leaderOf('Rattata');
        const wild = body({ id: 'wild', speciesName: 'Wishiwashi' });
        const { formeAt, changed } = makeEngine(leader, [wild]);
        expect(abilityFormeAt(wild, 'floorEntry')?.forme).toBe('Wishiwashi-School');
        expect(formeAt(wild, 'floorEntry')).toBe(false);
        expect(wild.formeSpecies).toBeUndefined();
        expect(changed).toEqual([]);
    });

    it('another species given the ability changes nothing', () => {
        const leader = leaderOf('Rattata');
        leader.stats.ability = 'Schooling';
        expect(abilityFormeAt(leader, 'floorEntry')).toBeNull();
    });
});

describe('Hunger Switch flips each turn, quietly', () => {
    it('Full Belly → Hangry → Full Belly, with no line, and Aura Wheel follows', () => {
        const leader = leaderOf('Morpeko', ['Aura Wheel']);
        const foe = rattata();
        const { formeAt, messages, changed, context } = makeEngine(leader, [foe]);
        const auraWheel = getPMDMove('Aura Wheel');
        expect(strikeMoveType(leader, auraWheel, context).effectType).toBe('Electric');

        expect(formeAt(leader, 'turnEnd')).toBe(true);
        expect(leader.formeSpecies).toBe('Morpeko-Hangry');
        const hangry = strikeMoveType(leader, auraWheel, context);
        expect(hangry.effectType).toBe('Dark');
        expect(hangry.formeType).toBe('Dark');
        // The calc is told the type too, so its own steps read Dark.
        expect(strikeDamageContext(leader, foe, 'Aura Wheel', {}, context, false).moveType).toBe('Dark');

        expect(formeAt(leader, 'turnEnd')).toBe(true);
        expect(leader.formeSpecies).toBeUndefined();
        expect(changed).toEqual(['player:Morpeko-Hangry:quiet', 'player:base:quiet']);
        expect(messages.filter(line => line.includes('Morpeko'))).toEqual([]);
        // Nothing at floor entry: the flip is the end of a turn's.
        expect(abilityFormeAt(leader, 'floorEntry')).toBeNull();
    });
});

describe('Zero to Hero and Tera Shift are for good', () => {
    it('a Palafin becomes a Hero as it leaves a floor, and stays one', () => {
        const leader = leaderOf('Palafin');
        const { engine, formeAt } = makeEngine(leader);
        expect(formeAt(leader, 'floorEntry')).toBe(false);
        expect(formeAt(leader, 'turnEnd')).toBe(false);
        engine.regenerateOnLeaving('team');
        expect(leader.formeSpecies).toBe('Palafin-Hero');
        expect(leader.stats.atk).toBeGreaterThan(createEntityStats('Palafin', LEVEL).atk);
        expect(abilityFormeAt(leader, 'leavingFloor')).toBeNull();
    });

    it('a Terapagos takes its Terastal Form as a floor begins, and its ability with it', () => {
        const leader = leaderOf('Terapagos');
        const { formeAt } = makeEngine(leader);
        expect(formeAt(leader, 'floorEntry')).toBe(true);
        expect(leader.formeSpecies).toBe('Terapagos-Terastal');
        expect(leader.stats.ability).toBe('Tera Shell');
        expect(abilityFormeAt(leader, 'floorEntry')).toBeNull();
    });
});

describe('Stance Change', () => {
    it('takes Blade Forme before a damaging move, so the hit is worked out with Blade stats', () => {
        const leader = leaderOf('Aegislash', ['Shadow Claw', "King's Shield"]);
        const foe = rattata();
        const shieldAtk = leader.stats.atk;
        const { context, changed } = makeEngine(leader, [foe]);

        const results = CombatResolver.resolve(leader, { type: 'attack', moveName: 'Shadow Claw', direction: 'right' }, context);

        expect(leader.formeSpecies).toBe('Aegislash-Blade');
        expect(leader.stats.atk).toBeGreaterThan(shieldAtk);
        expect(changed).toEqual(['player:Aegislash-Blade']);
        // The hit read the Blade body: a Shield-stat roll would be smaller.
        expect(results[0].damage).toBeGreaterThan(0);
        expect(strikeSpeciesOf(leader)).toBe('Aegislash-Blade');
    });

    it('the regular attack is a damaging use; King\'s Shield takes it back to Shield Forme', () => {
        const leader = leaderOf('Aegislash', ["King's Shield"]);
        expect(abilityStanceForme(leader, undefined, true)?.forme).toBe('Aegislash-Blade');
        leader.formeSpecies = 'Aegislash-Blade';
        expect(abilityStanceForme(leader, "King's Shield", false)?.forme).toBe('Aegislash');
        expect(abilityStanceForme(leader, 'Swords Dance', false)).toBeNull();
        expect(abilityStanceForme(leader, 'Shadow Claw', true)).toBeNull();
    });
});

describe('the damage roll reads the forme species', () => {
    it('a School Wishiwashi weighs what the School weighs to Low Kick', () => {
        const school = body({ id: 'w', speciesName: 'Wishiwashi', formeSpecies: 'Wishiwashi-School', position: { x: 2, y: 1 } });
        const kicker = body({ id: 'k', speciesName: 'Machop' });
        const context = makeEngine(kicker, [school]).context;
        const damage = (target: string) =>
            calculatePMDDamage('Machop', target, 'Low Kick', strikeDamageContext(kicker, school, 'Low Kick', {}, context, false)).damage[1];
        // 0.3 kg alone, 78.6 kg as a school: Low Kick's power climbs with it.
        expect(damage(strikeSpeciesOf(school))).toBeGreaterThan(damage('Wishiwashi'));
    });
});

describe('the dojo seal', () => {
    it('lets an ability forme through for its own species only', () => {
        const decl = (species: string) =>
            ({ species, dexNo: 1, mirror: { level: 30, xp: 0, iq: 0, moves: ['Tackle'], heldItem: null, statBoosts: { atk: 0, def: 0, spAtk: 0, spDef: 0 } } }) as unknown as SealDeclaration;
        expect(sealedForme(decl('Wishiwashi'), 'wishiwashi-school')).toBe('Wishiwashi-School');
        expect(sealedForme(decl('Rattata'), 'Wishiwashi-School')).toBe('');
        expect(sealedForme(decl('Meloetta'), 'Meloetta-Pirouette')).toBe('');
    });
});
