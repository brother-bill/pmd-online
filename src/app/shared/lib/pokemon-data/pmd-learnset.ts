import { pmdGenerations } from './pmd-generations';

/**
 * Level-up learnsets (#6785, owner 2026-12-14): each species' modern list,
 * from the newest generation whose games teach it anything by level
 * (`levelUpLearnset`). The Explorers of Sky table these helpers used to read
 * (doc 16) is gone; what stays of Explorers of Sky here is its spawn rule,
 * `rollEosMoveset`, which works over any list.
 *
 * Static per-species data: deterministic, identical on every peer, no netcode
 * concern (it feeds starting movesets and level-up learning, both owner-local).
 */

/** @pkmn's `toID`: the identity a move name is compared by. */
function moveId(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * A WILD Pokémon's moveset the way Explorers of Sky builds one at spawn
 * (`GetMonsterMoves`, pmdsky-debug overlay29; docs/audit/wild-move-variance.md
 * §1): walk the level-up list in order, fill the four slots, and once they
 * are full let each newer move overwrite a RANDOM slot. The latest move is
 * always kept; the other three are whatever survived the overwrites, so two
 * Pokémon of one species and level rarely share a set.
 *
 * `learnset` is ascending `[level, move]` pairs, already cut to the moves
 * this game implements (an unimplemented move never takes a slot, so it
 * never leaves one empty). A move the list relists while it is still held
 * takes no draw and no slot, as `defaultMovesetFrom` skips it too; pmdsky-debug
 * does not say what EoS does there. `rand` is called once per overwrite and
 * nowhere else, so a learnset of four moves or fewer draws nothing. Slot
 * order is the fill order, with an overwrite landing in the slot it took.
 */
export function rollEosMoveset(
    learnset: readonly (readonly [number, string])[],
    level: number,
    rand: () => number,
    slots = 4,
): string[] {
    const held: string[] = [];
    for (const [learnLevel, move] of learnset) {
        if (learnLevel > level) break;
        if (held.some(m => moveId(m) === moveId(move))) continue;
        if (held.length < slots) held.push(move);
        else held[Math.min(slots - 1, Math.floor(rand() * slots))] = move;
    }
    return held;
}

// ── Modern level-up learnsets (#6785, owner 2026-12-14) ───────────────────

/** One level-up row: `[level, move name]`, level 0 being "on evolving". */
export type LevelUpRow = readonly [number, string];

/** A level-up source in @pkmn's learnset notation: `9L49` = gen 9, level 49. */
const LEVEL_UP_SOURCE = /^(\d)L(\d+)$/;

/** `${genNum}:${species id}` → the list, so each species is read once a generation. */
const levelUpCache = new Map<string, Promise<readonly LevelUpRow[]>>();

/**
 * A species' level-up moves from the NEWEST generation (at or below
 * `genNum`) whose games teach it anything by level: Gardevoir's
 * Scarlet/Violet list, Lopunny's Sword/Shield one (it is not in
 * Scarlet/Violet), Chatot's from generation 7. Only that generation's `NL`
 * sources are read, one row per source (a move listed at two levels is two
 * rows), sorted by level. Level 0 (learned on evolving) stays a row at 0.
 *
 * Within one level, status moves (category Status) come before damaging
 * ones, each group in the dex's own key order (docs/audit/modern-learnsets.md
 * §2.3). The games' order inside a level is not in @pkmn's data, and its key
 * order is alphabetical by move id, so without this the alphabet picked which
 * of a crowded level 1 a Lv-5 Pokémon kept: `defaultMovesetFrom` and
 * `rollEosMoveset` keep the LATEST moves, and Pikachu kept Sweet Kiss and
 * Tail Whip over Quick Attack and Nuzzle. Damaging moves last means the last
 * four lean towards attacks, by one rule for every reader of the list.
 *
 * A form whose own learnset teaches nothing by level (Deoxys-Attack,
 * Rotom-Wash, Shaymin-Sky) reads its base species (`changesFrom`, else
 * `baseSpecies`); a form with a list of its own (Wormadam-Sandy, Alolan
 * Raichu) keeps it. A move the dex does not hold is left out, since it has
 * no name to give. An unknown species is `[]`.
 */
export function levelUpLearnset(speciesName: string, genNum = 9): Promise<readonly LevelUpRow[]> {
    const gen = pmdGenerations.get(genNum);
    const species = gen.species.get(speciesName);
    if (!species) return Promise.resolve([]);
    const key = `${genNum}:${species.id}`;
    let cached = levelUpCache.get(key);
    if (!cached) {
        cached = readLevelUpLearnset(gen, species.id, genNum).then(list => {
            if (list.length > 0) return list;
            const base = learnsetBaseOf(species);
            return base ? levelUpLearnset(base, genNum) : list;
        });
        levelUpCache.set(key, cached);
    }
    return cached;
}

type PmdGeneration = ReturnType<typeof pmdGenerations.get>;

/**
 * The species a form without a level-up list of its own reads instead
 * (Rotom-Wash's is Rotom), or undefined for a base species.
 */
function learnsetBaseOf(species: {
    readonly name: string;
    readonly baseSpecies: string;
    readonly changesFrom?: string;
}): string | undefined {
    const base = species.changesFrom ?? species.baseSpecies;
    return base && base !== species.name ? base : undefined;
}

/**
 * Does the dex list `moveName` for this species by ANY source (level-up, TM,
 * tutor, egg, event)? A form follows `levelUpLearnset`'s rule: one with a
 * level-up list of its own (Wormadam-Sandy, Alolan Raichu) is asked about its
 * own moves alone, and one without is asked about its base species' as well.
 * "As well", because the dex files the one move an appliance adds under the
 * form: Rotom-Wash is Hydro Pump and everything Rotom learns. Deoxys's
 * Attack, Defense and Speed forms have no list in the dex at all, so they
 * learn what Deoxys does. An unknown species learns nothing.
 */
export async function learnsetHas(speciesName: string, moveName: string, genNum = 9): Promise<boolean> {
    const gen = pmdGenerations.get(genNum);
    const learnset = (await gen.learnsets.get(speciesName))?.learnset ?? {};
    if (moveId(moveName) in learnset) return true;
    if (Object.values(learnset).some(sources => sources.some(source => LEVEL_UP_SOURCE.test(source)))) return false;
    const species = gen.species.get(speciesName);
    const base = species && learnsetBaseOf(species);
    return base ? learnsetHas(base, moveName, genNum) : false;
}

/** The species' own newest level-up list, with no fallback; `[]` when it has none. */
async function readLevelUpLearnset(
    gen: PmdGeneration,
    speciesId: string,
    genNum: number,
): Promise<readonly LevelUpRow[]> {
    const learnset = (await gen.learnsets.get(speciesId))?.learnset;
    if (!learnset) return [];

    let newest = 0;
    for (const sources of Object.values(learnset)) {
        for (const source of sources) {
            const match = LEVEL_UP_SOURCE.exec(source);
            if (!match) continue;
            const sourceGen = Number(match[1]);
            if (sourceGen <= genNum && sourceGen > newest) newest = sourceGen;
        }
    }
    if (newest === 0) return [];

    const rows: { row: LevelUpRow; status: boolean }[] = [];
    for (const [moveId, sources] of Object.entries(learnset)) {
        const move = gen.moves.get(moveId);
        if (!move) continue;
        const status = move.category === 'Status';
        for (const source of sources) {
            const match = LEVEL_UP_SOURCE.exec(source);
            if (match && Number(match[1]) === newest) rows.push({ row: [Number(match[2]), move.name], status });
        }
    }
    // Level, then status before damaging; Array.prototype.sort is stable, so
    // each group keeps the dex's key order.
    rows.sort((a, b) => a.row[0] - b.row[0] || Number(b.status) - Number(a.status));
    return Object.freeze(rows.map(({ row }) => row));
}

/** Moves a list teaches at EXACTLY `level`, in the list's order. */
export function movesLearnedAt(list: readonly LevelUpRow[], level: number): string[] {
    return list.filter(([lv]) => lv === level).map(([, move]) => move);
}

/**
 * A starting moveset from a list: the most-recently-learned DISTINCT moves
 * at or below `level` (up to `keep`), in ascending learn order, a repeated
 * move sitting at its latest level. `[]` when the list teaches nothing by
 * `level`.
 *
 * A list can relist a move a species already knows. Taking the last `keep`
 * verbatim spent real move slots on the repeat (under the Explorers of Sky
 * table a Lv-15 Charmeleon fought with Scratch / Ember / Ember /
 * Smokescreen, three moves). So the walk runs most-recent-first, skips a
 * move already kept, and reaches back through earlier levels until `keep`
 * distinct moves are found or the list runs out.
 */
export function defaultMovesetFrom(list: readonly LevelUpRow[], level: number, keep = 4): string[] {
    const moves = list.filter(([lv]) => lv <= level).map(([, move]) => move);
    const kept: string[] = [];
    const seen = new Set<string>();
    for (let i = moves.length - 1; i >= 0 && kept.length < keep; i--) {
        const id = moveId(moves[i]);
        if (seen.has(id)) continue;
        seen.add(id);
        kept.push(moves[i]);
    }
    return kept.reverse();
}
