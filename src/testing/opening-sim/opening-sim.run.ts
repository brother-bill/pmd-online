/**
 * `pnpm sim:opening`: the opening-dungeon table (owner 2026-12-02). Plays
 * `OpeningRunSim` over every quiz starter and partner pair at a new save's
 * level, solo and as a party of two leaders, with the tutorial's haul and
 * without it, and prints the clear rate and where the runs end, by starter,
 * by melee and ranged kit, and per floor.
 *
 * It is a tool, not a test: nothing in the suite includes it
 * (`vitest.opening-sim.config.ts`). The report lands in
 * `node_modules/.cache/opening-sim/<dungeon>.md` (OPENING_SIM_OUT overrides).
 * OPENING_SIM_RUNS sets the seeds per pair (default 12), OPENING_SIM_DUNGEONS
 * a comma list of dungeon ids (default the first two), and
 * OPENING_SIM_CURVE=shipped|flat runs the opening floors as shipped (default)
 * or with the ease taken off, which is the "before" column.
 * OPENING_SIM_LEVEL starts every team at that level instead of a new save's
 * (the "tutorial played" rows keep only the haul's bag): the level a player
 * walks into the second or third dungeon with, read off the first one's table.
 * OPENING_SIM_BOSS_HP_SCALE puts a what-if scale on a lone boss's HP in place
 * of `BALANCE.openingBossHpScale`, and OPENING_SIM_BOSS_KIT a what-if kit on
 * the guardian in place of its registry row's (`level`, or a comma list of
 * moves: "Disable,Confusion,Barrier").
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'vitest';
import { BALANCE } from '../../app/shared/config/balance.config';
import { dungeonBossLevel, dungeonEnemyLevel, enemyLevelForFloor, dungeonLevel, getDungeonById, type DungeonDef } from '../../app/shared/config/dungeon-registry';
import { QUIZ_CONFIG } from '../../app/features/story/scenes/personality-quiz/game-config';
import { PARTNER_CANDIDATES } from '../../app/features/story/config/partner-registry';
import { getDefaultMoveset } from '../../app/features/dungeon/lib/turn-system/entity-stats-factory';
import { tutorialHaul } from '../../app/features/story/config/tutorial-haul';
import { OpeningRunSim, isRangedKit, type SimPlayer, type SimRun } from './opening-run-sim';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env['OPENING_SIM_RUNS'] ?? 12);
const DUNGEONS = (env['OPENING_SIM_DUNGEONS'] ?? 'tiny-woods,frosty-forest').split(',').filter(Boolean);
const FLAT = env['OPENING_SIM_CURVE'] === 'flat';
/** A what-if ease, levels off each regular floor of every dungeon run ("0,1,1"), in place of the shipped one. */
const EASE = env['OPENING_SIM_EASE']?.split(',').map(Number);
const MET = env['OPENING_SIM_MET'] ? Number(env['OPENING_SIM_MET']) : undefined;
const PAIR = env['OPENING_SIM_PAIR'] ? Number(env['OPENING_SIM_PAIR']) : undefined;
/** Every n-th partner only (a quick look; the PR table is every partner). */
const PARTNER_STEP = Number(env['OPENING_SIM_PARTNER_STEP'] ?? 1);
const OUT = resolve(env['OPENING_SIM_OUT'] ?? 'node_modules/.cache/opening-sim');
const START_LEVEL = env['OPENING_SIM_LEVEL'] ? Number(env['OPENING_SIM_LEVEL']) : undefined;
const BOSS_HP_SCALE = env['OPENING_SIM_BOSS_HP_SCALE'] ? Number(env['OPENING_SIM_BOSS_HP_SCALE']) : undefined;
const BOSS_KIT_ENV = env['OPENING_SIM_BOSS_KIT'];
const BOSS_KIT: 'level' | readonly string[] | undefined = !BOSS_KIT_ENV
    ? undefined
    : BOSS_KIT_ENV === 'level'
      ? 'level'
      : BOSS_KIT_ENV.split(',').map(m => m.trim()).filter(Boolean);

