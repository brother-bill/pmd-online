import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../app/shared/config/balance.config';
import { mixSeed } from '../../app/shared/lib/util/rng';
import { chebyshev } from '../../app/shared/lib/grid/grid-util';
import { createEntityStats } from '../../app/features/dungeon/lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../../app/features/dungeon/lib/turn-system/entity-types';
import type { GridPosition } from '../../app/shared/types/grid';
import { getMoveMechanics, getPMDMove, pmdGenerations, isStoringMove } from '../../app/shared/lib/pokemon-data';
import { calcPMDTypeEffectiveness } from '../../app/shared/lib/pokemon-data/pmd-type-effectiveness';
import type { TypeName } from '@pkmn/data';
import { armyLevelFor, armyMatchup, armyMoves } from '../../app/features/colosseum/lib/colosseum-army';
import {
    armyNextOpponent,
    armyOwnPick,
    armyPhase,
    armyRecruitOffer,
    armySpoilsOffer,
    armyStallOffer,
    armyStallStacks,
    armyStarterOffer,
    buyArmyStallPiece,
    buyArmyStallStack,
    cashOutArmyRun,
    chooseArmyOwn,
    chooseArmyStarter,
    closeArmyStall,
    recruitArmy,
    sealArmyBout,
    settleArmyBout,
    startArmyRunReceipt,
    takeArmySpoils,
    takeArmySpoilsPouch,
    useArmyConsumable,
    type ArmyReceipt,
    type ArmyRecruitChoice,
    type ArmyStepResult,
    type ColosseumDay,
} from '../../app/features/colosseum/lib/colosseum-army-receipt';
import {
    finalBetStake,
    runCeiling,
    stallPrice,
    type ArmyEndReason,
    type BoutOutcome,
} from '../../app/features/colosseum/lib/colosseum-army-run';
import {
    bankFileName,
    bankRowsFor,
    cardRepeats,
    drawCard,
    type ColosseumBank,
    type ColosseumBankRow,
} from '../../app/features/colosseum/lib/colosseum-bank';
import {
    COLOSSEUM_CONSUMABLES,
    CONSUMABLE_IDS,
    orbReach,
    stackPrice,
    type ConsumableStack,
} from '../../app/features/colosseum/lib/colosseum-consumables';
import { colosseumSimVersion } from '../../app/features/colosseum/lib/colosseum-fingerprint';
import { copiesCap, fighterMoves, generateRow } from '../../app/features/colosseum/lib/colosseum-generator';
import { OFFERED_KIT_TEMPLATES, makePiece } from '../../app/features/colosseum/lib/colosseum-kit';
import { estimateOdds, favouriteShare } from '../../app/features/colosseum/lib/colosseum-odds';
import { FINAL_BOUT, opponentRepeats, opponentSide, resolveOpponents } from '../../app/features/colosseum/lib/colosseum-opponents';
import { COLOSSEUM_RULES, rulesOf, type ColosseumRules } from '../../app/features/colosseum/lib/colosseum-rules';
import { ownRefusal, ownSizeLimit, type OwnEntry } from '../../app/features/colosseum/lib/colosseum-own';
import { ColosseumSim, formationArea, frontColumn, spawnTiles, validFormation } from '../../app/features/colosseum/lib/colosseum-sim';
import { SCREEN_CARDS, bestBuilds, buildEntry, ordinaryPool, ordinaryRoster, type BestBuild, type OrdinaryPool } from './own-bots';
import { LEVELS_CHECKED_AT, LEVELS_CHECK_COMMAND, currentLevels, levelsCheckedLine } from './levels-checked';
import type {
    ColosseumFighterSpec,
    ColosseumMatchup,
    ConsumableId,
    ConsumableUse,
    KitPiece,
    KitRarity,
} from '../../app/features/colosseum/lib/colosseum-types';

/**
 * `pnpm sim:colosseum <command>` (doc 64 v2 §13.2): the offline harness.
 *
 * It runs under vitest (`vitest.colosseum.config.ts`) because the combat
 * chain imports Angular-decorated modules plain Node cannot load. The
 * command, the shard and the output folder come in through the
 * environment; `scripts/colosseum-sim.mjs` fans a command out over one
 * process per shard and then runs its `merge-*` step.
 *
 * Commands: bench, bank, merge-bank, calibrate, merge-calibrate, items,
 * merge-items, runs, merge-runs, curve, merge-curve, roster.
 */

const C = BALANCE.colosseum;
const P = BALANCE.colosseumPresenter;
const CMD = process.env['COLOSSEUM_CMD'] ?? 'bench';
const [SHARD, SHARDS] = (process.env['COLOSSEUM_SHARD'] ?? '0/1').split('/').map(Number) as [number, number];
const OUT = resolve(process.env['COLOSSEUM_OUT'] ?? 'node_modules/.cache/colosseum');
/** `--check`: end `runs` with the line that records a passed check. `scripts/colosseum-sim.mjs` fails a missed target. */
const CHECK = process.env['COLOSSEUM_CHECK'] === '1';
/** The app root: `scripts/colosseum-sim.mjs` runs every shard from it. */
const APP = process.cwd();
const BANK_DIR = join(APP, 'public/colosseum');

/** Rows the first bank aims for per bout: cheap bouts get more. */
const BANK_ROWS_PER_BOUT = [18, 18, 16, 14, 14, 12, 12, 12, 24];
/** Candidates tried per row before a slot is given up. */
const BANK_TRIES_PER_ROW = 4;

const writeJson = (name: string, v: unknown) => {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, name), JSON.stringify(v, null, 1));
};
const shardFiles = (prefix: string) =>
    readdirSync(OUT)
        .filter(f => f.startsWith(`${prefix}.`) && f.endsWith('.json'))
        .map(f => JSON.parse(readFileSync(join(OUT, f), 'utf8')) as unknown);
const mine = (job: number) => job % SHARDS === SHARD;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const quantile = (xs: readonly number[], q: number) => {
    const sorted = [...xs].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
};
const se = (xs: readonly number[]) => {
    const m = mean(xs);
    return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) / Math.max(1, xs.length));
};

function loadBank(): ColosseumBank {
    const file = join(BANK_DIR, bankFileName(colosseumSimVersion()));
    return JSON.parse(readFileSync(file, 'utf8')) as ColosseumBank;
}

// ─── bench ────────────────────────────────────────────────────────────────

async function benchSide(species: string[], n: number, level: number): Promise<ColosseumFighterSpec[]> {
    const out: ColosseumFighterSpec[] = [];
    for (let i = 0; i < n; i++) {
        const s = species[i % species.length]!;
        out.push({ species: s, level, moves: (await fighterMoves(s, level)) ?? ['Tackle'] });
    }
    return out;
}

/** The army run's sizes in their own pits (doc 64 v2 §1.1), and the exhibitions' 10v10 and 30v30. */
async function bench(): Promise<void> {
    const cases: [string, number, number, number, number, [number, number]][] = [
        ['1v1', 1, 1, 11, 11, [12, 8]],
        ['3v3', 3, 3, 20, 20, [14, 8]],
        ['6v6', 6, 6, 36, 36, [16, 10]],
        ['10v10', 10, 10, 24, 24, [24, 16]],
        ['30v30', 30, 30, 36, 36, [34, 20]],
    ];
    const lines: string[] = [];
    const report: Record<string, unknown> = {};
    for (const [name, r, b, lr, lb, pit] of cases) {
        const m: ColosseumMatchup = {
            id: name,
            bout: 0,
            archetype: 'bench',
            red: await benchSide(['Machop', 'Geodude', 'Charmander', 'Pidgey', 'Eevee', 'Oddish'], r, lr),
            blue: await benchSide(['Squirtle', 'Bulbasaur', 'Pikachu', 'Rattata', 'Sandshrew', 'Meowth'], b, lb),
            pit: { w: pit[0], h: pit[1] },
        };
        const sims = r >= 30 ? 30 : r >= 10 ? 120 : 400;
        // Warm the move/calc caches so the first bout's JIT is not counted.
        new ColosseumSim(m, { seed: 999 }).run();
        let turns = 0;
        let strikes = 0;
        const t0 = performance.now();
        for (let s = 0; s < sims; s++) {
            const res = new ColosseumSim(m, { seed: s + 1 }).run();
            turns += res.turns;
            strikes += res.strikes;
        }
        const ms = performance.now() - t0;
        // The presenter's event log costs extra: measure one recorded bout.
        const t1 = performance.now();
        const rec = new ColosseumSim(m, { seed: 1, record: true });
        let events = 0;
        while (!rec.result) events += rec.step().length;
        const recMs = performance.now() - t1;
        const row = {
            bodies: r + b,
            sims,
            msPerBout: ms / sims,
            msPerTurn: ms / turns,
            turnsPerBout: turns / sims,
            strikesPerBout: strikes / sims,
            recordedBoutMs: recMs,
            eventsPerBout: events,
        };
        report[name] = row;
        lines.push(
            `${name.padEnd(6)} ${row.msPerBout.toFixed(1).padStart(7)} ms/bout  ${row.msPerTurn.toFixed(2).padStart(6)} ms/turn  ` +
                `${row.turnsPerBout.toFixed(1)} turns  ${row.strikesPerBout.toFixed(0)} strikes  ${events} events (recorded ${recMs.toFixed(0)} ms)`,
        );
    }
    writeJson('bench.json', report);
    writeFileSync(join(OUT, 'bench.txt'), lines.join('\n') + '\n');
}

// ─── bank ─────────────────────────────────────────────────────────────────

/** One bank shard's file. */
interface BankPart {
    rows: ColosseumBankRow[];
    simsSpent: number;
    tried: number;
    errors: string[];
    done: number[];
}

async function bank(): Promise<void> {
    // Resume: a shard that died (the box ran out of memory) keeps its file,
    // and a rerun of the same shard skips the slots it already finished.
    let prior: BankPart | undefined;
    try {
        prior = JSON.parse(readFileSync(join(OUT, `bank.${SHARD}.json`), 'utf8')) as BankPart;
    } catch {
        prior = undefined;
    }
    const rows: ColosseumBankRow[] = prior?.rows ?? [];
    const errors: string[] = prior?.errors ?? [];
    const done = new Set<number>(prior?.done ?? []);
    let simsSpent = prior?.simsSpent ?? 0;
    let tried = prior?.tried ?? 0;
    let job = 0;
    for (let bout = 0; bout < C.ladder.length; bout++) {
        for (let slot = 0; slot < BANK_ROWS_PER_BOUT[bout]!; slot++, job++) {
            if (!mine(job) || done.has(job)) continue;
            for (let t = 0; t < BANK_TRIES_PER_ROW; t++) {
                tried++;
                const seed = mixSeed(mixSeed(0xc0105e, bout * 1000 + slot), t);
                try {
                    const got = await generateRow(bout, { seed, rng: mulberry32(seed) });
                    if (!got) continue;
                    simsSpent += got.simsSpent;
                    rows.push({ matchup: got.matchup, odds: got.odds });
                    break;
                } catch (err) {
                    // A candidate that crashes the sim is a finding, not a reason to lose the shard.
                    errors.push(`bout ${bout} slot ${slot} try ${t}: ${err instanceof Error ? err.stack : String(err)}`);
                }
            }
            done.add(job);
            // Written as it goes: a shard that dies keeps what it built.
            writeJson(`bank.${SHARD}.json`, { rows, simsSpent, tried, errors, done: [...done] });
        }
    }
    writeJson(`bank.${SHARD}.json`, { rows, simsSpent, tried, errors, done: [...done] });
}

