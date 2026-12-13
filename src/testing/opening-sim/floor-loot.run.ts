/**
 * The floor-loot supply by band and by act (docs/audit/loot-pool-sources.md
 * §4 and §8 step 4): belly a floor and Golden and Joy Seeds a run, from
 * `OpeningRunSim.rollRunLoot` (the sim's three-step draw on each dungeon's
 * own theme × band pool), beside the same numbers for the one pool every
 * floor drew before generator v16, rolled the same way.
 *
 * A tool, not a test: nothing in the suite includes it. Run it with
 *
 *     pnpm exec vitest run --config vitest.opening-sim.config.ts src/testing/opening-sim/floor-loot.run.ts
 *
 * (`pnpm sim:opening` picks it up too, being a `*.run.ts`). The report lands
 * in `node_modules/.cache/opening-sim/floor-loot.md` (OPENING_SIM_OUT
 * overrides the folder). FLOOR_LOOT_RUNS sets the runs per dungeon (default
 * 400).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE, getFloorItemDensity } from '../../app/shared/config/balance.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../app/shared/config/dungeon-registry';
import type { DungeonDef } from '../../app/shared/config/dungeon-registry';
import { ITEM_REGISTRY } from '../../app/shared/config/item-registry';
import { floorItemBelly, lootBandFor } from '../../app/shared/lib/items/floor-loot-pool';
import type { LootBand } from '../../app/shared/lib/items/floor-loot-pool';
import { OpeningRunSim, type SimLoot } from './opening-run-sim';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env['FLOOR_LOOT_RUNS'] ?? 400);
const OUT = resolve(env['OPENING_SIM_OUT'] ?? 'node_modules/.cache/opening-sim');

/** The one pool before v16: every `floorLoot` row, treasure included, at round(base x 2). */
const V15_POOL: readonly string[] = Object.values(ITEM_REGISTRY)
    .filter(item => item.floorLoot)
    .flatMap(item => Array<string>(Math.round(Math.max(1, item.lootWeight ?? item.shopWeight) * 2)).fill(item.id));

/** A run's loot from the v15 pool, on the same draw count as the sim: pile, else one pick. */
function v15RunLoot(def: DungeonDef, seed: number): SimLoot {
    const rand = mulberry32(seed | 0);
    const loot: SimLoot = { floors: 0, itemTiles: 0, belly: 0, goldenSeeds: 0, joySeeds: 0 };
    const draws = getFloorItemDensity(dungeonLevel(def.index));
    for (let floor = 1; floor <= def.floors + 1; floor++) {
        loot.floors++;
        for (let i = 0; i < draws; i++) {
            loot.itemTiles++;
            if (rand() < BALANCE.moneyPileChance) continue;
            const item = V15_POOL[Math.floor(rand() * V15_POOL.length)];
            loot.belly += floorItemBelly(item);
            if (item === 'golden_seed') loot.goldenSeeds++;
            if (item === 'joy_seed') loot.joySeeds++;
        }
    }
    return loot;
}

interface Tally {
    dungeons: number;
    runs: number;
    floors: number;
    belly: number;
    golden: number;
    joy: number;
}
const tally = (): Tally => ({ dungeons: 0, runs: 0, floors: 0, belly: 0, golden: 0, joy: 0 });
function add(t: Tally, loot: SimLoot): void {
    t.runs++;
    t.floors += loot.floors;
    t.belly += loot.belly;
    t.golden += loot.goldenSeeds;
    t.joy += loot.joySeeds;
}

/** §4's acts, by registry index. */
const ACTS: readonly { act: number; from: number; to: number }[] = [
    { act: 1, from: 1, to: 10 },
    { act: 2, from: 11, to: 25 },
    { act: 3, from: 26, to: 40 },
    { act: 4, from: 41, to: 55 },
    { act: 5, from: 56, to: 70 },
    { act: 6, from: 71, to: 85 },
    { act: 7, from: 86, to: 95 },
    { act: 8, from: 96, to: 104 },
];
const BANDS: readonly LootBand[] = ['beginner', 'middle', 'late', 'deep'];

const f2 = (n: number) => n.toFixed(2);
function row(label: string, now: Tally, before: Tally): string {
    return `| ${label} | ${now.dungeons} | ${f2(now.belly / now.floors)} | ${f2(before.belly / before.floors)} | ${f2(now.golden / now.runs)} | ${f2(before.golden / before.runs)} | ${f2(now.joy / now.runs)} | ${f2(before.joy / before.runs)} |`;
}
const HEAD = [
    '| Rows | Dungeons | Belly a floor (v16) | (v15) | Golden Seeds a run (v16) | (v15) | Joy Seeds a run (v16) | (v15) |',
    '|---|---|---|---|---|---|---|---|',
];

describe('floor-loot supply', () => {
    it('prints the table', { timeout: 0 }, () => {
        mkdirSync(OUT, { recursive: true });
        const byBand = new Map<LootBand, [Tally, Tally]>(BANDS.map(band => [band, [tally(), tally()]]));
        const byAct = new Map<number, [Tally, Tally]>(ACTS.map(({ act }) => [act, [tally(), tally()]]));
        for (const def of DUNGEON_REGISTRY) {
            const band = lootBandFor(dungeonLevel(def.index));
            const act = ACTS.find(a => def.index >= a.from && def.index <= a.to)?.act;
            const targets = [byBand.get(band)!, ...(act === undefined ? [] : [byAct.get(act)!])];
            for (const [now, before] of targets) {
                now.dungeons++;
                before.dungeons++;
            }
            for (let r = 0; r < RUNS; r++) {
                const seed = (def.index * 100_003 + r * 7919) | 0;
                const now = new OpeningRunSim({ dungeonId: def.id, seed, players: [] }).rollRunLoot();
                const before = v15RunLoot(def, seed);
                for (const [n, b] of targets) {
                    add(n, now);
                    add(b, before);
                }
            }
        }
        const lines = [
            `# Floor-loot supply, v16 against v15 (${RUNS} runs a dungeon, boss floor included)`,
            '',
            'Belly a floor counts every find a team could eat (`floorItemBelly`), kept or not.',
            '',
            '## By band',
            '',
            ...HEAD,
            ...BANDS.map(band => row(band, ...byBand.get(band)!)),
            '',
            '## By act (§4)',
            '',
            ...HEAD,
            ...ACTS.map(({ act, from, to }) => row(`Act ${act} (D${from}–${to})`, ...byAct.get(act)!)),
            '',
        ];
        const text = lines.join('\n');
        writeFileSync(join(OUT, 'floor-loot.md'), text);
        console.log(text);
    });
});
