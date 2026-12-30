/**
 * What the core's specs share: a valid page, the game's linkable URLs, and a
 * throwaway "build" to write into (an index.html, the files the head links
 * to, and an ngsw.json shaped like the real one). Not a spec itself.
 */
import { strict as assert } from 'node:assert';
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { html } from './html.ts';
import type { SitePage } from './page.ts';
import { API_POST_PREFIX } from './site.ts';

export const FIXTURE_SPA: Readonly<Record<string, readonly string[]>> = { '/': [], '/wiki': ['items', 'moves'] };

/** The app's index.html in a fixture build; a spec asserts it is never touched. */
export const FIXTURE_INDEX = '<!DOCTYPE html><html lang="en"><head><title>app</title></head><body><app-root></app-root></body></html>\n';

let counter = 0;

/** A page that passes every rule; override what a test is about. */
export function fixturePage(overrides: Partial<SitePage> = {}): SitePage {
    counter += 1;
    const path = overrides.path ?? `/wiki/fixture-${counter}/`;
    return {
        path,
        title: `Fixture page number ${counter} for the spec`,
        description: `A fixture page for the site-pages specs, number ${counter}, with a description long enough to pass.`,
        h1: `Fixture ${counter}`,
        body: html`<p>Fixture body.</p>`,
        ...overrides,
    };
}

/** The service worker's navigation rules as the BUILT ngsw.json carries them (ngsw-config.json's, compiled). */
export const FIXTURE_NAVIGATION_URLS = [
    { positive: true, regex: '^\\/.*$' },
    { positive: false, regex: '^\\/(?:.+\\/)?[^/]*\\.[^/]*$' },
    ...['about', 'privacy', 'guide', 'es', 'ja'].flatMap(section => [
        { positive: false, regex: `^\\/${section}$` },
        { positive: false, regex: `^\\/${section}\\/.*$` },
    ]),
    { positive: false, regex: '^\\/wiki\\/[^/][^/]*$' },
    { positive: false, regex: '^\\/wiki\\/[^/][^/]*\\/.*$' },
];

/** A fresh fixture build: returns the served root. `ngsw: false` leaves ngsw.json out. */
export function fixtureBuild({ ngsw = true }: { ngsw?: boolean } = {}): string {
    const dir = mkdtempSync(join(tmpdir(), 'site-pages-'));
    writeFileSync(join(dir, 'index.html'), FIXTURE_INDEX);
    for (const file of ['favicon.ico', 'favicon-32x32.png', 'favicon-16x16.png', 'apple-touch-icon.png', 'site.webmanifest', 'og-image.png', 'robots.txt']) {
        writeFileSync(join(dir, file), 'x');
    }
    mkdirSync(join(dir, 'fonts'));
    // The pictures the wiki pages show ship from public/ as they are, and the
    // check holds every <img> to a file in the output: copy them as the build does.
    const media = fileURLToPath(new URL('../../../public/wiki-media', import.meta.url));
    if (existsSync(media)) cpSync(media, join(dir, 'wiki-media'), { recursive: true });
    writeFileSync(join(dir, 'status.html'), '<!DOCTYPE html><html lang="en"><body><section id="es"></section></body></html>');
    if (ngsw) {
        writeFileSync(
            join(dir, 'ngsw.json'),
            JSON.stringify({
                hashTable: { '/index.html': 'a', '/favicon.ico': 'b', '/robots.txt': 'c' },
                navigationUrls: FIXTURE_NAVIGATION_URLS,
            }),
        );
    }
    return dir;
}

/** One Discuss button found in a rendered page. */
export interface FoundDiscussButton {
    /** `move:tackle`, as `openTopics()` and api-time key a topic. */
    key: string;
    /** The heading cell of the row it stands in. */
    row: string;
}

/**
 * Every Discuss button in `<main>`, in page order, each held to the rules they
 * share: the words, the accessible name of its own row, a form that posts, a
 * cell other than the heading's (the search reads a row's name there), and an
 * id of lowercase letters and digits. No link goes where they post.
 */
export function discussButtons(doc: Document): FoundDiscussButton[] {
    assert.equal(doc.querySelectorAll(`[href*="${API_POST_PREFIX}"]`).length, 0, 'no link to a Discuss address');
    return [...doc.querySelectorAll<HTMLButtonElement>(`main button[formaction^="${API_POST_PREFIX}"]`)].map(button => {
        const path = button.getAttribute('formaction')!;
        const row = (button.closest('tr')?.querySelector('th[scope="row"]')?.textContent ?? '').replace(/\s+/g, ' ').trim();
        assert.equal(button.textContent, 'Discuss', path);
        assert.equal(button.getAttribute('aria-label'), `Discuss ${row} on Discord`, path);
        assert.equal(button.form?.getAttribute('method'), 'post', path);
        assert.equal(button.parentElement?.localName, 'td', path);
        const match = /^(move|ability)\/([a-z0-9]+)$/.exec(path.slice(API_POST_PREFIX.length));
        assert.ok(match, path);
        return { key: `${match[1]}:${match[2]}`, row };
    });
}
