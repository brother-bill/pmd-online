import { describe, expect, it } from 'vitest';

import type { SealDeclaration } from '../../../multiplayer/lib/dojo-seal';
import type { CombatSheet } from '../../../multiplayer/lib/protocol';
import { applyCombatSheet, applyPeerPresenceToMirror } from './remote-peer-entity';
import { createEntityStats } from './entity-stats-factory';
import type { PermanentStat } from '../../../../shared/config/item-registry';
import { boostLimit } from '../../../../shared/lib/permanent-boosts/boost-limits';
import {
    buildSealedFighter,
    sealCombatSheet,
    sealPresence,
    sealedBonusCeiling,
    sealedForme,
    sealedLevel,
    sealedStats,
} from './sealed-fighter';

/**
 * Doc 62 §10.6 lane 6: a sheet can never exceed the declaration. Each case
 * is one way a seat's own client could ask for more than its seal backs
 * (more levels, more moves, bigger boosts, another Pokémon) and the fold
 * that comes back is no more than the declared fighter.
 */

/** A Lv 30 Charizard with two vitamins, a Power Band, and three moves. */
function declaration(overrides: Partial<SealDeclaration['mirror']> = {}): SealDeclaration {
    return {
        pokemonId: 'roster-1',
        species: 'Charizard',
        dexNo: 6,
        shiny: false,
        mirror: {
            level: 30,
            xp: 1200,
            moves: ['Ember', 'Scratch', 'Growl'],
            iq: 40,
            heldItem: 'power_band',
            statBoosts: { atk: 2, def: 1, spAtk: 0, spDef: 0, speed: 0, maxHp: 3 },
            ...overrides,
        },
    };
}

/** What a seat that inflates everything would send. */
const inflated: CombatSheet = {
    species: 'Mewtwo',
    megaForme: 'Mega-X',
    level: 100,
    hp: 900,
    maxHp: 999,
    atk: 500,
    def: 500,
    spAtk: 500,
    spDef: 500,
    speed: 500,
    combatBonuses: { atk: 99, def: 99, spAtk: 99, spDef: 99 },
    moves: ['Psystrike', 'Ember', 'Fire Blast', 'Scratch'],
    moveLinks: [true, false, true, false],
    pp: [
        { current: 10, max: 10 },
        { current: 20, max: 25 },
        { current: 5, max: 5 },
        { current: 30, max: 35 },
    ],
};

describe('the limit on permanent boosts (owner, 2026-12-29)', () => {
    const most = (stat: PermanentStat) => boostLimit('Charizard', stat);
    const over = declaration({ statBoosts: { atk: 9000, def: 9000, spAtk: 9000, spDef: 9000, speed: 90, maxHp: 9000 } });
    const full = declaration({
        statBoosts: { atk: most('atk'), def: most('def'), spAtk: most('spAtk'), spDef: most('spDef'), speed: 0, maxHp: most('maxHp') },
    });

    it('a declaration above it is the fighter at it, whatever its seal signed', () => {
        expect(sealedStats(over)).toEqual(sealedStats(full));
        expect(sealedBonusCeiling(over)).toEqual(sealedBonusCeiling(full));
        expect(sealedStats(over).speed).toBe(createEntityStats('Charizard', 30).speed);
    });

    it('nor does a sheet get past it through a declaration above it', () => {
        const mirror = buildSealedFighter('peer-x', over, undefined, { x: 1, y: 1 });
        applyCombatSheet(mirror, sealCombatSheet({ ...inflated, atk: 9000, combatBonuses: { atk: 9000 } }, over));
        expect(mirror.stats.atk).toBeLessThanOrEqual(sealedStats(full).atk);
        expect(mirror.stats.combatBonuses!.atk).toBe(sealedBonusCeiling(full).atk);
    });
});

