import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentFixture } from '@angular/core/testing';
import type { Listing, MarketPage } from '@singularity/pmd-contracts';
import {
    UI_DIALOG_HEIGHT_FRACTION,
    UI_DIALOG_WIDTH_FRACTION,
    UI_OVERLAY_GUTTER_PX,
    UI_SHORT_SCREEN_QUERY,
    UI_SHORT_WINDOW_MAX_HEIGHT_PX,
    UI_SHORT_WINDOW_QUERY,
    computeUiScaleVars,
} from '../../../../../../shared/config/ui-scale.config';
import { itemTileFit } from '../../../../../../shared/components/item-icon/item-tile-fit';
import { FakeMediaMatcher } from '../../../../../../../testing/fake-media-matcher';
import { enText } from '../../../../../../../testing/en-pack';
import { emptyVault, flush, marketStub, render, withdrawalsStub } from '../../../../../../../testing/trade-post-harness';
import type { TradePostDialogComponent } from '../trade-post-dialog.component';

/**
 * Room for the Market's shelf on a short window (operator, 2026-11-23): at
 * 1280x720 the Market showed ONE row of tiles, two listings a page ("Page 1
 * / 2" for four), under the subtitle, the toolbar, the search field and the
 * search's two-line hint. On a short window (`UI_SHORT_WINDOW_QUERY`, 800px
 * or less) the subtitle and the hint now fold: both are still read (the tab
 * panel's and the field's descriptions), and the hint is drawn in an info
 * tip after the box.
 *
 * Two halves, because jsdom has no layout:
 *
 * 1. The DOM, through the real dialog: what folds on a short window, that a
 *    screen reader still gets both texts, and that a tall window (390x844, a
 *    desktop at 1080p) keeps exactly the markup it had.
 * 2. The arithmetic, from the operator's measurement of main at 1280x720 and
 *    the stylesheets' own numbers (read from source, so an edit to either
 *    rule fails here until the sum is redone): the shelf's box and what
 *    `itemTileFit` makes of it. At 1280x720 that is at least two rows of two,
 *    four listings a page. At 844x390 the shelf only grows, so the page can
 *    only hold as many or more; at 390x844 nothing changes at all.
 */

// ── the DOM ──

function listing(id: number): Listing {
    return {
        id,
        sellerId: 9,
        sellerTeamName: 'Team Brine',
        kind: 'item',
        itemId: 'reviver_seed',
        qty: 2,
        pokemon: null,
        priceEach: 150,
        total: 300,
        status: 'active',
        expiresAt: '2026-09-20T12:00:00.000Z',
        createdAt: '2026-09-10T12:00:00.000Z',
        soldAt: null,
    };
}

function page(items: Listing[]): { data: MarketPage; source: 'server' } {
    return { data: { items, nextCursor: null, hasMore: false }, source: 'server' };
}

/** The three windows the brief names, as the two queries answer them. */
const WINDOWS = {
    '1280x720': { [UI_SHORT_WINDOW_QUERY]: true, [UI_SHORT_SCREEN_QUERY]: false },
    '844x390': { [UI_SHORT_WINDOW_QUERY]: true, [UI_SHORT_SCREEN_QUERY]: true },
    '390x844': { [UI_SHORT_WINDOW_QUERY]: false, [UI_SHORT_SCREEN_QUERY]: false },
} as const;

