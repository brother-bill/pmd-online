import { LiveAnnouncer } from '@angular/cdk/a11y';
import { MediaMatcher } from '@angular/cdk/layout';
import { ApplicationRef, signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { enTranslation } from '../../../../../../testing/fakes/translation';
import { AssetService } from '../../../../../core/services/asset.service';
import { CRAFTING_DIALOG } from '../../../../../core/dialogs/crafting.dialog';
import { CRAFTING_TABLE_PIECE, CRAFTING_TABLE_WARE } from '../../../../../shared/config/crafting-table-piece';
import { DialogService, type DialogInputClaim } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService, type InputDevice } from '../../../../../core/services/input/input-device.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { floorOf } from '../../../view-3d/rooms/home-plan';
import { BIG_HOME, DESIGN_ROOMS, PACK_ROOM_SETS, planOf, type PackRoomResult, type PackRoomSet } from '../../../view-3d/rooms/pack-room';
import { PACK_ROOM_EXTRAS } from '../../../view-3d/rooms/pack-room-extras';
import { NO_LOOKS } from '../../../view-3d/rooms/home-looks';
import { NATURE_FILE, YARD_ID } from '../../../view-3d/rooms/pack-yard';
import type { PackRoomStageDeps } from '../../../view-3d/rooms/pack-room-stage';
import { DECOR_IDLE, type DecorPiece, type DecorState } from '../../../view-3d/rooms/pack-room-decor';
import { homeSave } from '../../../../../../testing/fakes/home-save';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { HomeService } from '../../../services/home.service';
import { PackHomeService } from '../../../services/pack-home.service';
import type { BedHeld, BedRow } from '../../../services/yard-beds.service';
import { RoomSyncService } from '../../../services/room-sync.service';
import { INPUT_ACTIONS } from '../../../../../shared/config/input-bindings.config';
import { UI_PHONE_LAYOUT_QUERY } from '../../../../../shared/config/ui-scale.config';
import { usePacks } from '../../../../../shared/config/pack-assets';
// Built before a test turns the packs on: the table keeps what it was built with, for every spec of the worker.
import '../../../../../shared/config/model-registry';
import { HOME_LOOKS_LOADER, NATURE_CATALOG_LOADER, PACK_ROOM_CATALOG_LOADER, PACK_ROOM_STAGE_LOADER } from '../../rooms/room-view/room-view.component';
import { LeaveDecoratingDialogComponent } from '../leave-decorating-dialog/leave-decorating-dialog.component';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PackRoomDialogComponent, type HomeStay } from './pack-room-dialog.component';

afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
    localStorage.clear();
    usePacks(false);
    listed = CATALOG;
    onPhone = false;
});

const CATALOG = [
    { name: 'R1_Chair_1', file: 1, label: 'Chair 1', kind: 'chair', size: [0.6, 0.6, 1], picture: 'R1_Chair_1', repeat: false },
    { name: 'R2_Lamp_1', file: 2, label: 'Lamp 1', kind: 'lamp', size: [0.3, 0.3, 0.5], picture: 'R2_Lamp_1', repeat: false },
    // The same lamp again: listed once.
    { name: 'R2_Lamp_2', file: 2, label: 'Lamp 2', kind: 'lamp', size: [0.3, 0.3, 0.5], picture: 'R2_Lamp_1', repeat: true },
    ...Array.from({ length: 60 }, (_, i) => ({ name: `R3_Jar_${i + 1}`, file: 3, label: `Jar ${i + 1}`, kind: 'jar', size: [0.1, 0.1, 0.2], picture: `R3_Jar_${i + 1}`, repeat: false })),
];
const PAINTING = { name: 'R2_Painting_1', file: 2, label: 'Painting 1', kind: 'painting', size: [0.6, 0.05, 0.8], picture: 'R2_Painting_1', repeat: false, hangs: true };
/** What the pack's list has in this test. */
let listed: readonly unknown[] = CATALOG;
let onPhone = false;
const FENCE = { name: 'fence-1', file: NATURE_FILE, label: 'Fence 1', kind: 'fence', size: [1, 0.2, 0.8] as const, picture: 'fence-1', repeat: false };
const LAMP: DecorState = {
    ...DECOR_IDLE, chosen: 'Lamp', piece: { id: 'R2_Lamp_1', file: 2, name: 'R2_Lamp_1' }, fits: true, canUndo: true, changed: true, unsaved: true,
};

const attach = vi.fn((_stage: unknown) => () => undefined);
const released = vi.fn();
const confirm = vi.fn(async (_data: { readonly title: string; readonly body?: string; readonly defaultTo?: string }) => true);
const claimInput = vi.fn((_claim: DialogInputClaim) => released);

async function mount(allowed = true, result: PackRoomResult = { kind: 'shown' }, stay: HomeStay | null = null, save = homeSave()) {
    usePacks(allowed);
    const stage = {
        show: vi.fn(async () => result), setTime: vi.fn(), setSpecies: vi.fn(), setBodies: vi.fn(), setStock: vi.fn(), setBedrooms: vi.fn(), setFollow: vi.fn(),
        turn: vi.fn(), zoom: vi.fn(), reset: vi.fn(), use: vi.fn(), resize: vi.fn(), dispose: vi.fn(),
        setDecorating: vi.fn(), decorate: vi.fn(), addPiece: vi.fn(async (): Promise<boolean | 'indoors'> => true), loadPiece: vi.fn(async (): Promise<boolean | 'indoors'> => true), carry: vi.fn(), land: vi.fn(() => true),
        setBrowsing: vi.fn(), showPiece: vi.fn(() => true), suggest: vi.fn(async (_room?: number) => true),
        keepIdea: vi.fn(), dropIdea: vi.fn(), pieces: vi.fn((): readonly DecorPiece[] => []), standing: vi.fn((): readonly DecorPiece[] => []), reshape: vi.fn(async (_set: PackRoomSet) => true), markWall: vi.fn(), choosePiece: vi.fn(), usePiece: vi.fn(), takeUp: vi.fn(), nudge: vi.fn(), sendHome: vi.fn(), setSeveral: vi.fn(), putBack: vi.fn(), setDown: vi.fn(() => true), actionOf: vi.fn((): string | null => null), pose: vi.fn(() => ({ x: 0, z: 0, facing: 0 })),
    };
    const create = vi.fn((_deps: PackRoomStageDeps) => stage);
    const load = vi.fn(async () => create);
    const answers = new Subject<string | undefined>();
    const open = vi.fn(() => ({ closed: answers }));
    const openDialog = vi.fn((_key: unknown, _config: unknown) => ({ closed: answers }));
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [PackRoomDialogComponent],
        providers: [
            { provide: PACK_ROOM_STAGE_LOADER, useValue: load },
            { provide: PACK_ROOM_CATALOG_LOADER, useValue: async () => listed },
            { provide: NATURE_CATALOG_LOADER, useValue: async () => [FENCE] },
            { provide: HOME_LOOKS_LOADER, useValue: async () => ({ ...NO_LOOKS, walls: [{ file: 4, kind: 'paint' }, { file: 9, kind: 'paint' }] }) },
            { provide: SaveService, useValue: save },
            { provide: MediaMatcher, useValue: { matchMedia: (media: string) => ({ media, matches: onPhone && media === UI_PHONE_LAYOUT_QUERY, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }) } },
            { provide: DIALOG_DATA, useValue: stay },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: HomeService, useValue: { markDirty: vi.fn() } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: RoomSyncService, useValue: { attach } },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            { provide: UiSettingsService, useValue: { reduceMotion: () => false, touchButtonsHidden: () => false, scale: () => 1 } },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), drivesInput: () => true, open, openDialog, claimInput, confirm } },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(PackRoomDialogComponent);
    const root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 4; i++) {
            await TestBed.inject(ApplicationRef).whenStable();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    };
    await settle();
    // Up out of the black, and the focus with it.
    await vi.waitFor(() => expect(root.querySelector('app-room-cover[data-covering]')).toBeNull());
    const tab = async (name: string): Promise<void> => {
        [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find(each => each.textContent?.trim() === name)!.click();
        await settle();
    };
    const status = () => root.querySelector('[data-testid="pack-room-status"]')?.textContent?.trim();
    const click = async (selector: string): Promise<void> => {
        root.querySelector<HTMLButtonElement>(selector)!.click();
        await settle();
    };
    const pick = async (id: string): Promise<void> => {
        await click('[data-testid="room-all"]');
        await click(`[data-room="${id}"]`);
    };
    return { pick, fixture, root, stage, create, load, settle, status, answers, open, openDialog, close, click, tab, frame: () => fixture.debugElement.query(By.directive(PmdDialogFrameComponent)).componentInstance as PmdDialogFrameComponent };
}