/** One row per line: a regenerated bank diffs row by row. */
function writeBank({ simVersion, rules, rows }: ColosseumBank): void {
    mkdirSync(BANK_DIR, { recursive: true });
    const body = rows.map(r => JSON.stringify(r)).join(',\n');
    writeFileSync(join(BANK_DIR, bankFileName(simVersion)), `{"simVersion":"${simVersion}","rules":${rules},"rows":[\n${body}\n]}\n`);
}

function mergeBank(): void {
    const parts = shardFiles('bank') as { rows: ColosseumBankRow[]; simsSpent: number; tried: number; errors: string[] }[];
    // One row per id: a resumed shard may have measured a slot twice.
    const rows = [...new Map(parts.flatMap(p => p.rows).map(r => [r.matchup.id, r])).values()].sort(
        (a, b) => a.matchup.bout - b.matchup.bout || a.matchup.id.localeCompare(b.matchup.id),
    );
    const simVersion = colosseumSimVersion();
    writeBank({ simVersion, rules: COLOSSEUM_RULES, rows });
    const lines = [`simVersion ${simVersion}: ${rows.length} rows, ${parts.reduce((s, p) => s + p.simsSpent, 0)} sims, ${parts.reduce((s, p) => s + p.tried, 0)} candidates`];
    for (let bout = 0; bout < C.ladder.length; bout++) {
        const b = rows.filter(r => r.matchup.bout === bout);
        const fav = b.map(r => favouriteShare(r.odds)).sort((x, y) => x - y);
        const bodies = b.map(r => r.matchup.red.length + r.matchup.blue.length);
        const arche = new Map<string, number>();
        for (const r of b) arche.set(r.matchup.archetype, (arche.get(r.matchup.archetype) ?? 0) + 1);
        lines.push(
            `bout ${bout}: ${b.length} rows, band ${C.ladder[bout]!.band.join('–')}, fav ${pct(fav[0] ?? 0)}–${pct(fav[fav.length - 1] ?? 0)} ` +
                `(median ${pct(fav[Math.floor(fav.length / 2)] ?? 0)}), bodies ${Math.min(...bodies)}–${Math.max(...bodies)}, ` +
                `draw ${pct(b.reduce((s, r) => s + r.odds.draw, 0) / Math.max(1, b.length))}, ` +
                `${[...arche].map(([k, v]) => `${k} ${v}`).join(', ')}`,
        );
    }
    lines.push('', ...rosterLines({ simVersion, rows }));
    const errors = parts.flatMap(p => p.errors);
    if (errors.length) lines.push(`${errors.length} candidate(s) crashed:`, ...errors.slice(0, 5));
    writeFileSync(join(OUT, 'bank.txt'), lines.join('\n') + '\n');
}

/** Cards drawn for the roster report. */
const ROSTER_CARDS = 5000;

/**
 * The roster report (owner, 2026-10-27): species per side and the most
 * copies of one, per ladder row; over `ROSTER_CARDS` exhibition cards, how
 * many species fight in more than one bout; and over as many army runs,
 * how many opponent species repeat.
 */
function rosterLines(bankData: ColosseumBank): string[] {
    const lines = ['roster: species per side (min/median/max), most copies of one species (cap at that size), per ladder row'];
    for (let bout = 0; bout < C.ladder.length; bout++) {
        const sides = bankRowsFor(bankData, bout).flatMap(r => [r.matchup.red, r.matchup.blue]);
        if (sides.length === 0) continue;
        const species = sides.map(s => new Set(s.map(f => f.species)).size).sort((a, b) => a - b);
        const copies = sides.map(s => {
            const c = new Map<string, number>();
            for (const f of s) c.set(f.species, (c.get(f.species) ?? 0) + 1);
            return { most: Math.max(...c.values()), cap: copiesCap(s.length), n: s.length };
        });
        const worst = copies.reduce((w, c) => (c.most > w.most ? c : w), copies[0]!);
        lines.push(
            `  row ${bout + 1}: species ${species[0]}/${species[Math.floor(species.length / 2)]}/${species[species.length - 1]}, ` +
                `most copies ${worst.most} (a side of ${worst.n}, cap ${worst.cap}), over cap ${copies.filter(c => c.most > c.cap).length}`,
        );
    }
    const repeats = Array.from({ length: ROSTER_CARDS }, (_, i) => cardRepeats(drawCard(bankData, mixSeed(0xcad, i))));
    lines.push(
        `exhibition cards: ${ROSTER_CARDS}, species repeated across bouts: mean ${mean(repeats).toFixed(2)}, ` +
            `repeat-free ${pct(repeats.filter(r => r === 0).length / ROSTER_CARDS)}, max ${Math.max(...repeats)}`,
    );
    const day: ColosseumDay = { dayKey: 'roster', net: 0 };
    const army: number[] = [];
    for (let i = 0; i < ROSTER_CARDS; i++) {
        const start = startArmyRunReceipt(null, day, mixSeed(0xa2c, i), bankData, C.entryFee);
        const card = start.ok ? resolveOpponents(bankData, start.step.receipt.card) : null;
        if (card) army.push(opponentRepeats(card));
    }
    lines.push(
        `army cards: ${army.length} of ${ROSTER_CARDS} dealt, opponent species repeated across bouts: mean ${mean(army).toFixed(3)}, ` +
            `repeat-free ${pct(army.filter(r => r === 0).length / Math.max(1, army.length))}, max ${Math.max(0, ...army)}`,
    );
    return lines;
}

// ─── odds ─────────────────────────────────────────────────────────────────

/** The seed `bank` built a row from: the hex its id ends in (`generateRow`). */
const rowSeed = (row: ColosseumBankRow): number => parseInt(row.matchup.id.slice(row.matchup.id.lastIndexOf('-') + 1), 16) | 0;

/** A move rules 3 gives one type, whoever uses it (Ion Deluge retypes every Normal one). */
const ONE_TYPE_MOVES: ReadonlySet<string> = new Set(['Raging Bull', 'Revelation Dance', 'Weather Ball', 'Terrain Pulse', 'Ion Deluge']);
/** An ability that gave its holder's moves a type only the roll, or only the reactions, read before rules 3. */
const ONE_TYPE_ABILITIES: ReadonlySet<string> = new Set(['Normalize', 'Liquid Voice', 'Galvanize']);

/**
 * A fighter the newest rules play otherwise than the rules the shipped bank
 * was measured by (`colosseum-rules.ts`): a two-turn move or a Bide from rules
 * 1 to 2, a move that had two types from 2 to 3.
 */
function playsOtherwise(f: ColosseumFighterSpec, measuredBy: ColosseumRules): boolean {
    const { ability = '', secondAbility = '' } = createEntityStats(f.species, f.level);
    return (measuredBy < 2 && f.moves.some(m => getMoveMechanics(m).charge || isStoringMove(m)))
        || (measuredBy < 3 && (f.moves.some(m => ONE_TYPE_MOVES.has(m)) || ONE_TYPE_ABILITIES.has(ability) || ONE_TYPE_ABILITIES.has(secondAbility)));
}

/**
 * The shipped rows today's rules play otherwise, measured again by them,
 * each on the seed it was built from. The rest play the same to the blow, so
 * their odds stand.
 */
function odds(): void {
    const bankData = loadBank();
    const rows = bankData.rows.filter(({ matchup }) => [...matchup.red, ...matchup.blue].some(f => playsOtherwise(f, rulesOf(bankData))));
    const out = rows.flatMap((row, job) => (mine(job) ? [{ id: row.matchup.id, odds: estimateOdds(row.matchup, C.bankSims, rowSeed(row)) }] : []));
    writeJson(`odds.${SHARD}.json`, out);
}

/**
 * Write the new odds over the same fighters in the same order. Nothing is
 * dealt from odds but the opponent's side of an even row (`opponentSide`),
 * and a row whose favorite turned over is given the side it had, so every
 * open run keeps its card. A row out of its bout's band is named and nothing
 * is written: that bank wants `bank`.
 */
function mergeOdds(): void {
    const bankData = loadBank();
    const measured = new Map((shardFiles('odds') as { id: string; odds: ColosseumBankRow['odds'] }[][]).flat().map(m => [m.id, m.odds]));
    const rows = bankData.rows.map((was): ColosseumBankRow => {
        const row: ColosseumBankRow = { ...was, odds: measured.get(was.matchup.id) ?? was.odds };
        return opponentSide(row) === opponentSide(was) ? row : { ...row, opponent: opponentSide(was) };
    });
    const lines: string[] = [];
    let moved = 0;
    let bad = 0;
    rows.forEach((row, i) => {
        const was = bankData.rows[i]!;
        if (JSON.stringify(was.odds) === JSON.stringify(row.odds)) return;
        moved++;
        const [lo, hi] = C.ladder[row.matchup.bout]!.band;
        const fav = favouriteShare(row.odds);
        const out = fav < lo || fav > hi;
        if (out) bad++;
        lines.push(`  ${row.matchup.id}: red ${pct(was.odds.red)} → ${pct(row.odds.red)}${out ? `, OUT of its band ${lo}–${hi}` : ''}${row.opponent && !was.opponent ? `, ${row.opponent} stays the opponent` : ''}`);
    });
    if (bad === 0) writeBank({ simVersion: bankData.simVersion, rules: COLOSSEUM_RULES, rows });
    lines.unshift(`${rows.length} rows by rules ${COLOSSEUM_RULES}, ${measured.size} measured, ${moved} moved, ${bad} out of band${bad ? ': the bank file is left as it was' : ''}`);
    writeFileSync(join(OUT, 'odds.txt'), lines.join('\n') + '\n');
}

// ─── calibrate ────────────────────────────────────────────────────────────

/** A mirror is a fairness probe: identical teams must split 50/50. */
async function mirror(n: number, level: number, species: string[]): Promise<ColosseumMatchup> {
    const side = await benchSide(species, n, level);
    const pitRow = C.ladder.find(r => r.bodies[1] >= n * 2) ?? C.ladder[C.ladder.length - 1]!;
    return { id: `mirror-${n}`, bout: 0, archetype: 'mirror', red: side, blue: side.map(f => ({ ...f, moves: [...f.moves] })), pit: { w: pitRow.pit[0], h: pitRow.pit[1] } };
}

