import { describe, expect, it } from 'vitest';

import { DUNGEON_REGISTRY, getDungeonById, type SpawnEntry } from '../../../shared/config/dungeon-registry';
import { wildlifeTiers } from '../lib/wildlife/wildlife-tiers';
import { SPAWN_OVERRIDES } from './dungeon-spawn-overrides';
import { BASE_SPAWN_TABLES } from './dungeon-spawn-tables.base.generated';
import { DUNGEON_SPAWN_TABLES } from './dungeon-spawn-tables.generated';

/**
 * The owner-approved spawn changes of 2026-12-23 (#7679), written out from
 * docs/audit/spawn-variety.md rather than read from the override file, so a
 * row dropped there fails here.
 */

/** [dungeon number, dungeon, out, in, weight]: §2.1 (#15 to #44), then §2.2 (#54 to #104). */
const SWAPS: readonly (readonly [number, string, string, string, number])[] = [
    [15, 'aegis-cave-steel', 'Vibrava', 'Tinkatuff', 10],
    [16, 'pitfall-valley', 'Vibrava', 'Corvisquire', 5],
    [19, 'magma-cavern', 'Qwilfish', 'Quilava', 10],
    [19, 'magma-cavern', 'Rhydon', 'Magmar', 10],
    [19, 'magma-cavern', 'Vibrava', 'Krokorok', 1],
    [20, 'sky-tower', 'Vibrava', 'Togetic', 10],
    [20, 'sky-tower', 'Zweilous', 'Drakloak', 10],
    [21, 'wish-cave', 'Haunter', 'Whirlipede', 10],
    [21, 'wish-cave', 'Zweilous', 'Morgrem', 10],
    [21, 'wish-cave', 'Roselia', 'Nidorino', 10],
    [21, 'wish-cave', 'Vibrava', 'Nidorina', 1],
    [22, 'meteor-cave', 'Rhydon', 'Arctibax', 10],
    [22, 'meteor-cave', 'Sableye', 'Tinkatuff', 10],
    [22, 'meteor-cave', 'Pupitar', 'Gothorita', 5],
    [22, 'meteor-cave', 'Naclstack', 'Dottler', 5],
    [28, 'magma-cavern-pit', 'Zweilous', 'Raboot', 10],
    [28, 'magma-cavern-pit', 'Roselia', 'Pignite', 10],
    [28, 'magma-cavern-pit', 'Qwilfish', 'Morpeko', 5],
    [33, 'waterfall-pond', 'Qwilfish', 'Brionne', 10],
    [35, 'sky-peak-summit', 'Fletchinder', 'Drakloak', 10],
    [35, 'sky-peak-summit', 'Golbat', 'Arctibax', 10],
    [35, 'sky-peak-summit', 'Gurdurr', 'Pawmo', 10],
    [35, 'sky-peak-summit', 'Vibrava', 'Krokorok', 5],
    [37, 'final-maze', 'Rhydon', 'Doublade', 10],
    [37, 'final-maze', 'Zweilous', 'Gothorita', 10],
    [37, 'final-maze', 'Roselia', 'Duosion', 10],
    [37, 'final-maze', 'Haunter', 'Hattrem', 5],
    [37, 'final-maze', 'Marshtomp', 'Lampent', 5],
    [38, 'mt-steel-depths', 'Lairon', 'Tinkatuff', 10],
    [38, 'mt-steel-depths', 'Magneton', 'Togedemaru', 10],
    [39, 'great-canyon', 'Combusken', 'Krokorok', 10],
    [39, 'great-canyon', 'Skiploom', 'Morgrem', 5],
    [41, 'sky-peak-pass', 'Gabite', 'Arctibax', 10],
    [43, 'wyvern-hill', 'Pidgeotto', 'Corvisquire', 10],
    [44, 'far-amp-plains', 'Fletchinder', 'Luxio', 10],
    [44, 'far-amp-plains', 'Magneton', 'Electabuzz', 5],
    [54, 'deep-sealed-ruin', 'Honchkrow', 'Chandelure', 10],
    [62, 'solar-cave', 'Honchkrow', 'Lucario', 5],
    [63, 'moonlit-courtyard', 'Aerodactyl', 'Hatterene', 10],
    [64, 'poison-maze', 'Shuckle', 'Accelgor', 10],
    [64, 'poison-maze', 'Drapion', 'Grafaiai', 5],
    [67, 'thunderwave-cave', 'Drapion', 'Raichu', 10],
    [67, 'thunderwave-cave', 'Absol', 'Bellibolt', 10],
    [67, 'thunderwave-cave', 'Gliscor', 'Incineroar', 5],
    [69, 'treeshroud-thicket', 'Aerodactyl', 'Snorlax', 10],
    [69, 'treeshroud-thicket', 'Scolipede', 'Leavanny', 10],
    [72, 'buried-relic-vault', 'Aggron', 'Aegislash', 5],
    [75, 'chasm-cave-depths', 'Shuckle', 'Golisopod', 10],
    [75, 'chasm-cave-depths', 'Scolipede', 'Garbodor', 5],
    [76, 'rock-maze', 'Aerodactyl', 'Carbink', 5],
    [76, 'rock-maze', 'Solrock', 'Whiscash', 10],
    [77, 'dark-hill-summit', 'Absol', 'Mimikyu', 10],
    [78, 'northern-range-peak', 'Honchkrow', 'Braviary', 5],
    [80, 'deep-boulder-quarry', 'Solrock', 'Klefki', 10],
    [80, 'deep-boulder-quarry', 'Aurorus', 'Lucario', 10],
    [80, 'deep-boulder-quarry', 'Flygon', 'Mudsdale', 5],
    [81, 'howling-forest', 'Exeggutor', 'Serperior', 10],
    [81, 'howling-forest', 'Forretress', 'Lilligant', 10],
    [88, 'southern-cavern-pit', 'Corsola', 'Crawdaunt', 10],
    [94, 'ice-maze', 'Mamoswine', 'Walrein', 10],
    [94, 'ice-maze', 'Abomasnow', 'Dewgong', 10],
    [94, 'ice-maze', 'Vanilluxe', 'Cryogonal', 10],
    [95, 'desert-region', 'Drapion', 'Mudsdale', 10],
    [95, 'desert-region', 'Shuckle', 'Scrafty', 10],
    [96, 'golden-chamber', 'Aerodactyl', 'Typhlosion', 10],
    [96, 'golden-chamber', 'Aggron', 'Armarouge', 10],
    [96, 'golden-chamber', 'Gallade', 'Skeledirge', 5],
    [97, 'deep-limestone-cavern', 'Solrock', 'Musharna', 10],
    [97, 'deep-limestone-cavern', 'Aurorus', 'Florges', 10],
    [97, 'deep-limestone-cavern', 'Exeggutor', 'Hatterene', 5],
    [98, 'future-temporal-tower', 'Aerodactyl', 'Haxorus', 10],
    [98, 'future-temporal-tower', 'Corsola', 'Beheeyem', 10],
    [98, 'future-temporal-tower', 'Gallade', 'Gholdengo', 5],
    [103, 'crystal-cave-depths', 'Cacturne', 'Alcremie', 10],
    [104, 'silent-chasm', 'Drapion', 'Aegislash', 5],
    [104, 'silent-chasm', 'Shuckle', 'Dusknoir', 5],
];

