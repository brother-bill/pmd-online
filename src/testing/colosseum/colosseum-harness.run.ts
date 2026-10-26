import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../app/shared/config/balance.config';
import { mixSeed } from '../../app/shared/lib/dungeon/rng';
import { bankFileName, bankRowsFor, type ColosseumBank, type ColosseumBankRow } from '../../app/shared/lib/colosseum/colosseum-bank';
import {
    estimateOdds,
    favouriteShare,
    payoutMultiple,
    priceIsHonest,
} from '../../app/shared/lib/colosseum/colosseum-book';
import { colosseumSimVersion } from '../../app/shared/lib/colosseum/colosseum-fingerprint';
import { fighterMoves, generateRow } from '../../app/shared/lib/colosseum/colosseum-generator';
import { allowanceKit, kitTotals, rollKitPiece, type KitTotals } from '../../app/shared/lib/colosseum/colosseum-kit';
import {
    FINALE_BOUT,
    buyPiece,
    canPlay,
    cashOut,
    piecePrice,
    settleBout,
    stakeLimits,
    stallOpen,
    startRun,
    takePiece,
    type ColosseumRun,
} from '../../app/shared/lib/colosseum/colosseum-run';
import { ColosseumSim } from '../../app/shared/lib/colosseum/colosseum-sim';
import type {
    ColosseumFighterSpec,
    ColosseumKits,
    ColosseumMatchup,
    ColosseumSide,
    KitPiece,
} from '../../app/shared/lib/colosseum/colosseum-types';
import { createEntityStats } from '../../app/shared/lib/dungeon/turn-system/entity-stats-factory';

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
 * merge-items, runs.
 */

const C = BALANCE.colosseum;
const CMD = process.env['COLOSSEUM_CMD'] ?? 'bench';
const [SHARD, SHARDS] = (process.env['COLOSSEUM_SHARD'] ?? '0/1').split('/').map(Number) as [number, number];
const OUT = resolve(process.env['COLOSSEUM_OUT'] ?? 'node_modules/.cache/colosseum');
/** The app root: `scripts/colosseum-sim.mjs` runs every shard from it. */
const APP = process.cwd();
const BANK_DIR = join(APP, 'public/colosseum');

/** Rows the first bank aims for per bout: cheap bouts get more. */
const BANK_ROWS_PER_BOUT = [16, 16, 14, 12, 10, 8, 6, 5, 28];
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

function tierOf(bout: number): 'small' | 'mid' | 'large' {
    return bout <= 2 ? 'small' : bout <= 5 ? 'mid' : 'large';
}
const TIERS = ['small', 'mid', 'large'] as const;
type Tier = (typeof TIERS)[number];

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
    const errors = parts.flatMap(p => p.errors);
    if (errors.length) lines.push(`${errors.length} candidate(s) crashed:`, ...errors.slice(0, 5));
    writeFileSync(join(OUT, 'bank.txt'), lines.join('\n') + '\n');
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

const STATS = ['atkPct', 'spAtkPct', 'defPct', 'spDefPct', 'hpPct', 'regenPct'] as const;
type Stat = (typeof STATS)[number];
/** The probe size per stat: the cap (4%), 0.5% max HP a turn of regen. */
const PROBE: Record<Stat, number> = { atkPct: 4, spAtkPct: 4, defPct: 4, spDefPct: 4, hpPct: 4, regenPct: 0.5 };
const ITEM_ROWS_PER_TIER = 8;
const ITEM_SIMS: Record<Tier, number> = { small: 300, mid: 200, large: 100 };

const piece = (affixes: KitPiece['affixes']): KitPiece[] => [{ id: 'probe', rarity: 'rare', affixes }];

/** The win share of `side` with `kit` on it, on seeds shared by every probe (common random numbers). */
function shareWith(m: ColosseumMatchup, side: ColosseumSide, kit: KitPiece[] | undefined, sims: number, seed: number): number {
    const kits: ColosseumKits = kit ? { [side]: kit } : {};
    return estimateOdds(m, sims, seed, kits)[side];
}

