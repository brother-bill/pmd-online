/**
 * Generates src/app/shared/lib/dungeon/progression/pmd-evolution.generated.ts
 * from docs/faq/evolution.txt (Explorers of Sky).
 *
 * ONE unified, BRANCHING table: preSpeciesId → EvoReq[] (a mon can evolve into
 * several things). Every EoS method is captured faithfully:
 *   - level:  reach a level (Zubat → Golbat @22).
 *   - gender: level + gender (Burmy → Wormadam @20 Female / Mothim @20 Male).
 *   - item:   a specific evolution item (Pikachu → Raichu, Thunderstone).
 *   - iq:     an IQ threshold, sometimes + a ribbon (Golbat → Crobat @200 IQ).
 *   - move:   know a move by a level (Lickitung → Lickilicky, Rollout @33).
 *
 * De-duped per (preId → to) since the FAQ lists tables twice. Gen 5+ uses @pkmn.
 *
 * Run: pnpm --filter @singularity/pmd-online run generate:evolution-data
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Dex } from '@pkmn/dex';

const HERE = dirname(fileURLToPath(import.meta.url));
const RAW = join(HERE, '..', 'docs', 'faq', 'evolution.txt');
const OUT = join(HERE, '..', 'src', 'app', 'shared', 'lib', 'dungeon', 'progression', 'pmd-evolution.generated.ts');

const gen = Dex.forGen(9);
const speciesId = (name: string) => {
    const sp = gen.species.get(name.trim());
    return sp?.exists ? sp.id : null;
};
const itemId = (name: string) =>
    name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const moveName = (name: string) => {
    const mv = gen.moves.get(name.trim());
    return mv?.exists ? mv.name : name.trim();
};
/** 'F'/'M' from a notes cell ("Female Burmy only" / "Male only"); female wins. */
function detectGender(s: string): 'F' | 'M' | undefined {
    if (/female/i.test(s)) return 'F';
    if (/\bmale\b/i.test(s)) return 'M';
    return undefined;
}

interface EvoReq {
    to: string;
    toDexNo: number;
    method: 'level' | 'gender' | 'item' | 'iq' | 'move';
    level?: number;
    gender?: 'F' | 'M';
    item?: string;
    iqReq?: number;
    needsRibbon?: boolean;
    move?: string;
}

// A row: "| ### Pre -> ### Post | col1 | col2? |". Cell boundaries are real pipes
// `|`; underscores are only padding. Names allow spaces/hyphens/apostrophes.
const NAME = "[A-Za-z'.\\-]+(?:[\\s_]+[A-Za-z'.\\-]+)*";
const rowRe = new RegExp(
    // col2 may end at a pipe OR at end-of-line (the level table writes the gender
    // note after the last pipe: "…| 20 | Female Burmy only").
    `^\\|[\\s_]*(\\d{3})[\\s_]+(${NAME})[\\s_]*->[\\s_]*(\\d{3})[\\s_]+(${NAME})[\\s_]*\\|[\\s_]*([^|]*?)[\\s_]*\\|(?:[\\s_]*([^|]*?)[\\s_]*(?:\\||$))?`,
);

const evos: Record<string, EvoReq[]> = {};
function add(preId: string, req: EvoReq): void {
    (evos[preId] ??= []);
    if (evos[preId].some(e => e.to === req.to)) return; // de-dupe the doubled tables
    evos[preId].push(req);
}