/** §2.4: [dungeon, weight, species raised or added, the original species' share after]. */
const THIN: readonly (readonly [string, number, readonly string[], number])[] = [
    // 70 until Hisuian Qwilfish joined it (doc 109).
    ['craggy-coast', 10, ['Feraligatr', 'Milotic', 'Basculin', 'Clawitzer'], 67],
    // One less in each of the next three since a Paradox Pokémon joined it (doc 115).
    ['tiny-meadow', 12, ['Serperior', 'Ambipom', 'Pelipper', 'Dachsbun', 'Mimikyu', 'Florges'], 56],
    ['deep-dusk-forest', 12, ['Toucannon', 'Mantine', 'Beedrill', 'Dusknoir', 'Noivern'], 61],
    ['rock-path', 15, ['Lycanroc', 'Swampert', 'Volcarona', 'Vikavolt', 'Garbodor', 'Accelgor'], 51],
    ['side-path', 15, ['Togekiss', 'Sylveon', 'Primarina', 'Tauros', 'Swanna', 'Kecleon'], 51],
];

const rowsOf = (dungeon: string, species: string): SpawnEntry[] =>
    DUNGEON_SPAWN_TABLES[dungeon].filter(entry => entry.species === species);
const speciesOf = (tables: Readonly<Record<string, readonly SpawnEntry[]>>): Set<string> =>
    new Set(Object.values(tables).flat().map(entry => entry.species));

