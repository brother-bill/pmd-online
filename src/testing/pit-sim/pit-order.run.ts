/**
 * `pnpm sim:pit-order`: how deep teams get in the Pit when all 104 dungeons
 * come in a random order (doc 106), against today's order on the same teams and
 * seeds, for each way of bringing a dungeon to its floor's strength.
 *
 * It is a tool, not a test: nothing in the suite includes it
 * (`vitest.pit-sim.config.ts`). PIT_ORDER_ARMS is a comma list of the rows of
 * `ARMS`, PIT_ORDER_COUNT how many orders (default 20), PIT_ORDER_FIRST the
 * first one's number (default 1), PIT_ORDER_LIST the orders themselves
 * ("3,17"), PIT_ORDER_SEEDS runs a team plays on each order (default 5, spread
 * over the ten seeds today's order is played on, so both meet the same ones),
 * PIT_ORDER_SEED_FROM where those ten start (default 0; another number is a
 * fresh sample), PIT_ORDER_PARTIES a comma list out of `PARTIES`,
 * PIT_ORDER_SURROUNDINGS=1 adds the weather and the Monster Houses
 * (`PitSimOptions.surroundings`), PIT_ORDER_MINI=1 the mini bosses of doc 103
 * as shipped, to every row, and PIT_ORDER_SHARD ("1/4") plays a share, so
 * the run can be split over processes. The runs go to
 * `node_modules/.cache/pit-sim/order-<PIT_ORDER_TAG>-<shard>.json`, and the
 * last shard to finish prints the tables over all of them.
 *
 * PIT_ORDER_TOLL=wild, house or boss measures single fights instead (`PitRunSim.toll`,
 * what `PIT_GUARDIAN_STRENGTH` was read off): PIT_ORDER_CELLS is a comma list of
 * `arm:floor:teamLevel:scale`, and every dungeon is measured on each.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, vi } from 'vitest';
import { BALANCE } from '../../app/shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../app/shared/config/dungeon-registry';
import { PIT_BOSS_INTERVAL, PIT_SEGMENT_FLOORS } from '../../app/shared/config/pit-config';
import { TODAY, drawOrder, type PitOrderOptions, type PitOrderRules } from './pit-order';
import { PitRunSim, type PitSimMiniBoss } from './pit-run-sim';
import { HOARD, PACKED, STARTER_TEAMS, STRONG, type Bag, type Team } from './pit-sim-teams';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const [SHARD, SHARDS] = (env['PIT_ORDER_SHARD'] ?? '1/1').split('/').map(Number);
const SEEDS = Number(env['PIT_ORDER_SEEDS'] ?? 5);
/** Seeds of today's order, and what each random order's runs are spread over. */
const BASE_SEEDS = 10;
const SEED_FROM = Number(env['PIT_ORDER_SEED_FROM'] ?? 0);
const FIRST = Number(env['PIT_ORDER_FIRST'] ?? 1);
const ORDERS = env['PIT_ORDER_LIST']?.split(',').map(Number) ?? Array.from({ length: Number(env['PIT_ORDER_COUNT'] ?? 20) }, (_, i) => FIRST + i);
const SURROUNDINGS = env['PIT_ORDER_SURROUNDINGS'] === '1';
/** The mini bosses of doc 103, for every row or none. */
const MINI: PitSimMiniBoss | null = env['PIT_ORDER_MINI'] === '1' ? { rule: { ...BALANCE.pitMiniBoss, enabled: true }, ...BALANCE.pitMiniBoss, floor: 'arena' } : null;
const TAG = env['PIT_ORDER_TAG'] ?? 'runs';
const OUT = resolve(env['PIT_SIM_OUT'] ?? 'node_modules/.cache/pit-sim');

type Arm = Omit<PitOrderOptions, 'order'> & { rules?: PitOrderRules };
const BASE = 'today';
const ARMS: Readonly<Record<string, Arm>> = {
    level: { leveling: 'level' },
    stages: { leveling: 'stages' },
    stats: { leveling: 'stats' },
    /** The proposal: the factor, and each guardian by the measured table. */
    fitted: { leveling: 'stats', measuredGuardians: true },
    /** The same, with the dungeons many teams cannot fight below floor 100. */
    guarded: { leveling: 'stats', measuredGuardians: true, rules: { wallsBelow: 100 } },
    'stages-fitted': { leveling: 'stages', measuredGuardians: true },
};
const PARTIES: Readonly<Record<string, { teams: readonly Team[]; bag: Bag; lastFloor: number }>> = {
    starters: { teams: STARTER_TEAMS, bag: PACKED, lastFloor: 150 },
    packed: { teams: STRONG, bag: PACKED, lastFloor: 150 },
    hoarder: { teams: STRONG, bag: HOARD, lastFloor: 300 },
};

