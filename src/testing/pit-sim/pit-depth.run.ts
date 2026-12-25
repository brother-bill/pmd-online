/**
 * `pnpm sim:pit`: how deep a team gets in the Pit with rest floors (doc 97)
 * and without them, on the same seeds and teams (`PitRunSim`). The owner's
 * rule for that feature is that it must not make the Pit easier (2026-12-22):
 * run this before turning `BALANCE.pitRest` on or changing its numbers.
 *
 * It is a tool, not a test: nothing in the suite includes it
 * (`vitest.pit-sim.config.ts`). PIT_SIM_SEEDS sets the seeds per team
 * (default 4), PIT_SIM_GAPS the gap between rest floors ("20-25", the
 * default is the shipped one), PIT_SIM_FOES_AFTER a comma list of
 * what-if `foesAfterRest` values (1 is none), PIT_SIM_CARELESS=1 a player who never picks a
 * move (`PitSimOptions.careless`), PIT_SIM_SALES a comma list of what-if
 * limits on what the keeper sells, each `perFloor:perRun:maxPower:fromRest`
 * with `-` for no limit ("1:-:-:1,1:1:60:1"), PIT_SIM_MINI the mini bosses of
 * doc 103 instead: every row has the shipped rest floors, healed to full, and
 * is paired with the same run without mini bosses. "1" is the shipped mini
 * boss; a comma list is what-if ones, each `hp:hpPerExtraMember:items:floor`
 * with how many items one gives and a `PitSimMiniBoss.floor` (default `arena`,
 * "1.5:0.5:2:arena,1.5:0.5:1:ordinary"). With PIT_SIM_BAGS beside it, each of
 * those bags is a table of its own. PIT_SIM_BAGS alone is the bag limits and
 * the restock of doc 104 instead (`bagArm`): a comma list of the bags a team
 * sets out with, each a row with the shipped rest floors, healed to full, and
 * no mini bosses. A bag is "today" (a full stack of each item the sim uses, no
 * limits), "limits" (one stack of each), or what-if counts with the limits on
 * ("reviver_seed=5+sitrus_berry=10", or over one stack of each:
 * "limits+reviver_seed=20"); "@100" after it adds a restock every 100 floors,
 * back up to what the team set out with, and "@100>reviver_seed=30" one that
 * fills Reviver Seeds up to 30. PIT_SIM_LAST_FLOOR is how deep a run may go (default 150, 200 with
 * mini bosses, 300 with PIT_SIM_BAGS). Doc 104 §5's table is
 * `PIT_SIM_SEEDS=5 PIT_SIM_BAGS=<its rows>`. PIT_SIM_PARTIES a comma list of the rows'
 * numbers in `PARTIES` ("2,3"), PIT_SIM_SHARD ("1/3") plays a share of the
 * teams, so the run can be split over processes: each writes its runs to
 * `node_modules/.cache/pit-sim/` (PIT_SIM_OUT overrides) and the last one to
 * finish prints the table over all of them.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, vi } from 'vitest';
import { bagLimitFor } from '../../app/shared/config/bag-limits.config';
import { BALANCE } from '../../app/shared/config/balance.config';
import { PIT_BOSS_INTERVAL, type PitRestRule } from '../../app/shared/config/pit-config';
import { QUIZ_CONFIG } from '../../app/features/story/scenes/personality-quiz/game-config';
import { PARTNER_CANDIDATES } from '../../app/features/story/config/partner-registry';
import { PitRunSim, type PitSimMiniBoss, type PitSimOptions, type PitSimRun } from './pit-run-sim';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = Number(env['PIT_SIM_SEEDS'] ?? 4);
const [SHARD, SHARDS] = (env['PIT_SIM_SHARD'] ?? '1/1').split('/').map(Number);
const [MIN_GAP, MAX_GAP] = (env['PIT_SIM_GAPS'] ?? `${BALANCE.pitRest.minGapFloors}-${BALANCE.pitRest.maxGapFloors}`).split('-').map(Number);
const TAG = `${MIN_GAP}-${MAX_GAP}${env['PIT_SIM_CARELESS'] === '1' ? '-careless' : ''}${env['PIT_SIM_SALES'] ? '-sales' : ''}${env['PIT_SIM_MINI'] ? '-mini' : ''}${env['PIT_SIM_BAGS'] ? '-bags' : ''}${env['PIT_SIM_LAST_FLOOR'] ? `-to-${env['PIT_SIM_LAST_FLOOR']}` : ''}`;
const OUT = resolve(env['PIT_SIM_OUT'] ?? 'node_modules/.cache/pit-sim');
const CARELESS = env['PIT_SIM_CARELESS'] === '1';
const BAGS = env['PIT_SIM_BAGS']?.split(',');
/** The bags' rows are the strong teams' unless told otherwise: a row brings its own bag, so the third party is the second again. */
const WANTED = (env['PIT_SIM_PARTIES'] ?? (BAGS ? '2' : undefined))?.split(',').map(Number);
const { hpMultiplier, hpPerExtraMember } = BALANCE.pitMiniBoss;
const MINI_RULE = { ...BALANCE.pitMiniBoss, enabled: true };
/** The mini bosses to play, the shipped one or what-ifs, each a row of its own. */
const MINI: readonly PitSimMiniBoss[] | undefined = env['PIT_SIM_MINI'] === '1'
    ? [{ rule: MINI_RULE, hpMultiplier, hpPerExtraMember, items: BALANCE.pitMiniBoss.items, floor: 'arena' }]
    : env['PIT_SIM_MINI']?.split(',').map(what => {
          const [hp, perExtra, items, floor = 'arena'] = what.split(':');
          if (![hp, perExtra, items].every(n => Number(n) >= 0) || !(floor === 'arena' || floor === 'arena-crossed' || floor === 'ordinary')) {
              throw new Error(`PIT_SIM_MINI: cannot read "${what}"`);
          }
          return { rule: MINI_RULE, hpMultiplier: Number(hp), hpPerExtraMember: Number(perExtra), items: Number(items), floor };
      });
