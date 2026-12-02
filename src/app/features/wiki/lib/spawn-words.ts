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

/** The species whose English, Spanish or Japanese name contains `query`: name starts first, then dex order. */
export function searchSpecies(index: SpawnIndex, query: string): SpeciesSpawns[] {
    const key = searchKey(query);
    if (!key) return [];
    const scored: { species: SpeciesSpawns; score: number }[] = [];
    for (const species of index.species) {
        const keys = [species.name, species.es, species.ja].filter((n): n is string => !!n).map(searchKey);
        if (keys.some(k => k === key)) scored.push({ species, score: 0 });
        else if (keys.some(k => k.startsWith(key))) scored.push({ species, score: 1 });
        else if (keys.some(k => k.includes(key))) scored.push({ species, score: 2 });
    }
    return scored.sort((a, b) => a.score - b.score || a.species.dexNo - b.species.dexNo).map(s => s.species);
}
