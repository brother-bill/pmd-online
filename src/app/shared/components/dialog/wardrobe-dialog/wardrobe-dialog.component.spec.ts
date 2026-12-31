import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, type Observable } from 'rxjs';
import { LibGamepadButton, LibGamepadService, pressActivationKey, type LibGamepadPressInterceptor } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { ACCESSORY_FIT_RULES, DEFAULT_ACCESSORY_SLOT_FIT, type AccessoryFit, type AccessoryNudge } from '@singularity/pmd-contracts';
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
import type { FigurePicture } from '../../../lib/pokemon-sprite/figure-snapshot';
import { WARDROBE_FACINGS } from './wardrobe-pictures';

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
/** The large picture: the drag handle, and the keys' and the pad's way to move the piece. */
function stage(): HTMLButtonElement {
    return document.querySelector<HTMLButtonElement>('.picture')!;
}
function direction(value: string): HTMLInputElement {
    return document.querySelector<HTMLInputElement>(`.compass input[value="${value}"]`)!;
}
async function pick(value: string): Promise<void> {
    direction(value).click();
    await settle();
}
function mirrorBox(): HTMLInputElement {
    return document.querySelector<HTMLInputElement>('.mirror input')!;
}
/** The directions marked as having a nudge of their own. */
function marked(): string[] {
    return [...document.querySelectorAll('.compass .cell')].filter(cell => cell.querySelector('.mark'))
        .map(cell => cell.querySelector('input')!.value);
}
function pointer(type: string, clientX: number, clientY: number): void {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY });
    stage().dispatchEvent(Object.assign(event, { pointerId: 1, isPrimary: true }));
}
/** One body pixel before the picture is measured (jsdom lays nothing out). */
const PIXEL_PX = 8;
function arrow(dir: 'up' | 'down' | 'left' | 'right'): HTMLButtonElement {
    return document.querySelector<HTMLButtonElement>(`.arrows .arrow[aria-label="story.wardrobe.adjust.${dir}"]`)!;
}
function where(): string {
    return document.querySelector('.where')?.textContent ?? '';
}
function tool(name: 'rotate-left' | 'rotate-right' | 'reset' | 'reset-direction'): HTMLButtonElement {
    return document.querySelector<HTMLButtonElement>(`.turns .${name}`)!;
}
function radio(label: string): HTMLInputElement {
    const row = [...document.querySelectorAll<HTMLLabelElement>('label.option')].find(l => l.textContent?.includes(label));
    return row!.querySelector('input')!;
}
const NOTHING_HELD = { keys: new Set<string>(), buttons: new Set<number>(), sticks: new Set<string>() };
/** The gamepad service, as far as the dialogs, the Adjust tab and the drag handle use it. */
function fakeGamepad(
    events: Observable<unknown>,
    intercept: { current: LibGamepadPressInterceptor | null } = { current: null },
    heldInputs = signal(NOTHING_HELD),
) {
    return {
        registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => events,
        heldInputs,
        interceptPresses: (onPress: LibGamepadPressInterceptor) => {
            intercept.current = onPress;
            return () => { if (intercept.current === onPress) intercept.current = null; };
        },
    };
}
const hatFit = (over: Partial<typeof DEFAULT_ACCESSORY_SLOT_FIT>) => ({ ...DEFAULT_ACCESSORY_SLOT_FIT, ...over });