const MINI_FLOORS: Readonly<Record<PitSimMiniBoss['floor'], string>> = {
    arena: 'an arena, rested after',
    'arena-crossed': 'an arena, straight on',
    ordinary: 'an ordinary floor',
};
/**
 * Deep enough that no team in here gets past it: mini bosses are read down to
 * the second hundred. A bag of 99s does get past the bags' 300.
 */
const LAST_FLOOR = Number(env['PIT_SIM_LAST_FLOOR'] ?? (BAGS ? 300 : MINI ? 200 : 150));
const RULE: PitRestRule = { enabled: true, minGapFloors: MIN_GAP, maxGapFloors: MAX_GAP, foesAfterRest: BALANCE.pitRest.foesAfterRest };
/** What-if values of `foesAfterRest`, each a walked and a healed row. */
const FOE_SCALES = env['PIT_SIM_FOES_AFTER']?.split(',').map(Number);

/** What-if limits on the keeper's sales, each a row of its own. */
const SALES = env['PIT_SIM_SALES']?.split(',').map(limits => {
    const [perFloor, perRun, maxPower, fromRest = 1] = limits.split(':').map(n => (n === '-' ? Infinity : Number(n)));
    return { perFloor, perRun, maxPower, fromRest };
});
const upTo = (n: number) => (n === Infinity ? 'any' : `${n}`);

