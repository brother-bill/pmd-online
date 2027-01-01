import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentFixture } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { priceBoundsFor } from '@singularity/pmd-contracts';
import type { Listing, VaultResponse } from '@singularity/pmd-contracts';
import {
    UI_DIALOG_HEIGHT_FRACTION,
    UI_DIALOG_WIDTH_FRACTION,
    UI_OVERLAY_GUTTER_PX,
    UI_SHORT_SCREEN_QUERY,
    UI_SHORT_WINDOW_QUERY,
    computeUiScaleVars,
} from '../../../../../../shared/config/ui-scale.config';
import { PORTRAIT_DETAIL_QUERY } from '../../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { itemTileFit } from '../../../../../../shared/components/item-icon/item-tile-fit';
import { describeItem } from '../../../../../../shared/config/item-registry';
import { FakeMediaMatcher } from '../../../../../../../testing/fake-media-matcher';
import { enText } from '../../../../../../../testing/en-pack';
import { uiFontAdvances } from '../../../../../../../testing/ui-font-metrics';
import {
    emptyVault,
    flush,
    marketStub,
    render,
    tab,
    vaultItem,
    withdrawalsStub,
} from '../../../../../../../testing/trade-post-harness';
import type { TradePostDialogComponent } from '../trade-post-dialog.component';

/**
 * Room for the stall's pick shelf (operator, 2026-11-23): at 1920x1080,
 * Trade Post > Your stall > List something new showed ONE row of tiles, two
 * stacks a page ("Page 1 / 2" for four), and the detail pane beside it cut
 * its description ("Revives a fainted team member with full HP and half PP")
 * off at its foot, under the subtitle, four 73.6 px step-header cards (220
 * CSS px), the meter's own line and the toolbar. An empty band of ~95 CSS px
 * sat under the pager: the footer, the Post's live region.
 *
 * Every 16:9 screen gives the pane the same ~331 authored px of height, so
 * the fix is for every landscape window:
 *
 * - the meter shares the toolbar's line (`.stall-bar`);
 * - the shell makes the step header `compact` (half the padding and gaps,
 *   16px art);
 * - the shell folds the subtitle while a step header is up (`.sr-only`,
 *   still the tab panel's description).
 *
 * A portrait window (`PORTRAIT_DETAIL_QUERY`) has the height, and keeps the
 * step header and the subtitle as they were.
 *
 * Two halves, because jsdom has no layout:
 *
 * 1. The DOM, through the real dialog: what is compact and folded where,
 *    that a screen reader still gets the subtitle, and that the meter and
 *    the toolbar share one bar in reading order.
 * 2. The arithmetic, from the operator's measurement and the stylesheets'
 *    own numbers (read from source, so an edit to a rule fails here until the
 *    sum is redone), with the shipped font's advances for the line wraps.
 *    It covers the per-page pick count (main's 2, now 4 at 1920x1080 and
 *    never fewer at 1280x720 or 844x390) and the pane's height against its
 *    content down to the description.
 */

// ── the DOM ──

/** The e2e journey's Vault: four stacks. */
const STACKS: Partial<VaultResponse> = {
    items: [
        vaultItem(11, 'reviver_seed', 2),
        vaultItem(12, 'oran_berry', 12),
        vaultItem(13, 'heal_seed', 40),
        vaultItem(14, 'max_elixir', 1),
    ],
};

/** A listing of the player's own, still for sale. */
function listing(id: number): Listing {
    return {
        id,
        sellerId: 7,
        sellerTeamName: 'Team Tide',
        kind: 'item',
        itemId: 'oran_berry',
        qty: 1,
        pokemon: null,
        priceEach: 30,
        total: 30,
        status: 'active',
        expiresAt: '2026-09-20T12:00:00.000Z',
        createdAt: '2026-09-10T12:00:00.000Z',
        soldAt: null,
    };
}

