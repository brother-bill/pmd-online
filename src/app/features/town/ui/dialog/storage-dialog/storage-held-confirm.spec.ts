import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageDialogComponent } from './storage-dialog.component';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { EggService } from '../../../services/egg.service';
import { holdKey, holdPad, rendered } from '../../../../../../testing/hold-confirm';

/** A confirm held at Kangaskhan's moves copies of one item, and never the next one. */
describe('StorageDialogComponent — a held confirm stays with one item', () => {
    const KINDS = ['apple', 'cheri_berry', 'oran_berry', 'pecha_berry', 'sleep_seed'];
    const COPIES = 3;
    let bag: Map<string, number>;
    let stored: Map<string, number>;

    beforeEach(async () => {
        vi.useFakeTimers();
        bag = new Map(KINDS.map(kind => [kind, COPIES]));
        stored = new Map(KINDS.map(kind => [kind, COPIES]));
        const rows = (from: Map<string, number>, more: object) =>
            [...from].filter(([, qty]) => qty > 0).map(([itemId, qty]) => ({ itemId, qty, ...more }));
        const move = async (from: Map<string, number>, to: Map<string, number>, itemId: string, qty: number) => {
            if ((from.get(itemId) ?? 0) < qty) return false;
            from.set(itemId, from.get(itemId)! - qty);
            to.set(itemId, (to.get(itemId) ?? 0) + qty);
            return true;
        };
        const counter = { used: 0, cap: 200, locked: 0 };
        await TestBed.configureTestingModule({
            providers: [
                { provide: TranslateService, useValue: { instant: (key: string) => key } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        normalizeStorageOverflow: async () => undefined,
                        getBag: async () => rows(bag, { stickyQty: 0 }),
                        getStorage: async () => rows(stored, { lockedQty: 0 }),
                        getStorageUsage: async () => ({ kangaskhan: counter, home: counter, materials: counter, exclusive: counter }),
                        getBagCap: async () => 40,
                        depositToStorage: (itemId: string, qty = 1) => move(bag, stored, itemId, qty),
                        withdrawFromStorage: (itemId: string, qty = 1) => move(stored, bag, itemId, qty),
                        getKeepFavorites: async () => true,
                        getFavoriteItems: async () => new Set<string>(),
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false, drain: async () => [] } },
                { provide: EggService, useValue: { stampArrival: async () => null, waiting: async () => null } },
            ],
        }).compileComponents();
        vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);
        TestBed.inject(DialogService).open(StorageDialogComponent);
        await rendered();
        await rendered();
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        vi.restoreAllMocks();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(`cdk-dialog-container ${selector}`)];
    const cells = () => all('.grid [role="gridcell"] button');
    const changed = (now: ReadonlyMap<string, number>) => KINDS.filter(kind => now.get(kind) !== COPIES);

    for (const [name, hold] of [
        ['Enter', () => holdKey('Enter')],
        ['the pad’s A', () => holdPad(LibGamepadButton.A)],
    ] as const) {
        for (const side of ['the first tab', 'the other tab'] as const) {
            it(`${name}, ${side}: opening an item moves nothing, and holding its move takes that item alone`, async () => {
                if (side === 'the other tab') {
                    all('.tab[aria-selected="false"]')[0].click();
                    await rendered();
                }
                cells()[0].focus();
                await hold();
                expect(changed(bag)).toEqual([]);
                expect(document.activeElement!.closest('.panel')).not.toBeNull();
                await hold();
                expect(changed(bag)).toHaveLength(1);
                expect(changed(stored)).toEqual(changed(bag));
            });
        }
    }
});
