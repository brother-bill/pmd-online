import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { CUSTOM_ELEMENTS_SCHEMA, signal, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadButton, LibGamepadService, LibToolTipDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';
import { switchablePack } from '../../../../../testing/switchable-pack';
import { logText } from '../../../../../testing/log-text';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PageOwnerService } from '../../../../core/services/input/page-owner.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { padGlyph, type PadFamily } from '../../../../core/services/input/pad-glyphs';
import { UI_PHONE_LAYOUT_QUERY } from '../../../../shared/config/ui-scale.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { DungeonTurnStore } from '../../lib/turn-system';
import type { InventoryItem, MoveSlotSnapshot } from '../../lib/turn-system';
import { QUICK_SLOT_COUNT } from '../../../../shared/lib/quick-slots/quick-slots';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonHudOverlayComponent } from './dungeon-hud-overlay.component';
import { DungeonItemWheelComponent, ITEM_WHEEL_SPOKES } from './dungeon-item-wheel.component';
import { DungeonMoveWheelComponent } from './dungeon-move-wheel.component';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { HudAnnouncerService } from './hud-announcer.service';

/**
 * The quick item wheel (#6105, owner 2026-12-09, option A): RT holds it
 * open, LT the move wheel, never both; each face button and d-pad direction
 * picks its slot; a pick is the bar's own press, handed to the ground menu
 * only once the wheel flag is down; the flag is up for the whole pad press
 * that picks, so the same A never attacks or confirms; the spokes say what
 * the bar's cells say, in the printing of the pad in hand.
 */

const BERRY = 'oran_berry';
const SEED = 'reviver_seed';
const THORN = 'iron_thorn';
const name = (itemKey: string) => getItemDef(itemKey)!.name;
const flush = () => new Promise<void>(resolve => queueMicrotask(resolve));

afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem('pmd:ui-settings');
    document.body.innerHTML = '';
});

