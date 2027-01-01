import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { Component, signal, type Provider } from '@angular/core';
import type { WritableSignal } from '@angular/core';
import type { WorldRosterEntry } from '@singularity/pmd-contracts';
import { TutorialSkipState } from '../../../story/services/tutorial-skip-controls.service';
import { useBagLimits } from '../../../../../testing/bag-limits-switch';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Subject } from 'rxjs';
import { moveDetails } from '../../../../shared/lib/pokemon-data';
import { LibGamepadButton, LibGamepadService, LibSoundFxService, pressActivationKey } from '@singularity/ngx-ui';
import { holdPad } from '../../../../../testing/hold-confirm';
import { holdPadButton } from '../../../../../testing/hold-pad-button';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../../testing/en-pack';
import { FORME_MOVES } from '../../../../../testing/forme-move-cases';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { switchablePack } from '../../../../../testing/switchable-pack';
import { HubMenuComponent } from './hub-menu.component';
import { SaveService } from '../../../../core/services/save/save.service';
import { HANDBOOK } from '../../../../core/services/handbook/handbook';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';
import { UiSfxService } from '../../../../core/services/ui-sfx/ui-sfx.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DialogPageInputService } from '../../../../core/services/input/dialog-page-input.service';
import { pullPageTrigger } from '../../../../../testing/fake-gamepad';
import { BALANCE } from '../../../../shared/config/balance.config';
import { bagLimitFor } from '../../../../shared/config/bag-limits.config';
import { PmdCursorListDirective } from '../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { Scenes } from '../../../../shared/enums/scenes';
import { getItemDef } from '../../../../shared/config/item-registry';
import { SETTINGS_DIALOG } from '../../../../core/dialogs/settings.dialog';
import { StatusPanelDialogComponent } from '../../../dungeon/ui/dialog/status-panel-dialog/status-panel-dialog.component';
import { TeamManagementDialogComponent } from '../../../dungeon/ui/dialog/team-management-dialog/team-management-dialog.component';
import { WorldRosterDialogComponent } from '../../../multiplayer/ui/dialog/world-roster/world-roster-dialog.component';
import { TeamNameDialogComponent } from '../dialog/team-name-dialog/team-name-dialog.component';
import { TownItemUseDialogComponent } from '../dialog/town-item-use-dialog/town-item-use-dialog.component';
import { tmItemId } from '../../../../shared/config/item-registry';
import { PartySessionService, type WorldSessionState } from '../../../multiplayer/services/party-session.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { WorldMapService } from '../../services/world-map.service';
import { AssetGalleryService } from '../../../dev-tools/services/gallery/asset-gallery.service';
import { environment } from '../../../../../environments/environment';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { HudDockService } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { FriendsService } from '../../../multiplayer/services/friends.service';
import { FRIENDS_DIALOG } from '../../../../core/dialogs/friends.dialog';
import { ISSUE_REPORT_DIALOG } from '../../../../core/dialogs/issue-report.dialog';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';
import { TownTravelService, type TownTravelRow } from '../../services/town-travel.service';
import { TOWN_TRAVEL_STOPS, isTravelStopHere } from '../../config/town-travel';
import { CARRIED_EGG } from '../../../../core/services/town-ledger/carried-egg';
import { HeldItemService, type HeldItemOutcome } from '../../../dungeon/services/held-item/held-item.service';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import type { EggItemBinding } from '../../../../shared/lib/items/egg-item-binding';

/** A dialog that came up over the menu (a party invite, say), with one button. */
@Component({ template: `<button type="button">ok</button>` })
class OverMenuComponent {}

const MOVES = ['Tackle', 'Growl', 'Ember', 'Quick Attack'];

/** The saved party, leader first — what `SaveService.getParty` returns. */
const PARTY = [
    { id: 'lead', species: 'Bulbasaur', dexNo: 1, level: 5, xp: 0, moves: MOVES, partySlot: 0, isBossRecruit: false },
    { id: 'mate', species: 'Charmander', dexNo: 4, level: 7, xp: 0, moves: ['Scratch'], partySlot: 1, isBossRecruit: false },
];

/**
 * The main page's labels, in order — the identity translation's keys. The
 * harness's build has a server and no world (as the dev build does), so the
 * Zosma & Reports row holds only Report a bug and carries its name.
 */
const MAIN_LABELS = [
    'story.hub_menu.bag',
    'story.hub_menu.team',
    'bugReport.menu.label',
    'story.hub_menu.friends',
    'story.hub_menu.wiki',
    'story.hub_menu.settings',
];

/**
 * The scene the overlay thinks it is standing on. A writable signal, like
 * the real `SceneService`'s, so the component's scene has a value the
 * moment it is created — and so a test can walk from one map to the next.
 */
function sceneStream(key: string | undefined) {
    return signal<unknown>(key ? { scene: { key } } : undefined);
}

function harness(options: {
    scene: WritableSignal<unknown>;
    pad?: Subject<{ type: string; action: string }>;
    hubMenu?: Partial<HubMenuService>;
    hasOpenDialogs?: () => boolean;
    openDialog?: (component: unknown) => void;
    openJournal?: () => Promise<void>;
    tutorialSkip?: { eligible: () => boolean; busy: () => boolean; request: () => Promise<void> };
    /** Only read with a world configured (the Zosma row). */
    worldState?: () => WorldSessionState;
    /** The world roster (the Travel page's room counts); empty when absent. */
    worldRoster?: () => readonly WorldRosterEntry[];
    /** The saved bag rows; one Oran Berry when absent. */
    bag?: { itemId: string; qty: number; stickyQty?: number }[];
    rankPoints?: number;
    /** The profile's move rank points (doc 87 §5); none when absent. */
    moveRanks?: Record<string, number>;
    /** The profile's wallet and Persian Bank balance; absent (a save from before the bank) when unset. */
    money?: number;
    bankMoney?: number;
    /** Translation stand-in; the bare key when absent. */
    instant?: (key: string, params?: Record<string, unknown>) => string;
    /** Chat's capture flags (the Escape guard); both false when absent. */
    chat?: { inputCaptured?: () => boolean; panelOpen?: () => boolean };
    worldMapOpen?: () => boolean;
    galleryOpen?: () => boolean;
    /** A phone held upright (the sheet); false when absent. */
    portrait?: WritableSignal<boolean>;
    /** The developer gate is open (the Dev tools row). */
    devTools?: boolean;
    /** The UI blip guard; a bare spy when absent. */
    uiSfx?: { play: (key: string, opts?: { volume?: number }) => boolean };
    /** Signed in to an account; false (a guest) when absent. */
    signedIn?: WritableSignal<boolean>;
    /** The friends lists' stand-in; no requests waiting when absent. */
    friends?: Partial<{ pendingCount: () => number; watch: () => () => void; refreshIfStale: () => Promise<void> }>;
    /** A build with a server (the Report a bug row); true, as shipped, when absent. */
    online?: boolean;
    /** The Travel page's rows; none when absent. */
    travelRows?: (sceneKey: string | undefined) => Promise<readonly TownTravelRow[]>;
    /** The save's egg item bindings (doc 91 §6); the token's default (none) when absent. */
    itemBindings?: EggItemBinding[];
    /** What the leader's roster row holds beside `PARTY`'s (its moves, links, PP). */
    leader?: Partial<Pick<PmdRosterEntry, 'species' | 'heldItem' | 'moves' | 'moveLinks' | 'pp'>>;
    /** Providers that win over the ones above (a pack that can switch language). */
    extra?: Provider[];
}) {
    const pad = options.pad ?? new Subject<{ type: string; action: string }>();
    TestBed.configureTestingModule({ providers: [
        // A player's menu: the developer gate shut, so no Dev tools row.
        { provide: DEV_TOOLS, useValue: { canUseDevTools: () => options.devTools ?? false, openHub: vi.fn(() => true) } },
        { provide: SaveService, useValue: {
            getProfile: async () => ({
                teamName: 'Team', rankPoints: options.rankPoints ?? 0, money: options.money, bankMoney: options.bankMoney,
                moveRanks: options.moveRanks,
            }),
            getBag: async () => options.bag ?? [{ itemId: 'oran-berry', qty: 1 }],
            getParty: async () => [{ ...PARTY[0], ...options.leader }, PARTY[1]],
        } },
        { provide: TutorialSkipState, useValue: options.tutorialSkip ?? { eligible: () => false, busy: () => false, request: vi.fn(async () => undefined) } },
        { provide: HANDBOOK, useValue: { openJournal: options.openJournal ?? vi.fn(async () => undefined) } },
        { provide: HubMenuService, useValue: {
            setOpen: vi.fn(), sceneAllows: () => true, canOpenOwnCard: signal(false), openOwnCard: vi.fn(() => false),
            setFriendRequests: vi.fn(), cutscene: signal(false), canTravel: () => false, travel: vi.fn(() => false),
            ...options.hubMenu,
        } },
        { provide: SceneService, useValue: {
            getCurrentScene: () => options.scene(),
            currentScene: options.scene,
        } },
        { provide: DialogService, useValue: {
            hasOpenDialogs: options.hasOpenDialogs ?? (() => false),
            handledPadPress: () => false,
            open: options.openDialog ?? vi.fn(),
            // A dialog opened by key is still one dialog opened: the same spy.
            openDialog: options.openDialog ?? vi.fn(),
            // No CDK pane: the menu is an overlay pane of its own.
            inputPane: () => null,
        } },
        { provide: LibGamepadService, useValue: {
            registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad,
            // The pad family the page cue's lib-game-glyph prints for.
            deviceFamily: signal('xbox'),
        } },
        { provide: LibSoundFxService, useValue: { play: vi.fn() } },
        { provide: UiSfxService, useValue: options.uiSfx ?? { play: vi.fn(() => false) } },
        { provide: TranslationService, useValue: { instant: options.instant ?? ((key: string) => key) } },
        { provide: PartySessionService, useValue: {
            worldState: options.worldState ?? (() => ({ state: 'off' })),
            worldRoster: options.worldRoster ?? (() => []),
        } },
        { provide: ChatService, useValue: {
            inputCaptured: () => false, panelOpen: () => false, ...options.chat,
        } },
        { provide: WorldMapService, useValue: { isOpen: options.worldMapOpen ?? (() => false) } },
        { provide: AssetGalleryService, useValue: { open: options.galleryOpen ?? (() => false) } },
        { provide: PmdAuthService, useValue: { isSignedIn: options.signedIn ?? signal(false) } },
        { provide: FriendsService, useValue: {
            pendingCount: () => 0,
            watch: vi.fn(() => vi.fn()),
            refreshIfStale: vi.fn(async () => undefined),
            ...options.friends,
        } },
        { provide: TouchDeviceService, useValue: {
            isTouchDevice: options.portrait ?? signal(false),
            isPortraitTouch: options.portrait ?? signal(false),
        } },
        { provide: ONLINE_FEATURES, useValue: options.online ?? true },
        { provide: TownTravelService, useValue: { rows: options.travelRows ?? (async () => []) } },
        // The real one brings the account session with it.
        { provide: HeldItemService, useValue: { isStuck: () => false, take: vi.fn() } },
        ...(options.itemBindings
            ? [{ provide: CARRIED_EGG, useValue: {
                walking: async () => null,
                addSteps: async () => null,
                itemBindings: async () => options.itemBindings,
            } }]
            : []),
        ...(options.extra ?? []),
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
        const movesRow = () => root.querySelector<HTMLButtonElement>('[data-testid="hub-menu-moves"]');
        // Moves is a Team page row (owner 2026-12-06): Escape, Team, Moves.
        const openTeam = async () => {
            key('Escape');
            await fixture.whenStable();
            fixture.detectChanges();
            [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'story.hub_menu.team')!.click();
            fixture.detectChanges();
            // refreshData starts outside Angular's pending-task tracking.
            // Wait for the saved moves to arrive before trying to open them.
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(movesRow()?.disabled).toBe(false);
            });
        };
        const open = async () => {
            await openTeam();
            movesRow()!.click();
            fixture.detectChanges();
        };
        try {
            await open();
            expect(root.querySelectorAll('.item-entry'), root.innerHTML).toHaveLength(4);
            const list = fixture.debugElement.query(By.directive(PmdCursorListDirective)).injector.get(PmdCursorListDirective);
            expect(list.windowSize()).toBe(4);
            expect(list.pageCount()).toBe(1);
            expect([...root.querySelectorAll('app-move-row .name')].map(el => el.textContent?.trim())).toEqual(MOVES);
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

            // Keyboard and pad reach the row on the Team page: down past the
            // party (two), and Back from the moves lands on it again.
            await openTeam();
            key('ArrowDown');
            key('ArrowDown');
            expect(movesRow()?.classList).toContain('selected');
            key('Enter');
            expect(root.querySelector('.menu-title')?.textContent?.trim()).toBe('story.hub_menu.moves');
            key('Backspace');
            expect(root.querySelector('.menu-title')?.textContent?.trim()).toBe('story.hub_menu.team');
            expect(movesRow()?.classList).toContain('selected');
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            fixture.detectChanges();
            expect(root.querySelector('.menu-title')?.textContent?.trim()).toBe('story.hub_menu.moves');
            pad.next({ type: 'down', action: 'hubMenuBack' });
            fixture.detectChanges();
            expect(movesRow()?.classList).toContain('selected');
            // …and Back again is the main page, on the Team row.
            pad.next({ type: 'down', action: 'hubMenuBack' });
            fixture.detectChanges();
            expect(mainLabels(root)).toEqual(MAIN_LABELS);
            expect(root.querySelector('.ground-menu > button.menu-item.selected')?.textContent?.trim()).toBe('story.hub_menu.team');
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
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            await fixture.whenStable();
            fixture.detectChanges();
            const row = (label: string) =>
                [...root.querySelectorAll<HTMLButtonElement>('button')]
                    .find(b => b.textContent?.trim() === label)!;
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(row('story.hub_menu.bag').disabled).toBe(false);
            });
            expect(row('story.hub_menu.team').disabled).toBe(false);
            expect(row('story.hub_menu.settings').disabled).toBe(false);
            row('story.hub_menu.team').click();
            fixture.detectChanges();
            expect(row('story.hub_menu.moves').disabled).toBe(true);
            expect(row('story.hub_menu.rename').disabled).toBe(false);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

describe('hub menu — rank line', () => {
    it('words the rank under the title from the pack, with the ladder name as its param', async () => {
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            rankPoints: 100,
            instant: (key, params) => (key === 'story.hub_menu.rank' ? enInstant(key, params) : key),
        });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            await fixture.whenStable();
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(root.querySelector('.rank-line')?.textContent?.trim()).toMatch(/^Bronze Rank\b/);
            });
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('carries the purse beside the rank: carried Poké, and the bank once it holds any (Discord feedback, owner 2026-12-04)', async () => {
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            rankPoints: 100,
            money: 1240,
            bankMoney: 3500,
            instant: (key, params) => (key.startsWith('purse.') ? enInstant(key, params) : key),
        });
        const root = fixture.nativeElement as HTMLElement;
        const part = (id: string, which: string) =>
            root.querySelector(`.rank-line [data-testid="purse-${id}"] ${which}`)?.textContent?.trim();
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            await fixture.whenStable();
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(part('carried', '.sr-only')).toBe('Carried: 1,240 Poké');
            });
            expect(part('carried', '[aria-hidden="true"]')).toBe('Carried 1,240 P');
            expect(part('banked', '[aria-hidden="true"]')).toBe('Bank 3,500 P');
            expect(part('banked', '.sr-only')).toBe('Banked: 3,500 Poké');
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('says an empty purse and leaves the bank out on a save that never banked', async () => {
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            instant: (key, params) => (key.startsWith('purse.') ? enInstant(key, params) : key),
        });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            await fixture.whenStable();
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(root.querySelector('.rank-line [data-testid="purse-carried"] .sr-only')?.textContent?.trim())
                    .toBe('Carried: 0 Poké');
            });
            expect(root.querySelector('[data-testid="purse-banked"]')).toBeNull();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/** How many Oran Berries one bag slot holds. */