type Bag = Readonly<Record<string, number>>;
type Arm = Pick<PitSimOptions, 'rest' | 'miniBoss' | 'bagLimits' | 'restockEvery' | 'restockTo'> & {
    /** In place of the party's own. */
    bag?: Bag;
};
const REST_ARMS: Readonly<Record<string, PitSimOptions['rest']>> = FOE_SCALES ? {
    'no rest floors': null,
    ...Object.fromEntries(FOE_SCALES.flatMap(foesAfterRest => (['cross', 'heal'] as const).map(use => [
        `${use === 'cross' ? 'walked through' : 'healed to full'}, x${foesAfterRest} foes after`,
        { rule: { ...RULE, foesAfterRest }, use },
    ]))),
} : SALES ? {
    'no rest floors': null,
    ...Object.fromEntries(SALES.map(sales => [
        `moves sold: ${upTo(sales.perFloor)} a floor, ${upTo(sales.perRun)} a run, power ${upTo(sales.maxPower)}, from rest floor ${sales.fromRest}`,
        { rule: RULE, use: 'heal-and-relearn' as const, sales },
    ])),
} : {
    'no rest floors': null,
    'rest floors, walked through': { rule: RULE, use: 'cross' },
    'rest floors, healed to full': { rule: RULE, use: 'heal' },
    // A player who picks moves already has the best their level offers, so
    // these two came out run for run the same as the healed row for them
    // (2026-12-22): only the careless player's table has them.
    'rest floors, healed, the keeper as shipped': {
        rule: RULE, use: 'heal-and-relearn',
        sales: { perFloor: Infinity, perRun: BALANCE.pitRest.movesPerRun, maxPower: BALANCE.pitRest.maxMovePower, fromRest: 1 },
    },
    ...(CARELESS
        ? {
              'rest floors, healed, leader buys one move': { rule: RULE, use: 'heal-and-one-move' },
              'rest floors, healed, everyone buys the best moves': { rule: RULE, use: 'heal-and-relearn' },
          } as const
        : {}),
};
const HEALED: PitSimOptions['rest'] = { rule: RULE, use: 'heal' };
const BASE = MINI ? 'no mini bosses' : 'no rest floors';
/** What the sim's fights use up, so what a bag in here is made of. */
const BAG_ITEMS = ['oran_berry', 'sitrus_berry', 'reviver_seed', 'max_elixir'];

/** One row of PIT_SIM_BAGS: the bag, "@" with the floors between restocks, and ">" with what a restock fills up to. */
function bagArm(what: string): Arm {
    const [start, refill] = what.split('>');
    const [bag, every] = start.split('@');
    const each = (count: (id: string) => number) => Object.fromEntries(BAG_ITEMS.map(id => [id, count(id)]));
    const read = (items: string): Bag => Object.fromEntries(items.split('+').filter(item => item !== 'limits').map(item => [item.split('=')[0], Number(item.split('=')[1])]));
    const counts = bag === 'today' ? each(() => BALANCE.itemStackCap)
        : { ...(bag.startsWith('limits') ? each(id => bagLimitFor(id)!) : {}), ...read(bag) };
    const restockEvery = every === undefined ? undefined : Number(every);
    const restockTo = refill === undefined ? undefined : read(refill);
    const known = Object.entries({ ...counts, ...restockTo }).every(([id, count]) => BAG_ITEMS.includes(id) && count >= 0);
    if (!known || !(restockEvery === undefined || restockEvery > 0) || (restockTo && !restockEvery)) {
        throw new Error(`PIT_SIM_BAGS: cannot read "${what}" (items: ${BAG_ITEMS.join(', ')})`);
    }
    return { rest: HEALED, bag: counts, bagLimits: bag !== 'today', restockEvery, restockTo };
}
const ARMS: Readonly<Record<string, Arm>> = BAGS && !MINI ? Object.fromEntries(BAGS.map(what => [what, bagArm(what)])) : MINI ? {
    [BASE]: { rest: HEALED },
    ...Object.fromEntries(MINI.map(mini => [
        `HP x${mini.hpMultiplier} and ${mini.hpPerExtraMember} a member more, ${MINI_FLOORS[mini.floor]}, items: ${mini.items}`,
        { rest: HEALED, miniBoss: mini },
    ])),
} : Object.fromEntries(Object.entries(REST_ARMS).map(([arm, rest]) => [arm, { rest }]));
const STARTERS = [...new Set(Object.values(QUIZ_CONFIG.nature_to_pokemon).flat())].sort();
type Team = readonly [leader: string, partner: string];
/**
 * Who goes down, and with what: the bag goes in with the team. A new save's
 * team seldom sees floor 20, so the teams that say something about a rest
 * floor are the strong ones, at a packed bag and at a hoarder's.
 */
