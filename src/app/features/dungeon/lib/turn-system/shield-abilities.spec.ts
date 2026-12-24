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
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';
import {
    abilityGulpCatch,
    abilityShieldIsBroken,
    abilityShieldRestores,
    abilityShieldsHit,
    abilityStateForme,
    applyAbilityFormeAfter,
    resolveDefenderOnHit,
    type AbilityHitHooks,
} from './ability-engine';
import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { holdsIllusion, speciesHoldsIllusion, teamIllusionGuise, wildIllusionGuise } from './illusion';
import { who } from './log-ref';
import { replicatedHitsFromResults } from './replicated-hits';
import { sealPresence } from './sealed-fighter';
import { TurnEngine } from './turn-engine';
import type { SealDeclaration } from '../../../multiplayer/lib/dojo-seal';
import { specRooms } from '../../../../../testing/spec-rooms';

/**
 * One-hit shields and disguises (#6486, part 19): Disguise and Ice Face take
 * the first hit of a floor in their holder's place, Gulp Missile spits what
 * Surf or Dive caught at whoever hits its holder, and Illusion draws and
 * names its holder as somebody else until a hit takes HP off it.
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

function foeOf(species: string, moves: string[] = ['Tackle']): DungeonEntity {
    return body({ id: 'foe', speciesName: species, position: { x: 3, y: 2 }, direction: 'left', moves });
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
    const dropped: string[] = [];
    engine.onIllusionDropped = entity => dropped.push(entity.id);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getRoomIndex: specRooms(1),
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        changeForme: (target, formeSpecies, quiet) => engine.changeForme(target, formeSpecies, quiet),
        dropIllusion: target => engine.dropIllusion(target),
    };
    return { engine, context, messages, changed, dropped };
}

/** One use of `moveName` (absent: the regular attack) by `attacker`, facing right or left at its target. */
function strike(attacker: DungeonEntity, context: TurnEngineContext, moveName?: string) {
    const direction = attacker.isPlayer ? 'right' : 'left';
    return CombatResolver.resolve(attacker, { type: 'attack', moveName, direction }, context);
}

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('the rows', () => {
    it('gives each ability its mechanic, with the tuned numbers', () => {
        expect(PMD_ABILITY_EFFECTS['Disguise']?.mechanic).toEqual({
            kind: 'hitShield',
            on: 'any',
            chipFraction: BALANCE.abilities.disguiseChipFraction,
            brokenForme: 'Mimikyu-Busted',
        });
        expect(PMD_ABILITY_EFFECTS['Ice Face']?.mechanic).toEqual({
            kind: 'hitShield',
            on: 'physical',
            restoredIn: 'hail',
            brokenForme: 'Eiscue-Noice',
        });
        expect(PMD_ABILITY_EFFECTS['Gulp Missile']?.mechanic).toMatchObject({
            kind: 'gulpMissile',
            moves: ['Surf', 'Dive'],
            damageFraction: BALANCE.abilities.gulpMissileDamageFraction,
            gorgingAtOrBelow: BALANCE.abilities.gulpMissileGorgingHpFraction,
        });
        expect(PMD_ABILITY_EFFECTS['Illusion']?.mechanic).toEqual({ kind: 'illusion' });
    });

    it('pairs each shield and catch with its species, every forme a dex species holding the ability', () => {
        for (const [ability, formes] of [
            ['Disguise', ['Mimikyu', 'Mimikyu-Busted']],
            ['Ice Face', ['Eiscue', 'Eiscue-Noice']],
            ['Gulp Missile', ['Cramorant', 'Cramorant-Gulping', 'Cramorant-Gorging']],
        ] as const) {
            expect(abilityFormePair(ability)?.base.species).toBe(formes[0]);
            for (const forme of formes) {
                expect(Object.values(getPMDSpecies(forme)!.abilities), forme).toContain(ability);
                // On the wire in the table's spelling, as part 18's formes are.
                expect(battleFormeSpecies(forme.toLowerCase()), forme).toBe(forme);
                expect(isBattleFormeOf(formes[0], forme), forme).toBe(true);
            }
        }
        expect(isBattleFormeOf('Mimikyu', 'Cramorant-Gorging')).toBe(false);
        // SpriteCollab draws the busted and bare faces; Cramorant's catches
        // are drawn in its own art.
        expect(formeFormVariant('Mimikyu-Busted')).not.toBeNull();
        expect(formeFormVariant('Eiscue-Noice')).not.toBeNull();
        expect(formeFormVariant('Cramorant-Gulping')).toBeNull();
    });
});

