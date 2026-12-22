import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BagRow } from '../../../../../core/services/save/save.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { TREASURE_BOX } from '../../../../../shared/config/treasure-box.config';
import { depositBoxPrizesFor } from '../../../../../shared/lib/items/deposit-box';
import { TREASURE_BOX_PRIZES, treasureBoxPrizesFor } from '../../../../../shared/lib/items/treasure-box';
import { AppraisalDialogComponent } from './appraisal-dialog.component';

/**
 * Xatu's counter over a bag (doc 30 §1.3.4, doc 88 §5): what he lists, and
 * the order a box and its prize change hands in. The draws themselves are
 * `deposit-box.spec.ts` and `treasure-box.spec.ts`.
 */

/** Key and params, so a line can be read back without the packs. */
const instant = (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${Object.values(params).join(' | ')}` : key;

/** A bag of rows with `cap` slots, one a copy, that records each write in order. */
function fakeSave(rows: BagRow[], opts: { cap?: number; team?: string[] } = {}) {
    let bag = rows.map(row => ({ ...row }));
    const writes: string[] = [];
    return {
        writes,
        bag: () => bag,
        getBag: async () => bag.map(row => ({ ...row })),
        getParty: vi.fn(async () => (opts.team ?? []).map(species => ({ species }))),
        canAddToBag: async () => bag.reduce((sum, row) => sum + row.qty, 0) < (opts.cap ?? 16),
        removeFromBag: async (itemId: string, qty: number) => {
            writes.push(`-${itemId}`);
            bag = bag.map(row => (row.itemId === itemId ? { ...row, qty: row.qty - qty } : row)).filter(row => row.qty > 0);
            return true;
        },
        addToBag: async (itemId: string, qty: number) => {
            writes.push(`+${itemId}`);
            bag = [...bag, { itemId, qty, stickyQty: 0 }];
            return true;
        },
    };
}

const row = (itemId: string, qty = 1, stickyQty = 0): BagRow => ({ itemId, qty, stickyQty });

async function render(save: ReturnType<typeof fakeSave>) {
    TestBed.configureTestingModule({
        imports: [AppraisalDialogComponent],
        providers: [
            { provide: SaveService, useValue: save },
            { provide: TranslationService, useValue: { instant } },
        ],
    });
    const fixture = TestBed.createComponent(AppraisalDialogComponent);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
        fixture.detectChanges();
        await new Promise(resolve => setTimeout(resolve));
        fixture.detectChanges();
    };
    await settle();
    const buttons = () => [...root.querySelectorAll<HTMLButtonElement>('button.action')];
    const words = (node: Element | null) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
    return {
        labels: () => buttons().map(words),
        note: () => words(root.querySelector('.note')),
        open: async (name: string) => {
            buttons().find(button => words(button).includes(name))!.click();
            await settle();
        },
    };
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('AppraisalDialogComponent', () => {
    it('lists Treasure Boxes beside the deposit boxes, and nothing else in the bag', async () => {
        const save = fakeSave([row('oran_berry'), row('box_nifty'), row(TREASURE_BOX.id, 2)]);
        const { labels } = await render(save);
        expect(labels()).toEqual(['story.square.appraisal.open Nifty Box', 'story.square.appraisal.open Treasure Box ×2']);
    });

    it('opens a Treasure Box: the box leaves, then one of its items lands, for free', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const save = fakeSave([row(TREASURE_BOX.id)], { team: ['Snivy', 'Pikachu'] });
        const { open, labels, note } = await render(save);
        await open('Treasure Box');
        // A roll of 0 is under the team share: the first item that helps a member, the second one here.
        const prize = treasureBoxPrizesFor(['Pikachu'])[0].itemId;
        expect(save.writes).toEqual([`-${TREASURE_BOX.id}`, `+${prize}`]);
        expect(note()).toBe(`story.square.appraisal.opened Treasure Box | ${getItemDef(prize)!.name}`);
        expect(labels()).toEqual([]);
    });

    it('opens one from the whole pool past the team share', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.999999);
        const save = fakeSave([row(TREASURE_BOX.id)], { team: ['Pikachu'] });
        const { open } = await render(save);
        await open('Treasure Box');
        expect(save.writes[1]).toBe(`+${TREASURE_BOX_PRIZES[TREASURE_BOX_PRIZES.length - 1].itemId}`);
    });

    it('refuses on a full bag and keeps the box', async () => {
        const save = fakeSave([row(TREASURE_BOX.id), row('oran_berry')], { cap: 2, team: ['Pikachu'] });
        const { open, labels, note } = await render(save);
        await open('Treasure Box');
        expect(note()).toBe('story.square.appraisal.nobag');
        expect(save.writes).toEqual([]);
        expect(save.bag()).toEqual([row(TREASURE_BOX.id), row('oran_berry')]);
        expect(labels()).toHaveLength(1);
    });

    it('skips stuck copies: counts the loose ones, and hides a row with none', async () => {
        const some = await render(fakeSave([row(TREASURE_BOX.id, 3, 2)]));
        expect(some.labels()).toEqual(['story.square.appraisal.open Treasure Box']);
        TestBed.resetTestingModule();
        const none = await render(fakeSave([row(TREASURE_BOX.id, 1, 1)]));
        expect(none.labels()).toEqual([]);
    });

    it('still opens a deposit box, without asking who is on the team', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const save = fakeSave([row('box_nifty')], { team: ['Pikachu'] });
        const { open } = await render(save);
        await open('Nifty Box');
        expect(save.writes).toEqual(['-box_nifty', `+${depositBoxPrizesFor('box_nifty')[0]}`]);
        expect(save.getParty).not.toHaveBeenCalled();
    });
});
