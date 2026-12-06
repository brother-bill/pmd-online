/**
 * EoS experience generator (doc 01 §EXP, the 2026-12-06 early-game balance).
 *
 * Writes `src/app/shared/lib/xp-engine/eos-exp.generated.ts`: Explorers of
 * Sky's own numbers for the EXP a defeated Pokémon yields, read from the
 * Mystery Dungeon Franchise Wiki (mysterydungeonwiki.com), whose Pokémon
 * pages transcribe the ROM's monster data:
 *
 * - `EOS_BASE_EXP`: each species' "base exp" (the ROM's `exp_yield`) from the
 *   infobox of its `Draft:Explorers of Sky:<species>` page, keyed by this
 *   game's species name. 507 species and formes.
 * - `EOS_EXP_CURVE`: the total EXP a Pokémon needs for each level 1-100, the
 *   median over every species of the `Template:Explorers TD <species> Stats`
 *   level tables (Explorers of Time and Darkness, whose level data Sky kept).
 *   EoS has ONE curve shape, each species' table being it scaled by a
 *   species factor (Wurmple's line runs 30% under Eevee's at every level), so
 *   the median is that shape at the typical scale.
 * - `DERIVED_BASE_EXP`: a base EXP for every species EoS never had (Unova
 *   on), by doc 01's rule: the median EoS base EXP of the 15 EoS species
 *   nearest in base-stat total at the same evolution stage. Kept apart from
 *   EoS's own numbers so nobody mistakes one for the other.
 *
 * Checked against the same wiki's Explorers dungeon tables, whose "exp" column
 * is what a kill paid at that level: `base + floor(base * (level - 1) / 10)`
 * (pret/pmd-sky `GetExp`) reproduces every row of the first dungeons (Beach
 * Cave's Corsola Lv 2 → 13, Kabuto Lv 1 → 11, Shellder Lv 1 → 9, Shellos Lv 2
 * → 16). The generator refuses to write if those four stop matching.
 *
 * Run: pnpm run generate:eos-exp (needs the network; the output is committed).
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Dex } from '@pkmn/dex';

const API = 'https://mysterydungeonwiki.com/api.php';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../src/app/shared/lib/xp-engine/eos-exp.generated.ts');
const NEIGHBORS = 15;

async function api(params: Record<string, string>): Promise<Record<string, unknown>> {
    const url = `${API}?${new URLSearchParams({ ...params, format: 'json' })}`;
    for (let attempt = 0; ; attempt++) {
        try {
            const res = await fetch(url, { headers: { 'User-Agent': 'pmd-online-eos-exp-generator/1.0' } });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return (await res.json()) as Record<string, unknown>;
        } catch (err) {
            if (attempt >= 3) throw err;
            await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
        }
    }
}

async function allPages(prefix: string, namespace: number): Promise<string[]> {
    const titles: string[] = [];
    let cont: Record<string, string> = {};
    for (;;) {
        const d = await api({ action: 'query', list: 'allpages', apprefix: prefix, apnamespace: String(namespace), aplimit: '500', ...cont });
        const q = d['query'] as { allpages: { title: string }[] };
        titles.push(...q.allpages.map(p => p.title));
        const next = d['continue'] as { apcontinue?: string } | undefined;
        if (!next?.apcontinue) return titles;
        cont = { apcontinue: next.apcontinue };
    }
}

async function contents(titles: readonly string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (let i = 0; i < titles.length; i += 50) {
        const d = await api({
            action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: '1',
            titles: titles.slice(i, i + 50).join('|'),
        });
        const pages = (d['query'] as { pages: Record<string, { title: string; revisions?: { slots: { main: { '*': string } } }[] }> }).pages;
        for (const p of Object.values(pages)) {
            const text = p.revisions?.[0]?.slots.main['*'];
            if (text) out.set(p.title, text);
        }
        await new Promise(r => setTimeout(r, 300));
    }
    return out;
}

/** The wiki's EoS page name → this game's (`@pkmn/dex`) species name, or null to skip it. */
function speciesName(wiki: string): string | null {
    if (/\(shiny\)|Unused Data/.test(wiki)) return null;
    if (/^Unown /.test(wiki)) return 'Unown';
    const fixed: Record<string, string> = { 'Nidoran♀': 'Nidoran-F', 'Nidoran♂': 'Nidoran-M', "Farfetch'd": 'Farfetch’d' };
    if (fixed[wiki]) return fixed[wiki];
    const m = /^(.+) \((.+)\)$/.exec(wiki);
    if (!m) return wiki;
    const [, base, form] = m;
    const plain = ['Plant Cloak', 'Normal Forme', 'Overcast Forme', 'Altered Forme', 'Land Forme', 'West Sea'];
    if (plain.includes(form)) return base;
    const word = form.replace(/ (Cloak|Forme|Sea)$/, '');
    return `${base}-${word}`;
}

function field(text: string, key: string): string | undefined {
    return new RegExp(`\\|\\s*${key}\\s*=\\s*([^\\n|]*)`).exec(text)?.[1]?.trim();
}

