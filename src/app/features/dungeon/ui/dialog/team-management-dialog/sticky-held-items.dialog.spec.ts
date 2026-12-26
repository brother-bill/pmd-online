import { FRIEND_AREA_SLUGS } from '../../../../../shared/lib/camp-housing/camps.config';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { RegistryService } from '../../../../../core/services/registry/registry.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { PartySessionService } from '../../../../multiplayer/services/party-session.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { applyRosterQuery } from '../../../../../shared/lib/roster/roster-query';
import { TeamManagementDialogComponent } from './team-management-dialog.component';
import { enText } from '../../../../../../testing/en-pack';

/**
 * The base-side half of sticky HELD items (doc 30 §1.4).
 *
 * A stuck item is refused at the one place a player can take it off, and the
 * refusal is a NAMED i18n string rather than a dead control — "why can't I
 * take this?" has to be answerable from the screen, and the answer has to
 * translate. The dungeon-side refusals are fenced in
 * `features/dungeon/lib/turn-system/sticky-held-items.spec.ts`.
 *
 * The row's five buttons became ONE row button opening an anchored menu on
 * 2026-09-21 (#203, doc 29 §7b), so the refusal moved into that menu's own
 * vocabulary: soft-disabled (`aria-disabled`, still focusable, still
 * announced) with the hint carrying the reason, exactly as the leader's two
 * impossible actions already are. `take()` keeps its guard underneath —
 * a refused menu item never reaches it, but the give panel does.
 *
 * Since 2026-10-12 the row is a box CELL (doc 29 §6f): the 🔒 is on the
 * cell's face, the word is in its accessible name, and both are in the
 * detail pane when the cursor is on it. Both of these Pokémon are in the
 * party, so both cells are in the strip.
 */

/** The real en.json, so a missing `story.bag.sticky.*` key fails here. */
const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) =>
            String(params?.[name] ?? ''),
        ),
};

