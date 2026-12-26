import { Component, signal } from '@angular/core';
import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PmdIconGridDirective } from '../cursor-list/pmd-icon-grid.directive';
import { PmdDialogFrameMotion } from '../dialog/pmd-dialog-frame/frame-height-smoother';
import { PmdItemTileFitDirective } from './item-tile-fit.directive';
import { ITEM_TILE_GAP, ITEM_TILE_HEIGHT, ITEM_TILE_MIN_WIDTH } from './item-tile-fit';

/**
 * A shelf of item tiles (`appPmdIconGrid` + `appPmdItemTileFit`, the Trade
 * Post counters, the Kecleon shop, Kangaskhan Storage) counts its page again
 * whenever its box changes, in BOTH directions.
 *
 * The bug (operator, 2026-11-23, `e2e/tests/trade-post.spec.ts`): the
 * Market opened at 1920x1080 showed its four listings on one page; the
 * window shrunk to 1280x720 with the dialog open, it showed two and "Page 1
 * / 2" with a second row's worth of room under them, for ten seconds and
 * more, where a Market OPENED at 1280x720 shows all four. The page had been
 * counted in a box the dialog only passed through on its way to the new size
 * (the old UI scale, the short window's folds not yet applied), and nothing
 * counted it again once the box was final.
 *
 * jsdom has no layout, so this spec is the layout: the grid's box is a
 * number the test sets, a tile is drawn at the `--pmd-tile-w` the fit
 * directive publishes (`ITEM_TILE_MIN_WIDTH` until it does) and
 * `ITEM_TILE_HEIGHT` tall, rows are a tile and a gap apart, and the
 * ResizeObserver is one the test delivers, or does not. The boxes are the
 * Market's (`market-shelf-room.spec.ts`): its grid is ~374 authored px wide
 * at 1280x720, 65.6 tall before the short window folds the subtitle and the
 * search hint and 115 after, and a little wider and ~116 tall at 1920x1080.
 */

/** The page the shelf shows: the tiles in it, and the window it counts in. */
interface Page {
    readonly tiles: number;
    readonly window: string | null;
    readonly pages: number;
}

@Component({
    standalone: true,
    selector: 'app-shelf-host',
    imports: [PmdIconGridDirective, PmdItemTileFitDirective, Grid, GridRow, GridCell, GridCellWidget],
    template: `
        <ul
            class="shelf"
            ngGrid
            focusMode="roving"
            rowWrap="nowrap"
            colWrap="continuous"
            #grid="appPmdIconGrid"
            [appPmdIconGrid]="items()"
            [appPmdItemTileFit]="items().length"
            ariaLabel="Listings">
            @for (row of grid.rows(); track row.index) {
            <li class="row" ngGridRow [rowIndex]="row.index">
                @for (slot of row.cells; track slot.item) {
                <span class="cell" ngGridCell [colIndex]="slot.column">
                    <button type="button" class="tile" ngGridCellWidget [attr.aria-label]="slot.item">
                        {{ slot.item }}
                    </button>
                </span>
                }
            </li>
            }
        </ul>
    `,
})
class ShelfHostComponent {
    readonly items = signal(Array.from({ length: 12 }, (_, i) => `listing-${i}`));
}

/** The same shelf inside a dialog frame, which says when its height came to rest. */
@Component({
    standalone: true,
    selector: 'app-framed-shelf-host',
    imports: [ShelfHostComponent],
    providers: [PmdDialogFrameMotion],
    template: `<app-shelf-host />`,
})
class FramedShelfHostComponent {}

/** A ResizeObserver the test delivers: every observer, every target it watches. */
class FakeResizeObserver {
    static readonly live = new Set<FakeResizeObserver>();
    readonly observed = new Set<Element>();

    constructor(private readonly callback: ResizeObserverCallback) {
        FakeResizeObserver.live.add(this);
    }

    observe(target: Element): void {
        this.observed.add(target);
        FakeResizeObserver.live.add(this);
    }

    unobserve(target: Element): void {
        this.observed.delete(target);
    }

    disconnect(): void {
        this.observed.clear();
    }

    /** One broadcast: each observer that watches something hears it. */
    static deliver(): void {
        for (const observer of [...FakeResizeObserver.live]) {
            if (observer.observed.size === 0) continue;
            const entries = [...observer.observed].map(target => ({ target }) as unknown as ResizeObserverEntry);
            observer.callback(entries, observer as unknown as ResizeObserver);
        }
    }
}

