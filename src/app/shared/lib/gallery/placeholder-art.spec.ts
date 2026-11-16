import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FURNITURE_REGISTRY, isPlaceholderFurniture } from '../../../features/home/config/furniture-registry';
import { SWATCH_LIST } from '../../config/swatch-registry';
import { WARES_ART_CATEGORIES } from '../../../features/town/config/shop.config';
import { SHADOW_SHEET } from '../../../features/home/lib/furniture-draw';
import { homeStyleSheets } from '../../../features/home/config/home-style.config';
import { heroHouseSheets, starterTentSheets } from '../../config/house-registry';
import {
    LEDGER_CATEGORY_ORDER,
    furniturePlaceholderRows,
    groupLedger,
    homeStyleSheetRows,
    ledgerSummary,
    missingSheetRows,
    placeholderGalleryRows,
    recommendedArtSource,
    renderArtLedger,
    sortLedger,
    starterTentSheetRows,
    heroHouseSheetRows,
} from './placeholder-art';
import type { PlaceholderRow } from './placeholder-art';
import OBJECTS_MANIFEST from '../../../../testing/fixtures/objects-manifest.json';

/**
 * The art ledger, held to the registry it claims to count (doc 31 §7, W4).
 *
 * `scripts/audit-placeholder-art.ts` derives its rows by SCANNING the
 * registry source as text — it has to, because the app's extensionless
 * specifiers are unreachable from `node --experimental-strip-types`. That
 * buys independence from the import graph and costs the guarantee that the
 * scan still matches the file: a renamed builder or a reformatted row would
 * make the audit quietly report fewer placeholders than there are, and a
 * report that undercounts is worse than no report.
 *
 * So the audit is RUN here, as the owner runs it, and its row set is diffed
 * against the registry's own. The subprocess is the point: importing the
 * scanner would test a copy of it.
 *
 * `--json` implies neither `--write-doc` nor the CDN sweep, so this touches
 * no files and needs no network.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (
    globalThis as {
        process?: { cwd(): string; execPath: string; env: Record<string, string | undefined> };
    }
).process;

/**
 * The app directory, whichever root vitest was started from. Same two
 * candidates `hub-chatter.spec.ts` tries, for the same reason.
 */
const APP =
    ['.', 'apps/pmd-online']
        .map(rel => join(nodeProcess?.cwd() ?? '', rel))
        .find(dir => existsSync(join(dir, 'scripts/audit-placeholder-art.ts'))) ?? '';

const DOC = 'docs/design/31-decoration-objects.md';
const SECTION_HEADING = '## 7. Art ledger';

interface AuditOutput {
    rows: PlaceholderRow[];
    summary: string;
}

/** Run the audit exactly as `pnpm run audit:placeholders --json` does. */
function runAudit(): { stdout: string; parsed: AuditOutput } {
    const stdout = execFileSync(
        nodeProcess!.execPath,
        [
            '--experimental-strip-types',
            '--no-warnings',
            join(APP, 'scripts/audit-placeholder-art.ts'),
            '--json',
        ],
        { cwd: APP, encoding: 'utf-8' },
    );
    return { stdout, parsed: JSON.parse(stdout) as AuditOutput };
}

/** The ledger as the app computes it, against the frozen `objects/` manifest. */
function registryLedger(): PlaceholderRow[] {
    const live = new Set(
        (OBJECTS_MANIFEST as { sheets: { key: string }[] }).sheets.map(sheet => sheet.key),
    );
    return sortLedger([
        ...furniturePlaceholderRows(
            Object.values(FURNITURE_REGISTRY).map(def => ({
                id: def.id,
                label: def.label,
                category: def.category,
                placeholder: def.placeholder === true,
            })),
        ),
        ...missingSheetRows(
            [
                ...SWATCH_LIST.flatMap(def =>
                    def.art.kind === 'sheet'
                        ? [
                              {
                                  id: def.id,
                                  label: def.themeName,
                                  category:
                                      def.section === 'wall'
                                          ? ('wallpaper' as const)
                                          : ('floor' as const),
                                  sheet: def.art.sheet,
                                  fallback: 'draws its static atlas twin',
                              },
                          ]
                        : [],
                ),
                ...homeStyleSheetRows(homeStyleSheets()),
                ...starterTentSheetRows(starterTentSheets()),
                ...heroHouseSheetRows(heroHouseSheets()),
                {
                    id: SHADOW_SHEET,
                    label: 'Prop drop shadow',
                    category: 'chrome' as const,
                    sheet: SHADOW_SHEET,
                    fallback: 'the fallback ellipse is drawn',
                },
            ],
            live,
        ),
    ]);
}

