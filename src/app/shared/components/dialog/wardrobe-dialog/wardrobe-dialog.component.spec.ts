import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { AppearanceService } from '../../../../core/services/appearance/appearance.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { WardrobeOwnershipService } from '../../../../core/services/wardrobe/wardrobe-ownership.service';
import { ACCESSORIES } from '../../../config/accessories.config';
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
/** The row for `id`, walking the cursor down until the list's window shows it. */
async function reveal(id: string): Promise<HTMLButtonElement> {
    // Every row is reachable: three "none" rows plus the whole catalogue.
    for (let i = 0; i < ACCESSORIES.length + 3; i++) {
        const found = choices().find(button => button.textContent?.includes(`story.wardrobe.${id}`));
        if (found) return found;
        key(document.activeElement as HTMLElement, 'ArrowDown');
        await settle();
    }
    throw new Error(`no row for ${id}`);
}

describe('wardrobe input and saving', () => {
    let pad: Subject<{ type: string; action: string }>;
    let set: ReturnType<typeof vi.fn>;
    let markDirty: ReturnType<typeof vi.fn>;
    let restoreVisibility: () => void;
    /** What the ownership service reports — set before `beforeEach` opens the dialog. */
    let owned = new Set<string>();

    beforeEach(async () => {
        pad = new Subject();
        set = vi.fn(async (_id: string, ids: string[]) => ids);
        markDirty = vi.fn();
        const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentElement; } });
        restoreVisibility = () => Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
        TestBed.configureTestingModule({ providers: [
            { provide: AppearanceService, useValue: { get: async () => ['straw-hat'], set } },
            { provide: WardrobeOwnershipService, useValue: { load: async () => owned } },
            { provide: SyncService, useValue: { markDirty } },
            // The key, then its params, so a nested line shows what it was given.
            { provide: TranslationService, useValue: { instant: (value: string, params?: Record<string, unknown>) =>
                params ? `${value} ${Object.values(params).join(' ')}` : value } },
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
        owned = new Set();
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
        await settle();
        expect(choices()[1].getAttribute('aria-pressed')).toBe('false');
        expect(choices()[2].getAttribute('aria-pressed')).toBe('true');
        const pendant = await reveal('gold-pendant');
        pendant.click();
        await settle();
        expect(pendant.getAttribute('aria-pressed')).toBe('true');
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
        // Out of the list: the catalogue pages now, so Right lands on the rail's page control first.
        expect(choices()).not.toContain(document.activeElement);
        expect(document.querySelector('cdk-dialog-container')?.contains(document.activeElement)).toBe(true);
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

    it('lists an unowned earned piece as locked, says what earns it, and never equips it', async () => {
        const golden = choices().find(button => button.textContent?.includes('story.wardrobe.golden-toque'))!;
        expect(golden.getAttribute('aria-disabled')).toBe('true');
        expect(golden.hasAttribute('aria-pressed')).toBe(false);
        expect(golden.textContent).toContain('story.wardrobe.locked');
        expect(golden.querySelector('svg.swatch')?.getAttribute('aria-hidden')).toBe('true');
        golden.click();
        await settle();
        expect(document.querySelector('.actions [role="status"]')?.textContent).toContain('story.wardrobe.locked');
        document.querySelector<HTMLButtonElement>('.actions button')!.click();
        await settle();
        expect(set).toHaveBeenCalledExactlyOnceWith('member-a', ['straw-hat']);
    });

    it('names the station that makes a crafted piece in its locked hint (doc 53 §10)', async () => {
        choices()[0].focus();
        const scarf = await reveal('cloth-scarf');
        expect(scarf.getAttribute('aria-disabled')).toBe('true');
        expect(scarf.textContent).toContain('story.wardrobe.locked story.wardrobe.earn.craft story.crafting.station.loom');
        scarf.click();
        await settle();
        expect(document.querySelector('.actions [role="status"]')?.textContent)
            .toContain('story.wardrobe.earn.craft story.crafting.station.loom');
    });

    it('offers the face slot between hat and neck', async () => {
        choices()[0].focus();
        const monocle = await reveal('monocle');
        expect(monocle.textContent).toContain('story.wardrobe.face');
        expect(monocle.hasAttribute('aria-disabled')).toBe(false);
    });

    it('lists every piece in the catalogue, a Wares piece locked with where to buy it', async () => {
        choices()[0].focus();
        const seen = new Set<string>();
        for (let i = 0; i < ACCESSORIES.length + 3; i++) {
            for (const button of choices()) {
                const id = /story\.wardrobe\.([a-z0-9-]+)$/m.exec(button.querySelector('.label')?.textContent ?? '')?.[1];
                if (id) seen.add(id);
            }
            key(document.activeElement as HTMLElement, 'ArrowDown');
            await settle();
        }
        expect(ACCESSORIES.filter(def => !seen.has(def.id)).map(def => def.id)).toEqual([]);
        key(document.activeElement as HTMLElement, 'Home');
        await settle();
        const crown = await reveal('crown');
        expect(crown.getAttribute('aria-disabled')).toBe('true');
        expect(crown.querySelector('svg.swatch rect')).not.toBeNull();
        crown.click();
        await settle();
        expect(document.querySelector('.actions [role="status"]')?.textContent).toContain('story.wardrobe.locked');
    });
});

describe('wardrobe — a bought Wares piece', () => {
    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    it('is worn like any other once owned', async () => {
        const set = vi.fn(async (_id: string, ids: string[]) => ids);
        const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentElement; } });
        try {
            TestBed.configureTestingModule({ providers: [
                { provide: AppearanceService, useValue: { get: async () => [], set } },
                { provide: WardrobeOwnershipService, useValue: { load: async () => new Set(['feather-pin']) } },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: TranslationService, useValue: { instant: (value: string) => value } },
                { provide: LibGamepadService, useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject() } },
            ] });
            TestBed.inject(DialogService).open(WardrobeDialogComponent, { data: { rosterId: 'member-a', species: 'Pikachu' } });
            TestBed.inject(ApplicationRef).tick();
            await settle();
            choices()[0].focus();
            const pin = await reveal('feather-pin');
            expect(pin.hasAttribute('aria-disabled')).toBe(false);
            pin.click();
            await settle();
            expect(pin.getAttribute('aria-pressed')).toBe('true');
            document.querySelector<HTMLButtonElement>('.actions button')!.click();
            await settle();
            expect(set).toHaveBeenCalledExactlyOnceWith('member-a', ['feather-pin']);
        } finally {
            Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
        }
    });
});
