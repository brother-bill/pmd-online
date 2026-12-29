/**
 * `pnpm sim:pit-order`: how deep teams get in the Pit in the order of a day
 * (doc 106), against the main quest's order on the same teams and seeds. The
 * orders and the strength of their floors are the shipped ones (`pit-order.ts`).
 *
 * It is a tool, not a test: nothing in the suite includes it
 * (`vitest.pit-sim.config.ts`). PIT_ORDER_DAYS is the days to play, a comma
 * list of days and of ranges ("2027-01-01..2027-12-31"; default the first
 * twenty of 2027), PIT_ORDER_ARMS a comma list of the rows of `ARMS`,
 * PIT_ORDER_SEEDS runs a team plays on each day (default 5, spread over the
 * seeds today's order is played on, ten or as many, so both meet the same ones),
 * PIT_ORDER_SEED_FROM where those start (default 0; another number is a
 * fresh sample), PIT_ORDER_PARTIES a comma list out of `PARTIES`,
 * PIT_ORDER_SURROUNDINGS=1 adds the weather and the Monster Houses
 * (`PitSimOptions.surroundings`), PIT_ORDER_MINI=1 the mini bosses of doc 103
 * as shipped, to every row, and PIT_ORDER_SHARD ("1/4") plays a share, so
 * the run can be split over processes. The runs go to
 * `node_modules/.cache/pit-sim/order-<PIT_ORDER_TAG>-<shard>.json`, and the
 * last shard to finish prints the tables over all of them.
 *
 * PIT_ORDER_SCAN=1 looks for the days that cost a packed bag more than
 * `LIMIT` floors (doc 106 §4.2) instead, which go on `PIT_RESHUFFLED_DAYS` in
 * pmd-contracts: every day of PIT_ORDER_DAYS as first dealt, in the rounds of
 * `SCREEN`, what is left once more on seeds it was not picked on, and a day
 * near the limit there shuffled again too. A year is about an hour in four
 * shards on an idle box. A shard that is stopped goes on where it was when it
 * is started again with the same settings and PIT_ORDER_TAG. Its last word is
 * good to about a floor, so play the days near the limit once more before
 * listing one: PIT_ORDER_ARMS=dealt,again PIT_ORDER_SEEDS=40 PIT_ORDER_SEED_FROM=2000.
 *
 * PIT_ORDER_TOLL=wild, house or boss measures single fights instead (`PitRunSim.toll`,
 * what `PIT_GUARDIAN_STRENGTH` was read off): PIT_ORDER_CELLS is a comma list of
 * `arm:floor:teamLevel:scale`, and every dungeon is measured on each. With the
 * arm `level` a guardian's scale is its number in that table.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseDayKey } from '@singularity/pmd-contracts';
import { describe, it } from 'vitest';
import { BALANCE } from '../../app/shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../app/shared/config/dungeon-registry';
import { PIT_BOSS_INTERVAL } from '../../app/shared/config/pit-config';
import { PIT_STRENGTH } from '../../app/shared/lib/pit-order/pit-order';
import { TODAY, dayOrder, type PitLeveling, type PitOrderOptions } from './pit-order';
import { PitRunSim, type PitSimMiniBoss } from './pit-run-sim';
import { HOARD, PACKED, STARTER_TEAMS, STRONG, type Bag, type Team } from './pit-sim-teams';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const [SHARD, SHARDS] = (env['PIT_ORDER_SHARD'] ?? '1/1').split('/').map(Number);
const SEEDS = Number(env['PIT_ORDER_SEEDS'] ?? 5);
/** Seeds of today's order, and what each day's runs are spread over. */
const BASE_SEEDS = Math.max(10, SEEDS);
const SEED_FROM = Number(env['PIT_ORDER_SEED_FROM'] ?? 0);
const DAYS = (env['PIT_ORDER_DAYS'] ?? '2027-01-01..2027-01-20').split(',').flatMap(daysOf);
const SURROUNDINGS = env['PIT_ORDER_SURROUNDINGS'] === '1';
/** The mini bosses of doc 103, for every row or none. */
const MINI: PitSimMiniBoss | null = env['PIT_ORDER_MINI'] === '1' ? { rule: { ...BALANCE.pitMiniBoss, enabled: true }, ...BALANCE.pitMiniBoss, floor: 'arena' } : null;
const TAG = env['PIT_ORDER_TAG'] ?? 'runs';
const OUT = resolve(env['PIT_SIM_OUT'] ?? 'node_modules/.cache/pit-sim');

