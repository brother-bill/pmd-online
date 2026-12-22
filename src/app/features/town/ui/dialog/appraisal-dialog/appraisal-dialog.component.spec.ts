import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BagRow } from '../../../../../core/services/save/save.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { TREASURE_BOX, treasureBoxIdFrom } from '../../../../../shared/config/treasure-box.config';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { depositBoxPrizesFor } from '../../../../../shared/lib/items/deposit-box';
import {
    TREASURE_BOX_ORDINARY_ITEMS,
    TREASURE_BOX_PRIZES,
    treasureBoxPrizesFor,
} from '../../../../../shared/lib/items/treasure-box';
import { packText, switchablePack } from '../../../../../../testing/switchable-pack';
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

async function render(save: ReturnType<typeof fakeSave>, pack?: ReturnType<typeof switchablePack>) {
    TestBed.configureTestingModule({
        imports: [AppraisalDialogComponent],
        providers: [
            { provide: SaveService, useValue: save },
            { provide: TranslationService, useValue: { instant } },
            ...(pack?.providers ?? []),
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
        root,
        buttons,
        settle,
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

    describe('a box that remembers its foe (EX-4d)', () => {
        const BULBASAUR_BOX = treasureBoxIdFrom('bulbasaur');
        /** The appraisal's three rolls, in order: the letdown, the foe, the item. */
        const roll = (...values: number[]) => {
            const random = vi.spyOn(Math, 'random');
            for (const value of values) random.mockReturnValueOnce(value);
        };

        it('says who left each box, so two boxes are told apart, and an old one says nothing', async () => {
            const save = fakeSave([row(BULBASAUR_BOX), row(treasureBoxIdFrom('mrmime')), row(TREASURE_BOX.id)]);
            const { labels } = await render(save);
            expect(labels()).toEqual([
                'story.square.appraisal.open Treasure Box story.square.appraisal.left-by Bulbasaur',
                'story.square.appraisal.open Treasure Box story.square.appraisal.left-by Mr. Mime',
                'story.square.appraisal.open Treasure Box',
            ]);
        });

        it('holds an item for the foe, whoever is on the team', async () => {
            roll(0.999, 0, 0);
            const save = fakeSave([row(BULBASAUR_BOX), row(TREASURE_BOX.id)], { team: ['Pikachu'] });
            const { open, note } = await render(save);
            await open('Bulbasaur');
            const prize = treasureBoxPrizesFor(['Bulbasaur'])[0].itemId;
            expect(save.writes).toEqual([`-${BULBASAUR_BOX}`, `+${prize}`]);
            expect(note()).toBe(`story.square.appraisal.opened Treasure Box | ${getItemDef(prize)!.name}`);
            expect(save.getParty).not.toHaveBeenCalled();
        });

        it('can be a letdown', async () => {
            roll(0, 0, 0);
            const save = fakeSave([row(BULBASAUR_BOX)]);
            const { open } = await render(save);
            await open('Bulbasaur');
            expect(save.writes).toEqual([`-${BULBASAUR_BOX}`, `+${TREASURE_BOX_ORDINARY_ITEMS[0]}`]);
        });

        it('says it in each language', async () => {
            const pack = switchablePack('es');
            const { labels, settle } = await render(fakeSave([row(BULBASAUR_BOX)]), pack);
            expect(labels()).toEqual(['Abrir Cofre del Tesoro Lo dejó Bulbasaur']);
            pack.language.set('en');
            await settle();
            expect(labels()).toEqual(['Open the Treasure Box Left by Bulbasaur']);
        });
    });

    it('draws one decorative picture a row, and the prize beside what he found', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const { root, buttons, open } = await render(fakeSave([row('box_nifty'), row(TREASURE_BOX.id, 2)]));
        expect(buttons().map(button => button.querySelectorAll('.item-art[aria-hidden="true"] app-item-icon').length)).toEqual([1, 1]);
        expect([...root.querySelectorAll('.action img')].every(img => img.getAttribute('alt') === '')).toBe(true);
        expect(root.querySelector('.note')).toBeNull();
        await open('Nifty Box');
        expect(root.querySelectorAll('.note app-item-icon')).toHaveLength(1);
    });

    it('keeps the picture\'s box on a row whose art will not load, so rows stay one height', async () => {
        const { buttons, settle } = await render(fakeSave([row('box_nifty')]));
        for (let i = 0; i < 5; i++) {
            buttons()[0].querySelector('img')?.dispatchEvent(new Event('error'));
            await settle();
        }
        expect(buttons()[0].querySelector('app-item-icon')).toBeNull();
        expect(buttons()[0].querySelectorAll('.item-art')).toHaveLength(1);
    });

    it("names the boxes and the prize in the player's language, through a switch", async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const pack = switchablePack('es');
        const { labels, note, open, settle } = await render(fakeSave([row('box_nifty'), row(TREASURE_BOX.id)]), pack);
        expect(labels()).toEqual(['Abrir Cofre Gracia', 'Abrir Cofre del Tesoro']);
        await open('Cofre Gracia');
        const prize = depositBoxPrizesFor('box_nifty')[0];
        const prizeEs = itemNameText(prize, (key, params) => packText('es', key, params));
        expect(prizeEs).not.toBe(getItemDef(prize)!.name);
        expect(note()).toBe(`Has abierto Cofre Gracia: ¡dentro había ${prizeEs}!`);
        pack.language.set('en');
        await settle();
        expect(labels()).toEqual(['Open the Treasure Box']);
        expect(note()).toBe(`Nifty Box opened: a ${getItemDef(prize)!.name} was inside!`);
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
