/**
 * `pnpm sim:wild-moves`: the wild-move variance table of
 * docs/audit/wild-move-variance.md (§4 measured before, §7 after), on demand,
 * for the retune that follows it (#6278). Per dungeon it reports three things:
 *
 * (a) **Distinct movesets per species and floor.** For every entry of every
 *     regular floor's spawn pool (a "pair": one species at its level on one
 *     floor, as `OpeningRunSim` levels it), WILD_MOVE_SIM_SPAWNS bodies
 *     (default 1,000) take their moves from `spawnMovesetFor` with that
 *     floor's seed, ids `enemy-0` onward, as a run's floor gives them. Columns:
 *     the pairs (and how many fall back to Tackle, their modern level-up
 *     list teaching no implemented move by that level, #6785),
 *     the pairs whose spawns know more than one moveset, the median count of
 *     distinct movesets per pair, and the median share of a pair's spawns that
 *     got its commonest moveset.
 * (b) **Who attacks with what.** WILD_MOVE_SIM_RUNS seeded runs (default 40)
 *     of `OpeningRunSim` against one solo team, by default Mew with Celebi
 *     at the dungeon's level plus 6. Every attack turn a wild Pokémon takes is
 *     counted, bosses excluded. "Top move's share" is §4's and §7's column:
 *     each species' own commonest NAMED move, its turns summed over the
 *     species and divided by every enemy attack turn (so a dungeon where each
 *     species spams its own move reads high even when no one move dominates
 *     the floor). The regular attack (a turn with no move named) and Struggle
 *     (no PP left) are their own columns, and the commonest move overall is
 *     beside them. Then the share of all turns per named move, and the
 *     busiest species: those with at least WILD_MOVE_SIM_MIN_TURNS attack
 *     turns (default 20), ranked by the share of their turns on their own
 *     commonest named move.
 * (c) **The mean floor the team reached**: the floor a run ended on, and the
 *     last regular floor for a run that got past it (the boss is not a floor
 *     here, so a dungeon of 20 floors reads at most 20.0). The clear rate is
 *     beside it.
 *
 * Caveats, as §4 gives them: `OpeningRunSim` fights every encounter in an
 * open room, not in corridors, and a run against a strong team ends fights
 * early, so (b) is a comparison between two builds of the game, not a
 * promise about a real floor. A team that falls early (Deep Limestone Cavern)
 * samples only its first floors.
 *
 * It is a tool, not a test: nothing in the suite includes it
 * (`vitest.wild-move-sim.config.ts`). The report lands in
 * `node_modules/.cache/wild-move-sim/<dungeon>.md` (WILD_MOVE_SIM_OUT
 * overrides). WILD_MOVE_SIM_DUNGEONS is a comma list of dungeon ids (default
 * `tiny-woods,lush-prairie,deep-limestone-cavern`), WILD_MOVE_SIM_TEAM the
 * leader and partner (default `Mew,Celebi`), WILD_MOVE_SIM_LEVEL_OFFSET the
 * team's level over the dungeon's level (default 6), WILD_MOVE_SIM_SEED the
 * run seed (a)'s floor seeds come from (default 1), and WILD_MOVE_SIM_TOP how
 * many moves and species the lists show (default 12). WILD_MOVE_SIM_RULE
 * picks how wild Pokémon choose their moves: `eos` (default) is the shipped
 * rule, `level-kit` the rule before phase 2 (each spawn's last four level-up
 * moves and the tuned picker), the reference §8's retune is measured against.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'vitest';
import { dungeonEnemyLevel, dungeonLevel, getDungeonById } from '../../app/shared/config/dungeon-registry';
import { spawnMovesetFor } from '../../app/features/dungeon/lib/turn-system/enemy-spawner';
import type { DungeonEntity } from '../../app/features/dungeon/lib/turn-system/entity-types';
import { isMoveImplemented } from '../../app/features/dungeon/lib/turn-system/move-support';
import { levelUpLearnset } from '../../app/shared/lib/pokemon-data/pmd-learnset';
import { floorSeedFrom } from '../../app/shared/lib/util/rng';
import { OpeningRunSim, floorPool, spawnLevelFor } from '../opening-sim/opening-run-sim';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const DUNGEONS = (env['WILD_MOVE_SIM_DUNGEONS'] ?? 'tiny-woods,lush-prairie,deep-limestone-cavern').split(',').filter(Boolean);
const RUNS = Number(env['WILD_MOVE_SIM_RUNS'] ?? 40);
const SPAWNS = Number(env['WILD_MOVE_SIM_SPAWNS'] ?? 1000);
const LEVEL_OFFSET = Number(env['WILD_MOVE_SIM_LEVEL_OFFSET'] ?? 6);
const [LEADER = 'Mew', PARTNER = 'Celebi'] = (env['WILD_MOVE_SIM_TEAM'] ?? 'Mew,Celebi').split(',').filter(Boolean);
const SEED = Number(env['WILD_MOVE_SIM_SEED'] ?? 1);
const MIN_TURNS = Number(env['WILD_MOVE_SIM_MIN_TURNS'] ?? 20);
const TOP = Number(env['WILD_MOVE_SIM_TOP'] ?? 12);
const OUT = resolve(env['WILD_MOVE_SIM_OUT'] ?? 'node_modules/.cache/wild-move-sim');
const RULE = env['WILD_MOVE_SIM_RULE'] === 'level-kit' ? 'level-kit' : 'eos';

/** The regular attack's row key (a turn with no move named). */
const REGULAR = '(regular attack)';