const MIRROR_JOBS: [number, number, string[], number][] = [
    [1, 20, ['Machop'], 6000],
    [3, 20, ['Eevee', 'Geodude', 'Pikachu'], 3000],
    [6, 30, ['Eevee', 'Machop', 'Squirtle', 'Charmander', 'Geodude', 'Pikachu'], 2000],
    [10, 28, ['Eevee', 'Machop', 'Squirtle', 'Charmander'], 1200],
    [30, 36, ['Eevee', 'Machop', 'Squirtle', 'Charmander'], 300],
];
const MIRROR_CHUNK = 100;

async function calibrate(): Promise<void> {
    const bankData = loadBank();
    const out: { bout: number; book: number; real: number; sims: number; turns: number }[] = [];
    const mirrors: { n: number; red: number; blue: number; sims: number }[] = [];
    let job = 0;
    for (const row of bankData.rows) {
        if (!mine(job++)) continue;
        const odds = estimateOdds(row.matchup, C.bankSims, 0x0ca11b ^ mixSeed(row.matchup.bout, job));
        out.push({ bout: row.matchup.bout, book: row.odds.red, real: odds.red, sims: odds.sims, turns: odds.medianTurns });
    }
    for (const [n, level, species, sims] of MIRROR_JOBS) {
        const m = await mirror(n, level, species);
        for (let chunk = 0; chunk * MIRROR_CHUNK < sims; chunk++) {
            if (!mine(job++)) continue;
            const o = estimateOdds(m, MIRROR_CHUNK, mixSeed(0x5a11 + n, chunk));
            mirrors.push({ n, red: o.red * MIRROR_CHUNK, blue: o.blue * MIRROR_CHUNK, sims: MIRROR_CHUNK });
        }
    }
    writeJson(`calibrate.${SHARD}.json`, { out, mirrors });
}

function mergeCalibrate(): void {
    const parts = shardFiles('calibrate') as { out: { bout: number; book: number; real: number; sims: number; turns: number }[]; mirrors: { n: number; red: number; blue: number; sims: number }[] }[];
    const rows = parts.flatMap(p => p.out);
    const lines: string[] = [];
    // Re-measured vs recorded, by recorded band of the red side's share.
    const bands = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0001];
    lines.push('bank band   rows   bank    real    |diff|');
    for (let i = 0; i < bands.length - 1; i++) {
        const b = rows.filter(r => r.book >= bands[i]! && r.book < bands[i + 1]!);
        if (b.length === 0) continue;
        const book = mean(b.map(r => r.book));
        const real = mean(b.map(r => r.real));
        lines.push(`${bands[i]!.toFixed(1)}–${Math.min(1, bands[i + 1]!).toFixed(1)}   ${String(b.length).padStart(4)}   ${pct(book).padStart(6)}  ${pct(real).padStart(6)}  ${((Math.abs(book - real)) * 100).toFixed(2)}pp`);
    }
    lines.push(`rows ${rows.length}, mean |bank − real| ${(mean(rows.map(r => Math.abs(r.book - r.real))) * 100).toFixed(2)}pp (two independent ${C.bankSims}-sim estimates)`);
    lines.push(`median bout length ${quantile(rows.map(r => r.turns), 0.5)} turns`);
    lines.push('mirror fairness (identical teams, mirrored spawn):');
    for (const [n] of MIRROR_JOBS) {
        const m = parts.flatMap(p => p.mirrors).filter(x => x.n === n);
        const sims = m.reduce((s, x) => s + x.sims, 0);
        const red = m.reduce((s, x) => s + x.red, 0);
        const blue = m.reduce((s, x) => s + x.blue, 0);
        const decided = red + blue;
        const half = 1.96 * Math.sqrt(0.25 / Math.max(1, decided));
        lines.push(`  ${n}v${n}: red ${pct(red / Math.max(1, decided))} of ${decided} decided (±${(half * 100).toFixed(1)}pp 95%), draws ${pct((sims - decided) / Math.max(1, sims))}`);
    }
    writeFileSync(join(OUT, 'calibrate.txt'), lines.join('\n') + '\n');
}

// ─── The army bots' shared knowledge ───────────────────────────────────────

const gen9 = pmdGenerations.get(9);
const strengthCache = new Map<string, number>();

/** A species' stat total at a level: the "best level" a greedy picker reads. */
function strength(species: string, level: number): number {
    const key = `${species}|${level}`;
    let v = strengthCache.get(key);
    if (v === undefined) {
        const s = createEntityStats(species, level);
        v = s.maxHp + s.atk + s.def + s.spAtk + s.spDef + s.speed;
        strengthCache.set(key, v);
    }
    return v;
}

const typesOf = (species: string): TypeName[] => (gen9.species.get(species)?.types ?? ['Normal']) as TypeName[];

interface MoveInfo {
    type: TypeName;
    power: number;
}
const moveCache = new Map<string, MoveInfo | null>();
function damaging(move: string): MoveInfo | null {
    if (!moveCache.has(move)) {
        try {
            const m = getPMDMove(move);
            moveCache.set(move, m.category === 'Status' ? null : { type: m.type as TypeName, power: m.basePower || 40 });
        } catch {
            moveCache.set(move, null);
        }
    }
    return moveCache.get(move)!;
}

/**
 * Type synergy against the next opponent: how hard the species' best move
 * hits each foe (power, STAB and effectiveness), over how hard the foes'
 * moves hit it, times its stat total so a type fit never takes a much
 * weaker body.
 */
function typeScore(bank: ColosseumBank, species: string, bout: number, foes: readonly ColosseumFighterSpec[]): number {
    const mine = typesOf(species);
    const moves = (armyMoves(bank, species, bout) ?? []).map(damaging).filter((m): m is MoveInfo => m !== null);
    let offence = 0;
    for (const foe of foes) {
        const theirs = typesOf(foe.species);
        let best = 0;
        for (const m of moves) best = Math.max(best, m.power * (mine.includes(m.type) ? 1.5 : 1) * calcPMDTypeEffectiveness(m.type, theirs, gen9));
        offence += best;
    }
    let taken = 0;
    let n = 0;
    for (const foe of foes) {
        for (const move of foe.moves) {
            const m = damaging(move);
            if (!m) continue;
            taken += calcPMDTypeEffectiveness(m.type, mine, gen9);
            n++;
        }
    }
    const offenceAvg = offence / Math.max(1, foes.length) / 60;
    const takenAvg = n > 0 ? taken / n : 1;
    return (offenceAvg / Math.max(0.25, takenAvg)) * strength(species, armyLevelFor(bout));
}

const RARITY_RANK: Record<KitRarity, number> = { common: 0, uncommon: 1, rare: 2, legendary: 3 };

const alive = (e: DungeonEntity) => e.stats.hp > 0;
const bodyStrength = (e: DungeonEntity) => e.stats.maxHp + e.stats.atk + e.stats.def + e.stats.spAtk + e.stats.spDef + e.stats.speed;

/** The tile whose orb square reaches the most of `bodies` (each body's own tile tried as the centre). */
function bestSquare(bodies: readonly DungeonEntity[]): { at: GridPosition; reach: number } | null {
    let best: { at: GridPosition; reach: number } | null = null;
    for (const b of bodies) {
        const reach = orbReach(b.position, bodies).length;
        if (!best || reach > best.reach) best = { at: { ...b.position }, reach };
    }
    return best;
}

/**
 * The spender's rule for seeds and orbs (doc 64 §4.3), at the boundary
 * before `turn` (0 is the bell): at the bell the strongest bell token
 * (a Reviver Seed on the strongest ally, a Violent Seed on the hardest
 * hitter, a status orb on the biggest cluster of foes, a status or Blast
 * Seed on the strongest foe); from turn 2 a Heal Seed on an ally under 40%,
 * an All-Protect Orb when the foes are on top of two allies, and whatever
 * attacking token is left on the strongest foe.
 */
function planUse(sim: ColosseumSim, pouch: readonly ConsumableStack[], turn: number): ConsumableUse | null {
    const have = new Set(pouch.filter(s => s.count > 0).map(s => s.item));
    if (have.size === 0) return null;
    const bodies = sim.entities.filter(alive);
    const allies = bodies.filter(e => sim.sideOf(e.id) === 'red');
    const foes = bodies.filter(e => sim.sideOf(e.id) === 'blue');
    if (allies.length === 0 || foes.length === 0) return null;
    const strongest = (xs: readonly DungeonEntity[]) => xs.reduce((a, b) => (bodyStrength(b) > bodyStrength(a) ? b : a));
    const hitter = allies.reduce((a, b) => (Math.max(b.stats.atk, b.stats.spAtk) > Math.max(a.stats.atk, a.stats.spAtk) ? b : a));
    const use = (item: ConsumableId, target: ConsumableUse['target']): ConsumableUse => ({ turn, item, target });
    const square = bestSquare(foes);
    const orbWorth = square && square.reach >= Math.min(2, foes.length);
    if (turn === 0) {
        if (have.has('reviver_seed')) return use('reviver_seed', strongest(allies).id);
        for (const orb of ['slumber_orb', 'petrify_orb', 'totter_orb'] as const) if (have.has(orb) && orbWorth) return use(orb, square!.at);
        for (const seed of ['sleep_seed', 'stun_seed', 'blast_seed'] as const) if (have.has(seed)) return use(seed, strongest(foes).id);
        if (have.has('violent_seed')) return use('violent_seed', hitter.id);
        return null;
    }
    if (turn < 2) return null;
    const low = allies.filter(e => e.stats.hp < e.stats.maxHp * 0.4).sort((a, b) => a.stats.hp / a.stats.maxHp - b.stats.hp / b.stats.maxHp)[0];
    if (have.has('heal_seed') && low) return use('heal_seed', low.id);
    if (have.has('all_protect_orb')) {
        const pressed = allies.filter(a => foes.some(f => chebyshev(a.position, f.position) <= 1));
        const cover = bestSquare(pressed);
        if (cover && cover.reach >= Math.min(2, allies.length)) return use('all_protect_orb', cover.at);
    }
    for (const seed of ['sleep_seed', 'stun_seed', 'blast_seed'] as const) if (have.has(seed)) return use(seed, strongest(foes).id);
    for (const orb of ['slumber_orb', 'petrify_orb', 'totter_orb'] as const) if (have.has(orb) && orbWorth) return use(orb, square!.at);
    if (have.has('violent_seed')) return use('violent_seed', hitter.id);
    if (have.has('reviver_seed')) return use('reviver_seed', strongest(allies).id);
    return null;
}

/** The army's win share in `m` over `sims` private sims (draws count half). */
function shareOf(m: ColosseumMatchup, kit: readonly KitPiece[], sims: number, seed: number, formation?: readonly GridPosition[]): number {
    let won = 0;
    for (let i = 0; i < sims; i++) {
        const w = new ColosseumSim(m, { seed: mixSeed(seed, i), kits: { red: kit }, ...(formation ? { formation: { red: formation } } : {}) }).run().winner;
        won += w === 'red' ? 1 : w === null ? 0.5 : 0;
    }
    return won / sims;
}

