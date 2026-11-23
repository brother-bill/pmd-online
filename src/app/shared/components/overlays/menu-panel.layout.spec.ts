import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import {
    UI_DESIGN_FONT_SCALE,
    UI_SCALE_PREF_STEPS,
    computeUiScaleVars,
} from '../../config/ui-scale.config';
import { RANK_TIERS } from '../../config/rank.config';
import { INPUT_ACTIONS } from '../../config/input-bindings.config';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { libGameGlyphForButton, libGameGlyphForKey, type LibGamepadDeviceFamily } from '@singularity/ngx-ui';
import { APP_ROOT, uiFontAdvances } from '../../../../testing/ui-font-metrics';

/**
 * The dungeon Tab menu's bag page, laid out by arithmetic (owner playtest
 * 2026-10-07: "Page 1/2" wrapped onto three lines in a 360px panel).
 *
 * jsdom has no layout, so this measures what the browser would: every width
 * below is read out of the stylesheet that ships it, and every string is
 * measured in the shipped font (`ui-font-metrics`) — or, for a glyph that
 * font lacks (all of Japanese), at a full em, the fallback face's
 * conservative end. The panel is DESIGN space: authored px, fonts x
 * `--ui-font-scale` (= `UI_DESIGN_FONT_SCALE`), and the box it centres in
 * is `--ui-box-w`, so the narrowest case is a portrait phone at the 2x
 * magnification preference, where that box is 500 design px.
 *
 * Three lines must each stay ONE line there and everywhere wider: the title
 * row (Items/Throw + "Bag 48/48"), and the rail under the list
 * (cue ▲ "Page 12 / 12" ▼ cue) for the keyboard's PgUp/PgDn and the pad's
 * LT/RT. Plus the panel's colours, which sit on a TRANSLUCENT fill: each is
 * checked against that fill composited over both pure white and pure black.
 */

const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');
const PANEL = read('src/app/shared/components/overlays/pmd-menu-panel.scss');
const RAIL = read('src/app/shared/components/cursor-list/pmd-cursor-rail.component.ts');
const CUE = read('src/app/shared/components/cursor-list/pmd-page-cue.component.ts');
const LIB_GLYPH = read('../../libs/ngx-ui/src/lib/components/game/lib-game-glyph/lib-game-glyph.component.ts');
const MENU = read(
    'src/app/features/dungeon/ui/hud/dungeon-ground-menu.component.ts',
);
const STYLES = read('src/styles.scss');
const CHROME = read('src/app/features/dungeon/ui/hud/_dungeon-hud-chrome.scss');

/** The first capture of `pattern` in `source` — or a loud miss. */
function capture(source: string, pattern: RegExp, what: string): string {
    const match = pattern.exec(source);
    if (!match) throw new Error(`${what}: ${pattern} no longer matches its stylesheet`);
    return match[1];
}

const number = (source: string, pattern: RegExp, what: string) =>
    Number(capture(source, pattern, what));

