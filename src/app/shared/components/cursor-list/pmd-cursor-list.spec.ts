import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PmdCursorListDirective } from './pmd-cursor-list.directive';
import { PmdCursorRailComponent } from './pmd-cursor-rail.component';
import { PmdCursorRowDirective } from './pmd-cursor-row.directive';

/**
 * The cursor-list mechanism (docs/design/29-retro-lists.md).
 *
 * This is testable in jsdom precisely BECAUSE the pattern renders a slice
 * instead of scrolling one: the whole mechanism is index arithmetic and its
 * entire observable surface is DOM attributes and node counts. Nothing here
 * touches `offsetHeight`, `scrollTop`, `scrollIntoView` or a
 * `ResizeObserver` — all of which jsdom either stubs to 0 or does not
 * implement, and all of which the rejected "hide the scrollbar and call
 * scrollIntoView" design would have needed.
 */

/** The real en.json, so a missing `list_nav.*` key fails here. */
const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(p => join(process.cwd(), p))
    .find(existsSync);
const EN = JSON.parse(readFileSync(EN_JSON!, 'utf-8')) as Record<string, unknown>;

function lookup(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node;
}

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        lookup(key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) =>
            String(params?.[name] ?? '')),
};

interface Row {
    id: number;
    name: string;
    locked: boolean;
}

const TOTAL = 12;
const PAGE = 4;

@Component({
    standalone: true,
    imports: [PmdCursorListDirective, PmdCursorRowDirective, PmdCursorRailComponent],
    template: `
        <ul
            class="list"
            [appPmdCursorList]="items"
            #list="appPmdCursorList"
            [pageSize]="pageSize"
            ariaLabel="Test entries">
            @for (slot of list.window(); track slot.item.id) {
                <li [appPmdCursorRow]="slot">
                    <button
                        type="button"
                        class="row"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        [attr.aria-current]="slot.active ? 'true' : null"
                        [attr.aria-disabled]="slot.item.locked ? 'true' : null"
                        (focus)="list.pointTo(slot.index)"
                        (click)="activate(slot.item)">
                        {{ slot.item.name }}{{ slot.item.locked ? ' — Locked' : '' }}
                    </button>
                </li>
            }
        </ul>
        <app-pmd-cursor-rail [list]="list" />
    `,
})
class HostComponent {
    readonly pageSize: number = PAGE;
    /** Row 5 is locked — it must stay reachable, just not activatable. */
    readonly items: Row[] = Array.from({ length: TOTAL }, (_, i) => ({
        id: i,
        name: `Item ${i}`,
        locked: i === 5,
    }));
    activated: number | null = null;

    activate(row: Row): void {
        if (row.locked) return;
        this.activated = row.id;
    }
}