/** Placements the oracle tries for the army (red, west): the default and a few shapes inside its area. */
function candidateFormations(m: ColosseumMatchup): GridPosition[][] {
    const n = m.red.length;
    const area = formationArea(m.pit, 'red');
    const front = frontColumn(m.pit, 'red');
    const def = spawnTiles(n, m.pit, 'red');
    const shift = (dx: number, dy: number) => def.map(t => ({ x: t.x + dx, y: t.y + dy }));
    const rows = (depth: number) => {
        const tall = Math.ceil(n / depth);
        const top = Math.max(0, Math.floor((m.pit.h - tall) / 2));
        return Array.from({ length: n }, (_, i) => ({ x: front - (i % depth), y: top + Math.floor(i / depth) }));
    };
    const out = [def, shift(-1, 0), shift(-2, 0), shift(0, -2), shift(0, 2), rows(2), rows(3), def.map((t, i) => ({ x: t.x - (i % 2), y: t.y }))];
    return out.filter(tiles => tiles.every(t => t.x >= area.x0 && t.x <= area.x1) && validFormation(tiles, n, m.pit, 'red'));
}

// ─── runs: the army bots ───────────────────────────────────────────────────

type OwnBotId = 'owner' | 'ownerR2' | 'ownerMax' | 'ownerMaxR2';
type BotId = 'random' | 'steady' | 'typer' | 'spender' | 'oracle' | 'quitter' | 'restart1' | 'restart2' | 'restart3' | OwnBotId;

/**
 * The army bots (doc 64 v2 §13.2). Each plays whole runs through the
 * receipt the game plays (`colosseum-army-receipt.ts`), every bout really
 * simulated, so what they measure is what players get.
 *
 * - `random`: every pick uniform, the Final bet a coin flip.
 * - `steady` (the reference, greedy): picks the strongest starter and
 *   recruits the strongest body at the bout's level, takes the rarest Spoils piece, never buys, never uses an
 *   item, the Final bet a coin flip.
 * - `typer`: picks its starter and recruits for type synergy against the
 *   next opponent, else as steady.
 * - `spender`: as steady, but takes every Spoils pouch, buys every stack it
 *   can afford at the stall and uses two items every bout (`planUse`).
 * - `oracle` (the upper bound): every starter, recruit, Spoils piece and stall piece
 *   tried in private sims against the next opponent, the best of a few
 *   placements, items as the spender, and the Final bet when its sims say
 *   the army is the favourite.
 * - `quitter`: steady, cashing out at one heart or before the Final.
 * - `restartK`: steady, cashing out after bout K to start again (the farm).
 * - `owner`: steady, opening with one of its own (doc 64 §15.5): the
 *   strongest that fits of a seeded, ordinary roster of 12 (`own-bots.ts`).
 *   With none that fits it takes Marowak's offer.
 * - `ownerMax`: steady with the best case of its own, as the starter or held
 *   for bout 4, whichever its private sims prefer (`ownKnowledge`).
 * - `ownerR2`, `ownerMaxR2`: those two cashing out after bout 2 to start
 *   again. Bout 4 never comes for the second, so its other pick is bout 2's.
 */
const ALL_BOTS: BotId[] = [
    'random',
    'steady',
    'typer',
    'spender',
    'oracle',
    'quitter',
    'restart1',
    'restart2',
    'restart3',
    'owner',
    'ownerR2',
    'ownerMax',
    'ownerMaxR2',
];
const bringsOwn = (bot: BotId): bot is OwnBotId => bot.startsWith('owner');
const BOTS = (process.env['COLOSSEUM_BOTS']?.split(',') as BotId[] | undefined) ?? ALL_BOTS;
/** The runs per bot a check needs before its verdict counts (doc 64 §13.2). */
const FULL_RUNS = 2000;
/** Runs per bot (`COLOSSEUM_RUNS`); the oracle's private sims make it ~20× dearer (`COLOSSEUM_ORACLE_RUNS`). */
const RUNS = Number(process.env['COLOSSEUM_RUNS'] ?? FULL_RUNS);
const ORACLE_RUNS = Number(process.env['COLOSSEUM_ORACLE_RUNS'] ?? 300);
/** Private sims per option the oracle spends. */
const ORACLE_SIMS = 40;
/** The oracle buys a stall piece only for at least this much win share on the next bout. */
const ORACLE_BUY_GAIN = 0.05;

/** Seconds of screens a bout costs besides its play: title card, scouting, placement, result, the picks. An assumption, not a measurement. */
const MENU_SECONDS_PER_BOUT = 30;
/** Seconds a run costs besides its bouts: the gate, the start panel, the end. An assumption. */
const MENU_SECONDS_PER_RUN = 20;

// ─── runs: the bots that bring their own (doc 64 §15.5) ────────────────────

/** Cards the best builds are ranked on, and the whole runs each plan of `ownerMax` is tried on: seeds of their own, never a measured run's. */
const SCREEN_SALT = 0x5c4ee;
const TRIAL_SALT = 0x741a1;
const TRIAL_RUNS = Number(process.env['COLOSSEUM_TRIAL_RUNS'] ?? 80);

/** When the best case joins (0-based bout), and the builds it chooses from, best first. */
interface OwnPlan {
    bout: number;
    builds: BestBuild[];
}

interface OwnKnowledge {
    pool: OrdinaryPool;
    plans: Partial<Record<BotId, OwnPlan>>;
    /** What each plan's trial netted, for the report. */
    trials: string[];
}

/**
 * The share of the reference bouts `at` won with this build in place of the
 * army's member `slot`, one sim a card. One that opens a run is ranked on
 * later bouts, where it also fights: nearly every strong one wins bout 1.
 */
function screenShare(cards: readonly { bout: number; m: ColosseumMatchup }[][], at: readonly number[], slot: 'first' | 'last') {
    return (b: BestBuild, from: number, to: number): number => {
        let won = 0;
        for (let i = from; i < to; i++) {
            const { m } = cards[i]![at[i % at.length]!]!;
            const k = slot === 'first' ? 0 : m.red.length - 1;
            const red = m.red.map((f, j) => (j === k ? { species: b.species, level: f.level, moves: [...b.moves] } : f));
            const w = new ColosseumSim({ ...m, red }, { seed: mixSeed(SCREEN_SALT, i) }).run().winner;
            won += w === 'red' ? 1 : w === null ? 0.5 : 0;
        }
        return won / Math.max(1, to - from);
    };
}

async function ownKnowledge(bankData: ColosseumBank, bots: readonly BotId[]): Promise<OwnKnowledge> {
    const out: OwnKnowledge = { pool: bots.some(b => b === 'owner' || b === 'ownerR2') ? await ordinaryPool() : [], plans: {}, trials: [] };
    if (!bots.some(b => b === 'ownerMax' || b === 'ownerMaxR2')) return out;
    const cards = Array.from({ length: SCREEN_CARDS }, (_, i) => referenceBouts(bankData, SCREEN_SALT + i));
    const plan = async (bout: number, at: readonly number[], slot: 'first' | 'last'): Promise<OwnPlan> => ({
        bout,
        builds: await bestBuilds(ownSizeLimit(bout), armyLevelFor(bout), screenShare(cards, at, slot)),
    });
    const starter = await plan(0, [2, 4], 'first');
    const choose = (bot: BotId, plans: readonly OwnPlan[]) => {
        const scored = plans.map(p => {
            const trial = { ...out, plans: { [bot]: p } };
            const xs = Array.from({ length: TRIAL_RUNS }, (_, i) => playRun(bot, bankData, mixSeed(TRIAL_SALT, i), trial));
            return { p, net: mean(xs.map(netOf)), nets: xs.map(netOf) };
        });
        const best = scored.reduce((a, b) => (b.net > a.net ? b : a));
        out.plans[bot] = best.p;
        out.trials.push(
            `${bot}: ` + scored.map(x => `${x.p.bout === 0 ? 'as the starter' : `held for bout ${x.p.bout + 1}`} nets ${x.net.toFixed(0)} ±${(1.96 * se(x.nets)).toFixed(0)}`).join(', ') +
                ` over ${TRIAL_RUNS} trial runs; it plays ${best.p.bout === 0 ? 'the starter' : `bout ${best.p.bout + 1}`}`,
            `  builds: ${best.p.builds.slice(0, 5).map(b => `${b.species} (${b.moves.join(', ')})`).join('; ')}`,
        );
    };
    if (bots.includes('ownerMax')) choose('ownerMax', [starter, await plan(C.recruitTierFrom.giants, [3, 4, 5], 'last')]);
    if (bots.includes('ownerMaxR2')) choose('ownerMaxR2', [starter, await plan(1, [1], 'last')]);
    return out;
}

/** The one of its own a bot brings at this pick, by the game's own rule (`ownRefusal`), or null for Marowak's offers. */
function ownChoice(r: ArmyReceipt, ctx: BotContext): OwnEntry | null {
    const pick = armyOwnPick(r, ctx.bank);
    if (!pick) return null;
    const fits = (e: OwnEntry) => ownRefusal(e, pick) === null;
    if (ctx.bot === 'owner' || ctx.bot === 'ownerR2') {
        if (pick.bout !== 0) return null;
        const mine = ordinaryRoster(ctx.own.pool, ctx.runSeed).filter(fits);
        const level = armyLevelFor(pick.bout);
        return mine.length ? mine.reduce((a, b) => (strength(b.species, level) > strength(a.species, level) ? b : a)) : null;
    }
    const plan = ctx.own.plans[ctx.bot];
    if (!plan || plan.bout !== pick.bout) return null;
    return plan.builds.map(buildEntry).find(fits) ?? null;
}

interface BoutLog {
    bout: number;
    outcome: BoutOutcome;
    turns: number;
    strikes: number;
    /** The bout ended at its turn limit. */
    limit: boolean;
    /** Estimated play time at 3× (`colosseumPresenter.speeds[3]`), ms. */
    playMs: number;
    uses: ConsumableId[];
    /** Same seed, same everything, no uses: the outcome the items changed (only when there were uses). */
    without?: BoutOutcome;
}

interface RunOutcome {
    bot: BotId;
    fee: number;
    payout: number;
    end: ArmyEndReason;
    bouts: BoutLog[];
    /** The Final bet: null when not on offer, else whether the bot took it. */
    bet: boolean | null;
    stallSpent: number;
    legendaries: number;
    /** The army's size when the run ended. */
    army: number;
    /** The one of its own it brought, and the bout it joined for (0-based). */
    own?: { species: string; bout: number };
}

function ok(result: ArmyStepResult): ArmyReceipt {
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    return result.step.receipt;
}

const expect = (r: ArmyReceipt) => ({ id: r.id, rev: r.rev });

/** Estimated play time of a bout at 3×: a movement beat a turn, and a strike wave per `maxPerWave` strikes. */
function playMs(turns: number, strikes: number): number {
    const speed = P.speeds[3];
    const waves = Math.max(1, Math.ceil(strikes / Math.max(1, turns) / P.maxPerWave));
    return turns * (speed.moveMs + waves * speed.waveMs);
}