/** Reference rows: the closest-to-even rows of each tier, so lifts are not saturated. */
function referenceRows(bankData: ColosseumBank, tier: Tier): ColosseumBankRow[] {
    return bankData.rows
        .filter(r => tierOf(r.matchup.bout) === tier)
        .sort((a, b) => favouriteShare(a.odds) - favouriteShare(b.odds) || a.matchup.id.localeCompare(b.matchup.id))
        .slice(0, ITEM_ROWS_PER_TIER);
}

/**
 * The strongest kits three rare pieces can reach (21 points), in POINTS, so
 * they follow `affixPerPoint` and the caps when those are retuned.
 */
const MAX_BUILD_POINTS: Record<string, [KitPiece['affixes'][number]['kind'], number, string?][]> = {
    // typePct on a mono-type side: Atk AND SpAtk to the cap, the rest bulk.
    typedOffense: [['typePct', 16, '*'], ['hpPct', 5]],
    offense: [['atkPct', 11], ['spAtkPct', 10]],
    bulk: [['defPct', 7], ['spDefPct', 7], ['hpPct', 7]],
    regen: [['regenPct', 10], ['atkPct', 6], ['spAtkPct', 5]],
};
const MAX_BUILDS: Record<string, KitPiece['affixes']> = Object.fromEntries(
    Object.entries(MAX_BUILD_POINTS).map(([name, parts]) => [
        name,
        parts.map(([kind, points, type]) => ({ kind, value: points * C.affixPerPoint[kind], ...(type ? { type } : {}) })),
    ]),
);

