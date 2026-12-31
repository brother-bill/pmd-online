import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { useBagLimits } from '../../../../../../testing/bag-limits-switch';
import { EN_PACK, enText } from '../../../../../../testing/en-pack';
import { FakeMediaMatcher } from '../../../../../../testing/fake-media-matcher';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { UI_SHORT_SCREEN_QUERY } from '../../../../../shared/config/ui-scale.config';
import { ownNoteLine } from '../../../../multiplayer/lib/party-wait-lines';
import { MoveWaitNoticeService } from '../../../../multiplayer/services/move-wait-notice.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { bagLimitFor } from '../../../../../shared/config/bag-limits.config';
import { EGG_ITEM_ID } from '../../../../../shared/config/item-registry';
import { storableItems, type PitRestockSheet } from '../../../lib/pit-restock';
import { PitRestockDialogComponent } from './pit-restock-dialog.component';
import { PitRestockUsedDialogComponent } from './pit-restock-used-dialog.component';

/**
 * Kangaskhan's restock (doc 104 §6) against the real en.json: what each item
 * says on each side, what may be picked beside the other picks, and the one
 * answer it closes with. Moving the items is `pit-restock.spec.ts`'s.
 */
const BAG: PitRestockSheet['bag'] = [
    { itemKey: 'reviver_seed', count: 4 },
    { itemKey: 'sleep_seed', count: 7 },
    { itemKey: 'sleep_seed', count: 3, sticky: true },
];
const SHEET: PitRestockSheet = {
    bag: BAG,
    slotCap: 5,
    storable: storableItems(BAG),
    stored: [
        { itemId: 'reviver_seed', qty: 40 },
        { itemId: 'power_band', qty: 3 },
        { itemId: 'max_elixir', qty: 7 },
        { itemId: 'oran_berry', qty: 99 },
    ],
    caps: { kangaskhan: 20, home: 5, materials: 5, exclusive: 5 },
};

const text = (key: string, params: Record<string, unknown> = {}) =>
    enText(key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));