const STRONG: readonly Team[] = [
    ['Groudon', 'Metagross'], ['Garchomp', 'Tyranitar'], ['Mewtwo', 'Rayquaza'], ['Salamence', 'Gyarados'],
    ['Dragonite', 'Snorlax'], ['Lucario', 'Togekiss'], ['Kyogre', 'Swampert'], ['Charizard', 'Blastoise'],
    ['Lugia', 'Blaziken'], ['Aggron', 'Gardevoir'], ['Arceus', 'Slaking'], ['Excadrill', 'Volcarona'],
];
const PACKED = { oran_berry: 10, sitrus_berry: 5, reviver_seed: 5, max_elixir: 4 };
const HOARD = { oran_berry: 10, sitrus_berry: 20, reviver_seed: 15, max_elixir: 12 };
type Party = { teams: readonly Team[]; bag: Bag } & Pick<Arm, 'bagLimits' | 'restockEvery'>;
const PARTIES: Readonly<Record<string, Party>> = {
    'quiz starters, packed bag': {
        teams: STARTERS.map((starter, i) => {
            const partners = PARTNER_CANDIDATES.filter(p => p !== starter);
            return [starter, partners[(i * 7) % partners.length]!] as const;
        }),
        bag: PACKED,
    },
    'strong teams, packed bag': { teams: STRONG, bag: PACKED },
    'strong teams, a hoarder\'s bag': { teams: STRONG, bag: HOARD },
};

/** The parties to play. Mini bosses with PIT_SIM_BAGS: each party once with each of those bags. */
const PLAYED: readonly (readonly [string, Party])[] = Object.entries(PARTIES)
    .filter((_, i) => !WANTED || WANTED.includes(i + 1))
    .flatMap(([name, party]) => (MINI && BAGS
        ? BAGS.map(what => {
              const { bag = party.bag, bagLimits, restockEvery } = bagArm(what);
              return [`${name.split(',')[0]}, bag "${what}"`, { ...party, bag, bagLimits, restockEvery }] as const;
          })
        : [[name, party] as const]));

type Runs = Record<string, Record<string, PitSimRun[]>>;

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const quantile = (xs: readonly number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))];
/** Half the width of a mean's 95% interval. */
const margin = (xs: readonly number[]) => 1.96 * Math.sqrt(mean(xs.map(x => (x - mean(xs)) ** 2)) / Math.max(1, xs.length));

function table(runs: Runs): string {
    const without = MINI ? 'mini bosses' : 'rest floors';
    const lines = [`Rest floors every ${MIN_GAP} to ${MAX_GAP} floors${MINI ? ', a mini boss every ' + MINI_RULE.intervalFloors : ''}${CARELESS ? ', a player who never picks a move' : ''}. "vs none" pairs each run with the same team and seed without ${without}.`, ''];
    for (const [party, arms] of Object.entries(runs)) {
        const base = arms[BASE]!;
        const met = base.map(run => run.reached >= MIN_GAP);
        lines.push(
            `### ${party} (${base.length} runs, ${met.filter(Boolean).length} of them reach floor ${MIN_GAP} without ${without})`, '',
            '| | mean floor | median | best tenth from | reach 25 | reach 50 | beat 50 | beat 100 | vs none, floors | vs none, floors fought | turns waited per rest floor | moves bought a run | mini bosses that ended a run |',
            '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
        );
        for (const [arm, played] of Object.entries(arms)) {
            const floors = played.map(run => run.reached);
            const share = (floor: number) => `${((100 * floors.filter(f => f >= floor).length) / floors.length).toFixed(1)}%`;
            const gained = floors.map((floor, i) => floor - base[i]!.reached);
            const fought = played.map((run, i) => run.reached - run.restFloors - base[i]!.reached);
            const signed = (xs: number[]) => (arm === BASE ? '' : `${mean(xs) >= 0 ? '+' : ''}${mean(xs).toFixed(2)} ± ${margin(xs).toFixed(2)}`);
            const ended = (runs: readonly PitSimRun[]) => {
                const met = runs.reduce((sum, run) => sum + run.miniBosses, 0);
                return met ? `${runs.filter(run => run.fellToMiniBoss).length} of ${met} met` : '';
            };
            const rests = played.reduce((sum, run) => sum + run.restFloors, 0);
            const turns = played.reduce((sum, run) => sum + run.turnsRested, 0);
            lines.push(`| ${[arm, mean(floors).toFixed(2), quantile(floors, 0.5), quantile(floors, 0.9), share(25), share(PIT_BOSS_INTERVAL), share(PIT_BOSS_INTERVAL + 1), share(2 * PIT_BOSS_INTERVAL + 1), signed(gained), signed(fought), rests ? Math.round(turns / rests) : '', mean(played.map(run => run.bought)).toFixed(2), ended(played)].join(' | ')} |`);
        }
        lines.push('');
    }
    return lines.join('\n');
}