describe('placeholder-art ledger — the audit counts the registry (doc 31 §7)', () => {
    const audit = runAudit();
    const expected = registryLedger();

    it("the audit's row set is exactly the registry's", () => {
        // Whole rows, not just ids: a scanned category or label that drifts
        // puts the piece on the wrong shelf of the doc table, which is the
        // same silent-undercount failure one group over.
        expect(audit.parsed.rows).toEqual(expected);
    });

    it('every furniture row it reports has no art, and none is missed', () => {
        const reported = audit.parsed.rows
            .filter(row => row.kind === 'furniture')
            .map(row => row.id)
            .sort();
        const registry = Object.values(FURNITURE_REGISTRY)
            .filter(def => def.placeholder)
            .map(def => def.id)
            .sort();
        expect(reported).toEqual(registry);
        // …and the flag the Wares counter's badge reads is the same one.
        for (const id of reported) expect(isPlaceholderFurniture(id)).toBe(true);
        for (const def of Object.values(FURNITURE_REGISTRY)) {
            if (!def.placeholder) expect(isPlaceholderFurniture(def.id)).toBe(false);
        }
    });

    it('a sheet row is named by the app and absent from the manifest', () => {
        const live = new Set(
            (OBJECTS_MANIFEST as { sheets: { key: string }[] }).sheets.map(sheet => sheet.key),
        );
        const sheets = audit.parsed.rows.filter(row => row.kind === 'sheet');
        // The RULE, not the count: when the pipeline exports one of doc 31
        // §2.2's batch-2 strips the row leaves the ledger, which is the whole
        // point of keeping it. (`Shadow_Blob.None` did exactly that on
        // 2026-09-15 — it is in the manifest now, so it is not a row here.)
        for (const row of sheets) {
            const key = row.reason.match(/objects\/(\S+) not in the manifest/)?.[1];
            expect(key, row.id).toBeTruthy();
            expect(live.has(key!), key).toBe(false);
        }
        // Every sheet key the app names is ACCOUNTED FOR — present on the
        // CDN, or a ledger row. Silently neither is the failure this tab and
        // that report exist to make impossible.
        const named = [
            SHADOW_SHEET,
            ...SWATCH_LIST.flatMap(def => (def.art.kind === 'sheet' ? [def.art.sheet] : [])),
            ...homeStyleSheets(),
            ...starterTentSheets(),
            ...heroHouseSheets(),
        ];
        expect(named.length).toBeGreaterThan(1);
        for (const key of named) {
            expect(live.has(key) || sheets.some(row => row.reason.includes(key)), key).toBe(true);
        }
    });

    it('the summary line carries the count', () => {
        expect(audit.parsed.summary).toBe(ledgerSummary(expected));
        expect(audit.parsed.summary).toContain(`${expected.length} rows`);
    });

    /**
     * Determinism, run as the doc-writer runs it. `--write-doc` renders the
     * same `renderArtLedger()` body off the same rows, so two invocations
     * producing identical bytes is what "run it twice, no diff" means — and
     * it can be asserted without letting a spec write into `docs/`.
     */
    it('two runs of the audit produce identical bytes', () => {
        expect(runAudit().stdout).toBe(audit.stdout);
    });

    it('the committed doc §7 table is what the audit would write', () => {
        const doc = readFileSync(join(APP, DOC), 'utf-8');
        const start = doc.indexOf(`\n${SECTION_HEADING}\n`);
        expect(start, `${DOC} has no "${SECTION_HEADING}"`).toBeGreaterThan(-1);
        const body = doc.slice(start + SECTION_HEADING.length + 2);
        const after = body.indexOf('\n## ');
        const section = (after < 0 ? body : body.slice(0, after)).replace(/^\n+/, '');
        expect(section.trimEnd()).toBe(
            renderArtLedger(audit.parsed.rows).trimEnd(),
        );
    });
});

describe('placeholder-art ledger — shape', () => {
    it('groups the way the Wares counter shelves do', () => {
        // The ledger's first ten shelves ARE the counter's ART tabs, in its
        // order (doc 31 §4 D1), so "what is missing from Seating" carries
        // from one surface to the other. `chrome` is the ledger's own — art
        // the renderer wants that no shop sells. The counter's Emotes tab
        // (doc 23 §11.4) is deliberately NOT here: an emote's art is a
        // SpriteCollab animation, a CDN portrait or a glyph, so there is no
        // placeholder for this audit to track.
        expect(LEDGER_CATEGORY_ORDER.slice(0, WARES_ART_CATEGORIES.length)).toEqual(
            WARES_ART_CATEGORIES.map(tab => tab.key),
        );
        expect(LEDGER_CATEGORY_ORDER.slice(WARES_ART_CATEGORIES.length)).toEqual(['chrome']);
        expect(LEDGER_CATEGORY_ORDER).not.toContain('emotes');
    });

    it('every furniture category can be grouped', () => {
        for (const def of Object.values(FURNITURE_REGISTRY)) {
            expect(LEDGER_CATEGORY_ORDER, def.id).toContain(def.category);
        }
    });

    it('sorts by shelf then by id, and groups contiguously', () => {
        const rows = sortLedger(registryLedger());
        const groups = groupLedger(rows);
        expect(groups.flatMap(group => group.rows)).toEqual(rows);
        expect(new Set(groups.map(group => group.category)).size).toBe(groups.length);
        for (const group of groups) {
            expect(group.rows.map(row => row.id)).toEqual([...group.rows.map(row => row.id)].sort());
        }
    });

    it('recommends one of doc 31 §3’s three sources for every row', () => {
        for (const row of registryLedger()) {
            expect(['lift', 'recolour', 'generate'], row.id).toContain(row.source);
            expect(recommendedArtSource(row.kind, row.id, row.category)).toBe(row.source);
        }
    });

    it('renders gallery rows with unique keys and no invented geometry', () => {
        const rows = placeholderGalleryRows(registryLedger());
        expect(new Set(rows.map(row => row.key)).size).toBe(rows.length);
        for (const row of rows) {
            expect(row.kind).toBe('placeholders');
            // There are no frames to report on art nobody has drawn — the
            // one thing this file's header forbids the gallery to invent.
            expect(row.geometry).toBe('no art');
            expect(row.animated).toBe(false);
            expect(row.frameWidth).toBe(0);
            expect(row.frameHeight).toBe(0);
            // The badge, which is also what the filter box searches.
            expect(row.note).toMatch(/ · (lift|recolour|generate)$/);
        }
    });

    it('the rendered table has no timestamp to churn the diff', () => {
        const table = renderArtLedger(registryLedger());
        expect(table).not.toMatch(/\d{4}-\d{2}-\d{2}/);
        expect(renderArtLedger(registryLedger())).toBe(table);
    });
});
