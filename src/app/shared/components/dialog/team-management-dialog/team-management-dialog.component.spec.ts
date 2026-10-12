import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DialogPageInputService } from '../../../../core/services/input/dialog-page-input.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { RegistryService } from '../../../../core/services/registry/registry.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { applyRosterQuery } from '../../../lib/roster/roster-query';
import { BALANCE } from '../../../config/balance.config';
import { PORTRAIT_DETAIL_QUERY } from '../../hover-detail/pmd-pointer-media.service';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { pullPageTrigger } from '../../../../../testing/fake-gamepad';
import { TeamManagementDialogComponent } from './team-management-dialog.component';

/**
 * The Team & Guild Register as a BOX — a party strip over a grid of icons,
 * the way mainline box storage reads (doc 29 §6f, 2026-10-12).
 *
 * It was a list of rows, and before that a list nobody could leave: the
 * three playtest reports of 2026-09-14 ("Page 1/1 no matter how long the
 * list is", "the arrow keys stop moving … when it hits a checkbox", "we have
 * to tab through every list item") are still fenced below, against the
 * grid, because a box is exactly where each of them could come back.
 *
 * jsdom has no layout, so the grid never MEASURES here: its columns are
 * `BALANCE.iconGridColumns`, and the store's page is set the way a measured
 * `(windowFit)` would set it, through the same entry point. What the
 * measurement computes is fenced in `row-fit.spec.ts` and
 * `pmd-icon-grid.spec.ts`; what is fenced here is everything downstream of
 * the number.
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

const COLS = BALANCE.iconGridColumns;

/**
 * Twelve Pokémon: mon-0001 leads, mon-0002 is the party's second slot, the
 * other ten rest in the box. Pikachu (mon-0003) is the doc's example cell —
 * registered, shiny, holding an Oran Berry.
 */
function roster(): PmdRosterEntry[] {
    return SPECIES.map((species, i) => ({
        id: `mon-${String(i + 1).padStart(4, '0')}`,
        species,
        dexNo: i + 1,
        level: 10 + i,
        xp: 0,
        moves: ['Tackle'],
        heldItem: i === 2 ? 'oran_berry' : null,
        registered: i === 2,
        shiny: i === 2,
        partySlot: i === 0 ? 0 : i === 1 ? 1 : -1,
        isBossRecruit: false,
        recruitedAt: `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`,
    }));
}

/** The box's order: newest first, the two party members not in it. */
const BOX_ORDER = roster()
    .filter(r => r.partySlot < 0)
    .reverse()
    .map(r => r.id);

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

function box(): HTMLElement {
    return pane().querySelector<HTMLElement>('.box-grid')!;
}

function strip(): HTMLElement {
    return pane().querySelector<HTMLElement>('.party-strip')!;
}

function boxRows(): HTMLElement[] {
    return [...box().querySelectorAll<HTMLElement>('[role="row"]')];
}

/** The box's cell buttons, in reading order — what the grid focuses. */
function boxCells(): HTMLElement[] {
    return [...box().querySelectorAll<HTMLElement>('.icon')];
}

function stripCells(): HTMLElement[] {
    return [...strip().querySelectorAll<HTMLElement>('.icon')];
}

