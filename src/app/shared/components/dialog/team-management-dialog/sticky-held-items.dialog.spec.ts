import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
 * The base-side half of sticky HELD items (doc 30 §1.4).
 *
 * A stuck item is refused at the one place a player can take it off, and the
 * refusal is a NAMED i18n string rather than a dead control — "why can't I
 * take this?" has to be answerable from the screen, and the answer has to
 * translate. The dungeon-side refusals are fenced in
 * `shared/lib/dungeon/turn-system/sticky-held-items.spec.ts`.
 *
 * The row's five buttons became ONE row button opening an anchored menu on
 * 2026-09-21 (#203, doc 29 §7b), so the refusal moved into that menu's own
 * vocabulary: soft-disabled (`aria-disabled`, still focusable, still
 * announced) with the hint carrying the reason, exactly as the leader's two
 * impossible actions already are. `take()` keeps its guard underneath —
 * a refused menu item never reaches it, but the give panel does.
 */

/** The real en.json, so a missing `story.bag.sticky.*` key fails here. */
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

function rows(): HTMLElement[] {
    return [...pane().querySelectorAll<HTMLElement>('.roster-list [role="row"]')];
}

/** Rows are addressed by species, never by index — the list is sorted. */
function row(species: string): HTMLElement {
    const found = rows().find(r => r.querySelector('.name')?.textContent?.includes(species));
    if (!found) throw new Error(`no row for ${species}`);
    return found;
}

/** The row's one control: press it and its action menu opens. */
function rowButton(r: HTMLElement): HTMLElement {
    return r.querySelector<HTMLElement>('.row-open')!;
}

/** The open action menu — portaled OUT of the dialog, so search the document. */
function menu(): HTMLElement | null {
    return document.querySelector<HTMLElement>('.pmd-row-menu:not([hidden])');
}

function menuItems(): HTMLElement[] {
    return [...(menu()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
}

/** The Take / Give entry — position 4 of the five, held or not. */
function itemAction(): HTMLElement {
    return menuItems()[3];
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
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: () =>
                            Promise.resolve({ heroRosterId: null, partnerRosterId: null, rankPoints: 0 }),
                        getRosterCount: () => Promise.resolve(entries.length),
                        queryRoster: (query: Parameters<typeof applyRosterQuery>[1]) =>
                            Promise.resolve(applyRosterQuery(entries, query)),
                        getBag: () => Promise.resolve([]),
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
                { provide: PmdAuthService, useValue: { signedIn: () => false } },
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
                    useValue: { getTraitsForVariant: () => Promise.resolve({ variant: null }) },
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

    /** Open a row's action menu and settle. */
    async function openMenu(r: HTMLElement): Promise<void> {
        rowButton(r).click();
        await settle();
    }

    it('marks the stuck item with the lock AND the word, never colour alone', () => {
        const held = row('Bulbasaur').querySelector<HTMLElement>('.held')!;
        expect(held.textContent).toContain('Power Band');
        expect(held.textContent).toContain('🔒');
        expect(held.textContent).toContain(lookup('story.bag.sticky.marker'));
        expect(held.classList.contains('stuck')).toBe(true);
        // The clean holder carries no marker — the cue means something.
        const clean = row('Squirtle').querySelector<HTMLElement>('.held')!;
        expect(clean.textContent).not.toContain('🔒');
        expect(clean.classList.contains('stuck')).toBe(false);
    });

    it('says it in the row’s accessible name too, not only in the glyph', () => {
        // The lines inside the row button are replaced for naming by its
        // aria-label, so a marker that lives only in the DOM is sighted-only.
        expect(rowButton(row('Bulbasaur')).getAttribute('aria-label')).toContain(
            lookup('story.bag.sticky.marker'),
        );
        expect(rowButton(row('Squirtle')).getAttribute('aria-label')).not.toContain(
            lookup('story.bag.sticky.marker'),
        );
    });

    it('refuses Take in the menu the way the leader’s actions are refused', async () => {
        await openMenu(row('Bulbasaur'));
        const take = itemAction();
        expect(take.querySelector('.item-label')!.textContent).toContain('Power Band');
        // aria-disabled, never the disabled attribute: still focusable, still
        // announced, and the hint under it is where the reason lives.
        expect(take.getAttribute('aria-disabled')).toBe('true');
        expect(take.hasAttribute('disabled')).toBe(false);
        expect(take.querySelector('.item-hint')!.textContent).toContain(
            lookup('story.register.menu.take_refused'),
        );

        // A refused item does nothing and leaves the menu open to choose again.
        take.click();
        await settle();
        expect(patches).toEqual([]);
        expect(bagAdds).toEqual([]);
        expect(menu()).not.toBeNull();
    });

    it('leaves Take live for a CLEAN held item (the guard is narrow)', async () => {
        await openMenu(row('Squirtle'));
        const take = itemAction();
        expect(take.getAttribute('aria-disabled')).toBeNull();
        expect(take.querySelector('.item-hint')!.textContent).toContain(
            lookup('story.register.menu.take_hint'),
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