const ORAN_STACK = bagLimitFor('oran_berry')!;

describe('hub menu — Bag counter', () => {
    it('titles the Bag page with slots used out of the rank cap, counting stacks rather than rows', async () => {
        // Four stacks of Oran Berries are four slots, three Power Bands are three, and
        // a stuck Pecha never shares a slot with its clean twin: 4 + 3 + 2 = 9
        // slots from three rows. Bronze (100 RP) carries 32.
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            bag: [
                { itemId: 'oran_berry', qty: 4 * ORAN_STACK },
                { itemId: 'power_band', qty: 3 },
                { itemId: 'pecha_berry', qty: 2, stickyQty: 1 },
            ],
            rankPoints: 100,
            instant: (key, params) => (params ? `${key}:${params['used']}/${params['max']}` : key),
        });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            await fixture.whenStable();
            const bagRow = () =>
                [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'story.hub_menu.bag')!;
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(bagRow().disabled).toBe(false);
            });
            bagRow().click();
            fixture.detectChanges();
            const counter = root.querySelector('.menu-title .capacity')!;
            expect(counter, root.innerHTML).not.toBeNull();
            // The glyphs are hidden from a screen reader, which hears the sentence
            expect(counter.querySelector('[aria-hidden="true"]')!.textContent!.trim()).toBe('capacity.bag:9/32');
            expect(counter.querySelector('.sr-only')!.textContent!.trim()).toBe('capacity.aria.bag:9/32');
            expect(root.querySelectorAll('.item-entry')).toHaveLength(3);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

describe('hub menu — Bag rows (doc 85 BM-4)', () => {
    it("draws each item's sprite beside its name, and the button still reads name and count", async () => {
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            bag: [
                { itemId: 'oran_berry', qty: 3 },
                { itemId: 'blast_seed', qty: 1 },
            ],
        });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            await fixture.whenStable();
            const bagRow = () =>
                [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'story.hub_menu.bag')!;
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(bagRow().disabled).toBe(false);
            });
            bagRow().click();
            fixture.detectChanges();
            const rows = [...root.querySelectorAll<HTMLElement>('.item-entry')];
            expect(rows).toHaveLength(2);
            rows.forEach((row, i) => {
                const id = ['oran_berry', 'blast_seed'][i];
                expect(row.querySelector('app-bag-row .art img')?.getAttribute('src'), id).toContain(
                    `item/${getItemDef(id)!.texture}.png`,
                );
                // The town Bag's box is the text's size: no fixed px (owner 2026-12-20)
                expect(row.querySelector<HTMLElement>('app-bag-row')!.style.getPropertyValue('--bag-row-art')).toBe('');
                // The art is aria-hidden with alt="": the name from content is unchanged
                expect(row.querySelector('app-bag-row .art')?.getAttribute('aria-hidden')).toBe('true');
            });
            expect(rows[0].textContent?.replace(/\s+/g, '')).toBe(`${getItemDef('oran_berry')!.name}story.bag.limit.stack×3`.replace(/\s+/g, ''));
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
        const first = () => root.querySelector('.item-entry app-bag-row .name')?.textContent?.trim();
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            await fixture.whenStable();
            const bagRow = () =>
                [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'story.hub_menu.bag')!;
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
 * The Bag's Sort (doc 85 §9 Q1, owner 2026-12-06): S, the pad's Y and the
 * title strip's button order the page by category then registry order, the
 * cursor stays on the item it was on, and a later snapshot (the next open)
 * is listed in Sort order too, since the saved bag keeps no order of its
 * own. The order itself is `shared/lib/items/bag-sort.spec.ts`.
 */