interface BotContext {
    bot: BotId;
    bank: ColosseumBank;
    rng: () => number;
    runSeed: number;
    own: OwnKnowledge;
}

/** What a bot that brings nobody knows of its own Pokémon. */
const NO_OWN: OwnKnowledge = { pool: [], plans: {}, trials: [] };

const outcomeOf = (w: 'red' | 'blue' | null): BoutOutcome => (w === null ? 'draw' : w === 'red' ? 'win' : 'lose');

/** The starter a bot picks (by offer index): its recruit rule, on the starter offers. */
function starterChoice(r: ArmyReceipt, ctx: BotContext): number {
    return speciesChoice(r, ctx, armyStarterOffer(r, ctx.bank).map((o, index) => ({ choice: index, species: o.species })));
}

function recruitChoice(r: ArmyReceipt, ctx: BotContext): ArmyRecruitChoice {
    const { offers, defeated } = armyRecruitOffer(r, ctx.bank);
    return speciesChoice<ArmyRecruitChoice>(r, ctx, [
        ...offers.map((o, index) => ({ choice: { kind: 'offer' as const, index }, species: o.species })),
        ...defeated.map(o => ({ choice: { kind: 'defeated' as const, species: o.species }, species: o.species })),
    ]);
}

/** The option a bot takes of the species on offer, by its rule (the starter's and each recruit's). */
function speciesChoice<T>(r: ArmyReceipt, ctx: BotContext, options: readonly { choice: T; species: string }[]): T {
    const bout = r.run.bout;
    const best = (score: (species: string) => number) =>
        options.reduce((a, b) => (score(b.species) > score(a.species) ? b : a)).choice;
    switch (ctx.bot) {
        case 'random':
            return options[Math.floor(ctx.rng() * options.length)]!.choice;
        case 'typer': {
            const next = armyNextOpponent(r, ctx.bank);
            return best(s => (next ? typeScore(ctx.bank, s, bout, next.fighters) : strength(s, armyLevelFor(bout))));
        }
        case 'oracle': {
            const next = armyNextOpponent(r, ctx.bank);
            if (!next) return best(s => strength(s, armyLevelFor(bout)));
            const seed = mixSeed(ctx.runSeed, 0x0c1 + bout);
            return best(s => shareOf(armyMatchup(ctx.bank, [...r.run.army, { species: s, from: 'recruit' }], next), r.run.kit, ORACLE_SIMS, seed));
        }
        default:
            return best(s => strength(s, armyLevelFor(bout)));
    }
}

/** Where a new piece goes: a free slot, else in place of the weakest by `score` when it beats it. Null: keep the kit. */
function slotFor(kit: readonly KitPiece[], piece: KitPiece, score: (p: KitPiece) => number): number | undefined | null {
    if (kit.length < C.kitSlots) return undefined;
    const weakest = kit.reduce((w, p, k) => (score(p) < score(kit[w]!) ? k : w), 0);
    return score(piece) > score(kit[weakest]!) ? weakest : null;
}

const rank = (p: KitPiece) => RARITY_RANK[p.rarity];

/** The smallest stack in a full pouch (the one a new kind replaces). */
const smallestStack = (r: ArmyReceipt) =>
    (r.run.items?.length ?? 0) < C.pouchSlots ? undefined : r.run.items!.reduce((w, s, k, all) => (s.count < all[w]!.count ? k : w), 0);

function takeSpoils(r: ArmyReceipt, ctx: BotContext, day: ColosseumDay): ArmyReceipt {
    const offer = armySpoilsOffer(r);
    const e = expect(r);
    const pouch = () => {
        const res = takeArmySpoilsPouch(r, e, smallestStack(r), day);
        return res.ok ? res.step.receipt : ok(takeArmySpoils(r, e, -1, undefined, day));
    };
    const piece = (index: number, score: (p: KitPiece) => number) => {
        const slot = slotFor(r.run.kit, offer[index]!, score);
        return slot === null ? ok(takeArmySpoils(r, e, -1, undefined, day)) : ok(takeArmySpoils(r, e, index, slot, day));
    };
    switch (ctx.bot) {
        case 'random': {
            const pick = Math.floor(ctx.rng() * (offer.length + 1));
            if (pick === offer.length) return pouch();
            return ok(takeArmySpoils(r, e, pick, r.run.kit.length < C.kitSlots ? undefined : Math.floor(ctx.rng() * r.run.kit.length), day));
        }
        case 'spender':
            return pouch();
        case 'oracle': {
            const next = armyNextOpponent(r, ctx.bank);
            if (!next) return pouch();
            const m = armyMatchup(ctx.bank, r.run.army, next);
            const seed = mixSeed(ctx.runSeed, 0x5b0 + r.run.bout);
            const base = shareOf(m, r.run.kit, ORACLE_SIMS, seed);
            let best: { index: number; slot: number | undefined; share: number } | null = null;
            for (let index = 0; index < offer.length; index++) {
                const slots: (number | undefined)[] = r.run.kit.length < C.kitSlots ? [undefined] : r.run.kit.map((_, k) => k);
                for (const slot of slots) {
                    const kit = slot === undefined ? [...r.run.kit, offer[index]!] : r.run.kit.map((p, k) => (k === slot ? offer[index]! : p));
                    const share = shareOf(m, kit, ORACLE_SIMS, seed);
                    if (!best || share > best.share) best = { index, slot, share };
                }
            }
            return best && best.share > base ? ok(takeArmySpoils(r, e, best.index, best.slot, day)) : pouch();
        }
        default: {
            const index = offer.reduce((b, p, k) => (rank(p) > rank(offer[b]!) ? k : b), 0);
            return piece(index, rank);
        }
    }
}

function shopStall(r: ArmyReceipt, ctx: BotContext, day: ColosseumDay): { r: ArmyReceipt; spent: number } {
    let spent = 0;
    if (ctx.bot === 'spender' || ctx.bot === 'oracle') {
        if (ctx.bot === 'oracle') {
            const next = armyNextOpponent(r, ctx.bank);
            const offer = armyStallOffer(r);
            if (next) {
                const m = armyMatchup(ctx.bank, r.run.army, next);
                const seed = mixSeed(ctx.runSeed, 0x57a + r.run.bout);
                for (let index = 0; index < offer.length; index++) {
                    const price = stallPrice(offer[index]!.rarity);
                    if (price === null || r.run.purse < price) continue;
                    const base = shareOf(m, r.run.kit, ORACLE_SIMS, seed);
                    const slots: (number | undefined)[] = r.run.kit.length < C.kitSlots ? [undefined] : r.run.kit.map((_, k) => k);
                    let best: { slot: number | undefined; share: number } | null = null;
                    for (const slot of slots) {
                        const kit = slot === undefined ? [...r.run.kit, offer[index]!] : r.run.kit.map((p, k) => (k === slot ? offer[index]! : p));
                        const share = shareOf(m, kit, ORACLE_SIMS, seed);
                        if (!best || share > best.share) best = { slot, share };
                    }
                    if (best && best.share - base >= ORACLE_BUY_GAIN) {
                        const res = buyArmyStallPiece(r, expect(r), index, best.slot, day);
                        if (res.ok) {
                            spent += price;
                            r = res.step.receipt;
                        }
                    }
                }
            }
        }
        const stacks = armyStallStacks(r)
            .map((s, index) => ({ s, index }))
            .sort((a, b) => stackPrice(a.s.item) - stackPrice(b.s.item));
        for (const { s, index } of stacks) {
            if (r.run.purse < stackPrice(s.item)) continue;
            const res = buyArmyStallStack(r, expect(r), index, smallestStack(r), day);
            if (res.ok) {
                spent += stackPrice(s.item);
                r = res.step.receipt;
            }
        }
    }
    return { r: ok(closeArmyStall(r, expect(r), day)), spent };
}

const USES_ITEMS: ReadonlySet<BotId> = new Set(['random', 'spender', 'oracle']);

function cashesOut(r: ArmyReceipt, bot: BotId): boolean {
    if (bot === 'quitter') return r.run.bout === FINAL_BOUT || (r.run.hearts <= 1 && r.run.bout > 0);
    const k = bot === 'restart1' ? 1 : bot === 'restart2' || bot === 'ownerR2' || bot === 'ownerMaxR2' ? 2 : bot === 'restart3' ? 3 : 0;
    return k > 0 && r.run.bout >= k;
}

function playRun(bot: BotId, bankData: ColosseumBank, runSeed: number, own: OwnKnowledge): RunOutcome {
    const ctx: BotContext = { bot, bank: bankData, rng: mulberry32(mixSeed(runSeed, 0xb07)), runSeed, own };
    const bellSeeds = mulberry32(mixSeed(runSeed, 0x5ea1));
    const day: ColosseumDay = { dayKey: 'harness', net: 0 };
    let r = ok(startArmyRunReceipt(null, day, runSeed, bankData, C.entryFee));
    const fee = r.run.fee;
    const bouts: BoutLog[] = [];
    let bet: boolean | null = null;
    let stallSpent = 0;
    let legendaries = 0;
    let payout = 0;
    let brought: RunOutcome['own'];
    while (!r.run.over) {
        const phase = armyPhase(r);
        const mine = ownChoice(r, ctx);
        if (mine) {
            brought = { species: mine.species, bout: r.run.bout };
            r = ok(chooseArmyOwn(r, expect(r), mine, bankData, day));
        } else if (phase === 'starter') {
            r = ok(chooseArmyStarter(r, expect(r), starterChoice(r, ctx), bankData, day));
        } else if (phase === 'recruit') {
            r = ok(recruitArmy(r, expect(r), recruitChoice(r, ctx), bankData, day));
        } else if (phase === 'spoils') {
            const before = r.run.kit;
            r = takeSpoils(r, ctx, day);
            if (r.run.kit.some(p => p.rarity === 'legendary' && !before.includes(p))) legendaries++;
        } else if (phase === 'stall') {
            const shop = shopStall(r, ctx, day);
            r = shop.r;
            stallSpent += shop.spent;
        } else if (phase === 'place') {
            if (cashesOut(r, bot)) {
                const res = cashOutArmyRun(r, expect(r), day);
                if (!res.ok) throw new Error(`cash out refused: ${res.reason}`);
                payout = res.step.moneyDelta;
                r = res.step.receipt;
                break;
            }
            const opponent = armyNextOpponent(r, bankData)!;
            const m = armyMatchup(bankData, r.run.army, opponent);
            const seed = Math.floor(bellSeeds() * 0x7fffffff);
            let formation: GridPosition[] | undefined;
            if (bot === 'oracle') {
                const fseed = mixSeed(runSeed, 0xf0 + r.run.bout);
                const scored = candidateFormations(m).map(tiles => ({ tiles, share: shareOf(m, r.run.kit, ORACLE_SIMS, fseed, tiles) }));
                const best = scored.reduce((a, b) => (b.share > a.share ? b : a));
                if (best.share > scored[0]!.share) formation = best.tiles;
            }
            let finalBet = false;
            if (finalBetStake(r.run) !== null) {
                finalBet = bot === 'oracle' ? shareOf(m, r.run.kit, ORACLE_SIMS * 2, mixSeed(runSeed, 0xf17a1), formation) > 0.5 : ctx.rng() < 0.5;
                bet = finalBet;
            }
            r = ok(sealArmyBout(r, expect(r), { seed, ...(formation ? { formation } : {}), ...(finalBet ? { finalBet: true } : {}) }, bankData, day));
            const bout = r.run.bout;
            const kits = { red: r.run.kit };
            const sim = new ColosseumSim(m, { seed, kits, ...(formation ? { formation: { red: formation } } : {}) });
            const uses: ConsumableId[] = [];
            while (!sim.result) {
                if (USES_ITEMS.has(bot) && uses.length < C.itemsPerBout && (r.run.items?.length ?? 0) > 0) {
                    const turn = sim.turns === 0 ? 0 : sim.turns + 1;
                    const use = planUse(sim, r.run.items ?? [], turn);
                    if (use) {
                        const res = useArmyConsumable(r, seed, use, bankData, day);
                        if (res.ok && sim.useConsumable(use.turn, use.item, use.target) === null) {
                            r = res.step.receipt;
                            uses.push(use.item);
                        }
                    }
                }
                sim.step();
            }
            const result = sim.result!;
            const log: BoutLog = {
                bout,
                outcome: outcomeOf(result.winner),
                turns: result.turns,
                strikes: result.strikes,
                limit: result.reason === 'turnLimit',
                playMs: playMs(result.turns, result.strikes),
                uses,
            };
            if (uses.length > 0) {
                const plain = new ColosseumSim(m, { seed, kits, ...(formation ? { formation: { red: formation } } : {}) }).run();
                log.without = outcomeOf(plain.winner);
            }
            bouts.push(log);
            const res = settleArmyBout(r, seed, result.winner, bankData, day);
            if (!res.ok) throw new Error(`settle refused: ${res.reason}`);
            r = res.step.receipt;
            if (r.run.over) payout = res.step.moneyDelta;
        } else {
            break;
        }
    }
    return { bot, fee, payout, end: r.run.endReason ?? 'cashOut', bouts, bet, stallSpent, legendaries, army: r.run.army.length, ...(brought ? { own: brought } : {}) };
}

