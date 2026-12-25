/**
 * `pnpm sim:team-of-three`: physical against special partners in a team of
 * three (`team-of-three.ts` says who, where and what is counted;
 * `docs/audit/partner-physical-special.md` is the report). A tool, not a
 * test: nothing in the suite includes it.
 *
 * TEAM_SIM_SEEDS sets the seeds per place and team (default 100) and
 * TEAM_SIM_RULE one of `RULES` (default `shipped`), so rules can run side by
 * side. The report lands in `node_modules/.cache/partner-sim/team-<rule>.md`
 * (PARTNER_SIM_OUT overrides the folder), its fights beside it as JSON. Run
 * `shipped` first: every other rule is then also set against it, seed by
 * seed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'vitest';
import {
    PLACES,
    RULES,
    TEAMS,
    TURN_KINDS,
    lineCarriers,
    runTeamOfThree,
    summarizeKit,
    type Kit,
    type PartnerTally,
    type Rule,
    type TeamTally,
} from './team-of-three';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = Number(env['TEAM_SIM_SEEDS'] ?? 100);
const RULE = (env['TEAM_SIM_RULE'] ?? 'shipped') as Rule;
const OUT = resolve(env['PARTNER_SIM_OUT'] ?? 'node_modules/.cache/partner-sim');

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const f1 = (x: number) => x.toFixed(1);
const row = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
const table = (head: readonly string[], rows: readonly (readonly string[])[]) =>
    [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');

const kitHead = ['dealt', 'of turns: attacked', 'blocked', 'held', 'walked', 'stood', 'away', 'first hit, round', 'never hit', 'HP lost at range before it', 'in all', 'faints'];
function kitCells(kit: Kit, all: readonly PartnerTally[]): string[] {
    const s = summarizeKit(kit, all);
    return [pct(s.share), ...TURN_KINDS.map(k => pct(s.turns[k])), f1(s.firstHit), pct(s.neverHit), pct(s.rangedBeforeHit), pct(s.ranged), pct(s.faintRate)];
}

interface Fight {
    key: string;
    place: string;
    team: string;
    mixed: boolean;
    tally: TeamTally;
}

const fileOf = (rule: Rule, ext: string) => join(OUT, `team-${rule.replace(/[^a-z0-9]+/g, '-')}.${ext}`);

/** The mean of the seed-by-seed differences and its standard error, to two digits. */
function change(pairs: readonly (readonly [number, number])[], scale = 1): string {
    const d = pairs.map(([was, is]) => (is - was) * scale);
    const mean = d.reduce((a, b) => a + b, 0) / d.length;
    const sd = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, d.length - 1));
    return `${mean >= 0 ? '+' : ''}${mean.toFixed(2)} ± ${(sd / Math.sqrt(d.length)).toFixed(2)}`;
}

/** This rule set against `shipped`, the same place, team and seed on both sides. */
function against(shipped: readonly Fight[], fights: readonly Fight[]): string {
    const was = new Map(shipped.map(f => [f.key, f.tally]));
    const share = (t: TeamTally) => t.partners.reduce((s, p) => s + p.share, 0);
    const rows: string[][] = [];
    const add = (place: string, team: string, list: readonly Fight[]) => {
        const of = (f: (t: TeamTally) => number) => list.map(x => [f(was.get(x.key)!), f(x.tally)] as const);
        rows.push([
            place, team,
            change(of(share), 100), change(of(t => t.rounds)), change(of(t => t.lost)), change(of(t => t.ranged)), change(of(t => t.faints)),
            String(list.reduce((s, x) => s + x.tally.trades, 0)),
        ]);
    };
    const teams = [...new Set(fights.map(f => f.team))];
    for (const team of teams) add('all', team, fights.filter(f => f.team === team));
    for (const p of PLACES) for (const team of teams) add(p.id, team, fights.filter(f => f.team === team && f.place === p.id));
    return table(['place', 'team', 'partners’ share of the damage, points', 'rounds', 'HP lost, in bodies', 'at range', 'faints', 'trades'], rows);
}

