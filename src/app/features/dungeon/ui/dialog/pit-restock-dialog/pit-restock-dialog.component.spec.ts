import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { useBagLimits } from '../../../../../../testing/bag-limits-switch';
import { EN_PACK, enText } from '../../../../../../testing/en-pack';
import { FakeMediaMatcher } from '../../../../../../testing/fake-media-matcher';
import { UI_SHORT_SCREEN_QUERY } from '../../../../../shared/config/ui-scale.config';
import { ownNoteLine } from '../../../../multiplayer/lib/party-wait-lines';
import { MoveWaitNoticeService } from '../../../../multiplayer/services/move-wait-notice.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { bagSlotDepth } from '../../../../../shared/lib/items/item-stacking';
import type { PitRestockSheet } from '../../../lib/pit-restock';
import { PitRestockDialogComponent } from './pit-restock-dialog.component';
import { PitRestockUsedDialogComponent } from './pit-restock-used-dialog.component';

/**
 * Kangaskhan's restock (doc 104 §6) against the real en.json: what each item
 * says, what may be picked beside the other picks, and the one answer it
 * closes with. Moving the items is `pit-restock.spec.ts`'s.
 */
const SHEET: PitRestockSheet = {
    bag: [
        { itemKey: 'reviver_seed', count: 4 },
        { itemKey: 'escape_orb', count: 3 },
        { itemKey: 'oran_berry', count: 2 },
    ],
    slotCap: 5,
    stored: [
        { itemId: 'reviver_seed', qty: 6 },
        { itemId: 'escape_orb', qty: 9 },
        { itemId: 'power_band', qty: 3 },
        { itemId: 'max_elixir', qty: 7 },
        { itemId: 'oran_berry', qty: 1 },
    ],
};

const text = (key: string, params: Record<string, unknown> = {}) =>
    enText(key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));

/** What fits with `free` slots: the rest of the open stack, and a stack a slot. */
function fits(itemId: string, held: number, free: number, stored: number): number {
    const depth = bagSlotDepth(itemId);
    return Number.isFinite(depth) ? Math.min(stored, ((depth - (held % depth)) % depth) + free * depth) : stored;
}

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

    it('says of each item what storage and the bag hold and how deep its stack is, and refuses no pile that is full (owner 2026-12-25)', async () => {
        await open();
        expect(tiles()).toHaveLength(SHEET.stored.length);
        expect(label('Reviver Seed')).toBe('Reviver Seed, 6 in storage, 4 in your bag, Stacks up to 10');
        expect(label('Escape Orb')).toBe('Escape Orb, 9 in storage, 3 in your bag, Stacks up to 3');
        expect(label('Power Band')).toBe('Power Band, 3 in storage, Does not stack');
        await press(tile('Escape Orb'));
        expect(fill().textContent!.trim()).toBe(`Take as many as fit: ${fits('escape_orb', 3, 2, 9)}`);
        expect(el().textContent).not.toContain('at most');
        expect(foot()).toBe('Free bag slots: 2 of 5 Items picked: 0');
    });

    it('closes once, with everything picked, and a pick can be taken back first', async () => {
        await open();
        expect(confirm().disabled).toBe(true);
        await press(tile('Reviver Seed'));
        expect(fill().textContent!.trim()).toBe('Take as many as fit: 6');
        await press(fill());
        expect(label('Reviver Seed')).toContain('Taking 6');
        await press(tile('Oran Berry'));
        await press(fill());
        await press(tile('Max Elixir'));
        await press(fill());
        await press(tile('Oran Berry'));
        expect(fill().textContent!.trim()).toBe('Take none');
        await press(fill());
        expect(foot()).toBe('Free bag slots: 1 of 5 Items picked: 13');
        expect(close).not.toHaveBeenCalled();
        await press(confirm());
        expect(close).toHaveBeenCalledExactlyOnceWith([{ itemId: 'reviver_seed', qty: 6 }, { itemId: 'max_elixir', qty: 7 }]);
    });

    it('never offers more than the slots the other picks leave', async () => {
        await open();
        await press(tile('Power Band'));
        expect(fill().textContent!.trim()).toBe('Take as many as fit: 2');
        await press(fill());
        expect(foot()).toBe('Free bag slots: 0 of 5 Items picked: 2');
        // The one refusal: the bag is full
        expect(label('Max Elixir')).toContain('No free slot');
        await press(tile('Max Elixir'));
        expect(fill().disabled).toBe(true);
        // What has a stack open still tops up
        expect(label('Reviver Seed')).not.toContain('No free slot');
    });

    it('opens another stack while a slot is free, and counts the slot', async () => {
        // Off, a stack is 99 deep: the same rule with a depth that is there whatever the limits do
        (BALANCE.bagLimits as { enabled: boolean }).enabled = false;
        await open({ bag: [{ itemKey: 'oran_berry', count: 90 }], slotCap: 3, stored: [{ itemId: 'oran_berry', qty: 500 }] });
        expect(fill().textContent!.trim()).toBe('Take as many as fit: 207');
        await press(tile('Oran Berry'));
        await key(spin()!, 'PageUp');
        expect(foot()).toBe('Free bag slots: 1 of 3 Items picked: 10');
        await press(fill());
        expect(foot()).toBe('Free bag slots: 0 of 3 Items picked: 207');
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

    it('F on a tile takes as many as fit, and puts them back', async () => {
        await open();
        tile('Reviver Seed').focus();
        await key(tile('Reviver Seed'), 'f');
        expect(label('Reviver Seed')).toContain('Taking 6');
        await key(tile('Reviver Seed'), 'f');
        expect(label('Reviver Seed')).not.toContain('Taking');
    });

    it('keeps every pick while the list shows one kind', async () => {
        await open();
        await press(tile('Reviver Seed'));
        await press(fill());
        await press([...el().querySelectorAll<HTMLElement>('[role="tab"]')].find(tab => tab.textContent!.includes('Held items'))!);
        expect(tiles().map(button => button.getAttribute('aria-label')!.split(',')[0])).toEqual(['Power Band']);
        const panel = el().querySelector('[role="tabpanel"]')!;
        expect(panel.getAttribute('aria-labelledby')).toBe(el().querySelector('[role="tab"][aria-selected="true"]')!.id);
        await press(confirm());
        expect(close).toHaveBeenCalledExactlyOnceWith([{ itemId: 'reviver_seed', qty: 6 }]);
    });

    it("the frame's X closes it with no answer", async () => {
        await open();
        await press(tile('Reviver Seed'));
        await press(fill());
        await press(el().querySelector<HTMLButtonElement>('[data-pmd-frame-close]')!);
        expect(close.mock.calls.every(([answer]) => !answer)).toBe(true);
        expect(close).toHaveBeenCalledOnce();
    });

    it('on a phone held sideways the counts and the confirm share the page rail\'s row, once', async () => {
        media.set(UI_SHORT_SCREEN_QUERY, true);
        await open();
        expect(el().querySelectorAll('button.confirm')).toHaveLength(1);
        expect(el().querySelector('.shelf-foot.row')!.contains(confirm())).toBe(true);
        await press(tile('Reviver Seed'));
        await press(fill());
        await press(confirm());
        expect(close).toHaveBeenCalledExactlyOnceWith([{ itemId: 'reviver_seed', qty: 6 }]);
    });

    it('an empty storage says so and has nothing to confirm', async () => {
        await open({ stored: [] });
        expect(el().querySelector('.cell.empty')!.textContent).toContain(text('story.storage.vaultEmpty'));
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
