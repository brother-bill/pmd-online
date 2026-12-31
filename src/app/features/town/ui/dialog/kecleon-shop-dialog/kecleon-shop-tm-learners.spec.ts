import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { KecleonShopDialogComponent } from './kecleon-shop-dialog.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import type { PmdRosterEntry, PmdTownRecords } from '../../../../../core/services/database/database.service';
import { canLearnMove } from '../../../../dungeon/lib/progression';
import { tmItemId } from '../../../../../shared/config/item-registry';
import { BALANCE } from '../../../../../shared/config/balance.config';

/**
 * "I'd like to be able to see if any pokemon I have can learn it from shop"
 * (Discord 12-11, owner-approved 2026-12-19): the purple Kecleon's counter,
 * through the REAL dialog and the real dex. A disc one of your Pokémon can
 * learn wears a ✓, its cell's label says how many, and the Buy panel names
 * them. The words and the order are `tm-learners.spec.ts`'s.
 */
describe('KecleonShopDialogComponent — who can learn a TM', () => {
    const DAY = '2026-12-19';

    function mon(id: string, species: string, over: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
        return {
            id,
            species,
            dexNo: 1,
            level: 20,
            xp: 0,
            moves: ['Tackle'],
            partySlot: -1,
            isBossRecruit: false,
            recruitedAt: '2026-12-01T00:00:00.000Z',
            ...over,
        } as PmdRosterEntry;
    }

    class CounterSave {
        money = 100_000;
        bag: { itemId: string; qty: number; stickyQty: number }[] = [];
        roster: PmdRosterEntry[] = [];
        town = { id: 'main' } as PmdTownRecords;
        profileChanges = () => NEVER;
        getFavoriteItems = async () => new Set<string>();
        getProfile = async () => ({ money: this.money, rankPoints: 0 });
        getTownLook = async () => ({});
        getRoster = vi.fn(async () => this.roster.map(entry => ({ ...entry })));
        getBag = async () => this.bag.map(row => ({ ...row }));
        canAddToBag = async () => true;
        getTownRecords = async () => ({ ...this.town });
    }

    let save: CounterSave;
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;

    beforeEach(async () => {
        save = new CounterSave();
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind: 'tms' } },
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
    });

    afterEach(() => fixture?.destroy());

    /** Settle until the learnsets have answered (a dex read is a few ticks). */
    async function open(): Promise<HTMLElement> {
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        for (let i = 0; i < 40; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
            const panel = el.querySelector('.panel-note')?.textContent ?? '';
            if (cells(el).length > 0 && panel && !panel.includes('checking')) break;
        }
        return el;
    }

    const cells = (el: HTMLElement): HTMLButtonElement[] => [
        ...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];
    const flag = (cell: HTMLElement): string => cell.querySelector('.flag')?.textContent?.trim() ?? '';
    /** The disc's move, read back off the cell's name: the stub echoes the `item_names.tm` line with its params. */
    const moveOf = (cell: HTMLElement): string =>
        /"move":"([^"]+)"/.exec(cell.querySelector('.name')!.textContent!)![1];

    it('marks a disc your Pokémon can learn, says how many in its label, and names them in the Buy panel', async () => {
        save.roster = [mon('magi', 'Magikarp'), mon('mew', 'Mew', { partySlot: 0 })];
        const el = await open();
        const first = cells(el)[0];
        expect(first).toBeDefined();
        const move = moveOf(first);
        expect(tmItemId(move)).toMatch(/^tm_/);
        // Mew learns nearly every TM; the spec asks the dex rather than assume.
        const mewCan = await canLearnMove('Mew', move);
        const karpCan = await canLearnMove('Magikarp', move);
        fixture.detectChanges();
        const count = Number(mewCan) + Number(karpCan);
        expect(flag(first)).toBe(count > 0 ? '✓' : '');
        expect(first.getAttribute('aria-label')).toContain(
            count > 0 ? `story.shop.tm-learners.cell {"count":${count}}` : 'story.shop.tm-learners.cell-none',
        );
        const note = el.querySelector('.panel-note')!.textContent!;
        if (mewCan) expect(note).toContain('Mew');
        if (!karpCan) expect(note).not.toContain('Magikarp');
        // One roster read for the whole counter, however many discs it shows.
        expect(save.getRoster).toHaveBeenCalledTimes(1);
    });

    it('draws no mark when nobody can learn a disc, and the panel says so', async () => {
        save.roster = [mon('magi', 'Magikarp')];
        const el = await open();
        const unlearnable: HTMLButtonElement[] = [];
        for (const cell of cells(el)) {
            if (!(await canLearnMove('Magikarp', moveOf(cell)))) unlearnable.push(cell);
        }
        fixture.detectChanges();
        expect(unlearnable.length).toBeGreaterThan(0);
        for (const cell of unlearnable) {
            expect(flag(cell)).toBe('');
            expect(cell.getAttribute('aria-label')).toContain('story.shop.tm-learners.cell-none');
        }
        unlearnable[0].click();
        fixture.detectChanges();
        expect(el.querySelector('.panel-note')!.textContent!.trim()).toBe('story.shop.tm-learners.none');
    });

    it('names who already knows the move', async () => {
        save.roster = [mon('mew', 'Mew')];
        let el = await open();
        const move = moveOf(cells(el)[0]);
        fixture.destroy();
        save.roster = [mon('mew', 'Mew', { moves: [move] })];
        el = await open();
        const note = el.querySelector('.panel-note')!.textContent!;
        expect(note).toContain('story.shop.tm-learners.knows {"names":"Mew"}');
        expect(flag(cells(el)[0])).toBe('');
    });
    describe('the line pointing at Electivire (#6397)', () => {
        const supply = BALANCE.tmSupply as { tutorEnabled: boolean };
        const shipped = supply.tutorEnabled;
        afterEach(() => {
            supply.tutorEnabled = shipped;
        });

        const desc = (el: HTMLElement): string => el.querySelector('.panel-desc')?.textContent?.trim() ?? '';

        it('ends a stocked disc\'s pane, under what its move does and the learners\' note', async () => {
            supply.tutorEnabled = true;
            save.roster = [mon('mew', 'Mew')];
            const el = await open();
            const end = el.querySelector('.panel-end')!;
            expect(end.textContent!.trim()).toBe('story.shop.tm-tutor.info');
            expect(end.previousElementSibling!.classList).toContain('panel-note');
            expect(end.previousElementSibling!.previousElementSibling!.tagName).toBe('APP-MOVE-BOX');
            expect(desc(el)).not.toBe('');
            expect(el.querySelector('.panel-note')!.textContent).not.toContain('story.shop.tm-tutor.info');
            expect(el.textContent!.split('story.shop.tm-tutor.info').length - 1).toBe(1);
        });

        it('is not there while his TM page is off', async () => {
            supply.tutorEnabled = false;
            save.roster = [mon('mew', 'Mew')];
            const el = await open();
            expect(desc(el)).not.toBe('');
            expect(el.textContent).not.toContain('story.shop.tm-tutor.info');
        });

        it('is not on the Sell tab', async () => {
            supply.tutorEnabled = true;
            save.roster = [mon('mew', 'Mew')];
            let el = await open();
            const move = moveOf(cells(el)[0]);
            fixture.destroy();
            save.bag = [{ itemId: tmItemId(move), qty: 1, stickyQty: 0 }];
            el = await open();
            const sell = [...el.querySelectorAll<HTMLElement>('[role="tab"]')].find(tab =>
                tab.textContent!.includes('story.shop.tab.sell'),
            )!;
            sell.click();
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(cells(el).map(moveOf)).toContain(move);
            expect(desc(el)).not.toBe('');
            expect(el.textContent).not.toContain('story.shop.tm-tutor.info');
        });
    });
});