/** `typePct` with type `*`: the side's most common type, so the build is mono-type-best. */
function resolveBuild(affixes: KitPiece['affixes'], specs: ColosseumFighterSpec[]): KitPiece['affixes'] {
    const counts = new Map<string, number>();
    for (const s of specs) for (const t of createEntityStats(s.species, s.level).types) counts.set(t, (counts.get(t) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Normal';
    return affixes.map(a => (a.type === '*' ? { ...a, type: top } : a));
}

async function items(): Promise<void> {
    const bankData = loadBank();
    const lifts: { tier: Tier; stat: string; delta: number; base: number }[] = [];
    const allowance: { bout: number; delta: number; base: number }[] = [];
    let job = 0;
    for (const tier of TIERS) {
        for (const row of referenceRows(bankData, tier)) {
            for (const side of ['red', 'blue'] as const) {
                if (!mine(job++)) continue;
                const sims = ITEM_SIMS[tier];
                const seed = mixSeed(0x17e5, job);
                const base = shareWith(row.matchup, side, undefined, sims, seed);
                for (const stat of STATS) {
                    const p = shareWith(row.matchup, side, piece([{ kind: stat, value: PROBE[stat] }]), sims, seed);
                    lifts.push({ tier, stat, delta: (p - base) / PROBE[stat], base });
                }
                for (const [name, build] of Object.entries(MAX_BUILDS)) {
                    const affixes = resolveBuild(build, row.matchup[side]);
                    const p = shareWith(row.matchup, side, piece(affixes), sims, seed);
                    lifts.push({ tier, stat: `build:${name}`, delta: p - base, base });
                }
            }
        }
    }
    for (let bout = 1; bout < C.ladder.length; bout++) {
        const rows = bankRowsFor(bankData, bout).slice(0, 6);
        for (const row of rows) {
            for (const side of ['red', 'blue'] as const) {
                if (!mine(job++)) continue;
                const sims = ITEM_SIMS[tierOf(bout)];
                const seed = mixSeed(0xa110, job);
                const base = shareWith(row.matchup, side, undefined, sims, seed);
                const p = shareWith(row.matchup, side, allowanceKit(bout), sims, seed);
                allowance.push({ bout, delta: p - base, base });
            }
        }
    }
    writeJson(`items.${SHARD}.json`, { lifts, allowance });
}

export interface LiftModel {
    /** Δp per 1% of a stat (per 1% max-HP regen), by tier. */
    perPct: Record<Tier, Record<Stat, number>>;
    allowancePp: number[];
    builds: Record<Tier, Record<string, number>>;
}

function mergeItems(): void {
    const parts = shardFiles('items') as { lifts: { tier: Tier; stat: string; delta: number; base: number }[]; allowance: { bout: number; delta: number }[] }[];
    const lifts = parts.flatMap(p => p.lifts);
    const allowance = parts.flatMap(p => p.allowance);
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
    const model: LiftModel = { perPct: {} as LiftModel['perPct'], allowancePp: [], builds: {} as LiftModel['builds'] };
    const lines: string[] = ['Δp per 1% of a stat on the backed side (per 1% max-HP/turn for regen):', 'tier    ' + STATS.map(s => s.padStart(9)).join('')];
    for (const tier of TIERS) {
        model.perPct[tier] = {} as Record<Stat, number>;
        for (const stat of STATS) model.perPct[tier][stat] = mean(lifts.filter(l => l.tier === tier && l.stat === stat).map(l => l.delta));
        lines.push(tier.padEnd(8) + STATS.map(s => `${(model.perPct[tier][s] * 100).toFixed(2)}pp`.padStart(9)).join(''));
    }
    lines.push('', 'max reachable builds (3 rare pieces, 21 points), Δp on the backed side:');
    for (const tier of TIERS) {
        model.builds[tier] = {};
        for (const name of Object.keys(MAX_BUILDS)) {
            const xs = lifts.filter(l => l.tier === tier && l.stat === `build:${name}`).map(l => l.delta);
            model.builds[tier][name] = mean(xs);
            lines.push(`  ${tier.padEnd(6)} ${name.padEnd(13)} ${(mean(xs) * 100).toFixed(1)}pp (max ${(Math.max(...xs) * 100).toFixed(1)}pp over ${xs.length} row-sides)`);
        }
    }
    lines.push('', 'allowance kit lift per bout (fit for BALANCE.colosseum.allowancePp):');
    model.allowancePp = [0];
    for (let bout = 1; bout < C.ladder.length; bout++) {
        const xs = allowance.filter(a => a.bout === bout).map(a => a.delta);
        model.allowancePp.push(Math.round(mean(xs) * 1000) / 1000);
        lines.push(`  bout ${bout}: ${(mean(xs) * 100).toFixed(2)}pp over ${xs.length} row-sides`);
    }
    lines.push(`  allowancePp: [${model.allowancePp.join(', ')}]`);
    writeJson('lift-model.json', model);
    writeFileSync(join(OUT, 'items.txt'), lines.join('\n') + '\n');
}

// ─── runs ─────────────────────────────────────────────────────────────────

/**
 * A run's true win chance for a kit: the bank's measured share plus the
 * fitted lift of what the kit adds up to. The model is linear in the
 * capped totals; `items` measures the strongest builds directly so the
 * model's error at the top end is visible in the report.
 */
const typeCache = new Map<string, readonly string[]>();
function typesOf(species: string): readonly string[] {
    let types = typeCache.get(species);
    if (!types) {
        types = createEntityStats(species, 50).types;
        typeCache.set(species, types);
    }
    return types;
}

function liftOf(model: LiftModel, bout: number, totals: KitTotals, specs: ColosseumFighterSpec[]): number {
    const per = model.perPct[tierOf(bout)];
    const typeShare = (type: string) => specs.filter(s => typesOf(s.species).includes(type)).length / Math.max(1, specs.length);
    let typed = 0;
    for (const [type, v] of Object.entries(totals.typePct)) typed = Math.max(typed, v * typeShare(type));
    const atk = Math.min(C.kitStatCapPct, totals.atkPct + typed);
    const spAtk = Math.min(C.kitStatCapPct, totals.spAtkPct + typed);
    return (
        per.atkPct * atk + per.spAtkPct * spAtk + per.defPct * totals.defPct + per.spDefPct * totals.spDefPct +
        per.hpPct * totals.hpPct + per.regenPct * totals.regenPct
    );
}

type BotId = 'favourite' | 'underdog' | 'kelly' | 'median' | 'synergy' | 'quitter';
const BOTS: BotId[] = ['favourite', 'underdog', 'median', 'synergy', 'kelly', 'quitter'];

interface RunStats {
    runs: number;
    staked: number;
    returned: number;
    net: number[];
    finale: number;
    bust: number;
    ev: number[];
}

function playRun(bot: BotId, bankData: ColosseumBank, model: LiftModel, runSeed: number, buyIn: number, edgeAt: (bout: number) => number): { run: ColosseumRun; staked: number; returned: number } {
    const rng = mulberry32(runSeed);
    let run = startRun(buyIn);
    let staked = 0;
    let returned = 0;
    while (canPlay(run)) {
        const bout = run.bout;
        if (bot === 'quitter' && bout === FINALE_BOUT) {
            run = cashOut(run);
            break;
        }
        const rows = bankRowsFor(bankData, bout);
        const row = rows[Math.floor(rng() * rows.length)]!;
        // The stall, then the bout.
        if (stallOpen(run) && (bot === 'synergy' || bot === 'kelly')) {
            const offer = Array.from({ length: C.stallSize }, (_, i) => rollKitPiece(rng, `s${bout}-${i}`));
            const best = offer.sort((a, b) => piecePrice(run, b.rarity) - piecePrice(run, a.rarity))[0]!;
            const weakest = run.kit.reduce((w, p, i) => (C.pieceBudget[p.rarity] < C.pieceBudget[run.kit[w]!.rarity] ? i : w), 0);
            if (run.kit.length < C.kitSlots || C.pieceBudget[best.rarity] > C.pieceBudget[run.kit[weakest]!.rarity]) {
                run = buyPiece(run, best, run.kit.length < C.kitSlots ? undefined : weakest);
            }
        }
        const sideOdds = (side: ColosseumSide) => {
            const specs = row.matchup[side];
            const other = row.matchup[side === 'red' ? 'blue' : 'red'];
            const totals = kitTotals(run.kit, specs.length, other.length);
            const pTrue = Math.min(0.995, Math.max(0, row.odds[side] + liftOf(model, bout, totals, specs)));
            const mult = payoutMultiple(row.odds, side, bout, edgeAt(bout));
            return { side, pTrue, mult, ev: pTrue * mult + row.odds.draw };
        };
        const red = sideOdds('red');
        const blue = sideOdds('blue');
        const bookFav = row.odds.red >= row.odds.blue ? red : blue;
        const bookDog = bookFav === red ? blue : red;
        const bestEv = red.ev >= blue.ev ? red : blue;
        let pickSide = bookFav;
        let stake = stakeLimits(run).min;
        const { max } = stakeLimits(run);
        switch (bot) {
            case 'underdog':
                pickSide = bookDog;
                break;
            case 'median':
                pickSide = red.pTrue >= blue.pTrue ? red : blue;
                break;
            case 'synergy':
                pickSide = bestEv;
                if (bestEv.ev > 1) stake = max;
                break;
            case 'kelly': {
                pickSide = bestEv;
                const b = pickSide.mult - 1;
                const f = (pickSide.pTrue * b - (1 - pickSide.pTrue - row.odds.draw)) / b;
                if (f > 0) stake = Math.max(stake, Math.floor((f / 2) * run.purse));
                break;
            }
            default:
                break;
        }
        stake = Math.min(max, Math.max(stakeLimits(run).min, stake));
        const roll = rng();
        const outcome = roll < pickSide.pTrue ? 'win' : roll < pickSide.pTrue + row.odds.draw ? 'draw' : 'lose';
        staked += stake;
        returned += outcome === 'win' ? Math.floor(stake * pickSide.mult) : outcome === 'draw' ? stake : 0;
        run = settleBout(run, stake, pickSide.mult, outcome);
        // Spoils: one free pick of three, taken by budget.
        if (!run.over && run.bout <= FINALE_BOUT) {
            const offer = Array.from({ length: C.spoilsChoices }, (_, i) => rollKitPiece(rng, `p${bout}-${i}`));
            const best = offer.sort((a, b) => C.pieceBudget[b.rarity] - C.pieceBudget[a.rarity])[0]!;
            if (run.kit.length < C.kitSlots) run = takePiece(run, best);
            else {
                const weakest = run.kit.reduce((w, p, i) => (C.pieceBudget[p.rarity] < C.pieceBudget[run.kit[w]!.rarity] ? i : w), 0);
                if (C.pieceBudget[best.rarity] > C.pieceBudget[run.kit[weakest]!.rarity]) run = takePiece(run, best, weakest);
            }
        }
    }
    return { run, staked, returned };
}

function runs(): void {
    const bankData = loadBank();
    const model = JSON.parse(readFileSync(join(OUT, 'lift-model.json'), 'utf8')) as LiftModel;
    const RUNS = Number(process.env['COLOSSEUM_RUNS'] ?? 20000);
    const buyIns = [500, 2000, 10_000];
    const lines: string[] = [];
    lines.push(`${RUNS} runs per bot per buy-in; EV = Poké returned per Poké staked; run EV = mean final purse / buy-in`);
    lines.push('bot        buy-in   EV/stake   run EV   P(finale)  P(bust)  median net   p90 net   p99 net   max net  P(net≥cap)');
    const summary: Record<string, unknown> = {};
    for (const bot of BOTS) {
        for (const buyIn of buyIns) {
            const s: RunStats = { runs: RUNS, staked: 0, returned: 0, net: [], finale: 0, bust: 0, ev: [] };
            for (let i = 0; i < RUNS; i++) {
                const { run, staked, returned } = playRun(bot, bankData, model, mixSeed(0x2a0 + buyIn, i), buyIn, () => C.edgeOpen);
                s.staked += staked;
                s.returned += returned;
                s.net.push(run.purse - buyIn);
                if (run.endReason === 'finale') s.finale++;
                if (run.endReason === 'bust') s.bust++;
            }
            s.net.sort((a, b) => a - b);
            const runEv = s.net.reduce((acc, n) => acc + n + buyIn, 0) / RUNS / buyIn;
            summary[`${bot}@${buyIn}`] = {
                evPerStake: s.returned / s.staked,
                runEv,
                finale: s.finale / RUNS,
                bust: s.bust / RUNS,
                p99Net: s.net[Math.floor(RUNS * 0.99)],
                maxNet: s.net[RUNS - 1],
            };
            lines.push(
                `${bot.padEnd(10)} ${String(buyIn).padStart(6)}   ${(s.returned / s.staked).toFixed(4).padStart(8)}   ${runEv.toFixed(4)}   ${pct(s.finale / RUNS).padStart(8)}  ${pct(s.bust / RUNS).padStart(7)}` +
                    `  ${String(s.net[Math.floor(RUNS / 2)]).padStart(10)}  ${String(s.net[Math.floor(RUNS * 0.9)]).padStart(8)}  ${String(s.net[Math.floor(RUNS * 0.99)]).padStart(8)}  ${String(s.net[RUNS - 1]).padStart(8)}` +
                    `  ${pct(s.net.filter(n => n >= C.dailyNetWinCap).length / RUNS).padStart(9)}`,
            );
        }
    }
    writeJson('runs.json', summary);
    writeFileSync(join(OUT, 'runs.txt'), lines.join('\n') + '\n');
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
