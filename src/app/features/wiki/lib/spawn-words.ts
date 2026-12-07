/**
 * The finder's light half: the words and the search over a built
 * `SpawnIndex`, with no table, dex or recruit data behind them. The wiki's
 * finder imports this statically and loads `spawn-index.ts` (which pulls in
 * the spawn tables) on demand; see `spawn-finder/spawn-finder-data.ts`.
 */
import type { WildTier } from '../../dungeon/lib/wildlife/wildlife-tiers';
import type { DungeonSpawnRow, FloorBand, SpawnIndex, SpeciesSpawns } from './spawn-types';

/** The Set Out gate's tier words, in English (`set_out.wildlife.tier.*`). */
export const TIER_WORDS: Readonly<Record<WildTier, string>> = {
    common: 'Common',
    uncommon: 'Uncommon',
    rare: 'Rare',
    veryRare: 'Very rare',
};

/** `B3F`, as the game names a floor. */
export function floorName(floor: number): string {
    return `B${floor}F`;
}

/** `B1F–B3F`, or `B2F` for one floor. */
export function bandName([from, to]: FloorBand): string {
    return from === to ? floorName(from) : `${floorName(from)}–${floorName(to)}`;
}

/** `Every floor`, or the bands joined; `inSentence` writes `every floor` for the middle of a line. */
export function floorsText(row: Pick<DungeonSpawnRow, 'bands'>, inSentence = false): string {
    if (row.bands) return row.bands.map(bandName).join(', ');
    return inSentence ? 'every floor' : 'Every floor';
}

/** `8.2%`, `0.4%`, `<0.1%`, `−10%`: one decimal at most, a real minus sign. */
export function percentText(fraction: number): string {
    const tenths = Math.round(fraction * 1000);
    if (tenths === 0) return fraction > 0 ? '<0.1%' : '0%';
    const text = (Math.abs(tenths) / 10).toFixed(1).replace(/\.0$/, '');
    return `${tenths < 0 ? '−' : ''}${text}%`;
}

/** Lowercase, no accents, no spaces or punctuation; hiragana read as katakana. */
export function searchKey(text: string): string {
    return text
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[\u3041-\u3096]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60))
        .toLowerCase()
        .replace(/[\s'’.:\-_♀♂]+/g, '');
}

/**
 * Every name a species is searched by: the dex's (`Linoone-Galar`), the
 * Spanish and Japanese, and for a regional form the way players say it
 * (`Galarian Linoone`, `Galar Linoone`).
 */
export function speciesSearchNames(species: SpeciesSpawns): string[] {
    const regional = species.regional ? [species.regional.label, `${species.regional.region} ${species.regional.base}`] : [];
    return [species.name, ...regional, species.es, species.ja].filter((n): n is string => !!n);
}

/** The species whose English, Spanish or Japanese name contains `query`: name starts first, then dex order. */
export function searchSpecies(index: SpawnIndex, query: string): SpeciesSpawns[] {
    const key = searchKey(query);
    if (!key) return [];
    const scored: { species: SpeciesSpawns; score: number }[] = [];
    for (const species of index.species) {
        const keys = speciesSearchNames(species).map(searchKey);
        if (keys.some(k => k === key)) scored.push({ species, score: 0 });
        else if (keys.some(k => k.startsWith(key))) scored.push({ species, score: 1 });
        else if (keys.some(k => k.includes(key))) scored.push({ species, score: 2 });
    }
    return scored.sort((a, b) => a.score - b.score || a.species.dexNo - b.species.dexNo).map(s => s.species);
}

/** One generation of the National Dex: the finder's Pokédex shows one at a time. */
export interface DexGeneration {
    readonly gen: number;
    /** The region it was introduced in, in English. */
    readonly region: string;
    readonly from: number;
    readonly to: number;
}

/**
 * The National Dex by generation. `spawn-index.spec.ts` holds every range to
 * the dex's own `gen` of each species, and the last `to` to the dex's last
 * number, so a new generation in @pkmn fails it until it gets a row.
 */
export const DEX_GENERATIONS: readonly DexGeneration[] = [
    { gen: 1, region: 'Kanto', from: 1, to: 151 },
    { gen: 2, region: 'Johto', from: 152, to: 251 },
    { gen: 3, region: 'Hoenn', from: 252, to: 386 },
    { gen: 4, region: 'Sinnoh', from: 387, to: 493 },
    { gen: 5, region: 'Unova', from: 494, to: 649 },
    { gen: 6, region: 'Kalos', from: 650, to: 721 },
    { gen: 7, region: 'Alola', from: 722, to: 809 },
    { gen: 8, region: 'Galar', from: 810, to: 905 },
    { gen: 9, region: 'Paldea', from: 906, to: 1025 },
];

/** `Generation 1 (Kanto), No. 1–151`. */
export function generationLabel(generation: DexGeneration): string {
    return `Generation ${generation.gen} (${generation.region}), No. ${generation.from}–${generation.to}`;
}

/** The species of one generation, in dex order. */
export function speciesOfGeneration(index: SpawnIndex, generation: DexGeneration): SpeciesSpawns[] {
    return index.species.filter(species => species.dexNo >= generation.from && species.dexNo <= generation.to);
}

/**
 * How a species evolves, in the few words a Pokédex row has room for, read
 * off its family (`evolutionLine`, the Luminous Spring's own edges): `From
 * Haunter with a Link Cable`, `Into Gengar with a Link Cable`, and for an
 * evolution the main series has and the Spring does not, `Into
 * Ninetales-Alola: not here yet`.
 */
export function evolutionShort(species: Pick<SpeciesSpawns, 'name' | 'family' | 'evolvesElsewhere'>): string[] {
    const steps = species.family?.steps ?? [];
    return [
        ...steps.filter(step => step.to === species.name).map(step => `From ${step.from} ${step.condition}`),
        ...steps.filter(step => step.from === species.name).map(step => `Into ${step.to} ${step.condition}`),
        ...species.evolvesElsewhere.map(name => `Into ${name}: not here yet`),
    ];
}

/** `Tiny Woods (common, 7.7%, every floor)`: one place a species lives, in a line. */
export function placeText(dungeonName: string, row: DungeonSpawnRow): string {
    return `${dungeonName} (${TIER_WORDS[row.tier].toLowerCase()}, ${percentText(row.share)}, ${floorsText(row, true)})`;
}