describe('Trade Post Market: room for the shelf on a short window', () => {
    let fixture: ComponentFixture<TradePostDialogComponent>;
    let element: HTMLElement;
    let media: FakeMediaMatcher;

    afterEach(() => vi.restoreAllMocks());

    async function openAt(window: keyof typeof WINDOWS): Promise<void> {
        media = new FakeMediaMatcher({ ...WINDOWS[window] });
        fixture = await render(
            marketStub({
                signedIn: true,
                browse: vi.fn().mockResolvedValue(page([1, 2, 3, 4].map(listing))),
                vault: async () => ({ data: { ...emptyVault, wallet: 1000 }, source: 'server' as const }),
            }),
            false,
            withdrawalsStub(),
            0,
            [media.provider()],
        );
        element = fixture.nativeElement as HTMLElement;
        await settle();
    }

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        await flush(fixture);
    }

    const subtitle = (): HTMLElement => element.querySelector<HTMLElement>('.tab-panel .subtitle')!;
    const panel = (): HTMLElement => element.querySelector<HTMLElement>('[role="tabpanel"]')!;
    const input = (): HTMLInputElement => element.querySelector<HTMLInputElement>('.search input[type="search"]')!;
    const hint = (): HTMLElement => element.querySelector<HTMLElement>('.search .hint')!;
    const tip = (): HTMLElement | null => element.querySelector<HTMLElement>('.search lib-info-tip');
    const tipTrigger = (): HTMLButtonElement => tip()!.querySelector<HTMLButtonElement>('button')!;

    it('folds the subtitle and the search hint at 1280x720, and both are still read', async () => {
        await openAt('1280x720');
        // The shelf is there, so this is the windowed case the room is for.
        expect(element.querySelectorAll('.grid [role="gridcell"]').length).toBeGreaterThan(0);

        expect(subtitle().classList.contains('sr-only')).toBe(true);
        expect(panel().getAttribute('aria-describedby')).toBe(subtitle().id);
        expect(subtitle().textContent!.trim()).toBe(enText('story.market.subtitle.market'));

        expect(hint().classList.contains('sr-only')).toBe(true);
        expect(input().getAttribute('aria-describedby')).toBe(hint().id);
        expect(hint().textContent!.trim()).toBe(enText('story.market.search.hint'));

        // Drawn for a sighted player in ngx-ui's info tip, on the field's line,
        // named for what it explains (never the bare "i").
        expect(tip()).not.toBeNull();
        expect(tipTrigger().getAttribute('aria-label')).toBe(enText('story.market.search.about'));
        expect(tip()!.querySelector('[role="tooltip"]')!.textContent!.trim()).toBe(
            enText('story.market.search.hint'),
        );
    });

    it('folds the same two on a phone held sideways (844x390)', async () => {
        await openAt('844x390');
        expect(subtitle().classList.contains('sr-only')).toBe(true);
        expect(hint().classList.contains('sr-only')).toBe(true);
        expect(tip()).not.toBeNull();
    });

    it('keeps the markup it had on a tall window (390x844, and any desktop over 800px)', async () => {
        await openAt('390x844');
        expect(subtitle().classList.contains('sr-only')).toBe(false);
        expect(hint().classList.contains('sr-only')).toBe(false);
        expect(input().getAttribute('aria-describedby')).toBe(hint().id);
        expect(tip()).toBeNull();
    });

    it('follows the window live: made taller, it unfolds; made shorter again, it folds', async () => {
        await openAt('1280x720');
        media.set(UI_SHORT_WINDOW_QUERY, false);
        await settle();
        expect(subtitle().classList.contains('sr-only')).toBe(false);
        expect(hint().classList.contains('sr-only')).toBe(false);
        expect(tip()).toBeNull();

        media.set(UI_SHORT_WINDOW_QUERY, true);
        await settle();
        expect(subtitle().classList.contains('sr-only')).toBe(true);
        expect(tip()).not.toBeNull();
    });

    it('is the 800px the brief names, in real viewport px', () => {
        expect(UI_SHORT_WINDOW_MAX_HEIGHT_PX).toBe(800);
        expect(UI_SHORT_WINDOW_QUERY).toBe('(max-height: 800px)');
    });
});

// ── the arithmetic ──

/** A stylesheet's source, from the app root locally or the monorepo root in CI. */
function source(path: string): string {
    const file = ['', 'apps/pmd-online']
        .map(prefix => join(process.cwd(), prefix, path))
        .find(existsSync)!;
    return readFileSync(file, 'utf8');
}

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(text: string, selector: string): string {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(text);
    if (!match) throw new Error(`no ${selector} rule`);
    return match[1];
}

const SHELL = source('src/app/features/town/ui/dialog/trade-post-dialog/trade-post-dialog.component.ts');
const MARKET_COUNTER = source(
    'src/app/features/town/ui/dialog/trade-post-dialog/market-counter/market-counter.component.ts',
);

/** One line of the shared small print (`_dialog-parts.scss`). */
function smallPrintLine(): number {
    const css = rule(source('src/styles/_dialog-parts.scss'), '.pmd-small-print.pmd-small-print');
    expect(css).toMatch(/calc\(11px \* var\(--ui-font-scale, 1\)\)/);
    expect(css).toMatch(/line-height:\s*1\.35;/);
    return 11 * 1.35;
}

/**
 * What the subtitle line costs the panel, from its rule: one line of
 * `font-size x line-height`, and the bottom margin. It is one line at 1280x720
 * (66 characters at 11 authored px across ~596).
 */
function subtitleCost(): number {
    expect(rule(SHELL, '.subtitle')).toMatch(/margin:\s*0 0 6px;/);
    return smallPrintLine() + 6;
}

/**
 * What the hint costs the search row, from its rules: the field column's gap
 * and at least ONE line of the hint (it is two at 1280x720; one is the floor
 * this proof counts on, so a wider pane or a shorter translation still
 * holds). Folded, it is `.sr-only` (absolutely positioned), so neither is
 * left, and the info tip's trigger (1.75em of 12px, 21) is shorter than the
 * input beside it (11 x 1.2 + 12 padding + 2 border, 27.2): the row is the
 * input's height either way.
 */
function hintCost(): number {
    const field = rule(MARKET_COUNTER, '.search-field');
    expect(field).toMatch(/gap:\s*var\(--ui-space-1, 2px\);/);
    const tipCss = rule(MARKET_COUNTER, '.search-tip');
    expect(tipCss).toMatch(/calc\(12px \* var\(--ui-font-scale, 1\)\)/);
    expect(1.75 * 12).toBeLessThan(11 * 1.2 + 12 + 2);
    return 2 + smallPrintLine();
}

