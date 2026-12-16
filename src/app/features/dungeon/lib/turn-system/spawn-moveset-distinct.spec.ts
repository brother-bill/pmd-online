import {
    DUNGEON_REGISTRY,
    bossLevel,
    clampSpawnLevel,
    dungeonLevel,
    enemyLevelForFloor,
} from '../../../../shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../../config/dungeon-spawn-tables.generated';
import {
    PIT_ENTRY_LEVEL,
    PIT_SEGMENT_FLOORS,
    pitEnemyLevel,
    pitSegmentDef,
} from '../../../../shared/config/pit-config';
import { getDefaultMoveset } from './entity-stats-factory';

/**
 * "Four moves" has to mean four DIFFERENT moves.
 *
 * The EoS learnset table relists a move a species already knows (Charmeleon
 * learns Ember at 1 and again at 13; Graveler relists Mud Sport at 4), and
 * `pmdDefaultMoveset` used to take the last four entries verbatim — so a
 * Lv-15 Charmeleon spawned with Scratch / Ember / Ember / Smokescreen and
 * fought the run with three moves in four slots. The level-sync job (#238)
 * measured 74 duplicate pairs over its 2495-pair enumeration. Since #6785
 * the kits come from the modern lists (`defaultMovesetFrom`, the same walk),
 * which relist far less, but still do.
 *
 * This spec enumerates every species×level the game can actually spawn —
 * all 104 dungeons' per-floor spawn tables, their bosses, the whole Pit
 * cycle, and the Pit's level-5 entrants, 8985 pairs over 973 species, 112
 * of which used to duplicate — and asserts every moveset is a set. It is
 * the guard against the next learnset regeneration quietly reintroducing
 * the wasted slot.
 */

interface SpawnPair {
    species: string;
    level: number;
    /** Where the pair comes from, so a failure names something findable. */
    origin: string;
}

/** Every (species, level) a spawn can be built at, de-duplicated. */
function enumerateSpawnPairs(): SpawnPair[] {
    const byKey = new Map<string, SpawnPair>();
    const add = (species: string, level: number, origin: string) => {
        const key = `${species}@${level}`;
        if (!byKey.has(key)) byKey.set(key, { species, level, origin });
    };

    // Main quest: every spawn-table entry on every floor it can appear on,
    // at the level enemy-spawner's spawnLevelFor would hand it (an explicit
    // EoS level is clamped to the floor; a floorless entry takes the floor
    // formula, which dungeon.scene passes as levelMin === levelMax).
    const speciesEverSpawned = new Set<string>();
    for (const dungeon of DUNGEON_REGISTRY) {
        const dl = dungeonLevel(dungeon.index);
        for (const entry of DUNGEON_SPAWN_TABLES[dungeon.id] ?? []) {
            speciesEverSpawned.add(entry.species);
            const [from, to] = entry.floors ?? [1, dungeon.floors];
            for (let floor = Math.max(1, from); floor <= Math.min(to, dungeon.floors); floor++) {
                const level =
                    entry.level === undefined
                        ? enemyLevelForFloor(dl, floor, dungeon.floors)
                        : clampSpawnLevel(entry.level, dl, floor, dungeon.floors);
                add(entry.species, level, `${dungeon.id} F${floor}`);
            }
        }
        // Bosses pad their kit from the level moveset (getBossMoveset).
        add(dungeon.boss.species, bossLevel(dl), `${dungeon.id} boss`);
    }

    // The Pit: one full cycle through every segment, at the depth ramp.
    for (let floor = 1; floor <= PIT_SEGMENT_FLOORS * DUNGEON_REGISTRY.length; floor++) {
        const segment = pitSegmentDef(floor);
        const level = pitEnemyLevel(floor);
        for (const entry of DUNGEON_SPAWN_TABLES[segment.id] ?? []) {
            add(entry.species, level, `pit F${floor}`);
        }
    }

    // Pit entrants (and fishing catches) are level-5 copies of any species.
    for (const species of speciesEverSpawned) {
        add(species, PIT_ENTRY_LEVEL, 'pit entrant');
    }

    return [...byKey.values()];
}

const PAIRS = enumerateSpawnPairs();

describe('spawn movesets are sets, never a wasted slot (#238 follow-up)', () => {
    it('enumerates the whole spawnable species x level space', () => {
        // Sanity floor on the enumeration itself: if a refactor shrinks this
        // to a handful of pairs the duplicate check below stops meaning
        // anything. 2495 is the level-sync job's count — the floor, not the
        // target; this walk is broader (see the header).
        expect(PAIRS.length).toBeGreaterThanOrEqual(2495);
        expect(new Set(PAIRS.map(p => p.species)).size).toBeGreaterThan(300);
    });

    it('never hands the same move to two slots', async () => {
        const offenders: string[] = [];

        // Sequential per species, parallel within it: @pkmn learnsets are
        // fetched per species and this walks a few thousand pairs.
        const bySpecies = new Map<string, SpawnPair[]>();
        for (const pair of PAIRS) {
            const list = bySpecies.get(pair.species);
            if (list) list.push(pair);
            else bySpecies.set(pair.species, [pair]);
        }

        for (const [species, pairs] of bySpecies) {
            const movesets = await Promise.all(
                pairs.map(p => getDefaultMoveset(p.species, p.level)),
            );
            movesets.forEach((moves, i) => {
                if (new Set(moves).size === moves.length) return;
                offenders.push(
                    `${species}@${pairs[i].level} (${pairs[i].origin}): ${moves.join(' / ')}`,
                );
            });
        }

        expect(offenders).toEqual([]);
        // ~0.4s alone on the development box, and the widest walk in the unit
        // suite: the ceiling is headroom for a loaded runner, not a budget.
    }, 30_000);

    it('still fills all four slots when the learnset has four distinct moves', async () => {
        // Deduping must reach BACK for a replacement, not shrink the kit:
        // Charmeleon@15 was Scratch/Ember/Ember/Smokescreen on the Explorers
        // table. The modern lists relist too: the dex lists Walking Wake's
        // Bite at 7 twice, so a verbatim last four at 7 would be
        // Aqua Jet/Twister/Bite/Bite (level 1 puts its status moves first).
        const moves = await getDefaultMoveset('Walking Wake', 7);
        expect(new Set(moves).size).toBe(4);
        expect(moves).toEqual(['Sunny Day', 'Aqua Jet', 'Twister', 'Bite']);
    });

    it('returns the short kit honestly when the learnset has nothing else', async () => {
        // Cascoon knows exactly one move (Harden, relisted) — one slot, not
        // four copies, and never a pad-out invention.
        const moves = await getDefaultMoveset('Cascoon', 10);
        expect(moves).toEqual(['Harden']);
    });
});
