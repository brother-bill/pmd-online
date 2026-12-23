import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { ACCESSORY_FIT_RULES, DEFAULT_ACCESSORY_SLOT_FIT, type AccessoryFit } from '@singularity/pmd-contracts';
import { AppearanceService } from '../../../../core/services/appearance/appearance.service';
import { FIGURE_SNAPSHOT } from '../../../../core/services/figure-snapshot/figure-snapshot';
import { SaveService } from '../../../../core/services/save/save.service';
import { BALANCE } from '../../../config/balance.config';
import { PortraitLoaderService } from '../../../lib/portraits/portrait-loader.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { WardrobeOwnershipService } from '../../../../core/services/wardrobe/wardrobe-ownership.service';
import { ACCESSORIES } from '../../../config/accessories.config';
import { openWardrobe, WardrobeDialogComponent } from './wardrobe-dialog.component';
import { WARDROBE_PREVIEW_FACINGS } from './wardrobe-preview.component';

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

/** The roster the preview reads its species and coat from (`WardrobeData.species` is a nickname). */
const ROSTER = [{ id: 'member-a', species: 'Pikachu', shiny: true, moves: [] }];
const NO_PORTRAITS = { getManifest: async () => null, preloadTraits: async () => undefined, buildImageUrl: () => '' };

function saveButton(): HTMLButtonElement {
    return document.querySelector<HTMLButtonElement>('.actions button')!;
}
function cancelButton(): HTMLButtonElement {
    return document.querySelectorAll<HTMLButtonElement>('.actions button')[1];
}
async function openTab(name: 'pieces' | 'adjust'): Promise<void> {
    const tab = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
        .find(button => button.textContent?.includes(`story.wardrobe.tab.${name}`))!;
    tab.click();
    await settle();
}
function center(): HTMLButtonElement {
    return document.querySelector<HTMLButtonElement>('.pad .center')!;
}
function arrow(dir: 'up' | 'down' | 'left' | 'right'): HTMLButtonElement {
    return document.querySelector<HTMLButtonElement>(`.pad .arrow[aria-label="story.wardrobe.adjust.${dir}"]`)!;
}
function where(): string {
    return document.querySelector('.where')?.textContent ?? '';
}
function tool(name: 'rotate-left' | 'rotate-right' | 'reset'): HTMLButtonElement {
    return document.querySelector<HTMLButtonElement>(`.tools .${name}`)!;
}
function radio(label: string): HTMLInputElement {
    const row = [...document.querySelectorAll<HTMLLabelElement>('label.option')].find(l => l.textContent?.includes(label));
    return row!.querySelector('input')!;
}
const hatFit = (over: Partial<typeof DEFAULT_ACCESSORY_SLOT_FIT>) => ({ ...DEFAULT_ACCESSORY_SLOT_FIT, ...over });