interface Arm {
    leveling: PitLeveling;
    /** The day as first dealt, or shuffled again, whatever the shared list says. */
    again?: boolean;
    /** Other strengths than a new run's (`PitRunRules.pitStrength`). */
    pitStrength?: number;
}
const BASE = 'today';
const ARMS: Readonly<Record<string, Arm>> = {
    /** The order of the day as a run of the game has it. */
    daily: { leveling: 'floor' },
    /** The same with the floor strengths before the last change to them. */
    past: { leveling: 'floor', pitStrength: Math.max(1, PIT_STRENGTH - 1) },
    /** The same order with its Pokémon at the floor's level and nothing more. */
    level: { leveling: 'level' },
    dealt: { leveling: 'floor', again: false },
    again: { leveling: 'floor', again: true },
};
const PARTIES: Readonly<Record<string, { teams: readonly Team[]; bag: Bag; lastFloor: number }>> = {
    starters: { teams: STARTER_TEAMS, bag: PACKED, lastFloor: 150 },
    packed: { teams: STRONG, bag: PACKED, lastFloor: 150 },
    hoarder: { teams: STRONG, bag: HOARD, lastFloor: 300 },
};

interface OrderRun {
    party: string;
    arm: string;
    day: string;
    team: number;
    seed: number;
    reached: number;
    houses: number;
    /** The dungeon the run ended in. */
    endedIn: string;
}

