/**
 * `pnpm sim:main-quest`: what the main quest's line (doc 01, "The main
 * quest's line") does to the dungeons it tones down most. The opening
 * simulator plays the same teams on the same seeds with the wild Pokémon as
 * their species make them ("before") and as shipped ("after").
 *
 * The teams are every quiz starter with every `MAIN_QUEST_PARTNER_STEP`-th
 * partner, at the dungeon's recommended level, each grown as far as its level
 * alone takes it, with a packed bag (`BAG`). Read it as before against after,
 * as the opening table is: the simulator has no weather and no walls to
 * fight from, and its player never runs from a fight.
 *
 * A tool, not a test: nothing in the suite includes it. The report lands in
 * `node_modules/.cache/opening-sim/main-quest-strength.md` (OPENING_SIM_OUT
 * overrides the folder). MAIN_QUEST_RUNS sets the seeds a pair (default 4),
 * MAIN_QUEST_DUNGEONS a comma list of ids (default the ten most toned down).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, vi } from 'vitest';
import { DUNGEON_REGISTRY, dungeonLevel, getDungeonById } from '../../app/shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../../app/features/dungeon/config/dungeon-spawn-tables.generated';
import { dungeonWildAverage, mainQuestStrength } from '../../app/features/dungeon/lib/main-quest-strength';
import { evolutionOptionsFor } from '../../app/features/dungeon/lib/progression/evolution';
import { QUIZ_CONFIG } from '../../app/features/story/scenes/personality-quiz/game-config';
import { PARTNER_CANDIDATES } from '../../app/features/story/config/partner-registry';
import { OpeningRunSim } from './opening-run-sim';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env['MAIN_QUEST_RUNS'] ?? 4);
const PARTNER_STEP = Number(env['MAIN_QUEST_PARTNER_STEP'] ?? 5);
const OUT = resolve(env['OPENING_SIM_OUT'] ?? 'node_modules/.cache/opening-sim');
/** The Pit simulator's packed bag (doc 106 §4), less the elixirs this one has no use for. */
const BAG = { oran_berry: 10, sitrus_berry: 5, reviver_seed: 5 } as const;

const STARTERS = [...new Set(Object.values(QUIZ_CONFIG.nature_to_pokemon).flat())].sort();
const strengthOf = (id: string) => mainQuestStrength(getDungeonById(id)!, DUNGEON_SPAWN_TABLES[id]);
const MOST_TONED = DUNGEON_REGISTRY.map(def => def.id).sort((a, b) => strengthOf(a) - strengthOf(b)).slice(0, 10);
const DUNGEONS = env['MAIN_QUEST_DUNGEONS']?.split(',').filter(Boolean) ?? MOST_TONED;

/** `species` grown as far as `level` alone takes it. */
function grown(species: string, level: number): string {
    const next = evolutionOptionsFor(species, level, 0).find(option => option.condition === 'level');
    return next ? grown(next.toSpecies, level) : species;
}

interface Tally {
    runs: number;
    clears: number;
    /** Regular floors walked off alive, summed. */
    floors: number;
    reachedBoss: number;
    faints: number;
}

describe('the main quest line sim', () => {
    it('prints the table', { timeout: 0 }, async () => {
        mkdirSync(OUT, { recursive: true });
        const lines = [
            `${STARTERS.length} starters, every ${PARTNER_STEP}th partner, ${RUNS} runs a pair, the same teams and seeds before and after.`,
            '',
            '| # | dungeon | Lv | average base stats | stats × | reach the boss | clear | floors survived | leader faints / run |',
            '|---|---|---|---|---|---|---|---|---|',
        ];
        // The combat log would be most of the run's time.
        const quiet = (['log', 'debug', 'info'] as const).map(name => vi.spyOn(console, name).mockImplementation(() => undefined));
        for (const id of DUNGEONS) {
            const def = getDungeonById(id)!;
            const level = dungeonLevel(def.index);
            const partners = PARTNER_CANDIDATES.filter((_, i) => i % PARTNER_STEP === 0);
            const play = async (wildStrength: number): Promise<Tally> => {
                const tally: Tally = { runs: 0, clears: 0, floors: 0, reachedBoss: 0, faints: 0 };
                let seed = 1;
                for (const starter of STARTERS) {
                    for (const partner of partners) {
                        if (partner === starter) continue;
                        for (let i = 0; i < RUNS; i++) {
                            const players = [{ starter: grown(starter, level), partner: grown(partner, level), level, bag: BAG }];
                            const run = await new OpeningRunSim({ dungeonId: id, seed: seed++, players, wildStrength }).run();
                            tally.runs++;
                            tally.faints += run.leaderFaints;
                            tally.floors += Math.min(def.floors, (run.diedOn ?? def.floors + 1) - 1);
                            if (run.cleared) tally.clears++;
                            if (run.cleared || run.diedOn === def.floors + 1) tally.reachedBoss++;
                        }
                    }
                }
                return tally;
            };
            const strength = strengthOf(id);
            const [before, after] = [await play(1), await play(strength)];
            const average = dungeonWildAverage(def, DUNGEON_SPAWN_TABLES[id]);
            const both = (of: (t: Tally) => string) => `${of(before)} → ${of(after)}`;
            const percent = (n: number, t: Tally) => `${Math.round((100 * n) / t.runs)}%`;
            const row = [
                String(def.index), def.displayName, String(level),
                `${Math.round(average)} → ${Math.round(average * strength)}`, strength.toFixed(2),
                both(t => percent(t.reachedBoss, t)), both(t => percent(t.clears, t)),
                `${both(t => (t.floors / t.runs).toFixed(1))} of ${def.floors}`, both(t => (t.faints / t.runs).toFixed(2)),
            ];
            lines.push(`| ${row.join(' | ')} |`);
        }
        for (const spy of quiet) spy.mockRestore();
        writeFileSync(join(OUT, 'main-quest-strength.md'), `${lines.join('\n')}\n`);
        console.log(lines.join('\n'));
    });
});
