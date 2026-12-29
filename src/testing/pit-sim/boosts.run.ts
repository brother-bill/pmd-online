/**
 * `pnpm sim:boosts`: what every vitamin and Life Seed a team can take is worth
 * (owner, 2026-12-29), against the same team with none on the same seeds: at
 * level 50 in a dungeon of its level, in the last dungeons, and in the Pit.
 *
 * It is a tool, not a test: nothing in the suite includes it
 * (`vitest.pit-sim.config.ts`). BOOST_SIM_SEEDS sets the seeds per team
 * (default 4), BOOST_SIM_PART plays one part only (`dungeons` or `pit`), and
 * BOOST_SIM_LAST_FLOOR is how deep a Pit run may go (default 300).
 */
import { describe, it, vi } from 'vitest';
import { DUNGEON_REGISTRY, dungeonBossLevel, dungeonLevel, type DungeonDef } from '../../app/shared/config/dungeon-registry';
import { PIT_BOSS_INTERVAL } from '../../app/shared/config/pit-config';
import { OpeningRunSim, floorPool } from '../opening-sim/opening-run-sim';
import { PitRunSim } from './pit-run-sim';
import { PACKED, STRONG, type Team } from './pit-sim-teams';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = Number(env['BOOST_SIM_SEEDS'] ?? 4);
const PART = env['BOOST_SIM_PART'];
const LAST_FLOOR = Number(env['BOOST_SIM_LAST_FLOOR'] ?? 300);

/** Teams a boost has the most to give: low natural stats, fully evolved. */
const WEAK: readonly Team[] = [
    ['Butterfree', 'Beedrill'], ['Pikachu', 'Ledian'], ['Sunflora', 'Delibird'],
    ['Spinda', 'Luvdisc'], ['Dunsparce', 'Farfetch\u2019d'], ['Unown', 'Ditto'],
];
const TEAMS: Readonly<Record<string, readonly Team[]>> = { strong: STRONG, weak: WEAK };

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const percent = (xs: readonly boolean[]) => `${Math.round(100 * mean(xs.map(Number)))}%`;

/** The dungeons whose level is nearest `level`, `count` of them, that have wild Pokémon and end on a boss or stairs. */
function near(level: number, count: number): DungeonDef[] {
    return Object.values(DUNGEON_REGISTRY)
        .filter(def => floorPool(def, 1).length > 0)
        .sort((a, b) => Math.abs(dungeonLevel(a.index) - level) - Math.abs(dungeonLevel(b.index) - level))
        .slice(0, count);
}

async function dungeons(say: (line: string) => void): Promise<void> {
    say('| team | dungeon (level, boss) | clears, none | clears, full | mean floor it ends on, none | full |');
    say('|---|---|---|---|---|---|');
    const last = Math.max(...Object.values(DUNGEON_REGISTRY).filter(def => floorPool(def, 1).length > 0).map(def => dungeonLevel(def.index)));
    const cases: [number, DungeonDef][] = [...near(50, 2).map((def): [number, DungeonDef] => [50, def]), ...near(last, 2).map((def): [number, DungeonDef] => [100, def])];
    for (const [level, def] of cases) {
        for (const [kind, teams] of Object.entries(TEAMS)) {
            const cleared: Record<'none' | 'full', boolean[]> = { none: [], full: [] };
            const ended: Record<'none' | 'full', number[]> = { none: [], full: [] };
            for (const [t, [starter, partner]] of teams.entries()) {
                for (let i = 0; i < SEEDS; i++) {
                    for (const arm of ['none', 'full'] as const) {
                        const run = await new OpeningRunSim({
                            dungeonId: def.id, seed: 1 + t * 1000 + i, players: [{ starter, partner, level, bag: PACKED, boosted: arm === 'full' }],
                        }).run();
                        cleared[arm].push(run.cleared);
                        ended[arm].push(run.diedOn ?? def.floors + 1);
                    }
                }
            }
            say(`| ${kind}, Lv ${level} | ${def.displayName} (${dungeonLevel(def.index)}, ${dungeonBossLevel(def)}) | ${percent(cleared.none)} | ${percent(cleared.full)} | ${mean(ended.none).toFixed(1)} of ${def.floors + 1} | ${mean(ended.full).toFixed(1)} |`);
        }
    }
}

async function pit(say: (line: string) => void): Promise<void> {
    say(`| team | boosts | mean floor | past ${PIT_BOSS_INTERVAL} | past ${2 * PIT_BOSS_INTERVAL} | reach ${LAST_FLOOR} |`);
    say('|---|---|---|---|---|---|');
    for (const [kind, teams] of Object.entries(TEAMS)) {
        for (const arm of ['none', 'full'] as const) {
            const floors: number[] = [];
            for (const [t, [starter, partner]] of teams.entries()) {
                for (let i = 0; i < SEEDS; i++) {
                    floors.push((await new PitRunSim({
                        seed: 1 + t * 1000 + i, players: [{ starter, partner, bag: PACKED, boosted: arm === 'full' }], rest: null, lastFloor: LAST_FLOOR,
                    }).descend()).reached);
                }
            }
            const past = (floor: number) => percent(floors.map(f => f > floor));
            say(`| ${kind} | ${arm} | ${mean(floors).toFixed(1)} | ${past(PIT_BOSS_INTERVAL)} | ${past(2 * PIT_BOSS_INTERVAL)} | ${percent(floors.map(f => f >= LAST_FLOOR))} |`);
        }
    }
}

describe('permanent boosts sim', () => {
    it('prints the tables', { timeout: 0 }, async () => {
        // Every strike logs a line; a run is tens of thousands of them
        const quiet = (['log', 'debug', 'info'] as const).map(name => vi.spyOn(console, name).mockImplementation(() => undefined));
        const lines: string[] = [];
        const say = (line: string) => void lines.push(line);
        if (PART !== 'pit') await dungeons(say);
        if (!PART) say('');
        if (PART !== 'dungeons') await pit(say);
        for (const spy of quiet) spy.mockRestore();
        console.log(lines.join('\n'));
    });
});