describe('sealCombatSheet: a sheet never exceeds the declaration', () => {
    it('drops the move ranks: a bout on the mat is fought at rank 1 (doc 87 §4)', () => {
        const sealed = sealCombatSheet({ ...inflated, moveRanks: [5, 5, 5, 5] }, declaration());
        expect(sealed).not.toHaveProperty('moveRanks');
        const mirror = buildSealedFighter('peer-x', declaration(), undefined, { x: 1, y: 1 });
        applyCombatSheet(mirror, sealed);
        expect(mirror.moveRanks).toBeUndefined();
    });

    it('drops a type an exclusive item gave: a spar has no bag (doc 88 §8 EX-6g)', () => {
        expect(sealCombatSheet({ ...inflated, typeShift: 'Ghost' }, declaration())).not.toHaveProperty('typeShift');
        expect(sealPresence({ hp: 7, maxHp: 50, ty: 'Ghost' }, declaration()).ty).toBe('');
        expect(sealPresence({ hp: 7, maxHp: 50 }, declaration())).not.toHaveProperty('ty');
    });

    it('pins the species: a seat cannot field another Pokémon', () => {
        expect(sealCombatSheet(inflated, declaration()).species).toBe('Charizard');
        // A sheet that names nothing still names the declared species, so a
        // fold cannot keep a species a mirror was given elsewhere.
        expect(sealCombatSheet({}, declaration()).species).toBe('Charizard');
    });

    it('clamps an over-level sheet to the attested level, then to the cap', () => {
        expect(sealCombatSheet(inflated, declaration()).level).toBe(30);
        expect(sealCombatSheet(inflated, declaration(), 25).level).toBe(25);
        // A cap above the attested level does not raise it.
        expect(sealCombatSheet(inflated, declaration(), 50).level).toBe(30);
        // A sheet with no level fights at the sealed one.
        expect(sealCombatSheet({}, declaration(), 25).level).toBe(25);
    });

    it('drops extra moves, and their links and PP with them, slot for slot', () => {
        const sealed = sealCombatSheet(inflated, declaration());
        expect(sealed.moves).toEqual(['Ember', 'Scratch']);
        expect(sealed.moveLinks).toEqual([false, false]);
        expect(sealed.pp).toEqual([{ current: 20, max: 25 }, { current: 30, max: 35 }]);
    });

    it('drops a repeated move: four slots of one declared move are one', () => {
        const sealed = sealCombatSheet({ moves: ['Ember', 'Ember', 'Ember', 'Ember'] }, declaration());
        expect(sealed.moves).toEqual(['Ember']);
    });

    it('clamps inflated flat bonuses to the declared vitamins plus the declared band', () => {
        // Power Band: +10 Atk. Vitamins: +2 Atk, +1 Def.
        expect(sealCombatSheet(inflated, declaration()).combatBonuses).toEqual({
            atk: 12, def: 1, spAtk: 0, spDef: 0,
        });
        // Without the band, only the vitamins.
        expect(sealCombatSheet(inflated, declaration({ heldItem: null })).combatBonuses).toEqual({
            atk: 2, def: 1, spAtk: 0, spDef: 0,
        });
    });

    it('clamps raw stats and max HP to the declared body at the sealed level', () => {
        const decl = declaration();
        const body = sealedStats(decl, 25);
        const sealed = sealCombatSheet(inflated, decl, 25);
        expect(sealed.atk).toBe(body.atk);
        expect(sealed.def).toBe(body.def);
        expect(sealed.speed).toBe(body.speed);
        expect(sealed.maxHp).toBe(body.maxHp);
        expect(sealed.hp).toBe(body.maxHp);
        // The vitamins and the band are in that body, and the level is the cap's.
        const bare = createEntityStats('Charizard', 25);
        expect(body.atk).toBe(bare.atk + 2 + 10);
        expect(body.maxHp).toBe(bare.maxHp + 3);
    });

    it('pins the forme: a mega the declaration cannot reach is base', () => {
        expect(sealCombatSheet(inflated, declaration()).megaForme).toBe('');
        // Holding Charizardite X, Mega-X is reachable and stands; Mega-Y is not.
        const stone = declaration({ heldItem: 'charizardite_x' });
        expect(sealCombatSheet({ megaForme: 'Mega-X' }, stone).megaForme).toBe('Mega-X');
        expect(sealCombatSheet({ megaForme: 'Mega-Y' }, stone).megaForme).toBe('');
        // A sheet that says nothing about its forme says nothing after.
        expect(sealCombatSheet({}, stone).megaForme).toBeUndefined();
    });

    it('lets a sheet BELOW the declaration through as sent', () => {
        const low: CombatSheet = {
            species: 'Charizard', level: 12, hp: 4, maxHp: 30, atk: 9,
            combatBonuses: { atk: 0 }, moves: ['Growl'], moveLinks: [false],
        };
        expect(sealCombatSheet(low, declaration())).toEqual(low);
    });

    it('leaves what is not a declared value alone: statuses, stages, ability, IQ skills', () => {
        const sheet: CombatSheet = {
            statuses: ['Burn'], statStages: { atk: 12 }, ability: 'Blaze', iqSkills: ['Brick Tough'],
        };
        const sealed = sealCombatSheet(sheet, declaration());
        expect(sealed.statuses).toEqual(['Burn']);
        expect(sealed.statStages).toEqual({ atk: 12 });
        expect(sealed.ability).toBe('Blaze');
        expect(sealed.iqSkills).toEqual(['Brick Tough']);
    });

    it('folds through applyCombatSheet into exactly the declared fighter', () => {
        const decl = declaration();
        const fighter = buildSealedFighter('peer-b', decl, 25, { x: 2, y: 2 });
        applyCombatSheet(fighter, sealCombatSheet(inflated, decl, 25), 25);
        expect(fighter.speciesName).toBe('Charizard');
        expect(fighter.megaForme).toBeUndefined();
        expect(fighter.stats.level).toBe(25);
        expect(fighter.moves).toEqual(['Ember', 'Scratch']);
        expect(fighter.stats.combatBonuses).toEqual({ atk: 12, def: 1, spAtk: 0, spDef: 0 });
        expect(fighter.stats.types).toEqual(createEntityStats('Charizard', 25).types);
    });
});