/** The run seeds every bot plays: the same cards and starters for each (common random numbers). */
const runSeed = (i: number) => mixSeed(0x2a0e, i);

async function runs(): Promise<void> {
    const bankData = loadBank();
    const own = await ownKnowledge(bankData, BOTS);
    const out: RunOutcome[] = [];
    let job = 0;
    for (const bot of BOTS) {
        const n = bot === 'oracle' ? Math.min(RUNS, ORACLE_RUNS) : RUNS;
        for (let i = 0; i < n; i++) {
            if (!mine(job++)) continue;
            out.push(playRun(bot, bankData, runSeed(i), own));
        }
    }
    writeJson(`runs.${SHARD}.json`, out);
    // Every shard finds the same plans, so one of them speaks for all.
    if (SHARD === 0) writeJson('own-trials.json', own.trials);
}

const minutesOf = (o: RunOutcome) => (MENU_SECONDS_PER_RUN + o.bouts.reduce((s, b) => s + MENU_SECONDS_PER_BOUT + b.playMs / 1000, 0)) / 60;
const netOf = (o: RunOutcome) => o.payout - o.fee;

interface Check {
    name: string;
    target: string;
    value: string;
    pass: boolean;
}

function mergeRuns(): void {
    const all = (shardFiles('runs') as RunOutcome[][]).flat();
    const lines: string[] = [];
    const summary: Record<string, unknown> = {};
    const ceiling = runCeiling();
    const bots = BOTS.filter(b => all.some(o => o.bot === b));
    const of = (bot: BotId) => all.filter(o => o.bot === bot);

    lines.push(
        `Army bots over whole runs (doc 64 v2 §13.2): entry fee ${C.entryFee}, prizes ${C.prizes.join('/')} + Final ${C.finalPrize}, ` +
            `army level ${C.armyLevel.join('/')}, opponent cap ${C.opponentCap.join('/')}, ceiling ${ceiling}, daily cap ${C.dailyNetWinCap}`,
    );
    lines.push('');
    lines.push('Reach: share of runs that played each bout, and won the Final');
    lines.push('bot        runs    b1      b2      b3      b4      b5      Final   champion');
    for (const bot of bots) {
        const xs = of(bot);
        const reach = Array.from({ length: C.bouts }, (_, b) => xs.filter(o => o.bouts.some(x => x.bout === b)).length / xs.length);
        const champ = xs.filter(o => o.end === 'champion').length / xs.length;
        lines.push(`${bot.padEnd(10)} ${String(xs.length).padStart(5)}  ${reach.map(x => pct(x).padStart(6)).join('  ')}  ${pct(champ).padStart(7)}`);
    }
    lines.push('');
    lines.push('Poké: payout and net of the fee per run (± 1.96 SE), and per minute (estimated at 3×, with menus)');
    lines.push('bot        mean pay  mean net          P(net>0)  median  p90    max pay  min/run  net/min  bet taken  bet won  stall/run');
    for (const bot of bots) {
        const xs = of(bot);
        const net = xs.map(netOf);
        const pay = xs.map(o => o.payout);
        const mins = mean(xs.map(minutesOf));
        const bets = xs.filter(o => o.bet !== null);
        const taken = bets.filter(o => o.bet);
        const won = taken.filter(o => o.end === 'champion');
        summary[bot] = {
            runs: xs.length,
            meanNet: mean(net),
            netSe: se(net),
            meanPayout: mean(pay),
            maxPayout: Math.max(...pay),
            champion: xs.filter(o => o.end === 'champion').length / xs.length,
            reachFinal: xs.filter(o => o.bouts.some(b => b.bout === FINAL_BOUT)).length / xs.length,
            minutes: mins,
            netPerMinute: mean(net) / mins,
        };
        lines.push(
            `${bot.padEnd(10)} ${mean(pay).toFixed(0).padStart(8)}  ${mean(net).toFixed(0).padStart(6)} ±${(1.96 * se(net)).toFixed(0).padEnd(5)}` +
                `   ${pct(net.filter(n => n > 0).length / xs.length).padStart(6)}  ${String(quantile(net, 0.5)).padStart(6)}  ${String(quantile(net, 0.9)).padStart(5)}` +
                `  ${String(Math.max(...pay)).padStart(7)}  ${mins.toFixed(1).padStart(7)}  ${(mean(net) / mins).toFixed(1).padStart(7)}` +
                `  ${bets.length ? pct(taken.length / bets.length).padStart(9) : '        —'}  ${taken.length ? pct(won.length / taken.length).padStart(7) : '      —'}` +
                `  ${mean(xs.map(o => o.stallSpent)).toFixed(0).padStart(9)}`,
        );
    }
    lines.push('');
    lines.push('How runs end');
    const reasons: ArmyEndReason[] = ['champion', 'finalLost', 'finalDrawn', 'betLost', 'hearts', 'cashOut'];
    lines.push('bot        ' + reasons.map(x => x.padStart(11)).join(''));
    for (const bot of bots) {
        const xs = of(bot);
        lines.push(`${bot.padEnd(10)} ` + reasons.map(e => pct(xs.filter(o => o.end === e).length / xs.length).padStart(11)).join(''));
    }

    // Bouts: outcome and length per bout, every bot's bouts together and steady's alone.
    lines.push('');
    lines.push('Bouts (steady): win / draw share of bouts played, length in turns (median, p90), at the turn limit, est. play time at 3×');
    lines.push('bout   played   win     draw    turns med  p90   limit   play s (med)');
    const steady = of('steady');
    for (let b = 0; b < C.bouts; b++) {
        const xs = steady.flatMap(o => o.bouts.filter(x => x.bout === b));
        if (!xs.length) continue;
        lines.push(
            `${b === FINAL_BOUT ? 'F' : String(b + 1)}      ${String(xs.length).padStart(6)}  ${pct(xs.filter(x => x.outcome === 'win').length / xs.length).padStart(6)}  ` +
                `${pct(xs.filter(x => x.outcome === 'draw').length / xs.length).padStart(6)}  ${String(quantile(xs.map(x => x.turns), 0.5)).padStart(9)}  ` +
                `${String(quantile(xs.map(x => x.turns), 0.9)).padStart(4)}  ${pct(xs.filter(x => x.limit).length / xs.length).padStart(6)}  ` +
                `${(quantile(xs.map(x => x.playMs), 0.5) / 1000).toFixed(1).padStart(8)}`,
        );
    }
    const everyBout = all.flatMap(o => o.bouts);
    lines.push(`every bot's bouts: ${everyBout.length}, draws ${pct(everyBout.filter(x => x.outcome === 'draw').length / everyBout.length)}, at the turn limit ${pct(everyBout.filter(x => x.limit).length / everyBout.length)}`);
    lines.push('');
    lines.push('Death spiral? steady by the bout of its first loss: runs, and the share that still won the Final');
    for (let b = 0; b <= C.bouts; b++) {
        const xs = steady.filter(o => {
            const first = o.bouts.findIndex(x => x.outcome === 'lose');
            return b === C.bouts ? first < 0 : first >= 0 && o.bouts[first]!.bout === b;
        });
        if (!xs.length) continue;
        lines.push(`  ${b === C.bouts ? 'no loss' : `first loss at ${b === FINAL_BOUT ? 'the Final' : `bout ${b + 1}`}`}: ${xs.length} runs, champion ${pct(xs.filter(o => o.end === 'champion').length / xs.length)}`);
    }

    // Consumables: same bout, same seed, with and without the uses.
    lines.push('');
    lines.push('Consumables: bouts with uses, the army\'s result with the uses vs the same seed without (score: win 1, draw ½)');
    const score = (o: BoutOutcome) => (o === 'win' ? 1 : o === 'draw' ? 0.5 : 0);
    const used = all.flatMap(o => o.bouts.filter(b => b.without !== undefined));
    const lift = (xs: BoutLog[]) => mean(xs.map(b => score(b.outcome) - score(b.without!)));
    lines.push(`  all: ${used.length} bouts, ${(lift(used) * 100).toFixed(1)}pp (±${(196 * se(used.map(b => score(b.outcome) - score(b.without!)))).toFixed(1)}pp)`);
    for (let b = 0; b < C.bouts; b++) {
        const xs = used.filter(x => x.bout === b);
        if (xs.length) lines.push(`  bout ${b === FINAL_BOUT ? 'F' : b + 1}: ${xs.length} bouts, ${(lift(xs) * 100).toFixed(1)}pp`);
    }
    for (const id of CONSUMABLE_IDS) {
        const xs = used.filter(x => x.uses.includes(id));
        if (xs.length) lines.push(`  ${id.padEnd(16)} in ${String(xs.length).padStart(5)} bouts: ${(lift(xs) * 100).toFixed(1)}pp`);
    }
    const spender = of('spender');
    if (spender.length && steady.length) {
        lines.push(
            `  whole runs, spender vs steady (same seeds): champion ${pct(spender.filter(o => o.end === 'champion').length / spender.length)} vs ` +
                `${pct(steady.filter(o => o.end === 'champion').length / steady.length)}, net ${mean(spender.map(netOf)).toFixed(0)} vs ${mean(steady.map(netOf)).toFixed(0)}, ` +
                `items used ${mean(spender.map(o => o.bouts.reduce((s, b) => s + b.uses.length, 0))).toFixed(1)} a run`,
        );
    }

    // The bots that bring one of their own, beside steady (doc 64 §15.5): reported, not capped.
    const owners = bots.filter(b => bringsOwn(b));
    if (owners.length) {
        lines.push('');
        lines.push('Their own Pokémon (doc 64 §15.5): runs that brought one, win share of the bouts played, and what came most');
        lines.push('bot        brought  opener  bout 2  bout 3  bout 4  bout 5   Final  reach F  champion  mean net  net/min  most brought');
        for (const bot of [...(steady.length ? ['steady' as const] : []), ...owners]) {
            const xs = of(bot);
            const counts = new Map<string, number>();
            for (const o of xs) if (o.own) counts.set(o.own.species, (counts.get(o.own.species) ?? 0) + 1);
            const most = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3);
            const net = summary[bot] as { meanNet: number; netPerMinute: number; reachFinal: number; champion: number };
            const share = Array.from({ length: C.bouts }, (_, b) => {
                const played = xs.flatMap(o => o.bouts.filter(x => x.bout === b));
                return (played.length ? pct(played.filter(x => x.outcome === 'win').length / played.length) : '—').padStart(6);
            });
            lines.push(
                `${bot.padEnd(10)} ${pct(xs.filter(o => o.own).length / xs.length).padStart(7)}  ${share.join('  ')}  ${pct(net.reachFinal).padStart(7)}  ${pct(net.champion).padStart(8)}` +
                    `  ${net.meanNet.toFixed(0).padStart(8)}  ${net.netPerMinute.toFixed(1).padStart(7)}  ${most.map(([species, n]) => `${species} ${pct(n / xs.length)}`).join(', ') || '—'}`,
            );
        }
        for (const line of JSON.parse(readFileSync(join(OUT, 'own-trials.json'), 'utf8')) as string[]) lines.push(`  ${line}`);
    }

    // Best case: a run, and a day under the cap.
    lines.push('');
    lines.push('Best case');
    const bestPay = Math.max(...all.map(o => o.payout));
    lines.push(`  a run: ceiling ${ceiling} paid (${ceiling - C.entryFee} net); the best run measured paid ${bestPay}; runs at the ceiling: ${all.filter(o => o.payout >= ceiling).length} of ${all.length}`);
    lines.push(
        `  a day: the gate closes once today's net reaches ${C.dailyNetWinCap}, and a run under way finishes, so a day nets at most ` +
            `${C.dailyNetWinCap - 1 + ceiling - C.entryFee} (${C.dailyNetWinCap.toLocaleString('en')} − 1 + one run's ${ceiling - C.entryFee} net)`,
    );
    for (const bot of bots) {
        const xs = of(bot);
        const m = mean(xs.map(netOf));
        // Chained in seed order: how many runs, and hours at the bot's own pace, until the day's cap.
        let net = 0;
        let runsToCap = 0;
        let minutes = 0;
        for (const o of xs) {
            if (net >= C.dailyNetWinCap) break;
            net += netOf(o);
            minutes += minutesOf(o);
            runsToCap++;
        }
        const reached = net >= C.dailyNetWinCap;
        lines.push(
            `  ${bot.padEnd(10)} ${m > 0 ? `about ${Math.ceil(C.dailyNetWinCap / m)} runs to the cap at its mean` : 'never reaches the cap (mean net ≤ 0)'}` +
                `${reached ? `; chained: ${runsToCap} runs, ${(minutes / 60).toFixed(1)} h` : ''}`,
        );
    }

    // The §13.2 targets.
    const s = (bot: BotId) => summary[bot] as { meanNet: number; champion: number; reachFinal: number; netPerMinute: number; maxPayout: number } | undefined;
    const checks: Check[] = [];
    const st = s('steady');
    if (st) {
        // Revised again 2026-10-30 for 2 hearts and an opener that is a real
        // fight (owner; doc 64 v2 §9.4): the second loss ends the run, so with
        // bouts won about two times in three the Final is reached in about
        // two runs of five. It was 65–85% and 20–35% with 3 hearts.
        checks.push({ name: 'steady reaches the Final', target: '35–55%', value: pct(st.reachFinal), pass: st.reachFinal >= 0.35 && st.reachFinal <= 0.55 });
        checks.push({ name: 'steady wins the Final', target: '15–30%', value: pct(st.champion), pass: st.champion >= 0.15 && st.champion <= 0.3 });
        // Owner, 2026-10-30: the first bouts felt "too easy compared to later
        // rounds". So the opener is no walk-over, and no bout is easier than
        // the one before it (2pp of slack for the sampling).
        const shares = Array.from({ length: C.bouts }, (_, b) => {
            const xs = of('steady').flatMap(o => o.bouts.filter(x => x.bout === b));
            return xs.filter(x => x.outcome === 'win').length / Math.max(1, xs.length);
        });
        checks.push({ name: 'steady wins the opener', target: '60–75%', value: pct(shares[0]!), pass: shares[0]! >= 0.6 && shares[0]! <= 0.75 });
        const rise = Math.max(...shares.slice(1).map((x, b) => x - shares[b]!));
        checks.push({ name: 'steady\'s win share never rises bout to bout', target: '≤ +2pp', value: `${rise >= 0 ? '+' : ''}${(rise * 100).toFixed(1)}pp`, pass: rise <= 0.02 });
        checks.push({ name: 'steady mean net per run', target: '> 0', value: st.meanNet.toFixed(0), pass: st.meanNet > 0 });
        const rnd = s('random');
        if (rnd) checks.push({ name: 'random mean net below steady\'s', target: `< ${st.meanNet.toFixed(0)}`, value: rnd.meanNet.toFixed(0), pass: rnd.meanNet < st.meanNet });
        for (const k of ['restart1', 'restart2', 'restart3'] as const) {
            const rk = s(k);
            if (rk) checks.push({ name: `${k} earns less a minute than steady`, target: `< ${st.netPerMinute.toFixed(1)}/min`, value: `${rk.netPerMinute.toFixed(1)}/min`, pass: rk.netPerMinute < st.netPerMinute });
        }
    }
    // Only bout 1's restart has to lose Poké. At the 100 fee two won bouts pay
    // (250 − 100, doc 64 §5.1 E1), so `restart2` is held by the per-minute
    // target above (owner, 2026-12-23; §9.7).
    const r1 = s('restart1');
    if (r1) checks.push({ name: 'restart1 loses Poké', target: '< 0', value: r1.meanNet.toFixed(0), pass: r1.meanNet < 0 });
    checks.push({ name: 'every run pays at most the ceiling', target: `≤ ${ceiling}`, value: String(bestPay), pass: bestPay <= ceiling });
    checks.push({ name: 'a run cannot reach the daily cap', target: `ceiling < ${C.dailyNetWinCap}`, value: String(ceiling), pass: ceiling < C.dailyNetWinCap });
    // The farm, for a player who brings one of their own (doc 64 §15.5).
    for (const [farm, plays] of [['ownerR2', 'owner'], ['ownerMaxR2', 'ownerMax']] as const) {
        const f = s(farm);
        const p = s(plays);
        if (f && p) checks.push({ name: `${farm} earns less a minute than ${plays}`, target: `< ${p.netPerMinute.toFixed(1)}/min`, value: `${f.netPerMinute.toFixed(1)}/min`, pass: f.netPerMinute < p.netPerMinute });
    }
    // The bots that bring nobody, as before the others joined.
    const nobodys = all.filter(o => !bringsOwn(o.bot)).flatMap(o => o.bouts);
    const drawRate = nobodys.filter(x => x.outcome === 'draw').length / Math.max(1, nobodys.length);
    checks.push({ name: 'draw rate', target: '< 3%', value: pct(drawRate), pass: drawRate < 0.03 });
    lines.push('');
    lines.push('Targets (§13.2)');
    for (const c of checks) lines.push(`  ${c.pass ? 'PASS' : 'MISS'}  ${c.name}: ${c.value} (target ${c.target})`);
    if (steady.length) {
        // Not a check: the menus' share is an assumption, and no BALANCE.colosseum knob moves the bouts' own.
        const minutes = quantile(steady.map(minutesOf), 0.5);
        const play = quantile(steady.map(o => o.bouts.reduce((t, b) => t + b.playMs, 0) / 60_000), 0.5);
        lines.push(`  info  steady median run length: ${minutes.toFixed(1)} min, of which ${play.toFixed(1)} min of bouts at 3× (the doc's 8–12 min was a planning estimate; menus assumed ${MENU_SECONDS_PER_BOUT} s a bout)`);
    }
    if (CHECK) {
        // A short run, or one without a bot a target reads, proves nothing
        // either way. The oracle may be left out: no target is its own (§9.7).
        const thin = ALL_BOTS.filter(b => b !== 'oracle' && of(b).length < FULL_RUNS);
        if (thin.length) lines.push('', `Not a full check (under ${FULL_RUNS} runs: ${thin.join(', ')}), so it does not count. Run: ${LEVELS_CHECK_COMMAND}`);
        else if (checks.every(c => c.pass)) lines.push('', `Every target passed. Paste this line over ${LEVELS_CHECKED_AT}:`, '', levelsCheckedLine(currentLevels()));
    }
    writeJson('runs.json', { summary, checks });
    writeFileSync(join(OUT, 'runs.txt'), lines.join('\n') + '\n');
}

