/**
 * Where an Egg comes from (doc 91 §3): the "???" reward of a daily board
 * notice, as in Explorers of Sky, with its species and gender fixed by the
 * notice itself.
 *
 * - **Which notice** is pmd-contracts' `boardEgg` (the notice's id against
 *   `EGG_BOARD_CHANCE`), because api-time re-runs it for the register's
 *   `egg` mint (EG-2).
 * - **The species** (`eggSpeciesFor`, §3.2) is drawn from the base forms of
 *   the Pokémon on the spawn table of the notice's dungeon at its
 *   `targetFloor`, as EoS draws from the floor the mission was on.
 * - **The gender** (`eggGenderFor`, §3.3) is the floor's parity: odd gives a
 *   male, even a female, where the species has both.
 *
 * All of it is decided by the notice alone, never the gameplay RNG stream,
 * so every player on a notice sees the same Egg. A floor with no candidate
 * carries no Egg (§3.2), which `boardEgg` cannot see, so the board asks
 * `noticeEgg` before it shows a "???".
 */
import { boardEgg, hashString, type Mission } from '@singularity/pmd-contracts';
import type { SpawnEntry } from '../../../../shared/config/dungeon-registry';
import { isLegendarySpecies, pmdGenerations, speciesGenders } from '../../../../shared/lib/pokemon-data';
import type { NewEgg } from '../../../../shared/lib/records/egg-records';
import { hash32 } from '../../../../shared/lib/util/rng';
import { eggMoveBaseSpecies, hatchEggMovesFor } from '../../../dungeon/lib/progression';

/** The spawn tables the board reads, keyed by registry dungeon id (`DungeonSpawnTablesService`). */
export type EggSpawnTables = Readonly<Record<string, readonly SpawnEntry[]>>;

/** The fields of a notice that decide its Egg. */
export type EggNotice = Pick<Mission, 'id' | 'kind' | 'dungeonId' | 'targetFloor'>;

/** The last National Dex number Explorers of Sky has (Arceus). */
const EOS_LAST_DEX = 493;

/** The regional formes a newer-than-EoS species can be (the egg-move generator's list). */
const REGIONAL_FORMES: readonly string[] = ['Alola', 'Galar', 'Hisui', 'Paldea'];

/** EoS recruits Kecleon its own way, and no Egg holds one (doc 91 §1, §3.2). */
const NO_EGG_SPECIES: ReadonlySet<string> = new Set(['kecleon']);

/** The grant id of a notice's Egg (doc 91 §3.1): fixed, so a turn-in cannot pay twice. */
export function eggGrantId(missionId: string): string {
    return `mission:${missionId}:egg`;
}

/**
 * Whether `species` (a base form) can come from an Egg (doc 91 §3.2): never a
 * legendary or mythical, never Kecleon, and a species newer than EoS (past
 * Dex 493, or a regional form) only when it has an egg move the game can give
 * it (the owner's rule). "Can give" is `hatchEggMovesFor`, the list the hatch
 * draws from, so a newer species is never an Egg that hatches with none.
 */
export function canHatchFromEgg(species: string): boolean {
    const dex = pmdGenerations.get(9).species.get(species);
    if (!dex) return false;
    if (NO_EGG_SPECIES.has(dex.id) || isLegendarySpecies(dex.name)) return false;
    const newer = dex.num > EOS_LAST_DEX || REGIONAL_FORMES.some(region => dex.forme.startsWith(region));
    return !newer || hatchEggMovesFor(dex.name).length > 0;
}

/**
 * The species an Egg can be on this floor: each spawn-table entry of the
 * notice's dungeon whose floor band holds `targetFloor` (an entry with no band
 * spawns on every floor), walked back to its base form, kept when
 * `canHatchFromEgg`, without repeats and sorted by name, so a reordered table
 * draws the same Egg. Whether the dungeon lets you recruit does not matter.
 */
export function eggCandidates(notice: Pick<EggNotice, 'dungeonId' | 'targetFloor'>, tables: EggSpawnTables): string[] {
    const gen = pmdGenerations.get(9);
    const floor = notice.targetFloor;
    const found = new Set<string>();
    for (const entry of tables[notice.dungeonId] ?? []) {
        if (entry.floors && (floor < entry.floors[0] || floor > entry.floors[1])) continue;
        const base = gen.species.get(eggMoveBaseSpecies(entry.species))?.name;
        if (base && canHatchFromEgg(base)) found.add(base);
    }
    return [...found].sort((a, b) => a.localeCompare(b, 'en'));
}

/**
 * The species of this notice's Egg (doc 91 §3.2): one of `eggCandidates`,
 * uniform, drawn from the notice's id. Null when the floor has no candidate,
 * which means the notice carries no Egg. Says nothing about whether the
 * notice carries one at all (that is `boardEgg`; `noticeEgg` asks both).
 */
export function eggSpeciesFor(notice: EggNotice, tables: EggSpawnTables): string | null {
    const candidates = eggCandidates(notice, tables);
    if (candidates.length === 0) return null;
    return candidates[hash32(hashString(`egg-species:${notice.id}`)) % candidates.length];
}

/**
 * The Egg's gender (doc 91 §3.3): an odd floor gives a male and an even
 * floor a female, where the species has both. A species with one gender
 * keeps it; a genderless one is null.
 */
export function eggGenderFor(species: string, floor: number): 'M' | 'F' | null {
    const genders = speciesGenders(species);
    if (genders.length === 0) return null;
    if (genders.length === 1) return genders[0];
    return floor % 2 === 1 ? 'M' : 'F';
}

/**
 * The Egg this notice's "???" is, or null when it carries none: not a daily
 * notice, not picked by `boardEgg`, or a floor with no candidate. The record
 * fields EG-3's `EggService.receive` takes.
 */
export function noticeEgg(notice: EggNotice, tables: EggSpawnTables): NewEgg | null {
    if (!boardEgg(notice)) return null;
    const species = eggSpeciesFor(notice, tables);
    if (!species) return null;
    return {
        id: eggGrantId(notice.id),
        species,
        gender: eggGenderFor(species, notice.targetFloor),
        floor: notice.targetFloor,
    };
}
