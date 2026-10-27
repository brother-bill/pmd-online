import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../app/shared/config/balance.config';
import { mixSeed } from '../../app/shared/lib/dungeon/rng';
import {
    bankFileName,
    bankRowsFor,
    cardRepeats,
    drawCard,
    type ColosseumBank,
    type ColosseumBankRow,
} from '../../app/shared/lib/colosseum/colosseum-bank';
import {
    estimateFormationOdds,
    estimateOdds,
    favouriteShare,
    formationMultiple,
    payoutMultiple,
    priceIsHonest,
} from '../../app/shared/lib/colosseum/colosseum-book';
import { colosseumSimVersion } from '../../app/shared/lib/colosseum/colosseum-fingerprint';
import { copiesCap, fighterMoves, generateRow } from '../../app/shared/lib/colosseum/colosseum-generator';
import { KIT_TEMPLATES, makePiece } from '../../app/shared/lib/colosseum/colosseum-kit';
import {
    kitLift,
    kitPriceLift,
    pieceLift,
    plainKey,
    pricedKitLift,
    referenceValue,
    typeReach,
    type KitPowerTable,
} from '../../app/shared/lib/colosseum/colosseum-kit-price';
import { spoilsOffer, stallOffer } from '../../app/shared/lib/colosseum/colosseum-receipt';
import {
    FINALE_BOUT,
    buyPiece,
    canPlay,
    cashOut,
    settleBout,
    stakeLimits,
    stallOpen,
    startRun,
} from '../../app/shared/lib/colosseum/colosseum-run';
import { ColosseumSim, formationArea, frontColumn, spawnTiles, validFormation } from '../../app/shared/lib/colosseum/colosseum-sim';
import type {
    ColosseumFighterSpec,
    ColosseumKits,
    ColosseumMatchup,
    ColosseumSide,
    KitPiece,
    KitRarity,
} from '../../app/shared/lib/colosseum/colosseum-types';
import { createEntityStats } from '../../app/shared/lib/dungeon/turn-system/entity-stats-factory';
import type { GridPosition } from '../../app/shared/lib/dungeon/turn-system/entity-types';

/**
 * `pnpm sim:colosseum <command>` (doc 64 §9.2): the offline odds harness.
 *
 * It runs under vitest (`vitest.colosseum.config.ts`) because the combat
 * chain imports Angular-decorated modules plain Node cannot load. The
 * command, the shard and the output folder come in through the
 * environment; `scripts/colosseum-sim.mjs` fans a command out over one
 * process per core and then runs its `merge-*` step.
 *
 * Commands: bench, bank, merge-bank, calibrate, merge-calibrate, items,
 * merge-items, runs, merge-runs, formations, merge-formations.
 */

const C = BALANCE.colosseum;
const CMD = process.env['COLOSSEUM_CMD'] ?? 'bench';
const [SHARD, SHARDS] = (process.env['COLOSSEUM_SHARD'] ?? '0/1').split('/').map(Number) as [number, number];
const OUT = resolve(process.env['COLOSSEUM_OUT'] ?? 'node_modules/.cache/colosseum');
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

