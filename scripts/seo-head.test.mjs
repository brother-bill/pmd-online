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
import { JSDOM } from 'jsdom';

import { checkHtml, main } from './check-seo-head.mjs';
import { BOOT_OVERLAY_IDS, readSeoFacts, SEO_LIMITS, SITE_URL } from './seo-head.mjs';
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
/** The static block's markup, whole. */
const STATIC_BLOCK = /<main id="pmd-about">[\s\S]*?<\/main>/.exec(SOURCE)[0];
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
        // The boot notice the owner found quoted as Google's snippet (2026-11-29).
        [broken('<div id="pmd-boot-notice" role="status" data-nosnippet hidden>', '<div id="pmd-boot-notice" role="status" hidden>'), /#pmd-boot-notice lacks data-nosnippet/],
        [broken('<div id="pmd-boot-splash" aria-busy="true" data-nosnippet>', '<div id="pmd-boot-splash" aria-busy="true">'), /#pmd-boot-splash lacks data-nosnippet/],
        // Google honors the attribute on div, span and section only.
        [broken('<div id="pmd-boot-notice" role="status" data-nosnippet hidden>', '<aside id="pmd-boot-notice" role="status" data-nosnippet hidden>'), /#pmd-boot-notice lacks data-nosnippet/],
        [broken('<div id="pmd-boot-notice"', '<div id="pmd-boot-notice-gone"'), /no #pmd-boot-notice in the page/],
        // Back inside app-root, where it was until 2026-11-29: the bootstrap
        // wipes it and leaves the notice as the page's only text.
        [checkHtml(SOURCE.replace(STATIC_BLOCK, '').replace('<app-root></app-root>', `<app-root>${STATIC_BLOCK}</app-root>`)), /#pmd-about is inside app-root/],
        [checkHtml(SOURCE.replace(STATIC_BLOCK, '').replace('<app-root></app-root>', `<app-root></app-root>${STATIC_BLOCK}`)), /#pmd-about is not before app-root/],
        [checkHtml(SOURCE.replace(STATIC_BLOCK, '').replace('</body>', `${STATIC_BLOCK}</body>`)), /#pmd-boot-notice comes before #pmd-about/],
        [broken(STATIC_BLOCK, `<div data-nosnippet>${STATIC_BLOCK}</div>`), /#pmd-about is inside a data-nosnippet element/],
        [broken('not affiliated with', 'friends with'), /no "not affiliated" notice/],
        [checkHtml(SOURCE.replace(/<h2>[^<]*<\/h2>/g, '')), /has 0 non-empty <h2> section\(s\)/],
        [broken(STATIC_BLOCK, STATIC_BLOCK.replace(/<p>[\s\S]*?<\/p>/g, '<p>Short.</p>')), /#pmd-about carries \d+ characters of text, fewer than/],
    ];
    for (const [problems, expected] of cases) {
        assert.ok(problems.some(problem => expected.test(problem)), `${expected} not in ${JSON.stringify(problems)}`);
    }
});

/**
 * The static block's text, element by element (h1, h2 and p, outside the
 * noscript), as the i18n packs hold it under `site_home` (owner 2026-11-29:
 * en, es and ja kept in step, so the Spanish and Japanese pages #5139
 * deferred start from rows that exist).
 */
const SITE_HOME_KEYS = [
    'h1',
    'intro',
    'play.heading',
    'play.party',
    'play.devices',
    'kind.heading',
    'kind.crawler',
    'kind.inspired',
    'contents.heading',
    'contents.dungeons',
    'contents.town',
    'free.heading',
    'free.source',
    'free.notice',
];
const pack = lang => JSON.parse(read(`public/i18n/${lang}.json`));
const row = (tree, key) => key.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), tree);

test("the static block, the title and the description are en.json's site_home, word for word, and es and ja have every row", () => {
    const doc = new JSDOM(SOURCE.replace(/<style\b[\s\S]*?<\/style>/gi, '')).window.document;
    const block = doc.getElementById('pmd-about');
    const shown = Array.from(block.querySelectorAll('h1, h2, p'))
        .filter(node => !node.closest('noscript'))
        .map(node => node.textContent.replace(/\s+/g, ' ').trim());
    const en = pack('en').site_home;
    assert.deepEqual(shown, SITE_HOME_KEYS.map(key => row(en, key)));
    assert.equal(title, row(en, 'title'));
    assert.equal(description, row(en, 'description'));
    const keys = tree => Object.entries(tree).flatMap(([key, value]) => (typeof value === 'string' ? [key] : keys(value).map(rest => `${key}.${rest}`)));
    for (const lang of ['es', 'ja']) {
        const rows = pack(lang).site_home;
        assert.deepEqual(keys(rows).sort(), keys(en).sort(), `${lang}.json's site_home has en's keys`);
        for (const key of keys(rows)) assert.ok(row(rows, key).trim(), `${lang}: site_home.${key} is empty`);
    }
});

test('the static block names the phrases players search for, each in a sentence, and links the guide, the wiki, the about page and the source', () => {
    const doc = new JSDOM(SOURCE.replace(/<style\b[\s\S]*?<\/style>/gi, '')).window.document;
    const block = doc.getElementById('pmd-about');
    const text = block.textContent.replace(/\s+/g, ' ');
    for (const phrase of ['multiplayer', 'co-op', 'roguelike', 'Rescue Team', 'Explorers of Sky', 'no ads', 'download']) {
        assert.ok(text.includes(phrase), phrase);
    }
    // Each game it is inspired by is named once: a nod, not a keyword list.
    for (const name of ['Rescue Team', 'Explorers of Sky']) assert.equal(text.split(name).length - 1, 1, name);
    const links = Array.from(block.querySelectorAll('a[href]')).map(a => a.getAttribute('href'));
    for (const href of ['/guide/', '/about/', '/wiki/contents/', 'https://github.com/brother-bill/pmd-online']) assert.ok(links.includes(href), href);
    const wiki = links.filter(href => /^\/wiki\/(?!contents\/)/.test(href));
    assert.ok(wiki.length >= 6 && wiki.length <= 8, `6-8 wiki entries, found ${wiki.length}: ${wiki.join(' ')}`);
});

test('the static block sits before app-root and the overlays, out of the flow, under the splash that covers it', () => {
    const block = SOURCE.indexOf('<main id="pmd-about">');
    const blockEnd = SOURCE.indexOf('</main>');
    const root = SOURCE.indexOf('<app-root></app-root>');
    const splash = SOURCE.indexOf('<div id="pmd-boot-splash"');
    const notice = SOURCE.indexOf('<div id="pmd-boot-notice"');
    assert.ok(block >= 0 && block < blockEnd && blockEnd < root && root < splash && splash < notice);
    // Absolute, so the game in app-root lays out as if it were not there;
    // static again with scripts off, where it is the page.
    const about = [...SOURCE.matchAll(/#pmd-about \{([^}]*)\}/g)].map(match => match[1]);
    assert.ok(about.some(style => style.includes('position: absolute;')), 'no #pmd-about rule takes it out of the flow');
    assert.ok(about.some(style => style.includes('position: static !important;')), 'the noscript rule does not put it back in the flow');
    assert.match(SOURCE, /#pmd-about\.tucked \{[^}]*clip-path: inset\(50%\);[^}]*\}/);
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

test('robots.txt allows everything but the Discuss buttons, whose first press creates a Discord post, and names the sitemap', () => {
    const robots = read('public/robots.txt');
    assert.match(robots, /^User-agent: \*$/m);
    assert.match(robots, /^Allow: \/$/m);
    assert.deepEqual(robots.match(/^\s*Disallow:.*$/gim), ['Disallow: /api/pmd/wiki/discuss/']);
    assert.match(robots, /^Allow: \/\nDisallow: /m, 'in the same group as the Allow');
    assert.match(robots, new RegExp(`^Sitemap: ${SITE_URL}sitemap\\.xml$`, 'm'));
});

test('the hand-written sitemap seed lists the root (the build adds every static page, its lastmod and the share image)', () => {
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

test('the overlays the rules read are the ones the page draws while it boots', () => {
    assert.deepEqual(
        BOOT_OVERLAY_IDS.map(id => SOURCE.includes(`<div id="${id}"`)),
        BOOT_OVERLAY_IDS.map(() => true),
    );
    // readSeoFacts repeats the list (it may not read outer names): the two agree.
    const facts = readSeoFacts(new JSDOM(SOURCE.replace(/<style\b[\s\S]*?<\/style>/gi, '')).window.document);
    assert.deepEqual(facts.bootOverlays.map(overlay => overlay.id), [...BOOT_OVERLAY_IDS]);
    assert.ok(facts.bootOverlays.every(overlay => overlay.nosnippet && overlay.afterStaticBlock));
});