describe('Disguise', () => {
    it("takes a wild Mimikyu's first hit for an eighth of its HP, and the next hit lands", () => {
        const leader = leaderOf('Machop');
        const mimikyu = foeOf('Mimikyu');
        const { context, messages, changed } = makeEngine(leader, [mimikyu]);
        const chip = Math.floor(mimikyu.stats.maxHp * BALANCE.abilities.disguiseChipFraction);

        const [first] = strike(leader, context);
        expect(first.hit).toBe(true);
        expect(first.damage).toBe(chip);
        expect(mimikyu.stats.hp).toBe(mimikyu.stats.maxHp - chip);
        expect(mimikyu.stats.shieldBroken).toBe(true);
        expect(first.abilityForme).toBe('Mimikyu-Busted');
        expect(messages).toContain("Mimikyu's Disguise took the hit in its place!");
        // A wild one keeps its look.
        expect(mimikyu.formeSpecies).toBeUndefined();
        expect(changed).toEqual([]);

        const [second] = strike(leader, context);
        expect(second.abilityForme).toBeUndefined();
        expect(messages.filter(line => line.includes('took the hit in its place'))).toHaveLength(1);
        expect(abilityShieldsHit(mimikyu, leader, null, true)).toBeNull();
    });

    it('busts a team Mimikyu into its Busted Form, and a new floor puts the disguise back on', () => {
        const mimikyu = leaderOf('Mimikyu');
        const foe = foeOf('Rattata');
        const { context, changed, engine } = makeEngine(mimikyu, [foe]);
        strike(foe, context);
        expect(mimikyu.stats.shieldBroken).toBe(true);
        expect(mimikyu.formeSpecies).toBe('Mimikyu-Busted');
        expect(changed).toEqual(['player:Mimikyu-Busted']);
        // The stairs clear the state; the floor's start re-forms the body.
        mimikyu.stats.shieldBroken = undefined;
        (engine as unknown as { applyAbilityStateForme(b: DungeonEntity): void }).applyAbilityStateForme(mimikyu);
        expect(mimikyu.formeSpecies).toBeUndefined();
    });

    it("never stops a Mold Breaker's hit", () => {
        const leader = leaderOf('Machop');
        leader.stats.ability = 'Mold Breaker';
        leader.stats.secondAbility = undefined;
        const mimikyu = foeOf('Mimikyu');
        const { context } = makeEngine(leader, [mimikyu]);
        const [hit] = strike(leader, context);
        expect(hit.abilityForme).toBeUndefined();
        expect(mimikyu.stats.shieldBroken).toBeUndefined();
    });

    it('is a Mimikyu’s alone', () => {
        const other = foeOf('Rattata');
        other.stats.ability = 'Disguise';
        expect(abilityShieldsHit(other, leaderOf('Machop'), null, true)).toBeNull();
    });
});