for (const line of readFileSync(RAW, 'utf8').split(/\r?\n/)) {
    const m = rowRe.exec(line);
    if (!m) continue;
    const preId = speciesId(m[2].replace(/_/g, ' '));
    const post = gen.species.get(m[4].replace(/_/g, ' ').trim());
    if (!preId || !post?.exists) continue;
    const col1 = m[5].replace(/_/g, ' ').trim();
    const col2 = (m[6] ?? '').replace(/_/g, ' ').trim();
    const base = { to: post.name, toDexNo: post.num };

    if (/^\d+$/.test(col1)) {
        // Level cell — a gender note in col2 makes it a gender evolution.
        const g = detectGender(col2);
        if (g) add(preId, { ...base, method: 'gender', level: Number(col1), gender: g });
        else add(preId, { ...base, method: 'level', level: Number(col1) });
    } else if (/^\d+\s*\*+$/.test(col1)) {
        add(preId, {
            ...base,
            method: 'iq',
            iqReq: Number(col1.match(/\d+/)![0]),
            needsRibbon: /ribbon/i.test(col2),
        });
    } else if (/^(fe)?male$/i.test(col1)) {
        const lv = col2.match(/Level\s*(\d+)/i);
        add(preId, {
            ...base,
            method: 'gender',
            gender: /female/i.test(col1) ? 'F' : 'M',
            ...(lv ? { level: Number(lv[1]) } : {}),
        });
    } else if (/:\s*(Level\s*\d+|Remember)/i.test(col1)) {
        // Move cell: "Rollout : Level 33" or "AncientPower : Remember" (no level).
        const [mv, lvl] = col1.split(':');
        const lvNum = lvl.match(/\d+/);
        add(preId, {
            ...base,
            method: 'move',
            move: moveName(mv),
            ...(lvNum ? { level: Number(lvNum[0]) } : {}),
        });
    } else if (col1 && col1 !== 'Item needed' && !/^item/i.test(col1) && !/\bIQ\b/i.test(col2)) {
        // Item cell — Kirlia → Gallade also carries a Male-only note in col2.
        // Rows whose col2 mentions IQ (Eevee/Riolu → Sun Ribbon + 1-star IQ) are
        // left to the IQ table, which models the IQ+ribbon requirement.
        add(preId, {
            ...base,
            method: 'item',
            item: itemId(col1),
            ...(detectGender(col2) ? { gender: detectGender(col2) } : {}),
        });
    }
}

// ── Emit ──
function fields(e: EvoReq): string {
    const parts = [`to: ${JSON.stringify(e.to)}`, `toDexNo: ${e.toDexNo}`, `method: ${JSON.stringify(e.method)}`];
    if (e.level !== undefined) parts.push(`level: ${e.level}`);
    if (e.gender) parts.push(`gender: ${JSON.stringify(e.gender)}`);
    if (e.item) parts.push(`item: ${JSON.stringify(e.item)}`);
    if (e.iqReq !== undefined) parts.push(`iqReq: ${e.iqReq}`);
    if (e.needsRibbon) parts.push(`needsRibbon: true`);
    if (e.move) parts.push(`move: ${JSON.stringify(e.move)}`);
    return `{ ${parts.join(', ')} }`;
}
const ids = Object.keys(evos).sort();
const body = ids
    .map(id => `    ${JSON.stringify(id)}: [${evos[id].map(fields).join(', ')}],`)
    .join('\n');

const distinctItems = [...new Set(ids.flatMap(id => evos[id]).filter(e => e.item).map(e => e.item!))].sort();
const counts = ids.flatMap(id => evos[id]).reduce<Record<string, number>>((acc, e) => {
    acc[e.method] = (acc[e.method] ?? 0) + 1;
    return acc;
}, {});

const header = `// GENERATED by scripts/generate-evolution-data.ts — do not hand-edit.
// Source: docs/faq/evolution.txt (Explorers of Sky). Unified branching table:
// preSpeciesId → EvoReq[] (level/gender/item/iq/move). Gen 5+ uses @pkmn.
export type EvoMethod = 'level' | 'gender' | 'item' | 'iq' | 'move';

export interface EvoReq {
    to: string;
    toDexNo: number;
    method: EvoMethod;
    /** level / gender / move: the level gate. */
    level?: number;
    /** gender / item(+gender): required gender. */
    gender?: 'F' | 'M';
    /** item: evolution-item id (matches item-registry). */
    item?: string;
    /** iq: IQ threshold. */
    iqReq?: number;
    /** iq: also consumes a Sun/Lunar Ribbon (→ Luminous Ribbon). */
    needsRibbon?: boolean;
    /** move: the move that must be known. */
    move?: string;
}

export const PMD_EVOLUTIONS: Record<string, EvoReq[]> = {
${body}
};
`;

writeFileSync(OUT, header);
console.log(`✓ wrote ${ids.length} evolving species → ${OUT}`);
console.log('Methods:', JSON.stringify(counts));
console.log(`Distinct evolution items (${distinctItems.length}):`, distinctItems.join(', '));