// ─── items: what one token or one kit piece is worth to an army ────────────

/** Reference armies per bout: steady's line-up on a card it wins every bout of. */
const ITEM_CARDS = Number(process.env['COLOSSEUM_ITEM_CARDS'] ?? 16);
/** Sims per (matchup, probe), on seeds every probe shares. */
const ITEM_SIMS = Number(process.env['COLOSSEUM_ITEM_SIMS'] ?? 100);

/** Steady's army on bout `b` of the card, if it won every bout before: no sims needed to build it. */
function referenceBouts(bankData: ColosseumBank, i: number): { bout: number; m: ColosseumMatchup }[] {
    const seed = mixSeed(0x17e5, i);
    const ctx: BotContext = { bot: 'steady', bank: bankData, rng: mulberry32(seed), runSeed: seed, own: NO_OWN };
    const day: ColosseumDay = { dayKey: 'items', net: 0 };
    let r = ok(startArmyRunReceipt(null, day, seed, bankData, C.entryFee));
    const out: { bout: number; m: ColosseumMatchup }[] = [];
    while (!r.run.over) {
        const phase = armyPhase(r);
        if (phase === 'starter') r = ok(chooseArmyStarter(r, expect(r), starterChoice(r, ctx), bankData, day));
        else if (phase === 'recruit') r = ok(recruitArmy(r, expect(r), recruitChoice(r, ctx), bankData, day));
        else if (phase === 'spoils') r = ok(takeArmySpoils(r, expect(r), -1, undefined, day));
        else if (phase === 'stall') r = ok(closeArmyStall(r, expect(r), day));
        else if (phase === 'place') {
            const opponent = armyNextOpponent(r, bankData)!;
            out.push({ bout: r.run.bout, m: armyMatchup(bankData, r.run.army, opponent) });
            r = ok(sealArmyBout(r, expect(r), { seed: 1 }, bankData, day));
            const res = settleArmyBout(r, 1, 'red', bankData, day);
            if (!res.ok) throw new Error(res.reason);
            r = res.step.receipt;
        } else break;
    }
    return out;
}

