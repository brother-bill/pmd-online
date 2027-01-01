import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    battleFormeDisplayName,
    battleFormeSpecies,
    currentFormeSpecies,
    entryFormeSpecies,
    heldFormeTarget,
    isBattleFormeOf,
    speciesFormeToggle,
} from './battle-formes';
import {
    FUSIONS,
    endedFusions,
    fusedFormeSpecies,
    fusedWithWhom,
    fusionLinks,
    fusionOf,
    inFusionMoves,
    moveInForme,
    movesInForme,
    plainMoves,
    withTrueFusions,
    withoutFusion,
    type FusionMember,
} from './fusions';
import { TOWN_FORMES, townFormeOf, townFormeSpecies } from './held-formes';
import { getPMDAbilityMechanics, getPMDMove } from './index';
import { pmdGenerations } from './pmd-generations';
import { learnsetHas } from './pmd-learnset';

/**
 * Fusions (doc 113): the table against the dex, the form and the moves it
 * gives, and the check that ends a fusion that is no longer true.
 */

const gen = pmdGenerations.get(9);
const ROWS = FUSIONS.map(row => [row.forme, row] as const);
const total = (species: string) => Object.values(gen.species.get(species)!.baseStats).reduce((sum, stat) => sum + stat, 0);

describe('FUSIONS', () => {
    it.each(ROWS)('%s is the dex’s form of its base species', (_forme, row) => {
        const forme = gen.species.get(row.forme)!;
        expect(forme.name).toBe(row.forme);
        expect(forme.baseSpecies).toBe(row.base);
        expect(gen.species.get(row.partner)!.name).toBe(row.partner);
        // Its own HP, so fusing and separating never move a Pokémon's HP (doc 113 §2).
        expect(forme.baseStats.hp).toBe(gen.species.get(row.base)!.baseStats.hp);
    });

    it('has doc 113 §2’s types, totals and abilities, at full strength', () => {
        const seen = FUSIONS.map(({ forme }) => [forme, [...gen.species.get(forme)!.types], total(forme), gen.species.get(forme)!.abilities[0]]);
        expect(seen).toEqual([
            ['Kyurem-Black', ['Dragon', 'Ice'], 700, 'Teravolt'],
            ['Kyurem-White', ['Dragon', 'Ice'], 700, 'Turboblaze'],
            ['Necrozma-Dusk-Mane', ['Psychic', 'Steel'], 680, 'Prism Armor'],
            ['Necrozma-Dawn-Wings', ['Psychic', 'Ghost'], 680, 'Prism Armor'],
        ]);
        for (const ability of ['Teravolt', 'Turboblaze', 'Prism Armor']) expect(getPMDAbilityMechanics(ability).length, ability).toBeGreaterThan(0);
    });

    it.each(ROWS)('%s swaps a move its base learns for one it cannot, both of them real', async (_forme, row) => {
        for (const [plain, read] of Object.entries(row.moves)) {
            expect(getPMDMove(plain).name).toBe(plain);
            expect(getPMDMove(read).name).toBe(read);
            expect(await learnsetHas(row.base, plain), plain).toBe(true);
            // Why the save keeps the plain name: the server would take the other for a move Kyurem cannot know.
            expect(await learnsetHas(row.base, read), read).toBe(false);
        }
    });

    it('one partner makes one form, and no form can fuse again', () => {
        expect(new Set(FUSIONS.map(row => `${row.base}+${row.partner}`)).size).toBe(FUSIONS.length);
        const bases = new Set(FUSIONS.map(row => row.base));
        for (const { forme, partner } of FUSIONS) {
            expect(bases.has(forme)).toBe(false);
            expect(bases.has(partner)).toBe(false);
        }
    });
});

