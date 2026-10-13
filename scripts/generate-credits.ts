/**
 * Credits generator (Settings → Credits).
 *
 * Reads THIRD_PARTY_NOTICES.md and the per-file credit records in
 * public/asset-attribution/ through `buildCredits`, and writes the result to
 * `src/app/shared/lib/credits/credits.generated.ts`, which the Credits dialog
 * renders. Generated rather than fetched: the SpriteCollab record is 4.8 MB,
 * and the screen needs the 2 KB of artist names inside it. The notices are
 * not served at all.
 *
 * `notice-credits.spec.ts` runs the same function over the same files and
 * fails when the generated file is stale, so an edit to the notices or a new
 * attribution record fails the unit suite until this is re-run.
 *
 * Run:   pnpm run generate:credits
 * Check: pnpm run validate:credits   (exits 1 on drift)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CREDIT_SOURCE_FILES, buildCredits } from '../src/app/shared/lib/credits/notice-credits.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = join(ROOT, 'src/app/shared/lib/credits/credits.generated.ts');

const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');

const credits = buildCredits({
    notices: read(CREDIT_SOURCE_FILES.notices),
    spriteCollab: JSON.parse(read(CREDIT_SOURCE_FILES.spriteCollab)),
    spriteBytes: JSON.parse(read(CREDIT_SOURCE_FILES.spriteBytes)),
    fileCredits: CREDIT_SOURCE_FILES.fileCredits.map(path => JSON.parse(read(path))),
});

if (!credits.notices.length || !credits.spriteArtists.names.length) {
    console.error('✖ the notices or the sprite record parsed empty; refusing to write empty credits.');
    process.exit(1);
}

const content = `// GENERATED FILE — DO NOT EDIT BY HAND.
//
// Source: THIRD_PARTY_NOTICES.md and public/asset-attribution/{spritecollab,spritecollab-bytes,audio,manual}.json,
// through \`buildCredits\` (notice-credits.ts). Regenerate with \`pnpm run generate:credits\`;
// \`notice-credits.spec.ts\` fails when this file and its sources disagree.

import type { CreditsData } from './notice-credits';

export const CREDITS: CreditsData = ${JSON.stringify(credits, null, 4)};
`;

if (process.argv.includes('--check')) {
    let current = '';
    try {
        current = readFileSync(TARGET, 'utf8');
    } catch {
        // Missing counts as stale.
    }
    if (current !== content) {
        console.error('✖ credits.generated.ts is stale — run `pnpm run generate:credits`.');
        process.exit(1);
    }
    console.log('✓ credits.generated.ts is up to date.');
} else {
    writeFileSync(TARGET, content);
    console.log(
        `✓ wrote ${credits.notices.length} notice sections, ` +
            `${credits.spriteArtists.names.length} sprite artists, ` +
            `${credits.assetRoles.length} file-credit roles.`,
    );
}
