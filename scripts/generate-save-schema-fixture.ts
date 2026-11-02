/**
 * Rebuild `src/app/core/services/database/save-schema.fixture.ts` — what the
 * save-migration spec needs to test the LATEST migration of every save
 * collection, and nothing more.
 *
 *   pnpm run generate:save-schema-fixture
 *
 * Run it whenever `database.schema.ts` changes; the spec fails until you do.
 *
 * Per collection it records:
 * - today's version and `schemaFingerprint`, so the spec can tell the
 *   fixture has gone stale;
 * - the PREVIOUS version's schema, as last committed (from git) — the save a
 *   returning player is holding the day this version ships.
 *   `database.migration-round-trip.spec.ts` writes a document with it and
 *   opens it with today's `saveCollections()`.
 *
 * So bumping a version and regenerating puts the new migration under test
 * with no further work, and the fixture stays one schema per collection
 * rather than a museum of every one ever shipped (owner 2026-09-28: there are
 * no real users yet; guard the latest and future migrations, not all history).
 *
 * It also REFUSES, and writes nothing, when today's schema differs from the
 * committed one at the same version, or git holds two shapes of today's
 * version. RxDB hashes the whole schema (descriptions included) and a stored
 * hash that differs at the same version fails that save's open with DB6 — a
 * schema edit without a version bump breaks every existing save.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { schemaFingerprint } from '../src/app/core/services/database/schema-fingerprint.ts';

const APP_ROOT = new URL('..', import.meta.url).pathname;
const SCHEMA_PATH = 'src/app/core/services/database/database.schema.ts';
const OUT_PATH = join(APP_ROOT, 'src/app/core/services/database/save-schema.fixture.ts');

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
    pmdTradeSchema: 'pmdTrades',
    pmdInstallSchema: 'pmdInstall',
    pmdHomeSchema: 'pmdHome',
    pmdRunStateSchema: 'pmdRunState',
};

type Schema = { version: number } & Record<string, unknown>;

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

/** Descriptions are prose; the previous schema is kept for its shape. */
function withoutDescriptions(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(withoutDescriptions);
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(
        Object.entries(value)
            .filter(([key]) => key !== 'description')
            .map(([key, inner]) => [key, withoutDescriptions(inner)]),
    );
}

interface Shape {
    schema: Schema;
    commit: string;
}

async function main(): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), 'pmd-save-schemas-'));
    const load = async (label: string, source: string) => {
        const file = join(dir, `${label}.ts`);
        writeFileSync(file, source);
        return (await import(pathToFileURL(file).href)) as Record<string, Schema | undefined>;
    };
    // collection → every distinct committed shape, oldest first
    const history = new Map<string, Shape[]>();
    let today: Record<string, Schema | undefined>;
    try {
        for (const [index, [commit, path]] of revisions().entries()) {
            const mod = await load(`rev-${index}`, git('show', `${commit}:${path}`));
            for (const [exportName, collection] of Object.entries(COLLECTION_OF_EXPORT)) {
                const schema = mod[exportName];
                if (!schema || typeof schema.version !== 'number') continue;
                const shapes = history.get(collection) ?? [];
                history.set(collection, shapes);
                const json = JSON.stringify(schema);
                if (!shapes.some(s => JSON.stringify(s.schema) === json)) {
                    shapes.push({ schema: JSON.parse(json) as Schema, commit: commit.slice(0, 8) });
                }
            }
        }
        today = await load('today', readFileSync(join(APP_ROOT, SCHEMA_PATH), 'utf8'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }

    const problems: string[] = [];
    const fixture: Record<string, unknown> = {};
    for (const [exportName, collection] of Object.entries(COLLECTION_OF_EXPORT)) {
        const current = today[exportName];
        if (!current) {
            problems.push(`${exportName} is not exported by ${SCHEMA_PATH}`);
            continue;
        }
        const shapes = history.get(collection) ?? [];
        const atToday = shapes.filter(s => s.schema.version === current.version);
        const json = JSON.stringify(current);
        if (atToday.length > 1) {
            problems.push(
                `${collection} v${current.version} was committed in ${atToday.length} different shapes ` +
                    `(${atToday.map(s => s.commit).join(', ')}) — a save written by the first cannot open with the last (DB6). Bump the version.`,
            );
        } else if (atToday.length === 1 && JSON.stringify(atToday[0].schema) !== json) {
            problems.push(
                `${collection} changed without a version bump (committed v${current.version} is ${atToday[0].commit}) — ` +
                    'every existing save would fail to open with DB6. Bump the version and add its strategy.',
            );
        }
        const below = shapes.filter(s => s.schema.version < current.version);
        const top = Math.max(...below.map(s => s.schema.version));
        const previous = below.filter(s => s.schema.version === top).at(-1);
        fixture[collection] = {
            version: current.version,
            fingerprint: schemaFingerprint(current),
            previous: previous
                ? { version: previous.schema.version, commit: previous.commit, schema: withoutDescriptions(previous.schema) }
                : null,
        };
    }

    if (problems.length > 0) {
        for (const problem of problems) console.error(`✗ ${problem}`);
        console.error(`\n${OUT_PATH} was NOT written.`);
        process.exit(1);
    }

    writeFileSync(
        OUT_PATH,
        [
            '// GENERATED by scripts/generate-save-schema-fixture.ts — do not edit by hand.',
            '// `pnpm run generate:save-schema-fixture` rebuilds it; see the script for why.',
            '// TEST-ONLY: read by the save-migration specs.',
            '',
            'export interface SaveSchemaFixtureEntry {',
            "    /** Today's version, when this was generated. */",
            '    version: number;',
            "    /** `schemaFingerprint` of today's schema, when this was generated. */",
            '    fingerprint: string;',
            '    /** The last committed schema below today\'s version (descriptions dropped); null if none. */',
            '    previous: {',
            '        version: number;',
            '        commit: string;',
            '        schema: Record<string, unknown> & {',
            '            version: number;',
            '            primaryKey: string;',
            '            properties: Record<string, unknown>;',
            '        };',
            '    } | null;',
            '}',
            '',
            `export const SAVE_SCHEMA_FIXTURE: Record<string, SaveSchemaFixtureEntry> = ${JSON.stringify(fixture, null, 4)};`,
            '',
        ].join('\n'),
    );
    for (const [collection, entry] of Object.entries(fixture) as [string, { version: number; previous: { version: number } | null }][]) {
        console.info(`${collection.padEnd(22)} v${entry.version}  previous: ${entry.previous ? `v${entry.previous.version}` : '—'}`);
    }
}

await main();
