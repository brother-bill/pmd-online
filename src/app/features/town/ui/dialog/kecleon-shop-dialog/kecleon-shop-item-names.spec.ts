import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { KecleonShopDialogComponent } from './kecleon-shop-dialog.component';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { TownRecordsMutation } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { PendingGrantStore } from '../../../../../core/services/grant/pending-grant.store';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import type { PmdTownRecords } from '../../../../../core/services/database/database.service';
import { EmoteService } from '../../../../multiplayer/services/emote.service';
import { HomeTerrainService } from '../../../../home/services/home-terrain.service';
import { furnitureSetOf } from '../../../../home/lib/furniture-sets';
import { WaresStockService } from '../../../services/wares-stock.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { WORKSHOP_STATIONS, scrollWareRecipe } from '../../../../../shared/config/shops/shop.config';
import type { ShopStockEntry } from '../../../../../shared/config/shops/shop.config';
import { describeItem } from '../../../../../shared/config/item-registry';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { packText, switchablePack } from '../../../../../../testing/switchable-pack';
import type { PackLanguage } from '../../../../../../testing/switchable-pack';
import { waresStockFixture } from '../../../../../../testing/wares-stock.fixture';

/**
 * Item names at the Kecleon counters and Sudowoodo's Wares, in the player's
 * language: through the REAL dialog over the real packs. The rows of
 * `shop.config.ts` carry the registry's English `name`; what is drawn comes
 * from the row's item id.
 */
