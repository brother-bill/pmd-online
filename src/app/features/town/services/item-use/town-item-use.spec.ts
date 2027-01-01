import { boostLimit } from '../../../../shared/lib/permanent-boosts/boost-limits';
import { describe, expect, it } from 'vitest';
import { getItemDef, tmItemId, type ItemDef } from '../../../../shared/config/item-registry';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { logLine } from '../../../../shared/lib/log-line/log-line';
import { evolutionNotes, isTownGiveable, isTownUsable, townUseKind, townUseOrder, townUseRows } from './town-item-use';
import { ppAfterTm } from '../../../dungeon/lib/progression';

const entry = (id: string, species: string, partySlot: number, extra: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id,
    species,
    dexNo: 1,
    level: 10,
    xp: 0,
    moves: ['Tackle'],
    partySlot,
    isBossRecruit: false,
    recruitedAt: '2026-12-04T00:00:00.000Z',
    ...extra,
});

const def = (id: string): ItemDef => {
    const found = getItemDef(id);
    if (!found) throw new Error(`no item ${id}`);
    return found;
};

describe('town item use — which items', () => {
    it('a Gummi and a TM are usable in town, by their effect', () => {
        expect(townUseKind(def('grass_gummi'))).toBe('gummi');
        expect(townUseKind(def('wonder_gummi'))).toBe('gummi');
        expect(townUseKind(def(tmItemId('Energy Ball')))).toBe('tm');
        expect(isTownUsable('nectar')).toBe(true);
        expect(isTownUsable(tmItemId('Protect'))).toBe(true);
    });

    it('the four vitamins are usable in town, as a Gummi is (owner, 2026-12-22)', () => {
        for (const id of ['protein', 'iron', 'calcium', 'zinc']) {
            expect(townUseKind(def(id)), id).toBe('vitamin');
            expect(isTownUsable(id), id).toBe(true);
            expect(isTownGiveable(id), id).toBe(false);
        }
        // The lasting seeds are not vitamins: the juice bar feeds those.
        for (const id of ['life_seed', 'joy_seed', 'golden_seed']) expect(townUseKind(def(id)), id).toBeNull();
    });

    it('a fusion tool is used from the bag and storage, and never given to hold (doc 113 §3)', () => {
        for (const id of ['dna_splicers', 'n_solarizer', 'n_lunarizer']) {
            expect(townUseKind(def(id)), id).toBe('fuse');
            expect([isTownUsable(id), isTownGiveable(id)], id).toEqual([true, false]);
        }
    });

    it('a held item is given to hold (owner, 2026-12-06), and money is not one', () => {
        expect(townUseKind(def('power_band'))).toBe('give');
        expect(isTownUsable('special_band')).toBe(true);
        expect(isTownGiveable('special_band')).toBe(true);
        expect(isTownGiveable('grass_gummi')).toBe(false);
        // Poké carries a 'held' effect kind but is not a held item.
        expect(isTownUsable('poke_money')).toBe(false);
    });

    it('a Gummi row with a count says where that many takes the IQ', () => {
        const rows = townUseRows(def('grass_gummi'), [entry('p', 'Bulbasaur', 0, { iq: 990 })], () => 5, {}, 10);
        expect(rows[0].fact).toEqual(logLine('story.town_use.fact.iq_many', { iq: 990, gain: 5, count: 2, after: 999 }));
    });

    it('a lookalike has no use in town, and a held one is given like any held item (doc 06 §3.12)', () => {
        for (const id of ['oren_berry', 'mix_elixir', 'gravelyrock', 'gone_pebble', 'via_seed', 'reviser_seed', 'dough_seed']) {
            expect(townUseKind(def(id)), id).toBeNull();
        }
        // The Wander Gummi is no Gummi: it raises no IQ.
        expect(townUseKind(def('wander_gummi'))).toBeNull();
        for (const id of ['gaggle_specs', 'no_slip_cap', 'yray_specs']) expect(townUseKind(def(id)), id).toBe('give');
    });

    it('everything a run is about stays a dungeon item', () => {
        // HP, belly, PP, a seed, an orb: nothing in town to act on.
        for (const id of ['oran_berry', 'apple_red', 'elixir', 'sleep_seed', 'escape_orb']) {
            expect(isTownUsable(id), id).toBe(false);
        }
        expect(isTownUsable('no_such_item')).toBe(false);
        expect(townUseKind(undefined)).toBeNull();
    });
});