describe('appPmdCursorList', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HTMLElement;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [{ provide: TranslationService, useValue: transStub }],
        }).compileComponents();
        fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        host = fixture.nativeElement as HTMLElement;
        // Focus starts on the cursor row, as it does in the app: the list
        // only ever sees a keydown because a row inside it was focused.
        host.querySelector<HTMLButtonElement>('.row')!.focus();
        fixture.detectChanges();
    });

    function rows(): HTMLElement[] {
        return Array.from(host.querySelectorAll<HTMLElement>('.list li'));
    }

    function buttons(): HTMLButtonElement[] {
        return Array.from(host.querySelectorAll<HTMLButtonElement>('.row'));
    }

    /** The keys a player presses, delivered where the real ones land. */
    async function press(key: string): Promise<void> {
        const target = (document.activeElement as HTMLElement | null) ?? host.querySelector('.list')!;
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    /** aria-posinset of the first rendered row — where the window sits. */
    function windowStart(): number {
        return Number(rows()[0].getAttribute('aria-posinset'));
    }

    function counter(): string {
        return host.querySelector('.counter')!.textContent!.trim();
    }

    function chevrons(): HTMLButtonElement[] {
        return Array.from(host.querySelectorAll<HTMLButtonElement>('.chev'));
    }

    it('renders exactly pageSize rows, numbered against the WHOLE list', () => {
        // A window that renumbered positions relative to the slice would have
        // a screen reader say "1 of 4" for row 9.
        expect(rows()).toHaveLength(PAGE);
        expect(rows().map(r => r.getAttribute('aria-posinset'))).toEqual(['1', '2', '3', '4']);
        expect(rows().every(r => r.getAttribute('aria-setsize') === String(TOTAL))).toBe(true);
        expect(host.querySelector('.list')!.getAttribute('role')).toBe('list');
        expect(host.querySelector('.list')!.getAttribute('aria-label')).toBe('Test entries');
    });

    it('moves the window at the edge and NOT before', async () => {
        await press('ArrowDown');
        await press('ArrowDown');
        await press('ArrowDown');
        // Cursor is on the last VISIBLE row; nothing has moved yet.
        expect(windowStart()).toBe(1);
        expect(buttons()[3].getAttribute('aria-current')).toBe('true');

        await press('ArrowDown');
        // …and now it follows by exactly one row. Centring the cursor would
        // have churned the text under it on every one of those presses.
        expect(windowStart()).toBe(2);
        expect(rows()).toHaveLength(PAGE);
    });

    it('clamps at the top instead of wrapping to the end', async () => {
        await press('ArrowUp');
        expect(windowStart()).toBe(1);
        expect(buttons()[0].getAttribute('aria-current')).toBe('true');
        // Wrapping would make "▲ is hidden" and "Up goes to the bottom" true
        // at the same time, which is the one thing the chevrons must not do.
        expect(chevrons()[0].disabled).toBe(true);
    });

    it('clamps at the bottom too', async () => {
        await press('End');
        await press('ArrowDown');
        expect(buttons().at(-1)!.getAttribute('aria-current')).toBe('true');
        expect(windowStart()).toBe(TOTAL - PAGE + 1);
    });

    it('page jump snaps the window to a boundary and lands on its first row', async () => {
        await press('PageDown');
        // An unaligned offset after a jump is what makes the counter disagree
        // with the window.
        expect(windowStart()).toBe(PAGE + 1);
        expect(buttons()[0].getAttribute('aria-current')).toBe('true');
        expect(counter()).toBe('Page 2 / 3');

        await press('PageUp');
        expect(windowStart()).toBe(1);
        expect(counter()).toBe('Page 1 / 3');
    });

    it('Home and End reach the extremes and pull the window with them', async () => {
        await press('End');
        expect(windowStart()).toBe(TOTAL - PAGE + 1);
        expect(buttons().at(-1)!.getAttribute('aria-current')).toBe('true');

        await press('Home');
        expect(windowStart()).toBe(1);
        expect(buttons()[0].getAttribute('aria-current')).toBe('true');
    });

    it('is ONE tab stop: only the cursor row is tabbable', async () => {
        const tabbable = () => buttons().filter(b => b.getAttribute('tabindex') === '0');
        expect(tabbable()).toHaveLength(1);
        expect(tabbable()[0].getAttribute('aria-current')).toBe('true');
        await press('ArrowDown');
        expect(tabbable()).toHaveLength(1);
        expect(tabbable()[0].getAttribute('aria-current')).toBe('true');
    });

    it('re-focuses the cursor row after the window shifts', async () => {
        for (let i = 0; i < 4; i++) await press('ArrowDown');
        // The row the cursor landed on did not exist when the key was
        // pressed — focusing synchronously would have found nothing, and a
        // move DOM focus never follows is a move no screen reader hears.
        expect(document.activeElement?.textContent?.trim()).toBe('Item 4');
        expect((document.activeElement as HTMLElement).getAttribute('aria-current')).toBe('true');
    });

    it('keeps a locked row focusable and announced, but not activatable', async () => {
        await press('End');
        await press('Home');
        for (let i = 0; i < 5; i++) await press('ArrowDown');
        const cursorRow = document.activeElement as HTMLButtonElement;
        // aria-disabled, not [disabled]: index n must stay row n, or
        // aria-posinset desynchronises from the cursor.
        expect(cursorRow.getAttribute('aria-disabled')).toBe('true');
        expect(cursorRow.disabled).toBe(false);
        expect(cursorRow.textContent).toContain('Locked');
        cursorRow.click();
        expect(fixture.componentInstance.activated).toBeNull();
    });

    it('gives the chevrons real names and disables them at the ends', async () => {
        const [up, down] = chevrons();
        expect(up.getAttribute('aria-label')).toBe(lookup('list_nav.prev_page'));
        expect(down.getAttribute('aria-label')).toBe(lookup('list_nav.next_page'));
        // The glyph itself says nothing to a screen reader (4.1.2).
        expect(up.querySelector('.glyph')!.getAttribute('aria-hidden')).toBe('true');

        expect(up.disabled).toBe(true);
        expect(down.disabled).toBe(false);
        await press('End');
        expect(chevrons()[0].disabled).toBe(false);
        expect(chevrons()[1].disabled).toBe(true);
    });

    it('turns the page when a chevron is tapped, without stealing its focus', async () => {
        const next = chevrons()[1];
        next.focus();
        next.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(windowStart()).toBe(PAGE + 1);
        // Yanking focus into the list would mean the player cannot press ▼
        // twice — the one thing a paging control has to allow.
        expect(document.activeElement).toBe(next);
    });

    it('announces page changes only — never a cursor move', async () => {
        const live = () => host.querySelector('[role="status"]')!.textContent!.trim();
        expect(live()).toBe('');

        await press('ArrowDown');
        // Position is already carried by aria-posinset; a live region on
        // every arrow press is a torrent.
        expect(live()).toBe('');

        await press('PageDown');
        expect(live()).toBe('Page 2 of 3');
    });

    it('points the list at a description carrying page and total', () => {
        const id = host.querySelector('.list')!.getAttribute('aria-describedby');
        expect(id).toBeTruthy();
        expect(host.querySelector(`#${id}`)!.textContent!.trim()).toBe(
            'Page 1 of 3, 12 entries',
        );
    });

    it('the cursor follows focus without stealing it (click into the middle)', async () => {
        buttons()[2].focus();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(buttons()[2].getAttribute('aria-current')).toBe('true');
        // …and the next key press continues from there, not from row 0.
        await press('ArrowDown');
        expect(buttons()[3].getAttribute('aria-current')).toBe('true');
    });
});
