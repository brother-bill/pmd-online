/**
 * Rebuild `src/app/core/services/database/save-schema-history.fixture.ts`:
 * every RxDB schema each save collection has ever shipped, read out of git.
 *
 *   pnpm run generate:save-schema-history
 *
 * Why this exists: RxDB checks a migration only when an EXISTING save opens,
 * which is on a player's machine, after the deploy (2026-09-28: pmdTownRecords
 * v6 shipped without strategy 6 and every returning player's boot died with
 * DM4). `database.migration-round-trip.spec.ts` writes a document with each of
 * these historical schemas into a real RxDB and then opens it with today's
 * `saveCollections()` — what a returning player does — and it needs the
 * schemas as they actually shipped, not as someone remembers them.
 *
 * How: walk every commit that touched `database.schema.ts` (following its
 * one move from shared/ to core/), evaluate that revision with Node's type
 * stripping (the file has no imports, by design), and keep, per collection and
 * version, every DISTINCT schema that version was ever committed with. A
 * version that was edited in place without a bump shows up as two shapes, and
 * both are real saves somebody may be holding.
 *
 * Collections are keyed by their `pmd…Schema` export name, mapped onto the
 * collection name `saveCollections()` registers them under.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const APP_ROOT = new URL('..', import.meta.url).pathname;
const SCHEMA_PATH = 'src/app/core/services/database/database.schema.ts';
const OUT_PATH = join(APP_ROOT, 'src/app/core/services/database/save-schema-history.fixture.ts');

/** Schema export → collection name, as `saveCollections()` registers them. */
const COLLECTION_OF_EXPORT: Record<string, string> = {
    quizAnswerSchema: 'quizAnswers',
    pmdProgressSchema: 'pmdProgress',
    pmdProfileSchema: 'pmdProfile',
    pmdRosterSchema: 'pmdRoster',
    pmdTownRecordsSchema: 'pmdTownRecords',
    pmdBagSchema: 'pmdBag',
    pmdStorageSchema: 'pmdStorage',
    pmdMissionSchema: 'pmdMissions',
    pmdPendingGrantSchema: 'pmdPendingGrants',
    pmdUnlockLedgerSchema: 'pmdUnlockLedger',
    pmdFurnitureTransferSchema: 'pmdFurnitureTransfers',
    pmdHomeSchema: 'pmdHome',
    pmdRunStateSchema: 'pmdRunState',
};

function git(...args: string[]): string {
    return execFileSync('git', args, { cwd: APP_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** Oldest first: `[commit, path-at-that-commit]`. */
function revisions(): [string, string][] {
    // Newest first, reversed below: `--follow` ignores `--reverse`.
    const log = git('log', '--follow', '--name-status', '--format=@%H', '--', SCHEMA_PATH);
    const out: [string, string][] = [];
    let commit = '';
    for (const line of log.split('\n')) {
        if (line.startsWith('@')) {
            commit = line.slice(1);
            continue;
        }
        const columns = line.trim().split('\t');
        // A deletion has no content to read; a rename's LAST column is the
        // path the file had after that commit.
        if (!commit || columns.length < 2 || columns[0] === 'D') continue;
        out.push([commit, columns[columns.length - 1]]);
    }
    return out.reverse();
}

interface Shape {
    schema: Record<string, unknown>;
    /** First commit this exact shape appeared in — the provenance a reader checks. */
    commit: string;
}

async function main(): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), 'pmd-schema-history-'));
    // collection → version → distinct shapes, oldest first
    const history = new Map<string, Map<number, Shape[]>>();
    try {
        for (const [index, [commit, path]] of revisions().entries()) {
            let source: string;
            try {
                source = git('show', `${commit}:${path}`);
            } catch {
                continue; // the deletion side of a move
            }
            const file = join(dir, `rev-${index}.ts`);
            writeFileSync(file, source);
            const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
            for (const [exportName, collection] of Object.entries(COLLECTION_OF_EXPORT)) {
                const schema = mod[exportName] as { version?: number } | undefined;
                if (!schema || typeof schema.version !== 'number') continue;
                const byVersion = history.get(collection) ?? new Map<number, Shape[]>();
                history.set(collection, byVersion);
                const shapes = byVersion.get(schema.version) ?? [];
                byVersion.set(schema.version, shapes);
                const json = JSON.stringify(schema);
                if (!shapes.some(s => JSON.stringify(s.schema) === json)) {
                    shapes.push({ schema: JSON.parse(json) as Record<string, unknown>, commit: commit.slice(0, 8) });
                }
            }
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }

    const lines: string[] = [
        '/* eslint-disable */',
        '// GENERATED by scripts/extract-save-schema-history.ts — do not edit by hand.',
        '// `pnpm run generate:save-schema-history` rebuilds it from git.',
        '//',
        '// Every RxDB schema each save collection has shipped with, keyed by',
        '// collection, then version; a version edited in place without a bump',
        '// carries more than one shape. `commit` is where the shape first appeared.',
        '// TEST-ONLY: read by database.migration-round-trip.spec.ts.',
        '',
        'export interface HistoricalSchema {',
        '    commit: string;',
        '    schema: Record<string, unknown> & {',
        '        version: number;',
        '        primaryKey: string;',
        '        properties: Record<string, unknown>;',
        '    };',
        '}',
        '',
        'export const SAVE_SCHEMA_HISTORY: Record<string, Record<number, HistoricalSchema[]>> = ',
    ];
    const plain: Record<string, Record<number, Shape[]>> = {};
    for (const collection of Object.values(COLLECTION_OF_EXPORT)) {
        const byVersion = history.get(collection);
        if (!byVersion) continue;
        plain[collection] = Object.fromEntries([...byVersion.entries()].sort(([a], [b]) => a - b));
    }
    lines.push(JSON.stringify(plain, null, 4) + ';', '');
    writeFileSync(OUT_PATH, lines.join('\n'));

    for (const [collection, byVersion] of Object.entries(plain)) {
        const summary = Object.entries(byVersion)
            .map(([version, shapes]) => `v${version}${shapes.length > 1 ? `×${shapes.length}` : ''}`)
            .join(' ');
        console.info(`${collection.padEnd(22)} ${summary}`);
    }
}

await main();