describe('the furnished rooms dialog', () => {
    it('keeps the walk\'s keys after a mouse press on a view button, and the focus after a keyboard\'s', async () => {
        const { root } = await mount();
        const walk = root.querySelector('[data-testid="pack-room-walk"]');
        for (const id of ['pack-room-zoom-in', 'room-light']) {
            const button = root.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
            button.focus();
            button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
            expect(document.activeElement, id).toBe(button);
            button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
            expect(document.activeElement, id).toBe(walk);
        }
    });

    it('opens on the first home, and goes to the next or to any picked from the pictures', async () => {
        const { root, stage, status, click, pick } = await mount();
        expect(stage.show).toHaveBeenLastCalledWith(PACK_ROOM_SETS[0]);
        expect(status()).toBe('Joined: apartment');
        await click('[data-testid="room-on"]');
        expect(stage.show).toHaveBeenLastCalledWith(PACK_ROOM_SETS[1]);
        await click('[data-testid="room-all"]');
        expect(root.querySelectorAll('.tile')).toHaveLength(1 + DESIGN_ROOMS.length + PACK_ROOM_SETS.length + PACK_ROOM_EXTRAS.length);
        await click('[data-testid="room-all"]');
        await pick(PACK_ROOM_SETS[3].id);
        expect(stage.show).toHaveBeenLastCalledWith(PACK_ROOM_SETS[3]);
        expect(status()).toBe('Living room 2');
        // The list took its focused tile with it: the button that opened it has the focus now.
        expect(root.querySelector('.tile')).toBeNull();
        expect(document.activeElement).toBe(root.querySelector('[data-testid="room-all"]'));
    });

    it('finds a room by any words of its name', async () => {
        const { root, settle, click } = await mount();
        await click('[data-testid="room-all"]');
        const search = root.querySelector<HTMLInputElement>('[data-testid="room-search"] input')!;
        const find = async (words: string): Promise<(string | null)[]> => {
            search.value = words;
            search.dispatchEvent(new Event('input'));
            await settle();
            return [...root.querySelectorAll('.tile')].map(tile => tile.getAttribute('data-room'));
        };
        // The pack's camp, then the two built with the game's own models.
        expect(await find('fall CAMP')).toHaveLength(3);
        expect(await find('no such room')).toEqual([]);
        expect(root.textContent).toContain('No room');
    });

    it('passes the hour, the walker and the camera on, and frees the stage when it closes', async () => {
        const { fixture, root, stage, tab } = await mount();
        await tab('View');
        // Day, sunset, night: one button goes on to the next.
        for (const at of ['day', 'golden']) {
            const light = root.querySelector<HTMLButtonElement>('[data-testid="room-light"]')!;
            expect(light.getAttribute('data-time')).toBe(at);
            light.click();
            await fixture.whenStable();
        }
        root.querySelector<HTMLButtonElement>('[data-species="Snorlax"]')!.click();
        root.querySelector<HTMLButtonElement>('[data-testid="pack-room-turn-left"]')!.click();
        root.querySelector<HTMLInputElement>('[data-testid="pack-room-follow"]')!.click();
        expect(stage.setTime).toHaveBeenLastCalledWith('night');
        expect(stage.setSpecies).toHaveBeenLastCalledWith('Snorlax');
        expect(stage.turn).toHaveBeenCalledWith(-1);
        expect(stage.setFollow).toHaveBeenCalledWith(true);
        fixture.destroy();
        expect(stage.dispose).toHaveBeenCalledOnce();
    });

    it('gives its keys to the Walk button, and a press on the view focuses it', async () => {
        const { root, create } = await mount();
        const walk = root.querySelector<HTMLButtonElement>('[data-testid="pack-room-walk"]')!;
        expect(create.mock.calls[0][0].keys).toBe(walk);
        root.querySelector('canvas')!.dispatchEvent(new Event('pointerup', { bubbles: true }));
        expect(document.activeElement).toBe(walk);
    });

    it('uses what the Pokémon stands at when Walk is pressed, and says first what that would do', async () => {
        const { root, stage, create, settle } = await mount();
        const hint = () => root.querySelector('[data-testid="pack-room-use"]')!.textContent!.trim();
        expect(hint()).toBe('');
        create.mock.calls[0][0].onHint('sit');
        await settle();
        expect(hint()).toContain('Sit down');
        root.querySelector<HTMLButtonElement>('[data-testid="pack-room-walk"]')!.click();
        expect(stage.use).toHaveBeenCalledOnce();
    });

    it('says how in the words of the device in hand', async () => {
        const { root, create, settle } = await mount();
        const input = TestBed.inject(InputDeviceService);
        const device = (input as unknown as { current: WritableSignal<InputDevice> }).current;
        const [seen, said] = [':first-child', ':last-child'].map(which => () => root.querySelector(`[data-testid="pack-room-use"] > ${which}`)!.textContent!.trim());
        create.mock.calls[0][0].onHint('sit');
        device.set('touch');
        await settle();
        expect(seen()).toBe('Sit down: tap');
        expect(said()).toBe(seen());
        device.set('gamepad');
        await settle();
        expect(seen()).toBe(`Sit down: ${input.padGlyph(0)}`);
        expect(said()).not.toContain('{{');
    });

    it('hangs nothing over whoever sits, says once how to get up, and the Use key still works', async () => {
        const { root, stage, create, settle } = await mount();
        const said = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue();
        const input = TestBed.inject(InputDeviceService);
        const device = (input as unknown as { current: WritableSignal<InputDevice> }).current;
        const deps = create.mock.calls[0][0];
        const walk = root.querySelector<HTMLButtonElement>('[data-testid="pack-room-walk"]')!;
        const line = () => root.querySelector<HTMLElement>('[data-testid="pack-room-use"]')!;
        const words = { keyboard: 'Get up: press Enter, or walk', touch: 'Get up: tap the floor', gamepad: expect.stringMatching(/^Get up: [^{]+, or walk$/) as string };
        for (const each of ['keyboard', 'touch', 'gamepad'] as const) for (const near of ['seated', 'rise'] as const) {
            device.set(each);
            walk.focus();
            said.mockClear();
            deps.onHint(null);
            deps.onNear!(near);
            deps.onPrompt!(null);
            await settle();
            expect(root.querySelector('[data-testid="room-prompt"]')).toBeNull();
            expect(line().hidden).toBe(true);
            expect(said).toHaveBeenCalledExactlyOnceWith(words[each], 'polite');
            // The tabs beside it leave the player's own key alone, which gets up.
            expect(walk.hasAttribute('data-pmd-interact-owner')).toBe(true);
            stage.use.mockClear();
            walk.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true }));
            walk.click();
            expect(stage.use).toHaveBeenCalledTimes(2);
            // A lamp pointed at is named, and said no more about the seat.
            deps.onHint('lightOff');
            await settle();
            expect(line().hidden).toBe(false);
            expect(line().textContent).toContain('Light off');
            expect(said).toHaveBeenCalledOnce();
            // Up again: what is in front is named at once.
            deps.onNear!('sit');
            deps.onPrompt!({ x: 0.5, y: 0.5 });
            await settle();
            expect(root.querySelector('[data-testid="room-prompt"]')!.textContent).toContain('Sit down');
        }
    });

    it('lists every piece a page at a time with nothing typed, and passes the buttons on', async () => {
        const { root, stage, create, settle, click } = await mount();
        const button = (act: string) => root.querySelector<HTMLButtonElement>(`[data-act="${act}"]`)!;
        // There is no mode to switch on first.
        expect(stage.setDecorating).toHaveBeenCalledWith(true);
        expect(button('turnLeft')).toBeNull();
        expect([...root.querySelectorAll('[data-aisle]')].map(each => each.getAttribute('data-aisle'))).toEqual(['all', 'seats', 'lights', 'kitchen']);
        expect(root.querySelectorAll('[data-piece]')).toHaveLength(60);
        expect(root.querySelector('[data-testid="piece-grid-count"]')!.textContent).toBe('1–60 of 62 pieces');
        await click('app-pmd-cursor-rail button:last-of-type');
        expect(root.querySelectorAll('[data-piece]')).toHaveLength(2);
        const search = root.querySelector<HTMLInputElement>('[data-testid="aisles-search"] input')!;
        search.value = 'lamp';
        search.dispatchEvent(new Event('input'));
        await settle();
        await click('[data-piece="R2_Lamp_1"]');
        expect(stage.addPiece).toHaveBeenCalledWith(2, 'R2_Lamp_1');
        // Nothing is chosen yet, so there is nothing to turn.
        expect(button('turnLeft')).toBeNull();
        create.mock.calls[0][0].onDecor({ ...LAMP, following: true });
        await settle();
        expect(root.querySelector('[data-testid="pack-room-chosen"]')!.textContent).toContain('In hand: Lamp 1');
        expect(root.querySelector('[data-testid="pack-room-float"]')!.textContent).toContain('Lamp 1');
        expect(root.querySelector('app-piece-card')!.textContent).toContain('0.3 × 0.3 × 0.5 m');
        button('turnLeft').click();
        expect(stage.decorate).toHaveBeenCalledWith('turnLeft');
    });

    it('offers nothing to use while decorating, only what moves the piece', async () => {
        const { root, stage, create, settle } = await mount();
        stage.actionOf.mockReturnValue('lightOff');
        for (onPhone of [false, true]) {
            create.mock.calls[0][0].onDecor({ ...LAMP });
            await settle();
            expect(root.querySelector('[data-act="turnLeft"]')).not.toBeNull();
            expect(root.querySelector('[data-act="use"]')).toBeNull();
            expect(root.querySelector('[data-testid="pack-room-fine"]')).toBeNull();
        }
        expect(stage.usePiece).not.toHaveBeenCalled();
    });

    it('brings a piece in by dragging it from the list to the view, and takes it back anywhere else', async () => {
        const { root, stage, settle } = await mount();
        const page = document as { elementFromPoint?: unknown };
        let under = root.querySelector('.panel');
        page.elementFromPoint = () => under;
        const lamp = root.querySelector<HTMLElement>('[data-piece="R2_Lamp_1"]')!;
        const send = async (type: string, x: number, on: EventTarget = document.body): Promise<void> => {
            const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 0, button: 0 });
            Object.assign(event, { pointerId: 1, isPrimary: true, pointerType: 'mouse' });
            on.dispatchEvent(event);
            await settle();
        };
        const picture = () => root.querySelector('[data-testid="piece-carried"]');
        try {
            await send('pointerdown', 0, lamp);
            await send('pointermove', 3);
            expect(picture()).toBeNull();
            await send('pointermove', 40);
            expect(stage.loadPiece).toHaveBeenCalledWith(2, 'R2_Lamp_1');
            expect(picture()!.classList).not.toContain('over');
            expect(stage.carry).not.toHaveBeenCalled();
            // Over the view it is the piece itself, and out of it again the picture.
            under = root.querySelector('canvas');
            await send('pointermove', 80);
            expect(stage.carry).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'R2_Lamp_1' }), 80, 0);
            expect(picture()!.classList).toContain('over');
            under = root.querySelector('.panel');
            await send('pointermove', 40);
            expect(stage.carry).toHaveBeenLastCalledWith(null);
            await send('pointerup', 40);
            expect(stage.land).not.toHaveBeenCalled();
            expect(picture()).toBeNull();
            // The click of that release adds nothing.
            lamp.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
            expect(stage.addPiece).not.toHaveBeenCalled();

            // Let go over the view it stays; where it does not fit it is out again, and that is said.
            under = root.querySelector('canvas');
            for (const [fits, words] of [[true, 'Nothing chosen'], [false, 'It does not fit there']] as const) {
                stage.land.mockReturnValueOnce(fits);
                await send('pointerdown', 0, lamp);
                await send('pointermove', 90);
                await send('pointerup', 90);
                expect(stage.land).toHaveBeenLastCalledWith(90, 0);
                expect(root.querySelector('[data-testid="pack-room-chosen"]')!.textContent).toContain(words);
            }
            // Escape ends it, and the dialog stays.
            stage.land.mockClear();
            await send('pointerdown', 0, lamp);
            await send('pointermove', 90);
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
            await send('pointerup', 90);
            expect(stage.carry).toHaveBeenLastCalledWith(null);
            expect(stage.land).not.toHaveBeenCalled();
        } finally {
            delete page.elementFromPoint;
        }
    });

    it('opens a design room empty and ready to decorate', async () => {
        const { stage, pick } = await mount();
        await pick(DESIGN_ROOMS[0].id);
        expect(stage.show).toHaveBeenLastCalledWith(DESIGN_ROOMS[0]);
        expect(DESIGN_ROOMS[0].parts[0].empty).toBe(true);
        expect(stage.setDecorating).toHaveBeenLastCalledWith(true);
    });

    it('builds a home room by room, undoes it, and keeps its plan only when saved', async () => {
        const { root, stage, click, pick } = await mount();
        await pick(BIG_HOME.id);
        const kept = () => JSON.parse(localStorage.getItem(`pmd:pack-room:${BIG_HOME.id}:plan`) ?? 'null');
        const rooms = () => root.querySelectorAll('.room').length;
        const before = rooms();
        await click('[data-add]');
        expect(rooms()).toBe(before + 1);
        expect(planOf(stage.reshape.mock.lastCall![0])!.rooms).toHaveLength(before + 1);
        expect(kept()).toBeNull();
        await click('[data-act="undo"]');
        expect(rooms()).toBe(before);
        await click('[data-size="wide-more"], [data-size="wide-less"]');
        await click('[data-act="save"]');
        expect(kept().rooms).toHaveLength(before);
        expect(root.querySelector('[data-testid="pack-room-unsaved"]')!.textContent).not.toContain('not saved');
    });

    it('asks before a room goes with the furniture in it, and on No the room stays the chosen one', async () => {
        const { root, stage, click, pick } = await mount();
        await pick(BIG_HOME.id);
        const plan = () => planOf(stage.reshape.mock.lastCall![0])!;
        const rooms = () => root.querySelectorAll('.room').length;
        const before = rooms();
        await click('[data-add]');
        const added = plan().rooms.at(-1)!;
        const { minX, maxX, minZ, maxZ } = floorOf(plan(), added);
        const [x, z] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
        stage.pieces.mockReturnValue(['a', 'b'].map((id): DecorPiece => ({ id, file: 1, name: 'R1_Chair_1', x, y: 0, z, turn: 0, on: null })));
        confirm.mockReset().mockResolvedValue(true).mockResolvedValueOnce(false);
        stage.reshape.mockClear();
        await click('[data-testid="home-remove"]');
        expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Put 2 pieces away?', defaultTo: 'cancel' }));
        expect([rooms(), stage.reshape.mock.calls.length]).toEqual([before + 1, 0]);
        await click('[data-testid="home-remove"]');
        expect(rooms()).toBe(before);
        expect(plan().rooms.map(({ id }) => id)).not.toContain(added.id);
        // An empty room goes without a question.
        await click('[data-add]');
        stage.pieces.mockReturnValue([]);
        await click('[data-testid="home-remove"]');
        expect(rooms()).toBe(before);
        expect(confirm).toHaveBeenCalledTimes(2);
    });

    it('shows a pressed wall in the panel, over nothing, and Escape lets go of it and not the dialog', async () => {
        const { root, stage, create, settle, click, pick, close, tab } = await mount();
        await pick(BIG_HOME.id);
        await tab('Furniture');
        const press = async (spot: Parameters<PackRoomStageDeps['onSpot']>[0], menu = false) => {
            create.mock.calls[0][0].onSpot(spot, { x: 10, y: 10 }, menu);
            await settle();
        };
        const wall = () => root.querySelector('app-home-wall');
        await press({ kind: 'wall', key: '2.left.1', room: 2, side: 'left' });
        expect(stage.markWall).toHaveBeenLastCalledWith('2.left.1');
        expect(root.querySelector('lib-game-popover')).toBeNull();
        await click('app-home-wall [data-way="none"]');
        expect(planOf(stage.reshape.mock.lastCall![0])!.ways['2.left.1'].kind).toBe('none');
        wall()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await settle();
        expect(wall()).toBeNull();
        expect(close).not.toHaveBeenCalled();
        // A click on the floor walks there; the right button shows its room.
        await tab('Furniture');
        await press({ kind: 'floor', room: 1 });
        expect(root.querySelector('app-home-plan')).toBeNull();
        await press({ kind: 'floor', room: 1 }, true);
        expect(root.querySelector('app-home-plan')).not.toBeNull();
        await click('[data-testid="pack-room-shuffle"]');
        expect(stage.suggest).toHaveBeenLastCalledWith(1);
    });

    it('marks the chosen piece to find in the shop', async () => {
        const { root, create, click, settle } = await mount();
        create.mock.calls[0][0].onDecor(LAMP);
        await settle();
        const mark = () => root.querySelector('[data-testid="pack-room-track"]')!.getAttribute('aria-pressed');
        expect(mark()).toBe('false');
        await click('[data-testid="pack-room-track"]');
        expect(mark()).toBe('true');
        expect(TestBed.inject(PackHomeService).home().tracked).toEqual(['2/R2_Lamp_1']);
    });

    it('says in words, not by the red outline alone, that a piece does not fit', async () => {
        const { root, create, settle } = await mount();
        create.mock.calls[0][0].onDecor({ ...LAMP, following: true, fits: false });
        await settle();
        expect(root.querySelector('[data-testid="pack-room-float"]')!.textContent).toContain('It does not fit there');
    });

    it('shows an idea for the room to keep or not, one at a time however often it is pressed', async () => {
        const { root, stage, create, click, settle } = await mount();
        let done = (_: boolean): void => undefined;
        stage.suggest.mockImplementation(() => new Promise<boolean>(resolve => { done = resolve; }));
        for (let i = 0; i < 20; i++) root.querySelector<HTMLButtonElement>('[data-testid="pack-room-shuffle"]')!.click();
        expect(stage.suggest).toHaveBeenCalledOnce();
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, trying: true });
        done(true);
        await settle();
        await click('[data-testid="idea-another"]');
        expect(stage.suggest).toHaveBeenCalledTimes(2);
        done(true);
        await click('[data-testid="idea-back"]');
        expect(stage.dropIdea).toHaveBeenCalledOnce();
        await click('[data-testid="idea-keep"]');
        expect(stage.keepIdea).toHaveBeenCalledOnce();
    });

    it('asks before a changed room is left: staying, discarding or saving it', async () => {
        const { fixture, stage, create, click, settle, answers, open, close } = await mount();
        expect(fixture.componentInstance.mayClose()).toBe(true);
        create.mock.calls[0][0].onDecor(LAMP);
        await settle();

        // Another room: staying, then discarding.
        await click('[data-testid="room-on"]');
        expect(open).toHaveBeenLastCalledWith(LeaveDecoratingDialogComponent, { data: { yard: false } });
        answers.next(undefined);
        await settle();
        expect(stage.show).toHaveBeenCalledOnce();
        await click('[data-testid="room-on"]');
        answers.next('discard');
        await settle();
        expect(stage.decorate).toHaveBeenLastCalledWith('discard');
        expect(stage.show).toHaveBeenLastCalledWith(PACK_ROOM_SETS[1]);

        create.mock.calls[0][0].onDecor(LAMP);
        expect(fixture.componentInstance.mayClose()).toBe(false);
        // Asked once, however often it is closed meanwhile.
        expect(fixture.componentInstance.mayClose()).toBe(false);
        expect(open).toHaveBeenCalledTimes(3);
        expect(close).not.toHaveBeenCalled();
        stage.decorate.mockImplementation(() => create.mock.calls[0][0].onDecor({ ...LAMP, unsaved: false }));
        answers.next('save');
        await settle();
        expect(stage.decorate).toHaveBeenLastCalledWith('save');
        expect(close).toHaveBeenCalled();
    });

    it('says how to reach the pack server when it does not answer', async () => {
        const { status } = await mount(true, { kind: 'unreachable' });
        expect(status()).toContain('http://localhost:4201/?dev');
    });

    it('behind a closed gate it says so and loads nothing', async () => {
        const { root, load } = await mount(false);
        expect(root.querySelector('[data-testid="pack-room-locked"]')).not.toBeNull();
        expect(load).not.toHaveBeenCalled();
    });
});

