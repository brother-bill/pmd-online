import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The black menu panel is retired (owner 2026-11-23, after the dungeon's
 * Action menu moved onto the HUD's navy: "Same color should be used for main
 * menu options too, the black dark color should be retired").
 *
 * Every menu, notice and HUD panel paints from ONE set, styles.scss's
 * --pmd-panel-* (the dungeon HUD's night blue, its gradient, its hairline and
 * its header tone). What it replaced was --hud-panel-bg, black at 0.8, read by
 * ~40 overlays, and the Tab menus' own navy pair --pmd-menu-panel-bg /
 * --pmd-menu-panel-solid-bg. This spec keeps all three gone, and keeps the
 * black value from coming back as a fill under another name or as a literal.
 */
const SRC = join(import.meta.dirname, '../../..');

/**
 * Code only: a comment may say what was retired and why (styles.scss does),
 * which is history, not a use. Block comments, and line comments that start
 * after whitespace (so a URL's `https://` stays).
 */
function withoutComments(text: string): string {
    return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
}

const STYLES = withoutComments(readFileSync(join(SRC, 'styles.scss'), 'utf8'));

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
    text: withoutComments(readFileSync(file, 'utf8')),
}));

const read = (path: string) => readFileSync(join(SRC, path), 'utf8');

/** The retired tokens, by whole name (`--dhud-panel-bg` is not `--hud-panel-bg`). */
const RETIRED_TOKENS = ['hud-panel-bg', 'pmd-menu-panel-bg', 'pmd-menu-panel-solid-bg'];

/**
 * Black at 0.8, however it is spelled: rgba()/rgb() with commas or the
 * space-and-slash form, 0.8 / .8 / 0.80 / 80%, and the 8- and 4-digit hex.
 */
const BLACK_80 =
    /rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*(?:0?\.80?|80%)\s*\)|rgba?\(\s*0\s+0\s+0\s*\/\s*(?:0?\.80?|80%)\s*\)|#000000cc\b|#000c\b/i;

