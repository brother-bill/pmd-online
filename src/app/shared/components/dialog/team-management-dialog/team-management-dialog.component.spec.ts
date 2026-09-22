import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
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

/**
 * What the grid actually focuses in a cell: its widget when it has one.
 * Both of this dialog's columns delegate now — the checkbox and the row
 * button — so a test that focused the cell itself would be steering a node
 * the grid's roving tabindex has parked at -1.
 */
function target(cell: HTMLElement): HTMLElement {
    return cell.querySelector<HTMLElement>('[ngGridCellWidget]') ?? cell;
}

/** The row's one control: press it and its action menu opens. */
function rowButton(row: HTMLElement): HTMLElement {
    return row.querySelector<HTMLElement>('.row-open')!;
}

/** The open action menu — portaled OUT of the dialog, so search the document. */
function menu(): HTMLElement | null {
    return document.querySelector<HTMLElement>('.pmd-row-menu:not([hidden])');
}

function menuItems(): HTMLElement[] {
    return [...(menu()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
}

function menuLabels(): string[] {
    return menuItems().map(item => item.querySelector('.item-label')!.textContent!.trim());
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
    let save: SaveStub;
    let session: SessionStub;
    const registryFailure = signal<{ key: string; status: number } | null>(null);
    const registrySyncStatus = signal({ pending: 0, retryAt: 0 });

    /** The party session, recorded: Make leader has to announce the switch. */
    interface SessionStub {
        isActive(): boolean;
        updateLocalStatus: ReturnType<typeof vi.fn>;
        reannounceIdentity: ReturnType<typeof vi.fn>;
    }

    /** The save calls the five row actions make, recorded rather than stubbed blind. */
    interface SaveStub {
        setLeader: ReturnType<typeof vi.fn>;
        moveToParty: ReturnType<typeof vi.fn>;
        moveToStorage: ReturnType<typeof vi.fn>;
        feedGummi: ReturnType<typeof vi.fn>;
        [key: string]: unknown;
    }

    beforeEach(async () => {
        registryFailure.set(null);
        registrySyncStatus.set({ pending: 0, retryAt: 0 });
        const entries = roster();
        save = {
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
            setLeader: vi.fn(() => Promise.resolve()),
            moveToParty: vi.fn(() => Promise.resolve(true)),
            moveToStorage: vi.fn(() => Promise.resolve()),
            feedableGummis: () =>
                Promise.resolve([{ itemId: 'gummi-blue', name: 'Blue Gummi' }]),
            feedGummi: vi.fn(() => Promise.resolve(2)),
        };
        session = {
            isActive: () => false,
            updateLocalStatus: vi.fn(),
            reannounceIdentity: vi.fn(() => Promise.resolve()),
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: TranslationService, useValue: transStub },
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                {
                    provide: RegistryService,
                    useValue: {
                        pendingPrizes: () => Promise.resolve([]),
                        failure: registryFailure,
                        syncStatus: registrySyncStatus,
                        refreshSyncStatus: () => Promise.resolve(),
                    },
                },
                { provide: PmdAuthService, useValue: { signedIn: () => false } },
                { provide: PartySessionService, useValue: session },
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

    it('prefers the queue state over the HTTP code, and names the retry time', () => {
        // The prod symptom: a 429 with a queue behind it. The number the
        // player can act on is "3 waiting until 14:05", not "429".
        // Relative to now, not a fixed wall-clock: the branch under test is
        // "the cooldown has not elapsed", and a literal date would decide
        // that by what time the suite happens to run.
        const retryAt = Date.now() + 60 * 60 * 1000;
        registryFailure.set({ key: 'story.register.sync.http_error', status: 429 });
        registrySyncStatus.set({ pending: 3, retryAt });
        tick();
        const notice = pane().querySelector<HTMLElement>('.notice[role="status"]')!;
        const clock = new Date(retryAt).toLocaleTimeString(undefined, {
            hour: '2-digit',
            minute: '2-digit',
        });
        expect(notice.textContent).toContain('3 still to file');
        expect(notice.textContent).toContain(clock);
        expect(notice.textContent).not.toContain('429');

        // A cooldown that has already elapsed is not a promise worth making.
        registrySyncStatus.set({ pending: 3, retryAt: 0 });
        tick();
        expect(notice.textContent).toContain('3 still to file');
        expect(notice.textContent).not.toContain(clock);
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
        // Two controls a row now — the Set-free checkbox and the row itself
        // — where the old markup charged six, all of them natively tabbable.
        expect(list().querySelectorAll('button, input').length).toBe(22);
    });

    it('carries NO inline action buttons on a row (owner, 2026-09-21)', async () => {
        // The five per-row `.pmd-button.action`s are what made the dialog
        // unusable on a phone. The row's only button is the row.
        expect(list().querySelectorAll('.pmd-button.action').length).toBe(0);
        expect(list().querySelectorAll('.row-open').length).toBe(12);
        for (const row of rows()) {
            expect(row.querySelectorAll('button').length).toBe(1);
        }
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
        expect(document.activeElement).toBe(target(cells[1]));

        press(document.activeElement!, 'ArrowLeft');
        tick();
        expect(document.activeElement).toBe(box);
    });

    it('walks up and down BETWEEN rows', async () => {
        const first = target(cellsOf(rows()[0])[1]);
        first.focus();
        tick();
        press(first, 'ArrowDown');
        tick();
        expect(document.activeElement).toBe(target(cellsOf(rows()[1])[1]));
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
        expect(document.activeElement).toBe(target(cellsOf(rows()[0])[1]));
    });

    it('backs into the previous page at its LAST row', async () => {
        await window(4);
        await turnPageDown();
        const top = target(cellsOf(rows()[0])[1]);
        top.focus();
        press(top, 'ArrowUp');
        await settle();
        expect(counter()).toBe('Page 1 / 3');
        expect(document.activeElement).toBe(target(cellsOf(rows()[3])[1]));
    });

    it('hands the arrow back to the dialog walk when there is no page to turn', async () => {
        // The pad has no Tab. If the grid clamps AND eats the key, a
        // controller can never leave the list — a 2.1.1 trap.
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        await window(12);
        expect(counter()).toBe('Page 1 / 1');

        const last = target(cellsOf(rows()[11])[1]);
        last.focus();
        press(last, 'ArrowDown');
        expect(walk).toHaveBeenCalledWith(1);

        const first = target(cellsOf(rows()[0])[1]);
        first.focus();
        press(first, 'ArrowUp');
        expect(walk).toHaveBeenCalledWith(-1);
    });

    // ─── the seam, and pad parity ───

    it('declares itself an arrow owner, so DialogService stops walking', async () => {
        // `role="grid"` is what ARROW_OWNER_SELECTOR matches. Without it the
        // capture-phase walk consumes the arrows before the grid sees them.
        expect(list().getAttribute('role')).toBe('grid');
        const cell = target(cellsOf(rows()[0])[1]);
        cell.focus();
        // The pad path IS the key path: LibGamepadService's d-pad reaches
        // here as `forwardToArrowOwner` re-dispatching a real keydown on the
        // focused element, which is exactly what this line does.
        press(cell, 'ArrowDown');
        tick();
        expect(document.activeElement).toBe(target(cellsOf(rows()[1])[1]));
    });

    it('gives every row the same TWO columns, so a column walk cannot fall through', async () => {
        // Seven, five of them action buttons, is what this used to be — and
        // the leader's missing party action needed a colSpan=2 placeholder
        // to keep the count even. With the actions in a menu there is
        // nothing left to be short of, leader included.
        expect(list().getAttribute('aria-colcount')).toBe('2');
        for (const row of rows()) {
            const spans = cellsOf(row).map(c => Number(c.getAttribute('colspan') ?? 1));
            expect(spans.reduce((a, b) => a + b, 0)).toBe(2);
        }
    });

    // ─── the row is a button, and its actions are a menu ───

    it('names the whole row on its one button, seal and held item included', async () => {
        const hero = rows().find(r => r.dataset['memberId'] === 'mon-0001')!;
        const label = rowButton(hero).getAttribute('aria-label')!;
        expect(label).toContain('Bulbasaur');
        expect(label).toContain('level 10');
        expect(label).toContain('leader');
        expect(label).toContain('Open actions menu');
        expect(rowButton(hero).getAttribute('aria-haspopup')).toBe('menu');
        expect(rowButton(hero).getAttribute('aria-expanded')).toBe('false');
    });

    it('opens a menu of the five actions, anchored to the row that was pressed', async () => {
        expect(menu()).toBeNull();
        await openMenu(rows()[0]);

        expect(menu()).not.toBeNull();
        expect(menu()!.getAttribute('role')).toBe('menu');
        expect(menuLabels()).toEqual([
            'Info',
            'Make leader',
            'Join the party',
            'Give a held item',
            'Feed a Gummi',
        ]);
        // Named after the row it belongs to — "Menu" over a fifty-row list
        // says nothing about WHICH row.
        const heading = document.getElementById(menu()!.getAttribute('aria-labelledby')!)!;
        expect(heading.textContent).toContain('Poliwag');
        expect(rowButton(rows()[0]).getAttribute('aria-expanded')).toBe('true');
        // …and it is up in the browser TOP LAYER, where it can be above a
        // dialog that is itself a popover (z-index cannot get there).
        expect(menu()!.closest('.cdk-overlay-container')).not.toBeNull();
        expect(pane().contains(menu())).toBe(false);
    });

    it('focuses the first item on open and walks the rest with the arrows', async () => {
        await openMenu(rows()[0]);
        expect(document.activeElement).toBe(menuItems()[0]);
        expect(menuItems()[0].getAttribute('tabindex')).toBe('0');

        press(document.activeElement!, 'ArrowDown');
        tick();
        expect(document.activeElement).toBe(menuItems()[1]);

        press(document.activeElement!, 'ArrowUp');
        tick();
        expect(document.activeElement).toBe(menuItems()[0]);

        // Wraps, so a pad with no Tab can always reach the last item.
        press(document.activeElement!, 'ArrowUp');
        tick();
        expect(document.activeElement).toBe(menuItems()[4]);
    });

    it('Escape closes the menu and puts focus back on the row, not on the dialog', async () => {
        const row = rows()[0];
        await openMenu(row);
        press(document.activeElement!, 'Escape');
        await settle();

        expect(menu()).toBeNull();
        expect(document.activeElement).toBe(rowButton(rows()[0]));
        expect(rowButton(rows()[0]).getAttribute('aria-expanded')).toBe('false');
        // The dialog is still there: the menu consumed the key rather than
        // letting CDK's dispatcher close the overlay underneath it.
        expect(pane().querySelector('.roster-list')).not.toBeNull();
        expect(row.isConnected).toBe(true);
    });

    it('runs Info, Lead, Join, Give and Feed on the row the menu was opened from', async () => {
        // Newest-first, so row 0 is mon-0012 — resting, holding nothing.
        const resting = () => rows()[0];
        expect(resting().dataset['memberId']).toBe('mon-0012');

        await chooseFromMenu(resting(), 'Make leader');
        expect(save.setLeader).toHaveBeenCalledWith('mon-0012');
        // …and says so: presence describes the LEADER, and only the identity
        // re-announce can move its species (a `vf` patch cannot — species is
        // not in `updateLocalStatus`'s allowlist), so without this a teammate
        // keeps dressing our ghost as the Pokemon we joined the party with.
        expect(session.reannounceIdentity).toHaveBeenCalled();

        await chooseFromMenu(resting(), 'Join the party');
        expect(save.moveToParty).toHaveBeenCalledWith('mon-0012');

        await chooseFromMenu(resting(), 'Feed a Gummi');
        expect(save.feedGummi).toHaveBeenCalledWith('mon-0012', 'gummi-blue');

        await chooseFromMenu(resting(), 'Give a held item');
        expect(dialog.panel()).toBe('give');
        pane().querySelector<HTMLElement>('.panel .back')!.click();
        await settle();

        await chooseFromMenu(resting(), 'Info');
        expect(dialog.panel()).toBe('details');
        expect(pane().querySelector('.roster-list')).toBeNull();
        expect(pane().querySelector('.panel-title')!.textContent).toContain('details');
    });

    it('returns from a sub-panel to the row the menu was opened from', async () => {
        await chooseFromMenu(rows()[2], 'Info');
        expect(dialog.panel()).toBe('details');

        pane().querySelector<HTMLElement>('.panel .back')!.click();
        await settle();

        expect(dialog.panel()).toBe('list');
        expect(document.activeElement).toBe(rowButton(rows()[2]));
    });

    it('refuses the leader its two impossible actions without hiding them', async () => {
        // aria-disabled, never the disabled attribute: the item keeps its
        // place, keeps focus, and the hint under it says why (doc 29 §3.2).
        const leader = rows().find(r => r.dataset['memberId'] === 'mon-0001')!;
        await openMenu(leader);

        expect(menuLabels().length).toBe(5);
        expect(menuItems().map(i => i.getAttribute('aria-disabled'))).toEqual([
            null,
            'true',
            'true',
            null,
            null,
        ]);
        expect(menuItems()[1].querySelector('.item-hint')!.textContent).toContain(
            'Already leading',
        );
        expect(menuItems().some(i => i.hasAttribute('disabled'))).toBe(false);

        // A refused item does nothing and leaves the menu open to choose again.
        menuItems()[1].click();
        await settle();
        expect(save.setLeader).not.toHaveBeenCalled();
        expect(menu()).not.toBeNull();
    });

    it('opens, walks, chooses and closes from a controller alone', async () => {
        // A real `setVirtualButton`, not a hand-rolled event: the pad path
        // through DialogService is the thing under test, and a synthesised
        // action event would skip exactly the layer that can be wrong.
        const pad = TestBed.inject(LibGamepadService);
        const pressPad = async (button: number) => {
            pad.setVirtualButton(button, true);
            pad.setVirtualButton(button, false);
            await settle();
        };

        rowButton(rows()[0]).focus();
        await pressPad(LibGamepadButton.A);
        expect(menu()).not.toBeNull();
        expect(document.activeElement).toBe(menuItems()[0]);

        // D-pad down reaches the menu because it declares itself an arrow
        // owner AND has claimed the pad — the claim is what scopes the walk
        // to a panel that is no longer inside the dialog's pane.
        await pressPad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(menuItems()[1]);

        // B closes the MENU. Without the claim it would close the dialog.
        await pressPad(LibGamepadButton.B);
        expect(menu()).toBeNull();
        expect(pane().querySelector('.roster-list')).not.toBeNull();
        expect(document.activeElement).toBe(rowButton(rows()[0]));

        // …and A on the row, then down + A, takes the action.
        await pressPad(LibGamepadButton.A);
        await pressPad(LibGamepadButton.DPAD_DOWN);
        await pressPad(LibGamepadButton.A);
        expect(menu()).toBeNull();
        expect(save.setLeader).toHaveBeenCalledWith('mon-0012');
    });

    it('declares the menu an arrow owner, so the dialog walk hands the keys over', async () => {
        // `data-pmd-arrow-owner` is what ARROW_OWNER_SELECTOR matches. Without
        // it, DialogService's capture-phase walk eats ArrowDown and moves
        // focus out of the menu entirely.
        await openMenu(rows()[0]);
        expect(menu()!.hasAttribute('data-pmd-arrow-owner')).toBe(true);
    });

    // ─── helpers that need the DOM above ───

    /** Activate a row the way a click, Enter, Space or the pad's A does. */
    async function openMenu(row: HTMLElement): Promise<void> {
        const button = rowButton(row);
        button.focus();
        button.click();
        await settle();
    }

    /** Open a row's menu and take one of its actions by label. */
    async function chooseFromMenu(row: HTMLElement, label: string): Promise<void> {
        await openMenu(row);
        const index = menuLabels().indexOf(label);
        expect(index, `no "${label}" in [${menuLabels().join(', ')}]`).toBeGreaterThanOrEqual(0);
        menuItems()[index].click();
        await settle();
    }

    function counter(): string {
        return pane().querySelector('app-pmd-cursor-rail .counter')!.textContent!.trim();
    }

    async function turnPageDown(): Promise<void> {
        const last = target(cellsOf(rows()[rows().length - 1])[1]);
        last.focus();
        press(last, 'ArrowDown');
        await settle();
    }
});
