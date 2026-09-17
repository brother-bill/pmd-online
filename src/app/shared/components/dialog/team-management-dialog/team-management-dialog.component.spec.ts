import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { RegistryService } from '../../../../core/services/registry/registry.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { applyRosterQuery } from '../../../lib/roster/roster-query';
import { TeamManagementDialogComponent } from './team-management-dialog.component';

/**
 * The Team & Guild Register as a LIST — the three playtest reports of
 * 2026-09-14, fenced.
 *
 * > "the pagination doesn't work because it says Page 1/1 no matter how long
 * >  the list is because the scrollbar is there allowing us to scroll"
 * > "the arrow keys stop moving along the grid list when it hits a checkbox"
 * > "we have to tab through every list item to get past the list"
 *
 * All three are one bug: the rows were not a widget, so nothing owned the
 * cursor, the tab order or the window. They are now an `@angular/aria` grid
 * with `PmdGridWindowDirective` on top (docs/design/29-retro-lists.md §7a),
 * and each complaint below has a test named after it.
 *
 * jsdom has no layout, so `(rowFit)` never fires here and the window is set
 * the way the measurement would set it — through the same entry point. What
 * the measurement itself computes is fenced in `row-fit.spec.ts`; what is
 * fenced here is everything downstream of the number.
 */

/** The real en.json, so a missing `story.register.*` key fails here. */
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
            String(params?.[name] ?? ''),
        ),
};

const SPECIES = [
    'Bulbasaur', 'Squirtle', 'Pikachu', 'Eevee', 'Machop', 'Geodude',
    'Zubat', 'Gastly', 'Cubone', 'Magnemite', 'Psyduck', 'Poliwag',
];

/** The twelve-Pokémon roster `scripts/probe-dialog-rows.cjs` seeds. */
function roster(): PmdRosterEntry[] {
    return SPECIES.map((species, i) => ({
        id: `mon-${String(i + 1).padStart(4, '0')}`,
        species,
        dexNo: i + 1,
        level: 10 + i,
        xp: 0,
        moves: ['Tackle'],
        heldItem: null,
        // mon-0001 leads, mon-0002 is the second party slot, the rest rest.
        partySlot: i === 0 ? 0 : i === 1 ? 1 : -1,
        isBossRecruit: false,
        recruitedAt: `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`,
    }));
}

function tick(): void {
    TestBed.inject(ApplicationRef).tick();
}

async function settle(): Promise<void> {
    for (let i = 0; i < 8; i++) await Promise.resolve();
    tick();
}

function pane(): HTMLElement {
    return document.querySelector<HTMLElement>('cdk-dialog-container')!;
}

function list(): HTMLElement {
    return pane().querySelector<HTMLElement>('.roster-list')!;
}

function rows(): HTMLElement[] {
    return [...list().querySelectorAll<HTMLElement>('[role="row"]')];
}

function cellsOf(row: HTMLElement): HTMLElement[] {
    return [...row.querySelectorAll<HTMLElement>('[role="gridcell"]')];
}

/** Everything a Tab press would visit inside the dialog, in DOM order. */
function tabbables(): HTMLElement[] {
    const selector =
        'a[href], button:not([disabled]), input:not([disabled]), ' +
        'select:not([disabled]), textarea:not([disabled]), [tabindex]';
    return [...pane().querySelectorAll<HTMLElement>(selector)].filter(el => el.tabIndex >= 0);
}