describe('hub menu — Sort on the Bag page', () => {
    /** As `getBag` reads it: id order, which is no order a player chose. */
    const SAVED = [
        { itemId: 'escape_orb', qty: 1 },
        { itemId: 'nectar', qty: 2 },
        { itemId: 'oran_berry', qty: 120, stickyQty: 3 },
        { itemId: 'power_band', qty: 1 },
    ];
    const SORTED = ['nectar', 'oran_berry', 'escape_orb', 'power_band'];

    async function open(pad = new Subject<{ type: string; action: string }>(), extra: Provider[] = []) {
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), pad, bag: SAVED, extra });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value, cancelable: true }));
            fixture.detectChanges();
        };
        const openBag = async () => {
            key('Escape');
            await fixture.whenStable();
            const bagRow = () =>
                [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'story.hub_menu.bag')!;
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(bagRow().disabled).toBe(false);
            });
            bagRow().click();
            fixture.detectChanges();
        };
        const list = () => fixture.debugElement.query(By.directive(PmdCursorListDirective)).injector.get(PmdCursorListDirective);
        const ids = () => (list().items() as readonly { key: string }[]).map(entry => entry.key);
        const sortButton = () => root.querySelector<HTMLButtonElement>('[data-testid="bag-sort"]');
        const status = () => root.querySelector('.menu-title [role="status"]')?.textContent?.trim();
        return { fixture, root, pad, key, openBag, list, ids, sortButton, status };
    }

    it('S sorts the page, keeps the cursor on its item, and says so', async () => {
        const view = await open();
        try {
            await view.openBag();
            expect(view.ids()).toEqual(SAVED.map(row => row.itemId));
            const sort = view.sortButton();
            expect(sort).not.toBeNull();
            expect(sort!.getAttribute('aria-keyshortcuts')).toBe('S');
            expect(sort!.getAttribute('tabindex')).toBe('-1');
            // Cursor onto the Nectar (row 2), which sorts to the top
            view.key('ArrowDown');
            expect(view.list().cursor()).toBe(1);

            view.key('s');
            expect(view.ids()).toEqual(SORTED);
            expect(view.list().cursor()).toBe(0);
            expect(view.status()).toBe('story.bag.sort.done');
            // The stuck count and the quantities are the save's, untouched
            const shown = view.root.querySelectorAll('.item-entry app-bag-row .count');
            expect([...shown].map(n => n.textContent?.trim())).toEqual(['×2', '×120', '×1', '×1']);

            view.key('s');
            expect(view.ids()).toEqual(SORTED);
            expect(view.status()).toBe('story.bag.sort.already');

            // The next open is a fresh snapshot of the save, listed in Sort order
            view.key('Escape');
            await view.openBag();
            expect(view.ids()).toEqual(SORTED);
        } finally {
            view.fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('a held Y sorts once: it does not go on to say the bag is already in order', async () => {
        const view = await open(undefined, [{ provide: LibGamepadService, useClass: LibGamepadService }]);
        try {
            await view.openBag();
            const said = new Set<string | undefined>();
            holdPadButton(TestBed.inject(LibGamepadService), LibGamepadButton.Y, () => {
                view.fixture.detectChanges();
                said.add(view.status());
            });
            expect(view.ids()).toEqual(SORTED);
            expect([...said]).toEqual(['story.bag.sort.done']);
        } finally {
            view.fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('Y on the pad and the button sort too; neither does anything off the Bag page', async () => {
        const view = await open();
        try {
            view.key('Escape');
            await view.fixture.whenStable();
            view.fixture.detectChanges();
            // The main page: no Sort, and S and Y leave everything alone
            expect(view.sortButton()).toBeNull();
            view.key('s');
            view.pad.next({ type: 'down', action: 'hubMenuSort' });
            view.key('Escape');

            await view.openBag();
            expect(view.ids()).toEqual(SAVED.map(row => row.itemId));
            view.pad.next({ type: 'down', action: 'hubMenuSort' });
            view.fixture.detectChanges();
            expect(view.ids()).toEqual(SORTED);
        } finally {
            view.fixture.destroy();
            TestBed.resetTestingModule();
        }
        const clicked = await open();
        try {
            await clicked.openBag();
            clicked.sortButton()!.click();
            clicked.fixture.detectChanges();
            expect(clicked.ids()).toEqual(SORTED);
        } finally {
            clicked.fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * A Gummi or a TM in the Bag is used from here, on any Pokémon on the
 * roster (owner-approved request, 2026-12-04): Enter, the pad's A and a tap
 * open the town's item use for it. Every other row stays view-only.
 */
describe('hub menu — using a Gummi or a TM from the Bag', () => {
    it('Enter, A and a tap open the item use for that pile; an Oran Berry stays view-only', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const openDialog = vi.fn();
        const TM = tmItemId('Energy Ball');
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            pad,
            openDialog,
            bag: [
                { itemId: 'oran_berry', qty: 2 },
                { itemId: 'grass_gummi', qty: 1 },
                { itemId: TM, qty: 1 },
                { itemId: 'zinc', qty: 1 },
            ],
        });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        const openBag = async () => {
            key('Escape');
            await fixture.whenStable();
            const bagRow = () =>
                [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'story.hub_menu.bag')!;
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(bagRow().disabled).toBe(false);
            });
            bagRow().click();
            fixture.detectChanges();
        };
        // The item box's town cue (doc 85 §4): its own line, under the description.
        const cue = () => root.querySelector('app-item-box .town')?.textContent?.trim() ?? '';
        try {
            await openBag();
            // The berry: no cue, and Enter does nothing.
            expect(cue()).toBe('');
            key('Enter');
            expect(openDialog).not.toHaveBeenCalled();
            expect(root.querySelector('.ground-menu')).not.toBeNull();

            // The Gummi says it can be used, and Enter opens its use.
            key('ArrowDown');
            expect(cue()).toBe('story.town_use.menu_hint');
            key('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(TownItemUseDialogComponent, {
                data: { itemId: 'grass_gummi', source: 'bag' },
            });
            // The menu is out of the way, so the dialog has the keys.
            expect(root.querySelector('.ground-menu')).toBeNull();

            // The pad's A on the TM.
            await openBag();
            pad.next({ type: 'down', action: 'hubMenuDown' });
            pad.next({ type: 'down', action: 'hubMenuDown' });
            fixture.detectChanges();
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            fixture.detectChanges();
            expect(openDialog).toHaveBeenLastCalledWith(TownItemUseDialogComponent, {
                data: { itemId: TM, source: 'bag' },
            });

            // A tap on the Gummi's row.
            await openBag();
            (root.querySelectorAll('.item-entry')[1] as HTMLButtonElement).click();
            expect(openDialog).toHaveBeenCalledTimes(3);

            // A vitamin works as the Gummi does (owner, 2026-12-22).
            await openBag();
            (root.querySelectorAll('.item-entry')[3] as HTMLButtonElement).click();
            expect(openDialog).toHaveBeenLastCalledWith(TownItemUseDialogComponent, {
                data: { itemId: 'zinc', source: 'bag' },
            });
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('a held START or Escape opens the menu and leaves it open', () => {
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            extra: [{ provide: LibGamepadService, useClass: LibGamepadService }],
        });
        const open = () => {
            fixture.detectChanges();
            return (fixture.nativeElement as HTMLElement).querySelector('.ground-menu') !== null;
        };
        const escape = (repeat: boolean) =>
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape', repeat, cancelable: true }));
        try {
            const seen: boolean[] = [];
            holdPadButton(TestBed.inject(LibGamepadService), LibGamepadButton.START, () => seen.push(open()));
            expect(new Set(seen)).toEqual(new Set([true]));
            escape(false);
            expect(open()).toBe(false);
            escape(false);
            escape(true);
            escape(true);
            expect(open()).toBe(true);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('takes A once a press: held, it went on into the page it opened and took a held item off there', () => {
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld) });
        try {
            expect(TestBed.inject(LibGamepadService).registerAction).toHaveBeenCalledWith(
                'hubMenuConfirm',
                expect.objectContaining({ repeat: false }),
            );
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('names every item in the language on screen, and follows a switch with the Bag open (#7288)', async () => {
        const pack = switchablePack('es');
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            bag: [
                { itemId: 'oran_berry', qty: 3 },
                { itemId: tmItemId('Energy Ball'), qty: 1 },
            ],
            extra: pack.providers,
        });
        const root = fixture.nativeElement as HTMLElement;
        const rows = () => [...root.querySelectorAll<HTMLElement>('.item-entry')];
        const names = () => rows().map(row => row.querySelector('app-bag-row .name')!.textContent!.trim());
        const langs = () => rows().map(row => row.querySelector('app-bag-row .name')!.getAttribute('lang'));
        const labels = () => rows().map(row => row.getAttribute('aria-label'));
        const box = () => root.querySelector('app-item-box .name')!;
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            await fixture.whenStable();
            const bagRow = () =>
                [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Bolsa')!;
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(bagRow().disabled).toBe(false);
            });
            bagRow().click();
            fixture.detectChanges();

            expect(names()).toEqual(['Baya Aranja', 'MT Energy Ball']);
            expect(langs()).toEqual([null, null]);
            expect(labels()[0]).toBe(`Baya Aranja, 3, ${ORAN_STACK} por pila`);
            expect(labels()[1]).toMatch(/^MT Energy Ball, 1, Grass/);
            expect(box().textContent!.trim()).toBe('Baya Aranja');
            expect(box().hasAttribute('lang')).toBe(false);

            // Down to the TM: the switch keeps the cursor where it was.
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            pack.language.set('ja');
            fixture.detectChanges();
            expect(names()).toEqual(['Oran Berry', 'TM Energy Ball']);
            expect(langs()).toEqual(['en', 'en']);
            expect(labels()[0]).toBe(`Oran Berry, 3, ひとまとめ ${ORAN_STACK}こ`);
            expect(box().textContent!.trim()).toBe('TM Energy Ball');
            expect(box().getAttribute('lang')).toBe('en');
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    describe('with bag limits on (doc 104 §8)', () => {
        useBagLimits(true);

        it('each item that stacks says how many go to a stack in its row, its name and the item box', async () => {
            const fixture = harness({
                scene: sceneStream(Scenes.HubWorld),
                bag: [{ itemId: 'reviver_seed', qty: 11 }, { itemId: 'grass_gummi', qty: 1 }, { itemId: 'power_band', qty: 1 }],
            });
            const root = fixture.nativeElement as HTMLElement;
            const button = (key: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === key)!;
            try {
                fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
                await vi.waitFor(() => {
                    fixture.detectChanges();
                    expect(button('story.hub_menu.bag').disabled).toBe(false);
                });
                button('story.hub_menu.bag').click();
                fixture.detectChanges();
                const rows = [...root.querySelectorAll<HTMLButtonElement>('.item-entry')];
                expect(rows.map(row => row.getAttribute('aria-label'))).toEqual([
                    'Reviver Seed, 11, story.bag.limit.stack',
                    'Grass Gummi, 1, story.bag.limit.stack, story.bag.row.town_aria',
                    'Power Band, 1, story.bag.row.town_aria',
                ]);
                expect(rows.map(row => row.querySelector('.limit')?.textContent ?? null)).toEqual([
                    'story.bag.limit.stack', 'story.bag.limit.stack', null,
                ]);
                expect(root.querySelector('app-item-box .limit')).not.toBeNull();
            } finally {
                fixture.destroy();
            }
        });
    });

    it('draws each pile as a bag row and the cursor’s pile in the item box (doc 85 §4)', async () => {
        const TM = tmItemId('Energy Ball');
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            bag: [
                { itemId: 'oran_berry', qty: 2 },
                { itemId: 'grass_gummi', qty: 1 },
                { itemId: TM, qty: 1 },
            ],
        });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        try {
            key('Escape');
            await fixture.whenStable();
            const bagRow = () =>
                [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'story.hub_menu.bag')!;
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(bagRow().disabled).toBe(false);
            });
            bagRow().click();
            fixture.detectChanges();

            const rows = [...root.querySelectorAll<HTMLButtonElement>('.item-entry')];
            expect(rows.map(row => row.querySelector('app-bag-row')?.getAttribute('data-item'))).toEqual([
                'oran_berry',
                'grass_gummi',
                TM,
            ]);
            // The town Bag's sprite is the text's size: no fixed box (owner question Q2).
            for (const row of rows) {
                expect(row.querySelector<HTMLElement>('app-bag-row')!.style.getPropertyValue('--bag-row-art')).toBe('');
            }
            // The town Use marker: on what town can use, never on the berry,
            // and said in the row's name too.
            expect(rows.map(row => !!row.querySelector('.mark.town'))).toEqual([false, true, true]);
            expect(rows[0].getAttribute('aria-label')).toBe('Oran Berry, 2, story.bag.limit.stack');
            expect(rows[1].getAttribute('aria-label')).toBe('Grass Gummi, 1, story.bag.limit.stack, story.bag.row.town_aria');
            // A TM's row carries its move's type badge, and says the type.
            expect(rows[2].querySelector<HTMLElement>('app-type-icon')!.dataset['type']).toBe('Grass');
            expect(rows[2].getAttribute('aria-label')).toBe('TM Energy Ball, 1, Grass, story.bag.row.town_aria');

            // The box follows the cursor and describes the cursor row.
            const box = () => root.querySelector<HTMLElement>('app-item-box')!;
            expect(root.querySelector('.ground-menu > .menu-info:not(.item-box)')).toBeNull();
            expect(box().dataset['item']).toBe('oran_berry');
            expect(rows[0].getAttribute('aria-describedby')).toBe(box().id);
            expect(rows[1].getAttribute('aria-describedby')).toBeNull();
            key('ArrowDown');
            key('ArrowDown');
            expect(box().dataset['item']).toBe(TM);
            const active = root.querySelector<HTMLButtonElement>('.item-entry.selected')!;
            expect(active.getAttribute('aria-describedby')).toBe(box().id);
            expect(box().querySelector('app-type-chip')!.textContent!.trim()).toBe('Grass');
            expect(box().querySelector('.town')!.textContent!.trim()).toBe('story.town_use.menu_hint');
            // Who in the party can learn it: Bulbasaur can, once the dex answers.
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(box().querySelector('.learners')?.textContent?.trim()).toBe('story.shop.tm-learners.can');
            });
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
describe('hub menu — where it opens', () => {
    const townSide = [
        Scenes.HubWorld,
        Scenes.DistrictNorth,
        Scenes.DistrictSouth,
        Scenes.Club,
        Scenes.Plot,
        Scenes.HomeRoom,
    ];
    // The dungeon's Escape is the ground menu's (dungeon-ground-menu.component),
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
                // …and Escape is passed on rather than swallowed: the
                // surface that owns it there still has to hear it.
                const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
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

    it('refuses while a dialog owns the keyboard, and leaves Escape to it', () => {
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            hasOpenDialogs: () => true,
        });
        try {
            fixture.detectChanges();
            expect(fixture.componentInstance.canOpen()).toBe(false);
            const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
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
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            await fixture.whenStable();
            fixture.detectChanges();
            expect(root.querySelector('.ground-menu')).not.toBeNull();
            expect(open).toHaveBeenLastCalledWith(true);

            scene.set({ scene: { key: Scenes.Dungeon } });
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
 * The pad's START is the same door as Escape (doc 08) — it goes through the same
 * `toggleMenu`, so the gate has to hold for a pad player too.
 */
/**
 * One B is one step back, however long it is held, over the real dialog layer
 * and the real pad service (whose repeat of a held button is the subject).
 * The ground menu's twin is `dungeon-ground-menu-held-back.spec`.
 */
describe('hub menu — one B is one step back', () => {
    function open() {
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            extra: [
                { provide: DialogService, useClass: DialogService },
                { provide: LibGamepadService, useClass: LibGamepadService },
            ],
        });
        const menu = fixture.componentInstance as unknown as { menuState: WritableSignal<string> };
        fixture.detectChanges();
        const pad = TestBed.inject(LibGamepadService);
        menu.menuState.set('team');
        fixture.detectChanges();
        return {
            fixture,
            dialogs: TestBed.inject(DialogService),
            state: () => menu.menuState(),
            tap: (button: number) => {
                pad.setVirtualButton(button, true);
                pad.setVirtualButton(button, false);
                fixture.detectChanges();
            },
        };
    }

    beforeEach(() => void vi.useFakeTimers());

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('the B that closes a dialog over the menu is not the menu\'s too, tapped or held', async () => {
        const view = open();
        const closed = vi.fn();
        view.dialogs.open(OverMenuComponent).closed.subscribe(closed);
        view.tap(LibGamepadButton.B);
        expect(closed).toHaveBeenCalledTimes(1);
        expect(view.state()).toBe('team');
        view.dialogs.open(OverMenuComponent).closed.subscribe(closed);
        await holdPad(LibGamepadButton.B);
        expect(closed).toHaveBeenCalledTimes(2);
        expect(view.state()).toBe('team');
        view.tap(LibGamepadButton.B);
        expect(view.state()).toBe('main');
    });

    it('nor is the A that presses a dialog\'s last button a press on the row under it', () => {
        const view = open();
        const ref = view.dialogs.open(OverMenuComponent);
        const button = ref.overlayRef.overlayElement.querySelector('button')!;
        button.addEventListener('click', () => ref.close());
        button.focus();
        const confirm = vi.spyOn(view.fixture.componentInstance as unknown as { confirmSelection(): void }, 'confirmSelection');
        view.tap(LibGamepadButton.A);
        expect(view.dialogs.hasOpenDialogs()).toBe(false);
        expect(confirm).not.toHaveBeenCalled();
    });

    it('with no dialog up, a held B goes back one page, and the next one closes the menu', async () => {
        const view = open();
        await holdPad(LibGamepadButton.B);
        expect(view.state()).toBe('main');
        await holdPad(LibGamepadButton.B);
        expect(view.state()).toBe('closed');
    });
});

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

/** The main page's row labels, top to bottom. */
function mainLabels(root: HTMLElement): string[] {
    return [...root.querySelectorAll<HTMLButtonElement>('.ground-menu > button.menu-item')]
        // A row's name, without what it carries beside it (Friends' count or
        // its "Account needed").
        .map(b => (b.querySelector('.item-name') ?? b).textContent?.trim() ?? '');
}

/**
 * Six rows (doc 59 §3.2, regrouped 2026-10-28; Friends 2026-12-02; Moves into
 * Team 2026-12-06): Bag, Team, Online, Friends, Wiki, Settings. The Register,
 * Moves, the Status row, the Team Name row, the logs, Your card, Co-op,
 * Zosma, Options and Controls are not on the main page — folded into the
 * Team, Online and Friends pages and the settings dialog, or left to
 * Chansey. The Team Log is the Guild's (the Guild Hall's notice board, owner
 * 2026-12-10), not a row anywhere in this menu.
 */
describe('hub menu — its blips', () => {
    it('plays them through UiSfxService, never the scene\'s raw sound.play', async () => {
        // A scene whose sound manager throws, as Phaser 4 does for a key
        // that never reached the audio cache (an Ogg-only file on an iPhone
        // before iOS 18.4): the menu must not reach it directly.
        const rawPlay = vi.fn(() => {
            throw new Error('Audio key "menuSelect" not found in cache');
        });
        const scene = signal<unknown>({ scene: { key: Scenes.HubWorld }, sound: { play: rawPlay } });
        const play = vi.fn(() => false);
        const fixture = harness({ scene, uiSfx: { play } });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.detectChanges();
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
            expect(root.querySelector('.ground-menu')).not.toBeNull();
            expect(play).toHaveBeenCalledWith('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
            expect(rawPlay).not.toHaveBeenCalled();
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

describe('hub menu — the main page', () => {
    it('lists Bag, Team, Online, Friends, Wiki and Settings, in that order', async () => {
        const openDialog = vi.fn();
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), openDialog });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.detectChanges();
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
            expect(mainLabels(root)).toEqual(MAIN_LABELS);
            // No row of this menu opens the Register any more — Chansey's
            // station is its one door.
            for (const button of root.querySelectorAll<HTMLButtonElement>('.ground-menu > button.menu-item')) {
                if (!button.disabled) button.click();
                fixture.detectChanges();
                fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
                fixture.detectChanges();
                if (!root.querySelector('.ground-menu')) {
                    fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
                    fixture.detectChanges();
                }
            }
            expect(openDialog).not.toHaveBeenCalledWith(TeamManagementDialogComponent);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('behind the developer gate: a Dev tools row after Settings, which closes the menu and opens the hub', async () => {
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), devTools: true });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.detectChanges();
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
            expect(mainLabels(root)).toEqual([...MAIN_LABELS, 'devTools.open']);
            root.querySelector<HTMLButtonElement>('[data-testid="hub-menu-dev-tools"]')!.click();
            fixture.detectChanges();
            expect(TestBed.inject(DEV_TOOLS).openHub).toHaveBeenCalledOnce();
            expect(root.querySelector('.ground-menu')).toBeNull();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('draws every row as a ghost libGameBtn, with the cursor on the shared panel row', async () => {
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld) });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.detectChanges();
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
            const rows = [...root.querySelectorAll<HTMLButtonElement>('.ground-menu > button.menu-item')];
            expect(rows).toHaveLength(MAIN_LABELS.length);
            for (const row of rows) {
                expect(row.classList).toContain('lib-game-btn');
                expect(row.getAttribute('data-variant')).toBe('ghost');
                expect(row.type).toBe('button');
            }
            expect(root.querySelector('.ground-menu')!.classList).toContain('lib-game-focus-strong');
            expect(rows.filter(row => row.classList.contains('selected'))).toEqual([rows[0]]);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * The Team page, like the dungeon ground menu's party page: the leader and
 * the party, read on open with the rest of the menu, each opening the Status
 * panel the dungeon shows, then Moves and Rename.
 */
describe('hub menu — Team page', () => {
    async function openTeamPage(
        fixture: ReturnType<typeof harness>,
        key: (value: string) => void,
    ): Promise<void> {
        key('Escape');
        await vi.waitFor(() => {
            fixture.detectChanges();
            const title = (fixture.nativeElement as HTMLElement).querySelector('.menu-title')?.textContent ?? '';
            // The title is the saved name ('Team'), read on open.
            expect(title).not.toContain('Rescue Team');
        });
        key('ArrowDown');
        key('Enter');
    }

    // Owner, 2026-11-06: every button-like control activates on Space as on
    // Enter. The cursor here is a value, so the menu answers both keys
    // itself, by the button rule (LibKeyActivation).
    it('confirms the cursor row on Space at its keyup, once however long it is held', async () => {
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld) });
        const root = fixture.nativeElement as HTMLElement;
        const send = (type: 'keydown' | 'keyup', value: string, repeat = false) => {
            const event = new KeyboardEvent(type, { key: value, repeat, cancelable: true });
            if (type === 'keydown') fixture.componentInstance.onGlobalKeydown(event);
            else fixture.componentInstance.onGlobalKeyup(event);
            fixture.detectChanges();
            return event;
        };
        try {
            fixture.detectChanges();
            send('keydown', 'Escape');
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(root.querySelector('.menu-title')?.textContent ?? '').not.toContain('Rescue Team');
            });
            send('keydown', 'ArrowDown');
            // The keydown is cancelled (no focused row's click, no scroll)
            // and confirms nothing yet, nor do its repeats
            expect(send('keydown', ' ').defaultPrevented).toBe(true);
            send('keydown', ' ', true);
            send('keydown', ' ', true);
            expect(root.querySelector('.menu-title')?.textContent?.trim()).not.toBe('story.hub_menu.team');
            send('keyup', ' ');
            expect(root.querySelector('.menu-title')?.textContent?.trim()).toBe('story.hub_menu.team');
            // A keyup with no keydown of its own is no press
            send('keyup', ' ');
            expect(root.querySelector('.menu-title')?.textContent?.trim()).toBe('story.hub_menu.team');
        } finally {
            fixture.destroy();
        }
    });

    it('lists the leader and the party, and opens a member\'s Status', async () => {
        const openDialog = vi.fn();
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            openDialog,
            bag: [{ itemId: 'fiery_heart', qty: 1 }],
        });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        try {
            fixture.detectChanges();
            await openTeamPage(fixture, key);
            expect(root.querySelector('.menu-title')?.textContent?.trim()).toBe('story.hub_menu.team');
            expect([...root.querySelectorAll('.item-entry .item-name')].map(el => el.textContent?.trim()))
                .toEqual(['Bulbasaur', 'Charmander']);
            // Opening a page opens nothing else.
            expect(openDialog).not.toHaveBeenCalled();

            // Keyboard: down one to the partner, Enter.
            key('ArrowDown');
            key('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(StatusPanelDialogComponent, {
                data: {
                    // Its bag item is on the panel, and not on the leader's below.
                    subject: expect.objectContaining({ speciesName: 'Charmander', bagItems: [{ itemId: 'fiery_heart' }] }),
                    weather: null,
                },
            });
            expect(root.querySelector('.ground-menu')).toBeNull();

            // Pointer: the leader's row is a button.
            await openTeamPage(fixture, key);
            (root.querySelectorAll<HTMLButtonElement>('.item-entry')[0]).click();
            expect(openDialog).toHaveBeenLastCalledWith(StatusPanelDialogComponent, {
                data: { subject: expect.objectContaining({ speciesName: 'Bulbasaur', bagItems: [] }), weather: null },
            });

            // Back from the page lands on the Team row, not on Bag.
            await openTeamPage(fixture, key);
            key('Backspace');
            const team = [...root.querySelectorAll<HTMLButtonElement>('button')]
                .find(b => b.textContent?.trim() === 'story.hub_menu.team');
            expect(team?.classList).toContain('selected');
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('renames the team from its last row, by keyboard, by pad and by pointer', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const openDialog = vi.fn();
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), pad, openDialog });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        const rename = () =>
            [...root.querySelectorAll<HTMLButtonElement>('button')]
                .find(b => b.textContent?.trim() === 'story.hub_menu.rename');
        const opened = { data: { mode: 'rename', current: 'Team' } };
        try {
            fixture.detectChanges();
            // Keyboard: the page wraps, so Up from the leader is Rename.
            await openTeamPage(fixture, key);
            key('ArrowUp');
            expect(rename()?.classList).toContain('selected');
            key('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(TeamNameDialogComponent, opened, { prompt: false });
            expect(root.querySelector('.ground-menu')).toBeNull();
            // Pad: START, down one, A (the page), down past the party and
            // Moves, A.
            pad.next({ type: 'down', action: 'hubMenuToggle' });
            pad.next({ type: 'down', action: 'hubMenuDown' });
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            for (let i = 0; i < 3; i++) pad.next({ type: 'down', action: 'hubMenuDown' });
            fixture.detectChanges();
            expect(rename()?.classList).toContain('selected');
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            expect(openDialog).toHaveBeenCalledTimes(2);
            expect(openDialog).toHaveBeenLastCalledWith(TeamNameDialogComponent, opened, { prompt: false });
            // Pointer.
            await openTeamPage(fixture, key);
            rename()!.click();
            expect(openDialog).toHaveBeenCalledTimes(3);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * The Team Log is the Guild's, not the menu's (owner 2026-12-10: "remove the
 * team log from the settings menu and just make it the guild"). Its one town
 * door is the Guild Hall's left notice board (`guild-hall.scene.ts`), and the
 * previous run's combat log opens from its footer
 * (`team-log-dialog.component.spec.ts`), so neither is a row here. The
 * Team page is walked by keyboard and by pad: its cursor stops on the party,
 * Moves and Rename, and nowhere else.
 */
describe('hub menu — the Team Log is the Guild\'s', () => {
    it('lists Moves and Rename under the party and no Team Log, Last Expedition or Your card row', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const openDialog = vi.fn();
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), pad, openDialog });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        const labels = () =>
            [...root.querySelectorAll<HTMLButtonElement>('.ground-menu > button.menu-item:not(.item-entry)')]
                .map(b => b.textContent?.trim());
        try {
            fixture.detectChanges();
            key('Escape');
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(root.textContent).not.toContain('Rescue Team');
            });
            // The main page names no log either.
            expect(labels()).not.toContain('story.hub_menu.team_log');
            key('ArrowDown');
            key('Enter');
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(root.querySelectorAll('.item-entry')).toHaveLength(PARTY.length);
            });
            expect(root.querySelector('.menu-title')?.textContent?.trim()).toBe('story.hub_menu.team');
            // The party, then Moves and Rename, and nothing else.
            expect(labels()).toEqual(['story.hub_menu.moves', 'story.hub_menu.rename']);
            expect(root.textContent).not.toContain('story.dungeon.lastLog.open');
            expect(root.querySelector('[data-testid="hub-menu-own-card"]')).toBeNull();
            // Keyboard: the cursor walks the party, Moves and Rename, then
            // wraps to the leader: four stops, no fifth.
            const stops = PARTY.length + 2;
            for (let i = 0; i < stops; i++) key('ArrowDown');
            expect(root.querySelectorAll('.item-entry')[0]?.classList).toContain('selected');
            // Pad: down past the party lands on Moves, once more on Rename,
            // once more wraps to the leader.
            for (let i = 0; i < PARTY.length; i++) pad.next({ type: 'down', action: 'hubMenuDown' });
            fixture.detectChanges();
            expect(root.querySelector('[data-testid="hub-menu-moves"]')?.classList).toContain('selected');
            pad.next({ type: 'down', action: 'hubMenuDown' });
            pad.next({ type: 'down', action: 'hubMenuDown' });
            fixture.detectChanges();
            expect(root.querySelectorAll('.item-entry')[0]?.classList).toContain('selected');
            // Walking opened nothing.
            expect(openDialog).not.toHaveBeenCalled();
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * Your card (#4561), on the Friends page (owner 2026-12-06; it was a Team
 * page row): the player card other players see of you, with its Edit look,
 * put up by the town map (`HubMenuService.openOwnCard`), on top of the
 * friends list. Where no map registered a way to open it there is no card
 * row and no page: the Friends row opens the list itself.
 */
describe('hub menu — Your card on the Friends page', () => {
    const card = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid="hub-menu-own-card"]');
    const list = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid="hub-menu-friends-list"]');

    it('opens your card and the list by keyboard, by pad and by pointer, the menu closing first', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const openOwnCard = vi.fn(() => true);
        const openDialog = vi.fn();
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld), pad, openDialog,
            hubMenu: { canOpenOwnCard: signal(true), openOwnCard },
        });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        try {
            fixture.detectChanges();
            // Keyboard: down three to Friends, Enter: the page, nothing opened.
            key('Escape');
            expect(card(root)).toBeNull();
            for (let i = 0; i < 3; i++) key('ArrowDown');
            key('Enter');
            expect(openDialog).not.toHaveBeenCalled();
            expect(root.querySelector('.menu-title')?.textContent?.trim()).toBe('story.hub_menu.friends');
            expect(mainLabels(root)).toEqual(['story.hub_menu.card', 'story.hub_menu.friends']);
            expect(card(root)?.classList).toContain('selected');
            expect(card(root)?.disabled).toBe(false);
            key('Enter');
            expect(openOwnCard).toHaveBeenCalledOnce();
            expect(root.querySelector('.ground-menu')).toBeNull();
            // The page wraps, and Back lands on the Friends row.
            key('Escape');
            for (let i = 0; i < 3; i++) key('ArrowDown');
            key('Enter');
            key('ArrowUp');
            expect(list(root)?.classList).toContain('selected');
            key('ArrowDown');
            expect(card(root)?.classList).toContain('selected');
            key('Backspace');
            expect(root.querySelector('[data-testid="hub-menu-friends"]')?.classList).toContain('selected');
            key('Escape');
            // Pad: START, down three, A (the page), A on the card; then the
            // list, one down from it.
            pad.next({ type: 'down', action: 'hubMenuToggle' });
            for (let i = 0; i < 3; i++) pad.next({ type: 'down', action: 'hubMenuDown' });
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            expect(openOwnCard).toHaveBeenCalledTimes(2);
            pad.next({ type: 'down', action: 'hubMenuToggle' });
            for (let i = 0; i < 3; i++) pad.next({ type: 'down', action: 'hubMenuDown' });
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            pad.next({ type: 'down', action: 'hubMenuDown' });
            fixture.detectChanges();
            expect(list(root)?.classList).toContain('selected');
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            fixture.detectChanges();
            expect(openDialog).toHaveBeenLastCalledWith(FRIENDS_DIALOG);
            expect(root.querySelector('.ground-menu')).toBeNull();
            // Pointer / touch: the Friends row, then each row.
            key('Escape');
            root.querySelector<HTMLButtonElement>('[data-testid="hub-menu-friends"]')!.click();
            fixture.detectChanges();
            card(root)!.click();
            expect(openOwnCard).toHaveBeenCalledTimes(3);
            key('Escape');
            root.querySelector<HTMLButtonElement>('[data-testid="hub-menu-friends"]')!.click();
            fixture.detectChanges();
            list(root)!.click();
            expect(openDialog).toHaveBeenCalledTimes(2);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('gives the list row the Friends row\'s count and name', async () => {
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            signedIn: signal(true),
            friends: { pendingCount: () => 2 },
            hubMenu: { canOpenOwnCard: signal(true), openOwnCard: vi.fn(() => true) },
            instant: enInstant,
        });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.detectChanges();
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
            root.querySelector<HTMLButtonElement>('[data-testid="hub-menu-friends"]')!.click();
            fixture.detectChanges();
            expect(card(root)?.textContent?.trim()).toBe('Your card');
            expect(list(root)?.getAttribute('aria-label')).toBe('Friends, 2 requests waiting');
            expect(list(root)?.querySelector('.lib-game-count')?.textContent?.trim()).toBe('2');
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('where no map can open a card, Friends opens the list itself and no card row is offered', async () => {
        const openOwnCard = vi.fn(() => false);
        const openDialog = vi.fn();
        const fixture = harness({
            scene: sceneStream(Scenes.Plot), openDialog,
            hubMenu: { canOpenOwnCard: signal(false), openOwnCard },
        });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        try {
            fixture.detectChanges();
            key('Escape');
            for (let i = 0; i < 3; i++) key('ArrowDown');
            key('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(FRIENDS_DIALOG);
            expect(openOwnCard).not.toHaveBeenCalled();
            expect(card(root)).toBeNull();
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * Settings is one row, last, and opens the settings dialog — which links to
 * Controls itself, so the Options and Controls rows are gone. The pad
 * reaches it in one press from the top, because the main page wraps.
 */
describe('hub menu — Settings', () => {
    it('opens the settings dialog by keyboard, by pad and by pointer', async () => {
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
                .find(b => b.textContent?.trim() === 'story.hub_menu.settings');
        try {
            fixture.detectChanges();
            key('Escape');
            for (let i = 0; i < 5; i++) key('ArrowDown');
            expect(row()?.classList).toContain('selected');
            key('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(SETTINGS_DIALOG);
            expect(root.querySelector('.ground-menu')).toBeNull();
            pad.next({ type: 'down', action: 'hubMenuToggle' });
            pad.next({ type: 'down', action: 'hubMenuUp' });
            fixture.detectChanges();
            expect(row()?.classList).toContain('selected');
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            fixture.detectChanges();
            expect(openDialog).toHaveBeenCalledTimes(2);
            key('Escape');
            row()!.click();
            expect(openDialog).toHaveBeenCalledTimes(3);
            expect(openDialog).toHaveBeenLastCalledWith(SETTINGS_DIALOG);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * Escape opens the menu in town (the square's Escape → audio settings
 * handler is gone), on the scenes the registry says `escOpensMenu`, and with
 * the deleted handler's guards: one press must never both close something
 * and open this.
 */
describe('hub menu — Escape', () => {
    const escape = (init: KeyboardEventInit = {}) =>
        new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, ...init });

    function pressEscape(options: Parameters<typeof harness>[0], init?: KeyboardEventInit) {
        const fixture = harness(options);
        fixture.detectChanges();
        const event = escape(init);
        fixture.componentInstance.onGlobalKeydown(event);
        fixture.detectChanges();
        const opened = !!(fixture.nativeElement as HTMLElement).querySelector('.ground-menu');
        return { fixture, event, opened };
    }

    it('opens the menu on the square, and Escape again closes it', async () => {
        const { fixture, event, opened } = pressEscape({ scene: sceneStream(Scenes.HubWorld) });
        const root = fixture.nativeElement as HTMLElement;
        try {
            expect(opened).toBe(true);
            expect(event.defaultPrevented).toBe(true);
            expect(mainLabels(root)).toEqual(MAIN_LABELS);
            const close = escape();
            fixture.componentInstance.onGlobalKeydown(close);
            fixture.detectChanges();
            expect(root.querySelector('.ground-menu')).toBeNull();
            expect(close.defaultPrevented).toBe(true);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('opens it on the districts, the plot and the house too', async () => {
        for (const key of [Scenes.DistrictNorth, Scenes.DistrictSouth, Scenes.Plot, Scenes.HomeRoom]) {
            const { fixture, opened } = pressEscape({ scene: sceneStream(key) });
            try {
                expect(opened, key).toBe(true);
                await fixture.whenStable();
            } finally {
                fixture.destroy();
                TestBed.resetTestingModule();
            }
        }
    });

    it('opens it in the Stadium and the café too: one menu key for the game (owner 2026-12-01)', async () => {
        for (const key of [Scenes.Club, Scenes.Restaurant]) {
            const { fixture, event, opened } = pressEscape({ scene: sceneStream(key) });
            try {
                expect(opened, key).toBe(true);
                expect(event.defaultPrevented, key).toBe(true);
                await fixture.whenStable();
            } finally {
                fixture.destroy();
                TestBed.resetTestingModule();
            }
        }
    });

    it('leaves Escape to the café\'s pause while a service vetoes the menu', () => {
        const { fixture, event, opened } = pressEscape({
            scene: sceneStream(Scenes.Restaurant),
            hubMenu: { sceneAllows: () => false },
        });
        try {
            expect(opened).toBe(false);
            // Passed on, not swallowed: the café's pause reads its own key.
            expect(event.defaultPrevented).toBe(false);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('never opens on Tab, which is the browser\'s everywhere: it moves focus (owner 2026-12-01)', () => {
        for (const key of [Scenes.HubWorld, Scenes.Plot, Scenes.Club, Scenes.Restaurant, Scenes.MainMenu]) {
            const fixture = harness({ scene: sceneStream(key) });
            try {
                fixture.detectChanges();
                const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
                fixture.componentInstance.onGlobalKeydown(event);
                fixture.detectChanges();
                expect(event.defaultPrevented, key).toBe(false);
                expect((fixture.nativeElement as HTMLElement).querySelector('.ground-menu'), key).toBeNull();
            } finally {
                fixture.destroy();
                TestBed.resetTestingModule();
            }
        }
    });

    it('does nothing on the dungeon floor or a pre-game scene', () => {
        for (const key of [Scenes.Dungeon, Scenes.MainMenu, Scenes.Title]) {
            const { fixture, event, opened } = pressEscape({ scene: sceneStream(key) });
            try {
                expect(opened, key).toBe(false);
                expect(event.defaultPrevented, key).toBe(false);
            } finally {
                fixture.destroy();
                TestBed.resetTestingModule();
            }
        }
    });

    it('stays shut while chat owns the keyboard, or just let go of it', () => {
        // `inputCaptured` covers the grace after the input blurs: the Escape
        // that closed the composer is this same event (doc 23 §4).
        for (const chat of [{ inputCaptured: () => true }, { panelOpen: () => true }]) {
            const { fixture, event, opened } = pressEscape({ scene: sceneStream(Scenes.HubWorld), chat });
            try {
                expect(opened).toBe(false);
                expect(event.defaultPrevented).toBe(false);
            } finally {
                fixture.destroy();
                TestBed.resetTestingModule();
            }
        }
    });

    it('stays shut over the world map, the gallery, a dialog or a scene veto', () => {
        const cases: Parameters<typeof harness>[0][] = [
            { scene: sceneStream(Scenes.HubWorld), worldMapOpen: () => true },
            { scene: sceneStream(Scenes.HubWorld), galleryOpen: () => true },
            { scene: sceneStream(Scenes.HubWorld), hasOpenDialogs: () => true },
            // A cutscene or `dialogBusy` (the district's `hubMenuAllowed`).
            { scene: sceneStream(Scenes.HubWorld), hubMenu: { sceneAllows: () => false } },
        ];
        for (const options of cases) {
            const { fixture, opened } = pressEscape(options);
            try {
                expect(opened).toBe(false);
            } finally {
                fixture.destroy();
                TestBed.resetTestingModule();
            }
        }
    });

    it('ignores an Escape something else already answered, and a held key', () => {
        // A CDK dialog closing prevents the Escape it answers on the body,
        // before this document listener; so do the world map, the chat panel
        // and the home editor.
        const answered = escape();
        answered.preventDefault();
        for (const event of [answered, escape({ repeat: true })]) {
            const fixture = harness({ scene: sceneStream(Scenes.HubWorld) });
            try {
                fixture.detectChanges();
                fixture.componentInstance.onGlobalKeydown(event);
                fixture.detectChanges();
                expect((fixture.nativeElement as HTMLElement).querySelector('.ground-menu')).toBeNull();
            } finally {
                fixture.destroy();
                TestBed.resetTestingModule();
            }
        }
    });

    it('leaves a focused text field alone', () => {
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld) });
        const input = document.createElement('input');
        document.body.appendChild(input);
        try {
            fixture.detectChanges();
            const event = escape({ bubbles: true });
            Object.defineProperty(event, 'target', { value: input });
            fixture.componentInstance.onGlobalKeydown(event);
            fixture.detectChanges();
            expect((fixture.nativeElement as HTMLElement).querySelector('.ground-menu')).toBeNull();
            expect(event.defaultPrevented).toBe(false);
        } finally {
            input.remove();
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * Zosma & Reports (doc 59 §3.2; keyed `online`: Multiplayer until
 * 2026-12-02, Reports & Connection until the owner dropped its Connection
 * row on 2026-12-17, #6979). Its rows are Zosma (a world configured and not
 * shut by the beta gate, doc 50 §7a.2) and Report a bug (a build with a
 * server, #6342). The main row is named after what it holds: a page of both
 * is Zosma & Reports, one row gives the main row that row's name and opens
 * it straight away, and with neither the main row is not listed.
 */
describe('hub menu — Zosma & Reports', () => {
    const worldUrl = environment.worldUrl;
    afterEach(() => {
        environment.worldUrl = worldUrl;
        TestBed.resetTestingModule();
    });

    function onlineHarness(options: {
        world: boolean;
        online: boolean;
        worldState?: () => WorldSessionState;
        instant?: (key: string, params?: Record<string, unknown>) => string;
    }) {
        if (options.world) environment.worldUrl = 'wss://world.test';
        const pad = new Subject<{ type: string; action: string }>();
        const openDialog = vi.fn();
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            pad,
            openDialog,
            online: options.online,
            worldState: options.worldState,
            instant: options.instant,
        });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value, cancelable: true }));
            fixture.detectChanges();
        };
        /** Enter or Space on the cursor row: the menu listens on the document. */
        const activate = (press: 'Enter' | ' ') => {
            pressActivationKey(document.body, press);
            fixture.detectChanges();
        };
        const padPress = (...actions: string[]) => {
            for (const action of actions) pad.next({ type: 'down', action });
            fixture.detectChanges();
        };
        const button = (label: string) =>
            [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === label);
        const onlineButton = () => root.querySelector<HTMLButtonElement>('[data-testid="hub-menu-online"]');
        const title = () => root.querySelector('.menu-title')?.textContent?.trim();
        const menuOpen = () => root.querySelector('.ground-menu') !== null;
        /** Escape, then down two to the online row. */
        const toOnlineRow = () => {
            fixture.detectChanges();
            key('Escape');
            for (let i = 0; i < 2; i++) key('ArrowDown');
        };
        return { fixture, root, key, activate, padPress, button, onlineButton, title, menuOpen, toOnlineRow, openDialog };
    }

    it('is not listed with no world and no server, so the main page is five rows (keyboard, pad, pointer)', async () => {
        const { fixture, root, key, padPress, onlineButton, menuOpen, openDialog } = onlineHarness({ world: false, online: false });
        const five = MAIN_LABELS.filter(label => label !== 'bugReport.menu.label');
        try {
            fixture.detectChanges();
            key('Escape');
            expect(mainLabels(root)).toEqual(five);
            expect(five).toHaveLength(5);
            // Pointer / touch: there is no row to press.
            expect(onlineButton()).toBeNull();
            expect(root.textContent).not.toContain('story.hub_menu.online');
            // Keyboard: down two from Bag is Friends, and five downs come round to Bag.
            for (let i = 0; i < 2; i++) key('ArrowDown');
            expect(root.querySelector('.ground-menu > button.menu-item.selected .item-name')?.textContent?.trim())
                .toBe('story.hub_menu.friends');
            for (let i = 0; i < 3; i++) key('ArrowDown');
            expect(root.querySelector('.ground-menu > button.menu-item.selected')?.textContent?.trim()).toBe('story.hub_menu.bag');
            key('Escape');
            expect(menuOpen()).toBe(false);
            // Pad: START, then five downs come round to Bag the same way.
            padPress('hubMenuToggle', 'hubMenuDown', 'hubMenuDown', 'hubMenuDown', 'hubMenuDown', 'hubMenuDown');
            expect(root.querySelector('.ground-menu > button.menu-item.selected')?.textContent?.trim()).toBe('story.hub_menu.bag');
            expect(openDialog).not.toHaveBeenCalled();
            await fixture.whenStable();
        } finally {
            fixture.destroy();
        }
    });

    it('with a server and no world, reads Report a bug and opens it straight away (keyboard, pad, pointer)', async () => {
        const { fixture, root, key, activate, padPress, onlineButton, menuOpen, toOnlineRow, openDialog } =
            onlineHarness({ world: false, online: true });
        try {
            toOnlineRow();
            expect(mainLabels(root)).toEqual(MAIN_LABELS);
            expect(onlineButton()?.textContent?.trim()).toBe('bugReport.menu.label');
            expect(onlineButton()?.classList).toContain('selected');
            // Keyboard: Enter, then Space, each opens the report with the menu shut first.
            activate('Enter');
            expect(openDialog).toHaveBeenCalledTimes(1);
            expect(openDialog).toHaveBeenLastCalledWith(ISSUE_REPORT_DIALOG);
            expect(menuOpen()).toBe(false);
            toOnlineRow();
            activate(' ');
            expect(openDialog).toHaveBeenCalledTimes(2);
            expect(openDialog).toHaveBeenLastCalledWith(ISSUE_REPORT_DIALOG);
            expect(menuOpen()).toBe(false);
            // Pad: START, down two, A.
            padPress('hubMenuToggle', 'hubMenuDown', 'hubMenuDown', 'hubMenuConfirm');
            expect(openDialog).toHaveBeenCalledTimes(3);
            expect(openDialog).toHaveBeenLastCalledWith(ISSUE_REPORT_DIALOG);
            expect(menuOpen()).toBe(false);
            // Pointer / touch.
            key('Escape');
            onlineButton()!.click();
            fixture.detectChanges();
            expect(openDialog).toHaveBeenCalledTimes(4);
            expect(openDialog).toHaveBeenLastCalledWith(ISSUE_REPORT_DIALOG);
            expect(menuOpen()).toBe(false);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
        }
    });

    it('with a world and no server, reads Zosma and opens the roster straight away (keyboard, pad, pointer)', async () => {
        const { fixture, root, key, activate, padPress, onlineButton, menuOpen, toOnlineRow, openDialog } =
            onlineHarness({ world: true, online: false });
        try {
            toOnlineRow();
            expect(mainLabels(root)).toEqual(['story.hub_menu.bag', 'story.hub_menu.team', 'story.zosma.menu',
                'story.hub_menu.friends', 'story.hub_menu.wiki', 'story.hub_menu.settings']);
            expect(onlineButton()?.classList).toContain('selected');
            activate('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(WorldRosterDialogComponent);
            expect(menuOpen()).toBe(false);
            toOnlineRow();
            activate(' ');
            expect(openDialog).toHaveBeenCalledTimes(2);
            expect(openDialog).toHaveBeenLastCalledWith(WorldRosterDialogComponent);
            padPress('hubMenuToggle', 'hubMenuDown', 'hubMenuDown', 'hubMenuConfirm');
            expect(openDialog).toHaveBeenCalledTimes(3);
            expect(openDialog).toHaveBeenLastCalledWith(WorldRosterDialogComponent);
            key('Escape');
            onlineButton()!.click();
            fixture.detectChanges();
            expect(openDialog).toHaveBeenCalledTimes(4);
            expect(openDialog).toHaveBeenLastCalledWith(WorldRosterDialogComponent);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
        }
    });

    it('with a world and a server, is a page of Zosma then Report a bug, by keyboard', async () => {
        const { fixture, root, key, activate, button, onlineButton, title, menuOpen, toOnlineRow, openDialog } =
            onlineHarness({ world: true, online: true });
        try {
            toOnlineRow();
            // The main page does not grow a row for the world or the report.
            expect(mainLabels(root)).toEqual(['story.hub_menu.bag', 'story.hub_menu.team', 'story.hub_menu.online',
                'story.hub_menu.friends', 'story.hub_menu.wiki', 'story.hub_menu.settings']);
            activate('Enter');
            // Opening the page opens nothing else, and the page carries the row's name.
            expect(openDialog).not.toHaveBeenCalled();
            expect(title()).toBe('story.hub_menu.online');
            expect(mainLabels(root)).toEqual(['story.zosma.menu', 'bugReport.menu.label']);
            expect(root.querySelector('[data-testid="hub-menu-bug-report"]')).not.toBeNull();
            expect(button('story.zosma.menu')?.classList).toContain('selected');
            activate('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(WorldRosterDialogComponent);
            expect(menuOpen()).toBe(false);
            // Space opens the page too, and Report a bug on it.
            toOnlineRow();
            activate(' ');
            expect(title()).toBe('story.hub_menu.online');
            key('ArrowDown');
            expect(button('bugReport.menu.label')?.classList).toContain('selected');
            activate(' ');
            expect(openDialog).toHaveBeenCalledTimes(2);
            expect(openDialog).toHaveBeenLastCalledWith(ISSUE_REPORT_DIALOG);
            expect(menuOpen()).toBe(false);
            // Back from the page lands on the main row (PAGE_ORIGIN).
            toOnlineRow();
            activate('Enter');
            key('ArrowDown');
            key('Backspace');
            expect(title()).not.toBe('story.hub_menu.online');
            expect(onlineButton()?.classList).toContain('selected');
            await fixture.whenStable();
        } finally {
            fixture.destroy();
        }
    });

    it('with a world and a server, is a page of Zosma then Report a bug, by pad and by pointer', async () => {
        const { fixture, root, key, padPress, button, onlineButton, title, menuOpen, openDialog } =
            onlineHarness({ world: true, online: true });
        try {
            fixture.detectChanges();
            // Pad: START, down two, A (the page), A on Zosma.
            padPress('hubMenuToggle', 'hubMenuDown', 'hubMenuDown', 'hubMenuConfirm');
            expect(openDialog).not.toHaveBeenCalled();
            expect(title()).toBe('story.hub_menu.online');
            padPress('hubMenuConfirm');
            expect(openDialog).toHaveBeenLastCalledWith(WorldRosterDialogComponent);
            expect(menuOpen()).toBe(false);
            // START, down two, A, down one, A: Report a bug.
            padPress('hubMenuToggle', 'hubMenuDown', 'hubMenuDown', 'hubMenuConfirm', 'hubMenuDown', 'hubMenuConfirm');
            expect(openDialog).toHaveBeenCalledTimes(2);
            expect(openDialog).toHaveBeenLastCalledWith(ISSUE_REPORT_DIALOG);
            expect(menuOpen()).toBe(false);
            // B from the page lands on the main row.
            padPress('hubMenuToggle', 'hubMenuDown', 'hubMenuDown', 'hubMenuConfirm', 'hubMenuDown', 'hubMenuBack');
            expect(title()).not.toBe('story.hub_menu.online');
            expect(onlineButton()?.classList).toContain('selected');
            // Pointer / touch: the main row, then each page row.
            key('Escape');
            key('Escape');
            onlineButton()!.click();
            fixture.detectChanges();
            expect(mainLabels(root)).toEqual(['story.zosma.menu', 'bugReport.menu.label']);
            button('story.zosma.menu')!.click();
            fixture.detectChanges();
            expect(openDialog).toHaveBeenCalledTimes(3);
            expect(openDialog).toHaveBeenLastCalledWith(WorldRosterDialogComponent);
            key('Escape');
            onlineButton()!.click();
            fixture.detectChanges();
            button('bugReport.menu.label')!.click();
            fixture.detectChanges();
            expect(openDialog).toHaveBeenCalledTimes(4);
            expect(openDialog).toHaveBeenLastCalledWith(ISSUE_REPORT_DIALOG);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
        }
    });

    it('is called Zosma & Reports in English, and a keyboard walk reaches every row (owner 2026-12-17)', async () => {
        const { fixture, root, key, activate, openDialog } = onlineHarness({ world: true, online: true, instant: enInstant });
        const selected = () =>
            (root.querySelector('.ground-menu > button.menu-item.selected .item-name') ??
                root.querySelector('.ground-menu > button.menu-item.selected'))?.textContent?.trim();
        try {
            fixture.detectChanges();
            key('Escape');
            const rows = ['Bag', 'Team', 'Zosma & Reports', 'Friends', 'Wiki', 'Settings'];
            expect(mainLabels(root)).toEqual(rows);
            expect(root.textContent).not.toMatch(/Multiplayer|Co-op|Connection/);
            // Down through every row and round to the top again.
            const walked = [selected()];
            for (let i = 1; i <= rows.length; i++) {
                key('ArrowDown');
                walked.push(selected());
            }
            expect(walked).toEqual([...rows, 'Bag']);
            // Into the page: its title and its two rows, each reached by keyboard.
            for (let i = 0; i < 2; i++) key('ArrowDown');
            activate('Enter');
            expect(root.querySelector('.menu-title')?.textContent?.trim()).toBe('Zosma & Reports');
            expect(mainLabels(root)).toEqual(['Zosma', 'Report a bug']);
            expect(selected()).toBe('Zosma');
            key('ArrowDown');
            expect(selected()).toBe('Report a bug');
            key('ArrowDown');
            expect(selected()).toBe('Zosma');
            activate('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(WorldRosterDialogComponent);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
        }
    });

    it('drops Zosma once the beta gate refuses: Report a bug with a server, no row without one', async () => {
        const refused = () => ({ state: 'refused', reason: 'closed' }) as WorldSessionState;
        const withServer = onlineHarness({ world: true, online: true, worldState: refused });
        try {
            withServer.toOnlineRow();
            expect(withServer.onlineButton()?.textContent?.trim()).toBe('bugReport.menu.label');
            withServer.onlineButton()!.click();
            withServer.fixture.detectChanges();
            expect(withServer.openDialog).toHaveBeenLastCalledWith(ISSUE_REPORT_DIALOG);
            await withServer.fixture.whenStable();
        } finally {
            withServer.fixture.destroy();
            TestBed.resetTestingModule();
        }
        const noServer = onlineHarness({ world: true, online: false, worldState: refused });
        try {
            noServer.toOnlineRow();
            expect(noServer.onlineButton()).toBeNull();
            expect(mainLabels(noServer.root)).toHaveLength(5);
            await noServer.fixture.whenStable();
        } finally {
            noServer.fixture.destroy();
        }
    });
});

describe('hub menu — Wiki', () => {
    it('opens the handbook through the same pointer, keyboard and pad row', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const openJournal = vi.fn(async () => undefined);
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), pad, openJournal });
        const root: HTMLElement = fixture.nativeElement;
        fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' })); fixture.detectChanges();
        const wiki = [...root.querySelectorAll<HTMLButtonElement>('button')]
            .find(button => button.textContent?.trim() === 'story.hub_menu.wiki');
        expect(wiki).toBeDefined();
        wiki!.click(); fixture.detectChanges();
        expect(openJournal).toHaveBeenCalledTimes(1);
        expect(root.querySelector('.ground-menu')).toBeNull();
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        key('Escape'); key('ArrowUp'); key('ArrowUp'); key('Enter');
        expect(openJournal).toHaveBeenCalledTimes(2);
        pad.next({ type: 'down', action: 'hubMenuToggle' });
        pad.next({ type: 'down', action: 'hubMenuUp' });
        pad.next({ type: 'down', action: 'hubMenuUp' });
        pad.next({ type: 'down', action: 'hubMenuConfirm' });
        fixture.detectChanges();
        expect(openJournal).toHaveBeenCalledTimes(3);
        expect(root.querySelector('.ground-menu')).toBeNull();
        fixture.destroy();
    });
});


describe('tutorial skip menu row', () => {
    it('offers only the eligible owner action and closes the menu before requesting', async () => {
        const eligible = signal(true), request = vi.fn(async () => undefined);
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), tutorialSkip: { eligible, busy: () => false, request } });
        fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
        await fixture.whenStable(); fixture.detectChanges();
        const row = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button')]
            .find(button => button.textContent?.includes('story.tutorial.skip.label'))!;
        expect(row).toBeDefined(); row.click(); fixture.detectChanges();
        expect(request).toHaveBeenCalledOnce();
        expect((fixture.nativeElement as HTMLElement).querySelector('.ground-menu')).toBeNull();
        eligible.set(false);
        fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
        await fixture.whenStable(); fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('story.tutorial.skip.label');
    });
});

// Hub UI audit 2026-11-06: on a portrait phone the panel was drawn inside the
// 16:9 canvas strip at 23px a row. There it is a sheet in the band under the
// canvas (PmdBandSheetDirective, out in the CDK overlay container), with its
// own Back / Close, since the deck's B is under it. The layout numbers (44px
// rows, 14px text) are measured in a browser; this holds the wiring.
describe('hub menu — the portrait sheet', () => {
    function sheetHarness(portrait: WritableSignal<boolean>) {
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), portrait });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value, cancelable: true }));
            fixture.detectChanges();
        };
        const open = async () => {
            fixture.detectChanges();
            key('Escape');
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(document.querySelector('.ground-menu .menu-title')?.textContent ?? '').not.toContain('Rescue Team');
            });
        };
        const panel = () => document.querySelector<HTMLElement>('.ground-menu');
        const dismiss = () => document.querySelector<HTMLButtonElement>('.sheet-dismiss');
        return { fixture, root, key, open, panel, dismiss };
    }

    it('draws the panel out of the canvas overlay as a sheet, with Close on the main page and Back on a sub-page', async () => {
        const { fixture, root, key, open, panel, dismiss } = sheetHarness(signal(true));
        try {
            await open();
            expect(root.querySelector('.ground-menu'), 'still drawn in the canvas strip').toBeNull();
            expect(panel()?.closest('.cdk-overlay-container .pmd-band-sheet-pane')).not.toBeNull();
            expect(panel()?.classList).toContain('sheet');
            // The backdrop stays over the canvas: a tap there still closes
            expect(root.querySelector('.ground-menu-backdrop')).not.toBeNull();
            // The rows are the same libGameBtn rows, and the cursor still draws
            expect(panel()?.querySelector('.menu-item.selected')?.textContent?.trim()).toBe('story.hub_menu.bag');

            expect(dismiss()?.textContent?.trim()).toBe('story.hub_menu.close');
            expect(dismiss()?.hasAttribute('libgamebtn')).toBe(true);

            // Team by the cursor, then Back by the sheet's own button: it
            // lands on the row that opened the page, like B does
            key('ArrowDown');
            key('Enter');
            expect(panel()?.querySelector('.menu-title')?.textContent?.trim()).toBe('story.hub_menu.team');
            expect(dismiss()?.textContent?.trim()).toBe('story.hub_menu.back');
            dismiss()!.focus();
            dismiss()!.click();
            fixture.detectChanges();
            expect(panel()?.querySelector('.menu-item.selected')?.textContent?.trim()).toBe('story.hub_menu.team');
            // It hands focus back: the cursor is this menu's only "you are here"
            expect(document.activeElement).not.toBe(dismiss());

            // Close shuts the menu and takes the pane with it
            dismiss()!.click();
            fixture.detectChanges();
            expect(panel()).toBeNull();
            expect(document.querySelector('.pmd-band-sheet-pane')).toBeNull();
        } finally {
            fixture.destroy();
        }
        expect(document.querySelector('.pmd-band-sheet-pane'), 'pane left behind by the component').toBeNull();
    });

    it('gives the Bag, and only the Bag, the map above the deck to stand on (owner 2026-12-22)', async () => {
        const { fixture, open, panel, dismiss } = sheetHarness(signal(true));
        try {
            await open();
            expect(panel()?.classList).not.toContain('bag-sheet');
            // The square fills an upright screen; its Bag is the over-map one.
            const menu = fixture.componentInstance as unknown as { menuState: WritableSignal<string> };
            menu.menuState.set('items');
            fixture.detectChanges();
            expect(panel()?.classList).toContain('bag-sheet');
            expect(panel()?.classList).toContain('over-map');
            dismiss()!.click();
            fixture.detectChanges();
            expect(panel()?.classList).toContain('sheet');
            expect(panel()?.classList).not.toContain('bag-sheet');
        } finally {
            fixture.destroy();
        }
    });

    it('keeps the centered panel in place, with no sheet button, on a desktop or a phone on its side', async () => {
        const portrait = signal(false);
        const { fixture, root, open, dismiss } = sheetHarness(portrait);
        try {
            await open();
            expect(root.querySelector('.ground-menu:not(.sheet)')).not.toBeNull();
            expect(dismiss()).toBeNull();
            expect(document.querySelector('.pmd-band-sheet-pane')).toBeNull();

            // Turned upright with the menu open: it moves into the band, on
            // the same page
            portrait.set(true);
            fixture.detectChanges();
            expect(root.querySelector('.ground-menu')).toBeNull();
            expect(document.querySelector('.pmd-band-sheet-pane .ground-menu.sheet')).not.toBeNull();
            portrait.set(false);
            fixture.detectChanges();
            expect(root.querySelector('.ground-menu:not(.sheet)')).not.toBeNull();
            expect(document.querySelector('.pmd-band-sheet-pane')).toBeNull();
        } finally {
            fixture.destroy();
        }
    });
});

/**
 * Friends (owner 2026-12-02): a main-page row that opens the friends list
 * (here with no own card to offer, so the row is the list itself; the page
 * with Your card is the describe above),
 * with a red count of requests waiting on it, and the same count on the HUD
 * dock while the menu is shut. Listed signed out too, saying an account is
 * needed. The count stays fresh through `FriendsService.watch` (a slow
 * poll), armed only for a signed-in player in a town scene.
 */
describe('hub menu — Friends', () => {
    const friendsRow = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid="hub-menu-friends"]');
    const dockButton = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid="hub-dock-friends"]');

    it('opens the friends list by keyboard, by pad and by pointer', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const openDialog = vi.fn();
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), pad, openDialog, signedIn: signal(true) });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        try {
            fixture.detectChanges();
            key('Escape');
            for (let i = 0; i < 3; i++) key('ArrowDown');
            expect(friendsRow(root)?.classList).toContain('selected');
            key('Enter');
            expect(openDialog).toHaveBeenLastCalledWith(FRIENDS_DIALOG);
            expect(root.querySelector('.ground-menu')).toBeNull();

            pad.next({ type: 'down', action: 'hubMenuToggle' });
            for (let i = 0; i < 3; i++) pad.next({ type: 'down', action: 'hubMenuDown' });
            fixture.detectChanges();
            expect(friendsRow(root)?.classList).toContain('selected');
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            fixture.detectChanges();
            expect(openDialog).toHaveBeenCalledTimes(2);

            key('Escape');
            friendsRow(root)!.click();
            fixture.detectChanges();
            expect(openDialog).toHaveBeenCalledTimes(3);
            expect(openDialog).toHaveBeenLastCalledWith(FRIENDS_DIALOG);
            expect(root.querySelector('.ground-menu')).toBeNull();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('carries the waiting count as text, says it in its name, and re-reads the lists on open', async () => {
        const pending = signal(2);
        const refreshIfStale = vi.fn(async () => undefined);
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            signedIn: signal(true),
            friends: { pendingCount: pending, refreshIfStale },
            instant: enInstant,
        });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.detectChanges();
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
            expect(refreshIfStale).toHaveBeenCalledOnce();
            const row = friendsRow(root)!;
            expect(row.querySelector('.lib-game-count')?.textContent?.trim()).toBe('2');
            expect(row.querySelector('lib-game-count')?.getAttribute('aria-hidden')).toBe('true');
            expect(row.getAttribute('aria-label')).toBe('Friends, 2 requests waiting');

            pending.set(1);
            fixture.detectChanges();
            expect(row.getAttribute('aria-label')).toBe('Friends, 1 request waiting');

            // None waiting: no badge, and the name is the row's own.
            pending.set(0);
            fixture.detectChanges();
            expect(row.querySelector('.lib-game-count')).toBeNull();
            expect(row.getAttribute('aria-label')).toBe('Friends');
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('is listed signed out, saying an account is needed, with no count and no poll', async () => {
        const openDialog = vi.fn();
        const watch = vi.fn(() => vi.fn());
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            openDialog,
            signedIn: signal(false),
            friends: { pendingCount: () => 3, watch },
            instant: enInstant,
        });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.detectChanges();
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
            const row = friendsRow(root)!;
            expect(row.disabled).toBe(false);
            expect(row.querySelector('.friends-account')?.textContent?.trim()).toBe('Account needed');
            expect(row.getAttribute('aria-label')).toBe('Friends, needs an account');
            expect(row.querySelector('.lib-game-count')).toBeNull();
            expect(dockButton(root)).toBeNull();
            expect(watch).not.toHaveBeenCalled();
            // It still opens the list, whose signed-out face offers Sign in.
            row.click();
            expect(openDialog).toHaveBeenLastCalledWith(FRIENDS_DIALOG);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('polls only while a signed-in player is in a town scene, and stops on leaving it', async () => {
        const stop = vi.fn();
        const watch = vi.fn(() => stop);
        const scene = sceneStream(Scenes.HubWorld);
        const signedIn = signal(true);
        const fixture = harness({ scene, signedIn, friends: { watch } });
        try {
            fixture.detectChanges();
            TestBed.tick();
            expect(watch).toHaveBeenCalledOnce();
            scene.set({ scene: { key: Scenes.Dungeon } });
            TestBed.tick();
            expect(stop).toHaveBeenCalledOnce();
            scene.set({ scene: { key: Scenes.Plot } });
            TestBed.tick();
            expect(watch).toHaveBeenCalledTimes(2);
            signedIn.set(false);
            TestBed.tick();
            expect(stop).toHaveBeenCalledTimes(2);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('publishes the count for the touch deck\'s START, and 0 off the town', async () => {
        const setFriendRequests = vi.fn();
        const scene = sceneStream(Scenes.HubWorld);
        const fixture = harness({
            scene,
            signedIn: signal(true),
            friends: { pendingCount: () => 2 },
            hubMenu: { setFriendRequests },
        });
        try {
            fixture.detectChanges();
            TestBed.tick();
            expect(setFriendRequests).toHaveBeenLastCalledWith(2);
            scene.set({ scene: { key: Scenes.Dungeon } });
            TestBed.tick();
            expect(setFriendRequests).toHaveBeenLastCalledWith(0);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('shows a dock button while requests wait and the menu is shut, which opens the list', async () => {
        const openDialog = vi.fn();
        const pending = signal(2);
        const cutscene = signal(false);
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            openDialog,
            signedIn: signal(true),
            friends: { pendingCount: pending },
            hubMenu: { cutscene },
            instant: enInstant,
        });
        const root = fixture.nativeElement as HTMLElement;
        try {
            fixture.detectChanges();
            // The dock renders its items elsewhere; here the template stays
            // in place, so the test reads it through the dock's registry.
            const dock = TestBed.inject(HudDockService);
            const render = () => {
                fixture.detectChanges();
                const host = document.createElement('div');
                for (const item of dock.endItems()) {
                    const view = item.template.createEmbeddedView({});
                    view.detectChanges();
                    host.append(...view.rootNodes);
                }
                return host;
            };
            let host = render();
            const button = dockButton(host)!;
            expect(button).not.toBeNull();
            expect(button.getAttribute('aria-label')).toBe('Friends, 2 requests waiting');
            expect(button.querySelector('.lib-game-count')?.textContent?.trim()).toBe('2');
            button.click();
            expect(openDialog).toHaveBeenLastCalledWith(FRIENDS_DIALOG);

            // The open menu shows the row instead, and a cutscene hides it.
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            host = render();
            expect(dockButton(host)).toBeNull();
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            cutscene.set(true);
            host = render();
            expect(dockButton(host)).toBeNull();
            cutscene.set(false);
            pending.set(0);
            host = render();
            expect(dockButton(host)).toBeNull();
            expect(root.querySelector('[data-testid="hub-dock-friends"]')).toBeNull();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

describe('the Moves page: a rank chip and exp bar on every rankable move (doc 87 §7)', () => {
    async function openMoves(leader?: Partial<Pick<PmdRosterEntry, 'species' | 'heldItem' | 'moves' | 'moveLinks' | 'pp'>>) {
        const pad = new Subject<{ type: string; action: string }>();
        const useMove = vi.fn();
        const fixture = harness({
            pad,
            leader,
            scene: sceneStream(Scenes.HubWorld),
            hubMenu: { onUseMove: useMove },
            instant: enInstant,
            moveRanks: { tackle: 32, ember: 250, growl: 99 },
        });
        const root = fixture.nativeElement as HTMLElement;
        fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
        await fixture.whenStable();
        fixture.detectChanges();
        [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Team')!.click();
        fixture.detectChanges();
        const movesRow = () => root.querySelector<HTMLButtonElement>('[data-testid="hub-menu-moves"]');
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(movesRow()?.disabled).toBe(false);
        });
        movesRow()!.click();
        fixture.detectChanges();
        const row = (name: string) =>
            [...root.querySelectorAll<HTMLButtonElement>('.item-entry')].find(
                b => b.querySelector('app-move-row .name')?.textContent?.trim() === name,
            )!;
        /** The move box's rank line (doc 85 §3), which took the info line's place. */
        const rankLine = () => root.querySelector('app-move-box.menu-info.move-box .rank')?.textContent?.trim() ?? '';
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        return { fixture, root, row, rankLine, key, pad, useMove };
    }

    it('draws the chip and bar from the profile\'s points, and puts the words in the button\'s name', async () => {
        const { row } = await openMoves();
        const tackle = row('Tackle').querySelector('app-move-rank-meter')!;
        expect(tackle.querySelector('.chip')!.textContent!.trim()).toBe('R2');
        expect((tackle.querySelector('.fill') as HTMLElement).style.width).toBe('48.6%');
        // The button's own name ends in the rank in words.
        expect(row('Tackle').getAttribute('aria-label')).toMatch(/^Tackle, .*, Rank 2 of 5, 32 of 50 points$/);
        expect(tackle.querySelector('[role="meter"]')).toBeNull();
        const ember = row('Ember').querySelector('app-move-rank-meter')!;
        expect(ember.querySelector('.max-word')!.textContent!.trim()).toBe('Max');
        // A move the team never used is rank 1, an empty bar.
        const quick = row('Quick Attack').querySelector('app-move-rank-meter')!;
        expect(quick.querySelector('.chip')!.textContent!.trim()).toBe('R1');
        expect((quick.querySelector('.fill') as HTMLElement).style.width).toBe('0%');
    });

    it('gives a move that does not rank no chip and no bar, and its detail says so', async () => {
        const { rankLine, row, fixture } = await openMoves();
        expect(row('Growl').querySelector('app-move-rank-meter:not(.blank)')).toBeNull();
        // A mouse the player moves: from somewhere else, onto the row.
        document.dispatchEvent(new PointerEvent('pointermove', { clientX: 5, clientY: 5 }));
        row('Growl').dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', clientX: 40, clientY: 90 }));
        fixture.detectChanges();
        expect(rankLine()).toBe("Doesn't rank");
    });

    it('lists the rank and each bonus in the move box', async () => {
        const { rankLine } = await openMoves();
        // The cursor starts on Tackle.
        expect(rankLine()).toBe('Rank 2 (32 / 50): Power 41 (+1), PP 30');
    });

    it('shows the cursor row’s move in the move box, following a key and a pad step (doc 85 §3)', async () => {
        const { root, key, pad, fixture } = await openMoves();
        const box = () => root.querySelector<HTMLElement>('app-move-box.menu-info.move-box')!;
        const active = () => root.querySelector<HTMLButtonElement>('.item-entry.selected')!;
        const described = () => [...root.querySelectorAll<HTMLElement>('.item-entry[aria-describedby]')];
        try {
            // No info line beside it: the box is the Moves page's one slot.
            expect(root.querySelector('.ground-menu > .menu-info:not(.move-box)')).toBeNull();
            expect(box().getAttribute('data-move')).toBe('Tackle');
            // Town has no PP: the move's own max, labeled.
            expect(box().querySelector('[data-stat="pp"] .label')!.textContent!.trim()).toBe('PP');
            expect(box().querySelector('[data-stat="pp"] .value')!.textContent!.trim()).toBe(String(moveDetails('Tackle').maxPp));
            expect(described()).toEqual([active()]);
            expect(active().getAttribute('aria-describedby')).toBe(box().id);
            const first = active().querySelector('app-move-row .name')!.textContent!.trim();
            key('ArrowDown');
            const second = active().querySelector('app-move-row .name')!.textContent!.trim();
            expect(second).not.toBe(first);
            expect(box().getAttribute('data-move')).toBe(second);
            expect(described()).toEqual([active()]);
            pad.next({ type: 'down', action: 'hubMenuUp' });
            fixture.detectChanges();
            expect(box().getAttribute('data-move')).toBe(first);
            expect(described()).toEqual([active()]);
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    describe('each move as app-move-row (doc 85 §3)', () => {
        const text = (row: Element, selector: string) => row.querySelector(selector)?.textContent?.trim() ?? '';
        const names = (root: HTMLElement) =>
            [...root.querySelectorAll('.item-entry')].map(b => b.getAttribute('aria-label'));
        const brackets = (root: HTMLElement) =>
            [...root.querySelectorAll('.item-entry')].map(b => text(b, '.link-mark'));

        it('draws the type badge, category, power and full PP of every move, and says them', async () => {
            const { root, row } = await openMoves();
            expect(root.querySelectorAll('.item-entry app-move-row')).toHaveLength(MOVES.length);
            for (const move of MOVES) {
                const facts = moveDetails(move);
                const drawn = row(move).querySelector('app-move-row')!;
                expect(drawn.getAttribute('data-type')).toBe(facts.type);
                expect(drawn.querySelector('app-type-icon')).not.toBeNull();
                expect(drawn.querySelector('app-move-category-icon')!.getAttribute('data-category')).toBe(facts.category);
                expect(text(drawn, '.power')).toBe(facts.category === 'Status' ? '—' : String(facts.basePower));
                expect(text(drawn, '.pp')).toBe(`${facts.maxPp}/${facts.maxPp}`);
                expect(text(drawn, '.state')).toBe('');
            }
            const ember = moveDetails('Ember');
            expect(row('Ember').getAttribute('aria-label')).toBe(
                `Ember, Fire, Special, power ${ember.basePower}, ${ember.maxPp} of ${ember.maxPp} PP, Rank 5 of 5, Max`,
            );
            // Growl is a Status move that does not rank: no power, no rank.
            const growl = moveDetails('Growl').maxPp;
            expect(row('Growl').getAttribute('aria-label')).toBe(`Growl, Normal, Status, ${growl} of ${growl} PP`);
        });

        it.each(FORME_MOVES)('$move is $type for a leader in $forme: the badge, the name and the box', async c => {
            const shown = async (heldItem: string | null) => {
                const { root, row } = await openMoves({ species: c.species, heldItem, moves: [c.move, 'Growl'] });
                return [
                    row(c.move).querySelector('app-type-icon')!.getAttribute('data-type'),
                    row(c.move).getAttribute('aria-label')!.split(', ')[1],
                    text(root, 'app-move-box app-type-chip'),
                ];
            };
            expect(await shown(c.itemId)).toEqual([c.type, c.type, c.type]);
            TestBed.resetTestingModule();
            expect(await shown(null)).toEqual([c.plain, c.plain, c.plain]);
        });

        it("reads the leader's saved PP, says No PP at zero, and stops at the move's own max", async () => {
            const max = (move: string) => moveDetails(move).maxPp;
            // Ember's is over its own max, as a rank's bonus leaves it; the
            // last slot has none saved, which is full.
            const { row } = await openMoves({ pp: [3, 0, max('Ember') + 2] });
            expect(text(row('Tackle'), '.pp')).toBe(`3/${max('Tackle')}`);
            expect(text(row('Growl'), '.pp')).toBe(`0/${max('Growl')}`);
            expect(text(row('Growl'), '.state')).toBe('No PP');
            expect(row('Growl').getAttribute('aria-label')).toContain(`0 of ${max('Growl')} PP, No PP`);
            expect(text(row('Ember'), '.pp')).toBe(`${max('Ember')}/${max('Ember')}`);
            expect(text(row('Quick Attack'), '.pp')).toBe(`${max('Quick Attack')}/${max('Quick Attack')}`);
        });

        it('brackets a linked pair outside the row, and says the link in both names', async () => {
            const { root, row } = await openMoves({ moveLinks: [false, true, false] });
            expect(brackets(root)).toEqual(['', '┌', '└', '']);
            expect(root.querySelector('app-move-row .link-mark')).toBeNull();
            expect(row('Growl').querySelector('.link-mark')!.getAttribute('aria-hidden')).toBe('true');
            expect(names(root).map(name => /linked to the [a-z ]+/.exec(name!)?.[0] ?? '')).toEqual([
                '', 'linked to the next move', 'linked to the move before', '',
            ]);
        });

        it('draws a middle for a chain of three, and no bracket with nothing linked', async () => {
            const linked = await openMoves({ moveLinks: [true, true, false] });
            expect(brackets(linked.root)).toEqual(['┌', '├', '└', '']);
            linked.fixture.destroy();
            TestBed.resetTestingModule();

            const { root } = await openMoves();
            expect(root.querySelector('.link-mark')).toBeNull();
            expect(names(root).join()).not.toContain('linked');
        });

        it('ignores a link flag past the last move (a save older than its moveset)', async () => {
            const { root } = await openMoves({ moves: ['Tackle', 'Ember'], moveLinks: [false, true, true] });
            expect(root.querySelectorAll('.item-entry')).toHaveLength(2);
            expect(root.querySelector('.link-mark')).toBeNull();
        });

        it('walks the rows by arrow keys and by pad, clamped at both ends', async () => {
            const { root, key, pad, fixture } = await openMoves({ moveLinks: [true] });
            const at = () => text(root.querySelector('.item-entry.selected')!, 'app-move-row .name');
            const press = (action: string) => {
                pad.next({ type: 'down', action });
                fixture.detectChanges();
            };
            key('ArrowUp');
            expect(at()).toBe('Tackle');
            key('ArrowDown');
            expect(at()).toBe('Growl');
            press('hubMenuDown');
            press('hubMenuDown');
            expect(at()).toBe('Quick Attack');
            press('hubMenuDown');
            expect(at()).toBe('Quick Attack');
            press('hubMenuUp');
            key('ArrowUp');
            expect(at()).toBe('Growl');
        });

        it('uses the cursor row on Enter, on Space at its keyup, and on A, a dry or linked move too', async () => {
            for (const how of ['Enter', ' ', 'pad'] as const) {
                const { root, key, pad, fixture, useMove } = await openMoves({ moveLinks: [true], pp: [5, 0, 5, 5] });
                key('ArrowDown');
                if (how === 'pad') {
                    pad.next({ type: 'down', action: 'hubMenuConfirm' });
                } else {
                    key(how);
                    if (how === ' ') {
                        expect(useMove).not.toHaveBeenCalled();
                        fixture.componentInstance.onGlobalKeyup(new KeyboardEvent('keyup', { key: ' ' }));
                    }
                }
                fixture.detectChanges();
                expect(useMove).toHaveBeenCalledExactlyOnceWith('Growl');
                expect(root.querySelector('.ground-menu')).toBeNull();
                fixture.destroy();
                TestBed.resetTestingModule();
            }
        });
    });
});

/**
 * Fast travel (`town-travel.ts`): a Travel row after Team on a town map that
 * can travel right now, opening a page of the open stops. The stop the
 * player stands at says so and cannot be picked; a pick closes the menu
 * first and hands the stop to the map.
 */
describe('hub menu — Travel', () => {
    /** Every stop open, as a save past the camp and the café has them. */
    const allOpen = async (sceneKey: string | undefined): Promise<readonly TownTravelRow[]> =>
        TOWN_TRAVEL_STOPS.map(stop => ({ stop, here: isTravelStopHere(stop, sceneKey) }));
    const travelRow = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid="hub-menu-travel"]');
    const stopRow = (root: HTMLElement, id: string) => root.querySelector<HTMLButtonElement>(`[data-testid="hub-menu-travel-${id}"]`);

    it('has no Travel row where the map cannot travel, and one after Team where it can', async () => {
        const none = harness({ scene: sceneStream(Scenes.HubWorld) });
        try {
            none.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            none.detectChanges();
            expect(travelRow(none.nativeElement)).toBeNull();
            expect(mainLabels(none.nativeElement)).toEqual(MAIN_LABELS);
        } finally {
            none.destroy();
            TestBed.resetTestingModule();
        }
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), hubMenu: { canTravel: () => true }, travelRows: allOpen });
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            fixture.detectChanges();
            expect(mainLabels(fixture.nativeElement)).toEqual([
                'story.hub_menu.bag', 'story.hub_menu.team', 'story.hub_menu.travel', ...MAIN_LABELS.slice(2),
            ]);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    it('lists the open stops with the one here marked and unpickable, and travels by keyboard, pad and pointer', async () => {
        const pad = new Subject<{ type: string; action: string }>();
        const travel = vi.fn(() => true);
        const setOpen = vi.fn();
        const fixture = harness({
            scene: sceneStream(Scenes.DistrictNorth), pad,
            hubMenu: { canTravel: () => true, travel, setOpen },
            travelRows: allOpen,
        });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        const openPage = async () => {
            key('Escape');
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(travelRow(root)).not.toBeNull();
            });
            key('ArrowDown');
            key('ArrowDown');
            expect(travelRow(root)?.classList).toContain('selected');
            key('Enter');
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(stopRow(root, 'square')).not.toBeNull();
            });
        };
        try {
            await openPage();
            expect(root.querySelector('.menu-title')?.textContent?.trim()).toBe('story.hub_menu.travel');
            expect(mainLabels(root)).toEqual(TOWN_TRAVEL_STOPS.map(stop => `story.hub_menu.travel_stop.${stop.id}.name`));
            // The Guild Grounds is where we stand: marked, and not pickable.
            expect(stopRow(root, 'grounds')?.disabled).toBe(true);
            expect(stopRow(root, 'grounds')?.textContent).toContain('story.hub_menu.travel_here');
            expect(stopRow(root, 'cafe')?.disabled).toBe(false);
            // The cursor starts on the first stop we are not at, and the info line says what is there.
            expect(stopRow(root, 'square')?.classList).toContain('selected');
            expect(root.querySelector('.menu-info')?.textContent?.trim()).toBe('story.hub_menu.travel_stop.square.detail');
            // Enter on the stop here does nothing; Down to the hall, Enter goes.
            key('ArrowDown');
            key('ArrowDown');
            expect(stopRow(root, 'grounds')?.classList).toContain('selected');
            key('Enter');
            expect(travel).not.toHaveBeenCalled();
            key('ArrowDown');
            expect(root.querySelector('.menu-info')?.textContent?.trim()).toBe('story.hub_menu.travel_stop.guild.detail');
            key('Enter');
            expect(travel).toHaveBeenLastCalledWith('guild');
            expect(setOpen).toHaveBeenLastCalledWith(false);
            expect(root.querySelector('.ground-menu')).toBeNull();

            // Back from the page lands on the Travel row.
            await openPage();
            key('Backspace');
            expect(travelRow(root)?.classList).toContain('selected');
            key('Escape');

            // Pad: START, down two, A, down to the café (past the square, camp, grounds and hall), A.
            pad.next({ type: 'down', action: 'hubMenuToggle' });
            pad.next({ type: 'down', action: 'hubMenuDown' });
            pad.next({ type: 'down', action: 'hubMenuDown' });
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            fixture.detectChanges();
            for (let i = 0; i < 4; i++) pad.next({ type: 'down', action: 'hubMenuDown' });
            pad.next({ type: 'down', action: 'hubMenuConfirm' });
            expect(travel).toHaveBeenLastCalledWith('cafe');

            // Pointer: the Travel row, then the Landing.
            key('Escape');
            travelRow(root)!.click();
            fixture.detectChanges();
            stopRow(root, 'landing')!.click();
            expect(travel).toHaveBeenLastCalledWith('landing');
            expect(travel).toHaveBeenCalledTimes(3);
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });

    /**
     * Room population (doc 50 §15, #6462): in Zosma each stop that is a room
     * shows "N here", the hall and the camp none; outside Zosma nothing. The
     * count is part of the row's accessible name, and it follows the roster
     * while the page is open.
     */
    it('shows each room stop\'s population in Zosma, live, and none outside it', async () => {
        const state = signal<WorldSessionState>({ state: 'in' });
        const roster = signal<readonly WorldRosterEntry[]>([
            { id: 'self', alias: 'Me', room: 'north' },
            { id: 'b', alias: 'B', room: 'hub' },
            { id: 'c', alias: 'C', room: 'hub' },
            { id: 'd', alias: 'D', room: 'restaurant' },
            { id: 'e', alias: 'E', room: null, away: 'tiny-woods' },
        ]);
        const fixture = harness({
            scene: sceneStream(Scenes.DistrictNorth),
            hubMenu: { canTravel: () => true },
            travelRows: allOpen,
            worldState: state,
            worldRoster: roster,
            instant: (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key),
        });
        const root = fixture.nativeElement as HTMLElement;
        const population = (id: string) =>
            root.querySelector(`[data-testid="hub-menu-travel-population-${id}"]`)?.textContent?.trim() ?? null;
        const here = (count: number) =>
            `story.hub_menu.travel_population.${count === 1 ? 'one' : 'other'}:${JSON.stringify({ count })}`;
        try {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(travelRow(root)).not.toBeNull();
            });
            travelRow(root)!.click();
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(stopRow(root, 'square')).not.toBeNull();
            });
            // The mapped rows: the square (hub), the Grounds (north, ourselves
            // counted), the café (restaurant) and the Landing (south, empty).
            expect(population('square')).toBe(here(2));
            expect(population('grounds')).toBe(here(1));
            expect(population('cafe')).toBe(here(1));
            expect(population('landing')).toBe(here(0));
            // The hall and the camp are in no room.
            expect(population('guild')).toBeNull();
            expect(population('camp')).toBeNull();
            // Inside the button, so it is part of the row's name, beside You are here.
            expect(stopRow(root, 'grounds')?.textContent).toContain('story.hub_menu.travel_here');
            expect(stopRow(root, 'grounds')?.textContent).toContain(here(1));

            // A roster delta moves the open page.
            roster.update(entries => [...entries, { id: 'f', alias: 'F', room: 'south' }, { id: 'g', alias: 'G', room: 'hub' }]);
            fixture.detectChanges();
            expect(population('landing')).toBe(here(1));
            expect(population('square')).toBe(here(3));

            // Out of Zosma: no counts anywhere.
            state.set({ state: 'off' });
            fixture.detectChanges();
            expect(stopRow(root, 'square')).not.toBeNull();
            expect(root.querySelector('[data-testid^="hub-menu-travel-population-"]')).toBeNull();
            await fixture.whenStable();
        } finally {
            fixture.destroy();
            TestBed.resetTestingModule();
        }
    });
});

/**
 * An exclusive item's Bag row (doc 88 §6, EX-1f): a "works from the bag"
 * marker in glyph AND word, the word in the row's accessible name, and an
 * Info line naming who on the saved team it helps, by the bag hook's test.
 * The party is `PARTY`: Bulbasaur leads, Charmander follows.
 */
describe('hub menu — exclusive items in the Bag', () => {
    async function openBag(bag: { itemId: string; qty: number }[], itemBindings?: EggItemBinding[]) {
        const fixture = harness({ scene: sceneStream(Scenes.HubWorld), bag, instant: enInstant, itemBindings });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        key('Escape');
        await fixture.whenStable();
        const bagRow = () =>
            [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Bag')!;
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(bagRow().disabled).toBe(false);
        });
        bagRow().click();
        fixture.detectChanges();
        const rows = () => [...root.querySelectorAll<HTMLElement>('.item-entry')];
        // The item box's Helps line, then its description: what the info
        // line used to say, in that order (doc 85 §4 put the box in its place).
        const boxLine = (part: string) => root.querySelector(`app-item-box .${part}`)?.textContent?.trim() ?? '';
        const info = () => [boxLine('helps'), boxLine('desc')].filter(Boolean).join(' ');
        const who = () => root.querySelector('app-item-box .who')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
        return { fixture, root, key, rows, info, who };
    }

    afterEach(() => TestBed.resetTestingModule());

    it('marks an exclusive row with the glyph and the word, and only that row', async () => {
        const view = await openBag([{ itemId: 'oran-berry', qty: 1 }, { itemId: 'grass_silk', qty: 1 }]);
        const [berry, silk] = view.rows();
        expect(berry.querySelector('app-bag-row .mark.exclusive')).toBeNull();
        const mark = silk.querySelector('app-bag-row .mark.exclusive')!;
        expect(mark.textContent).toContain('🎒');
        expect(mark.textContent).toContain('Works from bag');
        // The glyph stays out of the accessible name; the word is in it.
        expect(mark.querySelector('[aria-hidden="true"]')!.textContent).toBe('🎒');
        expect(silk.getAttribute('aria-label')).toBe('Grass Silk, 1, Works from bag');
        expect(berry.getAttribute('aria-label')).not.toMatch(/works from bag/i);
        view.fixture.destroy();
    });

    it('names who on the team it helps, first, before the item text', async () => {
        const view = await openBag([
            { itemId: 'grass_silk', qty: 1 },
            { itemId: 'red_silk', qty: 1 },
            { itemId: 'blue_silk', qty: 1 },
        ]);
        expect(view.info().startsWith('Helps: Bulbasaur. ')).toBe(true);
        // Then who can use it (owner 2026-12-22).
        expect(view.who()).toBe('Any Grass-type Pokémon can use it.');
        view.key('ArrowDown');
        expect(view.info().startsWith('Helps: Charmander. ')).toBe(true);
        view.key('ArrowDown');
        expect(view.info().startsWith('Helps nobody on this team. ')).toBe(true);
        view.fixture.destroy();
    });

    it("helps with an egg item only the Pokémon it hatched with", async () => {
        // Bulbasaur's own egg item would be bound to its roster id; a Yellow
        // Jewel is Elekid's, and nobody on this team hatched with one.
        const unbound = await openBag([{ itemId: 'yellow_jewel', qty: 1 }]);
        expect(unbound.info().startsWith('Helps nobody on this team. ')).toBe(true);
        unbound.fixture.destroy();
        TestBed.resetTestingModule();

        // Bound to a team member whose species it is not for: still nobody.
        const wrongSpecies = await openBag([{ itemId: 'yellow_jewel', qty: 1 }], [
            { itemId: 'yellow_jewel', rosterId: 'lead' },
        ]);
        expect(wrongSpecies.info().startsWith('Helps nobody on this team. ')).toBe(true);
        wrongSpecies.fixture.destroy();
    });
});

