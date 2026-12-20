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
 * And per collection RETIRED from the save (`RETIRED_SAVE_COLLECTIONS` in
 * `database.schema.ts`, doc 74 §4.4), the last committed schema of its export,
 * whole: what a returning player's save still holds when the fold (doc 74 §5)
 * first opens it, which `database.fold-round-trip.spec.ts` builds a pre-merge
 * save from (doc 74 §7.1). While the export still exists that is today's
 * schema; once the switch stops exporting it, git's last copy.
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

/**
 * Schema export → collection name, as `saveCollections()` registers them, and
 * the six retired ones (doc 74), whose exports went with the switch: git's
 * last copy of each is what the retired section records.
 */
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
    pmdLocalSchema: 'pmdLocal',
};

type Schema = { version: number } & Record<string, unknown>;

/** What the script reads of `RETIRED_SAVE_COLLECTIONS`. */
type Retired = { name: string; kind: string };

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
        return (await import(pathToFileURL(file).href)) as Record<string, unknown>;
    };
    const schemaIn = (mod: Record<string, unknown>, exportName: string): Schema | undefined => {
        const schema = mod[exportName] as Schema | undefined;
        return schema && typeof schema.version === 'number' ? schema : undefined;
    };
    // collection → every distinct committed shape, oldest first
    const history = new Map<string, Shape[]>();
    // collection → its schema in the newest commit that exported it
    const lastCommitted = new Map<string, Schema>();
    let today: Record<string, unknown>;
    try {
        for (const [index, [commit, path]] of revisions().entries()) {
            const mod = await load(`rev-${index}`, git('show', `${commit}:${path}`));
            for (const [exportName, collection] of Object.entries(COLLECTION_OF_EXPORT)) {
                const schema = schemaIn(mod, exportName);
                if (!schema) continue;
                const shapes = history.get(collection) ?? [];
                history.set(collection, shapes);
                const json = JSON.stringify(schema);
                if (!shapes.some(s => JSON.stringify(s.schema) === json)) {
                    shapes.push({ schema: JSON.parse(json) as Schema, commit: commit.slice(0, 8) });
                }
                lastCommitted.set(collection, JSON.parse(json) as Schema);
            }
        }
        today = await load('today', readFileSync(join(APP_ROOT, SCHEMA_PATH), 'utf8'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }

    const problems: string[] = [];
    const retired = (today['RETIRED_SAVE_COLLECTIONS'] as Retired[] | undefined) ?? [];
    if (retired.length === 0) problems.push(`RETIRED_SAVE_COLLECTIONS is not exported by ${SCHEMA_PATH}`);
    const isRetired = (collection: string) => retired.some(r => r.name === collection);

    const fixture: Record<string, unknown> = {};
    for (const [exportName, collection] of Object.entries(COLLECTION_OF_EXPORT)) {
        const current = schemaIn(today, exportName);
        if (!current) {
            // A retired collection's export goes with the switch (doc 74 §8);
            // its schema lives on in the retired section below.
            if (!isRetired(collection)) problems.push(`${exportName} is not exported by ${SCHEMA_PATH}`);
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

    // The retired section: the last committed schema of each retired export,
    // whole (doc 74 §7.1). Today's export, while there is one, so an edit to a
    // retired schema that kept its version is refused above like any other.
    const retiredFixture: Record<string, unknown> = {};
    for (const { name, kind } of retired) {
        const exportName = Object.keys(COLLECTION_OF_EXPORT).find(key => COLLECTION_OF_EXPORT[key] === name);
        const schema = exportName ? (schemaIn(today, exportName) ?? lastCommitted.get(name)) : undefined;
        if (!schema) {
            problems.push(`retired ${name} has no schema export in COLLECTION_OF_EXPORT, today or in git`);
            continue;
        }
        const json = JSON.stringify(schema);
        retiredFixture[name] = {
            kind,
            commit: (history.get(name) ?? []).find(s => JSON.stringify(s.schema) === json)?.commit ?? null,
            schema: JSON.parse(json) as Schema,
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
            '/** A collection retired from the save (doc 74 §4.4), as a pre-merge save last stored it. */',
            'export interface RetiredSaveSchemaEntry {',
            "    /** Its `pmdLocal` kind. */",
            '    kind: string;',
            '    /** The first commit that held this exact schema; null if it was never committed. */',
            '    commit: string | null;',
            '    /** The last committed schema of its export, whole. */',
            '    schema: Record<string, unknown> & {',
            '        version: number;',
            '        primaryKey: string;',
            '        properties: Record<string, unknown>;',
            '    };',
            '}',
            '',
            '/** The retired section (doc 74 §7.1): keyed by collection name, in fold order. */',
            `export const RETIRED_SAVE_SCHEMAS: Record<string, RetiredSaveSchemaEntry> = ${JSON.stringify(retiredFixture, null, 4)};`,
            '',
        ].join('\n'),
    );
    for (const [collection, entry] of Object.entries(fixture) as [string, { version: number; previous: { version: number } | null }][]) {
        console.info(`${collection.padEnd(22)} v${entry.version}  previous: ${entry.previous ? `v${entry.previous.version}` : '—'}`);
    }
    for (const [collection, entry] of Object.entries(retiredFixture) as [string, { kind: string; schema: Schema; commit: string | null }][]) {
        console.info(`${collection.padEnd(22)} retired → pmdLocal ${entry.kind}, v${entry.schema.version} (${entry.commit ?? 'uncommitted'})`);
    }
}

await main();
