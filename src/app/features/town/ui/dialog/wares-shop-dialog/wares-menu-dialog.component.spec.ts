import { DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { enTranslation } from '../../../../../../testing/fakes/translation';
import { SHOP_DIALOG } from '../../../../../core/dialogs/shop.dialog';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { View2dOnlyService } from '../../../../home/services/view-2d-only.service';
import { WaresMenuDialogComponent } from './wares-menu-dialog.component';
import { WaresQuickDialogComponent } from './wares-quick-dialog.component';

afterEach(() => TestBed.resetTestingModule());

function mount({ flat = false } = {}) {
    const close = vi.fn();
    const over = new Subject<void>();
    const dialogs = { open: vi.fn(() => ({ closed: over })), openDialog: vi.fn(() => ({ closed: over })) };
    TestBed.configureTestingModule({
        providers: [
            { provide: DialogRef, useValue: { close, config: {} } },
            { provide: DialogService, useValue: dialogs },
            { provide: TranslationService, useValue: enTranslation() },
            { provide: View2dOnlyService, useValue: { camp: () => flat } },
        ],
    });
    const fixture = TestBed.createComponent(WaresMenuDialogComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const press = (choice: string) => root.querySelector<HTMLButtonElement>(`[data-choice="${choice}"]`)!.click();
    const covered = (): boolean => {
        fixture.detectChanges();
        return root.querySelector('app-pmd-dialog-frame')!.classList.contains('covered');
    };
    return { close, dialogs, over, root, press, covered };
}

describe('Sudowoodo\'s menu', () => {
    it('has the quick shop first, then the Workshop, the shop to walk round and the way out, each a button that says what it has', () => {
        const { root } = mount();
        const said = [...root.querySelectorAll('button[data-choice]')].map(button => [...(button.children.length ? button.children : [button])].map(part => part.textContent!.trim()));
        expect(said).toEqual([
            ['Quick shop', 'Today\'s furniture, outfits, emotes, ground, seeds, and selling.'],
            ['Workshop', 'Crafting Table, tools, materials and recipe scrolls.'],
            ['Browse', 'Walk around the 3D shop and look into every showroom.'],
            ['Leave'],
        ]);
    });

    it('has no shop to walk round on a device that cannot draw it, and all of the rest', () => {
        const { root } = mount({ flat: true });
        expect([...root.querySelectorAll<HTMLElement>('button[data-choice]')].map(button => button.dataset['choice'])).toEqual(['quick', 'workshop', 'leave']);
    });

    it('leaves the walk into the shop to the camp', () => {
        const { close, dialogs, press } = mount();
        press('browse');
        expect(close).toHaveBeenCalledExactlyOnceWith('walk-in');
        expect(dialogs.open).not.toHaveBeenCalled();
        expect(dialogs.openDialog).not.toHaveBeenCalled();
    });

    it('opens the list and the Workshop over itself, and stays for the next', () => {
        const { close, dialogs, over, press, covered } = mount();
        expect(covered()).toBe(false);
        press('quick');
        expect(dialogs.open).toHaveBeenCalledExactlyOnceWith(WaresQuickDialogComponent);
        // Out of sight under it, for a window lets a little through.
        expect(covered()).toBe(true);
        over.next();
        expect(covered()).toBe(false);
        press('workshop');
        expect(dialogs.openDialog).toHaveBeenCalledExactlyOnceWith(SHOP_DIALOG, { data: { kind: 'wares', only: ['workshop'] } });
        expect(close).not.toHaveBeenCalled();
    });

    it('is left with nothing chosen', () => {
        const { close, press } = mount();
        press('leave');
        expect(close).toHaveBeenCalledExactlyOnceWith();
    });
});