describe('the item wheel on its own (fakes around it)', () => {
    interface Options {
        slots?: (string | null)[];
        bag?: InventoryItem[];
        touch?: boolean;
        family?: PadFamily;
        device?: 'keyboard' | 'gamepad' | 'touch';
        extra?: Provider[];
    }

    function setup({ slots = [], bag = [], touch = false, family = 'xbox', device = 'gamepad', extra = [] }: Options = {}) {
        const pad = new Subject<{ action: string; type: 'down' | 'up' }>();
        const flag = signal(false);
        const groundMenuOpen = signal(false);
        const registered = new Map<string, number[]>();
        const pressed: { slot: number; flagUp: boolean }[] = [];
        const assignment = Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => slots[i] ?? null);
        const inputDevice = {
            isTouch: signal(touch),
            padFamily: signal(family),
            padGlyph: (button: number) => padGlyph(button, inputDevice.padFamily()),
            choose: (keyboard: string, gamepad: string, touchText = '') =>
                touch ? touchText : device === 'gamepad' ? gamepad : keyboard,
        };
        /** Whether a pager (the quick strip, the requests card) holds focus: who a pull would page. */
        const pagerFocused = signal(false);
        const store = {
            dungeonActive: () => true,
            isPlayerTurn: () => true,
            groundMenuOpen,
            hudFocusActive: () => false,
            moveWheelOpen: flag,
            setMoveWheelOpen: (open: boolean) => flag.set(open),
            inventory: signal(bag),
            playerEntity: signal({ id: 'player', moveSlots: [{ name: 'Tackle', currentPp: 10, maxPp: 10 } as MoveSlotSnapshot] }),
            moveWheelRequests: signal(0),
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: DungeonTurnStore, useValue: store },
                {
                    provide: QuickSlotsService,
                    useValue: {
                        slots: signal(assignment),
                        // The ground menu's own guard: it refuses while a wheel holds the flag
                        press: (slot: number) => pressed.push({ slot, flagUp: flag() }),
                    },
                },
                { provide: DungeonActionService, useValue: { submitAction: vi.fn() } },
                { provide: SceneService, useValue: { getCurrentScene: () => null } },
                { provide: DialogService, useValue: { hasOpenDialogs: () => false } },
                { provide: PageOwnerService, useValue: { active: () => (pagerFocused() ? { element: document.body } : null) } },
                { provide: InputDeviceService, useValue: inputDevice },
                {
                    provide: TranslationService,
                    useValue: { instant: (key: string, params?: Record<string, string | number>) => logText(key, params) },
                },
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: (action: string, binding: { gamepad: { buttons: number[] } }) =>
                            registered.set(action, binding.gamepad.buttons),
                        unregisterAction: vi.fn(),
                        buttonEvents: () => pad,
                        analog: () => new Subject(),
                    },
                },
                ...extra,
            ],
        });
        const items = TestBed.createComponent(DungeonItemWheelComponent);
        const moves = TestBed.createComponent(DungeonMoveWheelComponent);
        document.body.append(items.nativeElement, moves.nativeElement);
        const fixtures: ComponentFixture<unknown>[] = [items, moves];
        const render = () => fixtures.forEach(f => f.detectChanges());
        render();
        /**
         * One pad event, as LibGamepadService sends it: every action bound to
         * the button, in one go. `alsoHeard` runs in the same go, after the
         * wheels, as the scene's or the ground menu's handler would.
         */
        const send = (action: string, type: 'down' | 'up', alsoHeard?: () => void) => {
            pad.next({ action, type });
            alsoHeard?.();
            render();
        };
        /** The action bound to `button` among the item wheel's. */
        const actionFor = (button: number) =>
            [...registered].find(([action, buttons]) => action.startsWith('itemWheelSlot') && buttons.includes(button))?.[0];
        const itemHost = items.nativeElement as HTMLElement;
        const moveHost = moves.nativeElement as HTMLElement;
        const itemOpen = () => itemHost.querySelector('.wheel') !== null;
        const moveOpen = () => moveHost.querySelector('.wheel') !== null;
        const spoke = (slot: number) => itemHost.querySelector<HTMLButtonElement>(`.spoke[data-quick-slot="${slot}"]`)!;
        return { send, actionFor, registered, pressed, flag, groundMenuOpen, pagerFocused, itemHost, itemOpen, moveOpen, spoke, render, inputDevice };
    }

    it('a held trigger keeps its wheel open: the pad\'s repeats neither shut it nor bring it back after a pick', async () => {
        const view = setup({ slots: [BERRY], bag: [{ itemKey: BERRY, count: 3 }] });
        for (const [hold, open] of [['itemWheelHold', view.itemOpen], ['moveWheelHold', view.moveOpen]] as const) {
            for (let i = 0; i < 5; i++) {
                view.send(hold, 'down');
                expect(open(), `${hold} ${i}`).toBe(true);
            }
            view.send(hold, 'up');
            expect(open(), hold).toBe(false);
        }
        view.send('itemWheelHold', 'down');
        view.send(view.actionFor(LibGamepadButton.Y)!, 'down');
        await flush();
        for (let i = 0; i < 5; i++) view.send('itemWheelHold', 'down');
        expect(view.itemOpen()).toBe(false);
        expect(view.pressed).toHaveLength(1);
    });

    it('names a spoke in the language on screen, through a switch with the wheel open (#7288)', () => {
        const pack = switchablePack('es');
        const view = setup({ slots: [BERRY], bag: [{ itemKey: BERRY, count: 3 }], extra: pack.providers });
        view.send('itemWheelHold', 'down');
        const shown = () => view.spoke(1).querySelector('.name')!.textContent!.trim();
        expect(shown()).toBe('Baya Aranja');
        expect(view.spoke(1).getAttribute('aria-label')).toMatch(/^Baya Aranja, 3/);

        pack.language.set('en');
        view.render();
        expect(shown()).toBe('Oran Berry');
        expect(view.spoke(1).getAttribute('aria-label')).toMatch(/^Oran Berry, 3/);
    });

    describe('RT opens it, LT the move wheel, never both', () => {
        it('binds its hold to RT alone, and the move wheel to LT alone', () => {
            const view = setup();
            // One pick action per quick slot
            expect([...view.registered.keys()].filter(a => a.startsWith('itemWheelSlot'))).toHaveLength(QUICK_SLOT_COUNT);
            expect(view.registered.get('itemWheelHold')).toEqual([LibGamepadButton.RT]);
            expect(view.registered.get('moveWheelHold')).toEqual([LibGamepadButton.LT]);
        });

        it('RT held opens the item wheel and holds the flag; LT then opens nothing', () => {
            const view = setup();
            view.send('itemWheelHold', 'down');
            expect(view.itemOpen()).toBe(true);
            expect(view.flag()).toBe(true);
            view.send('moveWheelHold', 'down');
            expect(view.moveOpen()).toBe(false);
            // LT let go while RT is held: the item wheel's flag stays up
            view.send('moveWheelHold', 'up');
            expect(view.flag()).toBe(true);
            expect(view.itemOpen()).toBe(true);
        });

        it('LT held opens the move wheel; RT then opens nothing, and its release clears nothing', () => {
            const view = setup();
            view.send('moveWheelHold', 'down');
            expect(view.moveOpen()).toBe(true);
            view.send('itemWheelHold', 'down');
            expect(view.itemOpen()).toBe(false);
            view.send('itemWheelHold', 'up');
            expect(view.flag(), 'the move wheel still holds it').toBe(true);
            view.send('moveWheelHold', 'up');
            expect(view.flag()).toBe(false);
        });

        /**
         * Doc 86 §2.4, §6 row 5: one pull, one meaning. With focus in a
         * pager outside HUD focus mode (a screen reader moved it there, or a
         * cell got focus back after its menu), LT and RT page it and open no
         * wheel; with focus back on the game they open the wheels again.
         */
        it('neither trigger opens a wheel while a pager holds focus, in focus mode or out of it', () => {
            const view = setup();
            view.pagerFocused.set(true);
            view.send('moveWheelHold', 'down');
            view.send('itemWheelHold', 'down');
            expect(view.moveOpen()).toBe(false);
            expect(view.itemOpen()).toBe(false);
            expect(view.flag(), 'no wheel holds the input').toBe(false);
            view.send('moveWheelHold', 'up');
            view.send('itemWheelHold', 'up');

            view.pagerFocused.set(false);
            view.send('itemWheelHold', 'down');
            expect(view.itemOpen()).toBe(true);
            view.send('itemWheelHold', 'up');
            view.send('moveWheelHold', 'down');
            expect(view.moveOpen()).toBe(true);
        });

        it('releasing RT without a pick closes it and does nothing', async () => {
            const view = setup({ slots: [BERRY], bag: [{ itemKey: BERRY, count: 3 } as InventoryItem] });
            view.send('itemWheelHold', 'down');
            view.send('itemWheelHold', 'up');
            await flush();
            expect(view.itemOpen()).toBe(false);
            expect(view.flag()).toBe(false);
            expect(view.pressed).toEqual([]);
        });
    });

    describe('each face button and d-pad direction picks its slot', () => {
        const ROUTES: [string, number, number][] = [
            ['Y', LibGamepadButton.Y, 1],
            ['B', LibGamepadButton.B, 2],
            ['A', LibGamepadButton.A, 3],
            ['X', LibGamepadButton.X, 4],
            ['d-pad up', LibGamepadButton.DPAD_UP, 5],
            ['d-pad right', LibGamepadButton.DPAD_RIGHT, 6],
            ['d-pad down', LibGamepadButton.DPAD_DOWN, 7],
            ['d-pad left', LibGamepadButton.DPAD_LEFT, 8],
        ];

        it.each(ROUTES)('%s picks slot %#', async (_, button, slot) => {
            const view = setup();
            const action = view.actionFor(button);
            expect(action, 'one action per button').toBeDefined();
            view.send('itemWheelHold', 'down');
            view.send(action!, 'down');
            expect(view.itemOpen(), 'the wheel hides on the pick').toBe(false);
            await flush();
            expect(view.pressed).toEqual([{ slot: slot - 1, flagUp: false }]);
        });

        it('sits slots 1-4 on the face side and 5-8 on the d-pad side, in the move wheel’s order', () => {
            expect(ITEM_WHEEL_SPOKES.face.up.slot).toBe(0);
            expect(ITEM_WHEEL_SPOKES.face.right.slot).toBe(1);
            expect(ITEM_WHEEL_SPOKES.face.down.slot).toBe(2);
            expect(ITEM_WHEEL_SPOKES.face.left.slot).toBe(3);
            const view = setup();
            view.send('itemWheelHold', 'down');
            const sideOf = (slot: number) => view.spoke(slot).closest('.diamond')!.classList;
            const dirOf = (slot: number) => ['up', 'right', 'down', 'left'].find(d => view.spoke(slot).classList.contains(d));
            for (const slot of [1, 2, 3, 4]) expect(sideOf(slot)).toContain('face');
            for (const slot of [5, 6, 7, 8]) expect(sideOf(slot)).toContain('dpad');
            expect([1, 2, 3, 4].map(dirOf)).toEqual(['up', 'right', 'down', 'left']);
            expect([5, 6, 7, 8].map(dirOf)).toEqual(['up', 'right', 'down', 'left']);
        });

        it('picks once per hold: a second button before the release picks nothing', async () => {
            const view = setup();
            view.send('itemWheelHold', 'down');
            view.send(view.actionFor(LibGamepadButton.Y)!, 'down');
            view.send(view.actionFor(LibGamepadButton.B)!, 'down');
            await flush();
            expect(view.pressed.map(p => p.slot)).toEqual([0]);
        });
    });

    describe('the wheel flag', () => {
        it('is up for the whole press that picks with A, so the same A never attacks; the handover finds it down', async () => {
            const view = setup();
            view.send('itemWheelHold', 'down');
            let flagDuringPress: boolean | null = null;
            // The scene's attack and the ground menu's confirm hear the same
            // A, after the wheel, in the same go: both stand down on the flag.
            view.send(view.actionFor(LibGamepadButton.A)!, 'down', () => (flagDuringPress = view.flag()));
            expect(flagDuringPress).toBe(true);
            expect(view.pressed).toEqual([]);
            await flush();
            expect(view.pressed).toEqual([{ slot: 2, flagUp: false }]);
        });

        it('holds the flag again until RT is let go when the pick opened nothing', async () => {
            const view = setup();
            view.send('itemWheelHold', 'down');
            view.send(view.actionFor(LibGamepadButton.A)!, 'down');
            await flush();
            // Nothing opened (no ground menu in this fake): a face button still down must not reach the floor
            expect(view.flag()).toBe(true);
            view.send('itemWheelHold', 'up');
            expect(view.flag()).toBe(false);
        });

        it('lets the flag go as soon as the ground menu has the pick, RT still down', async () => {
            const view = setup();
            view.send('itemWheelHold', 'down');
            view.send(view.actionFor(LibGamepadButton.B)!, 'down');
            await flush();
            // Captured until the store says the menu is open: the scene never has a gap
            expect(view.flag()).toBe(true);
            view.groundMenuOpen.set(true);
            TestBed.tick();
            expect(view.flag()).toBe(false);
            // …and RT's release then has nothing of its to clear
            view.send('itemWheelHold', 'up');
            expect(view.flag()).toBe(false);
        });
    });

    describe('the spokes', () => {
        const BAG = [
            { itemKey: BERRY, count: 3 } as InventoryItem,
            { itemKey: THORN, count: 5, sticky: true } as InventoryItem,
        ];

        it('show the icon, name and count of a filled slot, named as the bar names it', () => {
            const view = setup({ slots: [BERRY], bag: BAG });
            view.send('itemWheelHold', 'down');
            const berry = view.spoke(1);
            expect(berry.querySelector('app-item-icon')).not.toBeNull();
            expect(berry.querySelector('.name')?.textContent?.trim()).toBe(name(BERRY));
            expect(berry.querySelector('.count')?.textContent?.trim()).toBe('×3');
            expect(berry.getAttribute('aria-label')).toBe(`${name(BERRY)}, 3, Shift + 1`);
            expect(berry.getAttribute('aria-disabled')).toBeNull();
            expect(view.itemHost.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Quick item wheel');
        });

        it('read "Empty: choose an item" on an empty slot, named as the bar’s empty cell', () => {
            const view = setup();
            view.send('itemWheelHold', 'down');
            const empty = view.spoke(4);
            expect(empty.classList).toContain('empty');
            expect(empty.querySelector('.name')?.textContent?.trim()).toBe('Empty: choose an item');
            expect(empty.getAttribute('aria-label')).toBe('Quick slot 4, empty, Shift + 4. Choose an item');
        });

        it('dim an item with none left, with 0, and still press it (the bar says "none left")', async () => {
            const view = setup({ slots: [null, SEED], bag: BAG });
            view.send('itemWheelHold', 'down');
            const spent = view.spoke(2);
            expect(spent.classList).toContain('spent');
            expect(spent.getAttribute('aria-disabled')).toBe('true');
            expect(spent.querySelector('.count')?.textContent?.trim()).toBe('×0');
            expect(spent.getAttribute('aria-label')).toBe(`${name(SEED)}, none left, Shift + 2`);
            view.send(view.actionFor(LibGamepadButton.B)!, 'down');
            await flush();
            expect(view.pressed.map(p => p.slot)).toEqual([1]);
        });

        it('mark a stuck stack Stuck, as the bar does', () => {
            const view = setup({ slots: [null, null, THORN], bag: BAG });
            view.send('itemWheelHold', 'down');
            const stuck = view.spoke(3);
            expect(stuck.querySelector('.count')?.textContent?.trim()).toBe('Stuck');
            expect(stuck.getAttribute('aria-label')).toBe(`${name(THORN)}, Stuck, Shift + 3`);
        });
    });

    describe('the glyphs follow the pad in hand', () => {
        const glyphs = (view: ReturnType<typeof setup>) =>
            Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => view.spoke(i + 1).querySelector('.key')?.textContent?.trim());
        const hint = (view: ReturnType<typeof setup>) => view.itemHost.querySelector('.hint')?.textContent?.trim();

        it('Xbox: Ⓨ Ⓑ Ⓐ Ⓧ and the d-pad, "RT · quick items (LT · moves)"', () => {
            const view = setup({ family: 'xbox' });
            view.send('itemWheelHold', 'down');
            expect(glyphs(view)).toEqual(['Ⓨ', 'Ⓑ', 'Ⓐ', 'Ⓧ', '↑', '→', '↓', '←']);
            expect(hint(view)).toBe('RT · quick items (LT · moves)');
        });

        it('PlayStation: △ ○ ✕ □, R2 and L2', () => {
            const view = setup({ family: 'playstation' });
            view.send('itemWheelHold', 'down');
            expect(glyphs(view)).toEqual(['△', '○', '✕', '□', '↑', '→', '↓', '←']);
            expect(hint(view)).toBe('R2 · quick items (L2 · moves)');
        });

        it('Nintendo: the letters printed in those places, ZR and ZL', () => {
            const view = setup({ family: 'nintendo' });
            view.send('itemWheelHold', 'down');
            expect(glyphs(view)).toEqual(['Ⓧ', 'Ⓐ', 'Ⓑ', 'Ⓨ', '↑', '→', '↓', '←']);
            expect(hint(view)).toBe('ZR · quick items (ZL · moves)');
        });
    });

    describe('on touch (the R pill presses a virtual RT)', () => {
        it('latches open on the pill’s tap, picks by a tapped spoke, and draws no pad glyph', async () => {
            const view = setup({ touch: true, slots: [BERRY], bag: [{ itemKey: BERRY, count: 1 } as InventoryItem] });
            view.send('itemWheelHold', 'down');
            view.send('itemWheelHold', 'up');
            expect(view.itemOpen(), 'the release of a tap does not close it').toBe(true);
            expect(view.spoke(1).querySelector('.key')).toBeNull();
            expect(view.itemHost.querySelector('.hint')?.textContent?.trim()).toBe('Tap an item · tap outside to cancel');
            view.spoke(1).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
            view.render();
            expect(view.itemOpen()).toBe(false);
            await flush();
            expect(view.pressed).toEqual([{ slot: 0, flagUp: false }]);
            expect(view.flag(), 'a tap leaves nothing held').toBe(false);
        });

        it('a tap outside the spokes cancels and presses nothing', async () => {
            const view = setup({ touch: true });
            view.send('itemWheelHold', 'down');
            view.send('itemWheelHold', 'up');
            view.itemHost
                .querySelector('.wheel-backdrop')!
                .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
            view.render();
            await flush();
            expect(view.itemOpen()).toBe(false);
            expect(view.flag()).toBe(false);
            expect(view.pressed).toEqual([]);
        });
    });
});

