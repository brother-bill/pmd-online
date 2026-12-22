import { DUNGEON_REGISTRY, type DungeonDef, type ThemeTag } from '../dungeon-registry';
import type { ExclusiveType } from './exclusive-effects';
import { EXCLUSIVE_ITEMS_TABLE } from './exclusive-item-additions';
import type { EosExclusiveItem } from './exclusive-item-source';
import { EXCLUSIVE_EFFECT_KINDS_WIRED } from './exclusive-items.tracking';

/**
 * Where each locked-chamber item sits in THIS game (owner 2026-12-12, doc 88
 * §5.1, Q1).
 *
 * EoS puts 17 Silks and 33 legendary items in locked chambers at fixed floors
 * of ten dungeons. Six of them this game does not have (Zero Isle's four,
 * Midnight Forest, Lake Afar, Mt. Mistral, Shimmer Hill). Two it has only as
 * mid-game dungeons without the "Deep" post-game variant (Miracle Sea,
 * Spacial Rift). The last one, Concealed Ruins, it has at 22 floors, short
 * of the B29F that holds the Regis' items. So every chamber item goes by
 * one rule: **our deepest dungeon whose theme matches the item's type, at
 * the EoS floor number.**
 *
 *   - The item's type: a type item's own; a legend's, its species' primary
 *     type in this game (`LEGEND_TYPE`, held to the species data by
 *     `exclusive-chamber-placements.spec.ts`).
 *   - The theme: `TYPE_THEME`, onto the registry's `ThemeTag`s.
 *   - The deepest: the most regular floors (`DungeonDef.floors`), the later
 *     unlock on a tie.
 *   - The floor: the number in the EoS location ("Zero Isle North" 19 →
 *     B19F; "Deep Miracle Sea 3" → B3F). Every one fits its dungeon; the spec
 *     fails the day one would not.
 */

/** The registry theme an exclusive item's type is placed by. */
export const TYPE_THEME: Readonly<Record<ExclusiveType, ThemeTag>> = {
    Normal: 'meadow',
    Fire: 'fire',
    Water: 'water',
    Grass: 'grass',
    Electric: 'electric',
    Ice: 'ice',
    Fighting: 'mountain',
    Poison: 'poison',
    Ground: 'desert',
    Flying: 'sky',
    Psychic: 'space',
    Bug: 'forest',
    Rock: 'rock',
    Ghost: 'spooky',
    Dragon: 'sky',
    Dark: 'spooky',
    Steel: 'steel',
    Fairy: 'meadow',
};

/** Each legend with a chamber item, by its primary type in this game (gen 9 data). */
export const LEGEND_TYPE: Readonly<Record<string, ExclusiveType>> = {
    Articuno: 'Ice',
    Zapdos: 'Electric',
    Moltres: 'Fire',
    Mewtwo: 'Psychic',
    Mew: 'Psychic',
    Raikou: 'Electric',
    Entei: 'Fire',
    Suicune: 'Water',
    Lugia: 'Psychic',
    'Ho-Oh': 'Fire',
    Celebi: 'Psychic',
    Regirock: 'Rock',
    Regice: 'Ice',
    Registeel: 'Steel',
    Latias: 'Dragon',
    Latios: 'Dragon',
    Kyogre: 'Water',
    Groudon: 'Ground',
    Rayquaza: 'Dragon',
    Jirachi: 'Steel',
    Deoxys: 'Psychic',
    Spiritomb: 'Ghost',
    Rotom: 'Electric',
    Uxie: 'Psychic',
    Mesprit: 'Psychic',
    Azelf: 'Psychic',
    Dialga: 'Steel',
    Palkia: 'Water',
    Heatran: 'Fire',
    Regigigas: 'Normal',
    Giratina: 'Ghost',
    Cresselia: 'Psychic',
    Darkrai: 'Dark',
};

export interface ChamberPlacement {
    item: string;
    /** Where EoS has it, as the source writes it. */
    eosDungeon: string;
    eosFloor: string;
    type: ExclusiveType;
    theme: ThemeTag;
    /** Ours: the registry id and the floor (1-based, a regular floor). */
    dungeonId: string;
    floor: number;
}

/** The type a chamber item is placed by, or null when the table cannot say. */
export function chamberItemType(row: EosExclusiveItem): ExclusiveType | null {
    if ('type' in row.appliesTo) return row.appliesTo.type;
    return LEGEND_TYPE[row.appliesTo.species[0]] ?? null;
}

/** The deepest registry dungeon carrying `theme`, the later unlock on a tie. */
export function deepestDungeonFor(theme: ThemeTag): DungeonDef | null {
    let best: DungeonDef | null = null;
    for (const def of DUNGEON_REGISTRY) {
        if (!def.themeTags.includes(theme)) continue;
        if (!best || def.floors > best.floors || (def.floors === best.floors && def.index > best.index)) best = def;
    }
    return best;
}

/** The floor number in an EoS chamber location ("19", "Deep Miracle Sea 3"). */
export function eosChamberFloor(floor: string): number | null {
    const match = /(\d+)\s*$/.exec(floor);
    return match ? Number(match[1]) : null;
}

/**
 * Every locked-chamber item's place in this game, in table order. An item
 * the rule cannot place (no type, no dungeon of the theme, a floor past the
 * dungeon's end) is left out, and the spec names it.
 */
export function chamberPlacements(rows: readonly EosExclusiveItem[] = EXCLUSIVE_ITEMS_TABLE): ChamberPlacement[] {
    const out: ChamberPlacement[] = [];
    for (const row of rows) {
        const chamber = row.sources.find(source => source.kind === 'locked-chamber');
        if (!chamber || chamber.kind !== 'locked-chamber') continue;
        const type = chamberItemType(row);
        const floor = eosChamberFloor(chamber.floor);
        if (!type || floor === null) continue;
        const theme = TYPE_THEME[type];
        const dungeon = deepestDungeonFor(theme);
        if (!dungeon || floor > dungeon.floors) continue;
        out.push({ item: row.name, eosDungeon: chamber.dungeon, eosFloor: chamber.floor, type, theme, dungeonId: dungeon.id, floor });
    }
    return out;
}

/**
 * The placements whose item lies in its chamber today: those whose effect
 * kind the engine reads from the bag (`EXCLUSIVE_EFFECT_KINDS_WIRED`). An
 * item of any other kind has no registry row, so it must never be laid; it
 * joins by itself when its kind is wired (doc 88 §8, EX-6).
 */
export function builtChamberPlacements(): ChamberPlacement[] {
    return chamberPlacements(EXCLUSIVE_ITEMS_TABLE.filter(row => EXCLUSIVE_EFFECT_KINDS_WIRED.has(row.effect.kind)));
}
