/**
 * Generates `src/app/shared/lib/pokemon-data/egg-moves.generated.ts`, the egg
 * moves each line has (doc 91 §5.1). A row holds two lists: `hatch`, what an
 * Egg can hatch with, and `taught`, the main series' egg moves `hatch` lacks,
 * which only Electivire teaches (owner, 2026-12-25). No move is on both.
 *
 * `hatch` comes from two sources:
 *
 * - `docs/faq/eos-egg-moves.csv` (third-party, not committed; see
 *   docs/faq/README.md): ShinxHijinx's PMD Info Spreadsheet, tab "[EoX]
 *   Eggs/Egg Moves", exported as CSV. Explorers of Sky's own lists, for the
 *   species it has (National Dex 1 to 493). It differs from the mainline
 *   games' list (EoS Pichu can hatch with Volt Tackle), and it leaves out
 *   every species with no egg moves.
 * - `docs/audit/egg-move-list-source.txt` (committed by the owner,
 *   2026-12-14): the owner's "Egg Moves For <species>" list, a mainline-style
 *   list for Gen 1 to 8 with the Alolan forms (361 blocks). Read only for
 *   species newer than EoS (Dex past 493) and regional forms; EoS's list
 *   wins for every species EoS has.
 *
 * `taught` comes from `@pkmn/dex`: every move a base form has as an egg move
 * in any generation the dex carries.
 *
 *   pnpm run generate:egg-moves                write the table
 *   pnpm run generate:egg-moves -- --check     fail when it would change
 *   pnpm run generate:egg-moves -- --mainline  rebuild only `taught`, keeping the
 *                                              committed `hatch` lists: needs no CSV,
 *                                              so it is the one to run after a
 *                                              @pkmn/dex bump (works with --check)
 *
 * Every move name in the two lists is spelled the game's way (@pkmn's: GrassWhistle → Grass
 * Whistle, Faint Attack → Feint Attack, Hi Jump Kick → High Jump Kick), and a
 * name or species that matches nothing fails the run, so a typo in a source
 * never becomes a silent gap. Species are keyed by @pkmn id, as @pkmn's own
 * learnsets are. Whether the engine implements a move is not this table's
 * business: `eggMovesFor` filters at run time, so a move wired later joins
 * the pool with no regeneration.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Dex } from '@pkmn/dex';

import { EGG_MOVE_POOL } from '../src/app/shared/lib/pokemon-data/egg-moves.generated.ts';
import { faqSourcePath } from './faq-source.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
export const GENERATED_PATH = 'src/app/shared/lib/pokemon-data/egg-moves.generated.ts';
export const OWNER_LIST_PATH = 'docs/audit/egg-move-list-source.txt';

/** The last National Dex number Explorers of Sky has (Arceus). */
export const EOS_LAST_DEX = 493;

const gen = Dex.forGen(9);

/** Source spellings @pkmn's own aliases do not cover. */
const MOVE_ALIASES: Readonly<Record<string, string>> = { SmellingSalt: 'Smelling Salts', 'Smelling Salt': 'Smelling Salts' };

/** Regional adjectives a source may put before a species, and @pkmn's forme. */
const REGIONAL: Readonly<Record<string, string>> = {
    Alolan: 'Alola', Galarian: 'Galar', Hisuian: 'Hisui', Paldean: 'Paldea',
};

/** One row of the committed table: what an Egg hatches with, and what is only taught. */
export interface EggMoveLists {
    readonly hatch: readonly string[];
    readonly taught: readonly string[];
}

/** One species' list as a source gives it, before the two are merged. */
export interface EggMoveRow {
    /** @pkmn species id. */
    readonly id: string;
    readonly moves: readonly string[];
}

/**
 * Whether the game's dex carries this move: `pmdExists` in
 * `pmd-generations.ts` keeps real past-generation data (`Past`) and drops
 * the rest of @pkmn's nonstandard rows (Burn Up is `Unobtainable` in Gen 9),
 * so a move it drops could never be taught.
 */
function inGameDex(name: string): boolean {
    return isReal(gen.moves.get(name));
}

