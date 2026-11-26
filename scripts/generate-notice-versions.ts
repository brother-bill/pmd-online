/**
 * THIRD_PARTY_NOTICES.md's library versions, from what is installed.
 *
 * Rewrites the Version column of the notices' "Libraries the game is built
 * with" table through `withNoticeVersions` (notice-packages.ts): each row
 * gets the installed version of every package it names, as the part a caret
 * range keeps fixed (`21`, `0.26`). pnpm installs exactly what the lockfile
 * pins, so this is the lockfile's answer. `notice-packages.spec.ts` runs the
 * same function and fails when the column has drifted, so a major bump fails
 * the unit suite until this is re-run (and the license re-read).
 *
 * Run (from apps/pmd-online/):   pnpm run generate:notice-versions
 * Check:                         pnpm run generate:notice-versions -- --check
 * Then:                          pnpm run generate:credits (the Credits screen shows the column)
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CREDIT_SOURCE_FILES } from '../src/app/shared/lib/credits/notice-credits.ts';
import { dependencyBoundary, nodeLookup, withNoticeVersions } from '../src/app/shared/lib/credits/notice-packages.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NOTICES = join(ROOT, CREDIT_SOURCE_FILES.notices);

const boundary = dependencyBoundary(
    { dir: ROOT, json: JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')), workspace: true },
    nodeLookup({ existsSync, readFileSync, realpathSync }),
);
const { markdown, drift } = withNoticeVersions(readFileSync(NOTICES, 'utf8'), boundary);

for (const { names, stated, installed } of drift) {
    console.log(`  ${names.join(', ')}: ${stated || '(empty)'} → ${installed}`);
}
if (process.argv.includes('--check')) {
    if (drift.length) {
        console.error('✖ THIRD_PARTY_NOTICES.md states stale versions: run pnpm run generate:notice-versions, then pnpm run generate:credits.');
        process.exit(1);
    }
    console.log('✓ THIRD_PARTY_NOTICES.md states the installed versions.');
} else if (drift.length) {
    writeFileSync(NOTICES, markdown);
    console.log(`✓ rewrote ${drift.length} version(s). Re-read those licenses, then run pnpm run generate:credits.`);
} else {
    console.log('✓ THIRD_PARTY_NOTICES.md already states the installed versions.');
}