interface OrderRun {
    party: string;
    arm: string;
    order: number;
    team: number;
    seed: number;
    reached: number;
    houses: number;
    /** The dungeon the run ended in, by index. */
    endedIn: number;
}

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
/** The variance of a sample. */
const variance = (xs: readonly number[]) => xs.reduce((sum, x) => sum + (x - mean(xs)) ** 2, 0) / Math.max(1, xs.length - 1);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}`;

function table(runs: readonly OrderRun[]): string {
    const lines: string[] = [];
    for (const party of new Set(runs.map(run => run.party))) {
        const mine = runs.filter(run => run.party === party);
        const base = new Map(mine.filter(run => run.arm === BASE).map(run => [`${run.team}-${run.seed}`, run.reached]));
        const share = (played: readonly OrderRun[], hit: (run: OrderRun) => boolean) => `${Math.round((100 * played.filter(hit).length) / Math.max(1, played.length))}%`;
        lines.push(
            `### ${party}${SURROUNDINGS ? ', with weather and Monster Houses' : ''}${MINI ? ', with mini bosses' : ''}`, '',
            '| | runs | mean floor | against today | spread between orders | worst and best order seen | past 50 | falls at 50 | past 100 | falls at 100 |',
            '|---|---|---|---|---|---|---|---|---|---|',
        );
        for (const arm of new Set(mine.map(run => run.arm))) {
            const played = mine.filter(run => run.arm === arm);
            const orders = [...new Set(played.map(run => run.order))].map(order => {
                const gained = played.filter(run => run.order === order).map(run => run.reached - (base.get(`${run.team}-${run.seed}`) ?? NaN));
                return { order, mean: mean(gained), noise: variance(gained) / gained.length };
            }).sort((a, b) => a.mean - b.mean);
            // What is left of the orders' differences once the dice's own share is out
            const spread = Math.sqrt(Math.max(0, variance(orders.map(o => o.mean)) - mean(orders.map(o => o.noise))));
            const half = 1.96 * Math.sqrt(orders.length > 1 ? variance(orders.map(o => o.mean)) / orders.length : 0);
            const [worst, best] = [orders[0]!, orders.at(-1)!];
            /** Of the runs that reach the guardian's floor, how many end on it; blank when hardly any do. */
            const at = (floor: number) => {
                const there = played.filter(run => run.reached >= floor);
                return there.length < 20 ? '' : share(there, run => run.reached === floor);
            };
            lines.push(`| ${[
                arm, played.length, mean(played.map(run => run.reached)).toFixed(1),
                ...(arm === BASE ? ['', '', ''] : [`${signed(mean(orders.map(o => o.mean)))} ± ${half.toFixed(1)}`, spread.toFixed(1), `${signed(worst.mean)} (order ${worst.order}), ${signed(best.mean)} (order ${best.order})`]),
                share(played, run => run.reached > PIT_BOSS_INTERVAL), at(PIT_BOSS_INTERVAL), share(played, run => run.reached > 2 * PIT_BOSS_INTERVAL), at(2 * PIT_BOSS_INTERVAL),
            ].join(' | ')} |`);
        }
        lines.push('');
    }
    return lines.join('\n');
}

const file = (shard: number) => join(OUT, `order-${TAG}-${shard}of${SHARDS}.json`);

/** Write this shard's rows, and give back every shard's once the last one is in. */
function pool<Row>(rows: readonly Row[]): Row[] | null {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(file(SHARD), JSON.stringify(rows));
    const files = Array.from({ length: SHARDS }, (_, i) => file(i + 1));
    return files.every(existsSync) ? files.flatMap(path => JSON.parse(readFileSync(path, 'utf8')) as Row[]) : null;
}

/** Every strike logs a line; a run is tens of thousands of them. */
async function quietly(work: () => Promise<void>): Promise<void> {
    const quiet = (['log', 'debug', 'info'] as const).map(name => vi.spyOn(console, name).mockImplementation(() => undefined));
    await work();
    for (const spy of quiet) spy.mockRestore();
}