describe('wardrobe input and saving', () => {
    let pad: Subject<{ type: string; action: string }>;
    /** What claims the pad's presses: the large picture, while it is held. */
    const intercept: { current: LibGamepadPressInterceptor | null } = { current: null };
    /** What the pad holds down. */
    const padHeld = signal(NOTHING_HELD);
    let set: ReturnType<typeof vi.fn>;
    let setLook: ReturnType<typeof vi.fn>;
    let markDirty: ReturnType<typeof vi.fn>;
    /** The saved look — set before `beforeEach` opens the dialog. */
    let saved: { ids: string[]; fit: AccessoryFit } = { ids: ['straw-hat'], fit: {} };
    let restoreVisibility: () => void;
    /** What the ownership service reports — set before `beforeEach` opens the dialog. */
    let owned = new Set<string>();
    let loadOwned: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        pad = new Subject();
        set = vi.fn(async (_id: string, ids: string[]) => ids);
        setLook = vi.fn(async (_id: string, ids: string[], fit: AccessoryFit) => ({ ids, fit }));
        markDirty = vi.fn();
        loadOwned = vi.fn(async () => owned);
        const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentElement; } });
        restoreVisibility = () => Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
        TestBed.configureTestingModule({ providers: [
            { provide: AppearanceService, useValue: { getLook: async () => saved, set, setLook } },
            { provide: WardrobeOwnershipService, useValue: { load: loadOwned } },
            { provide: SaveService, useValue: { getRoster: async () => ROSTER } },
            { provide: PortraitLoaderService, useValue: NO_PORTRAITS },
            { provide: SyncService, useValue: { markDirty } },
            // The key, then its params, so a nested line shows what it was given.
            { provide: TranslationService, useValue: { instant: (value: string, params?: Record<string, unknown>) =>
                params ? `${value} ${Object.values(params).join(' ')}` : value } },
            { provide: LibGamepadService, useValue: fakeGamepad(pad, intercept, padHeld) },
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
        padHeld.set(NOTHING_HELD);
        vi.restoreAllMocks();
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

    it('says how the Trial Laurel is earned, asking for the player card that owns it (doc 87 §10.2)', async () => {
        choices()[0].focus();
        const laurel = await reveal('trial-laurel');
        expect(laurel.getAttribute('aria-disabled')).toBe('true');
        expect(laurel.textContent).toContain('story.wardrobe.locked story.wardrobe.earn.weekly-trial-clear');
        expect(loadOwned).toHaveBeenCalledExactlyOnceWith({ askCard: true });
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
        expect(where()).toContain('story.wardrobe.adjust.where story.wardrobe.adjust.all_directions story.wardrobe.adjust.default');
        await openTab('pieces');
        choices()[0].click();
        await settle();
        await openTab('adjust');
        expect(stage()).toBeNull();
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

    it('shows all 8 directions as the picker, All directions chosen, and four arrows that are not tab stops', async () => {
        await openTab('adjust');
        const values = [...document.querySelectorAll<HTMLInputElement>('.compass input')].map(input => input.value);
        expect(values).toEqual(['all', ...WARDROBE_FACINGS]);
        expect(WARDROBE_FACINGS).toHaveLength(8);
        expect(direction('all').checked).toBe(true);
        expect(document.querySelector('.compass')?.getAttribute('role')).toBe('radiogroup');
        for (const value of WARDROBE_FACINGS) {
            expect(direction(value).labels![0].textContent).toContain(`story.wardrobe.adjust.facing.${value}`);
        }
        expect(document.querySelectorAll('.arrows .arrow[tabindex="-1"]')).toHaveLength(4);
        expect(stage().getAttribute('tabindex')).toBeNull();
        expect(stage().getAttribute('aria-label')).toContain('story.wardrobe.adjust.all_directions');
        expect(stage().getAttribute('aria-describedby')).toMatch(/-where .*-hint$/);
    });

    it('needs Enter before the arrow keys move the piece, and Escape stops without closing (doc 86 §2.3)', async () => {
        await openTab('adjust');
        stage().focus();
        key(stage(), 'ArrowDown');
        await settle();
        // Not opted in: the arrow walked focus on, and moved nothing.
        expect(document.activeElement).not.toBe(stage());
        expect(where()).toContain('story.wardrobe.adjust.default');
        stage().focus();
        pressActivationKey(stage(), 'Enter');
        await settle();
        expect(stage().getAttribute('aria-pressed')).toBe('true');
        expect(document.querySelector('.hint')?.textContent).toContain('story.wardrobe.adjust.hint_keys_on');
        key(stage(), 'ArrowLeft');
        key(stage(), 'ArrowDown');
        key(stage(), 's');
        await settle();
        expect(document.activeElement).toBe(stage());
        expect(where()).toContain('story.wardrobe.adjust.x_left 1');
        expect(where()).toContain('story.wardrobe.adjust.y_down 2');
        key(stage(), 'Escape');
        await settle();
        // Stopped, and the piece stays where it was put.
        expect(stage().getAttribute('aria-pressed')).toBe('false');
        expect(where()).toContain('story.wardrobe.adjust.y_down 2');
        expect(document.querySelector('cdk-dialog-container')).not.toBeNull();
        expect(document.activeElement).toBe(stage());
        // Space opts in too, and so it out again; moving focus away stops it and keeps the piece.
        pressActivationKey(stage(), ' ');
        await settle();
        expect(stage().getAttribute('aria-pressed')).toBe('true');
        key(stage(), 'ArrowUp');
        saveButton().focus();
        await settle();
        expect(stage().getAttribute('aria-pressed')).toBe('false');
        expect(where()).toContain('story.wardrobe.adjust.y_down 1');
    });

    it('moves by pad: A opts in, the d-pad moves, B stops and only then closes', async () => {
        await openTab('adjust');
        stage().focus();
        pad.next({ type: 'down', action: 'pmdDialogConfirm' });
        await settle();
        expect(stage().getAttribute('aria-pressed')).toBe('true');
        const press = (button: number) => intercept.current!({ kind: 'button', button });
        expect(press(LibGamepadButton.DPAD_RIGHT)).toBe(true);
        expect(press(LibGamepadButton.DPAD_UP)).toBe(true);
        await settle();
        expect(where()).toContain('story.wardrobe.adjust.x_right 1');
        expect(where()).toContain('story.wardrobe.adjust.y_up 1');
        expect(document.activeElement).toBe(stage());
        // The picture claims B, so the dialog under it never hears that one.
        expect(press(LibGamepadButton.B)).toBe(true);
        await settle();
        expect(intercept.current).toBeNull();
        expect(stage().getAttribute('aria-pressed')).toBe('false');
        expect(where()).toContain('story.wardrobe.adjust.x_right 1');
        pad.next({ type: 'down', action: 'pmdDialogCancel' });
        await settle();
        expect(document.querySelector('cdk-dialog-container')).toBeNull();
        expect(setLook).not.toHaveBeenCalled();
    });

    it('drags the piece a body pixel at a time, under the finger past a limit and back, and Escape puts it back', async () => {
        await openTab('adjust');
        pointer('pointerdown', 100, 100);
        pointer('pointermove', 100 + 2 * PIXEL_PX, 100 - 3 * PIXEL_PX);
        await settle();
        expect(where()).toContain('story.wardrobe.adjust.x_right 2');
        expect(where()).toContain('story.wardrobe.adjust.y_up 3');
        pointer('pointermove', 100 + 50 * PIXEL_PX, 100);
        await settle();
        expect(where()).toContain(`story.wardrobe.adjust.x_right ${ACCESSORY_FIT_RULES.x.max}`);
        expect(where()).toContain('story.wardrobe.adjust.limit');
        pointer('pointermove', 100 + PIXEL_PX, 100);
        pointer('pointerup', 100 + PIXEL_PX, 100);
        await settle();
        expect(where()).toContain('story.wardrobe.adjust.x_right 1');
        expect(where()).not.toContain('story.wardrobe.adjust.limit');

        pointer('pointerdown', 100, 100);
        pointer('pointermove', 100 - 4 * PIXEL_PX, 100);
        key(stage(), 'Escape');
        pointer('pointerup', 100, 100);
        await settle();
        expect(where()).toContain('story.wardrobe.adjust.x_right 1');
        expect(document.querySelector('cdk-dialog-container')).not.toBeNull();

        // A direction that followed All directions follows it again: no mark is left behind.
        await pick('right');
        pointer('pointerdown', 100, 100);
        pointer('pointermove', 100, 100 - 2 * PIXEL_PX);
        await settle();
        expect(marked()).toEqual(['right', 'left']);
        pointer('pointercancel', 100, 100);
        await settle();
        expect(marked()).toEqual([]);
        expect(where()).toContain('story.wardrobe.adjust.x_right 1');
    });

    it('adjusts one direction and its mirrored twin, says which in words, marks both and saves them', async () => {
        await openTab('adjust');
        expect(mirrorBox().checked).toBe(true);
        await pick('down-right');
        arrow('up').click();
        arrow('right').click();
        tool('rotate-right').click();
        await settle();
        const turn = ACCESSORY_FIT_RULES.rotation.step;
        expect(where()).toContain('story.wardrobe.adjust.where story.wardrobe.adjust.facing.down-right');
        expect(where()).toContain('story.wardrobe.adjust.y_up 1');
        expect(marked()).toEqual(['down-right', 'down-left']);
        expect(direction('down-left').labels![0].textContent).toContain('story.wardrobe.adjust.own');
        await pick('down-left');
        expect(where()).toContain('story.wardrobe.adjust.x_left 1');
        expect(where()).toContain(`story.wardrobe.adjust.turn_left ${turn}`);
        saveButton().click();
        await settle();
        const own: AccessoryNudge = { x: 1, y: -1, rotation: turn, layer: 'auto' };
        expect(setLook).toHaveBeenCalledExactlyOnceWith('member-a', ['straw-hat'], {
            hat: hatFit({ facings: { 'down-right': own, 'down-left': { ...own, x: -1, rotation: -turn } } }),
        });
    });

    it('leaves the other side alone with Mirror off, and each side is its own', async () => {
        await openTab('adjust');
        mirrorBox().click();
        await pick('right');
        arrow('up').click();
        await settle();
        expect(marked()).toEqual(['right']);
        await pick('left');
        expect(where()).toContain('story.wardrobe.adjust.follows_all');
        arrow('down').click();
        await settle();
        expect(marked()).toEqual(['right', 'left']);
        await pick('right');
        expect(where()).toContain('story.wardrobe.adjust.y_up 1');
        expect(mirrorBox().checked).toBe(false);
    });

    it('keeps a direction\'s own nudge through an All directions edit, resets one direction, then the whole slot', async () => {
        await openTab('adjust');
        await pick('up');
        arrow('up').click();
        await pick('all');
        expect(document.querySelector('.hint')?.textContent).toContain('story.wardrobe.adjust.own_kept');
        arrow('down').click();
        arrow('down').click();
        await pick('right');
        expect(where()).toContain('story.wardrobe.adjust.y_down 2');
        await pick('up');
        expect(where()).toContain('story.wardrobe.adjust.y_up 1');

        tool('reset-direction').click();
        await settle();
        expect(marked()).toEqual([]);
        expect(where()).toContain('story.wardrobe.adjust.y_down 2');
        // Nothing left to reset here: it says so, and changes nothing.
        tool('reset-direction').click();
        await settle();
        expect(where()).toContain('story.wardrobe.adjust.follows_already');
        await pick('right');
        expect(where()).not.toContain('story.wardrobe.adjust.follows_already');
        arrow('up').click();
        tool('reset').click();
        await settle();
        expect(marked()).toEqual([]);
        expect(where()).toContain('story.wardrobe.adjust.default');
    });

    it('speeds up while an arrow key is held, and is one pixel again once it is let go', async () => {
        await openTab('adjust');
        stage().focus();
        pressActivationKey(stage(), 'Enter');
        await settle();
        let now = 1000;
        vi.spyOn(performance, 'now').mockImplementation(() => now);
        const up = () => stage().dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true }));
        const y = () => Number(/y_(?:up|down) (\d+)/.exec(where())?.[1] ?? 0);
        // Quick taps stay exact, however many.
        for (let i = 0; i < 4; i++) {
            key(stage(), 'ArrowUp');
            up();
            now += 400;
        }
        await settle();
        expect(y()).toBe(4);
        key(stage(), 'ArrowDown');
        now += BALANCE.wardrobeHeldNudge.slowMs;
        key(stage(), 'ArrowDown');
        await settle();
        expect(y()).toBe(2);
        now += BALANCE.wardrobeHeldNudge.rampMs;
        key(stage(), 'ArrowDown');
        await settle();
        expect(where()).toContain(`story.wardrobe.adjust.y_down ${BALANCE.wardrobeHeldNudge.maxPx - 2}`);
        stage().dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowDown', bubbles: true }));
        now += 50;
        key(stage(), 'ArrowDown');
        await settle();
        expect(where()).toContain(`story.wardrobe.adjust.y_down ${BALANCE.wardrobeHeldNudge.maxPx - 1}`);
    });

    it('speeds up while the d-pad is held, and is one pixel again once it is let go', async () => {
        await openTab('adjust');
        stage().focus();
        pad.next({ type: 'down', action: 'pmdDialogConfirm' });
        await settle();
        let now = 1000;
        vi.spyOn(performance, 'now').mockImplementation(() => now);
        const right = LibGamepadButton.DPAD_RIGHT;
        const press = () => intercept.current!({ kind: 'button', button: right });
        padHeld.set({ ...NOTHING_HELD, buttons: new Set([right]) });
        await settle();
        press();
        now += BALANCE.wardrobeHeldNudge.slowMs + BALANCE.wardrobeHeldNudge.rampMs;
        press();
        await settle();
        // Past the ±6 there is with no picture: it went as far as it goes in one step.
        expect(where()).toContain(`story.wardrobe.adjust.x_right ${ACCESSORY_FIT_RULES.x.max}`);
        padHeld.set(NOTHING_HELD);
        await settle();
        now += 50;
        intercept.current!({ kind: 'button', button: LibGamepadButton.DPAD_LEFT });
        intercept.current!({ kind: 'button', button: LibGamepadButton.B });
        await settle();
        expect(where()).toContain(`story.wardrobe.adjust.x_right ${ACCESSORY_FIT_RULES.x.max - 1}`);
    });

    it('stops at the contract limits while the game has drawn no frame, and says so', async () => {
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
        const tools = document.querySelector('.turns')!;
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
        // The picker names its directions in words then, and still works.
        await openTab('adjust');
        expect(document.querySelectorAll('.compass .facing:not(.sr-only)')).toHaveLength(8);
        await pick('left');
        arrow('up').click();
        await settle();
        expect(where()).toContain('story.wardrobe.adjust.y_up 1');
    });

    describe('a look saved far off its seat, and no frame to hold it to', () => {
        beforeAll(() => { saved = { ids: ['straw-hat'], fit: { hat: hatFit({ x: 20, y: 30 }) } }; });

        it('is never pulled in: shown, turned and saved where it is', async () => {
            await openTab('adjust');
            expect(where()).toContain('story.wardrobe.adjust.x_right 20');
            tool('rotate-right').click();
            arrow('left').click();
            await settle();
            saveButton().click();
            await settle();
            expect(setLook).toHaveBeenCalledExactlyOnceWith('member-a', ['straw-hat'], {
                hat: hatFit({ x: 19, y: 30, rotation: ACCESSORY_FIT_RULES.rotation.step }),
            });
        });
    });

    describe('a look saved with sides that differ', () => {
        beforeAll(() => {
            saved = { ids: ['straw-hat'], fit: { hat: hatFit({ facings: { right: { x: 0, y: -2, rotation: 0, layer: 'auto' } } }) } };
        });

        it('starts with Mirror off, so the first press overwrites no side', async () => {
            await openTab('adjust');
            expect(marked()).toEqual(['right']);
            expect(mirrorBox().checked).toBe(false);
            await pick('right');
            arrow('up').click();
            await settle();
            expect(marked()).toEqual(['right']);
            mirrorBox().click();
            await settle();
            arrow('up').click();
            await settle();
            expect(marked()).toEqual(['right', 'left']);
        });
    });
});