describe('the player\'s own home', () => {
    const LEADER = { species: 'Eevee', variant: {} };
    const HOUSEMATE = { species: 'Snorlax', variant: {} };
    const CHAIR: DecorPiece = { id: 'a', file: 1, name: 'R1_Chair_1', x: 1, y: 0, z: 1, turn: 0, on: null } as DecorPiece;
    const saved = (more: Record<string, unknown> = {}) => homeSave({ placed: [{ id: 'pack-home', rooms: {}, owned: { '1/R1_Chair_1': 2 }, tracked: [], designs: [], ...more }] });
    const stay = (more: Partial<HomeStay> = {}): HomeStay => ({ rooms: 1, key: 'me', leader: LEADER, others: [HOUSEMATE], acts: [], ...more });
    const SHOWN: PackRoomResult = { kind: 'shown' };

    it('opens on their home at the size their deeds give it, with their own Pokemon, to whoever of the party visits it', async () => {
        attach.mockClear();
        const { root, stage, frame } = await mount(true, SHOWN, stay(), saved());
        const [[shown]] = stage.show.mock.calls as unknown as [[PackRoomSet]];
        expect(shown.id).toBe(BIG_HOME.id);
        expect(planOf(shown)!.rooms).toHaveLength(1);
        expect(stage.setBodies).toHaveBeenCalledWith(LEADER, [HOUSEMATE]);
        expect(attach).toHaveBeenCalledExactlyOnceWith(stage, 'me');
        // A place, not a dialog: no title and no X, its name only said.
        expect(root.querySelector('h2')).toBeNull();
        expect(root.querySelector('app-dialog-close')).toBeNull();
        expect(frame().label()).toBe('Your home');
        await vi.waitFor(() => expect(root.querySelector('app-room-cover')!.hasAttribute('data-covering')).toBe(false));
        // Walking round, with nothing of the editor.
        expect(stage.setDecorating).toHaveBeenLastCalledWith(false);
        expect(stage.setFollow).toHaveBeenLastCalledWith(true);
        expect(root.querySelector('app-room-switcher')).toBeNull();
        expect(root.querySelector('.split')!.classList).toContain('shut');
    });

    it('opens the editor by its button or F, and closing that goes back to walking, not out', async () => {
        const { root, fixture, stage, settle, click, close, create, answers } = await mount(true, SHOWN, stay(), saved());
        const dialog = fixture.componentInstance;
        await click('[data-stay="decorate"]');
        expect(stage.setDecorating).toHaveBeenLastCalledWith(true);
        // The view stays where it is, there and back.
        expect(stage.setFollow).toHaveBeenLastCalledWith(false, true);
        expect(root.querySelector('app-room-switcher')).not.toBeNull();
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, unsaved: true });
        await settle();
        expect(dialog.mayClose()).toBe(false);
        answers.next('save');
        await settle();
        expect(stage.decorate).toHaveBeenLastCalledWith('save');
        expect(stage.setDecorating).toHaveBeenLastCalledWith(false);
        expect(stage.setFollow).toHaveBeenLastCalledWith(true, true);
        expect(root.querySelector('[data-testid="home-acts"]')).not.toBeNull();
        expect(close).not.toHaveBeenCalled();
        create.mock.calls[0][0].onDecor(DECOR_IDLE);
        await settle();
        root.querySelector('[data-testid="pack-room-walk"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
        await settle();
        expect(stage.setDecorating).toHaveBeenLastCalledWith(true);
        const done = root.querySelector('[data-testid="home-finish"]')!;
        expect(done.textContent?.trim()).toBe('Done');
        expect(done).toBe(root.querySelector('.panel button'));
        await click('[data-testid="home-finish"]');
        expect(stage.setDecorating).toHaveBeenLastCalledWith(false);
        // Escape goes outside from there, once it is black.
        expect(dialog.mayClose()).toBe(false);
        await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
        expect(dialog.mayClose()).toBe(true);
    });

    it('has one template house to try things in, and comes home from it', async () => {
        const { stage, click } = await mount(true, SHOWN, stay(), saved());
        await click('[data-stay="template"]');
        const shown = () => (stage.show.mock.lastCall as unknown as [PackRoomSet])[0];
        expect(DESIGN_ROOMS).toHaveLength(1);
        expect(shown().id).toBe(DESIGN_ROOMS[0].id);
        expect(planOf(shown())!.rooms.length).toBeGreaterThan(1);
        await click('[data-testid="home-finish"]');
        expect(shown().id).toBe(BIG_HOME.id);
    });

    describe('clearing much at once', () => {
        const at = (id: string, x: number): DecorPiece => ({ ...CHAIR, id, x, z: 0 });
        async function decorating(pieces: readonly DecorPiece[], more: Parameters<typeof stay>[0] = {}) {
            const home = await mount(true, SHOWN, stay(more), saved());
            await home.click('[data-stay="decorate"]');
            home.stage.pieces.mockReturnValue(pieces);
            home.create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, changed: true });
            await home.settle();
            confirm.mockReset().mockResolvedValue(true);
            home.stage.decorate.mockClear();
            return home;
        }

        it('Start over asks before it puts everything in the home away', async () => {
            const { stage, tab, click } = await decorating([at('a', 0), at('b', 1), at('c', 2)]);
            await tab('View');
            confirm.mockResolvedValueOnce(false);
            await click('[data-act="startOver"]');
            expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Put 3 pieces away?', defaultTo: 'cancel' }));
            expect(stage.decorate).not.toHaveBeenCalled();
            await click('[data-act="startOver"]');
            expect(stage.decorate).toHaveBeenCalledExactlyOnceWith('startOver');
        });

        it('Start over does not ask over a single piece', async () => {
            const { stage, tab, click } = await decorating([at('a', 0)]);
            await tab('View');
            await click('[data-act="startOver"]');
            expect(confirm).not.toHaveBeenCalled();
            expect(stage.decorate).toHaveBeenCalledExactlyOnceWith('startOver');
        });
    });

    it('counts the furniture sets of each room, and says when one is finished', async () => {
        const { root, stage, settle, create, click, tab } = await mount(true, SHOWN, stay(), saved());
        await click('[data-stay="decorate"]');
        await tab('Furniture sets');
        const change = async (pieces: readonly DecorPiece[]): Promise<void> => {
            stage.standing.mockReturnValue(pieces);
            (create.mock.calls[0][0] as unknown as { onDecor(state: DecorState): void }).onDecor({ ...DECOR_IDLE });
            await settle();
        };
        expect(root.querySelector('[data-testid="home-sets-none"]')).not.toBeNull();
        const jar = (i: number): DecorPiece => ({ ...CHAIR, id: `jar${i}`, file: 3, name: `R3_Jar_${i}`, x: 0, z: 0 });
        await change([jar(1), jar(2)]);
        const listed = () => [...root.querySelectorAll('[data-testid="home-sets"] li')].map(row => row.textContent!.replace(/\s+/g, ' ').trim());
        expect(listed()).toHaveLength(1);
        expect(listed()[0]).toContain('2 of 12');
        await change(Array.from({ length: 12 }, (_, i) => jar(i + 1)));
        expect(listed()[0]).toContain('Finished');
        // Out of the room, it is no part of it.
        await change([{ ...jar(1), x: 40 }]);
        expect(listed()).toEqual([]);
    });

    it('lists only what they own and have not put out, and says how many are left', async () => {
        const { root, tab, stage, settle, create, click } = await mount(true, SHOWN, stay(), saved());
        await click('[data-stay="decorate"]');
        await tab('Furniture');
        const text = () => root.querySelector('app-ware-aisles')?.textContent ?? '';
        expect(text()).toContain('2 left');
        expect(text()).not.toContain('Lamp');
        // Counting looks and no more: asking for the settled pieces puts a held one back.
        expect(stage.pieces).not.toHaveBeenCalled();
        stage.standing.mockReturnValue([CHAIR, { ...CHAIR, id: 'b' }]);
        (create.mock.calls[0][0] as unknown as { onDecor(state: DecorState): void }).onDecor({ ...DECOR_IDLE });
        await settle();
        expect(text()).not.toContain('left');
    });

    it('keeps rooms in the save, and nothing in this browser', async () => {
        const save = saved();
        const { create, settle } = await mount(true, SHOWN, stay(), save);
        create.mock.calls[0][0].kept.write(BIG_HOME.id, [CHAIR]);
        await settle();
        expect(save.state.placed[0]).toMatchObject({ owned: { '1/R1_Chair_1': 2 }, rooms: { [BIG_HOME.id]: { pieces: [expect.objectContaining({ name: 'R1_Chair_1' })] } } });
        expect(Object.keys(localStorage).filter(key => key.startsWith('pmd:pack-room:'))).toEqual([]);
    });

    it('shows nothing, and so can save nothing, when the saved home cannot be read', async () => {
        const save = { ...saved(), getHome: () => Promise.reject(new Error('closed')) };
        const { root, stage } = await mount(true, SHOWN, stay(), save as never);
        expect(stage.show).not.toHaveBeenCalled();
        expect(root.textContent).toContain('could not be read');
    });

    it('opens the Crafting window at a Crafting Table, once, not while decorating, and lists what was made there', async () => {
        const save = saved();
        const { root, create, answers, openDialog, click, tab, settle } = await mount(true, SHOWN, stay(), save);
        const used = () => create.mock.calls[0][0].onCraft!();
        used();
        used();
        expect(openDialog).toHaveBeenCalledExactlyOnceWith(CRAFTING_DIALOG, { data: { station: 'table' } });
        // A lamp of the packs made meanwhile, as the crafting service hands it over.
        await TestBed.inject(PackHomeService).add('2/R2_Lamp_1', 1);
        (document.activeElement as HTMLElement).blur();
        answers.next(undefined);
        await settle();
        expect(document.activeElement).toBe(root.querySelector('[data-testid="pack-room-walk"]'));
        await click('[data-stay="decorate"]');
        await tab('Furniture');
        expect(root.querySelector('app-ware-aisles')?.textContent).toContain('Lamp');
        // The room is kept from what the save has, so the lamp is not lost with it.
        create.mock.calls[0][0].kept.write(BIG_HOME.id, [CHAIR]);
        await settle();
        expect(save.state.placed[0]).toMatchObject({ owned: { '1/R1_Chair_1': 2, '2/R2_Lamp_1': 1 }, rooms: { [BIG_HOME.id]: { pieces: [{ id: 'a' }] } } });
        used();
        expect(openDialog).toHaveBeenCalledOnce();
    });

    it('lists the Crafting Table they own indoors and in the yard, though no room of the shop has it', async () => {
        listed = [...CATALOG, { ...CATALOG[0], ...CRAFTING_TABLE_PIECE, label: 'Crafting Table 1', kind: 'crafting table', picture: CRAFTING_TABLE_PIECE.name }];
        const shelf = (root: HTMLElement) => root.querySelector('app-ware-aisles')?.textContent ?? '';
        const home = await mount(true, SHOWN, stay(), saved({ owned: { [CRAFTING_TABLE_WARE]: 1 } }));
        await home.click('[data-stay="decorate"]');
        await home.tab('Furniture');
        expect(shelf(home.root)).toContain('Crafting Table');
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
        const outside = await mount(true, SHOWN, stay({ start: 'yard', yard: { w: 7, d: 7, taken: [] } }), saved({ owned: { [CRAFTING_TABLE_WARE]: 1 } }));
        expect(shelf(outside.root)).toContain('Crafting Table');
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
        // Whoever has none is not shown one to put out.
        const none = await mount(true, SHOWN, stay(), saved());
        await none.click('[data-stay="decorate"]');
        await none.tab('Furniture');
        expect(shelf(none.root)).not.toContain('Crafting Table');
    });

    it('has a button for a Crafting Table that is not out: the editor, with it in hand and first in the list; none once it stands in the house or the yard', async () => {
        const table = { ...CATALOG[0], ...CRAFTING_TABLE_PIECE, label: 'Crafting Table 1', kind: 'crafting table', picture: CRAFTING_TABLE_PIECE.name };
        listed = [...CATALOG, table];
        const owned = { '1/R1_Chair_1': 2, [CRAFTING_TABLE_WARE]: 1 };
        const { root, stage, click, tab } = await mount(true, SHOWN, stay(), saved({ owned }));
        expect(root.querySelector('[data-stay="table"]')!.textContent).toContain('Set up Crafting Table');
        await click('[data-stay="table"]');
        expect(stage.setDecorating).toHaveBeenLastCalledWith(true);
        expect(stage.addPiece).toHaveBeenCalledExactlyOnceWith(CRAFTING_TABLE_PIECE.file, CRAFTING_TABLE_PIECE.name);
        await tab('Furniture');
        expect(root.querySelector('app-ware-aisles [data-piece]')!.getAttribute('data-piece')).toBe(CRAFTING_TABLE_PIECE.name);
        for (const place of [BIG_HOME.id, YARD_ID]) {
            TestBed.resetTestingModule();
            document.body.innerHTML = '';
            const out = { ...CHAIR, ...CRAFTING_TABLE_PIECE, id: 't' };
            const home = await mount(true, SHOWN, stay(), saved({ owned: { ...owned, [CRAFTING_TABLE_WARE]: 2 }, rooms: { [place]: { pieces: [out] } } }));
            if (place === BIG_HOME.id) {
                home.stage.standing.mockReturnValue([out]);
                home.create.mock.calls[0][0].onDecor?.({ ...DECOR_IDLE });
                await home.settle();
            }
            expect(home.root.querySelector('[data-stay="table"]'), place).toBeNull();
        }
    });

    it('furnishes the yard with what is left of theirs, nature pieces too', async () => {
        const save = saved({ owned: { '1/R1_Chair_1': 2, 'nature/fence-1': 3 }, rooms: { [BIG_HOME.id]: { pieces: [CHAIR] } } });
        const { root, stage, create, settle, click, frame } = await mount(true, SHOWN, stay({ start: 'yard', yard: { w: 7, d: 7, taken: [] } }), save);
        expect((stage.show.mock.calls[0] as unknown as [PackRoomSet])[0].id).toBe(YARD_ID);
        expect(frame().label()).toBe('Your yard');
        const text = () => root.querySelector('app-ware-aisles')?.textContent ?? '';
        // One of the two chairs stands in the home.
        expect(text()).toContain('1 left');
        expect(text()).toContain('3 left');
        expect(root.querySelector('[data-testid="pack-room-shuffle"]')).toBeNull();
        // Its details are over the picture, and only while there is one.
        expect(root.querySelector('app-piece-card')).toBeNull();
        stage.addPiece.mockResolvedValueOnce('indoors');
        await click('[data-piece="fence-1"]');
        expect(root.textContent).toContain("Fence needs a wall or a ceiling, so it can't go outside.");
        create.mock.calls[0][0].kept.write(YARD_ID, [CHAIR]);
        await settle();
        expect(save.state.placed[0]).toMatchObject({ rooms: { [BIG_HOME.id]: { pieces: [{ id: 'a' }] }, [YARD_ID]: { pieces: [{ id: 'a' }] } } });
    });

    /** The yard's beds as the dialog drives them; the rules are `YardBedsService`'s own spec's. */
    function garden() {
        const held = signal<BedHeld | null>(null);
        const canUndo = signal(false);
        const flower: BedHeld = { name: 'Red rose', turns: false, fresh: false, plant: false, fast: null, trouble: null, grown: true };
        const seed: BedRow = { kind: 'seed', key: 'seed/rose:111', furnitureId: 'flowers_rose_1', name: 'Red rose seeds', count: 2, flower: null, from: { bag: 0 } };
        const letGo = vi.fn(() => held.set(null));
        const beds = {
            inHand: held.asReadonly(), canUndo: canUndo.asReadonly(), busy: signal(false).asReadonly(), refused: signal(null).asReadonly(), rows: signal([seed]).asReadonly(),
            takeUp: vi.fn(() => { held.set(flower); return true; }), take: vi.fn(() => { held.set({ ...flower, fresh: true, plant: true }); return true; }),
            setDown: vi.fn(async () => { held.set(null); canUndo.set(true); return true; }), putBack: letGo, close: vi.fn(),
            putAway: vi.fn(async () => { held.set(null); return true; }), turn: vi.fn(), undo: vi.fn(async () => true),
        };
        return { beds, held, flower };
    }

    it('takes a pressed bed up, puts it down for a press beside it, and takes that back with Undo', async () => {
        const { beds } = garden();
        const { root, create, settle, click } = await mount(true, SHOWN, stay({ start: 'yard', yard: { w: 7, d: 7, taken: [] }, beds: beds as never }), saved());
        const deps = create.mock.calls[0][0];
        deps.onBed!('rose-1');
        await settle();
        expect(beds.takeUp).toHaveBeenCalledExactlyOnceWith('rose-1');
        expect(root.querySelector('[data-testid="bed-float"]')?.textContent).toContain('Red rose');
        deps.onBed!(null);
        await settle();
        expect(beds.setDown).toHaveBeenCalledOnce();
        expect(root.querySelector('[data-testid="bed-float"]')).toBeNull();
        await click('[data-act="undo"]');
        expect(beds.undo).toHaveBeenCalledOnce();
    });

    it('asks before a grown plant is put away, not before a new one goes back, and lets go on Escape', async () => {
        const { beds, held, flower } = garden();
        const { root, stage, create, settle, tab, click } = await mount(true, SHOWN, stay({ start: 'yard', yard: { w: 7, d: 7, taken: [] }, beds: beds as never }), saved());
        const deps = create.mock.calls[0][0];
        confirm.mockClear();
        deps.onBed!('rose-1');
        await settle();
        confirm.mockResolvedValueOnce(false);
        await click('[data-testid="bed-float"] [data-bed-act="putAway"]');
        expect(confirm).toHaveBeenCalledOnce();
        expect(beds.putAway).not.toHaveBeenCalled();
        await click('[data-testid="bed-float"] [data-bed-act="putAway"]');
        expect(beds.putAway).toHaveBeenCalledOnce();
        await tab('House and garden');
        await click('[data-bed="seed/rose:111"]');
        expect(beds.take).toHaveBeenCalledOnce();
        expect(root.querySelector('app-yard-beds [data-bed-act="down"]')?.textContent).toContain('Plant it here');
        await click('app-yard-beds [data-way="up"]');
        expect(stage.nudge).toHaveBeenLastCalledWith('up');
        held.set({ ...flower, trouble: 'Nothing can stand here.' });
        await settle();
        expect(root.querySelector('[data-testid="yard-beds-status"]')?.textContent).toBe('Nothing can stand here.');
        root.querySelector('app-yard-beds')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await settle();
        expect(beds.putBack).toHaveBeenCalled();
    });

    it('moves the house and the shop from the yard\'s garden tab, and lets go of one on Escape', async () => {
        const here = { x: 0, y: 0 };
        const moves = { drawn: { house: here, shop: here }, now: () => ({ house: here, shop: here }), trouble: () => null, needs: () => ({ bodies: [], ways: [] }), keep: vi.fn() };
        const { root, stage, create, settle, click, tab, close } = await mount(true, SHOWN, stay({ start: 'yard', yard: { w: 7, d: 7, taken: [], moves } }), saved());
        const deps = create.mock.calls[0][0];
        await tab('House and garden');
        await click('[data-move="house"]');
        expect(stage.takeUp).toHaveBeenLastCalledWith('house');
        deps.onMove!({ which: 'house', trouble: 'way', away: ['house'] });
        await settle();
        expect(root.querySelector('[data-testid="yard-move-status"]')?.textContent).toBe('The house would block the way here.');
        await click('[data-way="up"]');
        expect(stage.nudge).toHaveBeenCalledWith('up');
        await click('[data-move-act="home"]');
        expect(stage.sendHome).toHaveBeenCalledOnce();
        await click('[data-move-act="down"]');
        expect(stage.setDown).toHaveBeenCalledOnce();
        const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        root.querySelector('[data-move="house"]')!.dispatchEvent(escape);
        expect(escape.defaultPrevented).toBe(true);
        expect(stage.takeUp).toHaveBeenLastCalledWith(null);
        expect(close).not.toHaveBeenCalled();
        // Pressed in the view, it is taken up there and its buttons come up.
        await tab('View');
        deps.onMovable!('shop');
        await settle();
        expect(stage.takeUp).toHaveBeenLastCalledWith('shop');
        expect(root.querySelector('app-yard-moves')).not.toBeNull();
    });

    it('asks before more than one change is thrown away, and calls the yard a yard', async () => {
        const { root, stage, create, settle, click, tab, open } = await mount(true, SHOWN, stay({ start: 'yard', yard: { w: 7, d: 7, taken: [] } }), saved());
        const say = async (edits: number) => {
            create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, unsaved: true, canUndo: true, edits });
            await settle();
        };
        confirm.mockClear();
        await say(1);
        await click('[data-act="discard"]');
        expect(confirm).not.toHaveBeenCalled();
        expect(stage.decorate).toHaveBeenLastCalledWith('discard');

        stage.decorate.mockClear();
        await say(2);
        confirm.mockResolvedValueOnce(false);
        await click('[data-act="discard"]');
        expect(confirm.mock.lastCall![0]).toMatchObject({ title: 'Discard all changes?', defaultTo: 'cancel' });
        expect(stage.decorate).not.toHaveBeenCalled();
        await click('[data-act="discard"]');
        expect(stage.decorate).toHaveBeenLastCalledWith('discard');

        await click('[data-testid="room-on"]');
        expect(open).toHaveBeenLastCalledWith(LeaveDecoratingDialogComponent, { data: { yard: true } });
        await tab('View');
        expect(root.querySelector('[data-testid="room-track"]')?.textContent?.trim()).toBe('Track this yard');
        expect(root.textContent).toContain('The whole yard');
    });

    it('on a phone, keeps Save, Undo and Discard over the yard as named icons, and only while something is changed', async () => {
        onPhone = true;
        const { root, stage, create, settle, click } = await mount(true, SHOWN, stay({ start: 'yard', yard: { w: 7, d: 7, taken: [] } }), saved());
        const acts = () => [...root.querySelectorAll('[data-act="save"], [data-act="undo"], [data-act="discard"]')];
        const note = () => root.querySelector('[data-testid="pack-room-unsaved"]');
        expect(acts()).toEqual([]);
        // Said to a screen reader all the same.
        expect(note()?.textContent).toBe('Everything is saved');
        expect(note()?.classList).toContain('sr-only');
        const say = async (state: Partial<DecorState>) => {
            create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, ...state });
            await settle();
        };
        await say({ unsaved: true, canUndo: true });
        expect(acts().map(each => [each.getAttribute('aria-label'), each.textContent?.trim()])).toEqual([['Save', ''], ['Undo', ''], ['Discard', '']]);
        expect(root.querySelector('[data-testid="pack-room-pending"]')?.contains(acts()[0])).toBe(true);
        root.querySelector<HTMLElement>('[data-act="save"]')!.focus();
        await click('[data-act="save"]');
        expect(stage.decorate).toHaveBeenLastCalledWith('save');
        await say({});
        expect(acts()).toEqual([]);
        // The pressed icon is gone, and the focus is on a button all the same.
        expect(document.activeElement).toBe(root.querySelector('[data-testid="pack-room-walk"]'));
    });

    it('on a phone, leaves the picture alone: the place is the title, a chosen piece has one bar, the camera is in the View tab', async () => {
        onPhone = true;
        localStorage.clear();
        const { root, create, stage, settle, click, tab } = await mount(true, SHOWN, stay({ start: 'yard', yard: { w: 7, d: 7, taken: [] } }), saved());
        const say = async (state: Partial<DecorState>) => {
            create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, ...state });
            await settle();
        };
        const bar = () => [...root.querySelectorAll('[data-testid="pack-room-hold"] .acts button')].map(each => each.getAttribute('aria-label'));
        expect(root.querySelector('app-room-switcher .bar')).toBeNull();
        expect(root.querySelector('[data-testid="pack-room-turn-left"]')).toBeNull();
        expect(bar()).toEqual([]);
        expect(root.querySelector('app-piece-card')).toBeNull();
        expect(root.querySelector('[data-testid="home-finish"]')?.textContent?.trim()).toBe('Done');

        // The title opens the places, and has the focus again when they are shut.
        const title = root.querySelector<HTMLElement>('[data-testid="room-title"]')!;
        expect(title.textContent?.trim()).toBe('Your yard');
        await click('[data-testid="room-title"]');
        expect(title.getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement).toBe(root.querySelector('.gallery [aria-pressed="true"]'));
        root.querySelector('.gallery')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await settle();
        expect(title.getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(title);
        // A controller's B does the same, and the dialog stays.
        released.mockClear();
        await click('[data-testid="room-title"]');
        claimInput.mock.lastCall![0].cancel();
        await settle();
        expect(title.getAttribute('aria-expanded')).toBe('false');
        expect(released).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(title);

        await say({ chosen: 'Chair', piece: CHAIR, fits: true });
        expect(bar()).toEqual(['Turn piece left', 'Turn piece right', 'Put away', 'Done']);
        expect(root.querySelector('[data-testid="pack-room-float"]')).toBeNull();
        // The rest of what there is to know of it is behind one button.
        expect(root.querySelector('[data-testid="piece-track"]')).toBeNull();
        await click('[data-testid="piece-more"]');
        expect(root.querySelector('[data-testid="piece-track"]')).not.toBeNull();
        await click('[data-act="done"]');
        expect(stage.decorate).toHaveBeenLastCalledWith('done');

        await say({});
        expect(root.querySelector('app-piece-card')).toBeNull();
        await tab('View');
        await click('[data-testid="pack-room-turn-left"]');
        expect(stage.turn).toHaveBeenLastCalledWith(-1);
        expect(root.querySelector('[data-testid="room-light"]')).not.toBeNull();
    });

    it('on a phone, does the same in the rooms, and keeps Decorate for me in the panel', async () => {
        onPhone = true;
        const { root, create, settle, click } = await mount(true, SHOWN, stay(), saved());
        await click('[data-stay="decorate"]');
        expect(root.querySelector('[data-testid="pack-room-shuffle"]')).not.toBeNull();
        expect(root.querySelector('[data-act="save"]')).toBeNull();
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, unsaved: true });
        await settle();
        expect(root.querySelector('[data-testid="pack-room-pending"] [data-act="save"]')).not.toBeNull();
        // While an idea is on show, only that is answered.
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, unsaved: true, trying: true });
        await settle();
        expect(root.querySelector('[data-testid="pack-room-pending"]')).toBeNull();
    });

    it('lists what hangs on a wall at home, and not in the yard', async () => {
        const mine = () => saved({ owned: { '1/R1_Chair_1': 2, '2/R2_Painting_1': 1 }, rooms: { [BIG_HOME.id]: { pieces: [CHAIR] } } });
        listed = [...CATALOG, PAINTING];
        const home = await mount(true, SHOWN, stay(), mine());
        await home.click('[data-stay="decorate"]');
        await home.tab('Furniture');
        expect(home.root.querySelector('[data-piece="R2_Painting_1"]')).not.toBeNull();
        TestBed.resetTestingModule();
        const yard = await mount(true, SHOWN, stay({ start: 'yard', yard: { w: 7, d: 7, taken: [] } }), mine());
        expect(yard.root.querySelector('[data-piece="R1_Chair_1"]')).not.toBeNull();
        expect(yard.root.querySelector('[data-piece="R2_Painting_1"]')).toBeNull();
    });

    it('does what is done at home over the room', async () => {
        const run = vi.fn(async () => [HOUSEMATE, HOUSEMATE]);
        const { click, close, stage } = await mount(true, SHOWN, stay({ acts: [{ key: 'residents', label: () => 'Who', icon: 'talk', run }] }), saved());
        await click('[data-stay="residents"]');
        expect(stage.setBodies).toHaveBeenLastCalledWith(LEADER, [HOUSEMATE, HOUSEMATE]);
        expect(close).not.toHaveBeenCalled();
    });

    it('has the song at home along the top, by its key too, and in the picture\'s scrolling row on a phone', async () => {
        const run = vi.fn(async () => undefined);
        const label = signal('Song: One');
        const acts = [
            { key: 'residents', label: () => 'Who', icon: 'talk' as const, run: async () => undefined },
            { key: 'song', label, icon: 'song' as const, action: INPUT_ACTIONS.HOME_SONG, tucks: true, run },
        ];
        const { root, click, settle } = await mount(true, SHOWN, stay({ acts }), saved());
        const song = () => root.querySelector<HTMLElement>('[data-stay="song"]');
        expect(song()!.closest('[data-testid="home-acts"]')).not.toBeNull();
        expect(song()!.textContent?.trim()).toBe('Song: One');
        expect(song()!.getAttribute('aria-keyshortcuts')).toBe('M');
        label.set('Song: Two');
        await settle();
        expect(song()!.textContent?.trim()).toBe('Song: Two');
        await click('[data-stay="song"]');
        const press = () => root.querySelector('[data-testid="pack-room-walk"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true }));
        press();
        expect(run).toHaveBeenCalledTimes(2);
        await click('[data-stay="decorate"]');
        press();
        expect(run).toHaveBeenCalledTimes(2);
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
        onPhone = true;
        const phone = await mount(true, SHOWN, stay({ acts }), saved());
        const icon = phone.root.querySelector<HTMLElement>('[data-testid="room-tools"] [data-stay="song"]')!;
        expect(icon.getAttribute('aria-label')).toBe('Song: Two');
        expect(icon.textContent?.trim()).toBe('');
        expect(phone.root.querySelectorAll('[data-stay="song"]')).toHaveLength(1);
        expect(phone.root.querySelector('[data-testid="home-acts"] [data-stay="residents"]')).not.toBeNull();
        await phone.click('[data-stay="song"]');
        expect(run).toHaveBeenCalledTimes(3);
        await phone.click('[data-stay="decorate"]');
        expect(phone.root.querySelector('[data-stay="song"]')).toBeNull();
    });

    it('goes outside by a button, once it is black in here', async () => {
        const { root, close } = await mount(true, SHOWN, stay(), saved());
        const out = root.querySelector<HTMLButtonElement>('[data-stay="out"]')!;
        expect(out.textContent?.trim()).toBe('Go outside');
        out.click();
        expect(close).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
        expect(root.querySelector('app-room-cover')!.hasAttribute('data-covering')).toBe(true);
    });

    it('lets them walk in before the furniture is there, and decorate only after', async () => {
        let fill!: () => void;
        const { root, stage, click, settle } = await mount(true, { kind: 'shown', filled: new Promise<void>(done => { fill = done; }) }, stay(), saved());
        await vi.waitFor(() => expect(root.querySelector('app-room-cover')!.hasAttribute('data-covering')).toBe(false));
        const decorate = root.querySelector('[data-stay="decorate"]')!;
        expect(decorate.getAttribute('aria-disabled')).toBe('true');
        await click('[data-stay="decorate"]');
        expect(stage.setDecorating).not.toHaveBeenCalledWith(true);
        fill();
        await settle();
        expect(decorate.getAttribute('aria-disabled')).toBeNull();
        await click('[data-stay="decorate"]');
        expect(stage.setDecorating).toHaveBeenLastCalledWith(true);
    });

    it('offers a night only in a bed, asks once, and has them wake up in it', async () => {
        const tell = vi.fn(async () => undefined);
        const night = { ask: vi.fn(async () => false), pass: vi.fn(async () => tell) };
        const { root, create, stage, settle, click, close } = await mount(true, SHOWN, stay({ night }), saved());
        const button = () => root.querySelector('[data-testid="home-sleep"]');
        const cover = () => root.querySelector('app-room-cover')!.hasAttribute('data-covering');
        expect(button()).toBeNull();
        create.mock.calls[0][0].onRest!(true);
        await settle();
        await click('[data-testid="home-sleep"]');
        expect(night.ask).toHaveBeenCalledOnce();
        expect(night.pass).not.toHaveBeenCalled();
        night.ask.mockResolvedValueOnce(true);
        await click('[data-testid="home-sleep"]');
        expect(cover()).toBe(true);
        expect(tell).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(tell).toHaveBeenCalledOnce(), { timeout: 3000 });
        await settle();
        expect(cover()).toBe(false);
        expect(stage.setTime).toHaveBeenLastCalledWith('day');
        expect(night.pass).toHaveBeenCalledOnce();
        expect(close).not.toHaveBeenCalled();
        create.mock.calls[0][0].onRest!(false);
        await settle();
        expect(button()).toBeNull();
    });

    it('comes back into the light when the night fails', async () => {
        const night = { ask: async () => true, pass: vi.fn(async () => { throw new Error('closed'); }) };
        const { root, create, settle, click } = await mount(true, SHOWN, stay({ night }), saved());
        create.mock.calls[0][0].onRest!(true);
        await settle();
        await click('[data-testid="home-sleep"]');
        await settle();
        expect(night.pass).toHaveBeenCalledOnce();
        await vi.waitFor(() => expect(root.querySelector('app-room-cover')!.hasAttribute('data-covering')).toBe(false));
    });

    it('has no button that reads Walk while decorating, and a named one for the keys all the same', async () => {
        const { root, create, settle, click } = await mount(true, SHOWN, stay(), saved());
        await click('[data-stay="decorate"]');
        const keys = root.querySelector('[data-testid="pack-room-walk"]')!;
        expect(keys.textContent?.trim()).toBe('Room view');
        expect(keys.closest('.foot')!.classList).toContain('framed');
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, chosen: 'Chair', piece: CHAIR, fits: true });
        await settle();
        const card = root.querySelector('app-piece-card')!;
        expect(card.closest('.panel')).toBeNull();
        expect(card.textContent).toContain('Chair 1');
        create.mock.calls[0][0].onDecor(DECOR_IDLE);
        await settle();
        expect(root.querySelector('app-piece-card')).toBeNull();
    });
});