describe('Pit order sim', () => {
    it.skipIf(env['PIT_ORDER_TOLL'] !== undefined)('prints the table', { timeout: 0 }, async () => {
        const runs: OrderRun[] = [];
        const parties = (env['PIT_ORDER_PARTIES'] ?? 'packed').split(',');
        const arms = (env['PIT_ORDER_ARMS'] ?? 'level,stages,stats,fitted').split(',');
        await quietly(async () => {
            for (const party of parties) {
                const { teams, bag, lastFloor } = PARTIES[party]!;
                for (const name of [BASE, ...arms.filter(arm => arm !== BASE)]) {
                    const arm = ARMS[name];
                    for (const [o, order] of (arm ? ORDERS : [0]).entries()) {
                        const options: PitOrderOptions = arm
                            ? { ...arm, order: drawOrder(order, arm.rules) }
                            : { leveling: 'level', order: TODAY };
                        for (const [t, [starter, partner]] of teams.entries()) {
                            if ((o + t) % SHARDS !== SHARD - 1) continue;
                            for (let i = 0; i < (arm ? SEEDS : BASE_SEEDS); i++) {
                                const nth = SEED_FROM + (arm ? (o * SEEDS + i) % BASE_SEEDS : i);
                                const seed = 1 + t * 1000 + nth;
                                const { reached, houses } = await new PitRunSim({
                                    seed, players: [{ starter, partner, bag }], rest: { rule: BALANCE.pitRest, use: 'heal' },
                                    order: options, surroundings: SURROUNDINGS, miniBoss: MINI, lastFloor,
                                }).descend();
                                const endedIn = options.order[Math.floor((Math.min(reached, lastFloor) - 1) / PIT_SEGMENT_FLOORS) % options.order.length]!.index;
                                runs.push({ party, arm: name, order, team: t, seed, reached, houses, endedIn });
                            }
                        }
                    }
                }
            }
        });
        const all = pool(runs);
        if (all) console.log(table(all));
    });

    it.runIf(env['PIT_ORDER_TOLL'] !== undefined)('prints the tolls', { timeout: 0 }, async () => {
        const on = env['PIT_ORDER_TOLL'] === 'boss' ? 'boss' : env['PIT_ORDER_TOLL'] === 'house' ? 'house' : 'wild';
        const cells = (env['PIT_ORDER_CELLS'] ?? 'level:50:36:1').split(',');
        const rows: { dungeon: string; boss: string; cell: string; toll: number; fell: number }[] = [];
        await quietly(async () => {
            for (const [d, def] of DUNGEON_REGISTRY.entries()) {
                if (d % SHARDS !== SHARD - 1) continue;
                for (const cell of cells) {
                    const [arm, floor, level, scale] = cell.split(':');
                    let toll = 0;
                    let fell = 0;
                    for (const [t, [starter, partner]] of STRONG.entries()) {
                        const one = await new PitRunSim({
                            seed: 77 + t, players: [{ starter, partner, bag: on === 'boss' ? { reviver_seed: 99 } : {} }], rest: null, lastFloor: 1,
                            order: { ...ARMS[arm!]!, order: [def], wildScale: () => Number(scale), bossScale: Number(scale) },
                        }).toll(Number(floor), Number(level), SEEDS, on);
                        toll += one.lost;
                        fell += one.fell;
                    }
                    rows.push({ dungeon: def.id, boss: def.boss.species, cell, toll: toll / STRONG.length, fell: fell / STRONG.length });
                }
            }
        });
        const all = pool(rows);
        if (!all) return;
        for (const cell of cells) {
            const tolls = all.filter(row => row.cell === cell).sort((a, b) => a.toll - b.toll);
            const values = tolls.map(row => row.toll);
            const name = (row: (typeof rows)[number]) => `${on === 'boss' ? row.boss : row.dungeon} ${row.toll.toFixed(2)} (falls ${(100 * row.fell).toFixed(1)}%)`;
            console.log(`${cell}: mean ${mean(values).toFixed(2)}, spread ${(Math.sqrt(variance(values)) / mean(values)).toFixed(2)} of it\n  ${tolls.map(name).join(', ')}`);
        }
    });
});
