import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CREDITS } from './credits.generated';
import { CREDIT_SOURCE_FILES, plainText } from './notice-credits';
import {
    NOTICE_LIBRARIES_HEADING,
    auditNoticePackages,
    auditShippedNotices,
    dependencyBoundary,
    describeNoticeAudit,
    nodeLookup,
    noticePackages,
    packageMatches,
    shippedPackages,
    type InstalledPackage,
    type PackageLookup,
} from './notice-packages';

const lookup = nodeLookup({ existsSync, readFileSync, realpathSync });

const app: InstalledPackage = {
    dir: resolve('.'),
    json: JSON.parse(readFileSync('package.json', 'utf8')),
    workspace: true,
};
const named = noticePackages(readFileSync(CREDIT_SOURCE_FILES.notices, 'utf8'));

describe('THIRD_PARTY_NOTICES.md against what the app depends on', () => {
    it('names every package the app and its workspace packages declare, and nothing else', () => {
        // The build has its own check against what actually SHIPS
        // (scripts/check-notice-packages.ts, in `pnpm run build`); this one
        // needs no build, so it gates every deploy's unit job.
        const { declared } = dependencyBoundary(app, lookup);
        expect(declared).toContain('phaser');
        expect(declared, 'zod reaches the app through @singularity/pmd-contracts').toContain('zod');
        const audit = auditNoticePackages(named, declared, declared);
        expect(describeNoticeAudit(audit, 'a dependency of pmd-online or its workspace packages')).toEqual([]);
    });

    it('lists no PostHog: pmd-online ships no product analytics (owner, 2026-11-20)', () => {
        expect(Object.keys(app.json.dependencies ?? {})).not.toContain('posthog-js');
        expect(named.filter(name => name.includes('posthog'))).toEqual([]);
    });

    it('keeps posthog-js out of the build: ngx-utils peers on it and esbuild emits a chunk for its import()', () => {
        // The PostHog service in the ngx-utils barrel is tree-shaken out, but
        // esbuild still wrote posthog-js as a 332 KB chunk nothing loads
        // (measured 2026-11-20). External, it is never parsed.
        const angular = JSON.parse(readFileSync('angular.json', 'utf8'));
        const build = angular.projects['pmd-online'].architect.build.options;
        expect(build.externalDependencies).toContain('posthog-js');
    });

    it('carries each named package onto the Credits screen', () => {
        const libraries = CREDITS.notices.find(section => section.heading === NOTICE_LIBRARIES_HEADING);
        const works = (libraries?.blocks ?? []).flatMap(block =>
            block.kind === 'entries' ? block.entries.map(entry => plainText(entry.work)) : [],
        );
        expect(works.length).toBeGreaterThan(5);
        for (const name of named) {
            expect(
                works.some(work => work.includes(name)),
                `${name} is in the notices but not in credits.generated.ts: run pnpm run generate:credits`,
            ).toBe(true);
        }
    });

    it('is run by the production build against the shipped bundle', () => {
        const { scripts } = app.json as { scripts?: Record<string, string> };
        expect(scripts?.['build']).toContain('scripts/check-notice-packages.ts');
    });
});

describe('noticePackages', () => {
    const notices = (rows: string[]): string =>
        [
            '# Notices',
            '',
            `## ${NOTICE_LIBRARIES_HEADING}`,
            '',
            '| Package | License | Source |',
            '|---|---|---|',
            ...rows,
            '',
            '## Data',
            '',
            '| Source | What | Terms |',
            '|---|---|---|',
            '| `not-a-library` | x | y |',
        ].join('\n');

    it('reads backticked names and scope globs from the first column only', () => {
        expect(
            noticePackages(
                notices([
                    '| Angular (`@angular/*`, incl. CDK) 21 | MIT | `mit-in-another-column` |',
                    '| Phaser (`phaser`) 4.2.1 | MIT | https://x.test |',
                    '| Draco, shipped in `examples/jsm/libs/draco/gltf/`, served at `/draco/` | Apache-2.0 | — |',
                    '| `@pkmn/data`, `@pkmn/dex` 0.10 | MIT | — |',
                ]),
            ),
        ).toEqual(['@angular/*', 'phaser', '@pkmn/data', '@pkmn/dex']);
    });

    it('refuses notices without the table, rather than passing on an empty list', () => {
        expect(() => noticePackages('# Notices\n\nNo table.')).toThrow(NOTICE_LIBRARIES_HEADING);
    });
});