describe('buildSealedFighter', () => {
    it('is the declared Pokémon at min(attested level, cap), with its moves, item and body', () => {
        const decl = declaration();
        const fighter = buildSealedFighter('peer-b', decl, 25, { x: 4, y: 5 });
        expect(fighter.peerId).toBe('peer-b');
        expect(fighter.position).toEqual({ x: 4, y: 5 });
        expect(fighter.speciesName).toBe('Charizard');
        expect(fighter.stats.level).toBe(25);
        expect(fighter.moves).toEqual(['Ember', 'Scratch', 'Growl']);
        expect(fighter.heldItem).toBe('power_band');
        expect(fighter.stats).toEqual(sealedStats(decl, 25));
        // Capped, it banks no XP toward a level it may not reach.
        expect(fighter.stats.xp).toBeUndefined();
        expect(buildSealedFighter('peer-b', decl, undefined, { x: 0, y: 0 }).stats.xp).toBe(1200);
    });

    it('takes the level as attested when there is no cap', () => {
        expect(sealedLevel(declaration(), undefined)).toBe(30);
        expect(sealedLevel(declaration(), 10)).toBe(10);
    });
});

describe('sealPresence: presence folds no higher than the declaration', () => {
    it('clamps level and max HP, pins the forme and drops the raw stats', () => {
        const decl = declaration();
        const lying = {
            peerId: 'peer-b', species: 'Mewtwo', x: 1, y: 1,
            hp: 900, maxHp: 999, level: 100, atk: 500, def: 500, spa: 500, spd: 500, mega: 'Mega-X',
        };
        const sealed = sealPresence(lying, decl, 25);
        const body = sealedStats(decl, 25);
        expect(sealed.level).toBe(25);
        expect(sealed.maxHp).toBe(body.maxHp);
        expect(sealed.hp).toBe(body.maxHp);
        expect(sealed.mega).toBe('');
        expect(sealed).not.toHaveProperty('atk');
        expect(sealed).not.toHaveProperty('spd');
        // The rest of the record is untouched.
        expect(sealed.x).toBe(1);

        const fighter = buildSealedFighter('peer-b', decl, 25, { x: 1, y: 1 });
        applyPeerPresenceToMirror(fighter, sealed);
        expect(fighter.stats.level).toBe(25);
        expect(fighter.stats.def).toBe(body.def);
        expect(fighter.megaForme).toBeUndefined();
    });

    it('keeps the owner-reported HP when it is within the declaration', () => {
        const sealed = sealPresence({ hp: 7, maxHp: 50, level: 20 }, declaration(), 25);
        expect(sealed).toEqual({ hp: 7, maxHp: 50, level: 20, mega: '' });
    });

    it('lets presence name the declared held item or none, never another (doc 06 §3.12)', () => {
        const decl = declaration();
        expect(sealPresence({ hp: 7, maxHp: 50, hi: 'power_band' }, decl).hi).toBe('power_band');
        expect(sealPresence({ hp: 7, maxHp: 50, hi: '' }, decl).hi).toBe('');
        expect(sealPresence({ hp: 7, maxHp: 50, hi: 'gaggle_specs' }, decl).hi).toBe('');
        expect(sealPresence({ hp: 7, maxHp: 50 }, decl)).not.toHaveProperty('hi');

        const fighter = buildSealedFighter('peer-b', decl, 25, { x: 1, y: 1 });
        applyPeerPresenceToMirror(fighter, sealPresence({ hp: 7, maxHp: 50 }, decl));
        expect(fighter.heldItem).toBe('power_band');
        applyPeerPresenceToMirror(fighter, sealPresence({ hp: 7, maxHp: 50, hi: 'gaggle_specs' }, decl));
        expect(fighter.heldItem).toBeNull();
    });

    it('accepts a reachable mega', () => {
        expect(sealedForme(declaration({ heldItem: 'charizardite_y' }), 'Mega-Y')).toBe('Mega-Y');
        expect(sealedForme(declaration(), undefined)).toBe('');
    });

    it('accepts the forme the declared item gives, a Primal’s or an Origin’s, and no other (doc 109)', () => {
        const declare = (species: string, dexNo: number, heldItem: string | null) => ({ ...declaration({ heldItem }), species, dexNo });
        expect(sealedForme(declare('Groudon', 383, 'red_orb'), 'Primal')).toBe('Primal');
        expect(sealedForme(declare('Groudon', 383, 'power_band'), 'Primal')).toBe('');
        expect(sealedForme(declare('Dialga', 483, 'adamant_crystal'), 'Dialga-Origin')).toBe('Dialga-Origin');
        expect(sealedForme(declare('Dialga', 483, 'power_band'), 'Dialga-Origin')).toBe('');
        expect(sealedForme(declare('Dialga', 483, 'adamant_crystal'), 'Primal')).toBe('');
        expect(sealPresence({ hp: 7, maxHp: 50, fm: 'Dialga-Origin' }, declare('Dialga', 483, 'adamant_crystal')).fm).toBe('Dialga-Origin');
    });
});

