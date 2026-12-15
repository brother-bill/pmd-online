import { PMD_LEARNSET } from './pmd-learnset.generated';
import { pmdGenerations } from './pmd-generations';
import { getPMDSpecies } from './pmd-species-adapter';

/**
 * PMD (Explorers of Sky) level-up learnsets (doc 16). The generated table
 * covers gen 1-4; for gen 5+ mons (and the few unmapped alt-forms) these helpers
 * return null so the caller falls back to @pkmn/data learnsets — the same
 * "PMD-authentic where we have it, @pkmn otherwise" pattern as moves/abilities.
 *
 * Static per-species data — deterministic, identical on every peer, no netcode
 * concern (it feeds starting movesets and level-up learning, both owner-local).
 */

/** Ordered [level, moveName] pairs from the EoS table, or null (fall back). */
export function pmdLevelUpMoves(speciesName: string): readonly [number, string][] | null {
    const sp = getPMDSpecies(speciesName);
    return sp ? PMD_LEARNSET[sp.id] ?? null : null;
}

/** Moves learned at EXACTLY `level`, or null when the species isn't in the table. */
export function pmdMovesLearnedAt(speciesName: string, level: number): string[] | null {
    const ls = pmdLevelUpMoves(speciesName);
    if (!ls) return null;
    return ls.filter(([lv]) => lv === level).map(([, m]) => m);
}

/** @pkmn's `toID`: the identity a move name is compared by. */
function moveId(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Starting moveset: the most-recently-learned DISTINCT level-up moves at or
 * below `level` (up to `keep`), matching getDefaultMoveset's selection. Null
 * when the species isn't in the EoS table, or has no moves by this level →
 * fall back.
 *
 * The EoS table relists a move a species already knows (Charmeleon learns
 * Ember at 1 and again at 13, Cascoon learns Harden four times). Taking the
 * last `keep` verbatim spent real move slots on the repeat — a Lv-15
 * Charmeleon fought with Scratch / Ember / Ember / Smokescreen, i.e. three
 * moves. So the walk runs most-recent-first, skips a move already kept, and
 * keeps reaching back through earlier levels until `keep` distinct moves are
 * found (or the learnset runs out). Ordering is unchanged — ascending learn
 * level, a repeated move sitting at its LATEST occurrence — so a moveset only
 * moves where a duplicate used to be.
 */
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
 * takes no draw and no slot, as `pmdDefaultMoveset` skips it too; pmdsky-debug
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

export function pmdDefaultMoveset(speciesName: string, level: number, keep = 4): string[] | null {
    const ls = pmdLevelUpMoves(speciesName);
    if (!ls) return null;
    const moves = ls.filter(([lv]) => lv <= level).map(([, m]) => m);
    if (!moves.length) return null;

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

// ── Modern level-up learnsets (#6785, owner 2026-12-14) ───────────────────
//
// The source that replaces the Explorers of Sky table above. Part 1 adds it
// beside the old one and changes no caller; the EoS helpers stay until their
// callers move over and a cleanup ticket deletes them.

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
 * rows), sorted by level with a stable sort, so moves sharing a level keep
 * the dex's own key order, as the gen 5+ path in `entity-stats-factory.ts`
 * does. Level 0 (learned on evolving) stays a row at 0.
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
            const base = species.changesFrom ?? species.baseSpecies;
            return base && base !== species.name ? levelUpLearnset(base, genNum) : list;
        });
        levelUpCache.set(key, cached);
    }
    return cached;
}

type PmdGeneration = ReturnType<typeof pmdGenerations.get>;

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

    const rows: LevelUpRow[] = [];
    for (const [moveId, sources] of Object.entries(learnset)) {
        const move = gen.moves.get(moveId);
        if (!move) continue;
        for (const source of sources) {
            const match = LEVEL_UP_SOURCE.exec(source);
            if (match && Number(match[1]) === newest) rows.push([Number(match[2]), move.name]);
        }
    }
    // Array.prototype.sort is stable: one level keeps the dex's key order.
    return Object.freeze(rows.sort((a, b) => a[0] - b[0]));
}

/** Moves a list teaches at EXACTLY `level`, in the list's order. */
export function movesLearnedAt(list: readonly LevelUpRow[], level: number): string[] {
    return list.filter(([lv]) => lv === level).map(([, move]) => move);
}

/**
 * A starting moveset from a list: the most-recently-learned DISTINCT moves
 * at or below `level` (up to `keep`), in ascending learn order, a repeated
 * move sitting at its latest level. The same walk as `pmdDefaultMoveset`
 * (see its comment), over a list instead of the EoS table. `[]` when the
 * list teaches nothing by `level`.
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
