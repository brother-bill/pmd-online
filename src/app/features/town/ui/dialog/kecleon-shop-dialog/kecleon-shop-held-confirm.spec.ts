import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KecleonShopDialogComponent } from './kecleon-shop-dialog.component';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { TownRecordsMutation } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import type { PmdTownRecords } from '../../../../../core/services/database/database.service';
import { holdKey, holdPad, rendered } from '../../../../../../testing/hold-confirm';

/**
 * A confirm held at the counter makes ONE trade, through the real dialog, the
 * real `DialogService` and the real pad service. A held key used to sell copy
 * after copy, and then the next item, and so on through the bag. Every copy
 * at once is Sell all's, which asks first.
 */
describe('KecleonShopDialogComponent — one press, one trade, and Sell all asks', () => {
    const KINDS = ['apple', 'cheri_berry', 'oran_berry', 'pecha_berry', 'sleep_seed'];
    const COPIES = 3;

    let bag: Map<string, number>;
    let money: number;
    let town: PmdTownRecords;

    beforeEach(async () => {
        vi.useFakeTimers();
        bag = new Map(KINDS.map(kind => [kind, COPIES]));
        money = 1_000_000;
        town = { id: 'main' } as PmdTownRecords;
        const add = async (itemId: string, qty: number) => {
            bag.set(itemId, (bag.get(itemId) ?? 0) + qty);
            return true;
        };
        await TestBed.configureTestingModule({
            providers: [
                { provide: TranslateService, useValue: { instant: (key: string) => key, onLangChange: NEVER } },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getFavoriteItems: async () => new Set<string>(),
                        getProfile: async () => ({ money, rankPoints: 0 }),
                        getTownLook: async () => ({}),
                        getRoster: async () => [],
                        getBag: async () => [...bag].filter(([, qty]) => qty > 0).map(([itemId, qty]) => ({ itemId, qty, stickyQty: 0 })),
                        canAddToBag: async () => true,
                        addToBag: add,
                        deliverToBag: async (itemId: string, qty: number) => {
                            await add(itemId, qty);
                            return { toBag: qty, toStorage: 0, locked: 0 };
                        },
                        removeFromBag: async (itemId: string, qty: number) => {
                            if ((bag.get(itemId) ?? 0) < qty) return false;
                            return add(itemId, -qty);
                        },
                        earnMoney: async (amount: number) => void (money += amount),
                        spendMoney: async (amount: number) => {
                            money -= amount;
                            return true;
                        },
                        getTownRecords: async () => ({ ...town }),
                        mutateTownRecords: async <T>(mutate: (current: PmdTownRecords) => TownRecordsMutation<T>): Promise<T> => {
                            const { patch, result } = mutate({ ...town });
                            town = { ...town, ...patch };
                            return result;
                        },
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: '2026-12-07' }) } },
            ],
        }).compileComponents();
        vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);
        // The question puts its focus on the safe answer only where that is on screen; jsdom lays nothing out.
        vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
        TestBed.inject(DialogService).open(KecleonShopDialogComponent, { data: { kind: 'items' } as never });
        await rendered();
        await rendered();
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        vi.restoreAllMocks();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    const all = (selector: string) => [...document.querySelectorAll<HTMLButtonElement>(`cdk-dialog-container ${selector}`)];
    const cells = () => all('.grid [role="gridcell"] button');
    const sellAll = () => document.querySelector<HTMLButtonElement>('[data-testid="sell-all"]');
    const question = () => document.querySelector('app-confirm-dialog');
    const answers = () => [...document.querySelectorAll<HTMLButtonElement>('app-confirm-dialog .actions button')];
    const action = () => all('.panel-actions button.action')[0];

    async function openTab(name: string): Promise<void> {
        all('.tab').find(tab => tab.textContent!.trim() === `story.shop.tab.${name}`)!.click();
        await rendered();
    }

    /** What changed hands since `before`, by item. */
    function traded(before: ReadonlyMap<string, number>): Record<string, number> {
        const kinds = new Set([...before.keys(), ...bag.keys()]);
        return Object.fromEntries([...kinds].map(kind => [kind, (bag.get(kind) ?? 0) - (before.get(kind) ?? 0)] as const).filter(([, by]) => by !== 0));
    }

    const holds: [string, () => Promise<void>][] = [
        ['Enter', () => holdKey('Enter')],
        ['the pad’s A', () => holdPad(LibGamepadButton.A)],
    ];
    for (const [name, hold] of holds) {
        it(`Sell, ${name}: the press that opens an item sells nothing, and the next sells one copy`, async () => {
            await openTab('sell');
            const before = new Map(bag);
            cells()[0].focus();
            await hold();
            expect(traded(before)).toEqual({});
            expect(document.activeElement).toBe(action());

            await hold();
            expect(Object.values(traded(before))).toEqual([-1]);
            // Still on Sell, for a new press to sell the next.
            expect(document.activeElement).toBe(action());
            await hold();
            expect(Object.values(traded(before))).toEqual([-2]);
        });

        it(`Sell all, ${name}: a held press opens the question, on No, and never answers it`, async () => {
            await openTab('sell');
            const before = new Map(bag);
            cells()[0].click();
            await rendered();
            sellAll()!.focus();
            await hold();
            expect(question()!.textContent).toContain('story.many.sell_item');
            expect(question()!.querySelector('h2')!.textContent).toContain('story.shop.action.sell_all');
            expect(document.activeElement).toBe(answers()[1]);
            expect(traded(before)).toEqual({});

            // A new press takes the answer in focus, which is No: nothing sold, and back on Sell all.
            await hold();
            expect(question()).toBeNull();
            expect(traded(before)).toEqual({});
            expect(document.activeElement).toBe(sellAll());

            await hold();
            answers()[0].focus();
            await hold();
            expect(question()).toBeNull();
            expect(Object.values(traded(before))).toEqual([-COPIES]);
            expect(cells()).toHaveLength(KINDS.length - 1);
            // On the item that came next, for a new press to open.
            expect(document.activeElement).toBe(cells()[0]);
        });

        it(`Sell, ${name}: stops at the item's end even where focus never left the button`, async () => {
            await openTab('sell');
            cells()[0].click();
            await rendered();
            // Down to the last copy, which Sell sells by itself.
            for (let copy = 1; copy < COPIES; copy++) {
                action().click();
                await rendered();
            }
            const before = new Map(bag);
            expect(sellAll()).toBeNull();
            // The pane shows the next item before focus is back on the shelf:
            // the same button, on another item.
            vi.spyOn(KecleonShopDialogComponent.prototype as unknown as { returnToShelf(): void }, 'returnToShelf').mockImplementation(() => undefined);
            await hold();
            expect(Object.values(traded(before))).toEqual([-1]);
        });

        it(`Buy, ${name}: buys one copy of one ware`, async () => {
            const before = new Map(bag);
            cells()[0].click();
            await rendered();
            await hold();
            expect(Object.values(traded(before))).toEqual([1]);
        });

        it(`Buy back, ${name}: takes back one item`, async () => {
            await openTab('sell');
            for (const at of [0, 1, 2]) {
                cells()[at].click();
                await rendered();
                action().click();
                await rendered();
            }
            await openTab('buyback');
            expect(cells()).toHaveLength(3);
            const before = new Map(bag);
            cells()[0].click();
            await rendered();
            await hold();
            expect(Object.values(traded(before))).toEqual([1]);
        });
    }

    for (const [name, hold] of [
        ['F', () => holdKey('f')],
        ['the pad’s Y', () => holdPad(LibGamepadButton.Y)],
    ] as const) {
        it(`${name} on an item: one press sells one copy, held or not`, async () => {
            await openTab('sell');
            const before = new Map(bag);
            cells()[0].focus();
            await rendered();
            await hold();
            expect(Object.values(traded(before))).toEqual([-1]);
        });
    }
});
