// Holds a BUILT index.html to scripts/seo-head.mjs's rules: title and
// description lengths, canonical, the Open Graph and Twitter cards, the one
// JSON-LD block, one h1, the static block before app-root, and data-nosnippet
// on the splash and the slow-boot notice.
//
//   node scripts/check-seo-head.mjs                 # the production build
//   node scripts/check-seo-head.mjs --dist <dir>    # another build (dist/apps/pmd-online-e2e, …)
//
// `pnpm run build` runs it after ng build, so a head that lost a tag fails the
// deploy's build rather than a link preview. Tests: scripts/seo-head.test.mjs.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { JSDOM } from 'jsdom';

import { readSeoFacts, seoProblems } from './seo-head.mjs';

export const DIST = fileURLToPath(new URL('../dist/apps/pmd-online/', import.meta.url));

/**
 * The problems in one HTML text (jsdom, scripts off: the page as a crawler
 * reads it). Style sheets carry no facts, and jsdom's CSS matcher logs
 * "[csstree-match] BREAK" over the splash's, so they are dropped first.
 */
export function checkHtml(html) {
    const withoutStyles = html.replace(/<style\b[\s\S]*?<\/style>/gi, '');
    return seoProblems(readSeoFacts(new JSDOM(withoutStyles).window.document));
}

export function main(argv, { out = process.stdout, err = process.stderr } = {}) {
    let dist = DIST;
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--dist' && argv[i + 1]) dist = argv[++i];
        else {
            err.write(`[seo-head] Unknown argument ${argv[i]}. Usage: node scripts/check-seo-head.mjs [--dist <dir>]\n`);
            return 2;
        }
    }
    const index = join(dist, 'browser', 'index.html');
    if (!existsSync(index)) {
        err.write(`[seo-head] No build at ${index}. Run ng build first.\n`);
        return 1;
    }
    const problems = checkHtml(readFileSync(index, 'utf8'));
    if (problems.length) {
        err.write(`[seo-head] ${index} fails ${problems.length} rule(s):\n${problems.map(p => `  - ${p}`).join('\n')}\n`);
        return 1;
    }
    out.write(`[seo-head] ${index}: title, description, canonical, cards, JSON-LD, h1, static block and boot overlays' data-nosnippet OK\n`);
    return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    process.exitCode = main(process.argv.slice(2));
}