/** `pmdExists`' rule for one dex entry. */
function isReal(entry: { readonly exists: boolean; readonly isNonstandard: string | null }): boolean {
    return entry.exists && (entry.isNonstandard === null || entry.isNonstandard === 'Past');
}

/** A source line that names something @pkmn does not know. */
export class EggMoveSourceError extends Error {}

/** A move name in the game's spelling, or a throw naming the source and species. */
export function gameMoveName(raw: string, where: string): string {
    const name = raw.trim();
    const move = gen.moves.get(MOVE_ALIASES[name] ?? name);
    if (!move?.exists) throw new EggMoveSourceError(`${where}: no move named "${name}"`);
    return move.name;
}

/**
 * "Alolan Vulpix", "Vulpix Alolan", "Vulpix (Alolan Form)", "Vulpix-Alola"
 * → @pkmn's species. Spacing and punctuation in a name do not matter
 * (@pkmn compares ids: "Mr Mime", "Farfetchd", "Jangmo O", "Nidoran F").
 */
export function gameSpecies(raw: string, where: string): { id: string; num: number; regional: boolean } {
    let name = raw.trim().replace(/\s+/g, ' ');
    const before = /^(Alolan|Galarian|Hisuian|Paldean) (.+)$/.exec(name);
    const after = /^(.+?) \(?(Alolan|Galarian|Hisuian|Paldean)(?: Form)?\)?$/.exec(name);
    if (before) name = `${before[2]}-${REGIONAL[before[1]!]}`;
    else if (after) name = `${after[1]}-${REGIONAL[after[2]!]}`;
    const species = gen.species.get(name);
    if (!species?.exists) throw new EggMoveSourceError(`${where}: no species named "${raw.trim()}"`);
    const regional = ['Alola', 'Galar', 'Hisui', 'Paldea'].some(region => species.forme.startsWith(region));
    return { id: species.id, num: species.num, regional };
}

/** RFC 4180 CSV: quoted cells may hold commas, doubled quotes and newlines. */
export function parseCsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i]!;
        if (quoted) {
            if (c !== '"') cell += c;
            else if (text[i + 1] === '"') { cell += '"'; i++; }
            else quoted = false;
        } else if (c === '"') quoted = true;
        else if (c === ',') { row.push(cell); cell = ''; }
        else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else if (c !== '\r') cell += c;
    }
    if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
    return rows;
}

/**
 * The EoS tab: a `#, Species, Potential Egg Moves, ...` table under the tab's
 * notes, one row per species, its Dex number zero-padded to three digits.
 * Every row with a three-digit number in its first cell is a species row, and
 * nothing else on the tab has one.
 */
export function parseEosEggMoves(csv: string): EggMoveRow[] {
    const rows: EggMoveRow[] = [];
    for (const cells of parseCsv(csv)) {
        if (!/^\d{3}$/.test(cells[0]?.trim() ?? '')) continue;
        const where = `eos-egg-moves.csv #${cells[0]} ${cells[1]}`;
        const species = gameSpecies(cells[1] ?? '', where);
        if (species.num !== Number(cells[0])) {
            throw new EggMoveSourceError(`${where}: @pkmn files ${species.id} as #${species.num}`);
        }
        const moves = cells.slice(2).map(cell => cell.trim()).filter(Boolean).map(move => gameMoveName(move, where));
        rows.push({ id: species.id, moves });
    }
    if (rows.length === 0) throw new EggMoveSourceError('eos-egg-moves.csv: no species rows (is it the "[EoX] Eggs/Egg Moves" tab?)');
    return rows;
}

/**
 * The owner's list: a heading line `Egg Moves For <species>` and then that
 * species' moves, one per line or several to a line split by commas, up to
 * the next heading. Lines before the first heading are the file's note,
 * and a line of dashes separates blocks; both are skipped. A tab-separated
 * line is a table row whose first cell is the move; a `Move` header row is
 * skipped.
 */