describe("KecleonShopDialogComponent — item names in the player's language", () => {
    const DAY = '2026-10-05';

    class CounterSave {
        money = 100_000;
        bag = [
            { itemId: 'oran_berry', qty: 7, stickyQty: 0 },
            { itemId: 'reviver_seed', qty: 2, stickyQty: 0 },
        ];
        storage: { itemId: string; qty: number; lockedQty: number }[] = [];
        town = { id: 'main' } as PmdTownRecords;
        profileChanges = () => NEVER;
        getFavoriteItems = async () => new Set<string>();
        getProfile = async () => ({ money: this.money, rankPoints: 0 });
        getTownLook = async () => ({});
        getRoster = async () => [];
        getHome = async () => ({ id: 'main', rooms: [] });
        getStorage = async () => this.storage;
        getBag = async () => this.bag.map(row => ({ ...row }));
        canAddToBag = async () => true;
        addToBag = async () => true;
        deliverToBag = async (itemId: string, qty: number) => {
            await (this.addToBag as (itemId: string, qty: number) => Promise<unknown>)(itemId, qty);
            return { toBag: qty, toStorage: 0, locked: 0 };
        };
        removeFromBag = async () => true;
        earnMoney = async () => undefined;
        spendMoney = async () => true;
        getTownRecords = async () => ({ ...this.town });
        mutateTownRecords = async <T>(mutate: (current: PmdTownRecords) => TownRecordsMutation<T>): Promise<T> => {
            const { patch, result } = mutate({ ...this.town });
            this.town = { ...this.town, ...patch };
            return result;
        };
    }

    let save: CounterSave;
    let pack: ReturnType<typeof switchablePack>;
    let pageLang: string;
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;

    beforeEach(() => {
        save = new CounterSave();
        pack = switchablePack('es');
        pageLang = document.documentElement.lang;
        document.documentElement.lang = 'es';
    });
    afterEach(() => {
        fixture?.destroy();
        document.documentElement.lang = pageLang;
    });

    async function settle(): Promise<void> {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    async function open(kind: 'items' | 'tms' | 'wares'): Promise<HTMLElement> {
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind } },
                { provide: TranslateService, useValue: { instant: pack.instant } },
                { provide: PAGE_LANGUAGE, useValue: pack.language },
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: PendingGrantStore, useValue: {} },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: DAY }) } },
                {
                    provide: WaresStockService,
                    useValue: { load: async () => ({ state: 'open', stock: waresStockFixture(DAY) }), check: async () => 'ok' },
                },
                { provide: EmoteService, useValue: { owned: signal(new Set<string>()), ownedBy: () => new Set<string>() } },
                { provide: TownRecordsService, useValue: { garden: async () => ({ wild: [] }) } },
                { provide: HomeTerrainService, useValue: { def: () => ({ nameKey: 'terrain' }), terrain: () => 'meadow' } },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        await settle();
        return fixture.nativeElement as HTMLElement;
    }

    async function use(lang: PackLanguage): Promise<void> {
        pack.language.set(lang);
        document.documentElement.lang = lang;
        await settle();
    }

    async function openTab(el: HTMLElement, key: string): Promise<void> {
        const name = packText('es', key);
        [...el.querySelectorAll<HTMLButtonElement>('.tab')].find(tab => tab.textContent!.trim() === name)!.click();
        await settle();
    }

    const cells = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')];
    const names = (el: HTMLElement) => cells(el).map(cell => cell.querySelector('.name')!.textContent!.trim());
    const notice = (el: HTMLElement) => el.querySelector('.notice')!.textContent!.trim();
    const buyable = () => (fixture.componentInstance as unknown as { buyable(): readonly ShopStockEntry[] }).buyable();
    const nameIn = (lang: PackLanguage) => (id: string) =>
        itemNameText(id, (key, params) => packText(lang, key, params));

    it('names the stock from the item id, in the cell, the Buy panel and the notice', async () => {
        const el = await open('items');
        const stock = buyable();
        expect(names(el)).toEqual(stock.map(entry => nameIn('es')(entry.itemKey)));
        const at = stock.findIndex(entry => nameIn('es')(entry.itemKey) !== entry.name);
        const { itemKey, name: english } = stock[at];
        const spanish = nameIn('es')(itemKey);
        cells(el)[at].click();
        await settle();
        expect(cells(el)[at].getAttribute('aria-label')).toMatch(new RegExp(`^${spanish}, `));
        expect(el.querySelector('.panel-title')!.textContent!.trim()).toBe(spanish);
        // The registry's description is still English, and says so.
        expect(el.querySelector('.panel-desc [lang="en"]')!.textContent).toBe(describeItem(itemKey));

        await use('en');
        expect(names(el)[at]).toBe(english);
        await use('es');
        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await settle();
        expect(notice(el)).toContain(spanish);
    });

    it('names the sell list and what was sold, through a language switch', async () => {
        const el = await open('items');
        await openTab(el, 'story.shop.tab.sell');
        expect(names(el)).toEqual(['Baya Aranja', 'Semilla Revivir']);
        await use('en');
        expect(names(el)).toEqual(['Oran Berry', 'Reviver Seed']);
        await use('es');
        cells(el)[0].click();
        await settle();
        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await settle();
        expect(notice(el)).toContain('Baya Aranja');
    });

    it('names a disc "MT" with its move, and marks only the English half of its description', async () => {
        const el = await open('tms');
        const { itemKey, name } = buyable()[0];
        expect(names(el)[0]).toBe(name.replace(/^TM /, 'MT '));
        const desc = el.querySelector('.panel-desc')!;
        expect(desc.querySelector('[lang="en"]')!.textContent).toBe(describeItem(itemKey));
        if (BALANCE.tmSupply.tutorEnabled) {
            expect(el.querySelector('.panel-end')!.textContent).toBe(packText('es', 'story.shop.tm-tutor.info'));
        }
    });

    it("names the Workshop's bundles and what a recipe scroll makes", async () => {
        save.storage = WORKSHOP_STATIONS.filter(id => id !== 'crafting_table').map(itemId => ({ itemId, qty: 1, lockedQty: 0 }));
        const el = await open('wares');
        await openTab(el, 'story.shop.tab.workshop');
        expect(names(el)).toContain(`Madera ×${BALANCE.crafting.workshopBundle}`);
        const recipe = buyable()
            .flatMap(entry => scrollWareRecipe(entry.itemKey) ?? [])
            .find(row => row.output.kind !== 'accessory')!;
        expect(names(el)).toContain(`Receta de ${nameIn('es')(recipe.output.id)}`);
    });

    it("sorts the Wares' furniture by the name on screen, within its set", async () => {
        await open('wares');
        const ids = waresStockFixture(DAY).rows.map(row => row.itemKey);
        const groups = () => {
            const bySet = new Map<string, string[]>();
            for (const { itemKey } of buyable()) {
                if (!ids.includes(itemKey) || scrollWareRecipe(itemKey)) continue;
                const set = furnitureSetOf(itemKey)?.id ?? 'none';
                bySet.set(set, [...(bySet.get(set) ?? []), itemKey]);
            }
            return [...bySet.values()].filter(group => group.length > 1);
        };
        const sorted = (lang: PackLanguage, group: string[]) =>
            [...group].sort((a, b) => nameIn(lang)(a).localeCompare(nameIn(lang)(b), lang));
        const spanish = groups();
        expect(spanish.length).toBeGreaterThan(0);
        for (const group of spanish) expect(group).toEqual(sorted('es', group));
        await use('en');
        for (const group of groups()) expect(group).toEqual(sorted('en', group));
        // The two orders differ, or this proved nothing.
        expect(groups()).not.toEqual(spanish);
    });
});