describe('town item use — the picker', () => {
    const roster = [
        entry('z', 'Zubat', -1, { level: 4 }),
        entry('p', 'Bulbasaur', 1, { iq: 30 }),
        entry('a2', 'Abra', -1, { level: 3 }),
        entry('l', 'Charmander', 0),
        entry('a1', 'Abra', -1, { level: 12 }),
    ];

    it('lists the party by slot first, then everyone else by name and level', () => {
        expect(townUseOrder(roster).map(r => r.id)).toEqual(['l', 'p', 'a1', 'a2', 'z']);
    });

    it('a Gummi row says the IQ now and what this Gummi adds, and is never refused', () => {
        const gains: Record<string, number> = { l: 2, p: 5, a1: 3, a2: 3, z: 1 };
        const rows = townUseRows(def('grass_gummi'), roster, member => gains[member.id]);
        const partner = rows.find(row => row.id === 'p');
        expect(partner).toMatchObject({ inParty: true, isLeader: false, refused: false });
        expect(partner?.fact).toEqual(logLine('story.town_use.fact.iq', { iq: 30, gain: 5 }));
        expect(rows[0]).toMatchObject({ id: 'l', isLeader: true, inParty: true });
        expect(rows.every(row => !row.refused)).toBe(true);
    });

    it('a vitamin row says how far its stat is of the most, and is refused at the limit', () => {
        const full = boostLimit('Bulbasaur', 'spDef');
        const team = [entry('l', 'Charmander', 0, { statBoosts: { spDef: 3, atk: 9 } }), entry('p', 'Bulbasaur', 1, { statBoosts: { spDef: full } })];
        const rows = townUseRows(def('zinc'), team, () => 0, {}, 5);
        const stat = logLine('dungeon.log.stat.name.spDef');
        expect(rows.map(row => row.fact)).toEqual([
            logLine('story.restaurant.juice_bar.fact.stat', { stat, boost: 3, most: boostLimit('Charmander', 'spDef') }),
            logLine('story.restaurant.juice_bar.fact.statMax', { stat, boost: full, most: full }),
        ]);
        expect(rows.map(row => row.refused)).toEqual([false, true]);
    });

    it('a row names a nicknamed Pokémon by its nickname, keeping its species beside it (owner 2026-12-06)', () => {
        const team = [entry('l', 'Charmander', 0, { nickname: 'Embers' }), entry('p', 'Bulbasaur', 1)];
        const rows = townUseRows(def('grass_gummi'), team, () => 1);
        expect(rows.map(row => [row.name, row.species])).toEqual([
            ['Embers', 'Charmander'],
            ['Bulbasaur', 'Bulbasaur'],
        ]);
    });

    it("a TM row is the bag picker's own fact: knows, checking, can, can't", () => {
        const tm = def(tmItemId('Energy Ball'));
        const team = [
            entry('l', 'Charmander', 0),
            entry('p', 'Bulbasaur', 1, { moves: ['Energy Ball'] }),
            entry('b', 'Bellsprout', -1),
            entry('g', 'Geodude', -1),
        ];
        const rows = townUseRows(tm, team, () => 0, { l: false, b: true });
        const byId = Object.fromEntries(rows.map(row => [row.id, row]));
        expect(byId['l']).toMatchObject({ refused: true, fact: logLine('story.bag.target.tm-cannot', { move: 'Energy Ball' }) });
        expect(byId['p']).toMatchObject({ refused: true, fact: logLine('story.bag.target.tm-knows', { move: 'Energy Ball' }) });
        expect(byId['b']).toMatchObject({ refused: false, fact: logLine('story.bag.target.tm-can', { move: 'Energy Ball' }) });
        // Not answered yet: shown as checking and left pickable; the use re-checks.
        expect(byId['g']).toMatchObject({ refused: false, fact: logLine('story.bag.target.tm-checking', { move: 'Energy Ball' }) });
    });
});

describe('town item use — PP after a TM', () => {
    it('a replaced slot starts at the new move’s PP; an append reads as full', () => {
        expect(ppAfterTm([3, 0, 7, 1], 1, 10)).toEqual([3, 10, 7, 1]);
        expect(ppAfterTm([3, 0, 7], -1, 10)).toEqual([3, 0, 7]);
        expect(ppAfterTm(undefined, 2, 10)).toBeUndefined();
    });
});

describe('town item use — an evolution item says what it does (player reports 2026-12-04)', () => {
    const gligar = entry('g', 'Gligar', 0);
    const eevee = entry('e', 'Eevee', 1, { iq: 40 });
    const pikachu = entry('k', 'Pikachu', -1);

    it('a Razor Fang row tells a Gligar it evolves with it', () => {
        expect(evolutionNotes(def('razor_fang'), gligar)).toEqual([
            logLine('story.town_use.fact.evolves', { into: 'Gliscor' }),
        ]);
    });

    it('a Ribbon row tells a Gligar it takes a Razor Fang instead', () => {
        expect(evolutionNotes(def('luminous_ribbon'), gligar)).toEqual([
            logLine('story.town_use.fact.not_its_item', { items: 'Razor Fang' }),
        ]);
    });

    it("lists those items by the caller's names, so the dialog can give them in Spanish", () => {
        expect(evolutionNotes(def('luminous_ribbon'), gligar, id => `<${id}>`)).toEqual([
            logLine('story.town_use.fact.not_its_item', { items: '<razor_fang>' }),
        ]);
    });

    it('a Ribbon row tells an Eevee what it opens now and the IQ the rest want', () => {
        expect(evolutionNotes(def('luminous_ribbon'), eevee)).toEqual([
            logLine('story.town_use.fact.evolves', { into: 'Sylveon' }),
            logLine('story.town_use.fact.evolves_iq', { into: 'Espeon, Umbreon', need: 100, iq: 40 }),
        ]);
    });

    it('says nothing for a plain held item, or a Pokémon the item has nothing to do with', () => {
        expect(evolutionNotes(def('power_band'), gligar)).toEqual([]);
        // Pikachu evolves with a Thunderstone: a Razor Fang is "not its item".
        expect(evolutionNotes(def('razor_fang'), pikachu)).toEqual([
            logLine('story.town_use.fact.not_its_item', { items: 'Thunderstone' }),
        ]);
        expect(evolutionNotes(def('razor_fang'), entry('c', 'Charizard', -1))).toEqual([]);
    });

    it('the Give rows carry the notes beside what each one holds', () => {
        const rows = townUseRows(def('razor_fang'), [gligar, pikachu], () => 0);
        expect(rows[0].fact).toEqual(logLine('story.town_use.fact.holds_nothing'));
        expect(rows[0].evolution).toEqual([logLine('story.town_use.fact.evolves', { into: 'Gliscor' })]);
        expect(townUseRows(def('grass_gummi'), [gligar], () => 5)[0].evolution).toEqual([]);
    });
});
