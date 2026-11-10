import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DialogPageInputService } from '../../../core/services/input/dialog-page-input.service';
import { PageOwnerService } from '../../../core/services/input/page-owner.service';
import { BALANCE } from '../../config/balance.config';
import { pullPageTrigger } from '../../../../testing/fake-gamepad';
import { PmdDialogFrameComponent } from '../dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorListDirective } from './pmd-cursor-list.directive';
import { PmdCursorRowDirective } from './pmd-cursor-row.directive';
import { PmdIconGridDirective } from './pmd-icon-grid.directive';

/**
 * ONE rule for who answers a page input (PgUp/PgDn, LT/RT): the ACTIVE page
 * owner of the pane input is driving (`PageOwnerService`).
 *
 * Before it, a list paged only once focus was inside it, and every tabbed
 * dialog opens with focus on its TAB — so the grid on screen did not page
 * until the player clicked its invisible host. These are the cases that
 * rule has to get right, in a real CDK pane with the real DialogService.
 */

const WINDOW = BALANCE.iconGridColumns * BALANCE.iconGridRows;
/** The lists' page size, as their templates state it. */
const LIST = 2;

/** A tabbed shop: a strip, and the selected tab's grid (only that one exists). */
@Component({
    standalone: true,
    imports: [
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        PmdIconGridDirective,
        Grid,
        GridRow,
        GridCell,
        GridCellWidget,
    ],
    template: `
        <app-pmd-dialog-frame title="Shop" scroll="none">
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                [tabs]="tabs"
                [selected]="tab()"
                (selectedChange)="tab.set($event)"
                ariaLabel="Shelves" />
            @if (tab() === 'berries') {
            <ul
                class="grid berries"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="continuous"
                #g="appPmdIconGrid"
                [appPmdIconGrid]="berries"
                ariaLabel="Berries">
                @for (row of g.rows(); track row.index) {
                <li ngGridRow [rowIndex]="row.index">
                    @for (slot of row.cells; track slot.item) {
                    <span ngGridCell [colIndex]="slot.column">
                        <button type="button" ngGridCellWidget (focus)="g.pointTo(slot.index)">
                            {{ slot.item }}
                        </button>
                    </span>
                    }
                </li>
                }
            </ul>
            } @else {
            <ul
                class="grid seeds"
                ngGrid
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="continuous"
                #g="appPmdIconGrid"
                [appPmdIconGrid]="seeds"
                ariaLabel="Seeds">
                @for (row of g.rows(); track row.index) {
                <li ngGridRow [rowIndex]="row.index">
                    @for (slot of row.cells; track slot.item) {
                    <span ngGridCell [colIndex]="slot.column">
                        <button type="button" ngGridCellWidget>{{ slot.item }}</button>
                    </span>
                    }
                </li>
                }
            </ul>
            }
            <button type="button" class="close" pmdDialogFooter>Close</button>
        </app-pmd-dialog-frame>
    `,
})
class TabbedShopComponent {
    readonly tabs = [
        { key: 'berries' as const, label: 'Berries' },
        { key: 'seeds' as const, label: 'Seeds' },
    ];
    readonly tab = signal<'berries' | 'seeds'>('berries');
    readonly berries = Array.from({ length: WINDOW * 3 }, (_, i) => `berry-${i}`);
    readonly seeds = Array.from({ length: WINDOW * 3 }, (_, i) => `seed-${i}`);
}

/**
 * Two lists in one frame, a search field, and a body that scrolls — every
 * other thing that could also claim the press.
 */
@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent, PmdCursorListDirective, PmdCursorRowDirective],
    template: `
        <app-pmd-dialog-frame title="Stall" scroll="none">
            <input type="search" class="search" aria-label="Search" />
            <div class="region" data-pmd-scroll-region>
                <button type="button" class="help">Help</button>
            </div>
            @for (name of names; track name) {
            <ul
                [class]="'list ' + name"
                [appPmdCursorList]="items"
                [pageSize]="2"
                [ariaLabel]="name"
                #list="appPmdCursorList">
                @for (slot of list.window(); track slot.item) {
                <li [appPmdCursorRow]="slot">
                    <button
                        type="button"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        (focus)="list.pointTo(slot.index)">
                        {{ name }} {{ slot.item }}
                    </button>
                </li>
                }
            </ul>
            }
            <button type="button" class="close" pmdDialogFooter>Close</button>
        </app-pmd-dialog-frame>
    `,
})
class TwoListComponent {
    readonly names = ['mine', 'vault'];
    readonly items = [0, 1, 2, 3, 4, 5];
}