/** Doc 104 §5's table: how deep each bag gets a team. */
function bagTable(runs: Runs): string {
    const marks = [1, 2, 4].map(trials => trials * PIT_BOSS_INTERVAL).filter(floor => floor < LAST_FLOOR);
    const lines = [`Rest floors every ${MIN_GAP} to ${MAX_GAP} floors, healed to full. A run stops past floor ${LAST_FLOOR}, so a row that gets there averages more than it says.`, ''];
    for (const [party, arms] of Object.entries(runs)) {
        const header = ['bag at the start', 'oran / sitrus / reviver / max elixir', 'mean floor', ...marks.map(floor => `past ${floor}`), `reach ${LAST_FLOOR}`, 'runs that restocked'];
        lines.push(`### ${party.split(',')[0]} (${Object.values(arms)[0]!.length} runs a row)`, '', `| ${header.join(' | ')} |`, `|${'---|'.repeat(header.length)}`);
        for (const [arm, played] of Object.entries(arms)) {
            const floors = played.map(run => run.reached);
            const share = (from: number) => `${Math.round((100 * floors.filter(f => f >= from).length) / floors.length)}%`;
            const bag = bagArm(arm).bag!;
            lines.push(`| ${[arm, BAG_ITEMS.map(id => bag[id] ?? 0).join(' / '), `${mean(floors).toFixed(1)} ± ${margin(floors).toFixed(1)}`, ...marks.map(floor => share(floor + 1)), share(LAST_FLOOR), `${played.filter(run => run.restocks > 0).length} of ${played.length}`].join(' | ')} |`);
        }
        lines.push('');
    }
    return lines.join('\n');
}

describe('Pit depth sim', () => {
    it('prints the table', { timeout: 0 }, async () => {
        mkdirSync(OUT, { recursive: true });
        // Every strike logs a line; a run is tens of thousands of them
        const quiet = (['log', 'debug', 'info'] as const).map(name => vi.spyOn(console, name).mockImplementation(() => undefined));
        const runs: Runs = {};
        for (const [party, { teams, bag, ...rules }] of PLAYED) {
            runs[party] = Object.fromEntries(Object.keys(ARMS).map(arm => [arm, []]));
            for (const [t, [starter, partner]] of teams.entries()) {
                if (t % SHARDS !== SHARD - 1) continue;
                for (let i = 0; i < SEEDS; i++) {
                    const seed = 1 + t * 1000 + i;
                    for (const [arm, { bag: packed = bag, ...options }] of Object.entries(ARMS)) {
                        runs[party][arm]!.push(await new PitRunSim({ ...rules, ...options, seed, players: [{ starter, partner, bag: packed }], careless: CARELESS, lastFloor: LAST_FLOOR }).descend());
                    }
                }
            }
        }
        for (const spy of quiet) spy.mockRestore();
        const file = (shard: number) => join(OUT, `runs-${TAG}-${shard}of${SHARDS}.json`);
        writeFileSync(file(SHARD), JSON.stringify({ seeds: SEEDS, runs }));
        const all: Runs = {};
        for (let shard = 1; shard <= SHARDS; shard++) {
            if (!existsSync(file(shard))) return;
            const part = JSON.parse(readFileSync(file(shard), 'utf8')) as { seeds: number; runs: Runs };
            for (const [party, arms] of Object.entries(part.runs)) {
                for (const [arm, played] of Object.entries(arms)) ((all[party] ??= {})[arm] ??= []).push(...played);
            }
        }
        const report = BAGS && !MINI ? bagTable(all) : table(all);
        writeFileSync(join(OUT, `report-${TAG}.md`), `${report}\n`);
        console.log(report);
    });
});