describe('hub menu — the Bag lists what the team is holding (owner 2026-12-24)', () => {
    /** A save the fake take moves the item in, as `HeldItemService` does over the real one. */
    function setup(options: {
        bag?: { itemId: string; qty: number }[];
        mate?: { heldItem?: string; heldItemSticky?: boolean; nickname?: string };
        refuse?: 'no-room' | 'stuck';
    } = {}) {
        const state = { bag: options.bag ?? [{ itemId: 'oran_berry', qty: 3 }], held: options.mate?.heldItem ?? null as string | null };
        const mate = () => ({ ...PARTY[1], ...options.mate, heldItem: state.held });
        const take = vi.fn(async (_id: string): Promise<HeldItemOutcome> => {
            const itemId = state.held!;
            if (options.refuse) return { kind: 'refused', reason: options.refuse, name: 'Charmander', held: itemId };
            state.bag = [...state.bag, { itemId, qty: 1 }];
            state.held = null;
            return { kind: 'took', name: 'Charmander', itemId };
        });
        const pad = new Subject<{ type: string; action: string }>();
        const openDialog = vi.fn();
        const fixture = harness({
            scene: sceneStream(Scenes.HubWorld),
            pad,
            openDialog,
            instant: enInstant,
            extra: [
                { provide: SaveService, useValue: {
                    getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                    getBag: async () => state.bag,
                    getParty: async () => [PARTY[0], mate()],
                } },
                { provide: HeldItemService, useValue: { take, isStuck: (m: { heldItem?: string; heldItemSticky?: boolean }) => !!m.heldItem && m.heldItemSticky === true } },
                { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
            ],
        });
        const root = fixture.nativeElement as HTMLElement;
        const key = (value: string) => {
            fixture.componentInstance.onGlobalKeydown(new KeyboardEvent('keydown', { key: value }));
            fixture.detectChanges();
        };
        const bagButton = () =>
            [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Bag')!;
        return {
            fixture, root, key, pad, take, openDialog, bagButton,
            labels: () => [...root.querySelectorAll('.menu-scroll .item-entry')].map(row => row.getAttribute('aria-label')),
            selected: () => root.querySelector('.menu-scroll .item-entry.selected')?.getAttribute('aria-label'),
            box: (part: string) => root.querySelector(`app-item-box .${part}`)?.textContent?.trim(),
            open: async () => {
                key('Escape');
                await vi.waitFor(() => {
                    fixture.detectChanges();
                    expect(bagButton().disabled).toBe(false);
                });
                bagButton().click();
                fixture.detectChanges();
            },
        };
    }

    afterEach(() => TestBed.resetTestingModule());

    it('before the stacks, with the holder named, the cursor on the first row, and says what a press does', async () => {
        const view = setup({ mate: { heldItem: 'power_band', nickname: 'Ember' } });
        await view.open();
        expect(view.labels()).toEqual(['Power Band, Held by Ember', `Oran Berry, 3, ${ORAN_STACK} a stack`]);
        expect(view.root.querySelector('app-bag-holder .words')?.textContent).toBe('Held by Ember');
        expect(view.selected()).toBe('Power Band, Held by Ember');
        expect(view.box('town')).toBe('Tap, Enter or Ⓐ to take it back into the bag.');
    });

    it('a press takes it into the bag, and the cursor follows it so the next press gives it on', async () => {
        const view = setup({ bag: [{ itemId: 'apple_red', qty: 1 }, { itemId: 'oran_berry', qty: 3 }], mate: { heldItem: 'power_band' } });
        await view.open();
        view.pad.next({ type: 'down', action: 'hubMenuConfirm' });
        await vi.waitFor(() => {
            view.fixture.detectChanges();
            expect(view.box('notice')).toBe('Took the Power Band back.');
        });
        expect(view.take).toHaveBeenCalledExactlyOnceWith('mate');
        expect(view.selected()).toContain('Power Band, 1');
        expect(view.labels()).toHaveLength(3);
        expect(view.root.querySelector('[role="status"]')?.textContent).toBe('Took the Power Band back.');
        // The line goes when the cursor does.
        view.key('ArrowUp');
        view.key('ArrowDown');
        expect(view.box('notice')).toBeUndefined();
        view.key('Enter');
        expect(view.openDialog).toHaveBeenCalledWith(TownItemUseDialogComponent, expect.objectContaining({ data: { itemId: 'power_band', source: 'bag' } }));
    });

    it('a mouse at rest over the rebuilt list does not pull the cursor off it; a moved one does', async () => {
        const view = setup({ mate: { heldItem: 'power_band' } });
        await view.open();
        const at = (index: number) => view.root.querySelectorAll<HTMLElement>('.menu-scroll .item-entry')[index];
        document.dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: 90.6 }));
        at(0).click();
        await vi.waitFor(() => {
            view.fixture.detectChanges();
            expect(view.box('notice')).toBe('Took the Power Band back.');
        });
        const enter = (clientY: number) => {
            at(0).dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', clientX: 40, clientY }));
            view.fixture.detectChanges();
        };
        enter(90.6);
        expect(view.selected()).toContain('Power Band');
        enter(60);
        expect(view.selected()).toContain('Oran Berry');
    });

    it('a full bag keeps it on and says why', async () => {
        const view = setup({ mate: { heldItem: 'power_band' }, refuse: 'no-room' });
        await view.open();
        view.key('Enter');
        await vi.waitFor(() => {
            view.fixture.detectChanges();
            expect(view.box('notice')).toBe('Your bag has no free slot for the Power Band. Make room first.');
        });
        expect(view.selected()).toBe('Power Band, Held by Charmander');
        // The Escape that dismissed the make-room panel leaves the Bag up.
        const answered = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
        answered.preventDefault();
        view.fixture.componentInstance.onGlobalKeydown(answered);
        view.fixture.detectChanges();
        expect(view.box('notice')).toContain('no free slot');
    });

    it('a stuck one is marked, and the box says why before any press', async () => {
        const view = setup({ mate: { heldItem: 'power_band', heldItemSticky: true }, refuse: 'stuck' });
        await view.open();
        expect(view.labels()[0]).toBe('Power Band, Held by Charmander, Stuck');
        expect(view.box('notice')).toContain('stuck to Charmander');
        expect(view.box('town')).toBeUndefined();
    });

    it('Sort leaves the held items first, and the cursor on the item it was on', async () => {
        const view = setup({
            bag: [{ itemId: 'reviver_seed', qty: 1 }, { itemId: 'oran_berry', qty: 3 }],
            mate: { heldItem: 'power_band' },
        });
        await view.open();
        view.key('ArrowDown');
        expect(view.selected()).toBe('Reviver Seed, 1, 10 a stack');
        view.key('s');
        expect(view.labels()).toEqual(['Power Band, Held by Charmander', `Oran Berry, 3, ${ORAN_STACK} a stack`, 'Reviver Seed, 1, 10 a stack']);
        expect(view.selected()).toBe('Reviver Seed, 1, 10 a stack');
    });

    it('an empty bag still opens on what the team holds', async () => {
        const view = setup({ bag: [], mate: { heldItem: 'power_band' } });
        await view.open();
        expect(view.labels()).toEqual(['Power Band, Held by Charmander']);
    });
});
