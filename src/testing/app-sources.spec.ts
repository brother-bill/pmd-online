import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_ROOT, appSourceCached, appSourceFiles, appSourceText } from './app-sources';

/** The walk every spec used to carry, kept here as the index's oracle. */
function handWalk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return handWalk(path);
        return entry.isFile() ? [path] : [];
    });
}

describe('app-sources: the source index one worker shares', () => {
    const TESTING = join(APP_ROOT, 'src/testing');
    const SELF = join(TESTING, 'app-sources.ts');
    const SELF_SPEC = join(TESTING, 'app-sources.spec.ts');

    describe('the listing', () => {
        it('is every file under the root, depth first in readdirSync order, as absolute paths', () => {
            const root = join(APP_ROOT, 'src/app/shared');
            expect(appSourceFiles(root, { specs: true })).toEqual(handWalk(root));
        });

        it('defaults to src/app, and takes a root relative to the app root', () => {
            expect(appSourceFiles()).toEqual(appSourceFiles(join(APP_ROOT, 'src/app')));
            expect(appSourceFiles('src/testing')).toEqual(appSourceFiles(TESTING));
            expect(appSourceFiles().length).toBeGreaterThan(1000);
        });

        it('keeps only the asked extensions', () => {
            const html = appSourceFiles('src/app', { extensions: ['.html'] });
            expect(html.length).toBeGreaterThan(0);
            expect(html.every(file => file.endsWith('.html'))).toBe(true);
            const both = appSourceFiles('src/app', { extensions: ['.ts', '.html'] });
            const ts = appSourceFiles('src/app', { extensions: ['.ts'] });
            expect(both.length).toBe(html.length + ts.length);
            expect(both).toEqual(handWalk(join(APP_ROOT, 'src/app')).filter(
                file => (file.endsWith('.ts') || file.endsWith('.html')) && !file.endsWith('.spec.ts'),
            ));
        });

        it('refuses a root outside src/, whose tree is not the app source', () => {
            for (const root of ['public', 'e2e', '.', join(APP_ROOT, 'scripts'), 'src/../e2e']) {
                expect(() => appSourceFiles(root), root).toThrow(/indexes src\/ only/);
            }
        });
    });

    describe('spec files', () => {
        it('are left out by default', () => {
            const files = appSourceFiles('src/testing', { extensions: ['.ts'] });
            expect(files).toContain(SELF);
            expect(files).not.toContain(SELF_SPEC);
            expect(files.some(file => file.endsWith('.spec.ts'))).toBe(false);
        });

        it('are kept when asked for', () => {
            expect(appSourceFiles('src/testing', { extensions: ['.ts'], specs: true })).toContain(SELF_SPEC);
            expect(appSourceFiles('src/testing', { extensions: ['.spec.ts'], specs: true })).toContain(SELF_SPEC);
        });
    });

    describe('the read', () => {
        it('is lazy: listing a tree reads none of it, and a file is read on first ask', () => {
            // Spec files are in the listing too, and the sweeps that share this
            // worker read source, not specs: whatever they read, unread files remain.
            const files = appSourceFiles('src', { specs: true });
            const unread = files.find(file => !appSourceCached(file));
            expect(unread, 'every file already read: the listing read them').toBeDefined();
            appSourceFiles('src', { specs: true });
            appSourceFiles('src', { extensions: ['.ts'] });
            expect(appSourceCached(unread!)).toBe(false);

            const text = appSourceText(unread!);
            expect(appSourceCached(unread!)).toBe(true);
            expect(text).toBe(readFileSync(unread!, 'utf8'));
        });

        it('is read once and served from the cache after', () => {
            const first = appSourceText(SELF);
            expect(appSourceCached(SELF)).toBe(true);
            expect(appSourceText(SELF)).toBe(first);
            expect(appSourceText('src/testing/app-sources.ts')).toBe(first);
            expect(first).toContain('export function appSourceText');
        });

        it('refuses a file outside src/', () => {
            expect(() => appSourceText('angular.json')).toThrow(/indexes src\/ only/);
        });
    });

    describe('the results are frozen, so one spec cannot edit the next one\'s listing', () => {
        it('a listing cannot be pushed to, sorted or spliced', () => {
            const files = appSourceFiles('src/testing', { extensions: ['.ts'] });
            expect(Object.isFrozen(files)).toBe(true);
            const before = [...files];
            const writable = files as string[];
            expect(() => writable.push('src/extra.ts')).toThrow(TypeError);
            expect(() => writable.sort((a, b) => b.localeCompare(a))).toThrow(TypeError);
            expect(() => writable.splice(0, 1)).toThrow(TypeError);
            expect(appSourceFiles('src/testing', { extensions: ['.ts'] })).toEqual(before);
        });

        it('a copy can be reordered without reaching the index', () => {
            const files = appSourceFiles('src/testing', { extensions: ['.ts'] });
            const before = [...files];
            const reversed = [...files].reverse();
            expect(reversed[0]).toBe(before[before.length - 1]);
            expect(appSourceFiles('src/testing', { extensions: ['.ts'] })).toEqual(before);
        });

        it('every query is frozen, the unfiltered one too', () => {
            expect(Object.isFrozen(appSourceFiles('src/testing', { specs: true }))).toBe(true);
            expect(Object.isFrozen(appSourceFiles())).toBe(true);
        });
    });
});
