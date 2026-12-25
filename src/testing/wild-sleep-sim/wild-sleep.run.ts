/**
 * `pnpm sim:wild-sleep`: what the sleeping wild Pokémon
 * (`BALANCE.wildSleepByDL`) do to a run. The same teams play the same seeds
 * with nobody asleep, at the shipped bands and at what-if chances, through
 * dungeons of all three bands (`OpeningRunSim`) and down the Pit
 * (`PitRunSim`), and every row is paired with "nobody asleep" run by run.
 *
 * The team always goes for a sleeper, so a row is the most sleepers give a
 * team that fights; one that walks past trades the EXP for a skipped fight.
 *
 * A tool, not a test (`vitest.wild-sleep-sim.config.ts`). WILD_SLEEP_RUNS
 * sets the seeds per team (default 4), WILD_SLEEP_PIT_RUNS the same for the
 * Pit (default 4), WILD_SLEEP_FLAT a comma list of what-if percents
 * ("8,25"; default 25), WILD_SLEEP_DUNGEONS a comma list of `DUNGEONS`' ids
 * (default all) and WILD_SLEEP_FIRST_SEED the first seed (default 1), to ask
 * a surprising row again on runs it was not read from. WILD_SLEEP_SHARD ("1/3") plays a share of the teams, so a run can
 * be split over processes: each writes its runs to
 * `node_modules/.cache/wild-sleep-sim/` (WILD_SLEEP_OUT overrides) and the
 * last to finish prints the table over all of them.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, vi } from 'vitest';
import { dungeonEnemyLevel, dungeonLevel, getDungeonById } from '../../app/shared/config/dungeon-registry';
import { QUIZ_CONFIG } from '../../app/features/story/scenes/personality-quiz/game-config';
import { PARTNER_CANDIDATES } from '../../app/features/story/config/partner-registry';
import { wildSleepPercent } from '../../app/features/dungeon/lib/wild-sleep';
import { OpeningRunSim } from '../opening-sim/opening-run-sim';
import { PitRunSim } from '../pit-sim/pit-run-sim';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env['WILD_SLEEP_RUNS'] ?? 4);
const PIT_RUNS = Number(env['WILD_SLEEP_PIT_RUNS'] ?? 4);
const FLATS = (env['WILD_SLEEP_FLAT'] ?? '25').split(',').filter(Boolean).map(Number);
const WANTED = env['WILD_SLEEP_DUNGEONS']?.split(',');
const FIRST_SEED = Number(env['WILD_SLEEP_FIRST_SEED'] ?? 1);
const [SHARD, SHARDS] = (env['WILD_SLEEP_SHARD'] ?? '1/1').split('/').map(Number);
const OUT = resolve(env['WILD_SLEEP_OUT'] ?? 'node_modules/.cache/wild-sleep-sim');

const NONE = 'nobody asleep';
const ARMS: Readonly<Record<string, (dl: number) => number>> = {
    [NONE]: () => 0,
    'the bands': wildSleepPercent,
    ...Object.fromEntries(FLATS.map(percent => [`${percent}% everywhere`, () => percent])),
};

/**
 * Levels the team stands above the first floor's foes: what puts each
 * dungeon's clear rate between a fifth and four fifths, where a change shows.
 */
const DUNGEONS: readonly (readonly [id: string, above: number])[] = [
    ['tiny-woods', 4], ['frosty-forest', 3], ['mt-thunder', 5],
    ['lightning-field', 6], ['aegis-cave-rock', 13],
    ['magma-cavern', 17], ['the-nightmare', 24],
];
const BAG = { oran_berry: 1 };
const PIT_BAG = { oran_berry: 10, sitrus_berry: 5, reviver_seed: 5, max_elixir: 4 };
const STARTERS = [...new Set(Object.values(QUIZ_CONFIG.nature_to_pokemon).flat())].sort();
const TEAMS = STARTERS.map((starter, i) => {
    const partners = PARTNER_CANDIDATES.filter(p => p !== starter);
    return { starter, partner: partners[(i * 7) % partners.length]! };
});

/** One run: the score a row averages (a clear, or the Pit's floor), and what it met. */
interface Played { score: number; faints: number; met: number; asleep: number }
/** Table, then arm, then the runs in seed order. */
type Runs = Record<string, Record<string, Played[]>>;

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const margin = (xs: readonly number[]) => {
    const m = mean(xs);
    return 1.96 * Math.sqrt(mean(xs.map(x => (x - m) ** 2)) / Math.max(1, xs.length));
};
const signed = (x: number, digits: number) => `${x >= 0 ? '+' : ''}${x.toFixed(digits)}`;

