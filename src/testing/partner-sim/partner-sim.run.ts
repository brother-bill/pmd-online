/**
 * `pnpm sim:partner`: the partner-AI table (#5608). Plays every
 * `PARTNER_SCENARIOS` row over N seeds with `PartnerFightSim` and prints one
 * row per scenario: how it ended, how long it took, the damage both ways,
 * faints, the partner's actions by kind and its wasted casts by why, PP,
 * how far it strayed from the leader and the traps it set off.
 *
 * It is a tool, not a test: nothing in the suite includes it
 * (`vitest.partner-sim.config.ts`). The report lands in
 * `node_modules/.cache/partner-sim/report.md` (PARTNER_SIM_OUT overrides the
 * folder). PARTNER_SIM_SEEDS sets the seeds per scenario (default 200),
 * PARTNER_SIM_SCENARIOS a comma list of scenario ids (default all), and
 * PARTNER_SIM_TACTIC the partner's order (default the shipped default,
 * `together`; a comma list runs each).
 *
 * No metrics golden is committed: a partner-AI PR puts this table, before
 * and after, in its body.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'vitest';
import { ALLY_TACTICS, DEFAULT_ALLY_TACTIC, isAllyTactic, type AllyTactic } from '../../app/features/dungeon/lib/turn-system/ally-tactics';
import { PARTNER_SCENARIOS, formatPartnerTable, runPartnerSeeds, type PartnerSimSummary } from './partner-fight-sim';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = Number(env['PARTNER_SIM_SEEDS'] ?? 200);
const WANTED = env['PARTNER_SIM_SCENARIOS']?.split(',').map(s => s.trim()).filter(Boolean);
const TACTICS = (env['PARTNER_SIM_TACTIC']?.split(',').map(s => s.trim()).filter(Boolean) ?? [DEFAULT_ALLY_TACTIC]);
const OUT = resolve(env['PARTNER_SIM_OUT'] ?? 'node_modules/.cache/partner-sim');

describe('partner fight sim', () => {
    it('prints the table', { timeout: 0 }, async () => {
        const unknownTactic = TACTICS.find(t => !isAllyTactic(t));
        if (unknownTactic) throw new Error(`PARTNER_SIM_TACTIC: no tactic '${unknownTactic}' (one of ${ALLY_TACTICS.join(', ')})`);
        const scenarios = WANTED ? PARTNER_SCENARIOS.filter(s => WANTED.includes(s.id)) : PARTNER_SCENARIOS;
        const missing = WANTED?.filter(id => !PARTNER_SCENARIOS.some(s => s.id === id)) ?? [];
        if (missing.length) throw new Error(`PARTNER_SIM_SCENARIOS: no scenario ${missing.join(', ')} (one of ${PARTNER_SCENARIOS.map(s => s.id).join(', ')})`);
        mkdirSync(OUT, { recursive: true });
        const lines: string[] = [];
        for (const tactic of TACTICS as AllyTactic[]) {
            const summaries: PartnerSimSummary[] = [];
            for (const scenario of scenarios) summaries.push((await runPartnerSeeds(scenario, SEEDS, tactic)).summary);
            lines.push(`## Partner fight sim: tactic \`${tactic}\`, ${SEEDS} seeds per scenario`);
            lines.push('');
            lines.push('Outcomes and faints count runs; every other number is a mean per run, except max dist (the worst run).');
            lines.push('P is the partner, L the leader.');
            lines.push('');
            lines.push(formatPartnerTable(summaries));
            lines.push('');
            lines.push('| scenario | what it is |');
            lines.push('|---|---|');
            for (const s of scenarios) lines.push(`| ${s.id} | ${s.title} (leader: ${s.policy}) |`);
            lines.push('');
        }
        const text = lines.join('\n');
        writeFileSync(join(OUT, 'report.md'), text + '\n');
        console.log(text);
    });
});
