import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PMD_GOLD, PMD_INFO } from './ui-colours.config';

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

    it('mirrors --pmd-gold for the loading screen at the same value', () => {
        expect(PMD_GOLD).toBe(token('pmd-gold'));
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

/**
 * `.pmd-button` text on every fill it ships with (WCAG 1.4.3, 4.5:1). The
 * button used to say `color: inherit`, and this page sets no root text colour
 * (ngx-ui's `look-retro` class never reaches it), so a button with no
 * coloured ancestor — the 3D home's walk mode, mounted straight in
 * #game-container — drew the browser's black on a #0a0c14 stage.
 */
describe('.pmd-button text contrast', () => {
    type Rgb = [number, number, number];

    function rgb(value: string): Rgb {
        const digits = value.trim().replace('#', '');
        const full = digits.length === 3 ? [...digits].map(d => d + d).join('') : digits;
        expect(full, `${value} is a hex colour`).toMatch(/^[0-9a-f]{6}$/i);
        return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)) as Rgb;
    }

    /** `rgba(r, g, b, a)` composited over an opaque `under`, per channel. */
    function over(fill: string, under: Rgb): Rgb {
        const parts = /rgba\(([^)]+)\)/.exec(fill)?.[1].split(',').map(Number);
        expect(parts, `${fill} is an rgba() fill`).toHaveLength(4);
        const [r, g, b, a] = parts!;
        return [r, g, b].map((channel, i) => channel * a + under[i] * (1 - a)) as Rgb;
    }

    function luminance([r, g, b]: Rgb): number {
        const linear = (channel: number) => {
            const c = channel / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    }

    function contrast(a: Rgb, b: Rgb): number {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
    }

    /** A top-level rule's body; nested rules end at a column-0 brace. */
    function rule(selector: string): string {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
        const body = new RegExp(`^${escaped} \\{([\\s\\S]*?)^\\}`, 'm').exec(STYLES)?.[1];
        expect(body, `styles.scss declares ${selector}`).toBeDefined();
        return body!;
    }

    const source = (path: string) => readFileSync(join(SRC, path), 'utf8');
    const BUTTON = rule('.pmd-button');
    const PRIMARY = rule('.pmd-button--primary');
    const TEXT = rgb(/^\s*--pmd-button-text:\s*([^;]+);/m.exec(STYLES)?.[1] ?? '');
    const fullViewBg = /--full-view-bg,\s*(#[0-9a-f]{6})/i.exec(
        source('app/shared/components/overlays/full-view/full-view.component.ts'),
    )?.[1];
    const VIEW = source('app/features/home-3d/home-3d-view.component.ts');
    const stageFill = /\.stage-tools \.pmd-button \{[^}]*background:\s*(#[0-9a-f]{6})/i.exec(VIEW)?.[1];

    it('declares its colour from the token, never inherit', () => {
        const own = withoutComments(BUTTON).replace(/&[^{]*\{[^}]*\}/g, '');
        expect(own).toMatch(/^\s*color:\s*var\(--pmd-button-text\);/m);
        expect(withoutComments(BUTTON)).not.toMatch(/color:\s*inherit/);
    });

    const DEFAULT_FILL = /^\s*background:\s*(rgba\([^)]+\));/m.exec(BUTTON)?.[1] ?? '';
    const HOVER_FILL = /&:hover[^{]*\{\s*background:\s*(rgba\([^)]+\));/.exec(BUTTON)?.[1] ?? '';
    const BACKDROPS: [string, string | undefined][] = [
        ['#000', '#000000'],
        ['--full-view-bg', fullViewBg],
    ];

    it.each(BACKDROPS)('holds 4.5:1 on the default and hover fills over %s', (_name, backdrop) => {
        expect(backdrop, 'the backdrop is still declared where it was read').toBeDefined();
        for (const fill of [DEFAULT_FILL, HOVER_FILL]) {
            expect(contrast(TEXT, over(fill, rgb(backdrop!))), fill).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('holds 4.5:1 on --primary and its hover', () => {
        const fills = [...withoutComments(PRIMARY).matchAll(/background:\s*(#[0-9a-f]{6})/gi)].map(m => m[1]);
        expect(fills).toHaveLength(2);
        for (const fill of fills) expect(contrast(TEXT, rgb(fill)), fill).toBeGreaterThanOrEqual(4.5);
    });

    it('holds 4.5:1 on the 3D stage tools, and the 2D chip wears the same fill', () => {
        expect(stageFill, 'home-3d-view still fills .stage-tools buttons solid').toBeDefined();
        expect(contrast(TEXT, rgb(stageFill!))).toBeGreaterThanOrEqual(4.5);
        // The chip sits over the room, not over a tool tray: no wash there.
        const chip = /\.stage \.walk-toggle \{[^}]*background:\s*(#[0-9a-f]{6})/i.exec(VIEW)?.[1];
        expect(chip?.toLowerCase()).toBe(stageFill!.toLowerCase());
    });

    it('gives the walk host a text colour of its own', () => {
        const host = /:host \{([^}]*)\}/.exec(
            source('app/shared/components/overlays/home-3d/home-3d-walk-host.component.ts'),
        )?.[1];
        const colour = /(?:^|[;\s])color:\s*(#[0-9a-f]{3,6})\s*;/i.exec(host ?? '')?.[1];
        expect(colour, 'the walk host :host declares color').toBeDefined();
        expect(contrast(rgb(colour!), rgb(stageFill!))).toBeGreaterThanOrEqual(4.5);
    });
});
