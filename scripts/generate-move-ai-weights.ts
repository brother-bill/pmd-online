/**
 * Generates src/app/shared/lib/pokemon-data/pmd-move-ai-weight.generated.ts:
 * Explorers of Sky's per-move AI weight, the move data's `ai_weight` byte
 * that `ChooseAiMove` draws a wild Pokémon's move by (`GetMoveAiWeight`;
 * docs/audit/wild-move-variance.md §2 and §7).
 *
 * Source: the PMD Info Spreadsheet's "[EoX] Move List" tab, column R
 * "Weight", whose header note reads "Weighting is how likely the AI, enemy
 * or ally, is to use a move." It is the spreadsheet pmdsky-debug's
 * `struct move_data` cites for the move data's accuracy bytes
 * (headers/types/common/common.h), and its rows carry each move's EoS move id.
 * A Google Sheet has no commit to pin, so the header of the output records
 * the URL, the day it was read and the SHA-256 of the CSV it was built from;
 * a later run against a changed sheet shows up as a new hash in the diff.
 *
 * Ids and numbers only: the sheet's names are resolved to @pkmn move ids
 * through the dex, and nothing else in a row (descriptions, names) is
 * emitted. Rows that are not a learnable mainline move are left out: the
 * regular attack (it is drawn at `AI_REGULAR_ATTACK_WEIGHTS`, not this
 * byte), the PMD-only moves, the placeholder rows under the sheet's "not
 * legitimate" line, and every row with no Range. Those are the orbs'
 * effects (EoS move ids 356-412) and the charged second halves of Bide,
 * Revenge and Avalanche, which share their move's name. They must not be
 * read, because some carry the name of a later mainline move (Pounce) and
 * the three halves would overwrite their move's own weight.
 *
 * Run (from apps/pmd-online):
 *   node --experimental-strip-types scripts/generate-move-ai-weights.ts
 *   node --experimental-strip-types scripts/generate-move-ai-weights.ts --from <saved.csv> --read-on <YYYY-MM-DD>
 * The first fetches the tab's CSV export; the second rebuilds from a saved
 * copy of it (the hash in the header says which copy).
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Dex } from '@pkmn/dex';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'src', 'app', 'shared', 'lib', 'pokemon-data', 'pmd-move-ai-weight.generated.ts');

const SHEET_ID = '18utO_lCpWQ7iXY9wpbtxXpgmzebEI2IRjADp6IrUKZ0';
const TAB_GID = '329121180';
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/htmlview?gid=${TAB_GID}`;
const CSV_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${TAB_GID}`;

/** The sheet's own spellings the dex does not resolve on its own. */
const NAME_ALIASES: Record<string, string> = {
    'Hi Jump Kick': 'High Jump Kick',
    SmellingSalt: 'Smelling Salts',
};

/** Rows that are not a mainline move: the weight is not a move's, or no @pkmn id exists. */
const NOT_A_MOVE = new Set(['regular attack', 'Nothing']);

const gens = [9, 8, 7, 6, 5, 4, 3].map(n => Dex.forGen(n));

function toId(name: string): string | null {
    const key = NAME_ALIASES[name] ?? name;
    for (const dex of gens) {
        const move = dex.moves.get(key);
        if (move?.exists) return move.id;
    }
    return null;
}

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and newlines. */
function parseCsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i]!;
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') {
                field += '"';
                i++;
            } else if (c === '"') quoted = false;
            else field += c;
        } else if (c === '"') quoted = true;
        else if (c === ',') {
            row.push(field);
            field = '';
        } else if (c === '\n' || c === '\r') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
        } else field += c;
    }
    if (field || row.length) {
        row.push(field);
        rows.push(row);
    }
    return rows;
}

function arg(name: string): string | undefined {
    const at = process.argv.indexOf(name);
    return at >= 0 ? process.argv[at + 1] : undefined;
}

const from = arg('--from');
const csv = from ? readFileSync(from, 'utf8') : await (await fetch(CSV_URL)).text();
const readOn = arg('--read-on') ?? new Date().toISOString().slice(0, 10);
const sha256 = createHash('sha256').update(csv).digest('hex');

const [header, ...rows] = parseCsv(csv);
const col = (name: string): number => {
    const at = header?.indexOf(name) ?? -1;
    if (at < 0) throw new Error(`the tab has no "${name}" column; has its layout changed? (${header?.join(', ')})`);
    return at;
};
const NAME = col('Name');
const WEIGHT = col('Weight');
const RANGE = col('Range');
const EOS_ID = col('ID');
/** The last move of Generation IV (Shadow Force); Explorers of Sky has none after it. */
const LAST_GEN4_MOVE_NUM = 467;

const weights: Record<string, number> = {};
const unmapped: string[] = [];
for (const row of rows) {
    const name = row[NAME]?.trim() ?? '';
    const weight = Number(row[WEIGHT]);
    if (!name || !/^\d+$/.test(row[EOS_ID]?.trim() ?? '') || !Number.isInteger(weight)) continue;
    if (NOT_A_MOVE.has(name) || !row[RANGE]?.trim()) continue;
    const id = toId(name);
    if (!id) {
        unmapped.push(name);
        continue;
    }
    const num = gens[0]!.moves.get(id).num;
    if (num > LAST_GEN4_MOVE_NUM) throw new Error(`${name} resolved to ${id} (#${num}), a move after Generation IV`);
    if (weights[id] !== undefined && weights[id] !== weight) {
        throw new Error(`${name} (${id}) has two weights: ${weights[id]} and ${weight}`);
    }
    weights[id] = weight;
}

const ids = Object.keys(weights).sort();
const body = ids.map(id => `    ${JSON.stringify(id)}: ${weights[id]},`).join('\n');
const out = `// GENERATED by scripts/generate-move-ai-weights.ts — do not hand-edit.
// Explorers of Sky's per-move AI weight (the move data's \`ai_weight\` byte,
// pmdsky-debug \`GetMoveAiWeight\`), keyed by @pkmn move id: ${ids.length} moves.
// Source: the PMD Info Spreadsheet, "[EoX] Move List", column "Weight"
// ${SHEET_URL}
// read ${readOn}, CSV export sha256 ${sha256}
// A move not listed weighs BALANCE.enemyMoveAiWeight.

export const PMD_MOVE_AI_WEIGHT: Readonly<Record<string, number>> = {
${body}
};
`;

writeFileSync(OUT, out);
console.log(`✓ wrote ${ids.length} move weights → ${OUT}`);
if (unmapped.length) {
    console.log(`⚠ ${unmapped.length} sheet rows with no @pkmn move (left out):`, unmapped.join(', '));
}