describe('the black menu panel stays retired (owner 2026-11-23)', () => {
    it.each(RETIRED_TOKENS)('--%s is declared nowhere and read nowhere', name => {
        const token = new RegExp(`(?<![-\\w])--${name}(?![-\\w])`);
        expect(STYLES).not.toMatch(token);
        expect(FILES.filter(file => token.test(file.text)).map(file => file.path)).toEqual([]);
    });

    it('paints no fill in black at 0.8, literal or token', () => {
        // A fill: background / background-color, or a custom property whose
        // name says it is one (--x-bg, --x-track, --x-fill, --x-surface).
        const FILL = /(?:^|[\s;{"'`])(background(?:-color)?|--[\w-]*(?:bg|track|fill|surface))\s*:\s*([^;{}]+)/g;
        const offenders = FILES.flatMap(file =>
            [...file.text.matchAll(FILL)]
                .filter(match => BLACK_80.test(match[2]))
                .map(match => `${file.path}: ${match[1]}: ${match[2].trim()}`),
        );
        expect(offenders).toEqual([]);
    });

    it('knows the value when it sees it', () => {
        for (const spelling of ['rgba(0, 0, 0, 0.8)', 'rgba(0,0,0,.8)', 'rgb(0 0 0 / 0.8)', 'rgb(0 0 0 / 80%)', '#000000CC', '#000c']) {
            expect(spelling).toMatch(BLACK_80);
        }
        // The text shadow's 0.85 and the drop's 0.35 are not the panel.
        expect('rgba(0, 0, 0, 0.85)').not.toMatch(BLACK_80);
        expect('rgba(0, 0, 0, 0.35)').not.toMatch(BLACK_80);
    });

    it('declares the one shared panel set, opaque, and the HUD’s tokens alias it', () => {
        const raw = (name: string) => new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'm').exec(STYLES)?.[1].trim();
        expect(raw('pmd-panel-bg')).toMatch(/^#[0-9a-f]{6}$/i);
        expect(raw('pmd-panel-top')).toMatch(/^#[0-9a-f]{6}$/i);
        expect(raw('pmd-panel-surface')).toBe(
            'linear-gradient(175deg, var(--pmd-panel-top) 0%, var(--pmd-panel-bg) 70%)',
        );
        expect(raw('pmd-panel-frame')).toMatch(/^rgba\(/);
        expect(raw('pmd-panel-header-bg')).toMatch(/^rgba\(255, 255, 255, [\d.]+\)$/);
        expect(raw('pmd-panel-header-text')).toBe('var(--pmd-gold)');
        expect(raw('dhud-panel-bg')).toBe('var(--pmd-panel-bg)');
        expect(raw('dhud-panel-top')).toBe('var(--pmd-panel-top)');
        expect(raw('dhud-frame-soft')).toBe('var(--pmd-panel-frame)');
        expect(raw('dhud-header-bg')).toBe('var(--pmd-panel-header-bg)');
        expect(raw('dhud-header-text')).toBe('var(--pmd-panel-header-text)');
        // The 2px frame keeps its width (the main menu's height budget) and
        // takes the family's colour.
        expect(raw('hud-panel-border')).toBe('2px solid var(--pmd-panel-frame)');
    });

    it('draws every menu panel from the shared surface', () => {
        const menuOverlay = read('app/shared/components/menu/menu-overlay/menu-overlay.component.scss');
        const block = (source: string, selector: string) =>
            new RegExp(`\\n${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(source)?.[1] ?? '';
        // The main menu's options and its caption (the quiz's two boxes are
        // the same rules), each a gradient from the line's outer edge.
        for (const selector of ['.menu-overlay-menu', '.menu-overlay-description']) {
            const rule = block(menuOverlay, selector);
            expect(rule, selector).toMatch(/background:\s*var\(--pmd-panel-surface\);\s*background-origin:\s*border-box;/);
        }
        // The lib's own panel stays clear, so the host's gradient is the one fill.
        expect(block(menuOverlay, '.menu-overlay-menu')).toMatch(/--lib-game-menu-bg:\s*transparent;/);
        expect(block(menuOverlay, '.dock.menu-sheet')).toMatch(/background:\s*var\(--pmd-panel-bg\);/);

        // The Tab menus (hub + dungeon): the shared sheet's panel and its title strip.
        const tab = read('app/shared/components/overlays/pmd-menu-panel.scss');
        expect(block(tab, '.ground-menu')).toMatch(/background:\s*var\(--pmd-panel-surface\);/);
        expect(block(tab, '.ground-menu')).toMatch(/border:\s*1px solid var\(--pmd-panel-frame\);/);
        expect(block(tab, '.menu-title')).toMatch(/background:\s*var\(--pmd-panel-header-bg\);/);
        expect(block(tab, '.menu-title')).toMatch(/color:\s*var\(--pmd-panel-header-text\);/);
        // Neither menu restates a fill of its own over it.
        for (const path of [
            'app/features/town/ui/hub-menu/hub-menu.component.ts',
            'app/features/dungeon/ui/hud/dungeon-ground-menu.component.ts',
        ]) {
            expect(read(path), path).not.toMatch(/\.ground-menu(?:\.[\w-]+)*\s*\{[^}]*background/);
        }

        // The row menu (a dialog row's actions): the surface and the header tone.
        const row = read('app/shared/components/menu/pmd-row-menu/pmd-row-menu.component.ts');
        expect(row).toMatch(/\.pmd-row-menu\s*\{[^}]*background:\s*var\(--pmd-panel-surface\);/);
        expect(row).toMatch(/\.menu-title\s*\{[^}]*background:\s*var\(--pmd-panel-header-bg\);[^}]*color:\s*var\(--pmd-panel-header-text\);/);
    });
});