const STARTERS = [...new Set(Object.values(QUIZ_CONFIG.nature_to_pokemon).flat())].sort();

interface Cell {
    runs: number;
    clears: number;
    diedOn: number[];
    faints: number;
    /** Leader levels at the end of a cleared run, summed. */
    clearLevels: number;
}

const cell = (): Cell => ({ runs: 0, clears: 0, diedOn: [], faints: 0, clearLevels: 0 });
function add(c: Cell, r: SimRun, floors: number): void {
    c.runs++;
    if (r.cleared) {
        c.clears++;
        c.clearLevels += r.endLevels.reduce((a, b) => a + b, 0) / Math.max(1, r.endLevels.length);
    }
    else c.diedOn[(r.diedOn ?? floors + 1) - 1] = (c.diedOn[(r.diedOn ?? floors + 1) - 1] ?? 0) + 1;
    c.faints += r.leaderFaints;
}
const pct = (n: number, d: number) => (d === 0 ? '–' : `${Math.round((100 * n) / d)}%`);

describe('opening-dungeon sim', () => {
    it('prints the table', { timeout: 0 }, async () => {
        mkdirSync(OUT, { recursive: true });
        const ranged = new Map<string, boolean>();
        for (const s of new Set([...STARTERS, ...PARTNER_CANDIDATES])) {
            ranged.set(s, isRangedKit(await getDefaultMoveset(s, BALANCE.starterLevel)));
        }
        const kind = (s: string) => (ranged.get(s) ? 'ranged' : 'melee');
        for (const id of DUNGEONS) {
            const def = getDungeonById(id)!;
            const floors = def.floors;
            const flat = (d: DungeonDef, floor: number) => Math.max(1, enemyLevelForFloor(dungeonLevel(d.index), floor, d.floors) - (EASE?.[floor - 1] ?? 0));
            const conditions = ['solo, tutorial played', 'solo, tutorial skipped', 'solo, skipped, no items used', 'party of 2, tutorial played', 'party of 2, tutorial skipped'] as const;
            const byStarter = new Map<string, Map<string, Cell>>();
            const byKind = new Map<string, Cell>();
            const total = new Map<string, Cell>();
            let seed = 1;
            const haulFor = (starter: string, partner?: string): SimPlayer => {
                const haul = tutorialHaul();
                if (START_LEVEL) return { starter, partner, level: START_LEVEL, bag: haul.items };
                return { starter, partner, level: haul.starterLevel, starterXp: haul.starterXp, partnerLevel: haul.partnerLevel, partnerXp: haul.partnerXp, bag: haul.items };
            };
            const play = async (condition: string, starter: string, players: SimPlayer[], useItems: boolean, k: string) => {
                for (let i = 0; i < RUNS; i++) {
                    const r = await new OpeningRunSim({ dungeonId: id, seed: seed++, players, useItems, met: MET, pairChance: PAIR, floorLevel: FLAT || EASE ? flat : undefined, bossHpScale: BOSS_HP_SCALE, bossKit: BOSS_KIT }).run();
                    const s = byStarter.get(starter) ?? new Map<string, Cell>();
                    byStarter.set(starter, s);
                    const c = s.get(condition) ?? cell();
                    s.set(condition, c);
                    add(c, r, floors);
                    const kc = byKind.get(`${condition}|${k}`) ?? cell();
                    byKind.set(`${condition}|${k}`, kc);
                    add(kc, r, floors);
                    const t = total.get(condition) ?? cell();
                    total.set(condition, t);
                    add(t, r, floors);
                }
            };
            for (const starter of STARTERS) {
                for (const partner of PARTNER_CANDIDATES.filter((p, i) => p !== starter && i % PARTNER_STEP === 0)) {
                    const k = `${kind(starter)} + ${kind(partner)}`;
                    await play('solo, tutorial played', starter, [haulFor(starter, partner)], true, k);
                    const skipped: SimPlayer = { starter, partner, level: START_LEVEL ?? BALANCE.starterLevel };
                    await play('solo, tutorial skipped', starter, [skipped], true, k);
                    await play('solo, skipped, no items used', starter, [skipped], false, k);
                }
                for (const mate of STARTERS) {
                    const k = `${kind(starter)} + ${kind(mate)}`;
                    await play('party of 2, tutorial played', starter, [haulFor(starter), haulFor(mate)], true, k);
                    await play('party of 2, tutorial skipped', starter, [{ starter, level: START_LEVEL ?? BALANCE.starterLevel }, { starter: mate, level: START_LEVEL ?? BALANCE.starterLevel }], true, k);
                }
            }
            const floorLevels = Array.from({ length: floors }, (_, i) => (FLAT || EASE ? flat : dungeonEnemyLevel)(def, i + 1));
            const lines: string[] = [];
            const bossWhatIf = [
                BOSS_HP_SCALE === undefined ? '' : `, what-if boss HP scale ${BOSS_HP_SCALE}`,
                BOSS_KIT === undefined ? '' : `, what-if boss kit ${BOSS_KIT === 'level' ? 'level' : BOSS_KIT.join(' / ')}`,
            ].join('');
            lines.push(`## ${def.displayName} (${EASE ? `what-if ease ${EASE.join(',')}` : FLAT ? 'ramp without the ease' : 'as shipped'}): floors Lv ${floorLevels.join(' / ')}, boss Lv ${dungeonBossLevel(def)}${START_LEVEL ? `, teams start at Lv ${START_LEVEL}` : ''}${bossWhatIf}`);
            lines.push('');
            lines.push(`${RUNS} seeded runs per starter and partner pair (solo) or per starter pair (party). Deaths are the share of all runs that ended on that floor (B = the boss floor).`);
            lines.push('');
            const head = ['condition', 'clear', ...Array.from({ length: floors }, (_, i) => `died ${i + 1}F`), 'died B', 'leader faints / run', 'leader Lv after a clear'];
            const row = (label: string, c: Cell) => [label, pct(c.clears, c.runs), ...Array.from({ length: floors + 1 }, (_, i) => pct(c.diedOn[i] ?? 0, c.runs)), (c.faints / Math.max(1, c.runs)).toFixed(2), c.clears ? (c.clearLevels / c.clears).toFixed(1) : '–'];
            const table = (rows: string[][]) => {
                lines.push(`| ${head.join(' | ')} |`);
                lines.push(`|${head.map(() => '---').join('|')}|`);
                for (const r of rows) lines.push(`| ${r.join(' | ')} |`);
                lines.push('');
            };
            table(conditions.map(c => row(c, total.get(c) ?? cell())));
            lines.push('### By kit (leader + partner, or leader + leader in a party)');
            lines.push('');
            const kinds = ['melee + melee', 'melee + ranged', 'ranged + melee', 'ranged + ranged'];
            table(conditions.flatMap(c => kinds.filter(k => byKind.has(`${c}|${k}`)).map(k => row(`${c}: ${k}`, byKind.get(`${c}|${k}`)!))));
            lines.push('### By starter (clear rate)');
            lines.push('');
            lines.push(`| starter | kit | ${conditions.join(' | ')} |`);
            lines.push(`|---|---|${conditions.map(() => '---').join('|')}|`);
            for (const s of STARTERS) {
                const m = byStarter.get(s)!;
                lines.push(`| ${s} | ${kind(s)} | ${conditions.map(c => pct(m.get(c)?.clears ?? 0, m.get(c)?.runs ?? 0)).join(' | ')} |`);
            }
            lines.push('');
            const text = lines.join('\n');
            writeFileSync(join(OUT, `${id}${FLAT ? '.flat' : ''}.md`), text + '\n');
            console.log(text);
        }
    });
});