const pct = (n: number, d: number) => (d === 0 ? '–' : `${Math.round((100 * n) / d)}%`);
function median(values: readonly number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
const bump = (m: Map<string, number>, key: string) => m.set(key, (m.get(key) ?? 0) + 1);
const ranked = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

interface PairStats {
    pairs: number;
    /** Pairs whose modern list teaches no implemented move by their level: Tackle only. */
    tackleOnly: number;
    varied: number;
    distinct: number[];
    commonest: number[];
}

/** (a): every pool entry of every regular floor, SPAWNS bodies each. */
async function movesetVariety(id: string): Promise<PairStats> {
    const def = getDungeonById(id)!;
    const out: PairStats = { pairs: 0, tackleOnly: 0, varied: 0, distinct: [], commonest: [] };
    for (let floor = 1; floor <= def.floors; floor++) {
        const floorSeed = floorSeedFrom(SEED, floor);
        const floorLevel = dungeonEnemyLevel(def, floor);
        for (const entry of floorPool(def, floor)) {
            const level = spawnLevelFor(def, entry, floor, floorLevel);
            const sets = new Map<string, number>();
            for (let i = 0; i < SPAWNS; i++) {
                const moves = await spawnMovesetFor(entry.species, level, `enemy-${i}`, { movesetSeed: RULE === 'eos' ? floorSeed : undefined });
                bump(sets, [...moves].sort().join(', '));
            }
            out.pairs++;
            const listed = (await levelUpLearnset(entry.species)).some(([lv, move]) => lv <= level && isMoveImplemented(move));
            if (!listed) out.tackleOnly++;
            if (sets.size > 1) out.varied++;
            out.distinct.push(sets.size);
            out.commonest.push(Math.max(...sets.values()) / SPAWNS);
        }
    }
    return out;
}

interface TurnStats {
    total: number;
    byMove: Map<string, number>;
    bySpecies: Map<string, Map<string, number>>;
    floorsReached: number[];
    clears: number;
}

/** (b) and (c): RUNS seeded runs against the team. */
async function attackTurns(id: string): Promise<TurnStats> {
    const def = getDungeonById(id)!;
    const level = dungeonLevel(def.index) + LEVEL_OFFSET;
    const out: TurnStats = { total: 0, byMove: new Map(), bySpecies: new Map(), floorsReached: [], clears: 0 };
    const onAttack = (attacker: DungeonEntity, move: string | null) => {
        if (attacker.isPlayer || attacker.isAlly || attacker.isBoss) return;
        const key = move ?? REGULAR;
        out.total++;
        bump(out.byMove, key);
        const species = out.bySpecies.get(attacker.speciesName) ?? new Map<string, number>();
        out.bySpecies.set(attacker.speciesName, species);
        bump(species, key);
    };
    for (let seed = 1; seed <= RUNS; seed++) {
        const run = await new OpeningRunSim({ dungeonId: id, seed, players: [{ starter: LEADER, partner: PARTNER, level }], onAttack, wildRule: RULE }).run();
        out.floorsReached.push(Math.min(run.diedOn ?? def.floors, def.floors));
        if (run.cleared) out.clears++;
    }
    return out;
}

function report(id: string, pairs: PairStats, turns: TurnStats): string {
    const def = getDungeonById(id)!;
    const dl = dungeonLevel(def.index);
    const lines: string[] = [];
    lines.push(`## ${def.displayName}: DL ${dl}, ${def.floors} floors${RULE === 'level-kit' ? ' (wild rule: level kit, tuned picker)' : ''}`);
    lines.push('');
    lines.push(`### (a) Distinct movesets per species and floor (${SPAWNS} spawns each, run seed ${SEED})`);
    lines.push('');
    lines.push('| Species-floor pairs (Tackle only) | Pairs with more than one moveset | Median distinct movesets | Median share of the commonest |');
    lines.push('|---|---|---|---|');
    lines.push(
        `| ${pairs.pairs} (${pairs.tackleOnly}) | ${pairs.varied} of ${pairs.pairs} | ${median(pairs.distinct)} | ${pct(median(pairs.commonest), 1)} |`,
    );
    lines.push('');
    const named = ranked(turns.byMove).filter(([k]) => k !== REGULAR && k !== 'Struggle');
    const mean = turns.floorsReached.reduce((a, b) => a + b, 0) / Math.max(1, turns.floorsReached.length);
    lines.push(`### (b) Enemy attack turns, bosses excluded, and (c) the floor reached (${RUNS} runs, ${LEADER} + ${PARTNER} at Lv ${dl + LEVEL_OFFSET})`);
    lines.push('');
    const species = [...turns.bySpecies.entries()].map(([name, moves]) => {
        const total = [...moves.values()].reduce((a, b) => a + b, 0);
        const top = ranked(moves).find(([k]) => k !== REGULAR && k !== 'Struggle');
        return { name, total, top, regular: moves.get(REGULAR) ?? 0 };
    });
    const topTurns = species.reduce((sum, s) => sum + (s.top?.[1] ?? 0), 0);
    lines.push('| Enemy attack turns | Top move\'s share | Regular attack | Struggle | Commonest move overall | Mean floor reached | Clears |');
    lines.push('|---|---|---|---|---|---|---|');
    lines.push(
        `| ${turns.total} | ${pct(topTurns, turns.total)} | ${pct(turns.byMove.get(REGULAR) ?? 0, turns.total)} | ${pct(turns.byMove.get('Struggle') ?? 0, turns.total)} | ${named[0] ? `${named[0][0]}, ${pct(named[0][1], turns.total)}` : '–'} | ${mean.toFixed(1)} | ${pct(turns.clears, RUNS)} |`,
    );
    lines.push('');
    lines.push(`Commonest named moves (share of all ${turns.total} enemy attack turns):`);
    lines.push('');
    lines.push('| Move | Turns | Share |');
    lines.push('|---|---|---|');
    for (const [move, n] of named.slice(0, TOP)) lines.push(`| ${move} | ${n} | ${pct(n, turns.total)} |`);
    lines.push('');
    lines.push(`Busiest species: at least ${MIN_TURNS} attack turns, by their share on one named move:`);
    lines.push('');
    lines.push('| Species | Attack turns | Commonest named move | Its share | Regular attack |');
    lines.push('|---|---|---|---|---|');
    const busiest = species
        .filter(s => s.total >= MIN_TURNS)
        .sort((a, b) => (b.top?.[1] ?? 0) / b.total - (a.top?.[1] ?? 0) / a.total || b.total - a.total);
    for (const s of busiest.slice(0, TOP)) {
        lines.push(`| ${s.name} | ${s.total} | ${s.top?.[0] ?? '–'} | ${pct(s.top?.[1] ?? 0, s.total)} | ${pct(s.regular, s.total)} |`);
    }
    if (busiest.length === 0) lines.push(`| (none with ${MIN_TURNS} or more) | | | | |`);
    lines.push('');
    return lines.join('\n');
}

describe('wild-move sim', () => {
    it('prints the table', { timeout: 0 }, async () => {
        mkdirSync(OUT, { recursive: true });
        for (const id of DUNGEONS) {
            if (!getDungeonById(id)) throw new Error(`No dungeon ${id}`);
            const text = report(id, await movesetVariety(id), await attackTurns(id));
            writeFileSync(join(OUT, `${id}.md`), text + '\n');
            console.log(text);
        }
    });
});
