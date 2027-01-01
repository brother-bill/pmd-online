import { StoryDirectorService } from '../../../story/services/story-director.service';
import type { SquareWeather } from '../../../story/lib/square-weather';
import { TranslationService } from '@singularity/ngx-utils';
import { keyEchoTranslation } from '../../../../../testing/fakes/translation';
import { computed, enableProdMode, isDevMode, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { environment } from '../../../../../environments/environment';
import { AssetService } from '../../../../core/services/asset.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { DebugToolsService } from '../../services/debug-tools.service';
import { HudArrangeService } from '../../../dungeon/services/hud-arrange/hud-arrange.service';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system';
import { AssetGalleryService } from '../../services/gallery/asset-gallery.service';
import { GardenService } from '../../../home/services/garden.service';
import { HomeDeedsService } from '../../../home/services/home-deeds.service';
import { HomeEditorStore } from '../../../home/services/home-editor.store';
import { HomeVisitStore } from '../../../home/services/home-visit.store';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../story/services/progression.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import {
    DEV_HUB_DEFAULT_WIDTH,
    DEV_HUB_TABS,
    DEV_HUB_TAB_KEY,
    DEV_HUB_WIDTHS,
    DEV_HUB_WIDTH_KEY,
    DEV_PREVIEW_TABS,
    DEV_PREVIEW_TAB_KEY,
    DebugMenuComponent,
    HUB_TOGGLES,
    PACK_BOARD_URL,
    type DevHubTab,
    type DevPreviewTab,
} from './debug-menu.component';
import { exclusiveGrantSet } from '../../lib/exclusive-grant/exclusive-grant-set';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { DEV_TOOL_TOGGLES, type DevToolToggle } from '../../../../core/services/dev-state/dev-tool-toggles';
import { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import { RestaurantRecordsService } from '../../../restaurant/services/restaurant-records.service';
import type { CafeDevAction, CafeDevRefusal } from '../../services/cafe-dev-actions';
import { RestaurantSessionService } from '../../../restaurant/services/restaurant-session.service';
import type { KitchenSetup, KitchenState } from '../../../restaurant/lib/kitchen/kitchen-machine';
import { initKitchen } from '../../../restaurant/lib/kitchen/kitchen-machine';
import { emptyRestaurantRecord, unlockEverything } from '../../../restaurant/lib/economy/restaurant-records';
import { buildItemManifest } from '../../lib/item-manifest/item-manifest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

const initialDebug = environment.debugHooks;
afterEach(() => {
    environment.debugHooks = initialDebug;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/**
 * Production, as the zone authoring spec reaches it: Angular's real
 * `enableProdMode`, with `ngDevMode` restored by `unstubAllGlobals`.
 */
function productionBuild(debugHooks: boolean): void {
    vi.stubGlobal('ngDevMode', true);
    enableProdMode();
    expect(isDevMode()).toBe(false);
    environment.debugHooks = debugHooks;
}

/**
 * `DebugToolsService` as the hub reads it: the gate, the hub's open state and
 * the switches, over a gate the test sets.
 */
function fakeTools(gateOpen: boolean) {
    const gate = signal(gateOpen);
    const hub = signal(false);
    const minimized = signal(false);
    const toggles = signal<Partial<Record<DevToolToggle, boolean>>>({});
    const tools = {
        gate,
        canUseDevTools: () => gate(),
        hubOpen: computed(() => hub() && gate()),
        hubMinimized: computed(() => minimized() && gate()),
        openHub: () => {
            if (!gate()) return false;
            minimized.set(false);
            hub.set(true);
            return true;
        },
        closeHub: () => {
            hub.set(false);
            minimized.set(false);
        },
        minimizeHub: () => {
            if (!hub()) return;
            hub.set(false);
            minimized.set(true);
        },
        toggleHub: () => (hub() ? (hub.set(false), true) : tools.openHub()),
        stored: (id: DevToolToggle) => toggles()[id] === true,
        isOn: (id: DevToolToggle) => gate() && toggles()[id] === true,
        setToggle: (id: DevToolToggle, on: boolean) => {
            if (!gate()) return false;
            toggles.update(t => ({ ...t, [id]: on }));
            return true;
        },
    };
    return tools;
}

/** The live café as the hub reads it: `cafeDevAction`, answering `answer`. */
function fakeCafeScene(answer: CafeDevRefusal | null = null) {
    return { cafeDevAction: vi.fn(async (_action: CafeDevAction) => answer) };
}

/** `RestaurantRecordsService` as the Café section reads it: the record, and the unlock. */
function fakeCafeRecords() {
    const record = signal(emptyRestaurantRecord());
    return {
        record,
        devUnlockEverything: vi.fn(async () => {
            record.set(unlockEverything(record()));
            return record();
        }),
    };
}

async function openMenu(gateOpen = true, scene: unknown = undefined, save: object = {}) {
    const galleryOpen = signal(false);
    const tools = fakeTools(gateOpen);
    const cafeRecords = fakeCafeRecords();
    const current = signal<unknown>(scene);
    const kitchenState = signal<KitchenState | null>(null);
    const weatherPin = signal<SquareWeather | undefined>(undefined);
    const storyDirector = { squareWeatherPin: weatherPin.asReadonly(), pinSquareWeather: vi.fn((w: SquareWeather | undefined) => weatherPin.set(w)) };
    TestBed.configureTestingModule({
        imports: [DebugMenuComponent],
        providers: [
            {
                provide: InputDeviceService,
                // The tab strip prints the keys that turn its tabs.
                useValue: { choose: (keyboard: string) => keyboard, device: () => 'keyboard', binding: () => 'Q', spokenBinding: () => 'Q' },
            },
            { provide: AssetService, useValue: { getBaseOverride: () => null, getAssetUrl: (key: string) => `https://cdn.test/${key}` } },
            { provide: AssetGalleryService, useValue: { open: galleryOpen, setOpen: (v: boolean) => galleryOpen.set(v) } },
            { provide: DebugToolsService, useValue: tools },
            { provide: SceneService, useValue: { currentScene: current, getCurrentScene: () => current() } },
            { provide: RestaurantRecordsService, useValue: cafeRecords },
            { provide: RestaurantSessionService, useValue: { state: kitchenState } },
            { provide: TownLightingService, useValue: { pinnedHour: signal(undefined), setDevHour: vi.fn() } },
            { provide: StoryDirectorService, useValue: storyDirector },
            // Every label is a key: the echo makes them readable here.
            { provide: TranslationService, useValue: keyEchoTranslation() },
            // The live Garden panel reads the layout and the garden's day as it mounts.
            { provide: GardenService, useValue: { debugRain: signal('seeded'), today: async () => '2026-11-04' } },
            { provide: HomeEditorStore, useValue: { rooms: signal([]) } },
            { provide: HomeVisitStore, useValue: { snapshot: signal(null) } },
            { provide: SaveService, useValue: save },
            ...[ProgressService, ProgressionService, StoryStateService, DatabaseService,
                HomeDeedsService].map(provide => ({ provide, useValue: {} })),
        ],
    });
    // The zone browser is a @defer dependency, which AOT leaves to resolve.
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(DebugMenuComponent);
    fixture.detectChanges();
    const f3 = new KeyboardEvent('keydown', { key: 'F3', cancelable: true });
    document.dispatchEvent(f3);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const buttons = () => [...el.querySelectorAll<HTMLButtonElement>('.debug-panel button')];
    const button = (key: string) => buttons().find(b => b.textContent?.trim() === key);
    const zoneButton = () => button('devTools.maps.zoneBrowser');
    const headings = () => [...el.querySelectorAll('.debug-section')].map(h => h.textContent?.trim());
    /** Press a hub tab, and a preview kind under it, as a player does. */
    const go = async (tab: DevHubTab, preview?: DevPreviewTab) => {
        [...el.querySelectorAll<HTMLButtonElement>('[data-testid="dev-hub-tabs"] [role="tab"]')]
            .find(b => b.textContent?.trim() === `devTools.tabs.${tab}`)!.click();
        fixture.detectChanges();
        if (preview) el.querySelector<HTMLButtonElement>(`[data-testid="dev-preview-${preview}"]`)!.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return { fixture, el, go, buttons, button, zoneButton, galleryOpen, tools, f3, current, cafeRecords, kitchenState, headings, storyDirector };
}

describe('the Dev tools hub: who gets it', () => {
    it('a player (gate shut): F3 is the browser\'s and nothing renders', async () => {
        const { el, f3 } = await openMenu(false);
        expect(f3.defaultPrevented).toBe(false);
        expect(el.querySelector('.debug-panel')).toBeNull();
    });

    it('behind the open gate F3 opens it on Story, and every section is under one tab', async () => {
        const { el, f3, go, headings, button } = await openMenu(true);
        expect(f3.defaultPrevented).toBe(true);
        expect(el.querySelector('[data-testid="dev-tools-hub"]')).not.toBeNull();
        expect(headings()).toEqual(['devTools.section.story']);
        const at: Record<string, unknown> = {};
        for (const tab of DEV_HUB_TABS.filter(t => t !== 'previews')) {
            await go(tab);
            at[tab] = headings();
        }
        for (const kind of DEV_PREVIEW_TABS) {
            await go('previews', kind);
            at[kind] = headings();
        }
        expect(at).toEqual({
            story: ['devTools.section.story'],
            player: ['devTools.section.progress'],
            home: ['devTools.section.home'],
            world: ['devTools.section.time', 'devTools.section.music', 'devTools.section.dungeon'],
            system: ['devTools.section.network', 'devTools.section.session'],
            models: ['devTools.previews.models'],
            rooms: ['packRooms.title'],
            pieces: ['devTools.previews.pieces'],
            furniture3d: ['devTools.previews.furniture3d'],
            sprites: ['devTools.section.pokemon'],
            maps: ['devTools.section.maps'],
            assets: ['devTools.previews.assets'],
        });
        expect(button('devTools.close')).toBeDefined();
    });

    it('closes with its Close button, with Escape, and with F3 again', async () => {
        const { fixture, el, button, tools } = await openMenu(true);
        button('devTools.close')!.click();
        fixture.detectChanges();
        expect(el.querySelector('.debug-panel')).toBeNull();

        tools.openHub();
        fixture.detectChanges();
        el.querySelector('.debug-panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        expect(el.querySelector('.debug-panel')).toBeNull();

        tools.openHub();
        fixture.detectChanges();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F3' }));
        fixture.detectChanges();
        expect(el.querySelector('.debug-panel')).toBeNull();
        // Held, it is one press, and still not the browser's find.
        const held = new KeyboardEvent('keydown', { key: 'F3', repeat: true, cancelable: true });
        document.dispatchEvent(held);
        fixture.detectChanges();
        expect(el.querySelector('.debug-panel')).toBeNull();
        expect(held.defaultPrevented).toBe(true);
    });
});

describe('the Dev tools hub: its tabs (owner 2026-12-20)', () => {
    it('remembers the tab and the preview kind, and ignores a stored value it does not know', async () => {
        const first = await openMenu(true);
        await first.go('previews', 'maps');
        expect(localStorage.getItem(DEV_HUB_TAB_KEY)).toBe('previews');
        expect(localStorage.getItem(DEV_PREVIEW_TAB_KEY)).toBe('maps');
        TestBed.resetTestingModule();
        expect((await openMenu(true)).headings()).toEqual(['devTools.section.maps']);
        TestBed.resetTestingModule();
        localStorage.setItem(DEV_HUB_TAB_KEY, 'nowhere');
        expect((await openMenu(true)).headings()).toEqual(['devTools.section.story']);
    });
});

describe('the Dev tools hub: the pack board', () => {
    it('opens the board on this computer in a new tab', async () => {
        const open = vi.spyOn(window, 'open').mockReturnValue(null);
        const { el, go } = await openMenu(true);
        await go('previews', 'pieces');
        el.querySelector<HTMLButtonElement>('[data-testid="open-pack-board"]')!.click();
        expect(open).toHaveBeenCalledWith(PACK_BOARD_URL, '_blank', 'noopener');
        open.mockRestore();
    });

    it('is not listed in a built app, nor are the furnished rooms, remembered or not', async () => {
        productionBuild(true);
        localStorage.setItem(DEV_HUB_TAB_KEY, 'previews');
        localStorage.setItem(DEV_PREVIEW_TAB_KEY, 'pieces');
        const { el, headings } = await openMenu(true);
        expect(el.querySelector('[data-testid="dev-preview-pieces"]')).toBeNull();
        expect(el.querySelector('[data-testid="dev-preview-rooms"]')).toBeNull();
        expect(headings()).toEqual(['devTools.previews.models']);
    });
});

describe('the Dev tools hub: width, minimize and close (owner playtest 2026-11-21)', () => {
    const cols = (el: HTMLElement) => (el as HTMLElement).style.getPropertyValue('--dev-hub-cols');

    it('opens wide by default, and a width preset is pressed, applied and remembered', async () => {
        const { go, fixture, el } = await openMenu(true);
        await go('system');
        expect(DEV_HUB_DEFAULT_WIDTH).toBe('wide');
        expect(cols(el)).toBe(String(DEV_HUB_WIDTHS.wide));
        expect(DEV_HUB_WIDTHS.narrow).toBeGreaterThan(19);
        const wide = el.querySelector<HTMLButtonElement>('[data-testid="dev-tools-width-wide"]')!;
        expect(wide.getAttribute('aria-pressed')).toBe('true');
        el.querySelector<HTMLButtonElement>('[data-testid="dev-tools-width-wider"]')!.click();
        fixture.detectChanges();
        expect(cols(el)).toBe(String(DEV_HUB_WIDTHS.wider));
        expect(wide.getAttribute('aria-pressed')).toBe('false');
        expect(localStorage.getItem(DEV_HUB_WIDTH_KEY)).toBe('wider');
    });

    it('pins the square weather to a rain day or a sun day, and Story lets go (R16)', async () => {
        const { go, fixture, el, storyDirector } = await openMenu(true);
        await go('world');
        const row = (id: string) => el.querySelector<HTMLButtonElement>(`[data-testid="dev-square-weather-${id}"]`)!;
        const pressed = () => ['story', 'rain', 'sun'].filter(id => row(id).getAttribute('aria-pressed') === 'true');
        expect(pressed()).toEqual(['story']);
        expect(row('rain').closest('[role="group"]')?.getAttribute('aria-labelledby')).toBe('dev-square-weather-label');
        row('rain').click();
        fixture.detectChanges();
        expect(storyDirector.pinSquareWeather).toHaveBeenLastCalledWith('rain');
        expect(pressed()).toEqual(['rain']);
        row('sun').click();
        fixture.detectChanges();
        expect(pressed()).toEqual(['sun']);
        row('story').click();
        fixture.detectChanges();
        expect(storyDirector.pinSquareWeather).toHaveBeenLastCalledWith(undefined);
        expect(pressed()).toEqual(['story']);
    });

    it('reads a remembered width, and ignores a stored value it does not know', async () => {
        localStorage.setItem(DEV_HUB_WIDTH_KEY, 'narrow');
        expect(cols((await openMenu(true)).el)).toBe(String(DEV_HUB_WIDTHS.narrow));
        TestBed.resetTestingModule();
        localStorage.setItem(DEV_HUB_WIDTH_KEY, 'enormous');
        expect(cols((await openMenu(true)).el)).toBe(String(DEV_HUB_WIDTHS.wide));
    });

    it('minimizes to a tab that hands the keys back, and the tab opens the hub again', async () => {
        const { fixture, el, tools } = await openMenu(true);
        expect(el.querySelector('[data-testid="dev-tools-tab"]')).toBeNull();
        el.querySelector<HTMLButtonElement>('[data-testid="dev-tools-minimize"]')!.click();
        fixture.detectChanges();
        expect(el.querySelector('.debug-panel')).toBeNull();
        expect(tools.hubOpen()).toBe(false);
        const tab = el.querySelector<HTMLButtonElement>('[data-testid="dev-tools-tab"]');
        expect(tab?.textContent?.trim()).toBe('devTools.restore');
        expect(tab?.hasAttribute('libgamebtn')).toBe(true);
        tab!.click();
        fixture.detectChanges();
        expect(el.querySelector('.debug-panel')).not.toBeNull();
        expect(el.querySelector('[data-testid="dev-tools-tab"]')).toBeNull();
    });

    it('F3 opens the hub from its tab, and Close takes the tab away too', async () => {
        const { fixture, el, tools } = await openMenu(true);
        tools.minimizeHub();
        fixture.detectChanges();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F3' }));
        fixture.detectChanges();
        expect(el.querySelector('.debug-panel')).not.toBeNull();
        el.querySelector<HTMLButtonElement>('[data-testid="dev-tools-close"]')!.click();
        fixture.detectChanges();
        expect(el.querySelector('.debug-panel')).toBeNull();
        expect(el.querySelector('[data-testid="dev-tools-tab"]')).toBeNull();
    });
});

describe('the Dev tools hub: its switches', () => {
    it('lists every switch once, off by default, each with its hotkey where it has one', async () => {
        expect(HUB_TOGGLES.map(t => t.id).sort()).toEqual([...DEV_TOOL_TOGGLES].sort());
        const { el, go } = await openMenu(true);
        const places = [['world'], ['previews', 'maps'], ['system']] as const;
        const seen = new Map<string, HTMLInputElement>();
        for (const [tab, preview] of places) {
            await go(tab, preview);
            for (const box of el.querySelectorAll<HTMLInputElement>('[data-testid^="dev-toggle-"]')) {
                expect(seen.has(box.dataset['testid']!), box.dataset['testid']).toBe(false);
                seen.set(box.dataset['testid']!, box);
            }
        }
        for (const row of HUB_TOGGLES) {
            const box = seen.get(`dev-toggle-${row.id}`);
            expect(box, row.id).toBeDefined();
            expect(box!.checked, row.id).toBe(false);
            const kbd = box!.closest('label')!.querySelector('kbd');
            expect(kbd?.textContent ?? null, row.id).toBe(row.hotkey);
        }
    });

    it('a checkbox sets the switch', async () => {
        const { go, fixture, el, tools } = await openMenu(true);
        await go('previews', 'maps');
        const box = el.querySelector<HTMLInputElement>('[data-testid="dev-toggle-colliderMarkers"]')!;
        box.click();
        fixture.detectChanges();
        expect(tools.isOn('colliderMarkers')).toBe(true);
        box.click();
        fixture.detectChanges();
        expect(tools.isOn('colliderMarkers')).toBe(false);
    });

    it('a dungeon button off a floor says so, and changes nothing', async () => {
        const { go, fixture, el, button } = await openMenu(true);
        await go('world');
        button('devTools.dungeon.nextFloor')!.click();
        fixture.detectChanges();
        expect(el.querySelector('.debug-status')?.textContent).toContain('devTools.refusal.not-in-dungeon');
    });

    it('opens the HUD\'s arrange mode on a floor, and gives way to it (doc 116 §7)', async () => {
        const { go, fixture, el, button } = await openMenu(true);
        const [mode, store] = [TestBed.inject(HudArrangeService), TestBed.inject(DungeonTurnStore)];
        await go('world');
        button('dungeon.hud.arrange.open')!.click();
        fixture.detectChanges();
        expect(el.querySelector('.debug-status')?.textContent).toContain('devTools.refusal.not-in-dungeon');
        expect(mode.on()).toBe(false);
        store.startDungeon('Tiny Woods');
        button('dungeon.hud.arrange.open')!.click();
        fixture.detectChanges();
        expect(mode.on()).toBe(true);
        expect(el.querySelector('.debug-panel')).toBeNull();
    });

    it('Defeat every enemy presses the live floor and closes the hub so the faints play (R79)', async () => {
        const devAction = vi.fn(() => null);
        const { go, fixture, el, button } = await openMenu(true, { devAction });
        await go('world');
        button('devTools.dungeon.defeatAll')!.click();
        fixture.detectChanges();
        expect(devAction).toHaveBeenCalledWith('defeatAll');
        expect(el.querySelector('.debug-panel')).toBeNull();
    });

    it.each(['party-guest', 'not-your-turn', 'no-enemies'] as const)(
        'Defeat every enemy refused (%s) says why and keeps the hub open',
        async refusal => {
            const { go, fixture, el, button } = await openMenu(true, { devAction: () => refusal });
            await go('world');
            button('devTools.dungeon.defeatAll')!.click();
            fixture.detectChanges();
            expect(el.querySelector('.debug-status')?.textContent).toContain(`devTools.refusal.${refusal}`);
            expect(el.querySelector('.debug-panel')).not.toBeNull();
        },
    );
});

describe('the Dev tools hub: the zone browser gate', () => {
    it('is closed to a production admin, though the hub opens', async () => {
        productionBuild(false);
        const { go, el, buttons, zoneButton } = await openMenu(true);
        await go('previews', 'maps');
        expect(el.querySelector('.debug-panel')).not.toBeNull();
        expect(buttons().length).toBeGreaterThan(0);
        expect(zoneButton()).toBeUndefined();
    });

    it('is open in the e2e build (debugHooks)', async () => {
        productionBuild(true);
        const { go, zoneButton } = await openMenu(true);
        await go('previews', 'maps');
        expect(zoneButton()).toBeDefined();
    });

    it('is open in a dev build, and shares the column with the asset panels', async () => {
        const fetchMap = vi.fn<typeof fetch>(async () => new Response('', { status: 404 }));
        vi.stubGlobal('fetch', fetchMap);
        expect(isDevMode()).toBe(true);
        const { go, fixture, el, button, zoneButton, galleryOpen } = await openMenu(true);
        await go('previews', 'maps');
        galleryOpen.set(true);
        zoneButton()!.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(el.querySelector('app-debug-zone-browser')).not.toBeNull();
        expect(galleryOpen()).toBe(false);

        await go('previews', 'assets');
        button('devTools.assets.map')!.click();
        fixture.detectChanges();
        expect(el.querySelector('app-debug-zone-browser')).toBeNull();
        expect(el.querySelector('app-debug-asset-map')).not.toBeNull();
    });
});

describe('the Dev tools hub: keys inside it', () => {
    it('keeps Tab and the walker keys in the hub, and lets F3 out to close it', async () => {
        const { fixture, el } = await openMenu(true);
        const heard: string[] = [];
        const listen = (event: KeyboardEvent) => heard.push(event.key);
        document.addEventListener('keydown', listen);
        try {
            const button = el.querySelector<HTMLButtonElement>('.debug-panel button')!;
            for (const key of ['Tab', ' ', 'ArrowDown', 'F3']) {
                button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            }
            fixture.detectChanges();
            expect(heard).toEqual(['F3']);
            expect(el.querySelector('.debug-panel')).toBeNull();
        } finally {
            document.removeEventListener('keydown', listen);
        }
    });

    it('carries the sprite viewer entry, the one way into it', async () => {
        productionBuild(true);
        const { go, el } = await openMenu(true);
        await go('previews', 'sprites');
        expect(el.querySelector('app-sprite-viewer-entry [data-testid="open-sprite-viewer"]')?.textContent?.trim()).toBe(
            'spriteViewer.openFromMenu',
        );
    });

    it('carries the live Garden panel', async () => {
        const { go, el } = await openMenu(true);
        await go('home');
        expect(el.querySelector('app-debug-garden-panel [role="group"][aria-label="Garden controls"]')).not.toBeNull();
    });

    it('carries the Furniture in 3D panel under Previews', async () => {
        const { go, el } = await openMenu(true);
        await go('previews', 'furniture3d');
        const panel = el.querySelector('section[aria-labelledby="dev-sec-furniture3d"] app-debug-furniture-3d-panel');
        expect(panel?.querySelector('[data-testid="dev-f3d-toggle"]')).not.toBeNull();
    });

    it('carries the Music page entry under Music, a game button with its hint (R19)', async () => {
        const { go, el } = await openMenu(true);
        await go('world');
        const entry = el.querySelector<HTMLButtonElement>('section[aria-labelledby="dev-sec-music"] [data-testid="open-music-page"]');
        expect(entry?.hasAttribute('libgamebtn')).toBe(true);
        expect(entry?.textContent?.trim()).toBe('devTools.music.open');
        expect(entry?.getAttribute('aria-describedby')).toBe('dev-music-hint');
        expect(el.querySelector('#dev-music-hint')?.textContent?.trim()).toBe('devTools.music.openHint');
    });

    it('the asset map\'s Music tab is a way to the Music page', async () => {
        const { go, fixture, el, button } = await openMenu(true);
        await go('previews', 'assets');
        button('devTools.assets.map')!.click();
        fixture.detectChanges();
        const tab = [...el.querySelectorAll<HTMLButtonElement>('app-debug-asset-map .tab')].find(b => b.textContent?.trim() === 'Music');
        tab!.click();
        fixture.detectChanges();
        const link = el.querySelector<HTMLButtonElement>('[data-testid="asset-map-open-music"]');
        expect(link?.hasAttribute('libgamebtn')).toBe(true);
        expect(el.querySelector('app-debug-asset-map input.mood')).toBeNull();
    });

    // The first build walks every dungeon's finds (about 3 s) and the lists it reads keep them, so no test pays for it.
    beforeAll(() => void buildItemManifest());

    it('the asset map\'s Catalog tab lists the item manifest, and nothing in it lacks a source (doc 43 M1)', async () => {
        const { go, fixture, el, button } = await openMenu(true);
        await go('previews', 'assets');
        button('devTools.assets.map')!.click();
        fixture.detectChanges();
        const tab = [...el.querySelectorAll<HTMLButtonElement>('app-debug-asset-map .tab')].find(b => b.textContent?.trim() === 'Catalog');
        expect(tab?.hasAttribute('libgamebtn')).toBe(true);
        tab!.click();
        fixture.detectChanges();
        expect(tab!.getAttribute('aria-pressed')).toBe('true');
        const rows = () => el.querySelectorAll('[data-testid="asset-map-catalog"] tbody tr');
        const total = () => el.querySelector('app-debug-asset-map .catalog-count')!.textContent!.trim();
        expect(Number(/^(\d+) of \1, first 200 shown$/.exec(total())?.[1])).toBeGreaterThan(1000);
        expect(rows().length).toBe(200);
        const source = el.querySelectorAll<HTMLSelectElement>('app-debug-asset-map .catalog-controls select')[1];
        source.value = 'none';
        source.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(rows().length).toBe(0);
        expect(total()).toMatch(/^0 of \d+$/);
    });

    it('carries the Model viewer entry under Previews, a game button with its hint', async () => {
        const { go, el } = await openMenu(true);
        await go('previews', 'models');
        const entry = el.querySelector<HTMLButtonElement>('section[aria-labelledby="dev-sec-models"] [data-testid="open-model-viewer"]');
        expect(entry?.hasAttribute('libgamebtn')).toBe(true);
        expect(entry?.getAttribute('aria-describedby')).toBe('dev-model-viewer-hint');
        expect(el.querySelector('#dev-model-viewer-hint')).not.toBeNull();
    });
});

describe('the Dev tools hub: the exclusive items grant (doc 88 EX-1g, #7091)', () => {
    it('sits under Home and garden after the furniture grant, and puts one of each of the set in storage', async () => {
        const stored: string[] = [];
        const save = {
            getStorage: async () => [],
            getStorageCaps: async () => ({ kangaskhan: 1000, home: 1000, materials: 1000, exclusive: 1000 }),
            storeGranted: vi.fn(async (itemId: string, qty: number) => {
                expect(qty).toBe(1);
                stored.push(itemId);
                return true;
            }),
            addToBag: vi.fn(async () => true),
        };
        const { go, fixture, el, buttons } = await openMenu(true, undefined, save);
        await go('home');
        const home = [...el.querySelectorAll<HTMLButtonElement>('section[aria-labelledby="dev-sec-home"] button')];
        const grant = el.querySelector<HTMLButtonElement>('[data-testid="grant-exclusive-items"]');
        expect(grant?.hasAttribute('libgamebtn')).toBe(true);
        expect(grant?.textContent?.trim()).toBe('devTools.home.exclusiveItems');
        expect(home.indexOf(grant!)).toBe(home.findIndex(b => b.textContent?.trim() === 'devTools.home.furniture') + 1);
        expect(buttons()).toContain(grant);

        grant!.click();
        await vi.waitFor(() => expect(save.storeGranted).toHaveBeenCalledTimes(exclusiveGrantSet(ITEM_REGISTRY).length));
        await fixture.whenStable();
        fixture.detectChanges();
        const ids = exclusiveGrantSet(ITEM_REGISTRY);
        expect(stored).toEqual(ids);
        expect(save.addToBag).not.toHaveBeenCalled();
        expect(el.querySelector('.debug-status')?.textContent).toContain(`Granted ${ids.length} exclusive items: ${ids.length} → storage`);
    });
});

describe('the Dev tools hub: the Café section (#4264 item 13)', () => {
    const testId = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

    /** Let the button's awaited scene call and the status write land. */
    async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
        await Promise.resolve();
        await Promise.resolve();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    it('is listed in the café, after Home and garden, and nowhere else', async () => {
        const { go, fixture, headings, current } = await openMenu(true, fakeCafeScene());
        await go('home');
        expect(headings()).toEqual(['devTools.section.home', 'devTools.section.cafe']);
        // Walking out (a dungeon, the square: no `cafeDevAction`) takes it away.
        current.set({ devAction: () => null });
        fixture.detectChanges();
        expect(headings()).not.toContain('devTools.section.cafe');
    });

    it('is not listed off the café', async () => {
        const { go, headings } = await openMenu(true, undefined);
        await go('home');
        expect(headings()).not.toContain('devTools.section.cafe');
    });

    it('Unlock everything writes through the records service and says what it opened', async () => {
        const { go, fixture, el, cafeRecords } = await openMenu(true, fakeCafeScene());
        await go('home');
        testId(el, 'dev-cafe-unlock')!.click();
        await settle(fixture);
        expect(cafeRecords.devUnlockEverything).toHaveBeenCalledTimes(1);
        expect(el.querySelector('.debug-status')?.textContent).toContain('devTools.cafe.unlocked');
    });

    it('starts a run on the day the slider picks, and steps aside for its planning', async () => {
        const scene = fakeCafeScene();
        const { go, fixture, el } = await openMenu(true, scene);
        await go('home');
        const slider = testId(el, 'dev-cafe-day') as HTMLInputElement;
        expect(slider.max).toBe('10');
        slider.value = '7';
        slider.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(testId(el, 'dev-cafe-start-run')!.textContent?.trim()).toBe('devTools.cafe.startRun {"day":7}');
        testId(el, 'dev-cafe-start-run')!.click();
        await settle(fixture);
        expect(scene.cafeDevAction).toHaveBeenCalledWith({ kind: 'startRun', day: 7 });
        expect(el.querySelector('.debug-panel')).toBeNull();
    });

    it('a refused run says why and leaves the hub up', async () => {
        const scene = fakeCafeScene('in-service');
        const { go, fixture, el } = await openMenu(true, scene);
        await go('home');
        testId(el, 'dev-cafe-start-run')!.click();
        await settle(fixture);
        expect(scene.cafeDevAction).toHaveBeenCalledWith({ kind: 'startRun', day: 1 });
        expect(el.querySelector('.debug-panel')).not.toBeNull();
        expect(el.querySelector('.debug-status')?.textContent).toContain('devTools.cafe.refusal.in-service');
    });

    it('lists every cosmetic by slot, the worn one pressed, and wears one through the scene', async () => {
        const scene = fakeCafeScene();
        const { go, fixture, el } = await openMenu(true, scene);
        await go('home');
        expect(testId(el, 'dev-cafe-wear-awning_cream_red')!.getAttribute('aria-pressed')).toBe('true');
        expect(testId(el, 'dev-cafe-wear-awning_mint')!.getAttribute('aria-pressed')).toBe('false');
        for (const id of ['cloth_none', 'cloth_check', 'sign_chalk']) expect(testId(el, `dev-cafe-wear-${id}`), id).not.toBeNull();
        testId(el, 'dev-cafe-wear-cloth_check')!.click();
        await settle(fixture);
        expect(scene.cafeDevAction).toHaveBeenCalledWith({ kind: 'wear', id: 'cloth_check' });
        expect(el.querySelector('.debug-status')?.textContent).toContain('devTools.cafe.worn');
    });

    /** A running one-day service on the Diner: what the session's `state()` holds. */
    const SERVICE: KitchenSetup = {
        seed: 4264,
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
        chefs: [{ peer: 'me', species: 'Pikachu' }],
        countdownSeconds: 0,
    };

    it("Spawn group sends the picked size and each seat's dish from today's cook menu, and keeps the hub up", async () => {
        const scene = fakeCafeScene();
        const { go, fixture, el, kitchenState } = await openMenu(true, scene);
        await go('home');
        // No service: only the kitchen's own pick is on offer.
        expect(testId(el, 'dev-cafe-dish-0-any')!.getAttribute('aria-pressed')).toBe('true');
        expect(testId(el, 'dev-cafe-dish-0-oran_stew')).toBeNull();
        kitchenState.set(initKitchen(SERVICE));
        fixture.detectChanges();
        for (const id of SERVICE.menu) expect(testId(el, `dev-cafe-dish-0-${id}`), id).not.toBeNull();
        expect(testId(el, 'dev-cafe-dish-1-any')).toBeNull();

        testId(el, 'dev-cafe-size-2')!.click();
        fixture.detectChanges();
        expect(testId(el, 'dev-cafe-size-2')!.getAttribute('aria-pressed')).toBe('true');
        testId(el, 'dev-cafe-dish-0-oran_stew')!.click();
        fixture.detectChanges();
        expect(testId(el, 'dev-cafe-dish-0-oran_stew')!.getAttribute('aria-pressed')).toBe('true');
        expect(testId(el, 'dev-cafe-dish-1-any')!.getAttribute('aria-pressed')).toBe('true');

        testId(el, 'dev-cafe-spawn')!.click();
        await settle(fixture);
        expect(scene.cafeDevAction).toHaveBeenCalledWith({ kind: 'spawn', order: ['oran_stew', ''] });
        expect(el.querySelector('.debug-status')?.textContent).toContain('devTools.cafe.spawned');
        expect(el.querySelector('.debug-panel')).not.toBeNull();

        // Back to one: only the first seat's pick goes.
        testId(el, 'dev-cafe-size-1')!.click();
        fixture.detectChanges();
        testId(el, 'dev-cafe-spawn')!.click();
        await settle(fixture);
        expect(scene.cafeDevAction).toHaveBeenLastCalledWith({ kind: 'spawn', order: ['oran_stew'] });
    });

    it("a dish today's menu no longer lists goes as the kitchen's pick", async () => {
        const scene = fakeCafeScene();
        const { go, fixture, el, kitchenState } = await openMenu(true, scene);
        await go('home');
        kitchenState.set(initKitchen(SERVICE));
        fixture.detectChanges();
        testId(el, 'dev-cafe-dish-0-sitrus_sizzle')!.click();
        kitchenState.set(initKitchen({ ...SERVICE, menu: ['apple_slices'] }));
        fixture.detectChanges();
        testId(el, 'dev-cafe-spawn')!.click();
        await settle(fixture);
        expect(scene.cafeDevAction).toHaveBeenCalledWith({ kind: 'spawn', order: [''] });
    });

    it('End service closes the service through the scene and steps aside for the results', async () => {
        const scene = fakeCafeScene();
        const { go, fixture, el } = await openMenu(true, scene);
        await go('home');
        testId(el, 'dev-cafe-close')!.click();
        await settle(fixture);
        expect(scene.cafeDevAction).toHaveBeenCalledWith({ kind: 'close' });
        expect(el.querySelector('.debug-panel')).toBeNull();
    });

    it("a party cook's End service is refused, says why, and leaves the hub up", async () => {
        const scene = fakeCafeScene('not-host');
        const { go, fixture, el } = await openMenu(true, scene);
        await go('home');
        testId(el, 'dev-cafe-close')!.click();
        await settle(fixture);
        expect(el.querySelector('.debug-panel')).not.toBeNull();
        expect(el.querySelector('.debug-status')?.textContent).toContain('devTools.cafe.refusal.not-host');
    });
});
