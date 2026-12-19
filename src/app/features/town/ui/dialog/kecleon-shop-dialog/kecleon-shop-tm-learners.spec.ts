import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { KecleonShopDialogComponent } from './kecleon-shop-dialog.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { TownRecordsMutation } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import type { PmdTownRecords } from '../../../../../core/services/database/database.service';
import { getItemDef } from '../../../../../shared/config/item-registry';

/**
 * "I'd like to be able to see if any pokemon I have can learn it from
 * shop" (Discord 2026-12-11; owner 2026-12-19): the purple Kecleon's
 * counter names, on each disc, who on the roster it would teach. The rule
 * itself is `tm-learners.spec.ts`'s; this is where it reaches the cell's
 * label, the Buy panel and the tile's corner.
 */
describe('KecleonShopDialogComponent — who can learn a TM', () => {
    const DAY = '2026-12-19';

    class TmSave {
        money = 100_000;
        bag = [
            { itemId: 'tm_surf', qty: 1, stickyQty: 0 },
            { itemId: 'tm_flamethrower', qty: 1, stickyQty: 0 },
            { itemId: 'tm_thunderbolt', qty: 1, stickyQty: 0 },
        ];
        roster = [
            { id: 'a', species: 'Squirtle', moves: ['Tackle'], partySlot: 0 },
            { id: 'b', species: 'Charmander', moves: ['Flamethrower'], partySlot: 1 },
            { id: 'c', species: 'Wartortle', moves: [], partySlot: -1 },
        ];
        town = { id: 'main' } as PmdTownRecords;
        profileChanges = () => NEVER;
        getProfile = async () => ({ money: this.money, rankPoints: 0 });
        getLeader = async () => null;
        getRoster = vi.fn(async () => this.roster);
        getBag = async () => this.bag.map(row => ({ ...row }));
        canAddToBag = async () => true;
        addToBag = async () => true;
        removeFromBag = async () => true;
        earnMoney = async () => undefined;
        spendMoney = async () => true;
        getTownRecords = async () => ({ ...this.town });
        mutateTownRecords = async <T>(mutate: (current: PmdTownRecords) => TownRecordsMutation<T>): Promise<T> =>
            mutate({ ...this.town }).result;
    }

    let save: TmSave;
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;

    function configure(kind: 'items' | 'tms'): Promise<void> {
        return TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind } },
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string, params?: object) => (params ? `${key} ${JSON.stringify(params)}` : key),
                    },
                },
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: DAY }) } },
            ],
        }).compileComponents();
    }

    beforeEach(() => {
        save = new TmSave();
    });

    afterEach(() => fixture?.destroy());

    async function open(): Promise<HTMLElement> {
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        for (let i = 0; i < 6; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
        return fixture.nativeElement as HTMLElement;
    }

    function clickTab(el: HTMLElement, name: string): void {
        [...el.querySelectorAll<HTMLButtonElement>('.tab')].find(b => b.textContent!.trim() === name)!.click();
        fixture.detectChanges();
    }

    const cellButtons = (el: HTMLElement): HTMLButtonElement[] => [
        ...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];

    /** The cell for `itemId`, found by the item's name at the head of its label. */
    function cellFor(el: HTMLElement, itemId: string): HTMLButtonElement {
        const name = getItemDef(itemId)!.name;
        const cell = cellButtons(el).find(b => b.getAttribute('aria-label')!.startsWith(`${name},`));
        if (!cell) throw new Error(`no cell for ${itemId}`);
        return cell;
    }

    const mark = (cell: HTMLElement): string => cell.querySelector('.mark')?.textContent?.trim() ?? '';

    it('names the learners on a disc in the bag, leaving out who knows it and who cannot', async () => {
        await configure('tms');
        const el = await open();
        clickTab(el, 'story.shop.tab.sell');

        // Squirtle (the leader) first, then Wartortle from storage.
        const surf = cellFor(el, 'tm_surf');
        expect(surf.getAttribute('aria-label')).toContain(
            'story.shop.tm_learners.some {"names":"Squirtle' + 'story.shop.tm_learners.separator' + 'Wartortle"}',
        );
        expect(mark(surf)).toBe('✓');

        // Charmander already knows Flamethrower, and nobody else can learn it.
        const flamethrower = cellFor(el, 'tm_flamethrower');
        expect(flamethrower.getAttribute('aria-label')).toContain('story.shop.tm_learners.known');
        expect(mark(flamethrower)).toBe('');

        const thunderbolt = cellFor(el, 'tm_thunderbolt');
        expect(thunderbolt.getAttribute('aria-label')).toContain('story.shop.tm_learners.none');
        expect(mark(thunderbolt)).toBe('');
    });

    it('says it in the Buy panel too, the one place a ware is described', async () => {
        await configure('tms');
        const el = await open();
        clickTab(el, 'story.shop.tab.sell');
        cellFor(el, 'tm_thunderbolt').click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(el.querySelector('.panel-sub')!.textContent).toContain('story.shop.tm_learners.none');
    });

    it('marks every disc on the day\'s shelf with an answer', async () => {
        await configure('tms');
        const el = await open();
        const cells = cellButtons(el);
        expect(cells.length).toBeGreaterThan(0);
        for (const cell of cells) {
            expect(cell.getAttribute('aria-label')).toMatch(/story\.shop\.tm_learners\.(some|known|none)/);
        }
        // The roster is read once, however many discs are on the shelf.
        expect(save.getRoster).toHaveBeenCalledTimes(1);
    });

    it('leaves the green counter alone: no roster read, no learner line', async () => {
        save.bag = [{ itemId: 'oran_berry', qty: 2, stickyQty: 0 }];
        await configure('items');
        const el = await open();
        expect(save.getRoster).not.toHaveBeenCalled();
        for (const cell of cellButtons(el)) {
            expect(cell.getAttribute('aria-label')).not.toContain('tm_learners');
        }
    });
});