function median(values: readonly number[]): number {
    const s = [...values].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

type Stage = 'basic' | 'mid' | 'final' | 'single';
function stageOf(name: string): Stage {
    const s = Dex.species.get(name);
    const prevo = !!s.prevo;
    const evos = (s.evos ?? []).length > 0;
    return !prevo && !evos ? 'single' : !prevo ? 'basic' : evos ? 'mid' : 'final';
}
function bstOf(name: string): number {
    return Object.values(Dex.species.get(name).baseStats).reduce((a, b) => a + b, 0);
}

async function main(): Promise<void> {
    // ─── base EXP ───
    const skyTitles = (await allPages('Explorers of Sky:', 3006)).filter(t => !t.includes('Exclusive Items'));
    const skyPages = await contents(skyTitles);
    const baseExp: Record<string, number> = {};
    for (const [title, text] of skyPages) {
        if (!text.includes('Pokémon Infobox')) continue;
        const raw = field(text, 'base exp');
        const name = speciesName(title.replace(/^Draft:Explorers of Sky:/, ''));
        if (!raw || !/^\d+$/.test(raw) || !name) continue;
        if (!Dex.species.get(name).exists) throw new Error(`no dex species for ${title} (${name})`);
        // Formes that share a row in EoS (Unown's letters) agree; keep the first.
        baseExp[name] ??= Number(raw);
    }

    // The proof the numbers are the ones a kill paid (Beach Cave, Explorers dungeon table).
    const kill = (species: string, level: number) => baseExp[species] + Math.floor((baseExp[species] * (level - 1)) / 10);
    const beachCave: [string, number, number][] = [['Corsola', 2, 13], ['Kabuto', 1, 11], ['Shellder', 1, 9], ['Shellos-East', 2, 16]];
    for (const [species, level, paid] of beachCave) {
        if (kill(species, level) !== paid) throw new Error(`${species} Lv ${level}: formula ${kill(species, level)}, Beach Cave table ${paid}`);
    }

    // ─── curve ───
    const statTitles = (await allPages('Explorers TD ', 10)).filter(t => t.endsWith(' Stats'));
    const statPages = await contents(statTitles);
    const tables: number[][] = [];
    for (const text of statPages.values()) {
        const rows = text.split('|-').slice(2).map(r => r.split('\n').map(c => c.trim()).filter(c => c.startsWith('|')).map(c => c.slice(1).trim()));
        const exp: number[] = [];
        for (const cells of rows) {
            if (cells.length >= 2 && /^\d+$/.test(cells[0]) && /^[\d,]+$/.test(cells[1])) exp[Number(cells[0]) - 1] = Number(cells[1].replace(/,/g, ''));
        }
        if (exp.length >= 100 && exp.slice(0, 100).every(v => v !== undefined)) tables.push(exp.slice(0, 100));
    }
    if (tables.length < 400) throw new Error(`only ${tables.length} complete level tables`);
    const curve = Array.from({ length: 100 }, (_, i) => median(tables.map(t => t[i])));
    for (let i = 1; i < 100; i++) if (curve[i] <= curve[i - 1]) throw new Error(`curve not rising at Lv ${i + 1}`);

    // ─── derived ───
    // Yields of 0 and 1 are EoS's special cases (Shaymin, the unused Kecleon), not a species' worth.
    const pool = Object.entries(baseExp)
        .filter(([, v]) => v > 1)
        .map(([name, value]) => ({ name, value, bst: bstOf(name), stage: stageOf(name) }));
    const derived: Record<string, number> = {};
    for (const s of Dex.species.all()) {
        if (!s.exists || s.num < 1 || s.num > 1025) continue;
        if (s.isNonstandard && s.isNonstandard !== 'Past') continue;
        if (baseExp[s.name] !== undefined || baseExp[s.baseSpecies] !== undefined) continue;
        const bst = bstOf(s.name);
        const stage = stageOf(s.name);
        const near = pool
            .filter(p => p.stage === stage)
            .sort((a, b) => Math.abs(a.bst - bst) - Math.abs(b.bst - bst) || a.name.localeCompare(b.name))
            .slice(0, NEIGHBORS);
        derived[s.name] = median(near.map(p => p.value));
    }

    const sorted = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
    const header = [
        '// AUTO-GENERATED by scripts/generate-eos-exp.ts — do not hand-edit; run `pnpm run generate:eos-exp`.',
        '// Source: the Mystery Dungeon Franchise Wiki (mysterydungeonwiki.com), Explorers of Sky Pokémon',
        '// pages ("base exp") and Explorers of Time and Darkness level tables. See the script header.',
        '',
        '/** Explorers of Sky\'s base EXP (the ROM\'s `exp_yield`) by species. */',
        `export const EOS_BASE_EXP: Readonly<Record<string, number>> = ${JSON.stringify(sorted(baseExp), null, 4)};`,
        '',
        '/**',
        ' * A base EXP for each species Explorers of Sky never had: the median EoS base',
        ` * EXP of the ${NEIGHBORS} EoS species nearest in base-stat total at the same evolution stage.`,
        ' */',
        `export const DERIVED_BASE_EXP: Readonly<Record<string, number>> = ${JSON.stringify(sorted(derived), null, 4)};`,
        '',
        '/** Explorers of Sky\'s total EXP for Lv 1-100 (index 0 is Lv 1): the median species\' level table. */',
        `export const EOS_EXP_CURVE: readonly number[] = ${JSON.stringify(curve)};`,
        '',
    ].join('\n');
    writeFileSync(OUT, header);
    console.log(`wrote ${OUT}: ${Object.keys(baseExp).length} EoS species, ${Object.keys(derived).length} derived, curve from ${tables.length} tables`);
}

await main();
