/**
 * What the core's specs share: a valid page, the game's linkable URLs, and a
 * throwaway "build" to write into (an index.html, the files the head links
 * to, and an ngsw.json shaped like the real one). Not a spec itself.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { html } from './html.ts';
import type { SitePage } from './page.ts';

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
    // `/guide`, a page module's section (`pages/guide/`). `/about` stays out:
    // check.spec.ts uses it as a path the worker still answers.
    { positive: false, regex: '^\\/guide$' },
    { positive: false, regex: '^\\/guide\\/.*$' },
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