describe('Ice Face', () => {
    it('lets a special move through and stops a physical one cold', () => {
        const leader = leaderOf('Machop', ['Water Gun']);
        const eiscue = foeOf('Eiscue');
        expect(abilityShieldsHit(eiscue, leader, { category: 'Special' }, false)).toBeNull();
        const shield = abilityShieldsHit(eiscue, leader, { category: 'Physical' }, false);
        expect(shield).toEqual({ ability: 'Ice Face', chip: 0, brokenForme: 'Eiscue-Noice' });
        // The regular attack is a physical blow.
        expect(abilityShieldsHit(eiscue, leader, null, true)).not.toBeNull();

        const { context } = makeEngine(leader, [eiscue]);
        const [hit] = strike(leader, context);
        expect(hit.damage).toBe(0);
        expect(eiscue.stats.hp).toBe(eiscue.stats.maxHp);
        expect(eiscue.stats.shieldBroken).toBe(true);
    });

    it('melts a team Eiscue to its Noice Face, and hail freezes it back on', () => {
        const eiscue = leaderOf('Eiscue');
        const foe = foeOf('Rattata');
        const iceDef = eiscue.stats.def;
        const { context, engine, messages } = makeEngine(eiscue, [foe]);
        strike(foe, context);
        expect(eiscue.formeSpecies).toBe('Eiscue-Noice');
        expect(eiscue.stats.def).toBeLessThan(iceDef);
        expect(abilityShieldRestores(eiscue, 'sunny')).toBeNull();
        expect(abilityShieldRestores(eiscue, 'hail')).toEqual({ ability: 'Ice Face', forme: 'Eiscue' });

        (engine as unknown as { restoreAbilityShield(b: DungeonEntity, w: string): void }).restoreAbilityShield(eiscue, 'hail');
        expect(eiscue.stats.shieldBroken).toBeUndefined();
        expect(eiscue.formeSpecies).toBeUndefined();
        expect(eiscue.stats.def).toBe(iceDef);
        expect(messages).toContain("Eiscue's Ice Face was restored!");
    });
});

describe('Gulp Missile', () => {
    it('catches an Arrokuda above half its HP and a Pikachu at half or below, with Surf or Dive only', () => {
        const cramorant = leaderOf('Cramorant', ['Surf']);
        expect(abilityGulpCatch(cramorant, 'Surf')).toEqual({ ability: 'Gulp Missile', forme: 'Cramorant-Gulping', high: true });
        expect(abilityGulpCatch(cramorant, 'Dive')?.forme).toBe('Cramorant-Gulping');
        expect(abilityGulpCatch(cramorant, 'Water Gun')).toBeNull();
        cramorant.stats.hp = Math.floor(cramorant.stats.maxHp * BALANCE.abilities.gulpMissileGorgingHpFraction);
        expect(abilityGulpCatch(cramorant, 'Surf')?.forme).toBe('Cramorant-Gorging');
        cramorant.stats.gulpMissile = 'Cramorant-Gulping';
        expect(abilityGulpCatch(cramorant, 'Surf')).toBeNull();
    });

    it("fills a team Cramorant's mouth when it uses Surf", () => {
        const cramorant = leaderOf('Cramorant', ['Surf']);
        const foe = foeOf('Rattata');
        const { context, messages, changed } = makeEngine(cramorant, [foe]);
        strike(cramorant, context, 'Surf');
        expect(cramorant.stats.gulpMissile).toBe('Cramorant-Gulping');
        expect(cramorant.formeSpecies).toBe('Cramorant-Gulping');
        expect(changed).toEqual(['player:Cramorant-Gulping:quiet']);
        expect(messages).toContain('Cramorant came up with an Arrokuda in its mouth!');
    });

    it('spits an Arrokuda at its attacker: a quarter of its HP and a stage of Defense, and the mouth is empty', () => {
        const cramorant = leaderOf('Cramorant', ['Surf']);
        cramorant.stats.gulpMissile = 'Cramorant-Gulping';
        cramorant.formeSpecies = 'Cramorant-Gulping';
        const foe = foeOf('Rattata');
        const { context, messages } = makeEngine(cramorant, [foe]);
        const [hit] = strike(foe, context);
        expect(foe.stats.hp).toBe(foe.stats.maxHp - Math.floor(foe.stats.maxHp * BALANCE.abilities.gulpMissileDamageFraction));
        expect(foe.stats.statStages.def).toBeLessThan(10);
        expect(cramorant.stats.gulpMissile).toBeUndefined();
        expect(cramorant.formeSpecies).toBeUndefined();
        expect(hit.abilityForme).toBe('Cramorant');
        expect(messages).toContain('Cramorant spat its catch at Rattata with Gulp Missile!');
    });

    it('spits a Pikachu that paralyzes, and Magic Guard keeps the HP off', () => {
        const cramorant = foeOf('Cramorant');
        cramorant.stats.gulpMissile = 'Cramorant-Gorging';
        const attacker = leaderOf('Clefable');
        attacker.stats.ability = 'Magic Guard';
        attacker.stats.secondAbility = undefined;
        const applied: string[] = [];
        const hooks: AbilityHitHooks = {
            rng: () => 0.5,
            applyStatus: (entity, status) => {
                applied.push(`${entity.id}:${status}`);
                return true;
            },
            dealRecoil: entity => {
                applied.push(`${entity.id}:recoil`);
            },
            addMessage: () => undefined,
        };
        resolveDefenderOnHit(attacker, cramorant, null, 5, hooks, { regular: true });
        expect(applied).toEqual(['player:paralysis']);
        expect(cramorant.stats.gulpMissile).toBeUndefined();
    });
});