/** A list on an overlay over the canvas — the hub's Bag, say. */
@Component({
    standalone: true,
    imports: [PmdCursorListDirective, PmdCursorRowDirective],
    template: `
        <ul class="list bag" [appPmdCursorList]="items" [pageSize]="2" arrowsOut="pass" #list="appPmdCursorList">
            @for (slot of list.window(); track slot.item) {
            <li [appPmdCursorRow]="slot"><button type="button" tabindex="-1">bag {{ slot.item }}</button></li>
            }
        </ul>
    `,
})
class OverlayComponent {
    readonly items = [0, 1, 2, 3, 4, 5];
}

describe('page owners — one rule for PgUp/PgDn and LT/RT', () => {
    let dialogs: DialogService;
    let restoreOffsetParent: () => void;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: LibGamepadService,
                    useValue: {
                        // The pad family a lib-game-glyph prints for.
                        deviceFamily: signal('xbox'),
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        buttonEvents: () => new Subject(),
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
            ],
        });
        dialogs = TestBed.inject(DialogService);
        // `focusablesIn` filters on offsetParent, which jsdom pins to null.
        const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
            configurable: true,
            get(this: HTMLElement) {
                return this.parentElement;
            },
        });
        restoreOffsetParent = () => {
            if (original) Object.defineProperty(HTMLElement.prototype, 'offsetParent', original);
        };
    });

    afterEach(() => {
        restoreOffsetParent();
        dialogs.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    function open<T>(component: new () => T): { instance: T; pane: HTMLElement } {
        const ref = dialogs.open(component);
        TestBed.tick();
        const panes = document.querySelectorAll<HTMLElement>('cdk-dialog-container');
        return { instance: ref.componentInstance as T, pane: panes[panes.length - 1] };
    }

    function press(key: string, target: Element = document.activeElement ?? document.body): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        TestBed.tick();
        return event;
    }

    function pull(direction: 1 | -1): void {
        pullPageTrigger(TestBed.inject(DialogPageInputService), direction);
        TestBed.tick();
    }

    /** The first item on screen in a list or grid. */
    function firstShown(root: Element, selector: string): string {
        return root.querySelector(`${selector} button`)!.textContent!.trim();
    }

    it('pages the visible grid from the TAB, by PgDn and by LT/RT, and leaves focus on the tab', () => {
        const { instance, pane } = open(TabbedShopComponent);
        const tab = pane.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')!;
        tab.focus();

        expect(press('PageDown').defaultPrevented).toBe(true);
        expect(firstShown(pane, '.berries')).toBe(`berry-${WINDOW}`);
        pull(1);
        expect(firstShown(pane, '.berries')).toBe(`berry-${WINDOW * 2}`);
        pull(-1);
        expect(firstShown(pane, '.berries')).toBe(`berry-${WINDOW}`);
        // Doc 29 §3.2: a turn moves DOM focus only when it was in the list.
        expect(document.activeElement).toBe(tab);

        // The other tab's grid did not exist until now, and is the one that pages.
        instance.tab.set('seeds');
        TestBed.tick();
        expect(pane.querySelector('.berries')).toBeNull();
        press('PageDown', pane.querySelector('[role="tab"][aria-selected="true"]')!);
        expect(firstShown(pane, '.seeds')).toBe(`seed-${WINDOW}`);
    });

    it('moves focus with the page when focus was in the grid', () => {
        const { pane } = open(TabbedShopComponent);
        pane.querySelector<HTMLElement>('.berries button')!.focus();
        press('PageDown');
        expect(firstShown(pane, '.berries')).toBe(`berry-${WINDOW}`);
        expect(document.activeElement?.textContent?.trim()).toBe(`berry-${WINDOW}`);
    });

    it('pages only the ACTIVE list of a two-list frame, wherever focus is', () => {
        const { pane } = open(TwoListComponent);
        const close = pane.querySelector<HTMLElement>('.close')!;
        close.focus();

        // Nothing selected yet: the frame's first list is the active one.
        press('PageDown');
        pull(1);
        expect(firstShown(pane, '.mine')).toBe(`mine ${LIST * 2}`);
        expect(firstShown(pane, '.vault')).toBe('vault 0');

        // Focus in the second list selects it…
        pane.querySelector<HTMLElement>('.vault button')!.focus();
        press('PageDown');
        expect(firstShown(pane, '.vault')).toBe(`vault ${LIST}`);
        // …and it stays the one that pages after focus leaves for the footer.
        close.focus();
        pull(1);
        expect(firstShown(pane, '.vault')).toBe(`vault ${LIST * 2}`);
        expect(firstShown(pane, '.mine')).toBe(`mine ${LIST * 2}`);
        expect(document.activeElement).toBe(close);
    });

    it('pages only the TOP dialog when two are stacked', () => {
        const under = open(TabbedShopComponent).pane;
        const over = open(TwoListComponent).pane;
        over.querySelector<HTMLElement>('.close')!.focus();

        press('PageDown');
        pull(1);
        expect(firstShown(over, '.mine')).toBe(`mine ${LIST * 2}`);
        expect(firstShown(under, '.berries')).toBe('berry-0');

        // …and focus left in the dialog underneath does not make it the pane.
        under.querySelector<HTMLElement>('.berries button')!.focus();
        pull(1);
        expect(firstShown(under, '.berries')).toBe('berry-0');
    });

    it('does not also scroll the pane: one press, one action', () => {
        const { pane } = open(TwoListComponent);
        const region = pane.querySelector<HTMLElement>('.region')!;
        let top = 0;
        Object.defineProperty(region, 'scrollHeight', { configurable: true, value: 1000 });
        Object.defineProperty(region, 'clientHeight', { configurable: true, value: 200 });
        Object.defineProperty(region, 'scrollTop', {
            configurable: true,
            get: () => top,
            set: (value: number) => (top = value),
        });
        pane.querySelector<HTMLElement>('.help')!.focus();

        press('PageDown');
        pull(1);
        expect(firstShown(pane, '.mine')).toBe(`mine ${LIST * 2}`);
        expect(region.scrollTop).toBe(0);
        expect(pane.querySelector('.mine')!.hasAttribute('data-pmd-page-owner')).toBe(true);
    });

    it('leaves a text field its own keys', () => {
        const { pane } = open(TwoListComponent);
        const search = pane.querySelector<HTMLElement>('.search')!;
        search.focus();
        expect(press('PageDown', search).defaultPrevented).toBe(false);
        expect(press('PageUp', search).defaultPrevented).toBe(false);
        expect(firstShown(pane, '.mine')).toBe('mine 0');
    });

    it('pages an overlay surface while it is live, and not after', () => {
        // The hub's Tab menu, the home editor and the world map: no CDK pane
        // and no claim, focus left on the canvas.
        const fixture = TestBed.createComponent(OverlayComponent);
        const host = fixture.nativeElement as HTMLElement;
        document.body.appendChild(host);
        fixture.detectChanges();
        const live = signal(true);
        const release = TestBed.inject(PageOwnerService).holdOverlay({ element: host, live });
        try {
            (document.activeElement as HTMLElement | null)?.blur();
            press('PageDown', document.body);
            fixture.detectChanges();
            expect(firstShown(host, '.bag')).toBe(`bag ${LIST}`);
            pull(1);
            fixture.detectChanges();
            expect(firstShown(host, '.bag')).toBe(`bag ${LIST * 2}`);
            expect(document.activeElement).toBe(document.body);

            live.set(false);
            pull(-1);
            fixture.detectChanges();
            expect(firstShown(host, '.bag')).toBe(`bag ${LIST * 2}`);
        } finally {
            release();
            fixture.destroy();
            host.remove();
        }
    });
});
