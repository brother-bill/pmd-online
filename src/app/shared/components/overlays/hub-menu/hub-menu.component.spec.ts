import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BehaviorSubject, Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { HubMenuComponent } from './hub-menu.component';
import { SaveService } from '../../../../core/services/save/save.service';
import { HubMenuService } from '../../../../core/services/hub-menu/hub-menu.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DialogPageInputService } from '../../../../core/services/input/dialog-page-input.service';
import { pullPageTrigger } from '../../../../../testing/fake-gamepad';
import { BALANCE } from '../../../config/balance.config';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { Scenes } from '../../../enums/scenes';
import { LastRunLogDialogComponent } from '../../dialog/dungeon-defeat-dialog/last-run-log-dialog.component';
import { ControlsDialogComponent } from '../../dialog/controls-dialog/controls-dialog.component';
import { WorldRosterDialogComponent } from '../../dialog/world-roster/world-roster-dialog.component';
import { TeamNameDialogComponent } from '../../dialog/team-name-dialog/team-name-dialog.component';
import { PartySessionService, type WorldSessionState } from '../../../../core/services/party/party-session.service';
import { environment } from '../../../../../environments/environment';

const MOVES = ['Tackle', 'Growl', 'Ember', 'Quick Attack'];

/**
 * The scene the overlay thinks it is standing on. A `BehaviorSubject`, like
 * the real `SceneService`, so the component's scene signal has a value the
 * moment it is created — and so a test can walk from one map to the next.
 */
function sceneStream(key: string | undefined) {
    return new BehaviorSubject<unknown>(key ? { scene: { key } } : undefined);
}

function harness(options: {
    scene: BehaviorSubject<unknown>;
    pad?: Subject<{ type: string; action: string }>;
    hubMenu?: Partial<HubMenuService>;
    hasOpenDialogs?: () => boolean;
    openDialog?: (component: unknown) => void;
    /** Only read with a world configured (the Zosma row). */
    worldState?: () => WorldSessionState;
    /** The saved bag rows; one Oran Berry when absent. */
    bag?: { itemId: string; qty: number; stickyQty?: number }[];
    rankPoints?: number;
    /** Translation stand-in; the bare key when absent. */
    instant?: (key: string, params?: Record<string, unknown>) => string;
}) {
    const pad = options.pad ?? new Subject<{ type: string; action: string }>();
    TestBed.configureTestingModule({ providers: [
        { provide: SaveService, useValue: {
            getProfile: async () => ({ teamName: 'Team', rankPoints: options.rankPoints ?? 0 }),
            getBag: async () => options.bag ?? [{ itemId: 'oran-berry', qty: 1 }],
            getLeader: async () => ({ moves: MOVES }),
        } },
        { provide: HubMenuService, useValue: {
            setOpen: vi.fn(), sceneAllows: () => true, ...options.hubMenu,
        } },
        { provide: SceneService, useValue: {
            getCurrentScene: () => options.scene.value,
            getSceneChanges: () => options.scene,
        } },
        { provide: DialogService, useValue: {
            hasOpenDialogs: options.hasOpenDialogs ?? (() => false),
            open: options.openDialog ?? vi.fn(),
            // No CDK pane: the menu is an overlay pane of its own.
            inputPane: () => null,
        } },
        { provide: LibGamepadService, useValue: {
            registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad,
        } },
        { provide: LibSoundFxService, useValue: { play: vi.fn() } },
        { provide: TranslationService, useValue: { instant: options.instant ?? ((key: string) => key) } },
        { provide: PartySessionService, useValue: { worldState: options.worldState ?? (() => ({ state: 'off' })) } },
    ] });
    return TestBed.createComponent(HubMenuComponent);
}