describe('packageMatches', () => {
    it('matches a name exactly, or a scope glob by prefix', () => {
        expect(packageMatches('@angular/*', '@angular/core')).toBe(true);
        expect(packageMatches('@angular/*', '@angular-eslint/x')).toBe(false);
        expect(packageMatches('rxjs', 'rxjs')).toBe(true);
        expect(packageMatches('rxjs', 'rxdb')).toBe(false);
    });
});

/** A fake install: the app, two workspace libraries, third-party packages. */
function fakeInstall(): { app: InstalledPackage; lookup: PackageLookup } {
    const packages: Record<string, InstalledPackage> = {
        '@w/utils': {
            dir: '/libs/utils',
            workspace: true,
            json: { peerDependencies: { '@w/contracts': '*', analytics: '^1', rxjs: '^7' } },
        },
        '@w/contracts': { dir: '/libs/contracts', workspace: true, json: { dependencies: { zod: '^4' } } },
        rxdb: { dir: '/nm/rxdb', workspace: false, json: { dependencies: { dexie: '^4' } } },
        rxjs: { dir: '/nm/rxjs', workspace: false, json: {} },
        zod: { dir: '/nm/zod', workspace: false, json: {} },
        analytics: { dir: '/nm/analytics', workspace: false, json: {} },
        dexie: { dir: '/nm/dexie', workspace: false, json: {} },
    };
    return {
        app: {
            dir: '/app',
            workspace: true,
            json: { dependencies: { '@w/utils': 'workspace:*', rxdb: '^16', rxjs: '^7' } },
        },
        lookup: name => packages[name],
    };
}

describe('dependencyBoundary', () => {
    it("walks workspace packages' dependencies and peers, and stops at third-party ones", () => {
        const { app: fakeApp, lookup: fakeLookup } = fakeInstall();
        expect(dependencyBoundary(fakeApp, fakeLookup)).toEqual({
            // dexie is RxDB's own dependency; rxjs is a peer the app declares itself.
            declared: ['rxdb', 'rxjs', 'zod'],
            peers: ['analytics'],
        });
    });
});

describe('shippedPackages', () => {
    it('names the packages in output files, re-export-only modules and orphan chunks included', () => {
        expect(
            shippedPackages({
                outputs: {
                    'main.js': {
                        inputs: {
                            'src/main.ts': { bytesInOutput: 10 },
                            '../../node_modules/.pnpm/@angular+core@21/node_modules/@angular/core/fesm.mjs': {},
                            '../../node_modules/.pnpm/trystero@0.26/node_modules/trystero/dist/index.mjs': {
                                bytesInOutput: 0,
                            },
                            '../../libs/utils/src/index.ts': {},
                        },
                    },
                    'chunk-ORPHAN.js': {
                        inputs: { '../../node_modules/.pnpm/analytics@1/node_modules/analytics/module.mjs': {} },
                    },
                    'chunk-ORPHAN.js.map': {},
                },
            }),
        ).toEqual(['@angular/core', 'analytics', 'trystero']);
    });
});

describe('auditShippedNotices', () => {
    const { app: fakeApp, lookup: fakeLookup } = fakeInstall();
    const boundary = dependencyBoundary(fakeApp, fakeLookup);

    it('fails a workspace peer that ships unnamed: posthog-js through ngx-utils', () => {
        const audit = auditShippedNotices(['rxdb', 'rxjs', 'zod'], boundary, ['analytics', 'dexie', 'rxdb', 'rxjs', 'zod']);
        expect(audit).toEqual({ unlisted: ['analytics'], stale: [] });
        expect(describeNoticeAudit(audit, 'in the build')[0]).toMatch(/^analytics is in the build but/);
    });

    it('fails a named package that does not ship, and leaves third-party dependencies to their owner', () => {
        expect(auditShippedNotices(['rxdb', 'rxjs', 'zod', 'analytics'], boundary, ['dexie', 'rxdb', 'rxjs', 'zod'])).toEqual({
            unlisted: [],
            stale: ['analytics'],
        });
    });

    it('requires only what ships of what is declared', () => {
        expect(auditShippedNotices(['rxdb'], boundary, ['rxdb'])).toEqual({ unlisted: [], stale: [] });
    });
});