describe("a declared Meloetta's Relic Song forme (Pirouette)", () => {
    /** The Lv 30 declaration above, as a Meloetta, with Relic Song declared or not. */
    function meloetta(moves: string[] = ['Relic Song', 'Psychic', 'Sing']): SealDeclaration {
        return { ...declaration({ moves }), pokemonId: 'roster-9', species: 'Meloetta', dexNo: 648 };
    }

    it('sealedForme allows Pirouette when the declared moves include Relic Song, and only then', () => {
        expect(sealedForme(meloetta(), 'Meloetta-Pirouette')).toBe('Meloetta-Pirouette');
        expect(sealedForme(meloetta(['Psychic', 'Sing']), 'Meloetta-Pirouette')).toBe('');
        // Its base forme is no forme at all, and another species never has it.
        expect(sealedForme(meloetta(), 'Meloetta')).toBe('');
        expect(sealedForme(declaration({ moves: ['Relic Song'] }), 'Meloetta-Pirouette')).toBe('');
    });

    it("keeps a sheet's Pirouette and clamps its stats to Pirouette's body, not Aria's", () => {
        const decl = meloetta();
        const pirouette = sealedStats(decl, undefined, 'Meloetta-Pirouette');
        const aria = sealedStats(decl);
        expect(pirouette.atk).toBeGreaterThan(aria.atk);
        const sealed = sealCombatSheet({ formeSpecies: 'Meloetta-Pirouette', atk: pirouette.atk, speed: 999 }, decl);
        expect(sealed.formeSpecies).toBe('Meloetta-Pirouette');
        expect(sealed.atk).toBe(pirouette.atk);
        expect(sealed.speed).toBe(pirouette.speed);
        // Without Relic Song declared the forme is base, and so is the ceiling.
        const without = sealCombatSheet(
            { formeSpecies: 'Meloetta-Pirouette', atk: pirouette.atk },
            meloetta(['Psychic', 'Sing']),
        );
        expect(without).not.toHaveProperty('formeSpecies');
        expect(without.atk).toBe(aria.atk);
        // A forme claimed in the mega field is no Mega.
        expect(sealCombatSheet({ megaForme: 'Meloetta-Pirouette' }, decl).megaForme).toBe('');
    });

    it('folds a sealed Pirouette sheet into a Normal/Fighting fighter', () => {
        const decl = meloetta();
        const fighter = buildSealedFighter('peer-m', decl, undefined, { x: 1, y: 1 });
        applyCombatSheet(fighter, sealCombatSheet({ species: 'Meloetta', formeSpecies: 'Meloetta-Pirouette' }, decl));
        expect(fighter.formeSpecies).toBe('Meloetta-Pirouette');
        expect(fighter.stats.types).toEqual(createEntityStats('Meloetta-Pirouette', 30).types);
    });

    it("keeps presence's fm when Relic Song is declared, and clears it otherwise", () => {
        const peer = { hp: 10, maxHp: 50, level: 30, fm: 'Meloetta-Pirouette' };
        expect(sealPresence(peer, meloetta()).fm).toBe('Meloetta-Pirouette');
        expect(sealPresence(peer, meloetta(['Psychic'])).fm).toBe('');
        // Absent stays absent: an older build says nothing about it.
        expect(sealPresence({ hp: 10, maxHp: 50 }, meloetta())).not.toHaveProperty('fm');
    });
});
