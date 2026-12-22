import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import type { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LIB_GAME_MENU_ACTIONS, LibGamepadInputDevice, LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { enText } from '../../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../../testing/fake-gamepad';
import { switchablePack } from '../../../../../../testing/switchable-pack';
import { describeItem } from '../../../../../shared/config/item-registry';
import { TrawlPickDialogComponent, type TrawlPickData } from './trawl-pick-dialog.component';

/** Trawl's pick (doc 95 §4), read as a player reads it: the real en.json copy. */

const ITEMS: TrawlPickData['items'] = [
    { itemKey: 'oran_berry', count: 1 },
    { itemKey: 'gravelerock', count: 4 },
];

function render(extra: Provider[] = []) {
    const close = vi.fn();
    const pad = new Subject<unknown>();
    TestBed.configureTestingModule({
        imports: [TrawlPickDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { items: ITEMS } satisfies TrawlPickData },
            { provide: DialogRef, useValue: { close, disableClose: true, config: { disableClose: true } } },
            { provide: TranslationService, useValue: { instant: (key: string) => enText(key) } },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
            ...extra,
        ],
    });
    const fixture = TestBed.createComponent(TrawlPickDialogComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const rows = () => [...root.querySelectorAll<HTMLButtonElement>('.lib-game-menu-item')];
    const box = () => root.querySelector('.box')!.textContent!.replace(/\s+/g, ' ').trim();
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    /** A key on the focused row, as the browser or the dialog's d-pad bridge sends it. */
    const arrow = async (key: string) => {
        (document.activeElement ?? root).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await settle();
    };
    return { root, rows, box, close, pad, arrow, settle };
}

describe('TrawlPickDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('lists every gathered item with its count, then Keep none, with no way out but the list', () => {
        const { root, rows } = render();
        expect(root.querySelector('h2.title')?.textContent).toBe('Trawl: keep one item');
        expect(rows()).toHaveLength(3);
        expect(rows()[0].getAttribute('aria-label')).toBe('Oran Berry, 1');
        expect(rows()[1].getAttribute('aria-label')).toBe('Gravelerock, 4');
        expect(rows()[1].textContent).toContain('×4');
        expect(rows()[2].textContent?.trim()).toBe('Keep none');
        expect(root.querySelector('[data-pmd-frame-close]')).toBeNull();
    });

    it('names the items in the language on screen, through a switch while it is open (#7288)', async () => {
        const pack = switchablePack('es');
        const { root, rows, settle } = render(pack.providers);
        await settle();
        const name = () => rows()[0].querySelector('.name')!;
        expect(name().textContent!.trim()).toBe('Baya Aranja');
        expect(name().hasAttribute('lang')).toBe(false);
        expect(rows()[0].getAttribute('aria-label')).toBe('Baya Aranja, 1');
        expect(root.querySelector('app-item-box .name')!.textContent!.trim()).toBe('Baya Aranja');

        pack.language.set('ja');
        await settle();
        expect(name().textContent!.trim()).toBe('Oran Berry');
        expect(name().getAttribute('lang')).toBe('en');
        expect(rows()[0].getAttribute('aria-label')).toBe('Oran Berry, 1');
    });

    it('a tap or a click keeps that row: its index, or null for Keep none', () => {
        const { rows, close } = render();
        rows()[1].click();
        expect(close).toHaveBeenLastCalledWith(1);
        rows()[0].click();
        expect(close).toHaveBeenLastCalledWith(0);
        rows()[2].click();
        expect(close).toHaveBeenLastCalledWith(null);
    });

    it('says what the item under the cursor does, and points its row at the box', async () => {
        const { root, rows, box, arrow, settle } = render();
        await settle();
        expect(document.activeElement).toBe(rows()[0]);
        expect(box()).toContain(describeItem('oran_berry'));
        const boxId = root.querySelector('.box')!.id;
        expect(rows().map(row => row.getAttribute('aria-describedby'))).toEqual([boxId, null, null]);

        await arrow('ArrowDown');
        expect(box()).toContain(describeItem('gravelerock'));
        expect(rows().map(row => row.getAttribute('aria-describedby'))).toEqual([null, boxId, null]);

        await arrow('ArrowDown');
        expect(box()).toBe('You take nothing, and every item here is gone.');
    });

    it.each(['Enter', ' '] as const)('the key %j picks the row the cursor walked to', async key => {
        const { rows, close, arrow, settle } = render();
        await settle();
        await arrow('ArrowDown');
        expect(document.activeElement).toBe(rows()[1]);
        pressActivationKey(rows()[1], key);
        expect(close).toHaveBeenCalledExactlyOnceWith(1);
    });

    it('leaves the pad to the dialog\'s bridge: the list owns its arrows and takes no pad action itself', async () => {
        const { rows, close, pad, settle } = render();
        await settle();
        expect(rows()[0].closest('[data-pmd-arrow-owner]')).not.toBeNull();
        for (const action of Object.values(LIB_GAME_MENU_ACTIONS)) {
            pad.next({ type: 'down', action, device: LibGamepadInputDevice.GAMEPAD });
        }
        await settle();
        expect(document.activeElement).toBe(rows()[0]);
        expect(close).not.toHaveBeenCalled();
    });

    it('Escape takes nothing and closes nothing: a stray press must not cost the pick', async () => {
        const { rows, close, pad, settle } = render();
        await settle();
        pad.next({ type: 'down', action: LIB_GAME_MENU_ACTIONS.BACK, device: LibGamepadInputDevice.KEYBOARD });
        await settle();
        expect(close).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(rows()[0]);
    });
});
