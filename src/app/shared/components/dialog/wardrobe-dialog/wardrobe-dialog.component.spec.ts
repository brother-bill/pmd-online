import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { AppearanceService } from '../../../../core/services/appearance/appearance.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { WardrobeDialogComponent } from './wardrobe-dialog.component';

async function settle(): Promise<void> {
    for (let i = 0; i < 8; i++) await Promise.resolve();
    TestBed.inject(ApplicationRef).tick();
}
function choices(): HTMLButtonElement[] {
    return [...document.querySelectorAll<HTMLButtonElement>('.choice')];
}
function key(element: HTMLElement, value: string): void {
    const event = new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    // jsdom omits native button key activation. Model it only if uncancelled.
    if (!event.defaultPrevented && (value === ' ' || value === 'Enter')) element.click();
}

describe('wardrobe input and saving', () => {
    let pad: Subject<{ type: string; action: string }>;
    let set: ReturnType<typeof vi.fn>;
    let markDirty: ReturnType<typeof vi.fn>;
    let restoreVisibility: () => void;

    beforeEach(async () => {
        pad = new Subject();
        set = vi.fn(async (_id: string, ids: string[]) => ids);
        markDirty = vi.fn();
        const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentElement; } });
        restoreVisibility = () => Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
        TestBed.configureTestingModule({ providers: [
            { provide: AppearanceService, useValue: { get: async () => ['straw-hat'], set } },
            { provide: SyncService, useValue: { markDirty } },
            { provide: TranslationService, useValue: { instant: (value: string) => value } },
            { provide: LibGamepadService, useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad } },
        ] });
        TestBed.inject(DialogService).open(WardrobeDialogComponent, { data: { rosterId: 'member-a', species: 'Pikachu' } });
        TestBed.inject(ApplicationRef).tick();
        await settle();
    });
    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        pad.complete();
        restoreVisibility();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    it('exposes a named dialog, pressed state, and one tab stop for the choices', () => {
        const dialog = document.querySelector('cdk-dialog-container')!;
        expect(dialog.getAttribute('aria-label')).toBe('story.wardrobe.title');
        expect(choices()[1].getAttribute('aria-pressed')).toBe('true');
        expect(dialog.querySelectorAll('.choices [tabindex="0"]')).toHaveLength(1);
        expect(choices().every(button => !!button.textContent?.trim())).toBe(true);
    });

    it('selects with keyboard and touch, keeps slots exclusive, and persists only on Save', async () => {
        choices()[1].focus();
        key(choices()[1], 'ArrowDown');
        await settle();
        expect(document.activeElement).toBe(choices()[2]);
        key(choices()[2], ' ');
        choices()[4].click();
        await settle();
        expect(choices()[1].getAttribute('aria-pressed')).toBe('false');
        expect(choices()[2].getAttribute('aria-pressed')).toBe('true');
        expect(choices()[4].getAttribute('aria-pressed')).toBe('true');
        expect(set).not.toHaveBeenCalled();
        document.querySelector<HTMLButtonElement>('.actions button')!.click();
        await settle();
        expect(set).toHaveBeenCalledExactlyOnceWith('member-a', ['ribbon-hat', 'gold-pendant']);
        expect(markDirty).toHaveBeenCalledOnce();
    });

    it('uses the shipped d-pad/A bridge and can leave the list to save or cancel', async () => {
        choices()[1].focus();
        pad.next({ type: 'down', action: 'pmdDialogDown' });
        await settle();
        expect(document.activeElement).toBe(choices()[2]);
        pad.next({ type: 'down', action: 'pmdDialogConfirm' });
        await settle();
        expect(choices()[2].getAttribute('aria-pressed')).toBe('true');
        choices()[4].focus();
        await settle();
        pad.next({ type: 'down', action: 'pmdDialogRight' });
        await settle();
        expect(document.activeElement).toBe(document.querySelector('.actions button'));
        pad.next({ type: 'down', action: 'pmdDialogCancel' });
        await settle();
        expect(set).not.toHaveBeenCalled();
    });

    it('clears each slot and announces storage errors without closing', async () => {
        choices()[0].click();
        set.mockRejectedValueOnce(new Error('disk full'));
        document.querySelector<HTMLButtonElement>('.actions button')!.click();
        await settle();
        expect(set).toHaveBeenCalledExactlyOnceWith('member-a', []);
        expect(document.querySelector('.actions [role="status"]')?.textContent).toContain('story.wardrobe.error');
        expect(document.querySelector('cdk-dialog-container')).not.toBeNull();
        expect(markDirty).not.toHaveBeenCalled();
    });
});