export function parseOwnerEggMoves(text: string): EggMoveRow[] {
    const rows: { id: string; where: string; moves: string[] }[] = [];
    let current: (typeof rows)[number] | null = null;
    for (const [index, raw] of text.split(/\r?\n/).entries()) {
        const line = raw.trim();
        if (!line || /^-+$/.test(line)) continue;
        const heading = /^Egg Moves For (.+?):?$/i.exec(line);
        if (heading) {
            const where = `egg-move-list-source.txt:${index + 1}`;
            current = { id: gameSpecies(heading[1]!, where).id, where, moves: [] };
            rows.push(current);
            continue;
        }
        if (!current) continue;
        const cells = line.includes('\t') ? [line.split('\t')[0]!] : line.split(',');
        for (const cell of cells.map(c => c.trim()).filter(Boolean)) {
            if (/^moves?$/i.test(cell)) continue;
            current.moves.push(gameMoveName(cell, `${current.where} (${current.id})`));
        }
    }
    return rows.map(({ id, moves }) => ({ id, moves }));
}

/**
 * What an Egg hatches with: EoS's list for every species EoS has, the owner's for a
 * species newer than EoS or a regional form. A row from the wrong source is
 * dropped and counted, never merged. Duplicates inside a list keep their
 * first place. A move the game's dex does not carry is left out and listed
 * (`notInGame`, as `species: move`), so the table's header can say so.
 */
export function buildEggMovePool(
    eos: readonly EggMoveRow[],
    owner: readonly EggMoveRow[],
): { pool: Record<string, string[]>; ownerSkipped: string[]; notInGame: string[] } {
    const pool: Record<string, string[]> = {};
    const notInGame: string[] = [];
    const add = (row: EggMoveRow) => {
        const list = (pool[row.id] ??= []);
        for (const move of row.moves) {
            if (!inGameDex(move)) notInGame.push(`${row.id}: ${move}`);
            else if (!list.includes(move)) list.push(move);
        }
    };
    for (const row of eos) add(row);
    const ownerSkipped: string[] = [];
    for (const row of owner) {
        const species = gen.species.get(row.id);
        const regional = ['Alola', 'Galar', 'Hisui', 'Paldea'].some(region => species.forme.startsWith(region));
        if (species.num <= EOS_LAST_DEX && !regional) {
            ownerSkipped.push(row.id);
            continue;
        }
        add(row);
    }
    for (const id of Object.keys(pool)) if (pool[id]!.length === 0) delete pool[id];
    return { pool, ownerSkipped, notInGame };
}

/**
 * The main series' egg moves of every base form, by @pkmn id, sorted by name.
 * A learnset source like `8E` is "an egg move in Gen 8"; any generation
 * counts. Evolved forms are left out: `eggMovesFor` never reads their rows.
 */
export async function mainlineEggMoves(): Promise<Record<string, string[]>> {
    const lists: Record<string, string[]> = {};
    for (const species of gen.species.all()) {
        if (species.num <= 0 || species.prevo || !isReal(species)) continue;
        const learnset = (await gen.learnsets.get(species.id))?.learnset ?? {};
        const moves = Object.entries(learnset)
            .filter(([id, sources]) => sources.some(source => /^\d+E$/.test(source)) && inGameDex(id))
            .map(([id]) => gen.moves.get(id).name)
            .sort((a, b) => a.localeCompare(b, 'en'));
        if (moves.length > 0) lists[species.id] = moves;
    }
    return lists;
}

/** The two halves as one table, a move on both kept only in `hatch`. */
export function withMainline(
    hatch: Readonly<Record<string, readonly string[]>>,
    mainline: Readonly<Record<string, readonly string[]>>,
): Record<string, EggMoveLists> {
    const table: Record<string, EggMoveLists> = {};
    for (const id of new Set([...Object.keys(hatch), ...Object.keys(mainline)])) {
        const hatches = hatch[id] ?? [];
        table[id] = { hatch: hatches, taught: (mainline[id] ?? []).filter(move => !hatches.includes(move)) };
    }
    return table;
}