/** The days of one entry of PIT_ORDER_DAYS: a day, or every one from the first to the last of a range. */
function daysOf(entry: string): string[] {
    const [first, last = first] = entry.split('..').map(day => parseDayKey(day.trim()));
    if (!first || !last) throw new Error(`PIT_ORDER_DAYS: ${entry} is no day and no range of days`);
    const days: string[] = [];
    for (let at = first.getTime(); at <= last.getTime(); at += 86_400_000) days.push(new Date(at).toISOString().slice(0, 10));
    return days;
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
            '| | runs | mean floor | against today | spread between days | worst and best day seen | past 50 | falls at 50 | past 100 | falls at 100 |',
            '|---|---|---|---|---|---|---|---|---|---|',
        );
        for (const arm of new Set(mine.map(run => run.arm))) {
            const played = mine.filter(run => run.arm === arm);
            const days = [...new Set(played.map(run => run.day))].map(day => {
                const gained = played.filter(run => run.day === day).map(run => run.reached - (base.get(`${run.team}-${run.seed}`) ?? NaN));
                return { day, mean: mean(gained), noise: variance(gained) / gained.length };
            }).sort((a, b) => a.mean - b.mean);
            // What is left of the days' differences once the dice's own share is out
            const spread = Math.sqrt(Math.max(0, variance(days.map(o => o.mean)) - mean(days.map(o => o.noise))));
            const half = 1.96 * Math.sqrt(days.length > 1 ? variance(days.map(o => o.mean)) / days.length : 0);
            const [worst, best] = [days[0]!, days.at(-1)!];
            /** Of the runs that reach the guardian's floor, how many end on it; blank when hardly any do. */
            const at = (floor: number) => {
                const there = played.filter(run => run.reached >= floor);
                return there.length < 20 ? '' : share(there, run => run.reached === floor);
            };
            lines.push(`| ${[
                arm, played.length, mean(played.map(run => run.reached)).toFixed(1),
                ...(arm === BASE ? ['', '', ''] : [`${signed(mean(days.map(o => o.mean)))} ± ${half.toFixed(1)}`, spread.toFixed(1), `${signed(worst.mean)} (${worst.day}), ${signed(best.mean)} (${best.day})`]),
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

/** Every strike logs a line; a run is tens of thousands of them. Plain functions, because a spy keeps every call it hears. */
async function quietly(work: () => Promise<void>): Promise<void> {
    const { log, debug, info } = console;
    console.log = console.debug = console.info = () => undefined;
    try {
        await work();
    } finally {
        Object.assign(console, { log, debug, info });
    }
}

const seedOf = (team: number, nth: number) => 1 + team * 1000 + nth;

/** One run of `party`'s team `team` down the order `options`. */
async function descend(party: string, team: number, nth: number, options: PitOrderOptions): Promise<Pick<OrderRun, 'seed' | 'reached' | 'houses' | 'endedIn'>> {
    const { teams, bag, lastFloor } = PARTIES[party]!;
    const [starter, partner] = teams[team]!;
    const seed = seedOf(team, nth);
    const { reached, houses } = await new PitRunSim({
        seed, players: [{ starter, partner, bag }], rest: { rule: BALANCE.pitRest, use: 'heal' },
        order: options, surroundings: SURROUNDINGS, miniBoss: MINI, lastFloor,
    }).descend();
    return { seed, reached, houses, endedIn: options.order(Math.min(reached, lastFloor)).id };
}

/** A day more than this many floors under today's order with a packed bag is dealt again (doc 106 §4.2). */
const LIMIT = 5;
/** Seeds of today's order a scan holds its days against. */
const SCAN_BASE_SEEDS = 100;
/**
 * A scan's rounds: how many seeds a day has been played on by the end of it,
 * and how many floors under today's it has to be to go on. A run differs from
 * its team's average by about 8 floors, so each round lets a day 5.5 floors
 * under drop out about once in fifty.
 */
const SCREEN = [{ seeds: 2, under: 2 }, { seeds: 6, under: 3.5 }, { seeds: 12, under: 4 }] as const;
/** Seeds no round plays, for the days left, and from how many floors under a day is shuffled again on them. */
const CONFIRM_FROM = 1000;
const CONFIRM_SEEDS = 20;
const AGAIN_UNDER = 4;

/** A day of a scan, or today's order (no day): the floors reached, every strong team in turn on one seed after another. */
interface ScanRow {
    day: string | null;
    /** In the first round, which every day plays. */
    first: number[];
    /** On the fresh seeds, as dealt and shuffled again; none for a day that was not played so. */
    dealt: number[];
    again: number[];
}

/** How far the average of a scan's runs is from the truth by the dice alone, as a variance: the teams' own differences are not dice. */
function dice(floors: readonly number[]): number {
    const byTeam = STRONG.map((_, t) => floors.filter((_floor, i) => i % STRONG.length === t));
    return mean(byTeam.map(variance)) / floors.length;
}

/** A scan's average day, and the days no round dropped, against today's order pooled over the shards. */
function scanTable(rows: readonly ScanRow[]): string {
    const today = rows.filter(row => row.day === null).flatMap(row => row.first);
    const against = (floors: readonly number[]) => mean(floors) - mean(today);
    const cell = (floors: readonly number[]) => floors.length === 0 ? '' : `${signed(against(floors))} ± ${(1.96 * Math.sqrt(dice(floors))).toFixed(1)}`;
    const days = rows.filter((row): row is ScanRow & { day: string } => row.day !== null).sort((a, b) => a.day.localeCompare(b.day));
    const averages = days.map(row => against(row.first));
    // What is left of the days' differences once the dice's own share is out
    const spread = Math.sqrt(Math.max(0, variance(averages) - mean(days.map(row => dice(row.first)))));
    const left = days.filter(row => row.dealt.length > 0);
    const over = left.filter(row => against(row.dealt) < -LIMIT);
    return [
        `Today's order: floor ${mean(today).toFixed(1)} over ${today.length} runs. The average of ${days.length} days: ${signed(mean(averages))}, spread between days ${spread.toFixed(1)}.`, `${left.length} days played again on ${CONFIRM_SEEDS * STRONG.length} fresh runs each:`, '',
        '| Day | As dealt | Shuffled again | Guardian of floor 50, as dealt | Shuffled again |', '|---|---|---|---|---|',
        ...left.map(row => `| ${over.includes(row) ? `**${row.day}**` : row.day} | ${cell(row.dealt)} | ${cell(row.again)} | ${[false, true].map(again => dayOrder(row.day, again)(PIT_BOSS_INTERVAL).boss.species).join(' | ')} |`), '',
        `More than ${LIMIT} floors under: ${over.map(row => row.day).join(', ') || 'none'}`,
        `Still so when shuffled again: ${over.filter(row => row.again.length > 0 && against(row.again) < -LIMIT).map(row => row.day).join(', ') || 'none'}`,
    ].join('\n');
}