describe('the wire: what a hit left the ability in', () => {
    it('rides the hit, and every copy spends the shield or empties the mouth', () => {
        const leader = leaderOf('Machop');
        const mimikyu = foeOf('Mimikyu');
        const { context } = makeEngine(leader, [mimikyu]);
        const results = strike(leader, context);
        const [hit] = replicatedHitsFromResults(results, { entityById: id => (id === mimikyu.id ? mimikyu : undefined) });
        expect(hit.formeAfter).toBe('Mimikyu-Busted');

        const copy = foeOf('Mimikyu');
        CombatResolver.applyReplicatedHit(leader, copy, 'Tackle', hit, false, makeEngine(leaderOf('Machop'), [copy]).context);
        expect(copy.stats.shieldBroken).toBe(true);
        expect(abilityShieldIsBroken(copy)).toBe(true);

        const bird = foeOf('Cramorant');
        bird.stats.gulpMissile = 'Cramorant-Gorging';
        expect(applyAbilityFormeAfter(bird, 'Cramorant')).toBe(true);
        expect(bird.stats.gulpMissile).toBeUndefined();
        expect(applyAbilityFormeAfter(bird, 'Mimikyu-Busted')).toBe(false);
    });

    it("reads a teammate player's broken forme as a spent shield", () => {
        const mirror = foeOf('Mimikyu');
        mirror.formeSpecies = 'Mimikyu-Busted';
        expect(abilityShieldIsBroken(mirror)).toBe(true);
        expect(abilityStateForme(foeOf('Mimikyu'))).toBe('Mimikyu');
    });
});