/** Two members: one wearing a stuck Power Band, one wearing a clean one. */
function roster(): PmdRosterEntry[] {
    const base = {
        dexNo: 1,
        level: 10,
        xp: 0,
        moves: ['Tackle'],
        isBossRecruit: false,
        recruitedAt: '2026-09-21T00:00:00.000Z',
    };
    return [
        { ...base, id: 'stuck-1', species: 'Bulbasaur', heldItem: 'power_band', heldItemSticky: true, partySlot: 0 },
        { ...base, id: 'clean-1', species: 'Squirtle', heldItem: 'power_band', partySlot: 1 },
    ];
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

/** Every cell's one control, strip and box alike. */
function cells(): HTMLElement[] {
    return [...pane().querySelectorAll<HTMLElement>('.icon')];
}

/** Cells are addressed by species (their name says it), never by index. */
function cell(species: string): HTMLElement {
    const found = cells().find(c => c.getAttribute('aria-label')?.startsWith(species));
    if (!found) throw new Error(`no cell for ${species}`);
    return found;
}

/** The detail pane, which describes whichever cell the cursor is on. */
function detail(): HTMLElement {
    return pane().querySelector<HTMLElement>('.detail')!;
}

/** The open action menu — portaled OUT of the dialog, so search the document. */
function menu(): HTMLElement | null {
    return document.querySelector<HTMLElement>('.pmd-row-menu:not([hidden])');
}

function menuItems(): HTMLElement[] {
    return [...(menu()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
}

/** The Take / Give entry — under Info, Wardrobe, Lead and Join / Rest, held or not. */
function itemAction(): HTMLElement {
    return menuItems()[4];
}

describe('team dialog — a stuck held item does not come off (doc 30 §1.4)', () => {
    /** Roster writes the dialog attempted; a refusal must make none. */
    let patches: { id: string; patch: Record<string, unknown> }[];
    let bagAdds: string[];
    let dialog: unknown;

    beforeEach(async () => {
        patches = [];
        bagAdds = [];
        const entries = roster();
        TestBed.configureTestingModule({
            providers: [
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: TranslationService, useValue: transStub },
                // The hover card's pad hints read ngx-translate directly.
                { provide: TranslateService, useValue: transStub },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: () =>
                            Promise.resolve({ heroRosterId: null, partnerRosterId: null, rankPoints: 0 }),
                        getRosterCount: () => Promise.resolve(entries.length),
                        // Every camp owned: these specs are about the box, not doc 65.
                        campHousing: () => Promise.resolve({ owned: new Set(FRIEND_AREA_SLUGS), anchors: new Set<string>() }),
                        queryRoster: (query: Parameters<typeof applyRosterQuery>[1]) =>
                            Promise.resolve(applyRosterQuery(entries, query)),
                        getBag: () => Promise.resolve([]),
                        // Give and Take read the member fresh (HeldItemService).
                        getRoster: () => Promise.resolve(entries),
                        addToBag: (itemId: string) => {
                            bagAdds.push(itemId);
                            return Promise.resolve(true);
                        },
                        removeFromBag: () => Promise.resolve(true),
                        updateRosterEntry: (id: string, patch: Record<string, unknown>) => {
                            patches.push({ id, patch });
                            return Promise.resolve();
                        },
                    },
                },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                {
                    provide: RegistryService,
                    useValue: {
                        pendingPrizes: () => Promise.resolve([]),
                        failure: signal(null),
                        syncStatus: signal({ pending: 0, retryAt: 0 }),
                        refreshSyncStatus: () => Promise.resolve(),
                    },
                },
                { provide: PmdAuthService, useValue: { isSignedIn: () => false } },
                {
                    provide: PartySessionService,
                    useValue: {
                        isActive: () => false,
                        updateLocalStatus: () => undefined,
                        reannounceIdentity: () => Promise.resolve(),
                    },
                },
                {
                    provide: PortraitLoaderService,
                    useValue: { getManifest: async () => null },
                },
            ],
        });

        const ref = TestBed.inject(DialogService).open(TeamManagementDialogComponent);
        tick();
        await settle();
        dialog = ref.componentInstance;
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    /** Open a cell's action menu and settle. */
    async function openMenu(c: HTMLElement): Promise<void> {
        c.click();
        await settle();
    }

    it('marks the stuck item with the lock on the cell, never colour alone', () => {
        const held = cell('Bulbasaur').querySelector<HTMLElement>('.held')!;
        expect(held.textContent).toContain('🔒');
        expect(held.classList.contains('stuck')).toBe(true);
        // The clean holder carries the item's picture, not the lock — the cue
        // means something.
        const clean = cell('Squirtle').querySelector<HTMLElement>('.held')!;
        expect(clean.textContent).not.toContain('🔒');
        expect(clean.querySelector('app-item-icon')).not.toBeNull();
        expect(held.querySelector('app-item-icon')).not.toBeNull();
        expect(clean.classList.contains('stuck')).toBe(false);
    });

    it('says it in words in the detail pane, with the lock beside them', () => {
        cell('Bulbasaur').focus();
        tick();
        expect(detail().textContent).toContain('Power Band');
        expect(detail().textContent).toContain('🔒');
        expect(detail().textContent).toContain(enText('story.bag.sticky.marker'));

        cell('Squirtle').focus();
        tick();
        expect(detail().textContent).toContain('Power Band');
        expect(detail().textContent).not.toContain('🔒');
    });

    it('says it in the cell’s accessible name too, not only in the glyph', () => {
        // The face is aria-hidden, so a marker that lives only on it is
        // sighted-only.
        expect(cell('Bulbasaur').getAttribute('aria-label')).toContain(
            'holding Power Band, stuck fast',
        );
        expect(cell('Squirtle').getAttribute('aria-label')).toContain('holding Power Band');
        expect(cell('Squirtle').getAttribute('aria-label')).not.toContain('stuck');
    });

    it('refuses Take in the menu the way the leader’s actions are refused', async () => {
        await openMenu(cell('Bulbasaur'));
        const take = itemAction();
        expect(take.querySelector('.item-label')!.textContent).toContain('Power Band');
        // aria-disabled, never the disabled attribute: still focusable, still
        // announced, and the hint under it is where the reason lives.
        expect(take.getAttribute('aria-disabled')).toBe('true');
        expect(take.hasAttribute('disabled')).toBe(false);
        expect(take.querySelector('.item-hint')!.textContent).toContain(
            enText('story.register.menu.take_refused'),
        );

        // A refused item does nothing and leaves the menu open to choose again.
        take.click();
        await settle();
        expect(patches).toEqual([]);
        expect(bagAdds).toEqual([]);
        expect(menu()).not.toBeNull();
    });

    it('leaves Take live for a CLEAN held item (the guard is narrow)', async () => {
        await openMenu(cell('Squirtle'));
        const take = itemAction();
        expect(take.getAttribute('aria-disabled')).toBeNull();
        expect(take.querySelector('.item-hint')!.textContent).toContain(
            enText('story.register.menu.take_hint'),
        );

        take.click();
        await settle();
        expect(bagAdds).toEqual(['power_band']);
        expect(patches).toEqual([{ id: 'clean-1', patch: { heldItem: null } }]);
    });

    it('refuses by name under the menu, for whatever else calls take()', async () => {
        // The menu cannot reach `take()` on a stuck member, but the give
        // panel's swap-back can — so the guard lives in the method too, and
        // it answers with the i18n string rather than silence.
        const internals = dialog as unknown as {
            take(member: PmdRosterEntry): Promise<void>;
        };
        await internals.take(roster()[0]);
        await settle();
        const notice = pane().querySelector<HTMLElement>('.notice[role="status"]')!;
        expect(notice.textContent).toContain('Power Band');
        expect(notice.textContent).toContain('Bulbasaur');
        expect(notice.textContent).toContain('Cleanse Orb');
        expect(patches).toEqual([]);
        expect(bagAdds).toEqual([]);
    });
});
