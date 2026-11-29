/**
 * The SEO head rules (scripts/seo-head.mjs) against index.html, any build on
 * disk, and pages broken one rule at a time; the public crawler files; and
 * the wiring that makes the production build check its own index.html.
 * Run with node --test scripts/seo-head.test.mjs (also `test:seo-head`, part
 * of `pnpm run test`).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';

import { checkHtml, main } from './check-seo-head.mjs';
import { SEO_LIMITS, SITE_URL } from './seo-head.mjs';
import { chainedScripts } from './run-scripts.mjs';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = path => readFileSync(join(APP_ROOT, path), 'utf8');
const SOURCE = read('src/index.html');

const sink = () => {
    let text = '';
    const stream = new Writable({
        write(chunk, _encoding, done) {
            text += chunk;
            done();
        },
    });
    return { stream, text: () => text };
};

test('src/index.html passes every rule', () => {
    assert.deepEqual(checkHtml(SOURCE), []);
});

for (const dist of ['dist/apps/pmd-online', 'dist/apps/pmd-online-e2e']) {
    const index = join(APP_ROOT, dist, 'browser', 'index.html');
    test(`the built ${dist}/browser/index.html passes every rule`, { skip: !existsSync(index) && `no build at ${dist}` }, () => {
        const out = sink();
        const err = sink();
        assert.equal(main(['--dist', join(APP_ROOT, dist)], { out: out.stream, err: err.stream }), 0, err.text());
        assert.match(out.text(), /OK/);
    });
}

test('a missing build is a failure that says what to run', () => {
    const err = sink();
    assert.equal(main(['--dist', join(APP_ROOT, 'dist/no-such-build')], { out: sink().stream, err: err.stream }), 1);
    assert.match(err.text(), /Run ng build first/);
});

/** index.html with one edit; the edit must hit, or the case tests nothing. */
function broken(find, replace) {
    assert.ok(SOURCE.includes(find), `index.html no longer contains ${find}`);
    return checkHtml(SOURCE.replace(find, replace));
}
const title = /<title>([^<]*)<\/title>/.exec(SOURCE)[1];
const description = /<meta\s+name="description"\s+content="([^"]*)"/.exec(SOURCE)[1];

test('each rule fails on its own break', () => {
    const cases = [
        [broken(`<title>${title}</title>`, '<title>PMD Online</title>'), /<title> is 10 characters/],
        [broken(`<title>${title}</title>`, `<title>${title} ${'x'.repeat(SEO_LIMITS.title.max)}</title>`), /<title> is \d+ characters/],
        [broken(`name="description"\n            content="${description}"`, 'name="description" content="Short."'), /meta description is 6 characters/],
        [broken('<link rel="canonical" href="https://pmd-online.com/" />', ''), /one canonical link/],
        [broken('<meta property="og:image:alt"', '<meta property="og:image:alt-gone"'), /missing <meta> og:image:alt/],
        [broken('content="https://pmd-online.com/og-image.png" />', 'content="/og-image.png" />'), /og:image must be an absolute/],
        [broken('"twitter:card" content="summary_large_image"', '"twitter:card" content="summary"'), /twitter:card is summary/],
        [broken('"@type": "VideoGame",', '"@type": "VideoGame"'), /not valid JSON/],
        [broken('"https://schema.org/CoOp"', '"https://schema.org/MultiPlayer"'), /playMode lacks CoOp/],
        [broken('"price": "0"', '"price": "4.99"'), /price of 0/],
        [broken('</main>', '<h1>Another</h1></main>'), /exactly one <h1>, found 2/],
        [broken('<main id="pmd-about">', '<main id="something-else">'), /no #pmd-about block/],
        [broken('not affiliated with', 'friends with'), /no "not affiliated" notice/],
    ];
    for (const [problems, expected] of cases) {
        assert.ok(problems.some(problem => expected.test(problem)), `${expected} not in ${JSON.stringify(problems)}`);
    }
});

test('the static block sits inside app-root, before the splash that covers it', () => {
    const root = SOURCE.indexOf('<app-root>');
    const block = SOURCE.indexOf('<main id="pmd-about">');
    const rootEnd = SOURCE.indexOf('</app-root>');
    const splash = SOURCE.indexOf('<div id="pmd-boot-splash"');
    assert.ok(root >= 0 && root < block && block < rootEnd && rootEnd < splash);
    // The splash's own style, in the head, is what keeps the block off screen
    // before Angular empties app-root.
    // (The head's other #pmd-boot-splash rule is the noscript one that hides it.)
    const rules = ['position: fixed;', 'inset: 0;', 'z-index: 999;', 'background: #212121;'];
    const splashStyles = [...SOURCE.matchAll(/#pmd-boot-splash \{([^}]*)\}/g)].map(match => match[1]);
    assert.ok(
        splashStyles.some(style => rules.every(rule => style.includes(rule))),
        `no #pmd-boot-splash rule carries all of ${rules.join(' ')}`,
    );
});

test('robots.txt allows everything and names the sitemap', () => {
    const robots = read('public/robots.txt');
    assert.match(robots, /^User-agent: \*$/m);
    assert.match(robots, /^Allow: \/$/m);
    assert.doesNotMatch(robots, /^Disallow:\s*\S/m);
    assert.match(robots, new RegExp(`^Sitemap: ${SITE_URL}sitemap\\.xml$`, 'm'));
});

test('sitemap.xml lists the one URL that serves its own HTML', () => {
    const sitemap = read('public/sitemap.xml');
    assert.match(sitemap, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
    assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
    assert.deepEqual([...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map(match => match[1]), [SITE_URL]);
});

test('llms.txt says what the game is, links it and says it is unofficial', () => {
    const llms = read('public/llms.txt');
    assert.match(llms, /^# PMD Online\n\n> /);
    assert.ok(llms.includes(SITE_URL));
    assert.match(llms, /fan game/);
    assert.match(llms, /not affiliated/i);
});

test('the production build checks its index.html, and pnpm run test runs this file', () => {
    const scripts = JSON.parse(read('package.json')).scripts;
    assert.match(scripts.build, /ng build .*&& node scripts\/check-seo-head\.mjs/);
    assert.equal(scripts['test:seo-head'], 'node --test scripts/seo-head.test.mjs');
    assert.ok(chainedScripts(scripts.test).includes('test:seo-head'));
});