describe('Illusion', () => {
    const POOL = [{ name: 'Pikachu' }, { name: 'Zorua' }, { name: 'Rattata' }, { name: 'Pikachu' }];

    it('dresses a wild Zorua or Zoroark as another species of its floor, the same on every client', () => {
        expect(speciesHoldsIllusion('Zoroark')).toBe(true);
        expect(speciesHoldsIllusion('Rattata')).toBe(false);
        const guise = wildIllusionGuise('Zoroark', POOL, 1234, 'enemy-3');
        expect(['Pikachu', 'Rattata']).toContain(guise?.species);
        expect(guise?.name).toBe(guise?.species);
        expect(wildIllusionGuise('Zoroark', POOL, 1234, 'enemy-3')).toEqual(guise);
        // Every species of the table turns up for some body.
        const worn = new Set(Array.from({ length: 40 }, (_, i) => wildIllusionGuise('Zorua', POOL, 99, `enemy-${i}`)?.species));
        expect(worn).toEqual(new Set(['Pikachu', 'Rattata']));
        expect(wildIllusionGuise('Rattata', POOL, 1234, 'enemy-3')).toBeUndefined();
        expect(wildIllusionGuise('Zorua', [{ name: 'Zoroark' }], 1234, 'enemy-3')).toBeUndefined();
    });

    it('dresses a team holder as the last other member of its team, as its player names it', () => {
        const zoroark = leaderOf('Zoroark');
        const pikachu = body({ id: 'ally-1', speciesName: 'Pikachu', isAlly: true, nickname: 'Sparky' });
        const eevee = body({ id: 'ally-2', speciesName: 'Eevee', isAlly: true });
        expect(holdsIllusion(zoroark)).toBe(true);
        expect(teamIllusionGuise(zoroark, [zoroark, pikachu, eevee])).toEqual({ species: 'Eevee', name: 'Eevee' });
        eevee.stats.hp = 0;
        expect(teamIllusionGuise(zoroark, [zoroark, pikachu, eevee])).toEqual({ species: 'Pikachu', name: 'Sparky' });
        expect(teamIllusionGuise(zoroark, [zoroark])).toBeUndefined();
        expect(teamIllusionGuise(pikachu, [zoroark, pikachu])).toBeUndefined();
        // A Zoroark that Mummy reached holds Mummy alone (#6486, part 17).
        zoroark.stats.abilityOverride = 'Mummy';
        expect(holdsIllusion(zoroark)).toBe(false);
    });

    it('names a foe or another player by its guise, and our own team as it is', () => {
        const foe = foeOf('Zoroark');
        foe.stats.illusion = { species: 'Pikachu', name: 'Pikachu' };
        expect(who(foe).name).toBe('Pikachu');
        const leader = leaderOf('Zoroark');
        leader.stats.illusion = { species: 'Eevee', name: 'Eevee' };
        expect(who(leader).name).toBe('Zoroark');
        const mirror = body({ id: 'peer-b', speciesName: 'Zoroark', isAlly: true, isRemotePeer: true });
        mirror.stats.illusion = { species: 'Eevee', name: 'Eevee' };
        expect(who(mirror).name).toBe('Eevee');
    });

    it('drops the guise on a hit that takes HP, says who it was, and redraws it', () => {
        const leader = leaderOf('Machop');
        const zoroark = foeOf('Zoroark');
        zoroark.stats.illusion = { species: 'Pikachu', name: 'Pikachu' };
        const { context, messages, dropped } = makeEngine(leader, [zoroark]);
        const [hit] = strike(leader, context);
        expect(hit.damage).toBeGreaterThan(0);
        expect(zoroark.stats.illusion).toBeUndefined();
        expect(dropped).toEqual(['foe']);
        expect(messages).toContain('Pikachu was really Zoroark! Its Illusion wore off!');
        // The hit's own lines named the guise it struck.
        expect(messages.some(line => line.startsWith('Pikachu took'))).toBe(true);
    });

    it("drops a Hallucination guise the same way, off a body with no Illusion (doc 95 §3)", () => {
        const leader = leaderOf('Machop');
        const rattata = foeOf('Rattata');
        rattata.stats.illusion = { species: 'Pikachu', name: 'Pikachu' };
        const { context, messages, dropped } = makeEngine(leader, [rattata]);
        strike(leader, context);
        expect(rattata.stats.illusion).toBeUndefined();
        expect(dropped).toEqual(['foe']);
        expect(messages).toContain('Pikachu was really Rattata! Its Illusion wore off!');
    });

    it('drops it on every copy the hit is told to', () => {
        const copy = foeOf('Zoroark');
        copy.stats.illusion = { species: 'Pikachu', name: 'Pikachu' };
        const leader = leaderOf('Machop');
        const { context, dropped } = makeEngine(leader, [copy]);
        CombatResolver.applyReplicatedHit(leader, copy, 'Tackle', { damage: 0 }, false, context);
        expect(copy.stats.illusion).toBeDefined();
        CombatResolver.applyReplicatedHit(leader, copy, 'Tackle', { damage: 4 }, false, context);
        expect(copy.stats.illusion).toBeUndefined();
        expect(dropped).toEqual(['foe']);
    });

    it('lets a sealed seat wear a guise only when its declared species holds Illusion', () => {
        const decl = (species: string) =>
            ({ species, dexNo: 1, mirror: { level: 30, xp: 0, iq: 0, moves: ['Tackle'], heldItem: null, statBoosts: { atk: 0, def: 0, spAtk: 0, spDef: 0 } } }) as unknown as SealDeclaration;
        const presence = { hp: 50, maxHp: 50, il: 'Pikachu' };
        expect(sealPresence(presence, decl('Zoroark')).il).toBe('Pikachu');
        expect(sealPresence(presence, decl('Rattata')).il).toBe('');
        expect(sealPresence({ hp: 50, maxHp: 50 }, decl('Zoroark'))).not.toHaveProperty('il');
    });
});
