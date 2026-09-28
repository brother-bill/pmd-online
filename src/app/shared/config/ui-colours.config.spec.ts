import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PMD_INFO } from './ui-colours.config';

/**
 * The guard for the UI-audit colour sweep (docs/audit/2026-09-11-ui-chrome.md
 * #6 and #9). Two rules, each of which drifted back after being fixed once:
 *
 * - The status accents have ONE spelling each: `--pmd-info` / `--pmd-ok` /
 *   `--pmd-warn` in `styles.scss`, and `PMD_INFO` for canvas text. The hex a
 *   token names appears nowhere else in the app, comments included.
 * - `--pmd-menu-border` is a border-IMAGE value (`url(...) 8`). Substituted
 *   into a `border` shorthand or `border-color` the declaration is invalid at
 *   computed-value time and the edge is not drawn — only once the CDN asset
 *   has loaded, so it fails on the happy path alone. Likewise
 *   `--hud-panel-border` is a whole shorthand and must BE the value, never
 *   one word of it.
 */
const SRC = join(import.meta.dirname, '../../..');
const STYLES = readFileSync(join(SRC, 'styles.scss'), 'utf8');
const MIRROR = join(import.meta.dirname, 'ui-colours.config.ts');

function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) return sources(full);
        if (!entry.isFile() || entry.name.endsWith('.spec.ts')) return [];
        return /\.(ts|scss|css|html)$/.test(entry.name) ? [full] : [];
    });
}

const FILES = sources(SRC).map(file => ({
    path: relative(SRC, file),
    full: file,
    text: readFileSync(file, 'utf8'),
}));

function withoutComments(text: string): string {
    return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function token(name: string): string {
    const value = new RegExp(`^\\s*--${name}:\\s*(#[0-9a-f]{6});`, 'im').exec(STYLES)?.[1];
    expect(value, `styles.scss declares --${name}`).toBeDefined();
    return value!.toLowerCase();
}

describe('semantic colour tokens (UI audit #9)', () => {
    it('mirrors --pmd-info for canvas text at the same value', () => {
        expect(PMD_INFO).toBe(token('pmd-info'));
    });

    it.each(['pmd-info', 'pmd-ok', 'pmd-warn'])('spells --%s only in its definition', name => {
        const hex = token(name);
        const offenders = FILES.filter(
            file =>
                file.path !== 'styles.scss' &&
                file.full !== MIRROR &&
                file.text.toLowerCase().includes(hex),
        ).map(file => file.path);
        expect(offenders).toEqual([]);
        // …and styles.scss itself says it once.
        expect(STYLES.toLowerCase().split(hex)).toHaveLength(2);
    });
});

describe('border tokens used as what they are (UI audit #6)', () => {
    it('uses --pmd-menu-border only as a border-image', () => {
        const offenders = FILES.flatMap(file =>
            [...withoutComments(file.text).matchAll(/([a-z-]+)\s*:[^;{}]*var\(--pmd-menu-border/g)]
                .filter(match => match[1] !== 'border-image')
                .map(match => `${file.path}: ${match[1]}`),
        );
        expect(offenders).toEqual([]);
    });

    it('uses --hud-panel-border as a whole border value, never inside one', () => {
        const offenders = FILES.flatMap(file =>
            // Something before the var() in the same value is the bug.
            [
                ...withoutComments(file.text).matchAll(
                    /([a-z-]+)\s*:\s*[^;{}\s][^;{}]*var\(--hud-panel-border/g,
                ),
            ].map(match => `${file.path}: ${match[1]}`),
        );
        expect(offenders).toEqual([]);
    });
});