describe('the form a note gives', () => {
    const kyurem = { species: 'Kyurem', moves: [] as string[] };

    it.each(ROWS)('%s, in town and in a dungeon', (forme, row) => {
        const entry = { species: row.base, moves: [], fusedWith: { id: 'p', species: row.partner } };
        expect(entryFormeSpecies(entry)).toBe(forme);
        expect(fusedFormeSpecies(entry)).toBe(forme);
        const suffix = townFormeOf(entry);
        expect(suffix).toBe(forme.slice(row.base.length + 1));
        expect(TOWN_FORMES).toContain(suffix);
        expect(townFormeSpecies(row.base, suffix)).toBe(forme);
        // What a teammate's wire is read against (presence `fm`, the combat sheet).
        expect(battleFormeSpecies(forme.toLowerCase())).toBe(forme);
        expect(isBattleFormeOf(row.base, forme)).toBe(true);
        expect(currentFormeSpecies(row.base, forme)).toBe(forme);
        expect(battleFormeDisplayName(forme)).toBe(row.displayName);
    });

    it('one species has two forms, and each partner gives its own (trap 4)', () => {
        expect(entryFormeSpecies({ ...kyurem, fusedWith: { id: 'z', species: 'Zekrom' } })).toBe('Kyurem-Black');
        expect(entryFormeSpecies({ ...kyurem, fusedWith: { id: 'r', species: 'Reshiram' } })).toBe('Kyurem-White');
        for (const forme of ['Kyurem-Black', 'Kyurem-White']) expect(isBattleFormeOf('Kyurem', forme)).toBe(true);
        expect(isBattleFormeOf('Kyurem', 'Necrozma-Dusk-Mane')).toBe(false);
    });

    it('is none without a note, for a pair that makes no form, and for a Pokémon stored as its form', () => {
        expect(entryFormeSpecies(kyurem)).toBe('Kyurem');
        expect(townFormeOf(kyurem)).toBe('');
        expect(entryFormeSpecies({ ...kyurem, fusedWith: { id: 's', species: 'Solgaleo' } })).toBe('Kyurem');
        expect(fusionOf({ species: 'Kyurem-Black', fusedWith: { id: 'z', species: 'Zekrom' } })).toBeUndefined();
        expect(entryFormeSpecies({ species: 'Kyurem-Black', moves: [], fusedWith: { id: 'z', species: 'Zekrom' } })).toBe('Kyurem-Black');
        expect(townFormeSpecies('Necrozma', 'Black')).toBeUndefined();
    });

    it('leaves the hand alone: a band changes nothing, and no forme is there to pick in town', () => {
        const held = { species: 'Kyurem', formeSpecies: 'Kyurem-Black', heldItem: 'power_band' };
        expect(heldFormeTarget(held)).toBeNull();
        expect(heldFormeTarget({ ...held, heldItem: null })).toBeNull();
        expect(speciesFormeToggle('Kyurem')).toBeUndefined();
    });
});

describe('the moves that change with the form', () => {
    const saved = ['Dragon Pulse', 'Scary Face', 'Glaciate', 'Slash'];

    it.each([
        ['Kyurem-Black', ['Dragon Pulse', 'Fusion Bolt', 'Freeze Shock', 'Slash']],
        ['Kyurem-White', ['Dragon Pulse', 'Fusion Flare', 'Ice Burn', 'Slash']],
    ])('%s reads them in the same slots, and they go back as they were', (forme, body) => {
        expect(movesInForme(saved, forme)).toEqual(body);
        expect(movesInForme(body, forme)).toEqual(body);
        expect(plainMoves('Kyurem', body, saved)).toEqual(saved);
        expect(plainMoves('Kyurem', body)).toEqual(saved);
    });

    it('Photon Geyser is Sunsteel Strike or Moongeist Beam', () => {
        expect(moveInForme('Photon Geyser', 'Necrozma-Dusk-Mane')).toBe('Sunsteel Strike');
        expect(moveInForme('Photon Geyser', 'Necrozma-Dawn-Wings')).toBe('Moongeist Beam');
        expect(plainMoves('Necrozma', ['Sunsteel Strike'])).toEqual(['Photon Geyser']);
        expect(plainMoves('Necrozma', ['Moongeist Beam'])).toEqual(['Photon Geyser']);
    });

    it('a move known under the new name already is not swapped, nor taken for a swapped one', () => {
        const both = ['Fusion Bolt', 'Scary Face'];
        expect(movesInForme(both, 'Kyurem-Black')).toEqual(both);
        expect(plainMoves('Kyurem', both, both)).toEqual(both);
        expect(plainMoves('Kyurem', ['Fusion Bolt', 'Slash'], ['Fusion Bolt', 'Slash'])).toEqual(['Fusion Bolt', 'Slash']);
        // Never one move in two slots.
        expect(plainMoves('Kyurem', both)).toEqual(both);
    });

    it('touches nobody else: Zekrom’s Fusion Bolt, a plain Kyurem, a Pokémon stored as its form', () => {
        expect(plainMoves('Zekrom', ['Fusion Bolt'])).toEqual(['Fusion Bolt']);
        expect(plainMoves('Kyurem-Black', ['Fusion Bolt'])).toEqual(['Fusion Bolt']);
        expect(movesInForme(saved, 'Kyurem')).toEqual(saved);
        expect(movesInForme(saved, undefined)).toEqual(saved);
        const plain = { species: 'Kyurem', moves: saved };
        expect(inFusionMoves(plain)).toBe(plain);
        const fused = { ...plain, fusedWith: { id: 'z', species: 'Zekrom' } };
        expect(inFusionMoves(fused).moves[1]).toBe('Fusion Bolt');
        expect(fused.moves).toBe(saved);
    });

});