describe('several pieces at once', () => {
    const GROUP: DecorState = { ...DECOR_IDLE, count: 3, fits: true, turns: true };
    async function open(stay: HomeStay | null = null) {
        const room = await mount(true, undefined, stay, stay ? homeSave() : undefined);
        const tell = async (state: DecorState): Promise<void> => {
            room.create.mock.calls[0][0].onDecor(state);
            await room.settle();
        };
        const group = () => room.root.querySelector<HTMLElement>('[data-testid="pack-room-group"]');
        const act = (name: string) => group()!.querySelector<HTMLButtonElement>(`[data-act="${name}"]`)!;
        return { ...room, tell, group, act };
    }

    it('has one button that turns it on, says so, and turns it off', async () => {
        const { root, stage, tell, click, group, settle } = await open();
        const button = () => root.querySelector<HTMLElement>('[data-testid="select-several"]')!;
        expect(button().textContent).toContain('Select several');
        expect(button().getAttribute('aria-pressed')).toBe('false');
        await click('[data-testid="select-several"]');
        expect(stage.setSeveral).toHaveBeenLastCalledWith(true);
        await tell({ ...DECOR_IDLE, several: true });
        expect(button().getAttribute('aria-pressed')).toBe('true');
        expect(group()!.textContent).toContain('Selected: 0');
        await click('[data-testid="select-several"]');
        expect(stage.setSeveral).toHaveBeenLastCalledWith(false);
        // And by Escape, wherever the focus is.
        stage.setSeveral.mockClear();
        root.querySelector('app-pack-room-dialog, .panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await settle();
        expect(stage.setSeveral).toHaveBeenCalledWith(false);
    });

    it('is left by a pad\'s B one step at a time, before the room is', async () => {
        const { fixture, stage, tell, close } = await open({ rooms: 1, key: 'me', leader: { species: 'Eevee', variant: {} }, others: [], acts: [] } as unknown as HomeStay);
        const back = (): boolean => fixture.componentInstance.mayClose();
        fixture.componentInstance['decorating'].set(true);
        await tell({ ...GROUP, several: true, following: true });
        expect(back()).toBe(false);
        expect(stage.putBack).toHaveBeenCalledOnce();
        await tell({ ...GROUP, several: true });
        expect(back()).toBe(false);
        expect(stage.setSeveral).toHaveBeenLastCalledWith(false);
        await tell(GROUP);
        expect(back()).toBe(false);
        expect(stage.choosePiece).toHaveBeenLastCalledWith(null);
        expect(close).not.toHaveBeenCalled();
    });

    it('shows how many, and four buttons and no more', async () => {
        const { root, stage, tell, group, act, settle } = await open();
        await tell(GROUP);
        expect(group()!.textContent).toContain('Selected: 3');
        expect([...group()!.querySelectorAll('[data-act]')].map(each => each.getAttribute('data-act'))).toEqual(['take', 'turnRight', 'putAway', 'done']);
        expect(root.querySelector('[data-testid="pack-room-float"]')).toBeNull();
        act('turnRight').click();
        expect(stage.decorate).toHaveBeenLastCalledWith('turnRight');
        stage.decorate.mockClear();
        await tell({ ...GROUP, turns: false, bound: true, fits: false });
        expect(act('turnRight').getAttribute('aria-disabled')).toBe('true');
        expect(group()!.textContent).toContain('A piece on a wall only slides along it');
        act('turnRight').click();
        expect(stage.decorate).not.toHaveBeenCalled();
        act('done').click();
        await settle();
        expect(stage.decorate).toHaveBeenLastCalledWith('done');
    });

    it('asks once, with how many, before they are put away', async () => {
        const { stage, tell, act, settle } = await open();
        await tell(GROUP);
        confirm.mockClear();
        confirm.mockResolvedValueOnce(false);
        act('putAway').click();
        await settle();
        expect(confirm).toHaveBeenCalledOnce();
        expect(confirm.mock.calls[0][0].title).toContain('3');
        expect(stage.decorate).not.toHaveBeenCalledWith('putAway');
        act('putAway').click();
        await settle();
        expect(stage.decorate).toHaveBeenLastCalledWith('putAway');
        expect(confirm).toHaveBeenCalledTimes(2);
    });
});