export function renderEggMovePool(table: Readonly<Record<string, EggMoveLists>>, notInGame: readonly string[] = []): string {
    const ids = Object.keys(table).sort();
    const total = (half: keyof EggMoveLists) => ids.reduce((n, id) => n + table[id]![half].length, 0);
    const hatching = ids.filter(id => table[id]!.hatch.length > 0).length;
    const list = (moves: readonly string[]) => `[${moves.map(move => JSON.stringify(move)).join(', ')}]`;
    const body = ids.map(id => `    ${id}: { hatch: ${list(table[id]!.hatch)}, taught: ${list(table[id]!.taught)} },`).join('\n');
    return `// GENERATED by scripts/generate-egg-move-data.ts (pnpm run generate:egg-moves). Do not hand-edit.
// Doc 91 §5.1. \`hatch\`: what an Egg can hatch with, each list in its source's order.
//   EoS species (Dex 1 to ${EOS_LAST_DEX}): ShinxHijinx's PMD Info Spreadsheet,
//   tab "[EoX] Eggs/Egg Moves" (docs/faq/eos-egg-moves.csv).
//   Newer species and regional forms: the owner's list (${OWNER_LIST_PATH}).
// \`taught\`: the main series' egg moves (@pkmn/dex, every generation) not in \`hatch\`, by name.
// ${ids.length} species: ${hatching} hatch with ${total('hatch')} moves, and ${total('taught')} more are only taught. Keyed by @pkmn
// species id; \`eggMovesFor\` and \`hatchEggMovesFor\` read the row of a line's BASE form
// (\`eggMoveBaseSpecies\`) and filter out moves the engine does not implement.
${notInGame.length ? `${NOT_IN_GAME}${notInGame.join(', ')}.\n` : ''}
export const EGG_MOVE_POOL: Readonly<Record<string, { readonly hatch: readonly string[]; readonly taught: readonly string[] }>> = {
${body}
};
`;
}

const NOT_IN_GAME = "// Left out, not in the game's move data: ";

/** The table from the local sources, and what was left out. */
export async function generate(): Promise<{ text: string; ownerSkipped: string[] }> {
    const eos = parseEosEggMoves(readFileSync(faqSourcePath('eos-egg-moves.csv'), 'utf8'));
    const owner = parseOwnerEggMoves(readFileSync(join(APP, OWNER_LIST_PATH), 'utf8'));
    const { pool, ownerSkipped, notInGame } = buildEggMovePool(eos, owner);
    return { text: renderEggMovePool(withMainline(pool, await mainlineEggMoves()), notInGame), ownerSkipped };
}

/** The table with today's dex and the committed `hatch` lists: no local source needed. */
export async function generateMainline(): Promise<string> {
    const committed = readFileSync(join(APP, GENERATED_PATH), 'utf8');
    const left = committed.split('\n').find(line => line.startsWith(NOT_IN_GAME));
    const notInGame = left ? left.slice(NOT_IN_GAME.length).replace(/\.$/, '').split(', ') : [];
    const hatch = Object.fromEntries(
        Object.entries(EGG_MOVE_POOL).filter(([, row]) => row.hatch.length > 0).map(([id, row]) => [id, row.hatch]),
    );
    return renderEggMovePool(withMainline(hatch, await mainlineEggMoves()), notInGame);
}

async function main(args: readonly string[]): Promise<number> {
    const { text, ownerSkipped } = args.includes('--mainline')
        ? { text: await generateMainline(), ownerSkipped: [] }
        : await generate();
    const out = join(APP, GENERATED_PATH);
    if (args.includes('--check')) {
        const current = existsSync(out) ? readFileSync(out, 'utf8') : '';
        if (current === text) return 0;
        console.error(`${GENERATED_PATH} is stale: run pnpm run generate:egg-moves`);
        return 1;
    }
    writeFileSync(out, text);
    console.log(`✓ wrote ${GENERATED_PATH}`);
    if (ownerSkipped.length) {
        console.log(`  ${ownerSkipped.length} owner-list species EoS has, read from EoS's list instead`);
    }
    return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    process.exitCode = await main(process.argv.slice(2));
}