/** The army's share with a pouch of `item` used by the spender's rule (or none), on shared seeds. */
function shareWithItem(m: ColosseumMatchup, item: ConsumableId | null, sims: number, seed: number, kit: readonly KitPiece[] = []): number {
    let won = 0;
    for (let i = 0; i < sims; i++) {
        const sim = new ColosseumSim(m, { seed: mixSeed(seed, i), kits: { red: kit } });
        let pouch: ConsumableStack[] = item ? [{ item, count: C.pouchCount }] : [];
        let uses = 0;
        while (!sim.result) {
            if (pouch.length && uses < C.itemsPerBout) {
                const turn = sim.turns === 0 ? 0 : sim.turns + 1;
                const use = planUse(sim, pouch, turn);
                if (use && sim.useConsumable(use.turn, use.item, use.target) === null) {
                    uses++;
                    pouch = pouch.map(s => ({ ...s, count: s.count - 1 })).filter(s => s.count > 0);
                }
            }
            sim.step();
        }
        won += sim.result.winner === 'red' ? 1 : sim.result.winner === null ? 0.5 : 0;
    }
    return won / sims;
}

/** One kit piece per offered template and rarity, at the middle of its roll (a type piece names the army's commonest type). */
function kitProbes(m: ColosseumMatchup): { key: string; piece: KitPiece }[] {
    const counts = new Map<string, number>();
    for (const f of m.red) for (const t of typesOf(f.species)) counts.set(t, (counts.get(t) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Normal';
    const out: { key: string; piece: KitPiece }[] = [];
    for (const t of OFFERED_KIT_TEMPLATES) {
        for (const rarity of t.rarities) {
            const range = t.affix?.rolls[rarity];
            const roll: { value?: number; param?: string } = {};
            if (range) roll.value = (range[0] + range[1]) / 2;
            if (t.param === 'type') roll.param = top;
            if (t.param === 'move') roll.param = 'Body Slam';
            const piece = makePiece(`probe-${t.id}`, t.id, rarity, roll);
            if (piece) out.push({ key: t.affix ? `${t.id}:${rarity}` : t.id, piece });
        }
    }
    return out;
}

interface ItemRecord {
    bout: number;
    key: string;
    base: number;
    delta: number;
}

function items(): void {
    const bankData = loadBank();
    const records: ItemRecord[] = [];
    let job = 0;
    for (let i = 0; i < ITEM_CARDS; i++) {
        for (const { bout, m } of referenceBouts(bankData, i)) {
            if (!mine(job++)) continue;
            const seed = mixSeed(0x17e6, job);
            const base = shareWithItem(m, null, ITEM_SIMS, seed);
            for (const item of CONSUMABLE_IDS) records.push({ bout, key: item, base, delta: shareWithItem(m, item, ITEM_SIMS, seed) - base });
            for (const { key, piece } of kitProbes(m)) records.push({ bout, key, base, delta: shareWithItem(m, null, ITEM_SIMS, seed, [piece]) - base });
        }
    }
    writeJson(`items.${SHARD}.json`, records);
}

function mergeItems(): void {
    const records = (shardFiles('items') as ItemRecord[][]).flat();
    const keys = [...new Set(records.map(r => r.key))];
    const lines: string[] = [];
    lines.push(`Lift (Δ win share, draws ½) on steady's army, winning path, ${ITEM_SIMS} sims a probe on shared seeds, per bout`);
    lines.push(
        'reference share'.padEnd(26) +
            Array.from({ length: C.bouts }, (_, b) => pct(mean(records.filter(r => r.bout === b && r.key === keys[0]).map(r => r.base))).padStart(8)).join(''),
    );
    lines.push('probe'.padEnd(26) + Array.from({ length: C.bouts }, (_, b) => (b === FINAL_BOUT ? 'F' : `b${b + 1}`).padStart(8)).join('') + '     mean');
    for (const key of keys) {
        const per = Array.from({ length: C.bouts }, (_, b) => mean(records.filter(r => r.bout === b && r.key === key).map(r => r.delta)));
        const label = (COLOSSEUM_CONSUMABLES as Record<string, unknown>)[key] ? `${key} ×${C.pouchCount}` : key;
        lines.push(label.padEnd(26) + per.map(d => `${(d * 100).toFixed(1)}`.padStart(8)).join('') + `${(mean(per) * 100).toFixed(1)}`.padStart(9));
    }
    writeFileSync(join(OUT, 'items.txt'), lines.join('\n') + '\n');
}

// ─── curve: the army level each bout wants ─────────────────────────────────

/**
 * Level offsets from `armyLevel` the curve measures the reference army at,
 * the opponent held where `opponentLevelGap` puts it: an army `o` levels up
 * is the opponent's gap `o` levels down.
 */
const CURVE_OFFSETS = [-6, -4, -2, 0, 2, 4, 6, 8];
/** Reference cards per bout, and sims per (matchup, offset), for `curve`. */
const CURVE_CARDS = Number(process.env['COLOSSEUM_CURVE_CARDS'] ?? 32);
const CURVE_SIMS = Number(process.env['COLOSSEUM_CURVE_SIMS'] ?? 60);
/**
 * The reference army's win share each bout is first tuned toward, with no
 * kit (`COLOSSEUM_CURVE_TARGET` overrides). These are the shares the
 * shipped gaps measure (doc 64 v2 §9.5), so `curve` suggests the gaps it
 * runs on. They fall steeply because a run's Spoils kit and its giants
 * lift the later bouts (bout 5 by 35pp): `runs` has the last word, and
 * there steady wins 70% of the opener falling to 46% of the Final.
 */
const CURVE_TARGET = (process.env['COLOSSEUM_CURVE_TARGET'] ?? '0.6,0.6,0.48,0.45,0.23,0.17').split(',').map(Number);

interface CurveRecord {
    bout: number;
    offset: number;
    share: number;
    /** The opponent's mean level in the bout, as it fights (the army's is `armyLevel` + `offset`). */
    foeLevel: number;
}

function curve(): void {
    const bankData = loadBank();
    const records: CurveRecord[] = [];
    let job = 0;
    for (let i = 0; i < CURVE_CARDS; i++) {
        for (const { bout, m } of referenceBouts(bankData, i)) {
            if (!mine(job++)) continue;
            const seed = mixSeed(0xc2e, job);
            const foeLevel = mean(m.blue.map(f => f.level));
            for (const offset of CURVE_OFFSETS) {
                const shifted = { ...m, red: m.red.map(f => ({ ...f, level: Math.max(1, f.level + offset) })) };
                records.push({ bout, offset, share: shareOf(shifted, [], CURVE_SIMS, seed), foeLevel });
            }
        }
    }
    writeJson(`curve.${SHARD}.json`, records);
}

function mergeCurve(): void {
    const records = (shardFiles('curve') as CurveRecord[][]).flat();
    const lines: string[] = [];
    lines.push(`The reference army's win share (steady's line-up on a card it wins, no kit, draws ½) by army level, ${CURVE_CARDS} cards, ${CURVE_SIMS} sims each`);
    lines.push('bout  level    foe  ' + CURVE_OFFSETS.map(o => (o > 0 ? `+${o}` : String(o)).padStart(7)).join('') + '   target  → gap');
    const suggested: number[] = [];
    for (let b = 0; b < C.bouts; b++) {
        const shares = CURVE_OFFSETS.map(o => mean(records.filter(r => r.bout === b && r.offset === o).map(r => r.share)));
        const target = CURVE_TARGET[b] ?? 0.5;
        // Interpolate the offset whose share meets the target (shares rise with the offset).
        let pick = CURVE_OFFSETS[CURVE_OFFSETS.length - 1]!;
        for (let k = 0; k < shares.length; k++) {
            if (shares[k]! >= target) {
                const lo = k === 0 ? shares[0]! : shares[k - 1]!;
                const at = k === 0 ? CURVE_OFFSETS[0]! : CURVE_OFFSETS[k - 1]! + ((target - lo) / Math.max(1e-6, shares[k]! - lo)) * (CURVE_OFFSETS[k]! - CURVE_OFFSETS[k - 1]!);
                pick = at;
                break;
            }
        }
        const gap = Math.round(C.opponentLevelGap[b]! - pick);
        suggested.push(gap);
        const foe = mean(records.filter(r => r.bout === b && r.offset === 0).map(r => r.foeLevel));
        lines.push(`${b === FINAL_BOUT ? 'F' : String(b + 1)}     ${String(C.armyLevel[b]).padStart(5)}  ${foe.toFixed(1).padStart(5)}  ${shares.map(x => pct(x).padStart(7)).join('')}   ${pct(target).padStart(6)}  ${gap > 0 ? '+' : ''}${gap}`);
    }
    lines.push(`suggested opponentLevelGap: [${suggested.join(', ')}]`);
    writeFileSync(join(OUT, 'curve.txt'), lines.join('\n') + '\n');
}

// ─── entry ────────────────────────────────────────────────────────────────

const COMMANDS: Record<string, () => void | Promise<void>> = {
    bench,
    bank,
    'merge-bank': mergeBank,
    odds,
    'merge-odds': mergeOdds,
    calibrate,
    'merge-calibrate': mergeCalibrate,
    items,
    'merge-items': mergeItems,
    runs,
    'merge-runs': mergeRuns,
    curve,
    'merge-curve': mergeCurve,
    roster: () => writeFileSync(join(OUT, 'roster.txt'), rosterLines(loadBank()).join('\n') + '\n'),
};

describe(`colosseum harness: ${CMD} (shard ${SHARD}/${SHARDS})`, () => {
    it('runs', async () => {
        // RangeResolver traces every strike at debug level. Not a vi.spyOn: a
        // spy keeps every call's arguments, and millions of strikes run the
        // worker out of heap.
        console.debug = () => undefined;
        const command = COMMANDS[CMD];
        if (!command) throw new Error(`unknown command ${CMD}; one of ${Object.keys(COMMANDS).join(', ')}`);
        mkdirSync(OUT, { recursive: true });
        await command();
    }, 6 * 60 * 60 * 1000);
});