async function bench(): Promise<void> {
    const cases: [string, number, number, number, number, [number, number]][] = [
        ['2v1', 2, 1, 14, 20, [16, 10]],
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
            red: await benchSide(['Machop', 'Geodude', 'Charmander', 'Pidgey'], r, lr),
            blue: await benchSide(b === 1 ? ['Onix'] : ['Squirtle', 'Bulbasaur', 'Pikachu', 'Rattata'], b, lb),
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

function mergeBank(): void {
    const parts = shardFiles('bank') as { rows: ColosseumBankRow[]; simsSpent: number; tried: number; errors: string[] }[];
    // Re-checked at merge: `allowancePp` may have been re-fitted since the rows were measured.
    // One row per id: a resumed shard may have measured a slot twice.
    const all = [...new Map(parts.flatMap(p => p.rows).map(r => [r.matchup.id, r])).values()];
    const rows = all.filter(r => priceIsHonest(r.odds, r.matchup.bout)).sort((a, b) => a.matchup.bout - b.matchup.bout || a.matchup.id.localeCompare(b.matchup.id));
    const simVersion = colosseumSimVersion();
    mkdirSync(BANK_DIR, { recursive: true });
    // One row per line: a regenerated bank diffs row by row.
    const body = rows.map(r => JSON.stringify(r)).join(',\n');
    writeFileSync(join(BANK_DIR, bankFileName(simVersion)), `{"simVersion":"${simVersion}","rows":[\n${body}\n]}\n`);
    const lines = [`simVersion ${simVersion}: ${rows.length} rows (${all.length - rows.length} dropped as no longer honestly priced), ${parts.reduce((s, p) => s + p.simsSpent, 0)} sims, ${parts.reduce((s, p) => s + p.tried, 0)} candidates`];
    for (let bout = 0; bout < C.ladder.length; bout++) {
        const b = rows.filter(r => r.matchup.bout === bout);
        const fav = b.map(r => favouriteShare(r.odds)).sort((x, y) => x - y);
        const bodies = b.map(r => r.matchup.red.length + r.matchup.blue.length);
        const arche = new Map<string, number>();
        for (const r of b) arche.set(r.matchup.archetype, (arche.get(r.matchup.archetype) ?? 0) + 1);
        const eliteFav = b.filter(r => {
            const redElite = r.matchup.red.length <= r.matchup.blue.length;
            return (r.odds.red > r.odds.blue) === redElite;
        }).length;
        lines.push(
            `bout ${bout}: ${b.length} rows, band ${C.ladder[bout]!.band.join('–')}, fav ${pct(fav[0] ?? 0)}–${pct(fav[fav.length - 1] ?? 0)} ` +
                `(median ${pct(fav[Math.floor(fav.length / 2)] ?? 0)}), bodies ${Math.min(...bodies)}–${Math.max(...bodies)}, ` +
                `draw ${pct(b.reduce((s, r) => s + r.odds.draw, 0) / Math.max(1, b.length))}, ` +
                `smaller side favoured ${eliteFav}/${b.length}, ${[...arche].map(([k, v]) => `${k} ${v}`).join(', ')}`,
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
 * copies of one, per bout; and over `ROSTER_CARDS` real cards, how many
 * species a run fields in more than one bout.
 */
function rosterLines(bankData: ColosseumBank): string[] {
    const lines = ['roster: species per side (min/median/max), most copies of one species (cap at that size), per bout'];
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
        const big = sides.filter(s => s.length >= 25).map(s => new Set(s.map(f => f.species)).size);
        lines.push(
            `  bout ${bout + 1}: species ${species[0]}/${species[Math.floor(species.length / 2)]}/${species[species.length - 1]}, ` +
                `most copies ${worst.most} (a side of ${worst.n}, cap ${worst.cap}), over cap ${copies.filter(c => c.most > c.cap).length}` +
                (big.length ? `, sides of 25+: ${Math.min(...big)}–${Math.max(...big)} species` : ''),
        );
    }
    const repeats = Array.from({ length: ROSTER_CARDS }, (_, i) => cardRepeats(drawCard(bankData, mixSeed(0xcad, i))));
    const distinct = Array.from({ length: 200 }, (_, i) => {
        const card = drawCard(bankData, mixSeed(0xcad, i));
        return new Set(card.flatMap(r => (r ? [...r.matchup.red, ...r.matchup.blue].map(f => f.species) : []))).size;
    });
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
    lines.push(
        `cards: ${ROSTER_CARDS} runs, species repeated across bouts: mean ${mean(repeats).toFixed(2)}, ` +
            `repeat-free ${pct(repeats.filter(r => r === 0).length / ROSTER_CARDS)}, max ${Math.max(...repeats)}; ` +
            `species per run ${Math.min(...distinct)}–${Math.max(...distinct)} (mean ${mean(distinct).toFixed(0)})`,
    );
    return lines;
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
    // Realized vs book, by book band of the red side's share.
    const bands = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0001];
    lines.push('book band   rows   book    real    |diff|');
    for (let i = 0; i < bands.length - 1; i++) {
        const b = rows.filter(r => r.book >= bands[i]! && r.book < bands[i + 1]!);
        if (b.length === 0) continue;
        const book = b.reduce((s, r) => s + r.book, 0) / b.length;
        const real = b.reduce((s, r) => s + r.real, 0) / b.length;
        lines.push(`${bands[i]!.toFixed(1)}–${Math.min(1, bands[i + 1]!).toFixed(1)}   ${String(b.length).padStart(4)}   ${pct(book).padStart(6)}  ${pct(real).padStart(6)}  ${((Math.abs(book - real)) * 100).toFixed(2)}pp`);
    }
    const se = rows.map(r => Math.abs(r.book - r.real));
    lines.push(`rows ${rows.length}, mean |book − real| ${(se.reduce((s, x) => s + x, 0) / Math.max(1, se.length) * 100).toFixed(2)}pp (two independent ${C.bankSims}-sim estimates)`);
    const turns = rows.map(r => r.turns).sort((a, b) => a - b);
    lines.push(`median bout length ${turns[Math.floor(turns.length / 2)] ?? 0} turns`);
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

// ─── items ────────────────────────────────────────────────────────────────

/** Bank rows per bout the lift of every piece is measured on (closest to even). */
const ITEM_ROWS_PER_BOUT = 6;
/** Sims per (row, side, piece), per bout: the big bouts cost ~15× a small one. */
const ITEM_SIMS = [300, 300, 250, 200, 160, 120, 100, 80, 80];
/** Tutor moves the TM's lift is averaged over (a tutor is one of `tutorMoves`). */
const TM_PROBES = ['Flamethrower', 'Crunch', 'Psychic', 'Body Slam'];

/** The win share of `side` with `kit` on it, on seeds shared by every probe (common random numbers). */
function shareWith(m: ColosseumMatchup, side: ColosseumSide, kit: KitPiece[] | undefined, sims: number, seed: number): number {
    const kits: ColosseumKits = kit ? { [side]: kit } : {};
    return estimateOdds(m, sims, seed, kits)[side];
}

/** Reference rows: the closest-to-even rows of a bout, so lifts are not saturated. */
function referenceRows(bankData: ColosseumBank, bout: number): ColosseumBankRow[] {
    return bankRowsFor(bankData, bout)
        .sort((a, b) => favouriteShare(a.odds) - favouriteShare(b.odds) || a.matchup.id.localeCompare(b.matchup.id))
        .slice(0, ITEM_ROWS_PER_BOUT);
}

/** The side's most common type (what a type piece is measured on). */
function topType(specs: readonly ColosseumFighterSpec[]): string {
    const counts = new Map<string, number>();
    for (const s of specs) for (const t of createEntityStats(s.species, s.level).types) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Normal';
}

const mustPiece = (template: string, rarity: KitRarity, roll: { value?: number; param?: string } = {}): KitPiece => {
    const p = makePiece(`probe-${template}`, template, rarity, roll);
    if (!p) throw new Error(`no piece ${template}/${rarity}`);
    return p;
};

/** One probe: a key in the power table and the piece(s) measured for it on a row-side. */
interface Probe {
    key: string;
    pieces: (m: ColosseumMatchup, side: ColosseumSide) => KitPiece[][];
}

function probes(): Probe[] {
    const out: Probe[] = [];
    for (const t of KIT_TEMPLATES) {
        if (t.affix) {
            for (const rarity of t.rarities) {
                const value = referenceValue(t.id, rarity)!;
                out.push({
                    key: plainKey(t.id, rarity),
                    pieces: (m, side) => [[mustPiece(t.id, rarity, { value, ...(t.param === 'type' ? { param: topType(m[side]) } : {}) })]],
                });
            }
        } else if (t.param === 'move') {
            out.push({ key: t.id, pieces: () => TM_PROBES.map(move => [mustPiece(t.id, t.rarities[0]!, { param: move })]) });
        } else {
            out.push({ key: t.id, pieces: () => [[mustPiece(t.id, t.rarities[0]!)]] });
        }
    }
    return out;
}

/**
 * Named builds, for the "best build" EV (doc 64 §9.2): what a lucky run
 * can bring to one bout. Measured directly, priced by the model.
 */
const BUILDS: Record<string, () => KitPiece[]> = {
    legendTrio: () => [mustPiece('sacredAsh', 'legendary'), mustPiece('rescueTeam', 'legendary'), mustPiece('soulDew', 'legendary')],
    gameChangers: () => [mustPiece('reviverSeed', 'rare'), mustPiece('callForBackup', 'rare'), mustPiece('focusSash', 'uncommon')],
    bigNumbers: () => [
        mustPiece('muscleBand', 'rare', { value: 30 }),
        mustPiece('wiseGlasses', 'rare', { value: 30 }),
        mustPiece('oranCharm', 'rare', { value: 36 }),
    ],
    heldItems: () => [mustPiece('choiceBand', 'uncommon'), mustPiece('focusSash', 'uncommon'), mustPiece('quickClaw', 'uncommon')],
};

interface ItemRecord {
    bout: number;
    key: string;
    delta: number;
    /** Type pieces: the share of the side reached; titan: 1 when it applied, else 0. */
    reach?: number;
    /** Bodies past `swarmFrom` on the side. */
    swarm: number;
}

interface BuildRecord {
    bout: number;
    build: string;
    rowId: string;
    side: ColosseumSide;
    delta: number;
}

async function items(): Promise<void> {
    const bankData = loadBank();
    const records: ItemRecord[] = [];
    const builds: BuildRecord[] = [];
    const all = probes();
    let job = 0;
    for (let bout = 0; bout < C.ladder.length; bout++) {
        for (const row of referenceRows(bankData, bout)) {
            for (const side of ['red', 'blue'] as const) {
                if (!mine(job++)) continue;
                const sims = ITEM_SIMS[bout]!;
                const seed = mixSeed(0x17e5, job);
                const m = row.matchup;
                const own = m[side].length;
                const other = m[side === 'red' ? 'blue' : 'red'].length;
                const base = shareWith(m, side, undefined, sims, seed);
                for (const probe of all) {
                    const deltas = probe.pieces(m, side).map(kit => shareWith(m, side, kit, sims, seed) - base);
                    const record: ItemRecord = {
                        bout,
                        key: probe.key,
                        delta: deltas.reduce((s, d) => s + d, 0) / deltas.length,
                        swarm: Math.max(0, own - C.swarmFrom),
                    };
                    if (probe.key.startsWith('typeBoost:')) record.reach = typeReach(m, side, topType(m[side]));
                    if (probe.key.startsWith('giantsBelt:')) record.reach = own <= other * C.titanShare ? 1 : 0;
                    records.push(record);
                }
                for (const [build, kit] of Object.entries(BUILDS)) {
                    builds.push({ bout, build, rowId: m.id, side, delta: shareWith(m, side, kit(), sims, seed) - base });
                }
            }
        }
    }
    writeJson(`items.${SHARD}.json`, { records, builds });
}

/** Runs the typical player's kit is drawn over, per bout. */
const TYPICAL_RUNS = 4000;

/**
 * The typical kit's lift per bout: a player who takes the rarest piece the
 * Spoils offer (the first among equals), buys nothing, and backs either
 * side, over `TYPICAL_RUNS` real cards and Spoils. The median is the
 * book's "typical" (`pricedKitLift`).
 */
function typicalLift(bankData: ColosseumBank, table: KitPowerTable): number[] {
    const per: number[][] = C.ladder.map(() => []);
    const rank = { common: 0, uncommon: 1, rare: 2, legendary: 3 } as const;
    for (let i = 0; i < TYPICAL_RUNS; i++) {
        const seed = mixSeed(0x7e1c, i);
        const card = drawCard(bankData, seed);
        let kit: KitPiece[] = [];
        for (let bout = 0; bout < C.ladder.length; bout++) {
            const row = card[bout];
            if (row) {
                const side = i % 2 === 0 ? 'red' : 'blue';
                per[bout]!.push(kitLift(kit, row.matchup, side, table, row.odds[side]));
            }
            const offer = spoilsOffer(seed, bout, kit);
            const best = [...offer].sort((a, b) => rank[b.rarity] - rank[a.rarity])[0]!;
            if (kit.length < C.kitSlots) kit = [...kit, best];
            else {
                const weakest = kit.reduce((w, p, k) => (rank[p.rarity] < rank[kit[w]!.rarity] ? k : w), 0);
                if (rank[best.rarity] > rank[kit[weakest]!.rarity]) kit = kit.map((p, k) => (k === weakest ? best : p));
            }
        }
    }
    return per.map(xs => {
        const sorted = [...xs].sort((a, b) => a - b);
        return Math.round((sorted[Math.floor(sorted.length / 2)] ?? 0) * 10000) / 10000;
    });
}

function mergeItems(): void {
    const bankData = loadBank();
    const parts = shardFiles('items') as { records: ItemRecord[]; builds: BuildRecord[] }[];
    const records = parts.flatMap(p => p.records);
    const builds = parts.flatMap(p => p.builds);
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
    const round = (x: number) => Math.round(x * 10000) / 10000;
    const keys = [...new Set(records.map(r => r.key))];
    const lift: Record<string, number>[] = [];
    const swarmRef: number[] = [];
    for (let bout = 0; bout < C.ladder.length; bout++) {
        const at = records.filter(r => r.bout === bout);
        const row: Record<string, number> = {};
        for (const key of keys) {
            const xs = at.filter(r => r.key === key);
            if (key.startsWith('typeBoost:')) {
                // Lift per unit of reach: the book scales it by the side it reaches.
                const reached = xs.filter(r => (r.reach ?? 0) > 0);
                row[key] = round(mean(reached.map(r => r.delta / r.reach!)));
            } else if (key.startsWith('giantsBelt:')) {
                const applied = xs.filter(r => r.reach === 1);
                // Never measured applying in this bout: priced as the HP piece of its size.
                const rarity = key.split(':')[1] as KitRarity;
                const hp = mean(at.filter(r => r.key === plainKey('oranCharm', rarity)).map(r => r.delta));
                const ratio = referenceValue('giantsBelt', rarity)! / referenceValue('oranCharm', rarity)!;
                row[key] = round(applied.length > 0 ? mean(applied.map(r => r.delta)) : hp * ratio);
            } else {
                row[key] = round(mean(xs.map(r => r.delta)));
            }
        }
        lift.push(row);
        swarmRef.push(round(mean(at.filter(r => r.key === keys[0]).map(r => r.swarm))) || 1);
    }
    const draft: KitPowerTable = { simVersion: colosseumSimVersion(), lift, typical: C.ladder.map(() => 0), swarmRef };
    const typical = typicalLift(bankData, draft);
    const table: KitPowerTable = { ...draft, typical };
    writeFileSync(
        join(APP, 'src/app/shared/config/colosseum-kit-power.generated.ts'),
        '// GENERATED by `pnpm sim:colosseum items` (src/testing/colosseum/colosseum-harness.run.ts). Do not edit.\n' +
            "import type { KitPowerTable } from '../lib/colosseum/colosseum-kit-price';\n\n" +
            `export const COLOSSEUM_KIT_POWER: KitPowerTable = ${JSON.stringify(table, null, 4).replace(/"([a-zA-Z_][\w]*)":/g, '$1:').replace(/"/g, "'")};\n`,
    );
    writeJson('kit-power.json', table);

    const lines: string[] = ['Δp (win share) one piece adds to the side carrying it, per bout (plain pieces at the middle of their roll):'];
    lines.push('piece'.padEnd(26) + C.ladder.map((_, b) => `b${b + 1}`.padStart(7)).join(''));
    for (const key of keys) lines.push(key.padEnd(26) + lift.map(r => `${((r[key] ?? 0) * 100).toFixed(1)}`.padStart(7)).join(''));
    lines.push('', `typical kit lift (median, rarest-piece taker): ${typical.map(t => `${(t * 100).toFixed(1)}pp`).join(' ')}`);
    lines.push('', 'named builds: Δp measured, the book\'s priced lift, and EV per Poké at the priced line (true p = bank share + Δp):');
    for (const build of Object.keys(BUILDS)) {
        for (let bout = 0; bout < C.ladder.length; bout++) {
            const xs = builds.filter(r => r.build === build && r.bout === bout);
            if (xs.length === 0) continue;
            const evs = xs.map(r => {
                const row = bankData.rows.find(x => x.matchup.id === r.rowId)!;
                const kit = BUILDS[build]!();
                const priced = pricedKitLift(kitLift(kit, row.matchup, r.side, table, row.odds[r.side]), bout, table);
                const mult = payoutMultiple(row.odds, r.side, bout, C.edgeOpen, priced);
                const pTrue = Math.min(1, Math.max(0, row.odds[r.side] + r.delta));
                return { ev: pTrue * mult + row.odds.draw, priced, delta: r.delta };
            });
            lines.push(
                `  ${build.padEnd(13)} b${bout + 1}: Δp ${(mean(xs.map(r => r.delta)) * 100).toFixed(1)}pp, priced ${(mean(evs.map(e => e.priced)) * 100).toFixed(1)}pp, ` +
                    `EV mean ${mean(evs.map(e => e.ev)).toFixed(3)} max ${Math.max(...evs.map(e => e.ev)).toFixed(3)} (${xs.length} row-sides)`,
            );
        }
    }
    writeFileSync(join(OUT, 'items.txt'), lines.join('\n') + '\n');
}

// ─── runs ─────────────────────────────────────────────────────────────────

type BotId = 'favourite' | 'underdog' | 'kelly' | 'synergy' | 'oracle' | 'quitter';
/** `COLOSSEUM_BOTS=oracle,kelly` / `COLOSSEUM_BUY_INS=2000` narrow a re-check to the bots and buy-ins in question. */
const BOTS: BotId[] = (process.env['COLOSSEUM_BOTS']?.split(',') as BotId[] | undefined) ?? [
    'favourite',
    'underdog',
    'kelly',
    'synergy',
    'oracle',
    'quitter',
];
const RUN_BUY_INS = process.env['COLOSSEUM_BUY_INS']?.split(',').map(Number) ?? [2000, 10_000];
/** Sims per side the oracle spends on each bout's true odds with its kit. */
const ORACLE_SIMS = 40;

const RANK: Record<KitRarity, number> = { common: 0, uncommon: 1, rare: 2, legendary: 3 };

interface RunOutcome {
    bot: BotId;
    buyIn: number;
    staked: number;
    returned: number;
    net: number;
    end: string;
    hitStakeCap: boolean;
    legendaries: number;
}

/**
 * Pick from an offer: the model-reading bots take the piece the lift table
 * rates highest on the bout just played (a proxy for the next), the others
 * the rarest. Returns the new kit.
 */
function pickPiece(kit: KitPiece[], offer: readonly KitPiece[], score: (p: KitPiece) => number): KitPiece[] {
    const best = [...offer].sort((a, b) => score(b) - score(a))[0];
    if (!best) return kit;
    if (kit.length < C.kitSlots) return [...kit, best];
    const weakest = kit.reduce((w, p, k) => (score(p) < score(kit[w]!) ? k : w), 0);
    return score(best) > score(kit[weakest]!) ? kit.map((p, k) => (k === weakest ? best : p)) : kit;
}

function playRun(bot: BotId, bankData: ColosseumBank, runSeed: number, buyIn: number): RunOutcome {
    const rng = mulberry32(mixSeed(runSeed, 0xb07));
    const card = drawCard(bankData, runSeed);
    const smart = bot === 'kelly' || bot === 'synergy' || bot === 'oracle';
    let run = startRun(buyIn);
    let staked = 0;
    let returned = 0;
    let hitStakeCap = false;
    let legendaries = 0;
    let lastRow: ColosseumBankRow | null = null;
    const score = (p: KitPiece) =>
        smart && lastRow ? Math.max(pieceLift(p, lastRow.matchup, 'red'), pieceLift(p, lastRow.matchup, 'blue')) : RANK[p.rarity];
    while (canPlay(run)) {
        const bout = run.bout;
        if (bot === 'quitter' && bout === FINALE_BOUT) {
            run = cashOut(run);
            break;
        }
        const row = card[bout];
        if (!row) break;
        lastRow = row;
        const m = row.matchup;
        const sideOdds = (side: ColosseumSide) => {
            const model = Math.min(0.995, row.odds[side] + kitLift(run.kit, m, side, undefined, row.odds[side]));
            let pTrue = model;
            if (bot === 'oracle') {
                const o = estimateOdds(m, ORACLE_SIMS, mixSeed(runSeed, bout * 2 + (side === 'red' ? 0 : 1)), run.kit.length ? { [side]: run.kit } : {});
                pTrue = o[side];
            }
            const mult = payoutMultiple(row.odds, side, bout, C.edgeOpen, kitPriceLift(run.kit, m, side, row.odds[side]));
            return { side, pTrue, mult, ev: pTrue * mult + row.odds.draw };
        };
        const red = sideOdds('red');
        const blue = sideOdds('blue');
        const bookFav = row.odds.red >= row.odds.blue ? red : blue;
        const bookDog = bookFav === red ? blue : red;
        const bestEv = red.ev >= blue.ev ? red : blue;
        let pick = bookFav;
        const { min, max } = stakeLimits(run);
        let stake = min;
        switch (bot) {
            case 'underdog':
                pick = bookDog;
                break;
            case 'synergy':
            case 'oracle':
                pick = bestEv;
                if (bestEv.ev > 1) stake = max;
                break;
            case 'kelly': {
                pick = bestEv;
                const b = pick.mult - 1;
                const f = (pick.pTrue * b - (1 - pick.pTrue - row.odds.draw)) / Math.max(1e-6, b);
                if (f > 0) stake = Math.max(stake, Math.floor((f / 2) * run.purse));
                break;
            }
            default:
                break;
        }
        stake = Math.min(max, Math.max(min, stake));
        if (stake >= C.maxStake) hitStakeCap = true;
        // The bout itself, played for real with the kit on the backed side.
        const winner = new ColosseumSim(m, { seed: rng() * 0x7fffffff, kits: run.kit.length ? { [pick.side]: run.kit } : {} }).run().winner;
        const outcome = winner === null ? 'draw' : winner === pick.side ? 'win' : 'lose';
        staked += stake;
        returned += outcome === 'win' ? Math.floor(stake * pick.mult) : outcome === 'draw' ? stake : 0;
        run = settleBout(run, stake, pick.mult, outcome);
        if (run.over) break;
        // Spoils, then the stall (before bouts 4 and 7), as the receipt offers them.
        const spoils = spoilsOffer(runSeed, bout, run.kit);
        const before = run.kit;
        run = { ...run, kit: pickPiece(run.kit, spoils, score) };
        if (run.kit !== before && run.kit.some(p => p.rarity === 'legendary' && !before.includes(p))) legendaries++;
        if (stallOpen(run) && smart) {
            for (const piece of stallOffer(runSeed, run.bout, run.kit, spoils)) {
                const next = pickPiece(run.kit, [piece], score);
                if (next === run.kit) continue;
                const replace = run.kit.length < C.kitSlots ? undefined : run.kit.findIndex((p, k) => next[k] !== p);
                run = buyPiece(run, piece, replace);
            }
        }
    }
    return { bot, buyIn, staked, returned, net: run.purse - buyIn, end: run.endReason ?? 'cashOut', hitStakeCap, legendaries };
}

function runs(): void {
    const bankData = loadBank();
    const RUNS = Number(process.env['COLOSSEUM_RUNS'] ?? 3000);
    const out: RunOutcome[] = [];
    let job = 0;
    for (const bot of BOTS) {
        for (const buyIn of RUN_BUY_INS) {
            for (let i = 0; i < RUNS; i++) {
                if (!mine(job++)) continue;
                out.push(playRun(bot, bankData, mixSeed(0x2a0 + buyIn, i), buyIn));
            }
        }
    }
    writeJson(`runs.${SHARD}.json`, out);
}

function mergeRuns(): void {
    const all = (shardFiles('runs') as RunOutcome[][]).flat();
    const lines: string[] = [];
    lines.push('EV/stake = Poké returned per Poké staked; run EV = mean final purse / buy-in (± 1.96 SE); caps: P(net ≥ daily cap), P(a stake hit maxStake)');
    lines.push('bot        buy-in   runs   EV/stake   run EV          P(finale)  P(bust)  median net   p90 net   p99 net   max net  P(≥day cap)  P(stake cap)  legend/run');
    const summary: Record<string, unknown> = {};
    for (const bot of BOTS) {
        for (const buyIn of RUN_BUY_INS) {
            const xs = all.filter(r => r.bot === bot && r.buyIn === buyIn);
            const n = xs.length;
            if (n === 0) continue;
            const net = xs.map(r => r.net).sort((a, b) => a - b);
            const purse = xs.map(r => (r.net + buyIn) / buyIn);
            const runEv = purse.reduce((s, x) => s + x, 0) / n;
            const sd = Math.sqrt(purse.reduce((s, x) => s + (x - runEv) ** 2, 0) / Math.max(1, n - 1));
            const ev = xs.reduce((s, r) => s + r.returned, 0) / xs.reduce((s, r) => s + r.staked, 0);
            const q = (p: number) => net[Math.min(n - 1, Math.floor(n * p))]!;
            const capDay = xs.filter(r => r.net >= C.dailyNetWinCap).length / n;
            const capStake = xs.filter(r => r.hitStakeCap).length / n;
            summary[`${bot}@${buyIn}`] = { n, evPerStake: ev, runEv, runEvSe: sd / Math.sqrt(n), capDay, capStake, maxNet: net[n - 1] };
            lines.push(
                `${bot.padEnd(10)} ${String(buyIn).padStart(6)}  ${String(n).padStart(5)}   ${ev.toFixed(4).padStart(8)}   ${runEv.toFixed(3)} ±${(1.96 * sd / Math.sqrt(n)).toFixed(3)}` +
                    `   ${pct(xs.filter(r => r.end === 'finale').length / n).padStart(8)}  ${pct(xs.filter(r => r.end === 'bust').length / n).padStart(7)}` +
                    `  ${String(q(0.5)).padStart(10)}  ${String(q(0.9)).padStart(8)}  ${String(q(0.99)).padStart(8)}  ${String(net[n - 1]).padStart(8)}` +
                    `  ${pct(capDay).padStart(10)}  ${pct(capStake).padStart(11)}  ${(xs.reduce((s, r) => s + r.legendaries, 0) / n).toFixed(2).padStart(9)}`,
            );
        }
    }
    writeJson('runs.json', summary);
    writeFileSync(join(OUT, 'runs.txt'), lines.join('\n') + '\n');
}

// ─── formations ───────────────────────────────────────────────────────────

/** Rows per bout the formation oracle is run on, both sides. */
const FORMATION_ROWS_PER_BOUT = 3;
/** Independent sims per formation for its TRUE share (two sets: pick on A, report B). */
const FORMATION_TRUE_SIMS = [300, 300, 300, 240, 200, 160, 120, 100, 100];
/** Random placements tried per row-side, besides the heuristics. */
const FORMATION_RANDOM = 6;

/** Candidate placements: the default, the heuristics the regime probe found strongest, and random ones. */
function candidateFormations(m: ColosseumMatchup, side: ColosseumSide, rng: () => number): { name: string; tiles: GridPosition[] }[] {
    const n = m[side].length;
    const area = formationArea(m.pit, side);
    const front = frontColumn(m.pit, side);
    const back = side === 'red' ? -1 : 1;
    const def = spawnTiles(n, m.pit, side);
    const out: { name: string; tiles: GridPosition[] }[] = [{ name: 'default', tiles: def }];
    const shift = (dx: number, dy: number) => def.map(t => ({ x: t.x + dx, y: t.y + dy }));
    out.push({ name: 'oneBack', tiles: shift(back, 0) });
    out.push({ name: 'up', tiles: shift(0, -1) });
    out.push({ name: 'down', tiles: shift(0, 1) });
    out.push({ name: 'up3', tiles: shift(0, -3) });
    out.push({ name: 'down3', tiles: shift(0, 3) });
    // A block 2 or 3 deep from the front, centred.
    for (const depth of [2, 3]) {
        const rows = Math.ceil(n / depth);
        const top = Math.max(0, Math.floor((m.pit.h - rows) / 2));
        out.push({ name: `block${depth}`, tiles: Array.from({ length: n }, (_, i) => ({ x: front + back * (i % depth), y: top + Math.floor(i / depth) })) });
    }
    // Spread over the whole height of the front line.
    out.push({ name: 'spread', tiles: Array.from({ length: n }, (_, i) => ({ x: front + back * Math.floor(i / m.pit.h), y: Math.floor(((i % m.pit.h) + 0.5) * (m.pit.h / Math.min(n, m.pit.h))) % m.pit.h })) });
    // Staggered: alternate front and second column.
    out.push({ name: 'stagger', tiles: def.map((t, i) => ({ x: t.x + (i % 2 === 1 ? back : 0), y: t.y })) });
    const all: GridPosition[] = [];
    for (let x = area.x0; x <= area.x1; x++) for (let y = area.y0; y <= area.y1; y++) all.push({ x, y });
    for (let k = 0; k < FORMATION_RANDOM; k++) {
        const pool = [...all];
        const tiles: GridPosition[] = [];
        for (let i = 0; i < n; i++) tiles.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]!);
        out.push({ name: `random${k}`, tiles });
    }
    return out.filter(f => validFormation(f.tiles, n, m.pit, side));
}

interface FormationRecord {
    bout: number;
    rowId: string;
    side: ColosseumSide;
    name: string;
    multiple: number | null;
    priced: number;
    trueA: number;
    trueB: number;
    draw: number;
    line: number;
}

async function formations(): Promise<void> {
    const bankData = loadBank();
    const out: FormationRecord[] = [];
    let job = 0;
    for (let bout = 0; bout < C.ladder.length; bout++) {
        const rows = bankRowsFor(bankData, bout).slice(0, FORMATION_ROWS_PER_BOUT);
        for (const row of rows) {
            for (const side of ['red', 'blue'] as const) {
                if (!mine(job++)) continue;
                const m = row.matchup;
                const rng = mulberry32(mixSeed(0xf0f0, job));
                for (const f of candidateFormations(m, side, rng)) {
                    const priced = await estimateFormationOdds(m, side, f.tiles, {}, { sims: C.formationPriceSims[bout]!, sliceMs: 1e9 });
                    const multiple = formationMultiple(priced!, side, bout);
                    const sims = FORMATION_TRUE_SIMS[bout]!;
                    const a = estimateFormationTrue(m, side, f.tiles, sims, mixSeed(0xa, job));
                    const b = estimateFormationTrue(m, side, f.tiles, sims, mixSeed(0xb, job));
                    out.push({
                        bout, rowId: m.id, side, name: f.name, multiple, priced: priced![side],
                        trueA: a.share, trueB: b.share, draw: (a.draw + b.draw) / 2,
                        line: payoutMultiple(row.odds, side, bout),
                    });
                }
            }
        }
    }
    writeJson(`formations.${SHARD}.json`, out);
}

function estimateFormationTrue(m: ColosseumMatchup, side: ColosseumSide, tiles: GridPosition[], sims: number, seed: number): { share: number; draw: number } {
    let won = 0;
    let drawn = 0;
    for (let i = 0; i < sims; i++) {
        const w = new ColosseumSim(m, { seed: mixSeed(seed, i), formation: { [side]: tiles } }).run().winner;
        if (w === side) won++;
        else if (w === null) drawn++;
    }
    return { share: won / sims, draw: drawn / sims };
}

function mergeFormations(): void {
    const all = (shardFiles('formations') as FormationRecord[][]).flat();
    const lines: string[] = [];
    const priced = all.filter(r => r.multiple !== null);
    const ev = (r: FormationRecord, share: number) => share * r.multiple! + r.draw;
    lines.push(`${all.length} formations on ${new Set(all.map(r => `${r.rowId}|${r.side}`)).size} row-sides; refused (locks): ${all.length - priced.length}`);
    lines.push('bout  priced  refused  floor×1.01  EV mean   EV max(B)  oracle EV (pick on A, score on B)  best default→placed gain');
    for (let bout = 0; bout < C.ladder.length; bout++) {
        const xs = all.filter(r => r.bout === bout);
        if (xs.length === 0) continue;
        const ok = xs.filter(r => r.multiple !== null);
        const groups = new Map<string, FormationRecord[]>();
        for (const r of ok) groups.set(`${r.rowId}|${r.side}`, [...(groups.get(`${r.rowId}|${r.side}`) ?? []), r]);
        const oracle = [...groups.values()].map(g => {
            const pick = g.reduce((best, r) => (ev(r, r.trueA) > ev(best, best.trueA) ? r : best), g[0]!);
            return ev(pick, pick.trueB);
        });
        const gain = [...groups.values()].map(g => {
            const def = g.find(r => r.name === 'default');
            return def ? Math.max(...g.map(r => r.trueB)) - def.trueB : 0;
        });
        const evs = ok.map(r => ev(r, r.trueB));
        lines.push(
            `b${bout + 1}    ${String(ok.length).padStart(5)}  ${String(xs.length - ok.length).padStart(7)}  ${String(ok.filter(r => r.multiple! <= C.multipleMin + 1e-9).length).padStart(10)}` +
                `  ${(evs.reduce((s, x) => s + x, 0) / Math.max(1, evs.length)).toFixed(3).padStart(7)}  ${Math.max(...evs).toFixed(3).padStart(9)}` +
                `  ${(oracle.reduce((s, x) => s + x, 0) / Math.max(1, oracle.length)).toFixed(3).padStart(10)} (max ${Math.max(...oracle).toFixed(3)})` +
                `  ${(Math.max(...gain) * 100).toFixed(1)}pp`,
        );
    }
    const allEv = priced.map(r => ev(r, r.trueB));
    const top = [...priced].sort((a, b) => ev(b, b.trueB) - ev(a, a.trueB)).slice(0, 5);
    lines.push(`over all priced formations: EV mean ${(allEv.reduce((s, x) => s + x, 0) / Math.max(1, allEv.length)).toFixed(3)}, max ${Math.max(...allEv).toFixed(3)}`);
    lines.push('top 5 by EV on the held-out set B:');
    for (const r of top) lines.push(`  ${r.rowId} ${r.side} ${r.name}: ×${r.multiple} priced share ${pct(r.priced)}, true A ${pct(r.trueA)} B ${pct(r.trueB)}, EV ${ev(r, r.trueB).toFixed(3)}`);
    const refused = all.filter(r => r.multiple === null);
    if (refused.length) lines.push('refused (locks):', ...refused.slice(0, 10).map(r => `  ${r.rowId} ${r.side} ${r.name}: priced share ${pct(r.priced)}, true ${pct(r.trueB)}`));
    writeFileSync(join(OUT, 'formations.txt'), lines.join('\n') + '\n');
}

// ─── entry ────────────────────────────────────────────────────────────────

const COMMANDS: Record<string, () => void | Promise<void>> = {
    bench,
    bank,
    'merge-bank': mergeBank,
    calibrate,
    'merge-calibrate': mergeCalibrate,
    items,
    'merge-items': mergeItems,
    runs,
    'merge-runs': mergeRuns,
    formations,
    'merge-formations': mergeFormations,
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
        await command();
    }, 6 * 60 * 60 * 1000);
});