describe('hub move menu', () => {
    it('shows all four moves with one roving cursor and supports keyboard, pad, and pointer selection', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const useMove = vi.fn();
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            pad,
            hubMenu: { onUseMove: useMove },
        });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        const open = async () => {
            key('Tab');
            await fixture.whenStable();
            fixture.detectChanges();
            const button = [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Moves')!;
            // refreshData starts outside Angular's pending-task tracking.
            // Wait for the saved moves to arrive before trying to open them.
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(button.disabled).toBe(false);
            });
            button.click();
            fixture.detectChanges();
        };
        try {
            await open();
            expect(root.querySelectorAll('.item-entry'), root.innerHTML).toHaveLength(4);
            const list = fixture.debugElement.query(By.directive(PmdCursorListDirective)).injector.get(PmdCursorListDirective);
            expect(list.windowSize()).toBe(4);
            expect(list.pageCount()).toBe(1);
            expect([...root.querySelectorAll('.item-name')].map(el => el.textContent?.trim())).toEqual(MOVES);
            expect(root.querySelectorAll('.item-entry[tabindex="0"]')).toHaveLength(1);
            key('ArrowDown');
            pad.next({ type: 'down', action: 'hubMenuDown' });
            fixture.detectChanges();
            expect(list.cursor()).toBe(2);
            key('Enter');
            expect(useMove).toHaveBeenLastCalledWith('Ember');
            expect(root.querySelector('.ground-menu')).toBeNull();
            await open();
            (root.querySelectorAll('.item-entry')[3] as HTMLButtonElement).click();
            expect(useMove).toHaveBeenLastCalledWith('Quick Attack');
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('disables Moves on a map with no flourish hook, and keeps the rest of the menu', async () => {
        // Off the square nothing registers `onUseMove` (the VFX ride the
        // hub's particle manifest), so the row would confirm and do nothing.
        const fixture = harness({ scene: sceneStream(Scenes.Plot) });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Tab' }));
            await fixture.whenStable();
            fixture.detectChanges();
            const row = (label: string) =>
                [...root.querySelectorAll<HTMLButtonElement>('button')]
                    .find(b => b.textContent?.trim() === label)!;
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(row('Bag').disabled).toBe(false);
            });
            expect(row('Moves').disabled).toBe(true);
            expect(row('Team').disabled).toBe(false);
            expect(row('Options').disabled).toBe(false);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

describe('hub menu — Bag counter', () => {
    it('titles the Bag page with slots used out of the rank cap, counting stacks rather than rows', async () => {
        // 120 Oran Berries are two slots, three Power Bands are three, and a
        // stuck Pecha never shares a slot with its clean twin: 2 + 3 + 2 = 7
        // slots from three rows. Bronze (100 RP) carries 20.
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            bag: [
                { itemId: 'oran_berry', qty: 120 },
                { itemId: 'power_band', qty: 3 },
                { itemId: 'pecha_berry', qty: 2, stickyQty: 1 },
            ],
            rankPoints: 100,
            instant: (key, params) => (params ? `${key}:${params['used']}/${params['max']}` : key),
        });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Tab' }));
            await fixture.whenStable();
            const bagRow = () =>
                [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Bag')!;
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(bagRow().disabled).toBe(false);
            });
            bagRow().click();
            fixture.detectChanges();
            const counter = root.querySelector('.menu-title .capacity')!;
            expect(counter, root.innerHTML).not.toBeNull();
            // The glyphs are hidden from a screen reader, which hears the sentence
            expect(counter.querySelector('[aria-hidden="true"]')!.textContent!.trim()).toBe('capacity.bag:7/20');
            expect(counter.querySelector('.sr-only')!.textContent!.trim()).toBe('capacity.aria.bag:7/20');
            expect(root.querySelectorAll('.item-entry')).toHaveLength(3);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * The Bag's rail shows the LT/RT (PgUp/PgDn) cue, so those page it — while
 * the menu is open, with DOM focus left on the canvas (the menu never takes
 * it), through `PageOwnerService`'s overlay pane.
 */
describe('hub menu — Bag pages', () => {
    it('turns on PgDn and RT/LT with focus on the canvas, and not once the menu is shut', async () => {
        // jsdom has no layout, so `pageSize="auto"` keeps its fallback window.
        const page = BALANCE.cursorListWindow;
        const bag = Array.from({ length: page * 2 + 2 }, (_, i) => ({ itemId: `item-${i}`, qty: 1 }));
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), bag });
        const root = fixture.nativeElement as HTMLElement;
        const pages = TestBed.inject(DialogPageInputService);
        const first = () => root.querySelector('.item-entry .item-name')?.textContent?.trim();
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Tab' }));
            await fixture.whenStable();
            const bagRow = () =>
                [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Bag')!;
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(bagRow().disabled).toBe(false);
            });
            bagRow().click();
            fixture.detectChanges();
            expect(first()).toBe('item-0');
            (document.activeElement as HTMLElement | null)?.blur();

            const key = new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true, cancelable: true });
            document.body.dispatchEvent(key);
            fixture.detectChanges();
            expect(key.defaultPrevented).toBe(true);
            expect(first()).toBe(`item-${page}`);
            pullPageTrigger(pages, 1);
            fixture.detectChanges();
            expect(first()).toBe(`item-${page * 2}`);
            pullPageTrigger(pages, -1);
            fixture.detectChanges();
            expect(first()).toBe(`item-${page}`);
            expect(document.activeElement).toBe(document.body);

            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
            const shut = new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true, cancelable: true });
            document.body.dispatchEvent(shut);
            expect(shut.defaultPrevented).toBe(false);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * The menu is mounted ONCE for the whole game (`base-ui-overlay`), so which
 * scene it opens on is a question this component answers rather than a
 * question the overlay's switch answered for it — the bug being that the
 * switch answered "the square, and nowhere else".
 */
