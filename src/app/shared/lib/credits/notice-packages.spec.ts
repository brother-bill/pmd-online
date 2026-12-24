import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CREDITS } from './credits.generated';
import { CREDIT_SOURCE_FILES, plainText } from './notice-credits';
import {
    NOTICE_LIBRARIES_HEADING,
    NOTICE_VERSION_COLUMN,
    auditNoticePackages,
    auditShippedNotices,
    dependencyBoundary,
    describeNoticeAudit,
    nodeLookup,
    noticePackages,
    noticeVersion,
    noticeVersionCell,
    packageMatches,
    shippedPackages,
    withNoticeVersions,
    type InstalledPackage,
    type PackageLookup,
} from './notice-packages';

const lookup = nodeLookup({ existsSync, readFileSync, realpathSync });

const app: InstalledPackage = {
    dir: resolve('.'),
    json: JSON.parse(readFileSync('package.json', 'utf8')),
    workspace: true,
};
const appScripts = (app.json as { scripts?: Record<string, string> }).scripts ?? {};
const noticesText = readFileSync(CREDIT_SOURCE_FILES.notices, 'utf8');
const named = noticePackages(noticesText);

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

    it('states the version of each library that is installed (the lockfile pins it)', () => {
        // Audit §5: Trystero was listed at 0.25 a month after the app moved
        // to ^0.26. The column is written by generate:notice-versions now.
        const { drift } = withNoticeVersions(noticesText, dependencyBoundary(app, lookup));
        expect(
            drift.map(({ names, stated, installed }) => `${names.join(', ')}: ${stated} → ${installed}`),
            'run pnpm run generate:notice-versions, re-read those licenses, then pnpm run generate:credits',
        ).toEqual([]);
        expect(appScripts['generate:notice-versions']).toContain('scripts/generate-notice-versions.ts');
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
        expect(appScripts['build']).toContain('scripts/check-notice-packages.ts');
    });
});

const IN_REPOSITORY_HEADING = 'Third-party material in this repository';

/** The second column of the notices' in-repository table: every path it backticks. */
function inRepositoryPaths(markdown: string): string[] {
    const rows: string[] = [];
    let inside = false;
    for (const raw of markdown.split('\n')) {
        const line = raw.trim();
        const title = /^#{1,6}\s+(.*)$/.exec(line);
        if (title) inside = title[1].trim() === IN_REPOSITORY_HEADING;
        else if (inside && line.startsWith('|')) rows.push(line);
    }
    return rows.slice(2).flatMap(row => [...(row.split('|')[2] ?? '').matchAll(/`([^`]+)`/g)].map(([, path]) => path));
}

describe('THIRD_PARTY_NOTICES.md against what this repository holds', () => {
    // Audit §5: the notices said the third-party art was "not in this
    // repository" while hundreds of its PNGs were. The section that lists
    // what IS here has to change when a file goes, so a path it names that
    // no longer exists fails.
    const paths = inRepositoryPaths(noticesText);

    it('lists the third-party files committed here, the tab icon and the Twitch mark among them', () => {
        expect(paths).toContain('public/twitch-glitch-white.svg');
        expect(paths).toContain('public/favicon.ico');
        expect(paths.length).toBeGreaterThan(8);
    });

    it.each(paths)('%s exists (drop or reword its row when it is removed)', path => {
        if (!path.includes('*')) {
            expect(existsSync(path)).toBe(true);
            return;
        }
        const pattern = new RegExp(`^${path.split('/').pop()!.replace(/[.]/g, '\\.').replace(/\*/g, '[^/]*')}$`);
        expect(readdirSync(dirname(path)).some(file => pattern.test(file))).toBe(true);
    });
});

describe('noticeVersion', () => {
    it('keeps the part a caret range fixes', () => {
        expect(noticeVersion('21.2.25')).toBe('21');
        expect(noticeVersion('4.2.1')).toBe('4');
        expect(noticeVersion('0.26.0')).toBe('0.26');
        expect(noticeVersion('0.185.1')).toBe('0.185');
        expect(noticeVersion('0.0.3')).toBe('0.0.3');
        expect(noticeVersion('5.0.0-rc.1')).toBe('5');
    });
});

describe('withNoticeVersions', () => {
    const boundary = {
        declared: ['@scope/a', '@scope/b', 'lone'],
        peers: [],
        versions: { '@scope/a': ['21.2.25'], '@scope/b': ['21.2.14', '22.0.0'], lone: ['0.26.0'] },
    };
    const notices = (rows: string[]): string =>
        [
            `## ${NOTICE_LIBRARIES_HEADING}`,
            '',
            `| Package | ${NOTICE_VERSION_COLUMN} | License |`,
            '|---|---|---|',
            ...rows,
            '',
            '## Data',
            '',
            '| Source | Version | Terms |',
            '|---|---|---|',
            '| `lone` | 9 | y |',
        ].join('\n');

    it('rewrites a stale cell, keeps a current one and leaves rows without a package alone', () => {
        const { markdown, drift } = withNoticeVersions(
            notices(['| Lone (`lone`) | 0.25 | MIT |', '| A (`@scope/a`) | 21 | MIT |', '| Draco, in `examples/jsm/` | the copy in three.js | Apache-2.0 |']),
            boundary,
        );
        expect(drift).toEqual([{ names: ['lone'], stated: '0.25', installed: '0.26' }]);
        expect(markdown).toBe(
            notices(['| Lone (`lone`) | 0.26 | MIT |', '| A (`@scope/a`) | 21 | MIT |', '| Draco, in `examples/jsm/` | the copy in three.js | Apache-2.0 |']),
        );
    });

    it('states every major a scope glob covers', () => {
        expect(noticeVersionCell(['@scope/*'], boundary)).toBe('21, 22');
    });

    it('refuses a table without the column, and a name with nothing installed', () => {
        expect(() => withNoticeVersions(`## ${NOTICE_LIBRARIES_HEADING}\n\n| Package | License |\n|---|---|\n`, boundary)).toThrow(
            NOTICE_VERSION_COLUMN,
        );
        expect(() => noticeVersionCell(['absent'], boundary)).toThrow('absent');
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
        rxdb: { dir: '/nm/rxdb', workspace: false, json: { version: '16.21.1', dependencies: { dexie: '^4' } } },
        rxjs: { dir: '/nm/rxjs', workspace: false, json: { version: '7.8.2' } },
        zod: { dir: '/nm/zod', workspace: false, json: { version: '4.6.7' } },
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
            versions: { rxdb: ['16.21.1'], rxjs: ['7.8.2'], zod: ['4.6.7'] },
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

    it('counts a package that only re-exports another as shipped when that one is, and asks for its name', () => {
        const through = { rxdb: '@rxdb/core' };
        expect(auditShippedNotices(['rxdb'], boundary, ['@rxdb/core'], through)).toEqual({ unlisted: [], stale: [] });
        expect(auditShippedNotices([], boundary, ['@rxdb/core'], through)).toEqual({ unlisted: ['rxdb'], stale: [] });
        expect(auditShippedNotices(['rxdb'], boundary, ['dexie'], through)).toEqual({ unlisted: [], stale: ['rxdb'] });
    });
});