/**
 * End to end: the real wheel, the real slot store, the real overlay with
 * the real bar and ground menu in it (the other HUD pieces stubbed), as
 * `dungeon-quick-items-focus.spec.ts` drives Shift+n. A pick does exactly
 * what pressing that slot on the bar does.
 */
describe('a pick reaches the ground menu as the bar’s press does', () => {
    const BAG: InventoryItem[] = [
        { itemKey: BERRY, count: 2 } as InventoryItem,
        { itemKey: THORN, count: 5 } as InventoryItem,
    ];
    const PROFILE = {
        id: 'main',
        teamName: 'Rescue Team',
        money: 0,
        rankPoints: 0,
        storyFlags: {},
        updatedAt: '2026-12-01T00:00:00.000Z',
    };

    async function setup(slots: (string | null)[] = []) {
        const pad = new Subject<{ type: string; action: string }>();
        const submitAction = vi.fn();
        TestBed.overrideComponent(DungeonHudOverlayComponent, {
            set: { imports: [LibToolTipDirective, DungeonQuickItemsComponent, DungeonGroundMenuComponent], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
        });
        TestBed.configureTestingModule({
            providers: [
                new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: false }).provider(),
                {
                    provide: TranslationService,
                    useValue: { instant: (key: string, params?: Record<string, string | number>) => logText(key, params) },
                },
                { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
                { provide: SceneService, useValue: { getCurrentScene: () => null } },
                { provide: DatabaseService, useValue: fakeDatabaseService({ profile: [PROFILE] }).service },
                { provide: PARTY_ROSTER, useValue: { isActive: () => false, peers: () => [] } },
                { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
            ],
        });
        const store = TestBed.inject(DungeonTurnStore);
        const quick = TestBed.inject(QuickSlotsService);
        for (const [slot, itemKey] of slots.entries()) {
            if (itemKey) await quick.assign(slot, itemKey);
        }
        const hud = TestBed.createComponent(DungeonHudOverlayComponent);
        const wheel = TestBed.createComponent(DungeonItemWheelComponent);
        document.body.append(hud.nativeElement, wheel.nativeElement);
        store.startDungeon();
        store.resumeRunState(1, 100, BAG.map(stack => ({ ...stack })));
        store.setPhase('player');
        const settle = async () => {
            hud.detectChanges();
            wheel.detectChanges();
            await hud.whenStable();
            hud.detectChanges();
            wheel.detectChanges();
        };
        await settle();
        const host = hud.nativeElement as HTMLElement;
        /** One pad press: every action bound to the button hears it, the wheel's first. */
        const press = async (...actions: string[]) => {
            for (const action of actions) pad.next({ type: 'down', action });
            await settle();
        };
        const release = async (action: string) => {
            pad.next({ type: 'up', action });
            await settle();
        };
        const menu = () => host.querySelector('app-dungeon-ground-menu .ground-menu');
        const title = () => host.querySelector('app-dungeon-ground-menu .menu-title')?.textContent?.trim();
        const wheelOpen = () => (wheel.nativeElement as HTMLElement).querySelector('.wheel') !== null;
        return { store, quick, press, release, menu, title, wheelOpen, submitAction };
    }

    it('A on slot 3’s spoke opens that stack’s action list, with the flag down and nothing used or attacked', async () => {
        const view = await setup([null, null, BERRY]);
        await view.press('itemWheelHold');
        expect(view.wheelOpen()).toBe(true);
        expect(view.store.moveWheelOpen()).toBe(true);
        // The A that picks reaches the ground menu's confirm in the same go
        await view.press('itemWheelSlot3', 'dungeonGroundMenuConfirm');
        expect(view.wheelOpen()).toBe(false);
        expect(view.title()).toBe(name(BERRY));
        expect(view.store.moveWheelOpen(), 'let go before the menu was asked').toBe(false);
        expect(view.submitAction, 'the A that picked used nothing').not.toHaveBeenCalled();
        // The menu has the input from here: focus on its list, and its next A is Use
        expect(document.activeElement?.closest('app-dungeon-ground-menu')).not.toBeNull();
        await view.release('itemWheelHold');
        expect(view.menu()).not.toBeNull();
        await view.press('dungeonGroundMenuConfirm');
        expect(view.submitAction).toHaveBeenCalledTimes(1);
    });

    it('an empty spoke opens the bag to choose for that slot', async () => {
        const view = await setup();
        await view.press('itemWheelHold');
        await view.press('itemWheelSlot6');
        expect(view.title()).toContain('Choose for quick slot 6');
        expect(view.store.moveWheelOpen()).toBe(false);
    });

    it('a spoke with none left says so through the HUD announcer and opens nothing', async () => {
        const view = await setup([SEED]);
        await view.press('itemWheelHold');
        await view.press('itemWheelSlot1');
        expect(view.menu()).toBeNull();
        expect(TestBed.inject(HudAnnouncerService).message()).toBe(`No ${name(SEED)} left.`);
        // Still held: the flag waits for RT's release
        expect(view.store.moveWheelOpen()).toBe(true);
        await view.release('itemWheelHold');
        expect(view.store.moveWheelOpen()).toBe(false);
    });

    it('a stuck stack gets the bag’s sticky refusal', async () => {
        const view = await setup([BERRY]);
        view.store.resumeRunState(1, 100, [{ itemKey: BERRY, count: 2, sticky: true } as InventoryItem]);
        await view.press('itemWheelHold');
        await view.press('itemWheelSlot1');
        expect(view.menu()).toBeNull();
        const last = view.store.messages().at(-1);
        expect(JSON.stringify(last)).toMatch(/stick/i);
        await view.release('itemWheelHold');
    });
});