describe('PitRestockDialogComponent', () => {
    useBagLimits(true);
    let fixture: ComponentFixture<unknown>;
    const close = vi.fn();
    let media: FakeMediaMatcher;
    beforeEach(() => (media = new FakeMediaMatcher()));

    async function open(patch: Partial<PitRestockSheet> = {}, component: new () => unknown = PitRestockDialogComponent) {
        close.mockClear();
        TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot()],
            providers: [
                media.provider(),
                { provide: DialogRef, useValue: { close } },
                { provide: DIALOG_DATA, useValue: { ...SHEET, ...patch } },
                { provide: TranslationService, useValue: { instant: text } },
            ],
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', EN_PACK);
        translate.use('en');
        fixture = TestBed.createComponent(component);
        document.body.append(el());
        await fixture.whenStable();
    }
    afterEach(() => el().remove());

    const el = () => fixture.nativeElement as HTMLElement;
    const tiles = () => [...el().querySelectorAll<HTMLButtonElement>('button.pmd-item-tile')];
    const tile = (name: string) => tiles().find(button => button.getAttribute('aria-label')!.startsWith(name))!;
    const label = (name: string) => tile(name).getAttribute('aria-label')!;
    const fill = () => el().querySelector<HTMLButtonElement>('.panel-actions button.action')!;
    const spin = () => el().querySelector<HTMLElement>('.panel-actions [role="spinbutton"]');
    const confirm = () => el().querySelector<HTMLButtonElement>('button.confirm')!;
    const foot = () => el().querySelector('.count')!.textContent!.replace(/\s+/g, ' ').trim();
    const settle = () => fixture.whenStable();
    async function press(button: HTMLElement) {
        button.click();
        await settle();
    }
    async function key(target: HTMLElement, name: string) {
        target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
        await settle();
    }

    const side = (name: string) => press([...el().querySelectorAll<HTMLElement>('[role="tab"]')].find(tab => tab.textContent!.includes(name))!);
    const toStore = () => side('Your bag');
    async function fillOf(name: string) {
        await press(tile(name));
        await press(fill());
    }

    it('says of each item what storage and the bag hold, how far a restock fills it, and in the bag how many go in a stack', async () => {
        await open();
        expect(tiles()).toHaveLength(SHEET.stored.length);
        expect(label('Reviver Seed')).toBe('Reviver Seed, 40 in storage, 4 in your bag, Fills up to 10');
        expect(label('Power Band')).toBe('Power Band, 3 in storage, Does not stack');
        expect(el().textContent).not.toContain('tacks up to');
        await toStore();
        expect(tiles()).toHaveLength(2);
        expect(label('Reviver Seed')).toBe('Reviver Seed, 4 in your bag, 40 in storage, 10 a stack');
        expect(label('Sleep Seed')).toBe('Sleep Seed, 10 in your bag, Stuck ×3, 10 a stack');
    });

    it('20 Irons are one space of hers and a slot each in the bag, and the item says where it stacks', async () => {
        const irons = Array.from({ length: 3 }, () => ({ itemKey: 'iron', count: 1 }));
        // Her storage is full, and Iron still goes onto its own stack
        await open({
            bag: irons, storable: storableItems(irons), slotCap: 5, caps: { kangaskhan: 2, home: 5, materials: 5, exclusive: 5 },
            stored: [{ itemId: 'iron', qty: 20 }, { itemId: 'power_band', qty: 1 }],
        });
        expect(label('Iron')).toBe('Iron, 20 in storage, 3 in your bag, Stacks only in storage, up to 99');
        // Two free slots take two
        await fillOf('Iron');
        expect(label('Iron')).toContain('Taking 2');
        await fillOf('Iron');
        await toStore();
        expect(label('Iron')).toBe('Iron, 3 in your bag, 20 in storage, Stacks only in storage, up to 99');
        await fillOf('Iron');
        expect(label('Iron')).toContain('Storing 3');
        expect(el().textContent).toContain(text('capacity.kangaskhan', { used: 2, max: 2 }));
        expect(confirm().getAttribute('aria-disabled')).not.toBe('true');
    });

    it('closes once, with everything picked on both sides, and a pick can be taken back first', async () => {
        await open();
        expect(confirm().disabled).toBe(true);
        expect(foot()).toBe('Free bag slots: 2 of 5 Kangaskhan 6/20 6 of 20 Kangaskhan storage spaces used Taking 0 Storing 0');
        await press(tile('Reviver Seed'));
        // The 6 its one stack has left, though two slots are free
        expect(fill().textContent!.trim()).toBe('Take as many as fit: 6');
        await press(fill());
        expect(label('Reviver Seed')).toContain('Taking 6');
        await fillOf('Reviver Seed');
        expect(label('Reviver Seed')).not.toContain('Taking');
        await fillOf('Max Elixir');
        await toStore();
        await press(tile('Sleep Seed'));
        expect(fill().textContent!.trim()).toBe('Store as many as fit: 7');
        await press(fill());
        // The 7 loose ones freed the slot the Elixirs took, and the 3 stuck ones keep theirs
        expect(foot()).toContain('Free bag slots: 2 of 5');
        expect(foot()).toContain('Taking 7 Storing 7');
        expect(close).not.toHaveBeenCalled();
        await press(confirm());
        expect(close).toHaveBeenCalledExactlyOnceWith({ take: [{ itemId: 'max_elixir', qty: 7 }], store: [{ itemId: 'sleep_seed', qty: 7 }] });
    });

    const why = () => el().querySelector('.panel-actions .why')?.textContent!.trim() ?? '';
    const plus = () => el().querySelector<HTMLButtonElement>('.lib-game-stepper__step--increase')!;

    it('says why the plus is off, under the number and in its spoken value, before anything is confirmed (owner 2026-12-25)', async () => {
        await open();
        await press(tile('Reviver Seed'));
        expect([why(), plus().getAttribute('aria-disabled')]).toEqual(['', null]);
        for (let i = 0; i < 6; i++) await press(plus());
        const oneStack = 'A restock fills an item up to one stack: 10.';
        expect([why(), plus().getAttribute('aria-disabled')]).toEqual([oneStack, 'true']);
        expect(spin()!.getAttribute('aria-valuetext')).toBe(`${text('story.storage.qty.valuetext', { count: 6, max: 6 })}. ${oneStack}`);
        await press(plus());
        expect(label('Reviver Seed')).toContain('Taking 6');
        // All of what there is, on either side
        await press(tile('Max Elixir'));
        await press(fill());
        expect(why()).toBe('That is all there is.');
        await toStore();
        await fillOf('Sleep Seed');
        expect(why()).toBe('That is all there is.');
    });

    it('a stack that is full, or bigger from finds, gets no more and keeps what it has', async () => {
        const berries = bagLimitFor('oran_berry')!;
        const bag = [{ itemKey: 'reviver_seed', count: 10 }, { itemKey: 'reviver_seed', count: 5 }, { itemKey: 'oran_berry', count: berries }];
        await open({ bag, storable: storableItems(bag) });
        for (const [name, held, max] of [['Reviver Seed', 15, 10], ['Oran Berry', berries, berries]] as const) {
            expect(label(name)).toContain(`${held} in your bag, Fills up to ${max}, You have a full stack`);
            await press(tile(name));
            expect([fill().disabled, plus().getAttribute('aria-disabled')]).toEqual([true, 'true']);
            expect(why()).toBe(`A restock fills an item up to one stack: ${max}.`);
        }
        // Storing them has no such limit
        await toStore();
        await fillOf('Reviver Seed');
        expect(label('Reviver Seed')).toContain('Storing 15');
    });

    it('what is stored frees slots for what is taken, and taking it back says what is over', async () => {
        await open({ slotCap: 3 });
        expect(label('Max Elixir')).toContain('No free slot');
        await press(tile('Max Elixir'));
        expect(fill().disabled).toBe(true);
        expect(why()).toBe('No free slot');
        await toStore();
        await fillOf('Reviver Seed');
        await side('In storage');
        expect(label('Max Elixir')).not.toContain('No free slot');
        await fillOf('Max Elixir');
        expect(foot()).toContain('Free bag slots: 0 of 3');
        expect(confirm().disabled).toBe(false);

        await toStore();
        await fillOf('Reviver Seed');
        // The Elixirs stay picked, and nothing goes until there is a slot for them
        expect(foot()).toContain('Taking 7 Storing 0');
        expect(foot()).toContain('Free slots your bag still needs: 1. Store more or take less.');
        expect(confirm().disabled).toBe(true);
        await press(confirm());
        expect(close).not.toHaveBeenCalled();
    });

    it('a full storage takes in only what fills an open stack, until something is taken out', async () => {
        // 1 stack of Reviver Seeds, 3 bands, 1 of Elixirs and 1 of Berries
        await open({ caps: { kangaskhan: 6, home: 5, materials: 5, exclusive: 5 } });
        await toStore();
        expect(label('Sleep Seed')).toContain('Storage is full');
        expect(label('Reviver Seed')).not.toContain('Storage is full');
        await side('In storage');
        await fillOf('Oran Berry');
        await toStore();
        // Some Berries stay behind, so their space is still theirs
        expect(label('Sleep Seed')).toContain('Storage is full');
        await side('In storage');
        await fillOf('Oran Berry');
        expect(foot()).toContain('Taking 0');
        await fillOf('Power Band');
        await toStore();
        await fillOf('Sleep Seed');
        expect(foot()).toContain('Kangaskhan 5/6');
        await side('In storage');
        await press(tile('Power Band'));
        await key(spin()!, 'Home');
        expect(foot()).toContain('Storage has no room for all of this. Store less or take more.');
        expect(confirm().disabled).toBe(true);
    });

    it('an item goes one way: picked on one side, it is let go on the other', async () => {
        await open();
        await fillOf('Reviver Seed');
        await toStore();
        expect(label('Reviver Seed')).toContain('Taking 6');
        await fillOf('Reviver Seed');
        await press(confirm());
        expect(close).toHaveBeenCalledExactlyOnceWith({ take: [], store: [{ itemId: 'reviver_seed', qty: 4 }] });
    });

    it('stuck copies, the Egg and a find of this floor stay in the bag, and it says why', async () => {
        const bag = [{ itemKey: 'sleep_seed', count: 3, sticky: true }, { itemKey: EGG_ITEM_ID, count: 1 }, { itemKey: 'max_elixir', count: 2 }];
        await open({ bag, storable: storableItems(bag.slice(0, 2)) });
        await toStore();
        expect(tiles()).toHaveLength(2);
        expect(label('Sleep Seed')).toBe('Sleep Seed, 3 in your bag, Stuck ×3, 10 a stack');
        expect(label('Max Elixir')).toContain('Picked up on this floor, so it stays in your bag');
        for (const [name, reason] of [['Sleep Seed', text('story.bag.sticky.cantDeposit')], ['Max Elixir', 'Picked up on this floor, so it stays in your bag']]) {
            await press(tile(name));
            expect([fill().disabled, why()]).toEqual([true, reason]);
        }
    });

    it('works by keys alone: tile, number, back to the tile, and Escape leaves the pane, not the dialog', async () => {
        await open();
        tile('Reviver Seed').focus();
        await press(tile('Reviver Seed'));
        expect(document.activeElement).toBe(spin());
        await key(spin()!, 'ArrowUp');
        await key(spin()!, 'ArrowUp');
        expect(spin()!.getAttribute('aria-valuetext')).toBe(text('story.storage.qty.valuetext', { count: 2, max: 6 }));
        await key(spin()!, 'End');
        await key(spin()!, 'ArrowDown');
        await key(spin()!, 'Enter');
        expect(document.activeElement).toBe(tile('Reviver Seed'));
        expect(label('Reviver Seed')).toContain('Taking 5');
        await press(tile('Reviver Seed'));
        await key(spin()!, 'Escape');
        expect(document.activeElement).toBe(tile('Reviver Seed'));
        expect(close).not.toHaveBeenCalled();
    });

    it('E and Q switch sides and land on the first tile, never on a number', async () => {
        await open();
        tile('Max Elixir').focus();
        // The strip's own answer to the keys, which it reads only in a dialog container
        const strip = fixture.debugElement.query(By.directive(PmdTabStripComponent)).componentInstance as { choose(side: string, keepInStrip: boolean): void };
        for (const to of ['store', 'take']) {
            strip.choose(to, false);
            await settle();
            await vi.waitFor(() => expect(document.activeElement).toBe(tiles()[0]));
        }
        expect(document.activeElement!.getAttribute('aria-label')).toContain('Reviver Seed, 40 in storage');
    });

    it('F on a tile picks as many as fit, and lets them go, on either side', async () => {
        await open();
        for (const word of ['Taking 6', 'Storing 4']) {
            tile('Reviver Seed').focus();
            await key(tile('Reviver Seed'), 'f');
            expect(label('Reviver Seed')).toContain(word);
            await key(tile('Reviver Seed'), 'f');
            expect(label('Reviver Seed')).not.toMatch(/Taking|Storing/);
            await toStore();
        }
    });

    it('keeps every pick while the list shows one kind', async () => {
        await open();
        await fillOf('Reviver Seed');
        const select = el().querySelector<HTMLSelectElement>('.filter select')!;
        select.value = 'held';
        select.dispatchEvent(new Event('change'));
        await settle();
        expect(tiles().map(button => button.getAttribute('aria-label')!.split(',')[0])).toEqual(['Power Band']);
        const panel = el().querySelector('[role="tabpanel"]')!;
        expect(panel.getAttribute('aria-labelledby')).toBe(el().querySelector('[role="tab"][aria-selected="true"]')!.id);
        await press(confirm());
        expect(close).toHaveBeenCalledExactlyOnceWith({ take: [{ itemId: 'reviver_seed', qty: 6 }], store: [] });
    });

    it("the frame's X closes it with no answer", async () => {
        await open();
        await fillOf('Reviver Seed');
        await press(el().querySelector<HTMLButtonElement>('[data-pmd-frame-close]')!);
        expect(close.mock.calls.every(([answer]) => !answer)).toBe(true);
        expect(close).toHaveBeenCalledOnce();
    });

    it('on a phone held sideways the counts and the confirm share the page rail\'s row, once', async () => {
        media.set(UI_SHORT_SCREEN_QUERY, true);
        await open();
        expect(el().querySelectorAll('button.confirm')).toHaveLength(1);
        expect(el().querySelectorAll('.filter select')).toHaveLength(1);
        expect(el().querySelector('.shelf-foot.row')!.contains(confirm())).toBe(true);
        await fillOf('Max Elixir');
        await press(confirm());
        expect(close).toHaveBeenCalledExactlyOnceWith({ take: [{ itemId: 'max_elixir', qty: 7 }], store: [] });
    });

    it('an empty storage and an empty bag say so, with nothing to confirm', async () => {
        await open({ stored: [], bag: [], storable: [] });
        expect(el().querySelector('.cell.empty')!.textContent).toContain(text('story.storage.vaultEmpty'));
        await toStore();
        expect(el().querySelector('.cell.empty')!.textContent).toContain(text('story.storage.bagEmpty'));
        expect(confirm().disabled).toBe(true);
    });

    it('says how the waiting party stands, politely (doc 97 §5.2)', async () => {
        await open();
        const status = () => el().querySelector('app-move-wait-line [role="status"]')!;
        expect(status().textContent).toBe('');
        TestBed.inject(MoveWaitNoticeService).show(ownNoteLine(60, true));
        await settle();
        expect(status().textContent).toBe(text('dungeon.log.party.restock-wait-left-self', { seconds: 60 }));
    });

    it('a used restock is one line and one way out', async () => {
        await open({}, PitRestockUsedDialogComponent);
        expect(el().textContent).toContain('You already restocked here. There is one restock in every ' + BALANCE.pitRest.restockEveryFloors + ' floors.');
        expect(tiles()).toEqual([]);
        await press([...el().querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent!.includes('Continue'))!);
        expect(close).toHaveBeenCalledOnce();
    });
});