/** A cell by roster id, wherever it is — strip or box. */
function cell(id: string): HTMLElement {
    const found = [...pane().querySelectorAll<HTMLElement>('.icon')].find(
        el => el.dataset['memberId'] === id,
    );
    if (!found) throw new Error(`no cell for ${id}`);
    return found;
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

function detailText(): string {
    return pane().querySelector('.detail')!.textContent!.replace(/\s+/g, ' ');
}

/** Reach the component's own paging entry point and sub-panel state. */
interface DialogInternals {
    onWindowFit(size: number): void;
    panel(): string;
    hoverDetail(): { title: string; subtitle?: string } | null;
}

describe('team & guild register — a party strip over a box of icons', () => {
    let dialog: DialogInternals;
    let save: SaveStub;
    let session: SessionStub;
    let media: FakeMediaMatcher;
    const registryFailure = signal<{ key: string; status: number } | null>(null);
    const registrySyncStatus = signal({ pending: 0, retryAt: 0 });
    const release = vi.fn(() => Promise.resolve());

    /** The party session, recorded: Make leader has to announce the switch. */
    interface SessionStub {
        isActive(): boolean;
        updateLocalStatus: ReturnType<typeof vi.fn>;
        reannounceIdentity: ReturnType<typeof vi.fn>;
    }

    /** The save calls the five actions make, recorded rather than stubbed blind. */
    interface SaveStub {
        setLeader: ReturnType<typeof vi.fn>;
        moveToParty: ReturnType<typeof vi.fn>;
        moveToStorage: ReturnType<typeof vi.fn>;
        feedGummi: ReturnType<typeof vi.fn>;
        removeFromRoster: ReturnType<typeof vi.fn>;
        [key: string]: unknown;
    }

    beforeEach(async () => {
        registryFailure.set(null);
        registrySyncStatus.set({ pending: 0, retryAt: 0 });
        release.mockClear();
        media = new FakeMediaMatcher();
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
            removeFromRoster: vi.fn((ids: string[]) =>
                Promise.resolve({ freed: ids, refused: [] }),
            ),
        };
        session = {
            isActive: () => false,
            updateLocalStatus: vi.fn(),
            reannounceIdentity: vi.fn(() => Promise.resolve()),
        };
        TestBed.configureTestingModule({
            providers: [
                media.provider(),
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: TranslationService, useValue: transStub },
                // The hover card's pad hints read ngx-translate directly.
                { provide: TranslateService, useValue: transStub },
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                {
                    provide: RegistryService,
                    useValue: {
                        pendingPrizes: () => Promise.resolve([]),
                        failure: registryFailure,
                        syncStatus: registrySyncStatus,
                        refreshSyncStatus: () => Promise.resolve(),
                        release,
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

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    /** The page a measured `(windowFit)` would have installed. */
    async function windowOf(size: number): Promise<void> {
        dialog.onWindowFit(size);
        await settle();
    }

    function counter(): string {
        return pane().querySelector('app-pmd-cursor-rail .counter')!.textContent!.trim();
    }

    /** Activate a cell the way a click, Enter, Space or the pad's A does. */
    async function pressCell(target: HTMLElement): Promise<void> {
        target.focus();
        target.click();
        await settle();
    }

    /** Open a cell's menu and take one of its actions by label. */
    async function chooseFromMenu(target: HTMLElement, label: string): Promise<void> {
        await pressCell(target);
        const index = menuLabels().indexOf(label);
        expect(index, `no "${label}" in [${menuLabels().join(', ')}]`).toBeGreaterThanOrEqual(0);
        menuItems()[index].click();
        await settle();
    }

    async function selectMode(): Promise<void> {
        pane().querySelector<HTMLElement>('.select-toggle')!.click();
        await settle();
    }

    // ─── the registry's notice line (unchanged by the box) ───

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

        registrySyncStatus.set({ pending: 3, retryAt: 0 });
        tick();
        expect(notice.textContent).toContain('3 still to file');
        expect(notice.textContent).not.toContain(clock);
    });

    // ─── the layout: a party strip over a box ───

    it('puts the party in a strip — leader first — and everyone else in the box', () => {
        expect(stripCells().map(c => c.dataset['memberId'])).toEqual(['mon-0001', 'mon-0002']);
        expect(boxCells().map(c => c.dataset['memberId'])).toEqual(BOX_ORDER);
        // Chips in words on the face, not a coloured border.
        expect(stripCells()[0].querySelector('.slot')!.textContent).toContain('LEAD');
        expect(stripCells()[1].querySelector('.slot')!.textContent).toContain('P1');
        expect(boxCells()[0].querySelector('.slot')).toBeNull();
    });

    it('draws every cell as a portrait with a level badge, chunked into rows', () => {
        expect(boxRows().length).toBe(Math.ceil(BOX_ORDER.length / COLS));
        for (const c of boxCells()) {
            expect(c.querySelector('app-pokemon-icon')).not.toBeNull();
            expect(c.querySelector('.level')!.textContent).toMatch(/^Lv\d+$/);
        }
        // Pikachu: shiny, holding, sealed — three markers, none of them a tint.
        const pikachu = cell('mon-0003');
        expect(pikachu.querySelector('.shiny')).not.toBeNull();
        expect(pikachu.querySelector('.held svg')).not.toBeNull();
        expect(pikachu.querySelector('app-registered-seal')).not.toBeNull();
    });

    it('is framed full-size, the icon-grid frame (doc 29 §6c)', () => {
        expect(pane().querySelector('app-pmd-dialog-frame')!.classList).toContain('size-full');
    });

    // ─── "we have to tab through every list item to get past the list" ───

    it('is ONE tab stop per grid, however many Pokémon are in the box', () => {
        expect(box().querySelectorAll('[tabindex="0"]').length).toBe(1);
        expect(strip().querySelectorAll('[tabindex="0"]').length).toBe(1);
        // One control a cell — no checkbox column, no inline actions.
        expect(box().querySelectorAll('button, input').length).toBe(BOX_ORDER.length);
        expect(box().querySelectorAll('.pmd-button.action').length).toBe(0);
    });

    it('tabs from the box to the FOOTER in one press', () => {
        const order = tabbables();
        const stop = order.findIndex(el => box().contains(el));
        expect(stop).toBeGreaterThanOrEqual(0);
        const next = order[stop + 1];
        expect(next).toBeTruthy();
        expect(pane().querySelector('.footer')!.contains(next)).toBe(true);
    });

    // ─── two-dimensional arrows ───

    it('walks Right along a row and Down between rows of the box', () => {
        const cells = boxCells();
        cells[0].focus();
        press(cells[0], 'ArrowRight');
        tick();
        expect(document.activeElement).toBe(cells[1]);
        press(cells[1], 'ArrowDown');
        tick();
        expect(document.activeElement).toBe(cells[1 + COLS]);
        press(document.activeElement!, 'ArrowUp');
        tick();
        expect(document.activeElement).toBe(cells[1]);
    });

    it('walks out of the party strip onto the box, and back up out of the box', () => {
        // Spied, not followed: the walk skips anything without an
        // offsetParent, and jsdom has no layout to give one.
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        stripCells()[0].focus();
        press(stripCells()[0], 'ArrowRight');
        tick();
        // Inside the strip the grid has the arrow.
        expect(document.activeElement).toBe(stripCells()[1]);
        expect(walk).not.toHaveBeenCalled();

        // Down has nowhere to go in a one-row grid: it walks on to the box
        // rather than being eaten (a pad has no Tab)…
        const down = press(stripCells()[1], 'ArrowDown');
        expect(walk).toHaveBeenLastCalledWith(1);
        expect(down.defaultPrevented).toBe(true);
        // …and so do Right off the last member and Left off the first.
        press(stripCells()[1], 'ArrowRight');
        expect(walk).toHaveBeenLastCalledWith(1);
        press(stripCells()[0], 'ArrowLeft');
        expect(walk).toHaveBeenLastCalledWith(-1);
        expect(walk).toHaveBeenCalledTimes(3);

        // Up off the box's first row walks back, there being no page before.
        boxCells()[0].focus();
        press(boxCells()[0], 'ArrowUp');
        expect(walk).toHaveBeenLastCalledWith(-1);
    });

    it('declares both grids arrow owners, so DialogService stops walking', () => {
        // `role="grid"` is what ARROW_OWNER_SELECTOR matches. The pad path IS
        // the key path: the d-pad reaches here as a re-dispatched keydown.
        expect(box().getAttribute('role')).toBe('grid');
        expect(strip().getAttribute('role')).toBe('grid');
    });

    // ─── "Page 1/1 no matter how long the list is" ───

    it('pages the box by the measured WINDOW, not the 50-row data page', async () => {
        expect(counter()).toBe('Page 1 / 1');
        await windowOf(COLS);
        expect(boxCells().length).toBe(COLS);
        expect(counter()).toBe(`Page 1 / ${Math.ceil(BOX_ORDER.length / COLS)}`);
    });

    it('numbers rows against the WHOLE box, not the page', async () => {
        await windowOf(2 * COLS);
        expect(box().getAttribute('aria-rowcount')).toBe(
            String(Math.ceil(BOX_ORDER.length / COLS)),
        );
        expect(boxRows().map(r => r.getAttribute('aria-rowindex'))).toEqual(['1', '2']);
        expect(boxCells()[1].closest('[role="gridcell"]')!.getAttribute('aria-colindex')).toBe(
            '2',
        );

        await turnPageDown();
        expect(boxRows().map(r => r.getAttribute('aria-rowindex'))).toEqual(['3']);
    });

    it('turns the page when the cursor runs off the bottom of the box', async () => {
        await windowOf(2 * COLS);
        await turnPageDown(1);
        expect(counter()).toBe('Page 2 / 2');
        // …and lands on the new page's FIRST row, in the column it left.
        expect(document.activeElement).toBe(boxCells()[1]);
        expect(document.activeElement!.getAttribute('data-member-id')).toBe(BOX_ORDER[2 * COLS + 1]);
    });

    it('backs into the previous page at its LAST row', async () => {
        await windowOf(2 * COLS);
        await turnPageDown();
        const top = boxCells()[0];
        top.focus();
        press(top, 'ArrowUp');
        await settle();
        expect(counter()).toBe('Page 1 / 2');
        expect(document.activeElement).toBe(boxCells()[COLS]);
    });

    it('hands the arrow back to the dialog walk when there is no page to turn', async () => {
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        const cells = boxCells();
        const last = cells[cells.length - 1];
        last.focus();
        press(last, 'ArrowDown');
        expect(walk).toHaveBeenCalledWith(1);
        press(last, 'ArrowRight');
        expect(walk).toHaveBeenLastCalledWith(1);
    });

    it('pages on LT/RT from anywhere in the dialog, with no focus step', async () => {
        await windowOf(COLS);
        // Focus is on the TAB — every tabbed dialog opens there — and the
        // trigger still pages the box (PageOwnerService, ticket 4).
        pane().querySelector<HTMLElement>('[role="tab"]')!.focus();
        pullPageTrigger(TestBed.inject(DialogPageInputService), 1);
        await settle();
        expect(counter()).toBe(`Page 2 / ${Math.ceil(BOX_ORDER.length / COLS)}`);
        expect(document.activeElement!.getAttribute('role')).toBe('tab');
    });

    it('pages on the rail chevron without taking focus off it', async () => {
        await windowOf(COLS);
        const next = pane().querySelectorAll<HTMLElement>('app-pmd-cursor-rail button.chev')[1];
        next.focus();
        next.click();
        await settle();
        expect(counter()).toBe(`Page 2 / ${Math.ceil(BOX_ORDER.length / COLS)}`);
        expect(document.activeElement).toBe(next);
    });

    // ─── names and details ───

    it('names every cell in words — the face draws nothing a label does not say', () => {
        expect(cell('mon-0003').getAttribute('aria-label')).toBe(
            'Pikachu, level 12, shiny, registered, holding Oran Berry',
        );
        expect(cell('mon-0001').getAttribute('aria-label')).toBe(
            'Bulbasaur, level 10, leading the party, not registered',
        );
        expect(cell('mon-0002').getAttribute('aria-label')).toBe(
            'Squirtle, level 11, in party, not registered',
        );
        expect(cell('mon-0001').getAttribute('aria-haspopup')).toBe('menu');
        expect(cell('mon-0001').getAttribute('aria-expanded')).toBe('false');
        // The face is a picture of the label, so it is not read twice.
        expect(cell('mon-0003').querySelector('app-pokemon-icon')!.getAttribute('aria-hidden')).toBe(
            'true',
        );
    });

    it('describes ONLY the cursor’s Pokémon, the leader until anyone is pointed at', () => {
        expect(pane().querySelectorAll('.detail').length).toBe(1);
        expect(detailText()).toContain('Bulbasaur');
        expect(detailText()).toContain('Lv 10');

        cell('mon-0003').focus();
        tick();
        const text = detailText();
        expect(text).toContain('Pikachu');
        expect(text).toContain('Lv 12');
        expect(text).toContain('Electric');
        expect(text).toContain('Static');
        expect(text).toContain('Oran Berry');
        expect(text).toContain('Registered');
        expect(text).not.toContain('Bulbasaur');
        // The cursor cell is marked, alongside the focus ring — and it is
        // the ONLY marked cell, strip and box together.
        expect(cell('mon-0003').classList).toContain('pmd-cursor-active');
        expect(pane().querySelectorAll('.icon.pmd-cursor-active').length).toBe(1);
    });

    it('follows a mouse hover, but not a tap (doc 29 §3.4)', () => {
        const target = cell('mon-0004');
        const enter = (pointerType: string) => {
            const event = new Event('pointerenter');
            Object.defineProperty(event, 'pointerType', { value: pointerType });
            target.dispatchEvent(event);
            tick();
        };
        enter('touch');
        expect(detailText()).not.toContain('Eevee');
        enter('mouse');
        expect(detailText()).toContain('Eevee');
    });

    it('puts the detail pane beside the box, and under it on a portrait phone', () => {
        const area = pane().querySelector<HTMLElement>('.box-area')!;
        expect(area.classList.contains('portrait')).toBe(false);
        media.set(PORTRAIT_DETAIL_QUERY, true);
        tick();
        expect(pane().querySelector('.box-area')!.classList.contains('portrait')).toBe(true);
        // Under, in DOM order too: the pane follows the box.
        const detail = pane().querySelector('.detail')!;
        expect(box().compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('hangs the hover card on both grids, off the same cursor as the pane', () => {
        // The card itself (timers, the top layer) is fenced in the directive's
        // own spec and storage's; what this dialog owes it is the detail.
        // Only the box pages — the strip is no page owner, or LT/RT would
        // find it first in the document and page nothing.
        expect(box().hasAttribute('data-pmd-page-owner')).toBe(true);
        cell('mon-0003').focus();
        tick();
        expect(strip().hasAttribute('data-pmd-page-owner')).toBe(false);
        expect(dialog.hoverDetail()!.title).toBe('Pikachu');
        expect(dialog.hoverDetail()!.subtitle).toContain('Lv 12');
        expect(dialog.hoverDetail()!.subtitle).toContain('Registered');
    });

    it('drops the hover card when its Pokémon is paged off the screen', async () => {
        await windowOf(COLS);
        // A resting MOUSE on the cell, and a chevron press: focus is on the
        // chevron, so nothing follows the turn into the new page.
        const hover = new Event('pointerenter');
        Object.defineProperty(hover, 'pointerType', { value: 'mouse' });
        cell(BOX_ORDER[1]).dispatchEvent(hover);
        tick();
        expect(dialog.hoverDetail()!.title).toBe('Psyduck');
        const next = pane().querySelectorAll<HTMLElement>('app-pmd-cursor-rail button.chev')[1];
        next.focus();
        next.click();
        await settle();
        // Not the leader in Psyduck's place: a card describing somebody else
        // where a cell used to be. Null is what dismisses it.
        expect(dialog.hoverDetail()).toBeNull();
        // The pane, which is not anchored to anything, still has a subject.
        expect(detailText()).toContain('Bulbasaur');
    });

    // ─── a cell's actions are a menu ───

    it('opens a menu of the five actions, anchored to the cell that was pressed', async () => {
        expect(menu()).toBeNull();
        await pressCell(boxCells()[0]);

        expect(menu()).not.toBeNull();
        expect(menu()!.getAttribute('role')).toBe('menu');
        expect(menuLabels()).toEqual([
            'Info',
            'Make leader',
            'Join the party',
            'Give a held item',
            'Feed a Gummi',
        ]);
        const heading = document.getElementById(menu()!.getAttribute('aria-labelledby')!)!;
        expect(heading.textContent).toContain('Poliwag');
        expect(boxCells()[0].getAttribute('aria-expanded')).toBe('true');
        expect(menu()!.closest('.cdk-overlay-container')).not.toBeNull();
        expect(pane().contains(menu())).toBe(false);
    });

    it('focuses the first item on open and walks the rest with the arrows', async () => {
        await pressCell(boxCells()[0]);
        expect(document.activeElement).toBe(menuItems()[0]);
        press(document.activeElement!, 'ArrowDown');
        tick();
        expect(document.activeElement).toBe(menuItems()[1]);
        press(document.activeElement!, 'ArrowUp');
        tick();
        press(document.activeElement!, 'ArrowUp');
        tick();
        // Wraps, so a pad with no Tab can always reach the last item.
        expect(document.activeElement).toBe(menuItems()[4]);
    });

    it('Escape closes the menu and puts focus back on the CELL, not on the dialog', async () => {
        const target = boxCells()[3];
        await pressCell(target);
        press(document.activeElement!, 'Escape');
        await settle();

        expect(menu()).toBeNull();
        expect(document.activeElement).toBe(target);
        expect(target.getAttribute('aria-expanded')).toBe('false');
        expect(pane().querySelector('.box-grid')).not.toBeNull();
    });

    it('runs Info, Lead, Join, Give and Feed on the cell the menu was opened from', async () => {
        const resting = () => cell('mon-0012');

        await chooseFromMenu(resting(), 'Make leader');
        expect(save.setLeader).toHaveBeenCalledWith('mon-0012');
        // Presence describes the LEADER; only the identity re-announce can
        // move its species, so without this a teammate keeps the old ghost.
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
        expect(pane().querySelector('.box-grid')).toBeNull();
        expect(pane().querySelector('.panel-title')!.textContent).toContain('details');
    });

    it('offers Rest, not Join, on a party member in the strip', async () => {
        await chooseFromMenu(cell('mon-0002'), 'Send to rest');
        expect(save.moveToStorage).toHaveBeenCalledWith('mon-0002');
    });

    it('returns from Info to the cell the menu was opened from', async () => {
        await chooseFromMenu(boxCells()[5], 'Info');
        expect(dialog.panel()).toBe('details');

        pane().querySelector<HTMLElement>('.panel .back')!.click();
        await settle();

        expect(dialog.panel()).toBe('list');
        expect(document.activeElement).toBe(cell(BOX_ORDER[5]));
        expect(detailText()).toContain(SPECIES[Number(BOX_ORDER[5].slice(4)) - 1]);
    });

    it('returns from Info to the PAGE it was opened on', async () => {
        await windowOf(COLS);
        await turnPageDown();
        expect(counter()).toBe(`Page 2 / ${Math.ceil(BOX_ORDER.length / COLS)}`);
        await chooseFromMenu(boxCells()[0], 'Info');
        pane().querySelector<HTMLElement>('.panel .back')!.click();
        await settle();
        expect(counter()).toBe(`Page 2 / ${Math.ceil(BOX_ORDER.length / COLS)}`);
        expect(document.activeElement).toBe(cell(BOX_ORDER[COLS]));
    });

    it('refuses the leader its two impossible actions without hiding them', async () => {
        await pressCell(cell('mon-0001'));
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
        menuItems()[1].click();
        await settle();
        expect(save.setLeader).not.toHaveBeenCalled();
        expect(menu()).not.toBeNull();
    });

    it('opens, walks, chooses and closes from a controller alone', async () => {
        const pad = TestBed.inject(LibGamepadService);
        const pressPad = async (button: number) => {
            pad.setVirtualButton(button, true);
            pad.setVirtualButton(button, false);
            await settle();
        };

        boxCells()[0].focus();
        await pressPad(LibGamepadButton.A);
        expect(menu()).not.toBeNull();
        expect(document.activeElement).toBe(menuItems()[0]);

        await pressPad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(menuItems()[1]);

        // B closes the MENU. Without the claim it would close the dialog.
        await pressPad(LibGamepadButton.B);
        expect(menu()).toBeNull();
        expect(pane().querySelector('.box-grid')).not.toBeNull();
        expect(document.activeElement).toBe(boxCells()[0]);

        await pressPad(LibGamepadButton.A);
        await pressPad(LibGamepadButton.DPAD_DOWN);
        await pressPad(LibGamepadButton.A);
        expect(menu()).toBeNull();
        expect(save.setLeader).toHaveBeenCalledWith('mon-0012');
    });

    it('declares the menu an arrow owner, so the dialog walk hands the keys over', async () => {
        await pressCell(boxCells()[0]);
        expect(menu()!.hasAttribute('data-pmd-arrow-owner')).toBe(true);
    });

    // ─── Set free: a select mode, a count, a confirm ───

    it('marks cells in select mode instead of opening their menu', async () => {
        const free = () => pane().querySelector<HTMLButtonElement>('.free')!;
        expect(free().textContent!.trim()).toBe('Set free (0)');
        expect(free().disabled).toBe(true);

        await selectMode();
        expect(pane().querySelector('.select-toggle')!.getAttribute('aria-pressed')).toBe('true');
        expect(pane().querySelector('.hint')!.textContent).toContain('Select mode');
        const target = cell('mon-0005');
        expect(target.getAttribute('aria-pressed')).toBe('false');
        expect(target.getAttribute('aria-haspopup')).toBeNull();

        await pressCell(target);
        expect(menu()).toBeNull();
        expect(target.getAttribute('aria-pressed')).toBe('true');
        expect(target.getAttribute('aria-label')).toContain('selected to set free');
        // More than colour: a ✓ on the face and a frame (the face's spec).
        expect(target.querySelector('.check')!.textContent).toContain('✓');
        expect(free().textContent!.trim()).toBe('Set free (1)');

        await pressCell(target);
        expect(target.getAttribute('aria-pressed')).toBe('false');
        expect(free().textContent!.trim()).toBe('Set free (0)');
    });

    it('refuses to mark the story anchors, and says why on the cell and on the press', async () => {
        await selectMode();
        const hero = cell('mon-0001');
        expect(hero.getAttribute('aria-disabled')).toBe('true');
        expect(hero.getAttribute('aria-pressed')).toBeNull();
        expect(hero.getAttribute('aria-label')).toContain('anchors your story');
        expect(hero.querySelector('.check.anchor')!.textContent).toContain('⚓');

        await pressCell(hero);
        expect(pane().querySelector('.free')!.textContent!.trim()).toBe('Set free (0)');
        expect(pane().querySelector('.notice')!.textContent).toContain(
            'Bulbasaur anchors your story',
        );
    });

    it('keeps marks across a page turn, and confirms the lot', async () => {
        const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockResolvedValue(true);
        await windowOf(COLS);
        await selectMode();
        await pressCell(boxCells()[0]);
        await turnPageDown();
        await pressCell(boxCells()[0]);
        expect(pane().querySelector('.free')!.textContent!.trim()).toBe('Set free (2)');

        pane().querySelector<HTMLButtonElement>('.free')!.click();
        await settle();
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(save.removeFromRoster).toHaveBeenCalledWith([BOX_ORDER[0], BOX_ORDER[COLS]]);
        expect(release).toHaveBeenCalledWith([BOX_ORDER[0], BOX_ORDER[COLS]]);
        // Done is done: the marks and the mode go together.
        expect(pane().querySelector('.select-toggle')!.getAttribute('aria-pressed')).toBe('false');
    });

    it('warns about the guild seal in the confirm when a sealed Pokémon is marked', async () => {
        const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockResolvedValue(false);
        await selectMode();
        await pressCell(cell('mon-0003'));
        pane().querySelector<HTMLButtonElement>('.free')!.click();
        await settle();
        expect(confirm.mock.calls[0][0].body).toContain('1 of them carry the guild seal');
        expect(save.removeFromRoster).not.toHaveBeenCalled();
    });

    it('clears the marks when select mode is switched off', async () => {
        await selectMode();
        await pressCell(cell('mon-0005'));
        await selectMode();
        expect(pane().querySelector('.free')!.textContent!.trim()).toBe('Set free (0)');
        expect(cell('mon-0005').querySelector('.check')).toBeNull();
        expect(cell('mon-0005').getAttribute('aria-pressed')).toBeNull();
    });

    // ─── helpers that need the DOM above ───

    /** Down off the box's last row, in `column`. */
    async function turnPageDown(column = 0): Promise<void> {
        const rows = boxRows();
        const lastRow = rows[rows.length - 1];
        const cells = [...lastRow.querySelectorAll<HTMLElement>('.icon')];
        const from = cells[Math.min(column, cells.length - 1)];
        from.focus();
        press(from, 'ArrowDown');
        await settle();
    }
});