function report(runs: Runs): string {
    const lines: string[] = [];
    for (const [title, arms] of Object.entries(runs)) {
        const pit = title.startsWith('The Pit');
        const base = arms[NONE]!;
        const scale = pit ? 1 : 100;
        const unit = pit ? '' : '%';
        lines.push(
            `### ${title} (${base.length} runs a row)`, '',
            `| | ${pit ? 'mean floor' : 'cleared'} | change | leader faints a run | change | met asleep |`,
            '|---|---|---|---|---|---|',
        );
        for (const [arm, played] of Object.entries(arms)) {
            const diff = (of: (run: Played) => number) => played.map((run, i) => of(run) - of(base[i]!));
            const change = (of: (run: Played) => number, by: number, digits: number) =>
                arm === NONE ? '' : `${signed(by * mean(diff(of)), digits)} ± ${(by * margin(diff(of))).toFixed(digits)}`;
            const met = played.reduce((n, run) => n + run.met, 0);
            const asleep = played.reduce((n, run) => n + run.asleep, 0);
            lines.push(`| ${[
                arm,
                `${(scale * mean(played.map(run => run.score))).toFixed(1)}${unit}`,
                change(run => run.score, scale, 1),
                mean(played.map(run => run.faints)).toFixed(2),
                change(run => run.faints, 1, 2),
                `${((100 * asleep) / Math.max(1, met)).toFixed(1)}%`,
            ].join(' | ')} |`);
        }
        lines.push('');
    }
    return lines.join('\n');
}

describe('sleeping wild Pokémon sim', () => {
    it('prints the table', { timeout: 0 }, async () => {
        mkdirSync(OUT, { recursive: true });
        const quiet = (['log', 'debug', 'info'] as const).map(name => vi.spyOn(console, name).mockImplementation(() => undefined));
        const runs: Runs = {};
        const note = (title: string, arm: string, run: Played) => ((runs[title] ??= {})[arm] ??= []).push(run);
        for (const [t, team] of TEAMS.entries()) {
            if (t % SHARDS !== SHARD - 1) continue;
            for (const [arm, sleepPercent] of Object.entries(ARMS)) {
                for (const [id, above] of DUNGEONS.filter(([id]) => !WANTED || WANTED.includes(id))) {
                    const def = getDungeonById(id)!;
                    const level = dungeonEnemyLevel(def, 1) + above;
                    const title = `${def.displayName}, dungeon level ${dungeonLevel(def.index)}, team at Lv ${level}`;
                    for (let i = 0; i < RUNS; i++) {
                        const run = await new OpeningRunSim({
                            dungeonId: id, seed: FIRST_SEED + t * 1000 + i, players: [{ ...team, level, bag: BAG }], sleepPercent,
                        }).run();
                        note(title, arm, { score: run.cleared ? 1 : 0, faints: run.leaderFaints, met: run.met, asleep: run.metAsleep });
                    }
                }
                for (let i = 0; i < PIT_RUNS; i++) {
                    const run = await new PitRunSim({
                        seed: FIRST_SEED + t * 1000 + i, players: [{ ...team, bag: PIT_BAG }], rest: null, lastFloor: 150, sleepPercent,
                    }).descend();
                    note('The Pit of 104 Trials, packed bag', arm, { score: run.reached, faints: run.faints, met: run.met, asleep: run.metAsleep });
                }
            }
        }
        for (const spy of quiet) spy.mockRestore();
        const file = (shard: number) => join(OUT, `runs-${shard}of${SHARDS}.json`);
        writeFileSync(file(SHARD), JSON.stringify(runs));
        const all: Runs = {};
        for (let shard = 1; shard <= SHARDS; shard++) {
            if (!existsSync(file(shard))) return;
            for (const [title, arms] of Object.entries(JSON.parse(readFileSync(file(shard), 'utf8')) as Runs)) {
                for (const [arm, played] of Object.entries(arms)) ((all[title] ??= {})[arm] ??= []).push(...played);
            }
        }
        const text = report(all);
        writeFileSync(join(OUT, 'report.md'), `${text}\n`);
        console.log(text);
    });
});