/** The windows the brief names, as the three queries answer them. */
const WINDOWS = {
    '1920x1080': { [UI_SHORT_WINDOW_QUERY]: false, [UI_SHORT_SCREEN_QUERY]: false, [PORTRAIT_DETAIL_QUERY]: false },
    '1280x720': { [UI_SHORT_WINDOW_QUERY]: true, [UI_SHORT_SCREEN_QUERY]: false, [PORTRAIT_DETAIL_QUERY]: false },
    '844x390': { [UI_SHORT_WINDOW_QUERY]: true, [UI_SHORT_SCREEN_QUERY]: true, [PORTRAIT_DETAIL_QUERY]: false },
    '390x844': { [UI_SHORT_WINDOW_QUERY]: false, [UI_SHORT_SCREEN_QUERY]: false, [PORTRAIT_DETAIL_QUERY]: true },
} as const;

describe('Trade Post stall: room for the pick shelf', () => {
    let fixture: ComponentFixture<TradePostDialogComponent>;
    let element: HTMLElement;
    let media: FakeMediaMatcher;

    afterEach(() => vi.restoreAllMocks());

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        await flush(fixture);
    }

    const toggle = (key: string): HTMLButtonElement =>
        [...element.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')].find(
            button => button.textContent!.trim() === enText(key),
        )!;

    /** Your stall, on List something new, with the four stacks (and these listings up). */
    async function openPicksAt(window: keyof typeof WINDOWS, listings: Listing[] = []): Promise<void> {
        media = new FakeMediaMatcher({ ...WINDOWS[window] });
        fixture = await render(
            marketStub({
                signedIn: true,
                myListings: async () => ({
                    data: { items: listings, nextCursor: null, hasMore: false },
                    source: 'server' as const,
                }),
                vault: async () => ({ data: { ...emptyVault, wallet: 1000, ...STACKS }, source: 'server' as const }),
            }),
            false,
            withdrawalsStub(),
            0,
            [media.provider()],
        );
        element = fixture.nativeElement as HTMLElement;
        tab(element, 'stall').click();
        await settle();
        toggle('story.market.stall.mode.new').click();
        await settle();
    }

    const subtitle = (): HTMLElement => element.querySelector<HTMLElement>('.tab-panel .subtitle')!;
    const panel = (): HTMLElement => element.querySelector<HTMLElement>('[role="tabpanel"]')!;
    const summary = (): HTMLElement | null => element.querySelector<HTMLElement>('app-pmd-trade-summary');
    const picks = (): HTMLButtonElement[] => [
        ...element.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];

    it('at 1920x1080: a compact step header stands in for the subtitle, which is still read', async () => {
        await openPicksAt('1920x1080');
        expect(picks().length).toBeGreaterThan(0);

        expect(summary()).not.toBeNull();
        expect(summary()!.classList.contains('compact')).toBe(true);

        expect(subtitle().classList.contains('sr-only')).toBe(true);
        expect(panel().getAttribute('aria-describedby')).toBe(subtitle().id);
        expect(subtitle().textContent!.trim()).toBe(enText('story.market.subtitle.stall'));
    });

    it('at 1920x1080 with no step header (Your listings): the subtitle is drawn', async () => {
        await openPicksAt('1920x1080');
        toggle('story.market.list.listings').click();
        await settle();
        expect(summary()).toBeNull();
        expect(subtitle().classList.contains('sr-only')).toBe(false);

        // And back: the form's step header folds it again, live.
        toggle('story.market.stall.mode.new').click();
        await settle();
        expect(summary()).not.toBeNull();
        expect(subtitle().classList.contains('sr-only')).toBe(true);
    });

    it('puts the meter and the toolbar in one bar, in reading order', async () => {
        await openPicksAt('1920x1080');
        const bar = element.querySelector<HTMLElement>('.stall-bar')!;
        const meter = bar.querySelector('[role="meter"]')!;
        const toolbar = bar.querySelector('[role="toolbar"]')!;
        expect(meter).not.toBeNull();
        expect(toolbar).not.toBeNull();
        expect(meter.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(bar.querySelector('.full')).toBeNull();
        // Nothing else stands between the bar and the shelf.
        expect(bar.nextElementSibling!.tagName.toLowerCase()).toBe('app-pmd-item-shelf');
    });

    it('puts the full note between the meter and the toolbar, on a line of its own', async () => {
        // Three listings up fill a tier-1 stall.
        await openPicksAt('1920x1080', [1, 2, 3].map(listing));
        const bar = element.querySelector<HTMLElement>('.stall-bar')!;
        const meter = bar.querySelector('[role="meter"]')!;
        const note = bar.querySelector('.full[role="note"]')!;
        const toolbar = bar.querySelector('[role="toolbar"]')!;
        expect(note.textContent!.trim()).toBe(enText('story.market.stall.full'));
        expect(meter.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(note.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(rule(STALL, '.full')).toMatch(/flex:\s*1 0 100%;/);
    });

    it('at 1280x720 and 844x390: compact, the subtitle folded', async () => {
        for (const window of ['1280x720', '844x390'] as const) {
            await openPicksAt(window);
            expect(summary()!.classList.contains('compact'), window).toBe(true);
            expect(subtitle().classList.contains('sr-only'), window).toBe(true);
        }
    });

    it('at 390x844 (portrait): the step header and the subtitle are as they were', async () => {
        await openPicksAt('390x844');
        expect(summary()).not.toBeNull();
        expect(summary()!.classList.contains('compact')).toBe(false);
        expect(subtitle().classList.contains('sr-only')).toBe(false);
    });

    it('follows the window live: turned upright the cards and the line come back', async () => {
        await openPicksAt('1920x1080');
        media.set(PORTRAIT_DETAIL_QUERY, true);
        await settle();
        expect(summary()!.classList.contains('compact')).toBe(false);
        expect(subtitle().classList.contains('sr-only')).toBe(false);
        media.set(PORTRAIT_DETAIL_QUERY, false);
        await settle();
        expect(summary()!.classList.contains('compact')).toBe(true);
        expect(subtitle().classList.contains('sr-only')).toBe(true);
    });

    it('keeps the form reachable: a pick opens the pane on How many', async () => {
        await openPicksAt('1920x1080');
        picks()[0].focus();
        await settle();
        pressActivationKey(picks()[0], 'Enter');
        await settle();
        expect(document.activeElement?.closest('lib-game-stepper.qty')).not.toBeNull();
        expect(element.querySelector('.panel .panel-desc')!.textContent!.trim()).toBe(describeItem('reviver_seed'));
    });
});

// ── the arithmetic ──

/** A source file, from the app root locally or the monorepo root in CI. */
function source(path: string): string {
    const file = ['', 'apps/pmd-online'].map(prefix => join(process.cwd(), prefix, path)).find(existsSync)!;
    return readFileSync(file, 'utf8');
}

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(text: string, selector: string): string {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(text);
    if (!match) throw new Error(`no ${selector} rule`);
    return match[1];
}

const DIALOG = 'src/app/features/town/ui/dialog/trade-post-dialog';
const SHELL = source(`${DIALOG}/trade-post-dialog.component.ts`);
const STALL = source(`${DIALOG}/stall-counter/stall-counter.component.ts`);
const SUMMARY = source('src/app/shared/components/trade-summary/trade-summary.component.ts');
const SHELF = source('src/app/shared/components/item-icon/item-shelf.component.ts');
const RAIL = source('src/app/shared/components/cursor-list/pmd-cursor-rail.component.ts');

/** The pane's zoom and chrome ratio on a window, with the player's default size. */
function paneAt(width: number, height: number) {
    const vars = computeUiScaleVars(width, height);
    const magnification = Number(vars['--ui-magnification']);
    const chrome = Number(vars['--ui-pane-chrome']);
    const frameCss = Math.min(UI_DIALOG_HEIGHT_FRACTION * height, height - 2 * UI_OVERLAY_GUTTER_PX);
    const frameWidth = Math.min(UI_DIALOG_WIDTH_FRACTION * width, width - 2 * UI_OVERLAY_GUTTER_PX) / magnification;
    return { magnification, chrome, frameCss, frameTop: (height - frameCss) / 2, frameWidth };
}

/** One line of the shared small print (`_dialog-parts.scss`). */
function smallPrintLine(): number {
    const css = rule(source('src/styles/_dialog-parts.scss'), '.pmd-small-print.pmd-small-print');
    expect(css).toMatch(/calc\(11px \* var\(--ui-font-scale, 1\)\)/);
    expect(css).toMatch(/line-height:\s*1\.35;/);
    return 11 * 1.35;
}

/** The subtitle's line and margin, from its rule. */
function subtitleCost(): number {
    expect(rule(SHELL, '.subtitle')).toMatch(/margin:\s*0 0 6px;/);
    return smallPrintLine() + 6;
}

/**
 * The step header's height on the stall's form, and the space under it: the
 * cells are one row of four (the pane is over 560 px wide) and as tall as
 * the tallest, You give, which holds two lines: the good, with its art, and
 * the listing fee (one line: 127 px of text in a cell 126-130 px wide at the
 * fee the journey lists for is the widest it gets, and a two-line fee only
 * makes the saving larger, since compact shrinks every line's gap).
 */
function summaryCost(compact: boolean): number {
    const host = rule(SUMMARY, ':host');
    expect(host).toMatch(/font-size:\s*calc\(12px \* var\(--ui-font-scale, 1\)\);/);
    expect(host).toMatch(/line-height:\s*1\.2;/);
    expect(rule(SUMMARY, 'dt')).toMatch(/calc\(11px \* var\(--ui-font-scale, 1\)\)\);\s*line-height:\s*1\.2;/);
    const cell = rule(SUMMARY, compact ? ':host(.compact) .cell' : '.cell');
    const art = rule(SUMMARY, compact ? ':host(.compact) .art' : '.art');
    const padY = Number(/padding:\s*(\d+)px \d+px;/.exec(cell)![1]);
    const gap = Number(/gap:\s*(\d+)px;/.exec(cell)![1]);
    const artPx = Number(/height:\s*(\d+)px;/.exec(art)![1]);
    const border = 2;
    const dt = 11 * 1.2;
    const line = 12 * 1.2;
    const height = border + 2 * padY + dt + gap + Math.max(artPx, line) + gap + line;
    const under = rule(SHELL, compact ? '.summary.compact' : '.summary');
    return height + Number(/margin-bottom:\s*(\d+)px;/.exec(under)![1]);
}

/** A libGameBtn toggle's height: its 11px line, its padding (6 of chrome) and its 1px border. */
function toggleHeight(chrome: number): number {
    expect(rule(STALL, '.toggle')).toMatch(/line-height:\s*1;\s*padding:\s*var\(--ui-space-3, 6px\)/);
    return 11 + 2 * 6 * chrome + 2;
}

/** The meter's own line, from its rule: the words (its pips are 10 px, shorter). */
const METER_LINE = 11 * 1.3;

/**
 * What the meter and the toolbar cost the panel. Before: the meter's line
 * (its column held only it), its 6 of chrome under it, the toolbar and its 4
 * under it. After: one line, the taller of the two (the toggles), and the 4.
 */
function barCost(chrome: number, shared: boolean): number {
    if (!shared) return METER_LINE + 6 * chrome + toggleHeight(chrome) + 4 * chrome;
    const bar = rule(STALL, '.stall-bar');
    expect(bar).toMatch(/flex-wrap:\s*wrap;/);
    expect(bar).toMatch(/margin-bottom:\s*var\(--ui-space-2, 4px\);/);
    return Math.max(METER_LINE, toggleHeight(chrome)) + 4 * chrome;
}

/** The pager under the grid: 2 px over a chevron of 24 px of chrome, never under 44 real px in a pane. */
function railHeight(magnification: number, chrome: number): number {
    expect(RAIL).toMatch(/margin-top:\s*var\(--pmd-rail-gap, 2px\);/);
    expect(RAIL).toContain('height: var(--pmd-rail-box);');
    expect(RAIL).toContain(
        '--pmd-rail-box: max(calc(24px * var(--ui-font-scale, 1) * var(--ui-chrome, 1)), var(--pmd-rail-target, 0px), var(--ui-target-min, 24px));',
    );
    return 2 + Math.max(24 * chrome, 44 / magnification);
}

/** The shelf row's width, and the grid's share of it beside the pane (`clamp(180px, 36%, 280px)`). */
function rowWidths(frameWidth: number, chrome: number) {
    expect(rule(SHELF, '.panel')).toMatch(/flex:\s*0 0 var\(--pmd-shelf-panel-w, clamp\(180px, 36%, 280px\)\);/);
    const row = frameWidth - 2 - 2 * 8 * chrome;
    const pane = Math.min(280, Math.max(180, row * 0.36));
    return { row, pane, grid: row - pane - 8 * chrome };
}

const ADVANCES = uiFontAdvances();

/** A string's width in the shipped font at `px`. */
function textWidth(text: string, px: number): number {
    return [...text].reduce((sum, char) => sum + (ADVANCES.get(char.codePointAt(0)!) ?? 1) * px, 0);
}

/** Lines a paragraph wraps to at `width`, greedily by words, in the shipped font. */
function lines(text: string, px: number, width: number): number {
    let count = 1;
    let line = '';
    for (const word of text.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (line && textWidth(next, px) > width) {
            count++;
            line = word;
        } else {
            line = next;
        }
    }
    return count;
}

/**
 * The height a pane needs to show its content down to the foot of the
 * description inside its scroll region: its border and padding at both
 * edges (the region clips at the padding), the head (the 40px thumb beside
 * the title and the facts), the gap, the description. Wrapped at the pane's
 * width less its padding and a thin scrollbar.
 */
function paneToDescription(paneWidth: number, chrome: number, title: string, sub: string, description: string): number {
    expect(rule(SHELF, '.panel-title')).toMatch(/calc\(15px \* var\(--ui-font-scale, 1\)\);\s*line-height:\s*1\.1;/);
    // The facts and the description are the shared small print.
    for (const line of ['panel-sub', 'panel-desc']) expect(SHELF).toContain(`class="${line} pmd-small-print `);
    const print = smallPrintLine();
    const text = paneWidth - 2 - 2 * 10 * chrome - 6 * chrome;
    const beside = text - 40 - 8 * chrome;
    const head = Math.max(
        40,
        lines(title, 15, beside) * 15 * 1.1 + 2 * chrome + lines(sub, 11, beside) * print,
    );
    return 2 + 2 * 8 * chrome + head + 8 * chrome + lines(description, 11, text) * print;
}

/** The journey's first pick, as the pane says it. */
const TITLE = 'Reviver Seed ×2';
const SUB = enText('story.market.stall.pick.sub')
    .replace('{{min}}', String(priceBoundsFor('reviver_seed')!.min))
    .replace('{{max}}', String(priceBoundsFor('reviver_seed')!.max));
const DESCRIPTION = describeItem('reviver_seed');

/**
 * The operator's measurement of main at 1920x1080, in CSS px: the shelf's
 * top (its first row of tiles) at y = 722, that row's foot at 858, the
 * shelf's foot (the pager's) at 940, and the footer's empty band under it
 * to the frame's foot at ~1035.
 */
const GRID_TOP_CSS = 722;
const ROW_FOOT_CSS = 858;
const SHELF_FOOT_CSS = 940;

/**
 * The Market's measurement of main at 1280x720 (`market-shelf-room.spec.ts`):
 * its shelf's top at 432 CSS px, under the subtitle, its Show/Sort row (one
 * line of toggles and its 4), and the search row (the field, its 2 gap and
 * the two-line hint, beside the label) and its 6. Less those, it is the
 * height above the tab panel at 720p, which the stall shares; and the body's
 * foot, 331.2 less the frame's edge and the empty footer (37).
 */
const MARKET_SHELF_TOP_720_CSS = 432;
const BODY_FOOT_720 = 331.2 - 1 - 37;

describe('Trade Post stall: picks a page, by arithmetic', () => {
    const hd = paneAt(1920, 1080);
    const shelfTop1080 = (GRID_TOP_CSS - hd.frameTop) / hd.magnification;
    const shelfFoot1080 = (SHELF_FOOT_CSS - hd.frameTop) / hd.magnification;
    const widths1080 = rowWidths(hd.frameWidth, hd.chrome);

    /** What the three changes give the shelf, at a chrome ratio, with the subtitle drawn or not. */
    function saved(chrome: number, subtitleDrawn: boolean): number {
        return (
            (subtitleDrawn ? subtitleCost() : 0) +
            summaryCost(false) -
            summaryCost(true) +
            barCost(chrome, false) -
            barCost(chrome, true)
        );
    }

    it('starts from the pane the operator measured at 1920x1080: one row of two, a clipped description', () => {
        expect(hd.magnification).toBe(3);
        expect(hd.chrome).toBeCloseTo(2 / 3, 6);
        // The four cards: 73.6 authored, the "220 px" of the report.
        expect((summaryCost(false) - 8) * hd.magnification).toBeCloseTo(220, -1);
        // The first row of tiles is one tile tall, where the report has it.
        expect(Math.abs(GRID_TOP_CSS + 46 * hd.magnification - ROW_FOOT_CSS)).toBeLessThanOrEqual(3);

        const shelf = shelfFoot1080 - shelfTop1080;
        const grid = shelf - railHeight(hd.magnification, hd.chrome);
        const before = itemTileFit({ width: widths1080.grid, height: grid }, 4)!;
        // "Page 1 / 2" for four stacks.
        expect(before.cols).toBe(2);
        expect(before.rows).toBe(1);
        // And the pane, as tall as the shelf, clips its description's last
        // line at its foot: the report's "cut off at the pane's bottom edge".
        expect(paneToDescription(widths1080.pane, hd.chrome, TITLE, SUB, DESCRIPTION)).toBeGreaterThan(shelf);
    });

    it('holds at least four picks a page at 1920x1080, and the pane fits its description', () => {
        const shelf = shelfFoot1080 - shelfTop1080 + saved(hd.chrome, true);
        // The pager is counted even though four on one page hide it
        // (`hideSingle`): without it the grid only grows.
        const grid = shelf - railHeight(hd.magnification, hd.chrome);
        const after = itemTileFit({ width: widths1080.grid, height: grid }, 4)!;
        expect(after.cols).toBe(2);
        expect(after.rows).toBeGreaterThanOrEqual(2);
        expect(after.cols * after.rows).toBeGreaterThanOrEqual(4);
        // The pane fills the shelf's height (it is a stretched flex item
        // beside it, no max-height on a landscape window) and the content
        // down to the description fits; the form under it scrolls in the
        // pane's own shell.
        expect(rule(SHELF, '.panel')).not.toMatch(/max-height/);
        expect(paneToDescription(widths1080.pane, hd.chrome, TITLE, SUB, DESCRIPTION)).toBeLessThanOrEqual(shelf);
    });

    it('holds at least one full row at 1280x720, with the pane 42 px taller and its description unclipped', () => {
        const hdReady = paneAt(1280, 720);
        expect(hdReady.magnification).toBe(2);
        expect(hdReady.chrome).toBe(1);
        // Above the tab panel at 720p, from the Market's measurement less
        // its own rows, at full chrome.
        const marketRows = subtitleCost() + (toggleHeight(1) + 4) + (11 * 1.2 + 12 + 2 + 2 + 2 * 10 * 1.3 + 6);
        const abovePanel = (MARKET_SHELF_TOP_720_CSS - hdReady.frameTop) / hdReady.magnification - marketRows;
        // The same region at 1080p, from the stall's measurement: chrome only
        // makes it taller, so 720p's is the larger.
        const abovePanel1080 = shelfTop1080 - (subtitleCost() + summaryCost(false) + barCost(hd.chrome, false));
        expect(abovePanel).toBeGreaterThanOrEqual(abovePanel1080);

        const widths = rowWidths(hdReady.frameWidth, 1);
        const rail = railHeight(hdReady.magnification, 1);
        // The subtitle was already folded here (the short window).
        const before = BODY_FOOT_720 - (abovePanel + summaryCost(false) + barCost(1, false));
        const after = BODY_FOOT_720 - (abovePanel + summaryCost(true) + barCost(1, true));
        expect(after - before).toBeCloseTo(saved(1, false), 6);
        expect(after - before).toBeGreaterThan(42);

        const fitBefore = itemTileFit({ width: widths.grid, height: before - rail }, 4)!;
        const fitAfter = itemTileFit({ width: widths.grid, height: after - rail }, 4)!;
        expect(fitAfter.rows).toBeGreaterThanOrEqual(1);
        expect(fitAfter.cols * fitAfter.rows).toBeGreaterThanOrEqual(fitBefore.cols * fitBefore.rows);
        expect(paneToDescription(widths.pane, 1, TITLE, SUB, DESCRIPTION)).toBeLessThanOrEqual(after);
    });

    it('never holds fewer at 844x390: only height is gained, the width is untouched', () => {
        const gained = saved(paneAt(844, 390).chrome, false);
        expect(gained).toBeGreaterThan(0);
        for (let width = 140; width <= 700; width += 7) {
            for (let height = 1; height <= 200; height += 0.5) {
                const before = itemTileFit({ width, height }, 50)!;
                const after = itemTileFit({ width, height: height + gained }, 50)!;
                expect(after.cols).toBe(before.cols);
                expect(after.rows).toBeGreaterThanOrEqual(before.rows);
            }
        }
    });

    it('never costs a portrait window height: the bar wrapped is the old two lines less 2 of chrome', () => {
        // At 390x844 the step header and the subtitle are as they were; the
        // bar may wrap the toolbar under the meter, with the bar's 4 between
        // them instead of the old 6.
        const portrait = paneAt(390, 844);
        const wrapped = METER_LINE + 4 * portrait.chrome + toggleHeight(portrait.chrome) + 4 * portrait.chrome;
        expect(wrapped).toBeLessThanOrEqual(barCost(portrait.chrome, false));
    });

    it('fits the meter and both toggles on one line on every landscape window', () => {
        // The widest meter (ten slots, two-digit counts) and both toggles,
        // with their padding (8 of chrome a side), borders and the gaps.
        const meterText = enText('story.market.list.slots').replace('{{open}}', '10').replace('{{slots}}', '10');
        const meter = textWidth(meterText, 11) + 8 + 10 * 10 + 9 * 3;
        for (const [width, height] of [
            [1920, 1080],
            [1280, 720],
            [1366, 768],
            [2560, 1440],
            [844, 390],
        ] as const) {
            const { chrome, frameWidth } = paneAt(width, height);
            const toggles = ['story.market.list.listings', 'story.market.stall.mode.new']
                .map(key => textWidth(enText(key), 11) + 2 * 8 * chrome + 2)
                .reduce((sum, w) => sum + w + 4 * chrome, -4 * chrome);
            const line = meter + 12 * chrome + toggles;
            expect(line, `${width}x${height}`).toBeLessThanOrEqual(rowWidths(frameWidth, chrome).row);
        }
    });
});