describe('team of three', () => {
    it('prints the tables', { timeout: 0 }, async () => {
        if (!RULES.includes(RULE)) throw new Error(`TEAM_SIM_RULE: no rule '${RULE}' (one of ${RULES.join(', ')})`);
        const lines: string[] = [];
        const fights: Fight[] = [];
        for (const place of PLACES) {
            for (const kits of TEAMS) {
                // The category alone changes nothing (`shipped`'s table): two rows would say it again.
                if (RULE !== 'shipped' && kits[0] === 'special-front') continue;
                const mixed = kits[0] !== kits[1];
                for (let seed = 1; seed <= SEEDS; seed++) {
                    const tally = await runTeamOfThree(place, kits, seed, RULE);
                    fights.push({ place: place.id, team: mixed ? 'one of each' : `two ${kits[0]}`, mixed, tally, key: `${place.id}|${kits.join('|')}|${seed}` });
                }
            }
        }
        const partnersOf = (list: typeof fights) => list.flatMap(f => f.tally.partners);
        const same = fights.filter(f => !f.mixed);
        const mixed = fights.filter(f => f.mixed);
        const kits = (['physical', 'special-front', 'special-line'] as Kit[]).filter(k => RULE === 'shipped' || k !== 'special-front');
        lines.push(`## Rule \`${RULE}\`, ${SEEDS} seeds per place and team`, '');
        lines.push('### Two alike', '', table(['partner', ...kitHead], kits.map(k => [k, ...kitCells(k, partnersOf(same))])), '');
        lines.push('### One of each', '', table(['partner', ...kitHead], (['physical', 'special-line'] as Kit[]).map(k => [k, ...kitCells(k, partnersOf(mixed))])), '');
        lines.push('### By place, two alike', '');
        lines.push(table(['place', 'partner', ...kitHead], PLACES.flatMap(p => kits.map(k => [p.id, k, ...kitCells(k, partnersOf(same.filter(f => f.place === p.id)))]))), '');
        lines.push('### The team', '');
        const teams = [...new Set(fights.map(f => f.team))];
        const teamRow = (place: string, team: string, list: typeof fights) => {
            const n = list.length;
            const mean = (f: (t: TeamTally) => number) => list.reduce((s, x) => s + f(x.tally), 0) / n;
            return [place, team, f1(mean(t => t.rounds)), pct(mean(t => (t.outcome === 'cleared' || t.outcome === 'escaped' ? 1 : 0))), pct(mean(t => (t.outcome === 'cap' ? 1 : 0))), mean(t => t.lost).toFixed(2), mean(t => t.rangedBeforeHit).toFixed(2), mean(t => t.ranged).toFixed(2), mean(t => t.faints).toFixed(2)];
        };
        lines.push(table(['place', 'team', 'rounds', 'won', 'round cap', 'HP lost, in bodies', 'at range before the team’s first hit', 'at range in all', 'faints'], [
            ...teams.map(t => teamRow('all', t, fights.filter(f => f.team === t))),
            ...PLACES.flatMap(p => teams.map(t => teamRow(p.id, t, fights.filter(f => f.team === t && f.place === p.id)))),
        ]), '');
        if (RULE === 'shipped') {
            const share = (x: { of: number; carry: number }) => `${pct(x.carry / x.of)} of ${x.of}`;
            const rows = [];
            for (const level of [10, 20, 30, 40, 50]) {
                const c = await lineCarriers(level);
                rows.push([String(level), share(c.physical), share(c.special)]);
            }
            lines.push('### Species whose default moves include a line move', '', table(['level', 'better Attack', 'better Sp. Atk'], rows), '');
        }
        mkdirSync(OUT, { recursive: true });
        writeFileSync(fileOf(RULE, 'json'), JSON.stringify(fights));
        if (RULE !== 'shipped' && existsSync(fileOf('shipped', 'json'))) {
            const shipped = JSON.parse(readFileSync(fileOf('shipped', 'json'), 'utf8')) as Fight[];
            const seen = new Set(shipped.map(f => f.key));
            if (fights.every(f => seen.has(f.key))) lines.push('### Against `shipped`', '', against(shipped, fights), '');
        }
        const text = lines.join('\n');
        writeFileSync(fileOf(RULE, 'md'), text + '\n');
        console.log(text);
    });
});