/**
 * The Market's shelf at 1280x720 on main before the fold, in authored px,
 * from the operator's measurement (2026-11-23) and the frame's own numbers:
 *
 * - the pane: zoom 2 (`computeUiScaleVars`), so the frame is
 *   min(92dvh, 100dvh - 32) = 662.4 CSS px tall, 331.2 authored, its top at
 *   (720 - 662.4) / 2 = 28.8 CSS px;
 * - the shelf's top at y = 432 CSS px: 432 / 2 - 14.4 = 201.6 authored into
 *   the frame;
 * - the body's bottom: the frame's 1px edge, then the footer (the Post's live
 *   region, empty: 8 margin + 1 border + 8 padding + 14 notice + 6 padding,
 *   its -6 bottom margin taking the frame's own 6 back), 331.2 - 1 - 37 =
 *   293.2. That footer is the operator's "empty band of about 75 px under
 *   the pager" (37 x 2 = 74).
 *
 * So the shelf, the grid and its rail, was 293.2 - 201.6 = 91.6, and the
 * grid 91.6 less the rail's 2 + 24 = 65.6: one row of 46.
 */
const SHELF_TOP_CSS_PX = 432;
const FOOTER_AUTHORED = 8 + 1 + 8 + 14 + 6;
const FRAME_EDGE_AUTHORED = 1;
const RAIL_AUTHORED = 2 + 24;

/**
 * The grid's width at 1280x720: the frame's 96dvw over the zoom, less its
 * edges and its 8px padding a side, less the detail pane (clamp(180px, 36%,
 * 280px) of the shelf's row) and the 8px gap beside it.
 */
function gridWidth(magnification: number): number {
    const frame = Math.min(UI_DIALOG_WIDTH_FRACTION * 1280, 1280 - 2 * UI_OVERLAY_GUTTER_PX) / magnification;
    const row = frame - 2 * FRAME_EDGE_AUTHORED - 2 * 8;
    const pane = Math.min(280, Math.max(180, row * 0.36));
    return row - pane - 8;
}

describe('Trade Post Market: listings a page, by arithmetic', () => {
    const vars = computeUiScaleVars(1280, 720);
    const magnification = Number(vars['--ui-magnification']);

    it('starts from the pane the operator measured: zoom 2, full-size chrome, one row of two', () => {
        expect(magnification).toBe(2);
        // The chrome cap: at 720p nothing in the pane's padding shrinks.
        expect(Number(vars['--ui-pane-chrome'])).toBe(1);

        const frameCss = Math.min(UI_DIALOG_HEIGHT_FRACTION * 720, 720 - 2 * UI_OVERLAY_GUTTER_PX);
        const frameTop = (720 - frameCss) / 2;
        const shelfTop = (SHELF_TOP_CSS_PX - frameTop) / magnification;
        const bodyBottom = frameCss / magnification - FRAME_EDGE_AUTHORED - FOOTER_AUTHORED;
        expect(FOOTER_AUTHORED * magnification).toBeCloseTo(75, -1);

        const grid = bodyBottom - shelfTop - RAIL_AUTHORED;
        const before = itemTileFit({ width: gridWidth(magnification), height: grid }, 4)!;
        // What the screenshot shows: "Page 1 / 2" for four listings.
        expect(before.cols).toBe(2);
        expect(before.rows).toBe(1);
        expect(before.cols * before.rows).toBe(2);
    });

    it('holds at least four listings a page at 1280x720 once the subtitle and the hint fold', () => {
        const frameCss = Math.min(UI_DIALOG_HEIGHT_FRACTION * 720, 720 - 2 * UI_OVERLAY_GUTTER_PX);
        const frameTop = (720 - frameCss) / 2;
        const shelfTop = (SHELF_TOP_CSS_PX - frameTop) / magnification - subtitleCost() - hintCost();
        const bodyBottom = frameCss / magnification - FRAME_EDGE_AUTHORED - FOOTER_AUTHORED;
        const grid = bodyBottom - shelfTop - RAIL_AUTHORED;

        const after = itemTileFit({ width: gridWidth(magnification), height: grid }, 4)!;
        expect(after.cols).toBe(2);
        expect(after.rows).toBeGreaterThanOrEqual(2);
        expect(after.cols * after.rows).toBeGreaterThanOrEqual(4);
    });

    it('never holds fewer at 844x390: the fold only gives the shelf height, and the width is untouched', () => {
        // Whatever the shelf measured there before, it now measures that plus
        // the two folded lines, at the same width; a taller box is never
        // fewer rows (or other columns). Swept over every shelf a phone on
        // its side can have, wide pane or narrow.
        const gained = subtitleCost() + hintCost();
        for (let width = 140; width <= 700; width += 7) {
            for (let height = 1; height <= 200; height += 0.5) {
                const before = itemTileFit({ width, height }, 50)!;
                const after = itemTileFit({ width, height: height + gained }, 50)!;
                expect(after.cols).toBe(before.cols);
                expect(after.rows).toBeGreaterThanOrEqual(before.rows);
            }
        }
    });

    it('changes nothing at 390x844: it is taller than the short window, so neither query holds', () => {
        expect(844).toBeGreaterThan(UI_SHORT_WINDOW_MAX_HEIGHT_PX);
        expect(WINDOWS['390x844'][UI_SHORT_WINDOW_QUERY]).toBe(false);
    });
});