describe('spawn variety (#7679)', () => {
    it('has all 36 mid-game and 40 late swaps, each at the old weight on every floor', () => {
        expect(SWAPS.filter(([index]) => index <= 44)).toHaveLength(36);
        expect(SWAPS.filter(([index]) => index >= 54)).toHaveLength(40);
        for (const [index, dungeon, out, into, weight] of SWAPS) {
            const at = `#${index} ${out} → ${into}`;
            expect(getDungeonById(dungeon)?.index, at).toBe(index);
            expect(BASE_SPAWN_TABLES[dungeon].filter(entry => entry.species === out), at).toEqual([{ species: out, weight }]);
            expect(rowsOf(dungeon, out), at).toEqual([]);
            expect(rowsOf(dungeon, into), at).toEqual([{ species: into, weight }]);
        }
    });

    it.each(THIN)('%s: raises our own species to %i and keeps every Explorers of Sky row', (dungeon, weight, species, share) => {
        for (const name of species) expect(rowsOf(dungeon, name), name).toEqual([{ species: name, weight }]);
        const original = BASE_SPAWN_TABLES[dungeon].filter(entry => entry.level !== undefined);
        expect(DUNGEON_SPAWN_TABLES[dungeon].filter(entry => entry.level !== undefined)).toEqual(original);
        const names = new Set(original.map(entry => entry.species));
        const kept = wildlifeTiers(dungeon, DUNGEON_SPAWN_TABLES).filter(entry => names.has(entry.species));
        expect(Math.round(kept.reduce((sum, entry) => sum + entry.share, 0) * 100)).toBe(share);
    });

    it('gives Cufant, Barraskewda and Bombirdier a dungeon, and leaves the three that wait out', () => {
        expect(rowsOf('aegis-cave-steel', 'Cufant')).toEqual([{ species: 'Cufant', weight: 1 }]);
        expect(rowsOf('water-maze', 'Barraskewda')).toEqual([{ species: 'Barraskewda', weight: 1 }]);
        expect(rowsOf('chasm-cave', 'Bombirdier')).toEqual([{ species: 'Bombirdier', weight: 1 }]);
        const wild = speciesOf(DUNGEON_SPAWN_TABLES);
        for (const waiting of ['Yungoos', 'Rolycoly', 'Bramblin']) expect(wild.has(waiting), waiting).toBe(false);
    });

    it('leaves nobody without a dungeon but the two legendary Pokémon taken out on purpose', () => {
        const wild = speciesOf(DUNGEON_SPAWN_TABLES);
        expect([...speciesOf(BASE_SPAWN_TABLES)].filter(species => !wild.has(species)).sort()).toEqual(['Gouging Fire', 'Raging Bolt']);
    });

    it('does not touch World Abyss, or any dungeon without a row', () => {
        const edited = new Set(SPAWN_OVERRIDES.map(row => row.dungeon));
        expect(edited.has('world-abyss')).toBe(false);
        for (const { id } of DUNGEON_REGISTRY) {
            if (!edited.has(id)) expect(DUNGEON_SPAWN_TABLES[id], id).toEqual(BASE_SPAWN_TABLES[id]);
        }
    });

    it('changes no Explorers of Sky row anywhere', () => {
        const original = (table: readonly SpawnEntry[]): SpawnEntry[] => table.filter(entry => entry.level !== undefined);
        for (const { id } of DUNGEON_REGISTRY) {
            expect(original(DUNGEON_SPAWN_TABLES[id]), id).toEqual(original(BASE_SPAWN_TABLES[id]));
        }
    });

    it('lists a species once per dungeon among the rows of our own', () => {
        for (const [id, table] of Object.entries(DUNGEON_SPAWN_TABLES)) {
            const own = table.filter(entry => entry.level === undefined).map(entry => entry.species);
            expect(own, id).toEqual([...new Set(own)]);
        }
    });
});