describe('Pit order sim', () => {
    it.skipIf(env['PIT_ORDER_TOLL'] !== undefined || env['PIT_ORDER_SCAN'] === '1')('prints the table', { timeout: 0 }, async () => {
        const runs: OrderRun[] = [];
        const parties = (env['PIT_ORDER_PARTIES'] ?? 'packed').split(',');
        const arms = (env['PIT_ORDER_ARMS'] ?? 'daily,level').split(',');
        await quietly(async () => {
            for (const party of parties) {
                for (const name of [BASE, ...arms.filter(arm => arm !== BASE)]) {
                    const arm = ARMS[name];
                    for (const [d, day] of (arm ? DAYS : ['']).entries()) {
                        const options: PitOrderOptions = arm
                            ? { leveling: arm.leveling, pitStrength: arm.pitStrength, order: dayOrder(day, arm.again) }
                            : { leveling: 'level', order: TODAY };
                        for (const t of PARTIES[party]!.teams.keys()) {
                            if ((d + t) % SHARDS !== SHARD - 1) continue;
                            for (let i = 0; i < (arm ? SEEDS : BASE_SEEDS); i++) {
                                const nth = SEED_FROM + (arm ? (d * SEEDS + i) % BASE_SEEDS : i);
                                runs.push({ party, arm: name, day, team: t, ...(await descend(party, t, nth, options)) });
                            }
                        }
                    }
                }
            }
        });
        const all = pool(runs);
        if (all) console.log(table(all));
    });

    it.runIf(env['PIT_ORDER_SCAN'] === '1')('prints the days over the limit', { timeout: 0 }, async () => {
        const part = `${file(SHARD)}.part`;
        const rows: ScanRow[] = existsSync(part) ? JSON.parse(readFileSync(part, 'utf8')) as ScanRow[] : [];
        const keep = (row: ScanRow) => {
            rows.push(row);
            mkdirSync(OUT, { recursive: true });
            writeFileSync(part, JSON.stringify(rows));
        };
        /** Every strong team on each of these seeds. */
        const reached = async (options: PitOrderOptions, nths: readonly number[]) => {
            const floors: number[] = [];
            for (const nth of nths) for (const t of STRONG.keys()) floors.push((await descend('packed', t, nth, options)).reached);
            return floors;
        };
        const seeds = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
        await quietly(async () => {
            if (rows.length === 0) {
                const mine = seeds(0, SCAN_BASE_SEEDS).filter(nth => nth % SHARDS === SHARD - 1);
                keep({ day: null, first: await reached({ leveling: 'level', order: TODAY }, mine), dealt: [], again: [] });
            }
            const today = rows[0]!.first;
            const under = (floors: readonly number[]) => mean(today) - mean(floors);
            for (const [d, day] of DAYS.entries()) {
                if (d % SHARDS !== SHARD - 1 || rows.some(row => row.day === day)) continue;
                const dealt: PitOrderOptions = { leveling: 'floor', order: dayOrder(day, false) };
                const floors: number[] = [];
                const row: ScanRow = { day, first: [], dealt: [], again: [] };
                let left = true;
                for (const [i, round] of SCREEN.entries()) {
                    floors.push(...(await reached(dealt, seeds(SCREEN[i - 1]?.seeds ?? 0, round.seeds))));
                    if (i === 0) row.first = [...floors];
                    left = under(floors) > round.under;
                    if (!left) break;
                }
                if (left) {
                    const fresh = seeds(CONFIRM_FROM, CONFIRM_FROM + CONFIRM_SEEDS);
                    row.dealt = await reached(dealt, fresh);
                    if (under(row.dealt) > AGAIN_UNDER) row.again = await reached({ leveling: 'floor', order: dayOrder(day, true) }, fresh);
                    // On the one channel `quietly` leaves open
                    console.warn(`${day}: ${signed(-under(row.dealt))} as dealt${row.again.length > 0 ? `, ${signed(-under(row.again))} shuffled again` : ''}`);
                }
                keep(row);
            }
        });
        const all = pool(rows);
        rmSync(part);
        if (all) console.log(scanTable(all));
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
                            order: { ...ARMS[arm!]!, order: () => def, wildScale: () => Number(scale), bossScale: Number(scale) },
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