describe('hub menu — where Tab opens it', () => {
    const townSide = [
        Scenes.HubWorld,
        Scenes.DistrictNorth,
        Scenes.DistrictSouth,
        Scenes.Club,
        Scenes.Plot,
        Scenes.HomeRoom,
    ];
    // The dungeon's Tab is the ground menu's (dungeon-ground-menu.component),
    // and the pre-game scenes have no bag, team or leader to show.
    const elsewhere = [Scenes.Dungeon, Scenes.MainMenu, Scenes.PersonalityQuiz, Scenes.Title];

    it('opens on every town-side scene', () => {
        for (const key of townSide) {
            const fixture = harness({ scene: sceneStream(key) });
            try {
                fixture.detectChanges();
                expect(fixture.componentInstance.canOpen(), key).toBe(true);
            } finally {
                fixture.destroy();
                TestBed.resetTestingModule();
            }
        }
    });

    it('stays shut on the dungeon floor, the pre-game scenes and an unknown key', () => {
        for (const key of [...elsewhere, 'SomeSceneThatDoesNotExist', undefined]) {
            const fixture = harness({ scene: sceneStream(key) });
            const root = fixture.nativeElement as HTMLElement;
            try {
                fixture.detectChanges();
                expect(fixture.componentInstance.canOpen(), String(key)).toBe(false);
                // …and Tab is passed on rather than swallowed: the key still
                // has to move focus wherever this menu does not exist.
                const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
                fixture.componentInstance.onGlobalKeydown(event);
                fixture.detectChanges();
                expect(event.defaultPrevented, String(key)).toBe(false);
                expect(root.querySelector('.ground-menu'), String(key)).toBeNull();
            } finally {
                fixture.destroy();
                TestBed.resetTestingModule();
            }
        }
    });

    it('refuses while the scene vetoes (a cutscene, a staging dialog, a rhythm run)', () => {
        const fixture = harness({
            scene: sceneStream(Scenes.DistrictNorth),
            hubMenu: { sceneAllows: () => false },
        });
        try {
            fixture.detectChanges();
            expect(fixture.componentInstance.canOpen()).toBe(false);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('refuses while a dialog owns the keyboard, and leaves Tab to it', () => {
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            hasOpenDialogs: () => true,
        });
        try {
            fixture.detectChanges();
            expect(fixture.componentInstance.canOpen()).toBe(false);
            const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
            fixture.componentInstance.onGlobalKeydown(event);
            expect(event.defaultPrevented).toBe(false);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('drops the menu when the player leaves the map it was opened on', async () => {
        // The panel is a snapshot of the bag and the leader taken on open. It
        // used to fall with the component (the overlay destroyed it on every
        // scene change); mounted once, it has to be closed deliberately —
        // otherwise it floats over the next map, dungeon included.
        const open = vi.fn();
        const scene = sceneStream(Scenes.HubWorld);
        const fixture = harness({ scene, hubMenu: { setOpen: open } });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Tab' }));
            await fixture.whenStable();
            fixture.detectChanges();
            expect(root.querySelector('.ground-menu')).not.toBeNull();
            expect(open).toHaveBeenLastCalledWith(true);

            scene.next({ scene: { key: Scenes.Dungeon } });
            fixture.detectChanges();
            expect(root.querySelector('.ground-menu')).toBeNull();
            // …and the scene-side flag with it: a stuck `open` freezes the
            // walker on the map we just arrived on.
            expect(open).toHaveBeenLastCalledWith(false);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * The pad's START is the same door as Tab (doc 08) — it goes through the same
 * `toggleMenu`, so the gate has to hold for a pad player too.
 */
describe('hub menu — START on a pad', () => {
    const press = (pad: Subject<{ type: string; action: string }>) =>
        pad.next({ type: 'down', action: 'hubMenuToggle' });

    it('opens and closes the menu on a town map', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const fixture = harness({ scene: sceneStream(Scenes.DistrictSouth), pad });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.detectChanges();
            press(pad);
            await fixture.whenStable();
            fixture.detectChanges();
            expect(root.querySelector('.ground-menu')).not.toBeNull();
            press(pad);
            fixture.detectChanges();
            expect(root.querySelector('.ground-menu')).toBeNull();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('does nothing on the dungeon floor, where the ground menu owns START', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const fixture = harness({ scene: sceneStream(Scenes.Dungeon), pad });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.detectChanges();
            press(pad);
            await fixture.whenStable();
            fixture.detectChanges();
            expect(root.querySelector('.ground-menu')).toBeNull();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * The previous run's combat log, read back in town. The row is ordinary
 * menu furniture, so it answers the same three ways every row does.
 */
describe('hub menu — Last Expedition', () => {
    it('opens the previous run\'s log by keyboard, by pad and by pointer', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const openDialog = vi.fn();
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), pad, openDialog });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        const row = () =>
            [...root.querySelectorAll<HTMLButtonElement>('button')]
                .find(b => b.textContent?.trim() === 'story.dungeon.lastLog.open');
        try {
            fixture.detectChanges();
            // Keyboard: seven rows down from Bag, then Enter.
            key('Tab');
            expect(row()?.disabled).toBe(false);
            for (let i = 0; i < 7; i++) key('ArrowDown');
            expect(row()?.classList).toContain('selected');
            key('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(LastRunLogDialogComponent);
            expect(root.querySelector('.ground-menu')).toBeNull();
            // Pad: START, d-pad up three times from Bag (the main page wraps
            // past Controls and Options), A.
            pad.next({ type: 'down', action: 'hubMenuToggle' });
            pad.next({ type: 'down', action: 'hubMenuUp' });
            pad.next({ type: 'down', action: 'hubMenuUp' });
            pad.next({ type: 'down', action: 'hubMenuUp' });
            fixture.detectChanges();
            expect(row()?.classList).toContain('selected');
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            fixture.detectChanges();
            expect(openDialog).toHaveBeenCalledTimes(2);
            // Pointer / touch: the row is a button.
            key('Tab');
            row()!.click();
            expect(openDialog).toHaveBeenCalledTimes(3);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * Renaming the team (`TeamNameDialogComponent`): the row sits right under
 * Team, below the panel title that shows the name, and opens the dialog in
 * rename mode over the name the panel read on open.
 */
describe('hub menu — Team name', () => {
    it('opens the rename dialog by keyboard, by pad and by pointer', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const openDialog = vi.fn();
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), pad, openDialog });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        const row = () =>
            [...root.querySelectorAll<HTMLButtonElement>('button')]
                .find(b => b.textContent?.trim() === 'story.team_name.menu');
        const opened = { data: { mode: 'rename', current: 'Team' } };
        try {
            fixture.detectChanges();
            key('Tab');
            // The title is the saved name ('Team'), read on open — not the
            // default the signal starts on.
            await vi.waitFor(() => {
                fixture.detectChanges();
                const title = root.querySelector('.menu-title')?.textContent ?? '';
                expect(title).toContain('Team');
                expect(title).not.toContain('Rescue Team');
            });
            for (let i = 0; i < 5; i++) key('ArrowDown');
            expect(row()?.classList).toContain('selected');
            key('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(TeamNameDialogComponent, opened, { prompt: false });
            expect(root.querySelector('.ground-menu')).toBeNull();
            pad.next({ type: 'down', action: 'hubMenuToggle' });
            for (let i = 0; i < 5; i++) pad.next({ type: 'down', action: 'hubMenuDown' });
            fixture.detectChanges();
            expect(row()?.classList).toContain('selected');
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            fixture.detectChanges();
            expect(openDialog).toHaveBeenCalledTimes(2);
            key('Tab');
            row()!.click();
            expect(openDialog).toHaveBeenCalledTimes(3);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * The remap screen sits last, beside Options — the settings it used to be a
 * read-only list inside. The pad reaches it in one press from the top,
 * because the main page wraps.
 */
describe('hub menu — Controls', () => {
    it('opens the Controls dialog by keyboard, by pad and by pointer', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const openDialog = vi.fn();
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), pad, openDialog });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        const row = () =>
            [...root.querySelectorAll<HTMLButtonElement>('button')]
                .find(b => b.textContent?.trim() === 'story.controls.open');
        try {
            fixture.detectChanges();
            key('Tab');
            for (let i = 0; i < 9; i++) key('ArrowDown');
            expect(row()?.classList).toContain('selected');
            key('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(ControlsDialogComponent);
            expect(root.querySelector('.ground-menu')).toBeNull();
            pad.next({ type: 'down', action: 'hubMenuToggle' });
            pad.next({ type: 'down', action: 'hubMenuUp' });
            fixture.detectChanges();
            expect(row()?.classList).toContain('selected');
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            fixture.detectChanges();
            expect(openDialog).toHaveBeenCalledTimes(2);
            key('Tab');
            row()!.click();
            expect(openDialog).toHaveBeenCalledTimes(3);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * The world roster's way in from the Tab menu (doc 50 §7a.2), right after
 * Co-op. It exists only with a world configured and not shut by the beta
 * gate, and the rows after it shift down one rather than being renumbered by
 * hand.
 */
describe('hub menu — Zosma', () => {
    const worldUrl = environment.worldUrl;
    afterEach(() => {
        environment.worldUrl = worldUrl;
    });

    const zosmaRow = (root: HTMLElement) =>
        [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'story.zosma.menu');

    it('is absent with no world configured', async () => {
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld) });
        try {
            fixture.detectChanges();
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Tab' }));
            fixture.detectChanges();
            expect(zosmaRow(fixture.nativeElement)).toBeUndefined();
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('opens the world roster by keyboard, by pad and by pointer, and shifts Controls down one', async () => {
        environment.worldUrl = 'wss://world.test';
        const pad = new Subject<{ type: string; action: string }>();
        const openDialog = vi.fn();
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), pad, openDialog });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        try {
            fixture.detectChanges();
            key('Tab');
            for (let i = 0; i < 4; i++) key('ArrowDown');
            expect(zosmaRow(root)?.classList).toContain('selected');
            key('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(WorldRosterDialogComponent);
            // Pad: START, down four from Bag, A.
            pad.next({ type: 'down', action: 'hubMenuToggle' });
            for (let i = 0; i < 4; i++) pad.next({ type: 'down', action: 'hubMenuDown' });
            fixture.detectChanges();
            expect(zosmaRow(root)?.classList).toContain('selected');
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            fixture.detectChanges();
            expect(openDialog).toHaveBeenCalledTimes(2);
            // Pointer / touch.
            key('Tab');
            zosmaRow(root)!.click();
            expect(openDialog).toHaveBeenCalledTimes(3);
            // Controls is ten down now, and still one up from Bag.
            key('Tab');
            for (let i = 0; i < 10; i++) key('ArrowDown');
            key('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(ControlsDialogComponent);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('is gone once the beta gate refuses', async () => {
        environment.worldUrl = 'wss://world.test';
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            worldState: () => ({ state: 'refused', reason: 'closed' }),
        });
        try {
            fixture.detectChanges();
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Tab' }));
            fixture.detectChanges();
            expect(zosmaRow(fixture.nativeElement)).toBeUndefined();
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});