describe('a shelf of item tiles re-counts its page when its box changes, both ways', () => {
    /** The grid's laid-out box, in the pane's authored px. */
    const box = { width: 0, height: 0 };
    /** Animation frames asked for and not yet run. */
    let frames: FrameRequestCallback[] = [];
    let realRaf: typeof window.requestAnimationFrame;
    let realCancel: typeof window.cancelAnimationFrame;

    const isShelf = (el: Element) => el instanceof HTMLElement && el.classList.contains('shelf');
    const isRow = (el: Element) => el.getAttribute('role') === 'row';
    const isCell = (el: Element) => el.getAttribute('role') === 'gridcell';
    /** A tile is drawn at the width the fit published, or its minimum before that. */
    const tileWidth = (cell: Element) =>
        Number.parseFloat(cell.closest<HTMLElement>('.shelf')?.style.getPropertyValue('--pmd-tile-w') ?? '') ||
        ITEM_TILE_MIN_WIDTH;

    beforeEach(async () => {
        box.width = 0;
        box.height = 0;
        frames = [];
        FakeResizeObserver.live.clear();
        vi.stubGlobal('ResizeObserver', FakeResizeObserver);

        realRaf = window.requestAnimationFrame;
        realCancel = window.cancelAnimationFrame;
        window.requestAnimationFrame = (callback: FrameRequestCallback) => frames.push(callback);
        window.cancelAnimationFrame = (id: number) => {
            frames[id - 1] = () => undefined;
        };

        vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
            return isShelf(this) ? box.width : 0;
        });
        vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
            return isShelf(this) ? box.height : 0;
        });
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
            return isRow(this) || isCell(this) ? ITEM_TILE_HEIGHT : 0;
        });
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
            return isCell(this) ? tileWidth(this) : 0;
        });
        vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
            if (!isRow(this)) return 0;
            const rows = [...(this.parentElement?.children ?? [])].filter(isRow);
            return rows.indexOf(this) * (ITEM_TILE_HEIGHT + ITEM_TILE_GAP);
        });
        // The stylesheet's gaps (`--pmd-icon-gap`, 4 px at 1280x720), a fixed
        // cell (no min-width) and no row margins.
        const realStyle = window.getComputedStyle.bind(window);
        vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
            if (isShelf(el) || isRow(el) || isCell(el)) {
                return {
                    rowGap: `${ITEM_TILE_GAP}px`,
                    columnGap: `${ITEM_TILE_GAP}px`,
                    minWidth: '0px',
                    marginTop: '0px',
                    marginBottom: '0px',
                } as CSSStyleDeclaration;
            }
            return realStyle(el, pseudo);
        });

        await TestBed.configureTestingModule({ imports: [ShelfHostComponent, FramedShelfHostComponent] }).compileComponents();
    });

    afterEach(() => {
        window.requestAnimationFrame = realRaf;
        window.cancelAnimationFrame = realCancel;
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        FakeResizeObserver.live.clear();
    });

    function mount<T>(type: Type<T>): ComponentFixture<T> {
        const fixture = TestBed.createComponent(type);
        fixture.detectChanges();
        TestBed.tick();
        return fixture;
    }

    function shelf(fixture: ComponentFixture<unknown>): HTMLElement {
        return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.shelf')!;
    }

    function page(fixture: ComponentFixture<unknown>): Page {
        const grid = shelf(fixture);
        const host = fixture.debugElement.query(debug => debug.nativeElement === grid);
        return {
            tiles: grid.querySelectorAll('button.tile').length,
            window: grid.getAttribute('data-pmd-icon-window'),
            pages: host.injector.get(PmdIconGridDirective).pageCount(),
        };
    }

    /** Render what the last measurement changed, as Angular would before the next frame. */
    function render(fixture: ComponentFixture<unknown>): void {
        fixture.detectChanges();
        TestBed.tick();
    }

    /**
     * A browser frame in which the box is laid out at `width` x `height` and
     * the ResizeObserver reports it (and keeps reporting, as the tiles it
     * resized are watched too, until nothing moves).
     */
    function layOut(fixture: ComponentFixture<unknown>, width: number, height: number): void {
        box.width = width;
        box.height = height;
        for (let pass = 0; pass < 4; pass++) {
            FakeResizeObserver.deliver();
            render(fixture);
        }
    }

    /** Run the animation frames asked for so far, and the ones they ask for, rendering after each. */
    function runFrames(fixture: ComponentFixture<unknown>, count: number): void {
        for (let i = 0; i < count; i++) {
            const due = frames;
            frames = [];
            for (const callback of due) callback(0);
            render(fixture);
        }
    }

    it('counts two rows of two at 1280x720 and one row when the box only holds one', () => {
        const fixture = mount(ShelfHostComponent);
        layOut(fixture, 374, 115);
        expect(page(fixture)).toEqual({ tiles: 4, window: '2x2', pages: 3 });

        layOut(fixture, 374, 65.6);
        expect(page(fixture)).toEqual({ tiles: 2, window: '2x1', pages: 6 });
    });

    it('grows back: shrunk to one row and given the room again, it shows two rows again', () => {
        const fixture = mount(ShelfHostComponent);
        layOut(fixture, 374, 65.6);
        expect(page(fixture).tiles).toBe(2);

        layOut(fixture, 374, 115);
        expect(page(fixture)).toEqual({ tiles: 4, window: '2x2', pages: 3 });
    });

    it('follows width both ways too: more columns on a wider box, fewer on a narrower one', () => {
        const fixture = mount(ShelfHostComponent);
        layOut(fixture, 374, 115);
        expect(page(fixture).window).toBe('2x2');

        // Four tiles of at least 140 and their gaps fit 600.
        layOut(fixture, 600, 115);
        expect(page(fixture)).toEqual({ tiles: 8, window: '4x2', pages: 2 });
        expect(shelf(fixture).getAttribute('data-pmd-tile-cols')).toBe('4');

        layOut(fixture, 374, 115);
        expect(page(fixture)).toEqual({ tiles: 4, window: '2x2', pages: 3 });
        expect(shelf(fixture).getAttribute('data-pmd-tile-cols')).toBe('2');
    });

    it('shrinking the window: a count taken in a box it passed through is taken again once the layout settled', () => {
        // Open at 1920x1080: two rows of two.
        const fixture = mount(ShelfHostComponent);
        layOut(fixture, 380, 116);
        expect(page(fixture).tiles).toBe(4);

        // Shrink to 1280x720. The observer reports the box before the short
        // window's folds land (65.6: one row) ...
        window.dispatchEvent(new Event('resize'));
        layOut(fixture, 374, 65.6);
        expect(page(fixture).tiles).toBe(2);
        // ... and the box the folds leave (115) arrives with no report of
        // its own: the case the operator saw, one row and a row of room.
        box.height = 115;
        render(fixture);
        expect(page(fixture).tiles).toBe(2);

        // Two frames after the resize, the shelf counts the box it ended in.
        runFrames(fixture, 2);
        expect(page(fixture)).toEqual({ tiles: 4, window: '2x2', pages: 3 });
    });

    it('growing the window: the same, the other way', () => {
        const fixture = mount(ShelfHostComponent);
        layOut(fixture, 374, 65.6);
        expect(page(fixture).tiles).toBe(2);

        window.dispatchEvent(new Event('resize'));
        layOut(fixture, 374, 40);
        box.height = 165;
        render(fixture);
        expect(page(fixture).tiles).toBe(2);

        runFrames(fixture, 2);
        // floor((165 - 1 + 4) / 50) = 3 rows.
        expect(page(fixture)).toEqual({ tiles: 6, window: '2x3', pages: 2 });
    });

    it('waits the second frame: the first runs before the frame republishes the UI scale', () => {
        const fixture = mount(ShelfHostComponent);
        layOut(fixture, 374, 65.6);
        window.dispatchEvent(new Event('resize'));
        box.height = 115;
        runFrames(fixture, 1);
        expect(page(fixture).tiles).toBe(2);
        runFrames(fixture, 1);
        expect(page(fixture).tiles).toBe(4);
    });

    it('re-counts when the dialog frame it sits in comes to rest at a new height', () => {
        const fixture = mount(FramedShelfHostComponent);
        layOut(fixture, 374, 65.6);
        expect(page(fixture).tiles).toBe(2);

        // The frame eased to its new height and the last report was taken
        // mid-ease; its rest is the signal.
        box.height = 115;
        render(fixture);
        expect(page(fixture).tiles).toBe(2);
        fixture.debugElement.injector.get(PmdDialogFrameMotion).settled.update(count => count + 1);
        render(fixture);
        render(fixture);
        expect(page(fixture)).toEqual({ tiles: 4, window: '2x2', pages: 3 });

        // And down again.
        box.height = 65.6;
        fixture.debugElement.injector.get(PmdDialogFrameMotion).settled.update(count => count + 1);
        render(fixture);
        render(fixture);
        expect(page(fixture)).toEqual({ tiles: 2, window: '2x1', pages: 6 });
    });

    it('stops listening when the shelf is gone', () => {
        // The shelf's own listeners, not every frame a resize asks for: spec
        // files share a window, and another file's component may still listen.
        const added = vi.spyOn(window, 'addEventListener');
        const removed = vi.spyOn(window, 'removeEventListener');
        const resizers = (calls: readonly (readonly unknown[])[]) => calls.filter(([type]) => type === 'resize').map(([, listener]) => listener);
        const fixture = mount(ShelfHostComponent);
        layOut(fixture, 374, 115);
        const mine = resizers(added.mock.calls);
        expect(mine.length).toBeGreaterThan(0);
        fixture.destroy();
        const gone = resizers(removed.mock.calls);
        for (const listener of mine) expect(gone).toContain(listener);
        added.mockRestore();
        removed.mockRestore();
    });
});