const panel = {
    cap: number(PANEL, /\.ground-menu\s*\{[^}]*width:\s*min\((\d+)px,/, 'panel width cap'),
    gutter: number(
        PANEL,
        /\.ground-menu\s*\{[^}]*width:\s*min\(\d+px,\s*calc\(var\(--ui-box-w, 1920px\) - (\d+)px\)\)/,
        'panel gutter',
    ),
    // The dungeon HUD family's frame (owner 2026-11-23: the Action menu
    // wears chrome.panel-frame), a design px width.
    border: number(CHROME, /\$frame-width:\s*(\d+)px;/, 'HUD chrome frame width'),
    titlePadRight: number(PANEL, /\n\.menu-title\s*\{[^}]*padding:\s*\d+px (\d+)px \d+px var\(--pmd-menu-inset\)/, 'title padding'),
    // The shared left inset: the arrow's offset, its box (font-scaled), the gap.
    cursorLeft: number(PANEL, /--pmd-menu-cursor-left:\s*(\d+)px/, 'cursor offset'),
    cursorBox: number(PANEL, /--pmd-menu-cursor-box:\s*calc\((\d+)px \* var\(--ui-font-scale/, 'cursor box'),
    cursorGap: number(
        PANEL,
        /--pmd-menu-inset:\s*calc\(var\(--pmd-menu-cursor-left\) \+ var\(--pmd-menu-cursor-box\) \+ (\d+)px\)/,
        'cursor gap',
    ),
    titleFont: number(PANEL, /\n\.menu-title\s*\{[^}]*font-size:\s*calc\((\d+)px/, 'title font'),
    countedGap: number(PANEL, /\.menu-title\.counted\s*\{[^}]*gap:\s*(\d+)px/, 'title gap'),
    capacityFont: number(PANEL, /\.capacity\s*\{[^}]*font-size:\s*calc\((\d+)px/, 'counter font'),
};

const rail = {
    gap: number(RAIL, /\.rail\s*\{[^}]*gap:\s*(\d+)px/, 'rail gap'),
    // The exact box (not a min-width floor the icon could push past).
    chevron: number(RAIL, /\.chev\s*\{[^}]*[\s;{]width:\s*(?:max\()?calc\((\d+)px/, 'chevron width'),
    counterFont: number(RAIL, /\.counter\s*\{[^}]*font-size:\s*calc\((\d+)px/, 'counter font'),
    // The rail's size the cue's letter is a share of. Through the phone
    // text floor, which is 0 in design space, where this panel is.
    cueFont: number(CUE, /\.cue\s*\{[^}]*--lib-game-glyph-font-size:\s*max\(var\(--ui-text-floor, 0px\), calc\([\d.]+ \* (\d+)px/, 'cue font'),
};

/**
 * The cue is ngx-ui's `lib-game-glyph`: its box, in em of its letter, as
 * PMD's tokens in styles.scss set it (the lib's own defaults are wider).
 */
const glyph = {
    font: number(CUE, /\.cue\s*\{[^}]*--lib-game-glyph-font-size:\s*max\(var\(--ui-text-floor, 0px\), calc\(([\d.]+) \*/, 'glyph font'),
    minWidth: number(STYLES, /\n\.lib-game-glyph\s*\{[^}]*--lib-game-glyph-size:\s*([\d.]+)em/, 'glyph size'),
    padX: number(STYLES, /\n\.lib-game-glyph\s*\{[^}]*--lib-game-glyph-padding-x:\s*([\d.]+)em/, 'glyph padding'),
    // Border-box, so it is inside min-width.
    border: number(STYLES, /\n\.lib-game-glyph\s*\{[^}]*--lib-game-glyph-border-width:\s*(\d+)px/, 'glyph border'),
};

/** Every family a pad cue may be drawn for: the widest print is the one that must fit. */
const FAMILIES: readonly LibGamepadDeviceFamily[] = ['xbox', 'playstation', 'nintendo', 'generic'];

/** A glyph the game font lacks, at the fallback face's widest (see header). */
const FALLBACK_ADVANCE_EM = 1;
const advances = uiFontAdvances();
const textWidth = (text: string, fontPx: number) =>
    [...text].reduce(
        (width, character) =>
            width + (advances.get(character.codePointAt(0)!) ?? FALLBACK_ADVANCE_EM),
        0,
    ) * fontPx;

const LOCALES = ['en', 'es', 'ja'] as const;
type Pack = Record<string, unknown>;
const packs = Object.fromEntries(
    LOCALES.map(locale => [locale, JSON.parse(read(`public/i18n/${locale}.json`)) as Pack]),
);

/** A pack's sentence for `key` with its params filled in (English when missing). */
function t(locale: (typeof LOCALES)[number], key: string, params: Record<string, unknown> = {}) {
    const find = (pack: Pack) =>
        key.split('.').reduce<unknown>((node, part) => (node as Pack | undefined)?.[part], pack);
    const raw = find(packs[locale]) ?? find(packs['en']);
    if (typeof raw !== 'string') throw new Error(`${locale}: no sentence for ${key}`);
    return raw.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, name: string) =>
        String(params[name]),
    );
}

/**
 * The containers the layout has to hold in: the smallest supported width
 * (a 320px portrait phone, where the reflow floor binds), the phone the
 * 2026-09-21 report named in both orientations, and three desktops.
 */
const CONTAINERS: readonly [number, number][] = [
    [320, 568],
    [390, 844],
    [844, 390],
    [1280, 720],
    [1920, 1080],
    [3840, 2160],
];

const CASES = CONTAINERS.flatMap(([w, h]) =>
    UI_SCALE_PREF_STEPS.map(pref => {
        const boxW = parseFloat(computeUiScaleVars(w, h, pref)['--ui-box-w']);
        const width = Math.min(panel.cap, boxW - panel.gutter);
        // border-box: the frame's line is inside the declared width.
        const inner = width - 2 * panel.border;
        return { label: `${w}x${h} @ ${pref}x`, boxW, width, inner };
    }),
);

/** The biggest bag in the game, full: the widest the counter ever reads. */
const MAX_BAG = Math.max(...RANK_TIERS.map(tier => tier.bagSlots));

describe('the dungeon Tab menu panel (owner playtest 2026-10-07)', () => {
    const fs = UI_DESIGN_FONT_SCALE;

    it('measures the glyph box the lib draws from PMD’s tokens', () => {
        expect(LIB_GLYPH).toContain('min-width: var(--lib-game-glyph-size, 2em)');
        expect(LIB_GLYPH).toContain('padding: 0 var(--lib-game-glyph-padding-x, 0.5em)');
        expect(LIB_GLYPH).toContain('border: var(--lib-game-glyph-border-width, 1px) solid');
        expect(LIB_GLYPH).toContain('font-size: var(--lib-game-glyph-font-size, 0.875em)');
    });

    it('is the ground menu’s stylesheet, so what is measured here is what ships', () => {
        expect(MENU).toContain("styleUrls: ['../../../../shared/components/overlays/pmd-menu-panel.scss']");
        // The bag's list sits in the panel's full inner width (no padding
        // of its own around the rail), which the rail sum below relies on.
        expect(MENU).not.toMatch(/app-pmd-cursor-rail\s*\{[^}]*padding/);
    });

    it('starts the title, every row label and the info line on one inset (owner playtest 2026-11-22)', () => {
        // The title, the bag's rows, the info line and lib-game-menu's rows
        // all read the panel's one --pmd-menu-inset, and the blinking arrow
        // sits in the gutter it leaves (its offset is the inset's own first
        // term), so a label can never start right of the title again.
        expect(PANEL).toMatch(/\.ground-menu\s*\{[^}]*border:\s*var\(--hud-panel-border\)/);
        expect(PANEL).toMatch(/\n\.menu-title\s*\{[^}]*padding:\s*\d+px \d+px \d+px var\(--pmd-menu-inset\);/);
        expect(PANEL).toMatch(/\n\.menu-item\s*\{[^}]*padding:\s*\d+px \d+px \d+px var\(--pmd-menu-inset\);/);
        expect(PANEL).toMatch(/\n\.menu-info\s*\{[^}]*padding:\s*\d+px \d+px \d+px var\(--pmd-menu-inset\);/);
        const rows = capture(PANEL, /\.ground-menu lib-game-menu\s*\{([^}]*)\}/, 'lib-game-menu tokens');
        expect(rows).toMatch(/--lib-game-menu-item-padding:\s*\d+px \d+px \d+px var\(--pmd-menu-inset\);/);
        expect(rows).toMatch(/--lib-game-menu-cursor-offset-left:\s*var\(--pmd-menu-cursor-left\);/);
        expect(rows).toMatch(/--lib-game-menu-cursor-width:\s*var\(--pmd-menu-cursor-box\);/);
        // No page of the ground menu restates a row padding of its own, and
        // the one padding it does set (the title as a header strip, flush with
        // the panel's top) keeps the shared inset on its left.
        expect(MENU).not.toMatch(/--lib-game-menu-item-padding/);
        const paddings = [...MENU.matchAll(/\.menu-(?:title|item|info)\s*\{[^}]*?padding:\s*([^;]+);/g)].map(m => m[1]);
        expect(paddings).toEqual(['8px 16px 8px var(--pmd-menu-inset)']);
        expect(MENU).not.toMatch(/\.menu-(?:item|info)\s*\{[^}]*padding/);
    });

    it('gives the list pages and the bag one row height', () => {
        // Under line-height: normal a label with a fallback glyph stood
        // taller than its neighbors, and the bag's rows were twice the list
        // pages' (owner playtest 2026-11-22).
        expect(MENU).toMatch(/--lib-game-menu-item-min-height:\s*var\(--pmd-ground-row-h\);/);
        expect(MENU).toMatch(/--lib-game-menu-item-line-height:\s*var\(--pmd-ground-row-line\);/);
        expect(MENU).toMatch(/\.menu-scroll \.menu-item\s*\{[^}]*min-height:\s*var\(--pmd-ground-row-h\);[^}]*line-height:\s*var\(--pmd-ground-row-line\);/);
        // The lib applies the token to its rows.
        expect(read('../../libs/ngx-ui/src/lib/styles/components/_game-menu.scss')).toMatch(
            /line-height:\s*var\(--lib-game-menu-item-line-height,\s*normal\)/,
        );
    });

    it('never wraps the title row or the page counter — it clips, at worst', () => {
        expect(PANEL).toMatch(/\.menu-title\.counted\s*\{[^}]*white-space:\s*nowrap/);
        expect(PANEL).toMatch(/\.capacity\s*\{[^}]*white-space:\s*nowrap/);
        expect(RAIL).toMatch(/\.counter\s*\{[^}]*white-space:\s*nowrap/);
    });

    it.each(CASES)('fits inside the design box: $label', ({ boxW, width }) => {
        expect(width).toBeLessThanOrEqual(boxW);
        expect(width).toBeGreaterThan(0);
    });

    describe.each(LOCALES)('%s', locale => {
        const capacity = t(locale, 'capacity.bag', { used: MAX_BAG, max: MAX_BAG });
        // At least one row a page, so no bag has more pages than slots.
        const pageCounter = t(locale, 'list_nav.page', { page: MAX_BAG, pages: MAX_BAG });

        it.each(CASES)('keeps Items/Throw + the bag counter on one line: $label', ({ inner }) => {
            for (const titleKey of ['dungeon.hud.menu.items', 'dungeon.hud.menu.throw']) {
                const row =
                    textWidth(t(locale, titleKey), panel.titleFont * fs) +
                    panel.countedGap +
                    textWidth(capacity, panel.capacityFont * fs);
                const titleInset = panel.cursorLeft + panel.cursorBox * fs + panel.cursorGap;
                expect(row, `${t(locale, titleKey)} ${capacity}`).toBeLessThanOrEqual(
                    inner - titleInset - panel.titlePadRight,
                );
            }
        });

        it.each(CASES)('keeps the rail and "Page N / N" on one line: $label', ({ inner }) => {
            TestBed.resetTestingModule();
            const device = TestBed.inject(InputDeviceService);
            for (const kind of ['keyboard', 'gamepad'] as const) {
                device.use(kind);
                const bindings = TestBed.inject(InputBindingsService);
                const cue = (action: (typeof INPUT_ACTIONS)['DIALOG_PAGE_PREV' | 'DIALOG_PAGE_NEXT']) => {
                    const labels =
                        kind === 'keyboard'
                            ? [libGameGlyphForKey(bindings.keysFor(action)[0]).label]
                            : FAMILIES.map(family => libGameGlyphForButton(bindings.buttonsFor(action)[0], family).label);
                    const em = rail.cueFont * fs * glyph.font;
                    return Math.max(
                        ...labels.map(label =>
                            Math.max(glyph.minWidth * em, textWidth(label, em) + 2 * glyph.padX * em + 2 * glyph.border),
                        ),
                    );
                };
                const row =
                    cue(INPUT_ACTIONS.DIALOG_PAGE_PREV) +
                    2 * rail.chevron * fs +
                    textWidth(pageCounter, rail.counterFont * fs) +
                    cue(INPUT_ACTIONS.DIALOG_PAGE_NEXT) +
                    4 * rail.gap;
                expect(row, `${kind}: ${pageCounter}`).toBeLessThanOrEqual(inner);
            }
        });
    });
});

// ─── Contrast (WCAG 2.2 AA) on the translucent fill ───

type Rgb = [number, number, number];

function hex(value: string): Rgb {
    const digits = value.replace('#', '');
    return [0, 2, 4].map(i => parseInt(digits.slice(i, i + 2), 16)) as Rgb;
}

/** `top` at `alpha` over `under`, per channel. */
const over = (top: Rgb, alpha: number, under: Rgb): Rgb =>
    top.map((channel, i) => channel * alpha + under[i] * (1 - alpha)) as Rgb;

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

function token(name: string): string {
    const value = new RegExp(`--${name}:\\s*([^;]+);`).exec(STYLES)?.[1];
    if (!value) throw new Error(`styles.scss no longer declares --${name}`);
    return value.trim();
}

/**
 * The shared panel's own fill: what the hub's Tab menu (and any other wearer
 * of pmd-menu-panel.scss that does not restate its surface) still draws on.
 */
describe('the shared menu panel’s colours on its translucent fill', () => {
    const fill = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(token('pmd-menu-panel-bg'));
    if (!fill) throw new Error('--pmd-menu-panel-bg is no longer an rgba() fill');
    const rgb = fill.slice(1, 4).map(Number) as Rgb;
    const alpha = Number(fill[4]);
    const WHITE: Rgb = [255, 255, 255];
    const BLACK: Rgb = [0, 0, 0];
    // The floor under the panel is anything, so both extremes.
    const grounds = [WHITE, BLACK].map(under => over(rgb, alpha, under));
    // ...and the cursor row's wash over each (`.menu-item.selected`).
    const wash = number(PANEL, /\.menu-item\.selected\s*\{[^}]*rgba\(255, 255, 255, ([\d.]+)\)/, 'wash');
    const surfaces = [...grounds, ...grounds.map(ground => over(WHITE, wash, ground))];

    it('reads the panel fill from the shared stylesheet', () => {
        expect(PANEL).toMatch(/\.ground-menu\s*\{[^}]*background:\s*var\(--pmd-menu-panel-bg\)/);
    });

    const TEXT: [string, Rgb][] = [
        ['row text (white)', WHITE],
        ['info line (--pmd-info)', hex(token('pmd-info'))],
        ['bag counter (--pmd-gold-bright)', hex(token('pmd-gold-bright'))],
        ['sticky / hits-allies (--pmd-warn)', hex(token('pmd-warn'))],
    ];

    it.each(TEXT)('%s is at least 4.5:1 wherever the panel sits', (_name, colour) => {
        for (const surface of surfaces) {
            expect(contrast(colour, surface)).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('rings the cursor row in a colour at least 3:1 against the panel (SC 1.4.11)', () => {
        expect(PANEL).toMatch(
            /\.menu-item\.selected\s*\{[^}]*outline:\s*2px solid var\(--pmd-gold\)/,
        );
        for (const surface of surfaces) {
            expect(contrast(hex(token('pmd-gold')), surface)).toBeGreaterThanOrEqual(3);
        }
    });
});

/**
 * The dungeon's Action menu (owner 2026-11-23: "the Action dialog menu
 * background color is not matching the UI of the rest of the dungeon HUD").
 * It wears the HUD family's panel, chrome.panel-frame, and its title is a
 * chrome.header-strip, so its text sits on the opaque --dhud-panel-* gradient
 * (both ends), the header's wash over the light end, and the cursor row's
 * wash over either end. Opaque, so the floor under it no longer matters.
 */
describe('the Action menu’s colours on the dungeon HUD panel', () => {
    const WHITE: Rgb = [255, 255, 255];
    const alphaOf = (name: string) => {
        const parts = /^rgba\(255, 255, 255, ([\d.]+)\)$/.exec(token(name));
        if (!parts) throw new Error(`--${name} is no longer a white wash`);
        return Number(parts[1]);
    };
    const ends = [hex(token('dhud-panel-top')), hex(token('dhud-panel-bg'))];
    const header = over(WHITE, alphaOf('dhud-header-bg'), ends[0]);
    const rowWash = number(MENU, /--lib-game-menu-item-active-bg:\s*rgba\(255, 255, 255, ([\d.]+)\)/, 'row wash');
    const bagWash = number(PANEL, /\.menu-item\.selected\s*\{[^}]*rgba\(255, 255, 255, ([\d.]+)\)/, 'bag wash');
    const rows = [...ends, ...[rowWash, bagWash].flatMap(wash => ends.map(end => over(WHITE, wash, end)))];

    it('draws the panel and its title from the HUD chrome, not a colour of its own', () => {
        expect(MENU).toContain("@use './dungeon-hud-chrome' as chrome;");
        expect(MENU).toContain('class="ground-menu dhud-surface lib-game-focus-strong"');
        expect(MENU).toMatch(/\.ground-menu\.dhud-surface\s*\{\s*@include chrome\.panel-frame;/);
        expect(MENU).toMatch(/\.ground-menu\.dhud-surface \.menu-title\s*\{\s*@include chrome\.header-strip\(16px, top\);/);
        // The mixin paints the gradient from the tokens this suite measures.
        expect(CHROME).toMatch(/linear-gradient\(175deg, var\(--dhud-panel-top\) 0%, var\(--dhud-panel-bg\) 70%\)/);
        // No literal fill, frame or text colour in the menu's own sheet.
        expect(MENU).not.toMatch(/(?<![-\w])(?:background|border(?:-[a-z]+)?|color):\s*(?:#[0-9a-f]{3,8}|rgba?\()/i);
    });

    const TEXT: [string, Rgb][] = [
        ['row text (--dhud-text)', hex(token('dhud-text'))],
        ['info line (--pmd-info)', hex(token('pmd-info'))],
        ['sticky / hits-allies (--pmd-warn)', hex(token('pmd-warn'))],
        ['hits allies, armed (--dhud-ally-armed)', hex(token('dhud-ally-armed'))],
        ['empty PP (--dhud-pp-out)', hex(token('dhud-pp-out'))],
        ['chain bracket (--pmd-gold)', hex(token('pmd-gold'))],
    ];

    it('reads the spent-move and armed colours from those tokens', () => {
        expect(MENU).toMatch(/\.move-pp\.empty\s*\{[^}]*color:\s*var\(--dhud-pp-out\)/);
        expect(MENU).toMatch(/\.ally-warn\.armed\s*\{[^}]*color:\s*var\(--dhud-ally-armed\)/);
    });

    it.each(TEXT)('%s is at least 4.5:1 on every row surface', (_name, colour) => {
        for (const surface of rows) {
            expect(contrast(colour, surface)).toBeGreaterThanOrEqual(4.5);
        }
    });

    it.each([
        ['the title (--dhud-header-text)', 'dhud-header-text'],
        ['the bag counter (--pmd-gold-bright)', 'pmd-gold-bright'],
    ])('%s is at least 4.5:1 on the header strip', (_name, name) => {
        // --dhud-header-text is an alias of another token.
        const value = token(name).replace(/^var\(--([\w-]+)\)$/, (_m, alias: string) => token(alias));
        expect(contrast(hex(value), header)).toBeGreaterThanOrEqual(4.5);
    });

    it('dims secondary text (counts, PP) no further than 4.5:1', () => {
        const dim = number(PANEL, /\.item-count\s*\{[^}]*opacity:\s*([\d.]+)/, 'count opacity');
        for (const surface of rows) {
            expect(contrast(over(WHITE, dim, surface), surface)).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('rings the cursor row in a colour at least 3:1 against the panel (SC 1.4.11)', () => {
        for (const surface of rows) {
            expect(contrast(hex(token('pmd-gold')), surface)).toBeGreaterThanOrEqual(3);
        }
    });
});