describe('wardrobe input and saving', () => {
    let pad: Subject<{ type: string; action: string }>;
    let set: ReturnType<typeof vi.fn>;
    let setLook: ReturnType<typeof vi.fn>;
    let markDirty: ReturnType<typeof vi.fn>;
    /** The saved look — set before `beforeEach` opens the dialog. */
    let saved: { ids: string[]; fit: AccessoryFit } = { ids: ['straw-hat'], fit: {} };
    let restoreVisibility: () => void;
    /** What the ownership service reports — set before `beforeEach` opens the dialog. */
    let owned = new Set<string>();

    beforeEach(async () => {
        pad = new Subject();
        set = vi.fn(async (_id: string, ids: string[]) => ids);
        setLook = vi.fn(async (_id: string, ids: string[], fit: AccessoryFit) => ({ ids, fit }));
        markDirty = vi.fn();
        const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentElement; } });
        restoreVisibility = () => Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
        TestBed.configureTestingModule({ providers: [
            { provide: AppearanceService, useValue: { getLook: async () => saved, set, setLook } },
            { provide: WardrobeOwnershipService, useValue: { load: async () => owned } },
            { provide: SaveService, useValue: { getRoster: async () => ROSTER } },
            { provide: PortraitLoaderService, useValue: NO_PORTRAITS },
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
        saved = { ids: ['straw-hat'], fit: {} };
    });

    it('exposes a named dialog, pressed state, and one tab stop for the choices', () => {
        const dialog = document.querySelector('cdk-dialog-container')!;
        expect(dialog.getAttribute('aria-label')).toBe('story.wardrobe.title');
        expect(choices()[1].getAttribute('aria-pressed')).toBe('true');
        expect(dialog.querySelectorAll('.choices [tabindex="0"]')).toHaveLength(1);
        expect(choices().every(button => !!button.textContent?.trim())).toBe(true);
    });

    it('opens on Pieces unless told Adjust, and closes with the look as it was saved', async () => {
        const selectedTab = () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
        expect(selectedTab()).toContain('story.wardrobe.tab.pieces');
        cancelButton().click();
        await settle();
        const ref = openWardrobe(TestBed.inject(DialogService), { rosterId: 'member-a', species: 'Pikachu', tab: 'adjust' });
        const closed = vi.fn();
        ref.closed.subscribe(closed);
        TestBed.inject(ApplicationRef).tick();
        await settle();
        expect(selectedTab()).toContain('story.wardrobe.tab.adjust');
        arrow('up').click();
        await settle();
        setLook.mockResolvedValueOnce({ ids: ['straw-hat'], fit: { hat: hatFit({ y: -1 }) } });
        saveButton().click();
        await settle();
        expect(closed).toHaveBeenCalledExactlyOnceWith({ ids: ['straw-hat'], fit: { hat: hatFit({ y: -1 }) } });
    });

    it('cannot be canceled while its save is being written; a save that fails lets it go again', async () => {
        cancelButton().click();
        await settle();
        const ref = openWardrobe(TestBed.inject(DialogService), { rosterId: 'member-a', species: 'Pikachu' });
        const closed = vi.fn();
        ref.closed.subscribe(closed);
        TestBed.inject(ApplicationRef).tick();
        await settle();
        let fail!: () => void;
        setLook.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = () => reject(new Error('disk full')))));
        saveButton().click();
        cancelButton().click();
        pad.next({ type: 'down', action: 'pmdDialogCancel' });
        await settle();
        expect(closed).not.toHaveBeenCalled();
        fail();
        await settle();
        cancelButton().click();
        expect(closed).toHaveBeenCalledExactlyOnceWith(undefined);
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
        expect(setLook).not.toHaveBeenCalled();
        document.querySelector<HTMLButtonElement>('.actions button')!.click();
        await settle();
        expect(setLook).toHaveBeenCalledExactlyOnceWith('member-a', ['ribbon-hat', 'gold-pendant'], {});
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
        expect(setLook).not.toHaveBeenCalled();
    });

    it('clears each slot and announces storage errors without closing', async () => {
        choices()[0].click();
        setLook.mockRejectedValueOnce(new Error('disk full'));
        document.querySelector<HTMLButtonElement>('.actions button')!.click();
        await settle();
        expect(setLook).toHaveBeenCalledExactlyOnceWith('member-a', [], {});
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
        expect(setLook).toHaveBeenCalledExactlyOnceWith('member-a', ['straw-hat'], {});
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

    it('says the story teaches a piece whose recipe no scroll does (doc 53 §15)', async () => {
        choices()[0].focus();
        const badge = await reveal('guild-badge');
        expect(badge.textContent).toContain('story.wardrobe.earn.craft-story story.crafting.station.anvil');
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

    it('lists worn slots only on the Adjust tab, and says so when nothing is worn', async () => {
        await openTab('adjust');
        const slots = [...document.querySelectorAll<HTMLInputElement>('input[name$="-slots"]')];
        expect(slots.map(input => input.value)).toEqual(['hat']);
        expect(slots[0].checked).toBe(true);
        expect(where()).toContain('story.wardrobe.adjust.where story.wardrobe.hat story.wardrobe.adjust.default');
        await openTab('pieces');
        choices()[0].click();
        await settle();
        await openTab('adjust');
        expect(center()).toBeNull();
        expect(document.querySelector('.tab-panel')?.textContent).toContain('story.wardrobe.adjust.none_worn');
    });

    it('nudges by touch a pixel a press, says it in words, and saves it with the look', async () => {
        await openTab('adjust');
        arrow('right').click();
        arrow('right').click();
        arrow('up').click();
        await settle();
        expect(where()).toContain('story.wardrobe.adjust.x_right 2');
        expect(where()).toContain('story.wardrobe.adjust.y_up 1');
        expect(setLook).not.toHaveBeenCalled();
        saveButton().click();
        await settle();
        expect(setLook).toHaveBeenCalledExactlyOnceWith('member-a', ['straw-hat'], { hat: hatFit({ x: 2, y: -1 }) });
        expect(markDirty).toHaveBeenCalledOnce();
    });

    it('keeps every pad action a visible button: four arrows that are not tab stops around one that is', async () => {
        await openTab('adjust');
        const pad = document.querySelector('.pad')!;
        expect(pad.getAttribute('role')).toBe('group');
        expect(pad.querySelectorAll('.arrow[tabindex="-1"]')).toHaveLength(4);
        expect(center().getAttribute('tabindex')).toBeNull();
        expect(center().getAttribute('aria-pressed')).toBe('false');
        expect(center().getAttribute('aria-describedby')).toMatch(/-where .*-hint$/);
    });

    it('needs Enter before the arrow keys nudge, and Escape leaves the pad without closing (doc 86 §2.3)', async () => {
        await openTab('adjust');
        center().focus();
        key(center(), 'ArrowLeft');
        await settle();
        // Not opted in: the arrow walked focus on, and moved nothing.
        expect(where()).toContain('story.wardrobe.adjust.default');
        center().focus();
        pressActivationKey(center(), 'Enter');
        await settle();
        expect(center().getAttribute('aria-pressed')).toBe('true');
        expect(document.querySelector('.hint')?.textContent).toContain('story.wardrobe.adjust.hint_keys_on');
        key(center(), 'ArrowLeft');
        key(center(), 'ArrowDown');
        key(center(), 'ArrowDown');
        await settle();
        expect(document.activeElement).toBe(center());
        expect(where()).toContain('story.wardrobe.adjust.x_left 1');
        expect(where()).toContain('story.wardrobe.adjust.y_down 2');
        key(center(), 'Escape');
        await settle();
        expect(center().getAttribute('aria-pressed')).toBe('false');
        expect(document.querySelector('cdk-dialog-container')).not.toBeNull();
        expect(document.activeElement).toBe(center());
        // Space opts in too, and so it out again.
        pressActivationKey(center(), ' ');
        await settle();
        expect(center().getAttribute('aria-pressed')).toBe('true');
        pressActivationKey(center(), ' ');
        await settle();
        expect(center().getAttribute('aria-pressed')).toBe('false');
    });

    it('nudges by pad: A opts in, the d-pad nudges, B leaves the pad and then closes', async () => {
        await openTab('adjust');
        center().focus();
        pad.next({ type: 'down', action: 'pmdDialogConfirm' });
        await settle();
        expect(center().getAttribute('aria-pressed')).toBe('true');
        pad.next({ type: 'down', action: 'pmdDialogRight' });
        pad.next({ type: 'down', action: 'pmdDialogUp' });
        await settle();
        expect(where()).toContain('story.wardrobe.adjust.x_right 1');
        expect(where()).toContain('story.wardrobe.adjust.y_up 1');
        expect(document.activeElement).toBe(center());
        pad.next({ type: 'down', action: 'pmdDialogCancel' });
        await settle();
        expect(center().getAttribute('aria-pressed')).toBe('false');
        expect(document.querySelector('cdk-dialog-container')).not.toBeNull();
        pad.next({ type: 'down', action: 'pmdDialogCancel' });
        await settle();
        expect(document.querySelector('cdk-dialog-container')).toBeNull();
        expect(setLook).not.toHaveBeenCalled();
    });

    it('stops at the contract limits and says so', async () => {
        await openTab('adjust');
        const { x, y, rotation } = ACCESSORY_FIT_RULES;
        for (let i = 0; i < x.max + 2; i++) arrow('right').click();
        for (let i = 0; i < -y.min + 2; i++) arrow('up').click();
        for (let i = 0; i < rotation.max / rotation.step + 2; i++) tool('rotate-right').click();
        await settle();
        expect(where()).toContain(`story.wardrobe.adjust.x_right ${x.max}`);
        expect(where()).toContain(`story.wardrobe.adjust.y_up ${-y.min}`);
        expect(where()).toContain(`story.wardrobe.adjust.turn_right ${rotation.max}`);
        expect(where()).toContain('story.wardrobe.adjust.limit');
        arrow('left').click();
        await settle();
        expect(where()).not.toContain('story.wardrobe.adjust.limit');
        saveButton().click();
        await settle();
        expect(setLook).toHaveBeenCalledExactlyOnceWith('member-a', ['straw-hat'], {
            hat: hatFit({ x: x.max - x.step, y: y.min, rotation: rotation.max }),
        });
    });

    it('turns from the toolbar by Enter and Space, sets the layer, and resets to the default', async () => {
        await openTab('adjust');
        const tools = document.querySelector('.tools')!;
        expect(tools.getAttribute('role')).toBe('toolbar');
        pressActivationKey(tool('rotate-left'), 'Enter');
        pressActivationKey(tool('rotate-left'), ' ');
        await settle();
        const step = ACCESSORY_FIT_RULES.rotation.step;
        expect(where()).toContain(`story.wardrobe.adjust.turn_left ${2 * step}`);
        const behind = radio('story.wardrobe.adjust.layer_option_behind');
        behind.click();
        await settle();
        expect(behind.checked).toBe(true);
        expect(where()).toContain('story.wardrobe.adjust.layer_behind');
        arrow('down').click();
        await settle();
        pressActivationKey(tool('reset'), 'Enter');
        await settle();
        expect(where()).toContain('story.wardrobe.adjust.default');
        expect(radio('story.wardrobe.adjust.layer_option_auto').checked).toBe(true);
        saveButton().click();
        await settle();
        expect(setLook).toHaveBeenCalledExactlyOnceWith('member-a', ['straw-hat'], {});
    });

    it('keeps the nudge on a swap and clears it on "No hat"', async () => {
        await openTab('adjust');
        arrow('right').click();
        await settle();
        await openTab('pieces');
        choices()[2].click();
        await settle();
        expect(choices()[2].getAttribute('aria-pressed')).toBe('true');
        await openTab('adjust');
        expect(where()).toContain('story.wardrobe.adjust.x_right 1');
        await openTab('pieces');
        choices()[0].click();
        choices()[2].click();
        await settle();
        await openTab('adjust');
        expect(where()).toContain('story.wardrobe.adjust.default');
        saveButton().click();
        await settle();
        expect(setLook).toHaveBeenCalledExactlyOnceWith('member-a', ['ribbon-hat'], {});
    });

    it('Cancel writes nothing, whatever was nudged', async () => {
        await openTab('adjust');
        arrow('right').click();
        tool('rotate-right').click();
        await settle();
        cancelButton().click();
        await settle();
        expect(document.querySelector('cdk-dialog-container')).toBeNull();
        expect(setLook).not.toHaveBeenCalled();
        expect(set).not.toHaveBeenCalled();
        expect(markDirty).not.toHaveBeenCalled();
    });

    it('announces a failed save of a nudge and stays open', async () => {
        await openTab('adjust');
        arrow('down').click();
        await settle();
        setLook.mockRejectedValueOnce(new Error('disk full'));
        saveButton().click();
        await settle();
        expect(setLook).toHaveBeenCalledExactlyOnceWith('member-a', ['straw-hat'], { hat: hatFit({ y: 1 }) });
        expect(document.querySelector('.actions [role="status"]')?.textContent).toContain('story.wardrobe.error');
        expect(document.querySelector('cdk-dialog-container')).not.toBeNull();
        expect(markDirty).not.toHaveBeenCalled();
    });

    it('falls back to the portrait when the game draws no picture', async () => {
        await new Promise(resolve => setTimeout(resolve, BALANCE.wardrobePreviewDebounceMs + 20));
        await settle();
        expect(document.querySelectorAll('app-wardrobe-preview .shot')).toHaveLength(1);
        expect(document.querySelector('app-wardrobe-preview .shot.portrait [role="img"]')?.getAttribute('aria-label'))
            .toBe('story.wardrobe.preview.portrait');
    });
});

describe('wardrobe preview strip', () => {
    let snapshot: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        snapshot = vi.fn(async (request: { facing: string }) => `data:image/png;base64,${request.facing}`);
        const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentElement; } });
        restore = () => Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
        TestBed.configureTestingModule({ providers: [
            { provide: AppearanceService, useValue: {
                getLook: async () => ({ ids: ['straw-hat'], fit: { hat: hatFit({ x: 1 }) } }),
                setLook: vi.fn(),
            } },
            { provide: WardrobeOwnershipService, useValue: { load: async () => new Set() } },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: SaveService, useValue: { getRoster: async () => ROSTER } },
            { provide: PortraitLoaderService, useValue: NO_PORTRAITS },
            { provide: FIGURE_SNAPSHOT, useValue: snapshot },
            { provide: TranslationService, useValue: { instant: (value: string) => value } },
            { provide: LibGamepadService, useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject() } },
        ] });
        // The title's name is a nickname: the preview must not draw it.
        TestBed.inject(DialogService).open(WardrobeDialogComponent, { data: { rosterId: 'member-a', species: 'Sparky' } });
        TestBed.inject(ApplicationRef).tick();
        await settle();
    });
    let restore: () => void;
    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        restore();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    const debounce = () => new Promise(resolve => setTimeout(resolve, BALANCE.wardrobePreviewDebounceMs + 20));

    it('draws one picture a facing of the roster species in the saved look, after the wait', async () => {
        expect(snapshot).not.toHaveBeenCalled();
        await debounce();
        await settle();
        expect(snapshot).toHaveBeenCalledTimes(WARDROBE_PREVIEW_FACINGS.length);
        expect(snapshot.mock.calls.map(([request]) => request.facing)).toEqual([...WARDROBE_PREVIEW_FACINGS]);
        expect(snapshot).toHaveBeenCalledWith(expect.objectContaining({
            species: 'Pikachu',
            variant: expect.objectContaining({ shiny: true }),
            accessories: ['straw-hat'],
            fit: { hat: hatFit({ x: 1 }) },
        }));
        const images = [...document.querySelectorAll<HTMLImageElement>('app-wardrobe-preview img')];
        expect(images.map(img => img.getAttribute('alt'))).toEqual(WARDROBE_PREVIEW_FACINGS.map(f => `story.wardrobe.preview.${f}`));
    });

    it('asks once per change, after the last press settles, with the unsaved draft', async () => {
        await debounce();
        await settle();
        snapshot.mockClear();
        await openTab('adjust');
        arrow('right').click();
        await settle();
        arrow('right').click();
        await settle();
        arrow('down').click();
        await settle();
        expect(snapshot).not.toHaveBeenCalled();
        await debounce();
        await settle();
        expect(snapshot).toHaveBeenCalledTimes(WARDROBE_PREVIEW_FACINGS.length);
        for (const [request] of snapshot.mock.calls) expect(request.fit).toEqual({ hat: hatFit({ x: 3, y: 1 }) });
        await debounce();
        expect(snapshot).toHaveBeenCalledTimes(WARDROBE_PREVIEW_FACINGS.length);
    });
});

describe('wardrobe — a bought Wares piece', () => {
    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    it('is worn like any other once owned', async () => {
        const setLook = vi.fn(async (_id: string, ids: string[], fit: AccessoryFit) => ({ ids, fit }));
        const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentElement; } });
        try {
            TestBed.configureTestingModule({ providers: [
                { provide: AppearanceService, useValue: { getLook: async () => ({ ids: [], fit: {} }), setLook } },
                { provide: WardrobeOwnershipService, useValue: { load: async () => new Set(['feather-pin']) } },
                { provide: SaveService, useValue: { getRoster: async () => ROSTER } },
                { provide: PortraitLoaderService, useValue: NO_PORTRAITS },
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
            expect(setLook).toHaveBeenCalledExactlyOnceWith('member-a', ['feather-pin'], {});
        } finally {
            Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
        }
    });
});
