import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import {
    UI_DESIGN_FONT_SCALE,
    UI_SCALE_PREF_STEPS,
    computeUiScaleVars,
} from '../../config/ui-scale.config';
import { RANK_TIERS } from '../../config/rank.config';
import { MOVE_CATEGORY_GLYPHS } from '../move-row/move-category-icon.component';
import { BAG_ROW_ART_PX } from '../../config/list-rows.config';
import { ITEM_BOX_ART_PX, ITEM_BOX_LINES } from '../bag-row/item-box.component';
import { MOVE_BOX_LINES } from '../move-box/move-box.component';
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
const LIB_GLYPH = read('libs/kit/ngx-ui/src/lib/components/game/lib-game-glyph/lib-game-glyph.component.ts');
const MENU = read(
    'src/app/features/dungeon/ui/hud/dungeon-ground-menu.component.ts',
);
/** The move pages' rows (doc 85 §3): their PP and state words sit on these rows too. */
const MOVE_ROW = read('src/app/shared/components/move-row/move-row.component.ts');
/** The bag pages' rows and item box (doc 85 §4). */
const BAG_ROW = read('src/app/shared/components/bag-row/bag-row.component.ts');
const ITEM_BOX = read('src/app/shared/components/bag-row/item-box.component.ts');
/** The move pages' box (doc 85 §3). */
const MOVE_BOX = read('src/app/shared/components/move-box/move-box.component.ts');
const HUB = read('src/app/features/town/ui/hub-menu/hub-menu.component.ts');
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
    // The panel surface's hairline (owner 2026-11-23: every Tab menu wears
    // the dungeon HUD's navy), a design px width.
    border: number(PANEL, /\.ground-menu\s*\{[^}]*border:\s*(\d+)px solid var\(--pmd-panel-frame\)/, 'panel frame width'),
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
    chevron: number(RAIL, /--pmd-rail-box:\s*max\(calc\((\d+)px/, 'chevron width'),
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

    it('stands the upright phone’s sheet on the screen’s bottom edge, the band its least height and not its box', () => {
        // Its top was the canvas's bottom edge plus the deck's shoulder row,
        // which is below the screen once the deck hides and a portrait-fill
        // scene's canvas takes its place (screen-options.spec.ts, in a browser).
        const sheet = capture(PANEL, /\n\.ground-menu\.sheet\s*\{([^}]*)\}/, 'the sheet');
        expect(sheet).toMatch(/\n\s*top:\s*auto;/);
        expect(sheet).toMatch(/\n\s*bottom:\s*0;/);
        expect(sheet).toMatch(/min-height:\s*calc\(100% - 100vw \/ var\(--pmd-game-aspect, 1\.78\) - var\(--pmd-touch-sheet-gap, var\(--pmd-touch-shoulder-h, 64px\)\)\);/);
        expect(sheet).toMatch(/max-height:\s*calc\(100% - env\(safe-area-inset-top, 0px\)\);/);
        expect(sheet).toMatch(/overflow-y:\s*auto;/);
        // The Bag's page is the exception: its list fills a box, so the box is definite.
        expect(capture(PANEL, /\n\.ground-menu\.sheet\.bag-sheet\s*\{([^}]*)\}/, 'the bag sheet')).toMatch(
            /\n\s*top:\s*calc\(100vw \/ var\(--pmd-game-aspect, 1\.78\) \+ var\(--pmd-touch-sheet-gap, var\(--pmd-touch-shoulder-h, 64px\)\)\);/,
        );
    });

    it('starts the title, every row label and the info line on one inset (owner playtest 2026-11-22)', () => {
        // The title, the bag's rows, the info line and lib-game-menu's rows
        // all read the panel's one --pmd-menu-inset, and the blinking arrow
        // sits in the gutter it leaves (its offset is the inset's own first
        // term), so a label can never start right of the title again.
        expect(PANEL).toMatch(/\.ground-menu\s*\{[^}]*border:\s*1px solid var\(--pmd-panel-frame\)/);
        expect(PANEL).toMatch(/\n\.menu-title\s*\{[^}]*padding:\s*\d+px \d+px \d+px var\(--pmd-menu-inset\);/);
        expect(PANEL).toMatch(/\n\.menu-item\s*\{[^}]*padding:\s*\d+px \d+px \d+px var\(--pmd-menu-inset\);/);
        expect(PANEL).toMatch(/\n\.menu-info\s*\{[^}]*padding:\s*\d+px \d+px \d+px var\(--pmd-menu-inset\);/);
        const rows = capture(PANEL, /\.ground-menu lib-game-menu\s*\{([^}]*)\}/, 'lib-game-menu tokens');
        expect(rows).toMatch(/--lib-game-menu-item-padding:\s*\d+px \d+px \d+px var\(--pmd-menu-inset\);/);
        expect(rows).toMatch(/--lib-game-menu-cursor-offset-left:\s*var\(--pmd-menu-cursor-left\);/);
        expect(rows).toMatch(/--lib-game-menu-cursor-width:\s*var\(--pmd-menu-cursor-box\);/);
        // No page of the ground menu restates a padding of its own: the
        // title's header strip is the shared sheet's too.
        expect(MENU).not.toMatch(/--lib-game-menu-item-padding/);
        expect(MENU).not.toMatch(/\.menu-(?:title|item|info)\s*\{[^}]*padding/);
    });

    it('gives the list pages and the bag one row height', () => {
        // Under line-height: normal a label with a fallback glyph stood
        // taller than its neighbors, and the bag's rows were twice the list
        // pages' (owner playtest 2026-11-22). The bag rows carry the item's
        // sprite since doc 85 §4, and still keep the list pages' height
        // (owner question Q2, 2026-12-20: nine items a page).
        expect(MENU).toMatch(/--lib-game-menu-item-min-height:\s*var\(--pmd-ground-row-h\);/);
        expect(MENU).toMatch(/--lib-game-menu-item-line-height:\s*var\(--pmd-ground-row-line\);/);
        expect(MENU).toMatch(/\.menu-scroll \.menu-item\s*\{[^}]*min-height:\s*var\(--pmd-ground-row-h\);[^}]*line-height:\s*var\(--pmd-ground-row-line\);/);
        // The dungeon bag's sprite box is list-rows.config's, the one place
        // Q2 changes; the town Bag's is the text's size (no artPx).
        expect(MENU).toContain('[artPx]="bagArtPx"');
        expect(MENU).toContain('bagArtPx = BAG_ROW_ART_PX');
        expect(HUB).not.toContain('[artPx]');
        // The lib applies the token to its rows.
        expect(read('libs/kit/ngx-ui/src/lib/styles/components/_game-menu.scss')).toMatch(
            /line-height:\s*var\(--lib-game-menu-item-line-height,\s*normal\)/,
        );
    });

    it('fits the dungeon bag’s sprite box under the row’s line box, so the rows keep their height (Q2)', () => {
        // The line box is the font's 0.625 of the row's 14px type, times the
        // design space's font scale; the box is a fixed 16 design px.
        expect(BAG_ROW_ART_PX).toBeLessThanOrEqual(0.625 * 14 * fs);
        // A TM's badge and a marker's glyph stand under it too, or that one
        // row grows (a 0.8em badge made the TM rows 46 px among 38s, measured
        // on the e2e build 2026-12-21), and the window measures one row.
        const em = (name: string) => number(BAG_ROW, new RegExp(`${name}:\\s*([\\d.]+)em`), name);
        expect(em('--type-icon-size')).toBeLessThanOrEqual(0.625);
        expect(em('--type-icon-pixel-size')).toBeLessThanOrEqual(0.625);
        const markWord = number(BAG_ROW, /\.mark\s*\{[^}]*font-size:\s*max\(var\([^)]*\),\s*([\d.]+)em\)/, 'marker word');
        expect(em('--bag-mark-icon-size') * markWord).toBeLessThanOrEqual(0.625);
    });

    it('keeps the item box one fixed height for every item, with room for its sprite', () => {
        // The info line's own rule, three lines more, at its 11px type (and the
        // sheet's 14px), so the cursor swaps what is in the box, never its size.
        expect(PANEL).toMatch(/\n\.menu-info\.item-box\s*\{[^}]*height:\s*calc\(var\(--pmd-item-box-text\) \+ 8px\);/);
        expect(PANEL).toMatch(/--pmd-bag-line:\s*calc\(1\.35 \* 11px \* var\(--ui-font-scale, 1\)\);/);
        // Seven lines, and in whole lines down to six on a short design box.
        expect(PANEL).toContain(`--pmd-item-box-text: calc(${ITEM_BOX_LINES} * var(--pmd-bag-line));`);
        expect(PANEL).toMatch(new RegExp(`clamp\\(\\s*calc\\(${ITEM_BOX_LINES - 1} \\* var\\(--pmd-bag-line\\)\\),[^;]*calc\\(${ITEM_BOX_LINES} \\* var\\(--pmd-bag-line\\)\\)`));
        expect(PANEL).toMatch(
            new RegExp(`--sheet-item-box-h:\\s*max\\(\\s*calc\\(5 \\* 1\\.35 \\* 14px \\* var\\(--ui-font-scale, 1\\) \\+ 8px\\),\\s*min\\(calc\\(${ITEM_BOX_LINES} \\* 1\\.35 \\* 14px \\* var\\(--ui-font-scale, 1\\) \\+ 8px\\), 26dvh\\)`),
        );
        expect(PANEL).toMatch(/\.ground-menu\.sheet \.menu-info\.item-box\s*\{[^}]*height:\s*var\(--sheet-item-box-h\);/);
        expect(ITEM_BOX_ART_PX).toBeLessThanOrEqual(ITEM_BOX_LINES * 1.35 * 11);
        // The list above it gives way on a short design box, so the panel still fits.
        expect(PANEL).toMatch(/--pmd-bag-pane-h:\s*max\(\s*120px,\s*min\(\s*calc\(var\(--ui-box-h, 1080px\) \* 0\.4\),\s*calc\(var\(--ui-box-h, 1080px\) - var\(--pmd-bag-chrome\) - var\(--pmd-item-box-text\) - 8px\)/);
        for (const menu of [MENU, HUB]) expect(menu).toMatch(/\.pane\s*\{[^}]*height:\s*var\(--pmd-bag-pane-h\);/);
        // The sheet shows a TM's move whole, and scrolls what does not fit.
        const sheetBox = capture(PANEL, /\.ground-menu\.sheet \.menu-info\.item-box\s*\{([^}]*)\}/, 'the sheet’s item box');
        expect(sheetBox).toMatch(/overflow-y:\s*auto;/);
        for (const whole of ['--item-box-clamp: none', '--move-box-clamp: none', '--move-box-text-max: none']) expect(sheetBox).toContain(whole);
        // Both menus give it the info line's place and class.
        for (const menu of [MENU, HUB]) expect(menu).toContain('class="menu-info item-box"');
        expect(ITEM_BOX).toMatch(/:host\s*\{[^}]*overflow:\s*hidden/);
    });

    it('keeps the move box one fixed height for every move, the lines of its size (doc 85 §3, Q3)', () => {
        // The info line's rule at its 11px type (and the sheet's 14px), in
        // the lines the box sets for its size: the compact box is
        // five; inside a TM's item box it takes the share the box gives it.
        expect(PANEL).toMatch(
            /\n\.menu-info\.move-box\s*\{[^}]*height:\s*calc\(var\(--move-box-lines, 5\) \* 1\.35 \* 11px \* var\(--ui-font-scale, 1\) \+ 8px\);/,
        );
        expect(PANEL).toMatch(
            /\.ground-menu\.sheet \.menu-info\.move-box\s*\{[^}]*height:\s*calc\(var\(--move-box-lines, 5\) \* 1\.35 \* 14px \* var\(--ui-font-scale, 1\) \+ 8px\);/,
        );
        expect(MOVE_BOX_LINES.compact).toBe(5);
        expect(MOVE_BOX_LINES.full).toBeGreaterThan(MOVE_BOX_LINES.compact);
        expect(MOVE_BOX).toMatch(/'\[style\.--move-box-lines\]':\s*'lines\(\)'/);
        // Both menus give it the info line's place and class, and neither
        // builds the old one-line move text any more.
        for (const menu of [MENU, HUB]) {
            expect(menu).toContain('class="menu-info move-box"');
            expect(menu).not.toMatch(/\bdescribeMove\(/);
        }
        expect(MOVE_BOX).toMatch(/:host\s*\{[^}]*overflow:\s*hidden/);
        expect(MOVE_BOX).not.toMatch(/:host\s*\{[^}]*\bheight:/);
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
    // A declaration, at the start of its line: never a comment naming the token.
    const value = new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'm').exec(STYLES)?.[1];
    if (!value) throw new Error(`styles.scss no longer declares --${name}`);
    return value.trim();
}

/**
 * Both Tab menus, the hub's and the dungeon's Action menu, on the panel
 * surface (owner 2026-11-23: the Action menu "is not matching the UI of the
 * rest of the dungeon HUD which is this more dark blue navy feel with a
 * slightly separate header color", then "the black dark color should be
 * retired"). The shared sheet paints the opaque --pmd-panel-* gradient and
 * its title as a header strip, so the text sits on both gradient ends, the
 * header's wash over the light end, and either cursor wash over either end.
 * Opaque, so the floor or the town under it no longer matters.
 */
describe('the Tab menus’ colours on the panel surface', () => {
    const WHITE: Rgb = [255, 255, 255];
    /** A token's value, through any `var(--other)` it is spelled as. */
    const resolve = (name: string): string => {
        const value = token(name);
        const alias = /^var\(--([\w-]+)\)$/.exec(value);
        return alias ? resolve(alias[1]) : value;
    };
    const alphaOf = (name: string) => {
        const parts = /^rgba\(255, 255, 255, ([\d.]+)\)$/.exec(resolve(name));
        if (!parts) throw new Error(`--${name} is no longer a white wash`);
        return Number(parts[1]);
    };
    const ends = [hex(resolve('pmd-panel-top')), hex(resolve('pmd-panel-bg'))];
    const header = over(WHITE, alphaOf('pmd-panel-header-bg'), ends[0]);
    const rowWash = number(MENU, /--lib-game-menu-item-active-bg:\s*rgba\(255, 255, 255, ([\d.]+)\)/, 'row wash');
    const bagWash = number(PANEL, /\.menu-item\.selected\s*\{[^}]*rgba\(255, 255, 255, ([\d.]+)\)/, 'bag wash');
    const rows = [...ends, ...[rowWash, bagWash].flatMap(wash => ends.map(end => over(WHITE, wash, end)))];

    it('draws the panel and its title from the shared surface, not a colour of their own', () => {
        expect(PANEL).toMatch(/\.ground-menu\s*\{[^}]*background:\s*var\(--pmd-panel-bg\);\s*background:\s*var\(--pmd-panel-surface\);/);
        expect(PANEL).toMatch(/\n\.menu-title\s*\{[^}]*background:\s*var\(--pmd-panel-header-bg\);[^}]*color:\s*var\(--pmd-panel-header-text\);/);
        // The surface is the gradient this suite measures, from these ends.
        expect(token('pmd-panel-surface')).toBe('linear-gradient(175deg, var(--pmd-panel-top) 0%, var(--pmd-panel-bg) 70%)');
        // ...and it is the dungeon HUD's own: its chrome paints the same two.
        expect(CHROME).toMatch(/linear-gradient\(175deg, var\(--dhud-panel-top\) 0%, var\(--dhud-panel-bg\) 70%\)/);
        expect(token('dhud-panel-top')).toBe('var(--pmd-panel-top)');
        expect(token('dhud-panel-bg')).toBe('var(--pmd-panel-bg)');
        // No literal fill, frame or text colour in the Action menu's own sheet.
        expect(MENU).not.toMatch(/(?<![-\w])(?:background|border(?:-[a-z]+)?|color):\s*(?:#[0-9a-f]{3,8}|rgba?\()/i);
    });

    const TEXT: [string, Rgb][] = [
        ['row text (white)', WHITE],
        ['info line (--pmd-info)', hex(resolve('pmd-info'))],
        ['sticky / hits-allies (--pmd-warn)', hex(resolve('pmd-warn'))],
        ['usable in town, learners, town cue, move box hint (--pmd-ok)', hex(resolve('pmd-ok'))],
        ['hits allies, armed (--dhud-ally-armed)', hex(resolve('dhud-ally-armed'))],
        ['empty PP (--dhud-pp-out)', hex(resolve('dhud-pp-out'))],
        ['chain bracket, move box labels (--pmd-gold)', hex(resolve('pmd-gold'))],
        ['rank line, move box rank (--pmd-gold-bright)', hex(resolve('pmd-gold-bright'))],
    ];

    it('reads the spent-move and armed colours from those tokens', () => {
        // A move row's empty PP and its alert state word (No PP, Sealed, Off).
        expect(MOVE_ROW).toMatch(/\.pp\.empty\s*\{[^}]*color:\s*var\(--dhud-pp-out\)/);
        expect(MOVE_ROW).toMatch(/\.state\.alert\s*\{[^}]*color:\s*var\(--dhud-pp-out\)/);
        expect(MENU).toMatch(/\.ally-warn\.armed\s*\{[^}]*color:\s*var\(--dhud-ally-armed\)/);
    });

    it.each(Object.entries(MOVE_CATEGORY_GLYPHS))(
        'draws the %s category glyph at least 3:1 on every row surface (SC 1.4.11)',
        (_category, glyph) => {
            for (const surface of rows) {
                expect(contrast(hex(glyph.color), surface)).toBeGreaterThanOrEqual(3);
            }
        },
    );

    it.each(TEXT)('%s is at least 4.5:1 on every row surface', (_name, colour) => {
        for (const surface of rows) {
            expect(contrast(colour, surface)).toBeGreaterThanOrEqual(4.5);
        }
    });

    it.each([
        ['the title (--pmd-panel-header-text)', 'pmd-panel-header-text'],
        ['the bag counter and the hub’s rank line (--pmd-gold-bright)', 'pmd-gold-bright'],
    ])('%s is at least 4.5:1 on the header strip', (_name, name) => {
        expect(contrast(hex(resolve(name)), header)).toBeGreaterThanOrEqual(4.5);
    });

    it('reads the bag row’s and the item box’s marker colours from those tokens', () => {
        expect(BAG_ROW).toMatch(/\.mark\.sticky\s*\{[^}]*color:\s*var\(--pmd-warn\)/);
        expect(BAG_ROW).toMatch(/\.mark\.town\s*\{[^}]*color:\s*var\(--pmd-ok\)/);
        expect(ITEM_BOX).toMatch(/\.category\s*\{[^}]*color:\s*var\(--pmd-gold\)/);
        expect(ITEM_BOX).toMatch(/\.learners,\s*\.town\s*\{[^}]*color:\s*var\(--pmd-ok\)/);
        expect(MOVE_BOX).toMatch(/\.label\s*\{[^}]*color:\s*var\(--pmd-gold\)/);
        expect(MOVE_BOX).toMatch(/\.rank\s*\{[^}]*color:\s*var\(--pmd-gold-bright\)/);
        expect(MOVE_BOX).toMatch(/\.hint\s*\{[^}]*color:\s*var\(--pmd-ok\)/);
        expect(MOVE_BOX).not.toMatch(/(?<![-\w])(?:background|color):\s*(?:#[0-9a-f]{3,8}|rgba?\()/i);
        expect(BAG_ROW).not.toMatch(/(?<![-\w])(?:background|color):\s*(?:#[0-9a-f]{3,8}|rgba?\()/i);
    });

    it('dims secondary text (counts, PP) no further than 4.5:1', () => {
        const dims = [
            number(PANEL, /\.item-count\s*\{[^}]*opacity:\s*([\d.]+)/, 'count opacity'),
            number(BAG_ROW, /\n\s*\.count\s*\{[^}]*opacity:\s*([\d.]+)/, 'bag row count opacity'),
            number(MOVE_ROW, /\n\s*\.pp\s*\{[^}]*opacity:\s*([\d.]+)/, 'move row PP opacity'),
        ];
        for (const dim of dims) {
            for (const surface of rows) {
                expect(contrast(over(WHITE, dim, surface), surface)).toBeGreaterThanOrEqual(4.5);
            }
        }
    });

    it('rings the cursor row in a colour at least 3:1 against the panel (SC 1.4.11)', () => {
        expect(PANEL).toMatch(
            /\.menu-item\.selected\s*\{[^}]*outline:\s*2px solid var\(--pmd-gold\)/,
        );
        for (const surface of rows) {
            expect(contrast(hex(resolve('pmd-gold')), surface)).toBeGreaterThanOrEqual(3);
        }
    });

    it('keeps a disabled row apart from a live one, and still 3:1 on the panel', () => {
        // .menu-item:disabled is opacity 0.4 (with the cursor that says
        // not-allowed); its white text at that opacity against the panel is
        // the difference a player sees between it and a live row.
        const dim = number(PANEL, /\.menu-item:disabled\s*\{[^}]*opacity:\s*([\d.]+)/, 'disabled opacity');
        for (const end of ends) {
            const text = over(WHITE, dim, end);
            expect(contrast(WHITE, text)).toBeGreaterThan(2);
            expect(contrast(text, end)).toBeGreaterThanOrEqual(3);
        }
    });
});