function press(target: Element, key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

/** Reach the component's own paging/window entry points. */
interface DialogInternals {
    onRowFit(rows: number): void;
    panel(): string;
}

describe('team & guild register — the roster is a grid', () => {
    let dialog: DialogInternals;
    const registryFailure = signal<{ key: string; status: number } | null>(null);

    beforeEach(async () => {
        registryFailure.set(null);
        const entries = roster();
        TestBed.configureTestingModule({
            providers: [
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: TranslationService, useValue: transStub },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: () =>
                            Promise.resolve({
                                heroRosterId: 'mon-0001',
                                partnerRosterId: 'mon-0002',
                                rankPoints: 0,
                            }),
                        getRosterCount: () => Promise.resolve(entries.length),
                        queryRoster: (query: Parameters<typeof applyRosterQuery>[1]) =>
                            Promise.resolve(applyRosterQuery(entries, query)),
                        getBag: () => Promise.resolve([]),
                    },
                },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                {
                    provide: RegistryService,
                    useValue: { pendingPrizes: () => Promise.resolve([]), failure: registryFailure },
                },
                { provide: PmdAuthService, useValue: { signedIn: () => false } },
                { provide: PartySessionService, useValue: { isActive: () => false } },
                {
                    provide: PortraitLoaderService,
                    useValue: {
                        getTraitsForVariant: () => Promise.resolve({ variant: null }),
                    },
                },
            ],
        });

        const ref = TestBed.inject(DialogService).open(TeamManagementDialogComponent);
        tick();
        await settle();
        dialog = ref.componentInstance as unknown as DialogInternals;
    });

    it('shows registry HTTP failures in the existing live status region and clears recovered failures', () => {
        registryFailure.set({ key: 'story.register.sync.http_error', status: 404 });
        tick();
        const notice = pane().querySelector<HTMLElement>('.notice[role="status"]')!;
        expect(notice.classList.contains('empty')).toBe(false);
        expect(notice.textContent).toContain('Guild Register could not sync (HTTP 404)');
        registryFailure.set(null);
        tick();
        expect(notice.classList.contains('empty')).toBe(true);
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    /** The window a measured `(rowFit)` would have installed. */
    async function window(size: number): Promise<void> {
        dialog.onRowFit(size);
        await settle();
    }

    // ─── "we have to tab through every list item to get past the list" ───

    it('is ONE tab stop, however many rows are on the page', async () => {
        expect(rows().length).toBe(12);
        expect(list().querySelectorAll('[tabindex="0"]').length).toBe(1);
        // Twelve rows × seven columns is what the old markup charged for the
        // same page — every control was natively tabbable.
        expect(list().querySelectorAll('button, input').length).toBeGreaterThan(12);
    });

    it('tabs from a row to the FOOTER in one press', async () => {
        const order = tabbables();
        const stop = order.findIndex(el => list().contains(el));
        expect(stop).toBeGreaterThanOrEqual(0);
        const next = order[stop + 1];
        expect(next).toBeTruthy();
        expect(pane().querySelector('.footer')!.contains(next)).toBe(true);
    });

    // ─── "the arrow keys stop moving ... when it hits a checkbox" ───

    it('walks left and right ACROSS a row, checkbox included', async () => {
        const row = rows()[1];
        const cells = cellsOf(row);
        const box = cells[0].querySelector<HTMLElement>('input[type="checkbox"]')!;
        box.focus();
        tick();
        expect(document.activeElement).toBe(box);

        press(box, 'ArrowRight');
        tick();
        // Out of the checkbox and onto the next control in the row — the
        // exact move that used to stop dead.
        expect(document.activeElement).toBe(cells[1]);

        press(cells[1], 'ArrowLeft');
        tick();
        expect(document.activeElement).toBe(box);
    });

    it('walks up and down BETWEEN rows', async () => {
        const first = cellsOf(rows()[0])[1];
        first.focus();
        tick();
        press(first, 'ArrowDown');
        tick();
        expect(document.activeElement).toBe(cellsOf(rows()[1])[1]);
        press(document.activeElement!, 'ArrowUp');
        tick();
        expect(document.activeElement).toBe(first);
    });

    it('keeps the story anchors out of the selection without a dead checkbox', async () => {
        // A natively disabled control cannot take focus, which would leave a
        // hole in the grid's first column. The anchors state the lock in
        // words instead — and those words are the reason, not "disabled".
        expect(list().querySelectorAll('.select-box').length).toBe(10);
        expect(list().querySelectorAll('.anchor-lock').length).toBe(2);
        // The default sort is newest-first, so find the anchor by id rather
        // than by position.
        const hero = rows().find(r => r.dataset['memberId'] === 'mon-0001')!;
        expect(cellsOf(hero)[0].textContent).toContain('anchors your story');
        expect(cellsOf(hero)[0].querySelector('input')).toBeNull();
    });

    // ─── "Page 1/1 no matter how long the list is" ───

    it('counts the WINDOW, not the 50-row data page', async () => {
        // Before: rosterPageSize is 50, so twelve entries are one page and
        // the counter says 1/1 while the frame shows a handful of them.
        expect(counter()).toBe('Page 1 / 1');

        await window(4);
        expect(rows().length).toBe(4);
        expect(counter()).toBe('Page 1 / 3');
    });

    it('numbers rows against the WHOLE roster, not the window', async () => {
        await window(4);
        expect(list().getAttribute('aria-rowcount')).toBe('12');
        expect(rows().map(r => r.getAttribute('aria-rowindex'))).toEqual(['1', '2', '3', '4']);

        await turnPageDown();
        expect(rows().map(r => r.getAttribute('aria-rowindex'))).toEqual(['5', '6', '7', '8']);
    });

    it('turns the page when the cursor runs off the bottom of the window', async () => {
        await window(4);
        await turnPageDown();
        expect(counter()).toBe('Page 2 / 3');
        // …and lands on the new page's FIRST row, in the column it left.
        expect(document.activeElement).toBe(cellsOf(rows()[0])[1]);
    });

    it('backs into the previous page at its LAST row', async () => {
        await window(4);
        await turnPageDown();
        const top = cellsOf(rows()[0])[1];
        top.focus();
        press(top, 'ArrowUp');
        await settle();
        expect(counter()).toBe('Page 1 / 3');
        expect(document.activeElement).toBe(cellsOf(rows()[3])[1]);
    });

    it('hands the arrow back to the dialog walk when there is no page to turn', async () => {
        // The pad has no Tab. If the grid clamps AND eats the key, a
        // controller can never leave the list — a 2.1.1 trap.
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        await window(12);
        expect(counter()).toBe('Page 1 / 1');

        const last = cellsOf(rows()[11])[1];
        last.focus();
        press(last, 'ArrowDown');
        expect(walk).toHaveBeenCalledWith(1);

        const first = cellsOf(rows()[0])[1];
        first.focus();
        press(first, 'ArrowUp');
        expect(walk).toHaveBeenCalledWith(-1);
    });

    // ─── the seam, and pad parity ───

    it('declares itself an arrow owner, so DialogService stops walking', async () => {
        // `role="grid"` is what ARROW_OWNER_SELECTOR matches. Without it the
        // capture-phase walk consumes the arrows before the grid sees them.
        expect(list().getAttribute('role')).toBe('grid');
        const cell = cellsOf(rows()[0])[1];
        cell.focus();
        // The pad path IS the key path: LibGamepadService's d-pad reaches
        // here as `forwardToArrowOwner` re-dispatching a real keydown on the
        // focused element, which is exactly what this line does.
        press(cell, 'ArrowDown');
        tick();
        expect(document.activeElement).toBe(cellsOf(rows()[1])[1]);
    });

    // ─── the rows are uniform because the expanders left them ───

    it('opens Info as a sub-panel instead of growing the row', async () => {
        const info = cellsOf(rows()[2])[2].querySelector<HTMLElement>('button')!;
        info.focus();
        info.click();
        await settle();

        expect(dialog.panel()).toBe('details');
        expect(pane().querySelector('.roster-list')).toBeNull();
        expect(pane().querySelector('.panel-title')!.textContent).toContain('details');
    });

    it('returns from a sub-panel to the control it was opened from', async () => {
        const info = cellsOf(rows()[2])[2].querySelector<HTMLElement>('button')!;
        info.focus();
        info.click();
        await settle();

        pane().querySelector<HTMLElement>('.panel .back')!.click();
        await settle();

        expect(dialog.panel()).toBe('list');
        const returned = document.activeElement as HTMLElement;
        expect(cellsOf(rows()[2])[2].contains(returned)).toBe(true);
        expect(returned.textContent?.trim()).toBe('Info');
    });

    it('gives every row the same seven columns, so a column walk cannot fall through', async () => {
        // The leader has no party action at all; its placeholder spans both
        // party columns rather than leaving the row short.
        for (const row of rows()) {
            const spans = cellsOf(row).map(c => Number(c.getAttribute('colspan') ?? 1));
            expect(spans.reduce((a, b) => a + b, 0)).toBe(7);
        }
    });

    // ─── helpers that need the DOM above ───

    function counter(): string {
        return pane().querySelector('app-pmd-cursor-rail .counter')!.textContent!.trim();
    }

    async function turnPageDown(): Promise<void> {
        const last = cellsOf(rows()[rows().length - 1])[1];
        last.focus();
        press(last, 'ArrowDown');
        await settle();
    }
});
