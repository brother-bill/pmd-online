/**
 * Generates src/app/shared/lib/pokemon-data/pmd-move-data.generated.ts from the
 * captured "Explorers of Sky" move reference (scripts/data/pmd-eos-moves.raw.txt).
 *
 * We import the PMD-authentic, PRECISE fields only:
 *   - pmdPp:          exact PP from the "Move List by Range" tables (all moves).
 *   - pmdAccuracy:    0 (= sure hit) for moves the game marks "Always Hit".
 *                     Otherwise omitted — mainline @pkmn accuracy is kept
 *                     (the +…+ bar notation is a lossy abstraction; "default to
 *                     smogon when nothing precise is available").
 *   - pmdDescription: the PMD flavour paragraph (alphabetical section covers
 *                     A–I and S–Z; J–R fall back to @pkmn shortDesc).
 *
 * Deliberately NOT imported: PMD "Power" (bar notation on a different scale than
 * the @smogon/calc engine our damage is tuned against — importing it would
 * detune combat; base power stays @smogon).
 *
 * Move names are resolved to canonical @pkmn ids via the dex, so PMD spellings
 * (Faint Attack → feintattack, SmellingSalt → smellingsalts) map correctly.
 *
 * Run: pnpm --filter @singularity/pmd-online run generate:move-data
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Dex } from '@pkmn/dex';

const HERE = dirname(fileURLToPath(import.meta.url));
const RAW = join(HERE, 'data', 'pmd-eos-moves.raw.txt');
const OUT = join(HERE, '..', 'src', 'app', 'shared', 'lib', 'pokemon-data', 'pmd-move-data.generated.ts');

const gen = Dex.forGen(9);

// PMD spellings the dex doesn't resolve on its own. Vacuum-Cut and Wide Slash
// are PMD-exclusive moves with no mainline entry — intentionally absent.
const NAME_ALIASES: Record<string, string> = {
    SmellingSalt: 'Smelling Salts',
};

/** Resolve a PMD move name to its canonical @pkmn id, or null if unknown. */
function toId(name: string): string | null {
    const key = name.trim();
    const move = gen.moves.get(NAME_ALIASES[key] ?? key);
    return move?.exists ? move.id : null;
}

interface Row {
    pp?: number;
    accuracy?: number; // 0 = sure hit; omitted otherwise
    description?: string;
}

const raw = readFileSync(RAW, 'utf8');
const lines = raw.split('\n');

// Split the reference at the "Move List by Range" header: before = alphabetical
// (descriptions + stats), after = the compact range tables (complete PP set).
const splitIdx = lines.findIndex(l => l.trim() === 'Move List by Range');

const data: Record<string, Row> = {};
const unmapped: string[] = [];
const ensure = (id: string): Row => (data[id] ??= {});

// ── 1) Range tables → exact PP + sure-hit accuracy for every move ─────────────
for (const line of lines.slice(splitIdx + 1)) {
    // Row shape: "Name    PP    Type    Category    HitRatio    Power"
    const parts = line.trim().split(/\s{2,}|\t/);
    if (parts.length < 6) continue;
    const [name, ppStr, , , hitRatio] = parts;
    const pp = Number(ppStr);
    if (!Number.isInteger(pp) || pp <= 0) continue; // header / non-data lines
    if (name === 'Name') continue;
    const id = toId(name);
    if (!id) {
        unmapped.push(name);
        continue;
    }
    const row = ensure(id);
    row.pp = pp;
    if (/^Always Hit$/i.test(hitRatio)) row.accuracy = 0; // sure hit
}

// ── 2) Alphabetical sections → PMD description paragraphs ─────────────────────
// Each entry ends in a 6-line footer: PP: / Range: / Type: / Category: /
// Hit Ratio: / Power:. The name + description are the lines just above it.
const isSectionHeader = (l: string) =>
    /^[A-Z]$/.test(l.trim()) || /^Alphabetical Move List/i.test(l.trim());

/** Pull {id → description} from a footer-anchored alphabetical move list. */
function extractDescriptions(src: string[], endIdx: number): Map<string, string> {
    const out = new Map<string, string>();
    const end = Math.min(endIdx, src.length);
    let cursor = 0;
    for (let i = 0; i < end; i++) {
        if (
            src[i]?.startsWith('PP:') &&
            src[i + 1]?.startsWith('Range:') &&
            src[i + 2]?.startsWith('Type:') &&
            src[i + 3]?.startsWith('Category:') &&
            src[i + 4]?.startsWith('Hit Ratio:') &&
            src[i + 5]?.startsWith('Power:')
        ) {
            const gap = src.slice(cursor, i).map(l => l.trim()).filter(l => l && !isSectionHeader(l));
            if (gap.length >= 1) {
                const id = toId(gap[0]);
                const description = gap.slice(1).join(' ').replace(/\s+/g, ' ').trim();
                if (id && description) out.set(id, description);
            }
            cursor = i + 6;
            i += 5;
        }
    }
    return out;
}

// The captured paste truncated descriptions mid-alphabet (J–R had PP only).
// docs/faq/movelist.txt is the COMPLETE A–Z list in the same format, so parse
// it too and let it fill the gap; the paste wins where both have a description.
const MOVELIST = join(HERE, '..', 'docs', 'faq', 'movelist.txt');
const descsFromPaste = extractDescriptions(lines, splitIdx);
const descsFromMovelist = extractDescriptions(readFileSync(MOVELIST, 'utf8').split('\n'), Infinity);
for (const [id, desc] of descsFromMovelist) if (!descsFromPaste.has(id)) descsFromPaste.set(id, desc);
for (const [id, desc] of descsFromPaste) ensure(id).description = desc;

// ── 3) Emit ───────────────────────────────────────────────────────────────────
const ids = Object.keys(data).sort();
const body = ids
    .map(id => {
        const r = data[id];
        const fields: string[] = [];
        if (r.pp !== undefined) fields.push(`pmdPp: ${r.pp}`);
        if (r.accuracy !== undefined) fields.push(`pmdAccuracy: ${r.accuracy}`);
        if (r.description) fields.push(`pmdDescription: ${JSON.stringify(r.description)}`);
        return `    ${JSON.stringify(id)}: { ${fields.join(', ')} },`;
    })
    .join('\n');

const withDesc = ids.filter(id => data[id].description).length;
const header = `// GENERATED by scripts/generate-move-data.ts — do not hand-edit.
// Source: scripts/data/pmd-eos-moves.raw.txt (Explorers of Sky move reference).
// ${ids.length} moves: exact PMD PP; sure-hit accuracy; ${withDesc} PMD descriptions
// (the rest fall back to @pkmn shortDesc). Base power intentionally left to @smogon.
import type { PMDMoveData } from './pmd-move-overrides';

export const PMD_MOVE_DATA: Record<string, PMDMoveData> = {
${body}
};
`;

writeFileSync(OUT, header);
console.log(`✓ wrote ${ids.length} moves (${withDesc} with PMD descriptions) → ${OUT}`);
if (unmapped.length) {
    console.log(`⚠ ${unmapped.length} unmapped move names (kept on @pkmn fallback):`, unmapped.join(', '));
}