/** A 20px picture around the body's origin, told apart by its `url`. */
function figure(name: string): FigurePicture {
    const box = { x: -10, y: -10, width: 20, height: 20 };
    return { url: `data:image/png;base64,${name}`, ...box, ink: { x: -6, y: -8, width: 12, height: 14 } };
}

describe('wardrobe pictures', () => {
    let snapshot: ReturnType<typeof vi.fn>;
    let setLook: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        snapshot = vi.fn(async (request: { facing: string }) => figure(request.facing));
        setLook = vi.fn(async (_id: string, ids: string[], fit: AccessoryFit) => ({ ids, fit }));
        const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentElement; } });
        restore = () => Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
        TestBed.configureTestingModule({ providers: [
            { provide: AppearanceService, useValue: {
                getLook: async () => ({ ids: ['straw-hat'], fit: { hat: hatFit({ x: 1 }) } }),
                setLook,
            } },
            { provide: WardrobeOwnershipService, useValue: { load: async () => new Set() } },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: SaveService, useValue: { getRoster: async () => ROSTER } },
            { provide: PortraitLoaderService, useValue: NO_PORTRAITS },
            { provide: FIGURE_SNAPSHOT, useValue: snapshot },
            { provide: TranslationService, useValue: { instant: (value: string) => value } },
            { provide: LibGamepadService, useValue: fakeGamepad(new Subject()) },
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
        expect(snapshot).toHaveBeenCalledTimes(WARDROBE_FACINGS.length);
        expect(snapshot.mock.calls.map(([request]) => request.facing)).toEqual([...WARDROBE_FACINGS]);
        expect(snapshot).toHaveBeenCalledWith(expect.objectContaining({
            species: 'Pikachu',
            variant: expect.objectContaining({ shiny: true }),
            accessories: ['straw-hat'],
            fit: { hat: hatFit({ x: 1 }) },
        }));
        const images = [...document.querySelectorAll<HTMLImageElement>('app-wardrobe-preview img')];
        expect(images.map(img => img.getAttribute('alt'))).toEqual(WARDROBE_FACINGS.map(f => `story.wardrobe.preview.${f}`));
    });

    it('places every picture in one shared square, so a pixel is the same size in all of them', async () => {
        await debounce();
        await settle();
        const styles = [...document.querySelectorAll<HTMLImageElement>('app-wardrobe-preview img')].map(img => img.getAttribute('style'));
        expect(new Set(styles).size).toBe(1);
        // Ink 12x14, 3 clear on each side: a square of 20, so a picture 20 wide fills it.
        expect(styles[0]).toContain('width: 100%');
    });

    it('draws the direction in view at once, and all 8 once the presses settle, with the unsaved draft', async () => {
        await debounce();
        await settle();
        await openTab('adjust');
        await pick('left');
        snapshot.mockClear();
        arrow('right').click();
        await settle();
        arrow('right').click();
        await settle();
        arrow('down').click();
        await settle();
        const facings = snapshot.mock.calls.map(([request]) => request.facing);
        expect(facings.length).toBeGreaterThan(0);
        expect(new Set(facings)).toEqual(new Set(['left']));
        snapshot.mockClear();
        await debounce();
        await settle();
        expect(snapshot.mock.calls.map(([request]) => request.facing)).toEqual([...WARDROBE_FACINGS]);
        // Saved 1 right as seen from the front: 1 left on this side, then 2 right.
        const own: AccessoryNudge = { x: 1, y: 1, rotation: 0, layer: 'auto' };
        for (const [request] of snapshot.mock.calls) {
            expect(request.fit).toEqual({ hat: hatFit({ x: 1, facings: { left: own, right: { ...own, x: -1 } } }) });
        }
        await debounce();
        expect(snapshot).toHaveBeenCalledTimes(WARDROBE_FACINGS.length);
    });

    /** The game's picture for a frame that lets the hat go `x` and `y`, its ink as far as the hat went. */
    const framed = async (request: { facing: string; fit?: AccessoryFit }): Promise<FigurePicture> => {
        const hat = request.fit?.hat;
        const nudge = hat?.facings?.[request.facing as 'down'] ?? hat;
        const x = Math.min(nudge?.x ?? 0, 20);
        const top = Math.min(-8, -8 + (nudge?.y ?? 0));
        const ink = { x: -6, y: top, width: 12 + Math.max(0, x), height: 6 - top };
        return {
            url: `data:image/png;base64,${request.facing}`, ...ink, ink,
            reaches: { hat: { x: { min: -12, max: 20, step: 1 }, y: { min: -30, max: 18, step: 1 } } },
        };
    };
    /** Where the large picture's drawing lies in its square, in percent. */
    const placed = () => {
        const { left, top, width } = document.querySelector<HTMLImageElement>('.picture img')!.style;
        return { left: parseFloat(left), top: parseFloat(top), width: parseFloat(width) };
    };

    it('lets the piece go to the edge of the frame the game drew, and saves it inside that', async () => {
        snapshot.mockImplementation(framed);
        await debounce();
        await settle();
        await openTab('adjust');
        for (let i = 0; i < 25; i++) arrow('right').click();
        await settle();
        expect(where()).toContain('story.wardrobe.adjust.limit');
        for (let i = 0; i < 40; i++) arrow('up').click();
        await settle();
        saveButton().click();
        await settle();
        expect(setLook).toHaveBeenCalledExactlyOnceWith('member-a', ['straw-hat'], { hat: hatFit({ x: 20, y: -30 }) });
    });

    it('widens the view in the middle of a drag, so the piece never leaves it', async () => {
        snapshot.mockImplementation(framed);
        await debounce();
        await settle();
        await openTab('adjust');
        const before = placed().width;
        pointer('pointerdown', 100, 300);
        for (let px = 1; px <= 30; px++) {
            pointer('pointermove', 100, 300 - px * PIXEL_PX);
            await settle();
            expect(placed().top).toBeGreaterThanOrEqual(0);
            expect(placed().left).toBeGreaterThanOrEqual(0);
            expect(placed().left + placed().width).toBeLessThanOrEqual(100);
        }
        // Still held, and the body is drawn smaller to make the room.
        expect(placed().width).toBeLessThan(before);
        pointer('pointerup', 100, 60);
        // Back on its seat, the view is close again: 12 px of ink and 3 clear, in a square of 20.
        tool('reset').click();
        await debounce();
        await settle();
        expect(placed().width).toBe(60);
    });

    it('keeps the newest picture when an older one comes back late', async () => {
        await debounce();
        await settle();
        await openTab('adjust');
        const waiting: ((picture: FigurePicture) => void)[] = [];
        snapshot.mockImplementation(() => new Promise(resolve => waiting.push(resolve)));
        arrow('up').click();
        await settle();
        arrow('up').click();
        await settle();
        // One at a time: the second press waits for the first picture, then asks for the newest look.
        expect(waiting).toHaveLength(1);
        waiting[0](figure('first'));
        await settle();
        expect(waiting).toHaveLength(2);
        waiting[1](figure('second'));
        await settle();
        expect(document.querySelector('.picture img')?.getAttribute('src')).toContain('second');
    });

    it('says so in words where one direction cannot be drawn', async () => {
        snapshot.mockImplementation(async (request: { facing: string }) => request.facing === 'left' ? null : figure(request.facing));
        await debounce();
        await settle();
        expect(document.querySelectorAll('app-wardrobe-preview img')).toHaveLength(7);
        expect(document.querySelector('app-wardrobe-preview .note')?.textContent)
            .toBe('story.wardrobe.preview.left: story.wardrobe.preview.not_drawn');
        await openTab('adjust');
        expect(direction('left').labels![0].textContent).toContain('story.wardrobe.preview.not_drawn');
        expect(document.querySelectorAll('.compass .note')).toHaveLength(1);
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
                { provide: LibGamepadService, useValue: fakeGamepad(new Subject()) },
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