describe('endedFusions', () => {
    const zekrom: FusionMember = { id: 'z', species: 'Zekrom', partySlot: -1 };
    const fused = (id: string, partner = 'z', species = 'Zekrom'): FusionMember =>
        ({ id, species: 'Kyurem', partySlot: 0, fusedWith: { id: partner, species } });

    it('ends nothing while the partner is in the box', () => {
        const roster = [fused('k'), zekrom];
        expect(endedFusions(roster)).toEqual([]);
        expect(withTrueFusions(roster)).toBe(roster);
    });

    it.each<[string, readonly FusionMember[]]>([
        ['the partner is not on the roster', [fused('k')]],
        ['the partner’s id is another species', [fused('k'), { ...zekrom, species: 'Reshiram' }]],
        ['the partner is in the party', [fused('k'), { ...zekrom, partySlot: 1 }]],
        ['the partner leads', [fused('k'), { ...zekrom, partySlot: 0 }]],
        ['the note names itself', [fused('k', 'k', 'Kyurem')]],
    ])('ends it when %s', (_why, roster) => {
        expect(endedFusions(roster)).toEqual(['k']);
        const after = withTrueFusions(roster);
        expect('fusedWith' in after[0]).toBe(false);
        // Only ever a note: everything else is as it was.
        expect(after).toEqual(roster.map(member => withoutFusion(member)));
    });

    it('two notes that name one partner: the first by id keeps it, in whatever order they are read', () => {
        for (const roster of [[fused('b'), fused('a'), zekrom], [zekrom, fused('a'), fused('b')]]) expect(endedFusions(roster)).toEqual(['b']);
        // One whose own note is wrong holds nothing.
        expect(endedFusions([fused('a', 'z', 'Reshiram'), fused('b'), zekrom])).toEqual(['a']);
    });

    it('leaves a pair only a later build knows, as long as its partner is there', () => {
        const calyrex: FusionMember = { id: 'c', species: 'Calyrex', partySlot: -1, fusedWith: { id: 'g', species: 'Glastrier' } };
        expect(endedFusions([calyrex, { id: 'g', species: 'Glastrier', partySlot: -1 }])).toEqual([]);
        expect(endedFusions([calyrex])).toEqual(['c']);
    });
});

describe('fusionLinks', () => {
    const mon = (id: string, species: string, partySlot = -1, fusedWith?: { id: string; species: string }): FusionMember => ({ id, species, partySlot, ...(fusedWith && { fusedWith }) });
    const note = { id: 'z', species: 'Zekrom' };

    it('names each one of a pair by the other', () => {
        const [kyurem, zekrom, other] = [mon('k', 'Kyurem', 0, note), mon('z', 'Zekrom'), mon('o', 'Zekrom')];
        const links = fusionLinks([other, zekrom, kyurem]);
        expect([fusedWithWhom(links, 'k'), fusedWithWhom(links, 'z'), fusedWithWhom(links, 'o')]).toEqual([zekrom, kyurem, undefined]);
        expect([links.insideOf.has('z'), links.insideOf.has('k')]).toEqual([true, false]);
    });

    it('takes no note that is no longer true for a fusion', () => {
        for (const zekrom of [mon('z', 'Zekrom', 1), mon('z', 'Reshiram'), mon('y', 'Zekrom')]) {
            const links = fusionLinks([mon('k', 'Kyurem', 0, note), zekrom]);
            expect(links.insideOf.size + links.partnerOf.size).toBe(0);
        }
        // Two notes, one partner: the first by id has it, as the check has it (`endedFusions`).
        const links = fusionLinks([mon('k2', 'Kyurem', -1, note), mon('k1', 'Kyurem', -1, note), mon('z', 'Zekrom')]);
        expect(links.insideOf.get('z')?.id).toBe('k1');
        expect([...links.partnerOf.keys()]).toEqual(['k1']);
    });
});

describe('a reader hands over the whole entry (trap 2)', () => {
    /** File (under src/app) → why its literal names the fields itself. */
    const NAMED: Readonly<Record<string, string>> = {
        'features/dungeon/lib/turn-system/sealed-fighter.ts':
            'another player’s claim, out of its signed copy, which proves no fusion and no item’s form',
    };

    it('no call to entryFormeSpecies copies an entry field by field, where a later field would be lost in silence', () => {
        const root = join(process.cwd(), 'src/app');
        const copies = readdirSync(root, { recursive: true, encoding: 'utf8' })
            .filter(file => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
            .filter(file => [...readFileSync(join(root, file), 'utf8').matchAll(/entryFormeSpecies\(\{([^}]*)\}/g)]
                .some(([, literal]) => !literal.includes('...')))
            .map(file => relative(root, join(root, file)).replaceAll('\\', '/'));
        expect(copies.sort()).toEqual(Object.keys(NAMED).sort());
    });
});
