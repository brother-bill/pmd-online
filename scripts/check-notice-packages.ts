/**
 * THIRD_PARTY_NOTICES.md against the npm packages the production build ships.
 *
 * Runs after `ng build` in package.json's `build` (the deploy's build),
 * reading esbuild's metafile, `stats.json`, beside `browser/`. It fails when
 * a package ships at the app's first-party boundary (a dependency of the app
 * or of a workspace package it uses, or a peer of one) and the notices'
 * "Libraries the game is built with" table does not name it, or when the
 * table names a package that does not ship. The rules and why are in
 * `src/app/shared/lib/credits/notice-packages.ts`; its spec carries the
 * unit-suite half of the same check, against what is declared.
 *
 * The case it was written for (owner, 2026-11-20): ngx-utils's barrel
 * exports a PostHog service that `import()`s posthog-js. pmd-online never
 * uses the service and it is tree-shaken out, but esbuild still emitted
 * posthog-js as a 332 KB chunk that nothing loads, the deploy published it
 * and `3rdpartylicenses.txt` listed it. angular.json now marks posthog-js
 * external, and this check fails if it, or anything like it, ships again.
 *
 * Usage (from apps/pmd-online/, after `ng build`):
 *   node --experimental-strip-types scripts/check-notice-packages.ts
 *   node --experimental-strip-types scripts/check-notice-packages.ts --dist <dir>
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CREDIT_SOURCE_FILES } from '../src/app/shared/lib/credits/notice-credits.ts';
import {
    auditShippedNotices,
    dependencyBoundary,
    describeNoticeAudit,
    nodeLookup,
    noticePackages,
    shippedPackages,
} from '../src/app/shared/lib/credits/notice-packages.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const distAt = process.argv.indexOf('--dist');
const DIST = distAt > 0 ? resolve(process.argv[distAt + 1]) : join(ROOT, '../../dist/apps/pmd-online');
const STATS = join(DIST, 'stats.json');

const lookup = nodeLookup({ existsSync, readFileSync, realpathSync });

if (!existsSync(STATS)) {
    console.error(`✖ [notice-packages] no ${STATS}: run the production build (pnpm run build) first.`);
    process.exit(1);
}

const named = noticePackages(readFileSync(join(ROOT, CREDIT_SOURCE_FILES.notices), 'utf8'));
const boundary = dependencyBoundary(
    { dir: ROOT, json: JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')), workspace: true },
    lookup,
);
const shipped = shippedPackages(JSON.parse(readFileSync(STATS, 'utf8')));
const problems = describeNoticeAudit(auditShippedNotices(named, boundary, shipped), 'in the production build');

if (problems.length) {
    for (const line of problems) console.error(`✖ [notice-packages] ${line}`);
    process.exit(1);
}
console.log(
    `[notice-packages] THIRD_PARTY_NOTICES.md names the ${named.length} packages the build ships ` +
        `at its boundary (${shipped.length} npm packages in the build).`,
);
