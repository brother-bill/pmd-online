import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    isDevMode,
    signal,
    untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import {
    LibGameButtonDirective,
    LibGameCheckboxDirective,
    LibGameChoiceDirective,
    LibGameRangeDirective,
    copyText,
} from '@singularity/ngx-ui';
import { PmdTabStripComponent, type PmdTab } from '../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import {
    ASSET_BASE_OVERRIDE_KEY,
    AssetService,
} from '../../../../core/services/asset.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { ProgressionService } from '../../../story/services/progression.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { HudArrangeService } from '../../../dungeon/services/hud-arrange/hud-arrange.service';
import { PackHomeService } from '../../../home/services/pack-home.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { TEAM_NAMED_FLAG } from '../../../../shared/lib/team/team-name';
import { StoryDirectorService } from '../../../story/services/story-director.service';
import type { SquareWeather } from '../../../story/lib/square-weather';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { HomeDeedsService } from '../../../home/services/home-deeds.service';
import { GardenService } from '../../../home/services/garden.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { pinnedSeason, pinSeason, type CampSeason } from '../../../../shared/config/pack-seasons.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ITEM_REGISTRY, WATERING_CAN_ID } from '../../../../shared/config/item-registry';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { CRAFTING_TABLE_ID, FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { CRAFT_RECIPES, CRAFT_TABLE_UPGRADES, offeredCraftRecipes } from '../../../../shared/config/craft-recipes.config';
import { CraftingService } from '../../../../core/services/craft-bench/crafting.service';
import { PrizeHomeLoader } from '../../../home/services/prize-home.lazy';
import { SWATCH_LIST } from '../../../../shared/config/swatch-registry';
import { HOME_TIERS, PLOT_GRANT_BEAT } from '../../../../shared/config/home.config';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import { poolUsage } from '../../../../shared/lib/items/storage-pools';
import { exclusiveGrantSet } from '../../lib/exclusive-grant/exclusive-grant-set';
import { DebugAssetMapComponent } from './debug-asset-map.component';
import { DebugAssetGalleryComponent } from './debug-asset-gallery.component';
import { DebugZoneBrowserComponent } from './debug-zone-browser.component';
import { DebugFurniture3dPanelComponent } from './debug-furniture-3d-panel.component';
import { DebugGardenPanelComponent } from './debug-garden-panel.component';
import { zoneDevToolsOpen } from '../../../town/scenes/zone/enter-zone';
import { AssetGalleryService } from '../../services/gallery/asset-gallery.service';
import { environment } from '../../../../../environments/environment';
import {
    captureRenderGraph,
    compactRenderGraph,
    renderGraphNodeCount,
} from '../../../../shared/lib/rendering/render-graph';
import { DebugToolsService } from '../../services/debug-tools.service';
import type { DevToolToggle } from '../../../../core/services/dev-state/dev-tool-toggles';
import {
    type DungeonDevAction,
    type DungeonDevRefusal,
    runDungeonDevAction,
} from '../../../dungeon/services/dungeon-dev-actions';
import {
    CAFE_DEV_DAYS,
    CAFE_DEV_GROUP_MAX,
    type CafeDevAction,
    type CafeDevRefusal,
    isCafeScene,
    runCafeDevAction,
} from '../../services/cafe-dev-actions';
import { RestaurantRecordsService } from '../../../restaurant/services/restaurant-records.service';
import { RestaurantSessionService } from '../../../restaurant/services/restaurant-session.service';
import { cookMenu } from '../../../restaurant/lib/kitchen/kitchen-machine';
import { getDish } from '../../../../shared/config/cafe/recipes.config';
import { CAFE_COSMETIC_SLOTS, type CafeCosmeticSlot } from '../../../restaurant/config/restaurant-quests.config';
import { cafeCosmeticsFor, cafeStyle, getCafeCosmetic } from '../../../restaurant/lib/economy/restaurant-rewards';
import { cafeLevel, unlockedDishes } from '../../../restaurant/lib/economy/restaurant-records';
import { cosmeticKey, slotKey } from '../../../restaurant/ui/summary/restaurant-summary.model';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import { openModelViewer } from '../../services/open-model-viewer';
import { openPackRoom, openWaresPreview } from '../../services/open-pack-room';
import { openMusicPage } from '../../services/open-music-page';
import { openCosmeticsPreview } from '../../services/open-cosmetics-preview';
import { openStoryDevPanel } from '../../services/open-story-dev-panel';
import type { StoryDevTab } from '../../services/story-dev-panel-data';
import { spriteLoadMeter } from '../../../../shared/lib/sprites/sprite-load-meter';
import { SpriteViewerEntryComponent } from '../dialog/sprite-viewer-dialog/sprite-viewer-entry.component';

/**
 * The Dev tools hub (owner 2026-11-14: "combine dev/debug flags so its more
 * manageable"): every developer tool in one panel, in sections. It was the
 * F3 debug menu, and the `?dev` rows of Settings; both are here now.
 *
 * **Reached** by F3, by Settings → Developer → Dev tools, and by the main
 * menu's corner button (or the pad's Select there), whenever the one gate is
 * open (`DebugToolsService.canUseDevTools()`: `?dev`, or its alias
 * `?debug`, AND a non-production build or a signed-in admin). While it is up
 * it claims the pad (`DialogService.claimInput`): the d-pad and the arrow
 * keys walk its controls, A / Enter / Space press one, B / Escape / F3
 * close it, and nothing under it walks or opens.
 *
 * **Switches**: the overlays and hotkeys that change how the game plays or
 * looks are checkboxes here (`dev-tool-toggles.ts`), off by default and
 * remembered per browser; each is listed with its hotkey. Opening the flag
 * turns none of them on.
 *
 * The resets and grants are the button UI over the same operations
 * `__pmdTestApi` exposes. Most take effect on the NEXT scene entry; Reload
 * is the honest "apply now". It also goes the OTHER way (owner request
 * 2026-09-20): a fresh local save cannot reach base building at all, so
 * Home and garden fast-forwards to that state, plus levels / money / rank /
 * clears for getting to late-game content without playing to it. Every one
 * of those writes through the SAME service method the earned path uses; none
 * of them reach into RxDB directly, and none of them delete player data.
 */

/** Ceiling for the debug level jumps (the series' own cap). */
const MAX_TEAM_LEVEL = 100;
/** Watering cans the garden kit hands over — enough not to think about it. */
const GARDEN_KIT_CANS = 3;
/** How many of each material the crafting kit adds past what the table upgrades ask. */
const CRAFTING_KIT_SPARE = 20;

/**
 * The hub's widths, in its own `em` (13.5px at 1080p, so 26em is 351px,
 * 38em 513px and 54em 729px), capped at the viewport less its margins. It
 * was one width, 19em (256px), until the owner's playtest of 2026-11-21:
 * "dev tools is so tiny width wise, its annoying using the UI".
 */
export const DEV_HUB_WIDTHS = { narrow: 26, wide: 38, wider: 54 } as const;
export type DevHubWidth = keyof typeof DEV_HUB_WIDTHS;
export const DEV_HUB_DEFAULT_WIDTH: DevHubWidth = 'wide';
/** Where the chosen width is kept: this browser only, like the switches. */
export const DEV_HUB_WIDTH_KEY = 'pmd.devTools.hubWidth.v1';

const WIDTH_ROWS: readonly { readonly id: DevHubWidth; readonly labelKey: string }[] = [
    { id: 'narrow', labelKey: 'devTools.width.narrow' },
    { id: 'wide', labelKey: 'devTools.width.wide' },
    { id: 'wider', labelKey: 'devTools.width.wider' },
];

/** Dev tools → Time and previews → Square weather: the story's own, or a pinned day (`pinSquareWeather`). */
const SQUARE_WEATHER_ROWS: readonly { readonly id: string; readonly pin: SquareWeather | undefined; readonly labelKey: string }[] = [
    { id: 'story', pin: undefined, labelKey: 'devTools.time.squareWeatherStory' },
    { id: 'rain', pin: 'rain', labelKey: 'devTools.time.squareWeatherRain' },
    { id: 'sun', pin: 'sun', labelKey: 'devTools.time.squareWeatherSun' },
];

function isHubWidth(value: unknown): value is DevHubWidth {
    return value === 'narrow' || value === 'wide' || value === 'wider';
}

/** The stored width; the default when storage is missing, refuses or holds anything else. */
export function readHubWidth(): DevHubWidth {
    try {
        const stored = globalThis.localStorage?.getItem(DEV_HUB_WIDTH_KEY);
        return isHubWidth(stored) ? stored : DEV_HUB_DEFAULT_WIDTH;
    } catch {
        return DEV_HUB_DEFAULT_WIDTH;
    }
}

function writeHubWidth(width: DevHubWidth): void {
    try {
        globalThis.localStorage?.setItem(DEV_HUB_WIDTH_KEY, width);
    } catch {
        /* Storage blocked: the choice lasts for this page only. */
    }
}

/**
 * The hub's tabs (owner 2026-12-20: "its hard to find all the right buttons
 * since theres so much now"). Only the open tab's controls are built. Every
 * viewer of art, models, sprites, maps and sheets sits under Previews.
 */
export const DEV_HUB_TABS = ['story', 'player', 'home', 'world', 'previews', 'system'] as const;
export type DevHubTab = (typeof DEV_HUB_TABS)[number];
const HUB_TAB_KEYS: Readonly<Record<DevHubTab, string>> = {
    story: 'devTools.tabs.story',
    player: 'devTools.tabs.player',
    home: 'devTools.tabs.home',
    world: 'devTools.tabs.world',
    previews: 'devTools.tabs.previews',
    system: 'devTools.tabs.system',
};

/** The Previews tab's kinds, one shown at a time. */
export const DEV_PREVIEW_TABS = ['models', 'rooms', 'pieces', 'furniture3d', 'sprites', 'maps', 'assets'] as const;
export type DevPreviewTab = (typeof DEV_PREVIEW_TABS)[number];

/**
 * The furniture pack's preview and keep/replace board: a server on the
 * developer's own machine. Purchased files are never served by the game,
 * whose dev server can be public, so the hub only opens it in a new tab.
 */
export const PACK_BOARD_URL = 'http://localhost:8098/';
/** The previews that read the bought pack off the developer's own machine: a dev server's only. */
const PACK_PREVIEWS: ReadonlySet<DevPreviewTab> = new Set(['rooms', 'pieces']);
const PREVIEW_ROWS: readonly { readonly id: DevPreviewTab; readonly labelKey: string }[] = [
    { id: 'models', labelKey: 'devTools.previews.tab.models' },
    { id: 'rooms', labelKey: 'devTools.previews.tab.rooms' },
    { id: 'pieces', labelKey: 'devTools.previews.tab.pieces' },
    { id: 'furniture3d', labelKey: 'devTools.previews.tab.furniture3d' },
    { id: 'sprites', labelKey: 'devTools.previews.tab.sprites' },
    { id: 'maps', labelKey: 'devTools.previews.tab.maps' },
    { id: 'assets', labelKey: 'devTools.previews.tab.assets' },
];

/** Where the last tab and preview kind are kept: this browser only, like the width. */
export const DEV_HUB_TAB_KEY = 'pmd.devTools.hubTab.v1';
export const DEV_PREVIEW_TAB_KEY = 'pmd.devTools.previewTab.v1';

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
    try {
        const stored = globalThis.localStorage?.getItem(key);
        return allowed.find(value => value === stored) ?? fallback;
    } catch {
        return fallback;
    }
}

function writeStored(key: string, value: string): void {
    try {
        globalThis.localStorage?.setItem(key, value);
    } catch {
        /* Storage blocked: the choice lasts for this page only. */
    }
}

/** One switch as the hub lists it: its name, what it does and its hotkey, as keys. */
interface HubToggle {
    readonly id: DevToolToggle;
    readonly labelKey: string;
    readonly hintKey: string;
    /** The key that flips it, shown beside it, or null. */
    readonly hotkey: string | null;
}

/** The Dungeon section's switches, in the order they are listed. */
const DUNGEON_TOGGLES: readonly HubToggle[] = [
    { id: 'tileGrid', labelKey: 'devTools.toggle.tileGrid', hintKey: 'devTools.toggle.tileGridHint', hotkey: '`' },
    { id: 'offsetOverlay', labelKey: 'devTools.toggle.offsetOverlay', hintKey: 'devTools.toggle.offsetOverlayHint', hotkey: 'O' },
    { id: 'floorSkipKeys', labelKey: 'devTools.toggle.floorSkipKeys', hintKey: 'devTools.toggle.floorSkipKeysHint', hotkey: 'N / G' },
    { id: 'generatorKey', labelKey: 'devTools.toggle.generatorKey', hintKey: 'devTools.toggle.generatorKeyHint', hotkey: 'Esc' },
    { id: 'damageTrace', labelKey: 'devTools.toggle.damageTrace', hintKey: 'devTools.toggle.damageTraceHint', hotkey: null },
    { id: 'bossPhaseScenes', labelKey: 'devTools.toggle.bossPhaseScenes', hintKey: 'devTools.toggle.bossPhaseScenesHint', hotkey: null },
];

const MAPS_TOGGLES: readonly HubToggle[] = [
    { id: 'colliderMarkers', labelKey: 'devTools.toggle.colliderMarkers', hintKey: 'devTools.toggle.colliderMarkersHint', hotkey: null },
    { id: 'classicCamp', labelKey: 'devTools.toggle.classicCamp', hintKey: 'devTools.toggle.classicCampHint', hotkey: null },
    { id: 'convertFurniture', labelKey: 'devTools.toggle.convertFurniture', hintKey: 'devTools.toggle.convertFurnitureHint', hotkey: null },
    { id: 'yardPieces', labelKey: 'devTools.toggle.yardPieces', hintKey: 'devTools.toggle.yardPiecesHint', hotkey: null },
];

/** Which season the camps wear: the week's, or one held for a look at it. */
const SEASON_ROWS: readonly { readonly season: CampSeason | null; readonly labelKey: string }[] = [
    { season: null, labelKey: 'devTools.season.calendar' },
    { season: 'spring', labelKey: 'devTools.season.spring' },
    { season: 'summer', labelKey: 'devTools.season.summer' },
    { season: 'autumn', labelKey: 'devTools.season.autumn' },
    { season: 'winter', labelKey: 'devTools.season.winter' },
];

const NETWORK_TOGGLES: readonly HubToggle[] = [
    { id: 'netcodeLog', labelKey: 'devTools.toggle.netcodeLog', hintKey: 'devTools.toggle.netcodeLogHint', hotkey: null },
];

/** What a dungeon button says when it did nothing. */
const REFUSAL_KEYS: Readonly<Record<DungeonDevRefusal, string>> = {
    gate: 'devTools.refusal.gate',
    'not-in-dungeon': 'devTools.refusal.not-in-dungeon',
    'no-run': 'devTools.refusal.no-run',
    'boss-floor': 'devTools.refusal.boss-floor',
    'party-guest': 'devTools.refusal.party-guest',
    'not-your-turn': 'devTools.refusal.not-your-turn',
    'no-enemies': 'devTools.refusal.no-enemies',
};

/** What a dungeon button says when it acted (the dialog ones close the hub instead). */
const DONE_KEYS: Readonly<Partial<Record<DungeonDevAction, string>>> = {
    nextFloor: 'devTools.dungeon.nextFloor',
    bossFloor: 'devTools.dungeon.bossFloor',
};

/** What a café button says when it did nothing (`cafe-dev-actions.ts`). */
const CAFE_REFUSAL_KEYS: Readonly<Record<CafeDevRefusal, string>> = {
    gate: 'devTools.cafe.refusal.gate',
    'not-in-cafe': 'devTools.cafe.refusal.not-in-cafe',
    'in-service': 'devTools.cafe.refusal.in-service',
    busy: 'devTools.cafe.refusal.busy',
    'bad-day': 'devTools.cafe.refusal.bad-day',
    'no-win': 'devTools.cafe.refusal.no-win',
    'unknown-cosmetic': 'devTools.cafe.refusal.unknown-cosmetic',
    'not-owned': 'devTools.cafe.refusal.not-owned',
    failed: 'devTools.cafe.refusal.failed',
    'no-service': 'devTools.cafe.refusal.no-service',
    'not-host': 'devTools.cafe.refusal.not-host',
    'door-full': 'devTools.cafe.refusal.door-full',
    'bad-dish': 'devTools.cafe.refusal.bad-dish',
};

/** The café's cosmetic slots as the Café section lists them: the slot's name, then each cosmetic's. */
interface CafeSlotRow {
    readonly slot: CafeCosmeticSlot;
    readonly labelKey: string;
    readonly cosmetics: readonly { readonly id: string; readonly nameKey: string }[];
}

const CAFE_SLOT_ROWS: readonly CafeSlotRow[] = CAFE_COSMETIC_SLOTS.map(slot => ({
    slot,
    labelKey: slotKey(slot),
    cosmetics: cafeCosmeticsFor(slot).map(c => ({ id: c.id, nameKey: cosmeticKey(c.id) })),
}));

/** Every switch the hub lists, for the spec that holds it to `DEV_TOOL_TOGGLES`. */
export const HUB_TOGGLES: readonly HubToggle[] = [...DUNGEON_TOGGLES, ...MAPS_TOGGLES, ...NETWORK_TOGGLES];

@Component({
    selector: 'app-debug-menu',
    standalone: true,
    imports: [
        DebugAssetMapComponent,
        DebugAssetGalleryComponent,
        DebugZoneBrowserComponent,
        DebugGardenPanelComponent,
        DebugFurniture3dPanelComponent,
        SpriteViewerEntryComponent,
        LibGameButtonDirective,
        LibGameCheckboxDirective,
        LibGameChoiceDirective,
        LibGameRangeDirective,
        NgTemplateOutlet,
        PmdTabStripComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(document:keydown.F3)': 'onToggle($event)',
        '(keydown)': 'keepKeys($event)',
        '[style.--dev-hub-cols]': 'widthCols()',
    },
    template: `
        <ng-template #toggleRows let-rows>
            @for (row of rows; track row.id) {
                <label libGameChoice class="toggle-row">
                    <input
                        type="checkbox"
                        libGameCheckbox
                        [attr.data-testid]="'dev-toggle-' + row.id"
                        [attr.aria-describedby]="'dev-toggle-hint-' + row.id"
                        [checked]="tools.stored(row.id)"
                        (change)="onSwitch(row.id, $event)" />
                    <span class="toggle-label">{{ t(row.labelKey) }}</span>
                    @if (row.hotkey) {
                        <kbd class="hotkey" [attr.aria-label]="t('devTools.hotkey', { key: row.hotkey })">{{ row.hotkey }}</kbd>
                    }
                </label>
                <p class="hint" [id]="'dev-toggle-hint-' + row.id">{{ t(row.hintKey) }}</p>
            }
        </ng-template>

        @if (tools.hubOpen()) {
            <div
                class="debug-panel"
                role="dialog"
                aria-modal="false"
                aria-labelledby="dev-tools-title"
                data-testid="dev-tools-hub">
                <div class="debug-title">
                    <h2 id="dev-tools-title" tabindex="-1" data-lib-focus-target>{{ t('devTools.title') }}</h2>
                    <span class="hint-inline">{{ inputDevice.choose(t('devTools.closeKeys'), t('devTools.closePad')) }}</span>
                    <span class="title-actions">
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="chrome"
                            data-testid="dev-tools-minimize"
                            [attr.aria-label]="t('devTools.minimizeLabel')"
                            (click)="minimize()">
                            {{ t('devTools.minimize') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" class="chrome close" data-testid="dev-tools-close" (click)="close()">
                            {{ t('devTools.close') }}
                        </button>
                    </span>
                </div>
                @if (assetOverride(); as base) {
                    <div class="debug-override" role="status">
                        {{ t('devTools.assets.override', { base: base }) }}
                        <button type="button" libGameBtn variant="secondary" (click)="clearAssetOverride()">
                            {{ t('devTools.assets.clear') }}
                        </button>
                    </div>
                }

                <app-pmd-tab-strip
                    #hubTabs="pmdTabStrip"
                    class="hub-tabs"
                    data-testid="dev-hub-tabs"
                    [tabs]="hubTabRows()"
                    [selected]="hubTab()"
                    [ariaLabel]="t('devTools.tabs.label')"
                    (selectedChange)="setHubTab($event)" />
                @switch (hubTab()) {
                    @case ('story') {
                    <div role="tabpanel" class="hub-panel" [id]="hubTabs.panelId('story')" [attr.aria-labelledby]="hubTabs.tabId('story')">
                    <section aria-labelledby="dev-sec-story">
                        <h3 class="debug-section" id="dev-sec-story">{{ t('devTools.section.story') }}</h3>
                        <!-- The first thing in the hub (owner 2026-11-14: switching
                             between story scenes, stepping back and forward and
                             choosing plot lines "is important"). The browser's
                             Story tab lists every point by act and plot line;
                             its banner then steps Back / Replay / Next. -->
                        <button type="button" libGameBtn class="lead" data-testid="open-story-browser" aria-describedby="dev-story-hint" (click)="openStoryBrowser('story')">
                            {{ t('devTools.story.browser') }}
                        </button>
                        <p class="hint" id="dev-story-hint">{{ t('devTools.story.browserHint') }}</p>
                        <button type="button" libGameBtn variant="secondary" (click)="openStoryBrowser('script')">
                            {{ t('devTools.story.script') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="openStoryBrowser('dialogs')">
                            {{ t('devTools.story.dialogs') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="openStoryBrowser('flags')">
                            {{ t('devTools.story.flags') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="openStoryBrowser('overview')">
                            {{ t('devTools.story.overview') }}
                        </button>
                        <h4 class="debug-subsection">{{ t('devTools.story.resets') }}</h4>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Story reset (all)', resetStoryAll)">
                            {{ t('devTools.story.resetAll') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Story reset (Act 1)', resetStoryAct1)">
                            {{ t('devTools.story.resetAct1') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Missions reset', resetMissions)">
                            {{ t('devTools.story.resetMissions') }}
                        </button>
                    </section>
                    </div>
                    }
                    @case ('player') {
                    <div role="tabpanel" class="hub-panel" [id]="hubTabs.panelId('player')" [attr.aria-labelledby]="hubTabs.tabId('player')">
                    <section aria-labelledby="dev-sec-progress">
                        <h3 class="debug-section" id="dev-sec-progress">{{ t('devTools.section.progress') }}</h3>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Dungeon progress reset', resetProgress)">
                            {{ t('devTools.progress.reset') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Cleared next dungeon', clearNextDungeon)">
                            {{ t('devTools.progress.clearNext') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('All dungeons cleared', clearAllDungeons)">
                            {{ t('devTools.progress.clearAll') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Rank maxed', maxRank)">
                            {{ t('devTools.progress.maxRank', { rank: topRank.name }) }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Team reset to Lv 5', resetLevels)">
                            {{ t('devTools.progress.resetLevels') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Team +10 levels', levelUp10)">
                            {{ t('devTools.progress.levelUp10') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Team set to Lv 50', setLevel50)">
                            {{ t('devTools.progress.level50') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Team rested', restTeam)">
                            {{ t('devTools.progress.rest') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('+1,000 Poké', addMoney)">
                            {{ t('devTools.progress.money1k') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('+100,000 Poké', addBigMoney)">
                            {{ t('devTools.progress.money100k') }}
                        </button>
                    </section>
                    </div>
                    }
                    @case ('home') {
                    <div role="tabpanel" class="hub-panel" [id]="hubTabs.panelId('home')" [attr.aria-labelledby]="hubTabs.tabId('home')">
                    <section aria-labelledby="dev-sec-home">
                        <h3 class="debug-section" id="dev-sec-home">{{ t('devTools.section.home') }}</h3>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Plot granted', unlockPlot)">
                            {{ t('devTools.home.plot') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Deeds bought', buyAllDeeds)">
                            {{ t('devTools.home.deeds') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" data-testid="grant-every-piece" [attr.aria-pressed]="packHome.hasEveryPiece()" (click)="run('Every piece', toggleEveryPiece)">
                            {{ t('devTools.home.everyPiece') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Furniture granted', grantFurniture)">
                            {{ t('devTools.home.furniture') }}
                        </button>
                        <!-- Exclusive items have no source until EX-2 to EX-5 (#7091). -->
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            data-testid="grant-exclusive-items"
                            (click)="run('Exclusive items granted', grantExclusiveItems)">
                            {{ t('devTools.home.exclusiveItems') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Swatches granted', grantSwatches)">
                            {{ t('devTools.home.swatches') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Garden kit granted', grantGardenKit)">
                            {{ t('devTools.home.gardenKit') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" data-testid="dev-crafting-kit" (click)="run('Crafting kit granted', grantCraftingKit)">
                            {{ t('devTools.home.craftingKit') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Starter garden planted', plantGarden)">
                            {{ t('devTools.home.plant') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Garden day advanced', advanceGardenDay)">
                            {{ t('devTools.home.advanceDay') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="run('Night slept', sleepNight)">
                            {{ t('devTools.home.sleep') }}
                        </button>
                        <!-- Live controls + readout (owner 2026-11-04): applies at
                             once, in the 2D plot and the 3D camp alike. -->
                        <h4 class="debug-subsection">{{ t('devTools.home.gardenLive') }}</h4>
                        <app-debug-garden-panel />
                    </section>

                    <!-- Spinda's Café (#4264 item 13): only while the café is the
                         live scene, since every button but the unlock acts on it. -->
                    @if (inCafe()) {
                        <section aria-labelledby="dev-sec-cafe" data-testid="dev-cafe">
                            <h3 class="debug-section" id="dev-sec-cafe">{{ t('devTools.section.cafe') }}</h3>
                            <button type="button" libGameBtn variant="secondary" data-testid="dev-cafe-unlock" (click)="unlockCafe()">
                                {{ t('devTools.cafe.unlock') }}
                            </button>
                            <h4 class="debug-subsection">{{ t('devTools.cafe.runHeading') }}</h4>
                            <label class="range-label" for="dev-cafe-day">{{ t('devTools.cafe.dayLabel') }}</label>
                            <div class="range-row">
                                <input
                                    id="dev-cafe-day"
                                    type="range"
                                    libGameRange
                                    min="1"
                                    step="1"
                                    data-testid="dev-cafe-day"
                                    aria-describedby="dev-cafe-run-hint"
                                    [max]="cafeDays"
                                    [attr.aria-valuetext]="t('devTools.cafe.day', { day: cafeDay() })"
                                    [value]="cafeDay()"
                                    (input)="onCafeDay($event)" />
                                <span class="readout" aria-hidden="true">{{ cafeDay() }}</span>
                            </div>
                            <button
                                type="button"
                                libGameBtn variant="secondary"
                                data-testid="dev-cafe-start-run"
                                aria-describedby="dev-cafe-run-hint"
                                (click)="startCafeRun()">
                                {{ t('devTools.cafe.startRun', { day: cafeDay() }) }}
                            </button>
                            <p class="hint" id="dev-cafe-run-hint">{{ t('devTools.cafe.startRunHint', { day: cafeDay() }) }}</p>
                            <h4 class="debug-subsection">{{ t('devTools.cafe.serviceHeading') }}</h4>
                            <p class="hint" id="dev-cafe-service-hint">{{ t('devTools.cafe.serviceHint') }}</p>
                            <div class="cafe-slot" role="group" aria-labelledby="dev-cafe-size-label">
                                <span class="cafe-slot-label" id="dev-cafe-size-label">{{ t('devTools.cafe.groupSize') }}</span>
                                @for (row of cafeGroupSizes; track row.size) {
                                    <button
                                        type="button"
                                        libGameBtn variant="secondary"
                                        [attr.data-testid]="'dev-cafe-size-' + row.size"
                                        [attr.aria-pressed]="cafeGroupSize() === row.size"
                                        (click)="cafeGroupSize.set(row.size)">
                                        {{ t(row.labelKey) }}
                                    </button>
                                }
                            </div>
                            @for (seat of cafeSeats(); track seat) {
                                <div class="cafe-slot" role="group" [attr.aria-labelledby]="'dev-cafe-dish-' + seat">
                                    <span class="cafe-slot-label" [id]="'dev-cafe-dish-' + seat">{{ t('devTools.cafe.pickDish', { n: seat + 1 }) }}</span>
                                    <button
                                        type="button"
                                        libGameBtn variant="secondary"
                                        [attr.data-testid]="'dev-cafe-dish-' + seat + '-any'"
                                        [attr.aria-pressed]="cafeOrder()[seat] === ''"
                                        (click)="pickCafeDish(seat, '')">
                                        {{ t('devTools.cafe.anyDish') }}
                                    </button>
                                    @for (dish of cafeDishes(); track dish.id) {
                                        <button
                                            type="button"
                                            libGameBtn variant="secondary"
                                            [attr.data-testid]="'dev-cafe-dish-' + seat + '-' + dish.id"
                                            [attr.aria-pressed]="cafeOrder()[seat] === dish.id"
                                            (click)="pickCafeDish(seat, dish.id)">
                                            {{ t(dish.nameKey) }}
                                        </button>
                                    }
                                </div>
                            }
                            <button
                                type="button"
                                libGameBtn variant="secondary"
                                data-testid="dev-cafe-spawn"
                                aria-describedby="dev-cafe-service-hint"
                                (click)="spawnCafeGroup()">
                                {{ t('devTools.cafe.spawn') }}
                            </button>
                            <button
                                type="button"
                                libGameBtn variant="secondary"
                                data-testid="dev-cafe-close"
                                aria-describedby="dev-cafe-service-hint"
                                (click)="cafe({ kind: 'close' })">
                                {{ t('devTools.cafe.close') }}
                            </button>
                            <h4 class="debug-subsection">{{ t('devTools.cafe.wear') }}</h4>
                            <p class="hint" id="dev-cafe-wear-hint">{{ t('devTools.cafe.wearHint') }}</p>
                            @for (row of cafeSlots; track row.slot) {
                                <div class="cafe-slot" role="group" [attr.aria-labelledby]="'dev-cafe-slot-' + row.slot" aria-describedby="dev-cafe-wear-hint">
                                    <span class="cafe-slot-label" [id]="'dev-cafe-slot-' + row.slot">{{ t(row.labelKey) }}</span>
                                    @for (cosmetic of row.cosmetics; track cosmetic.id) {
                                        <button
                                            type="button"
                                            libGameBtn variant="secondary"
                                            [attr.data-testid]="'dev-cafe-wear-' + cosmetic.id"
                                            [attr.aria-pressed]="cafeWorn()[row.slot] === cosmetic.id"
                                            (click)="cafe({ kind: 'wear', id: cosmetic.id })">
                                            {{ t(cosmetic.nameKey) }}
                                        </button>
                                    }
                                </div>
                            }
                        </section>
                    }
                    </div>
                    }
                    @case ('world') {
                    <div role="tabpanel" class="hub-panel" [id]="hubTabs.panelId('world')" [attr.aria-labelledby]="hubTabs.tabId('world')">
                    <section aria-labelledby="dev-sec-time">
                        <h3 class="debug-section" id="dev-sec-time">{{ t('devTools.section.time') }}</h3>
                        <label class="range-label" for="dev-time-of-day">{{ t('story.settings.dev.timeLabel') }}</label>
                        <div class="range-row">
                            <input
                                id="dev-time-of-day"
                                type="range"
                                libGameRange
                                min="0"
                                max="23.5"
                                step="0.5"
                                aria-describedby="dev-time-hint"
                                [attr.aria-valuetext]="devHourClock() ?? t('story.settings.dev.timeLive')"
                                [value]="lighting.pinnedHour() ?? 12"
                                (input)="onDevHour($event)" />
                            <span class="readout" aria-hidden="true">{{ devHourClock() ?? t('story.settings.dev.timeLive') }}</span>
                        </div>
                        <button
                            type="button"
                            libGameBtn variant="secondary"
                            data-testid="dev-time-live"
                            aria-describedby="dev-time-hint"
                            [disabled]="lighting.pinnedHour() === undefined"
                            (click)="onDevHourLive()">
                            {{ t('story.settings.dev.timeLive') }}
                        </button>
                        <p id="dev-time-hint" class="hint">{{ t('story.settings.dev.timeHint') }}</p>
                        <div class="width-row" role="group" aria-labelledby="dev-square-weather-label" aria-describedby="dev-square-weather-hint">
                            <span class="width-label" id="dev-square-weather-label">{{ t('devTools.time.squareWeather') }}</span>
                            @for (row of squareWeatherRows; track row.id) {
                                <button
                                    type="button"
                                    libGameBtn
                                    variant="secondary"
                                    [attr.data-testid]="'dev-square-weather-' + row.id"
                                    [attr.aria-pressed]="storyDirector.squareWeatherPin() === row.pin"
                                    (click)="storyDirector.pinSquareWeather(row.pin)">
                                    {{ t(row.labelKey) }}
                                </button>
                            }
                        </div>
                        <p id="dev-square-weather-hint" class="hint">{{ t('devTools.time.squareWeatherHint') }}</p>
                    </section>

                    <!-- Owner R19: every track, where it plays, and the owner's
                         vibe notes. A lazy dialog (openMusicPage), like the
                         story browser: the listening pass stays out of the hub. -->
                    <section aria-labelledby="dev-sec-music">
                        <h3 class="debug-section" id="dev-sec-music">{{ t('devTools.section.music') }}</h3>
                        <button
                            type="button"
                            libGameBtn variant="secondary"
                            data-testid="open-music-page"
                            aria-describedby="dev-music-hint"
                            (click)="openMusicPage()">
                            {{ t('devTools.music.open') }}
                        </button>
                        <p class="hint" id="dev-music-hint">{{ t('devTools.music.openHint') }}</p>
                    </section>

                    <section aria-labelledby="dev-sec-dungeon">
                        <h3 class="debug-section" id="dev-sec-dungeon">{{ t('devTools.section.dungeon') }}</h3>
                        <p class="hint">{{ t('devTools.dungeon.onFloorOnly') }}</p>
                        <button type="button" libGameBtn variant="secondary" (click)="dungeon('nextFloor')">
                            {{ t('devTools.dungeon.nextFloor') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="dungeon('bossFloor')">
                            {{ t('devTools.dungeon.bossFloor') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" (click)="dungeon('generator')">
                            {{ t('devTools.dungeon.generator') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" data-testid="dev-dungeon-defeat-all" (click)="dungeon('defeatAll')">
                            {{ t('devTools.dungeon.defeatAll') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" data-testid="dev-arrange-hud" (click)="arrangeHud()">
                            {{ t('dungeon.hud.arrange.open') }}
                        </button>
                        <ng-container *ngTemplateOutlet="toggleRows; context: { $implicit: dungeonToggles }" />
                    </section>
                    </div>
                    }
                    @case ('previews') {
                    <div role="tabpanel" class="hub-panel" [id]="hubTabs.panelId('previews')" [attr.aria-labelledby]="hubTabs.tabId('previews')">
                    <!-- Plain buttons, not a second tab strip: two strips would both
                         answer LB/RB, which belong to the tabs above. -->
                    <div class="width-row" role="group" aria-labelledby="dev-previews-label">
                        <span class="width-label" id="dev-previews-label">{{ t('devTools.previews.label') }}</span>
                        @for (row of previewRows; track row.id) {
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                class="chrome"
                                [attr.data-testid]="'dev-preview-' + row.id"
                                [attr.aria-pressed]="previewTab() === row.id"
                                (click)="setPreviewTab(row.id)">
                                {{ t(row.labelKey) }}
                            </button>
                        }
                    </div>
                    @switch (previewTab()) {
                        @case ('models') {
                        <section aria-labelledby="dev-sec-models">
                            <h3 class="debug-section" id="dev-sec-models">{{ t('devTools.previews.models') }}</h3>
                            <!-- Any one 3D model by name (owner ask 2026-11-20): a CDK
                                 dialog, so the hub closes as it opens. -->
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                data-testid="open-model-viewer"
                                aria-describedby="dev-model-viewer-hint"
                                (click)="openModelViewer()">
                                {{ t('devTools.home.modelViewer') }}
                            </button>
                            <p class="hint" id="dev-model-viewer-hint">{{ t('devTools.home.modelViewerHint') }}</p>
                        </section>
                        }
                        @case ('rooms') {
                        <section aria-labelledby="dev-sec-rooms">
                            <h3 class="debug-section" id="dev-sec-rooms">{{ t('packRooms.title') }}</h3>
                            <!-- The pack's arranged rooms in the game's 3D room
                                 (owner ask 2026-12-20): a CDK dialog, so the hub closes. -->
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                data-testid="open-pack-room"
                                aria-describedby="dev-rooms-hint"
                                (click)="openPackRoom()">
                                {{ t('packRooms.open') }}
                            </button>
                            <p class="hint" id="dev-rooms-hint">{{ t('packRooms.hint') }}</p>
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                data-testid="open-wares-preview"
                                aria-describedby="dev-wares-hint"
                                (click)="openWaresPreview()">
                                {{ t('packRooms.wares.open') }}
                            </button>
                            <p class="hint" id="dev-wares-hint">{{ t('packRooms.wares.hint') }}</p>
                        </section>
                        }
                        @case ('pieces') {
                        <section aria-labelledby="dev-sec-pieces">
                            <h3 class="debug-section" id="dev-sec-pieces">{{ t('devTools.previews.pieces') }}</h3>
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                data-testid="open-pack-board"
                                aria-describedby="dev-pieces-hint"
                                (click)="openPackBoard()">
                                {{ t('devTools.previews.piecesOpen') }}
                            </button>
                            <p class="hint" id="dev-pieces-hint">{{ t('devTools.previews.piecesHint') }}</p>
                        </section>
                        }
                        @case ('furniture3d') {
                        <section aria-labelledby="dev-sec-furniture3d">
                            <h3 class="debug-section" id="dev-sec-furniture3d">{{ t('devTools.previews.furniture3d') }}</h3>
                            <!-- Every furniture row's 3D draw in a room and a yard, for
                                 the operator making models/<id>.glb files. -->
                            @defer (on immediate) {
                                <app-debug-furniture-3d-panel />
                            } @placeholder {
                                <p class="hint">{{ t('devTools.previews.loading') }}</p>
                            }
                        </section>
                        }
                        @case ('sprites') {
                        <section aria-labelledby="dev-sec-pokemon">
                            <h3 class="debug-section" id="dev-sec-pokemon">{{ t('devTools.section.pokemon') }}</h3>
                            <!-- Any species, any animation, through the game's own
                                 sprite code (owner request 2026-11-14). A CDK dialog,
                                 so the hub closes as it opens. -->
                            <app-sprite-viewer-entry [hint]="false" (opened)="steppedAside()" />
                            <p class="hint">
                                {{ t('devTools.pokemon.viewerHint') }}
                                <kbd class="hotkey" [attr.aria-label]="t('devTools.hotkey', { key: 'V' })">V</kbd>
                            </p>
                            <!-- Any species in any cosmetics, all eight facings side by
                                 side (owner, 2026-12-02). A lazy dialog
                                 (openCosmeticsPreview), so the hub closes as it opens. -->
                            <button
                                type="button"
                                libGameBtn variant="secondary"
                                data-testid="open-cosmetics-preview"
                                aria-describedby="dev-cosmetics-hint"
                                (click)="openCosmeticsPreview()">
                                {{ t('devTools.pokemon.cosmetics') }}
                            </button>
                            <p class="hint" id="dev-cosmetics-hint">{{ t('devTools.pokemon.cosmeticsHint') }}</p>
                        </section>
                        }
                        @case ('maps') {
                        <section aria-labelledby="dev-sec-maps">
                            <h3 class="debug-section" id="dev-sec-maps">{{ t('devTools.section.maps') }}</h3>
                            <button type="button" libGameBtn variant="secondary" data-testid="open-map-browser" (click)="openMapBrowser()">
                                {{ t('devTools.maps.browser') }}
                            </button>
                            <p class="hint">{{ t('devTools.maps.browserHint') }}</p>
                            <!-- Dev and e2e builds only (zoneDevToolsOpen): NOT the
                                 admin-in-production path that opens the rest. -->
                            @if (zoneBrowserAllowed) {
                                <button type="button" libGameBtn variant="secondary" [attr.aria-pressed]="zoneBrowserOpen()" (click)="toggleZoneBrowser()">
                                    {{ t('devTools.maps.zoneBrowser') }}
                                </button>
                                <p class="hint">{{ t('devTools.maps.zoneBrowserHint') }}</p>
                            }
                            <ng-container *ngTemplateOutlet="toggleRows; context: { $implicit: mapsToggles }" />
                            <div class="cafe-slot" role="group" aria-labelledby="dev-season-label">
                                <span class="cafe-slot-label" id="dev-season-label">{{ t('devTools.season.label') }}</span>
                                @for (row of seasonRows; track row.labelKey) {
                                    <button
                                        type="button"
                                        libGameBtn variant="secondary"
                                        [attr.data-testid]="'dev-season-' + (row.season ?? 'calendar')"
                                        [attr.aria-pressed]="season() === row.season"
                                        (click)="setSeason(row.season)">
                                        {{ t(row.labelKey) }}
                                    </button>
                                }
                            </div>
                        </section>
                        }
                        @case ('assets') {
                        <section aria-labelledby="dev-sec-assets">
                            <h3 class="debug-section" id="dev-sec-assets">{{ t('devTools.previews.assets') }}</h3>
                            <p class="hint">{{ t('devTools.previews.assetsHint') }}</p>
                            <button type="button" libGameBtn variant="secondary" [attr.aria-pressed]="assetMapOpen()" (click)="toggleAssetMap()">
                                {{ t('devTools.assets.map') }}
                            </button>
                            <!-- The map's moving half (doc 30 §4): every sheet PLAYED
                                 in the hub at game scale, which a table of img
                                 elements cannot do. -->
                            <button type="button" libGameBtn variant="secondary" [attr.aria-pressed]="gallery.open()" (click)="toggleGallery()">
                                {{ t('devTools.assets.gallery') }}
                            </button>
                        </section>
                        }
                    }
                    </div>
                    }
                    @case ('system') {
                    <div role="tabpanel" class="hub-panel" [id]="hubTabs.panelId('system')" [attr.aria-labelledby]="hubTabs.tabId('system')">
                    <div class="width-row" role="group" aria-labelledby="dev-width-label">
                        <span class="width-label" id="dev-width-label">{{ t('devTools.width.label') }}</span>
                        @for (row of widthRows; track row.id) {
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                class="chrome"
                                [attr.data-testid]="'dev-tools-width-' + row.id"
                                [attr.aria-pressed]="width() === row.id"
                                (click)="setWidth(row.id)">
                                {{ t(row.labelKey) }}
                            </button>
                        }
                    </div>

                    <section aria-labelledby="dev-sec-network">
                        <h3 class="debug-section" id="dev-sec-network">{{ t('devTools.section.network') }}</h3>
                        <ng-container *ngTemplateOutlet="toggleRows; context: { $implicit: networkToggles }" />
                        <p class="hint" data-testid="dev-sprite-meter">
                            {{ t(spriteMeterOn ? 'devTools.network.meterOn' : 'devTools.network.meterOff') }}
                        </p>
                        <p class="hint">{{ t('devTools.assets.baseHint', { base: assetBase }) }}</p>
                        <!-- Doc 47 P4-7: one frame's render-node tree, the same
                             capture as __pmdTestApi.renderGraph(), with repeated
                             siblings folded. Too long for the panel, so it goes
                             to the console and the clipboard, and the status line
                             says how big it was and whether the clipboard took it. -->
                        <button type="button" libGameBtn variant="secondary" (click)="dumpRenderGraph()">
                            {{ t('devTools.assets.renderGraph') }}
                        </button>
                    </section>

                    <section aria-labelledby="dev-sec-session">
                        <h3 class="debug-section" id="dev-sec-session">{{ t('devTools.section.session') }}</h3>
                        <button type="button" libGameBtn variant="secondary" (click)="reload()">{{ t('devTools.session.reload') }}</button>
                        <button type="button"
                            libGameBtn variant="secondary"
                            class="danger"
                            data-testid="reset-all-but-team"
                            (click)="teamResetArmed() ? run('Progress reset', resetAllButTeam) : teamResetArmed.set(true)">
                            {{ t(teamResetArmed() ? 'devTools.session.resetTeamArmed' : 'devTools.session.resetTeam') }}
                        </button>
                        <button type="button"
                            libGameBtn variant="secondary"
                            class="danger"
                            (click)="wipeArmed() ? run('Save wiped', wipeSave) : wipeArmed.set(true)">
                            {{ t(wipeArmed() ? 'devTools.session.wipeArmed' : 'devTools.session.wipe') }}
                        </button>
                    </section>
                    </div>
                    }
                }

                <div class="debug-status" role="status">{{ status() }}</div>
            </div>
            @if (assetMapOpen()) {
                <app-debug-asset-map (closed)="assetMapOpen.set(false)" (openMusic)="openMusicPage()" />
            }
            <!-- Deferred so its 452-row table and map code stay out of the
                 main chunk; the gate is checked again here, not just on the
                 button. -->
            @if (zoneBrowserAllowed && zoneBrowserOpen()) {
                @defer (on immediate) {
                    <app-debug-zone-browser (closed)="zoneBrowserOpen.set(false)" />
                }
            }
        }
        <!-- The hub folded to its tab: the game has the keys and the pad
             back, and the tab (or F3) opens the hub as it was. -->
        @if (tools.hubMinimized()) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="hub-tab"
                data-testid="dev-tools-tab"
                [attr.aria-label]="t('devTools.restoreLabel')"
                (click)="restore()">
                {{ t('devTools.restore') }}
            </button>
        }
        <!-- OUTSIDE the hub block on purpose. The gallery gates the square's
             own input while it is up (the walker must not run off while the
             owner types in the filter box), so it has to be closed by its own
             Close button — tucking it inside the hub block would let F3 hide
             it with the gate still on. It is also the one panel worth keeping
             open with the hub dismissed. -->
        @if (galleryAllowed() && gallery.open()) {
            <app-debug-asset-gallery />
        }
    `,
    styles: [
        `
            /* A canvas sibling (phaser-game.component.html): nothing scales
               it, so ONE font size is magnified off --ui-magnification and
               every other length is em off it (ui-scale.config.ts). 13.5px
               at 1080p. The panel's width is the chosen preset's count of
               that em (--dev-hub-cols, DEV_HUB_WIDTHS), never wider than
               the viewport less its margins, so a phone gets the whole
               width. It is a length the side panels (asset map, zone
               browser, gallery) read, so they sit to its right at any
               magnification. */
            :host {
                position: fixed;
                top: 0;
                left: 0;
                z-index: var(--pmd-z-dev-tools, 950);
                --dev-hub-font: max(12px, calc(4.5px * var(--ui-magnification, 3)));
                font-size: max(12px, calc(4.5px * var(--ui-magnification, 3)));
                --dev-hub-width: min(calc(var(--dev-hub-cols, 38) * var(--dev-hub-font)), calc(100vw - 24px));
                --dev-hub-right: calc(24px + var(--dev-hub-width));
            }

            .debug-panel {
                position: fixed;
                top: 12px;
                left: 12px;
                width: var(--dev-hub-width);
                max-width: calc(100vw - 24px);
                box-sizing: border-box;
                background: rgba(10, 14, 26, 0.96);
                border: 2px solid #4a5a7a;
                border-radius: 6px;
                padding: 0.75em;
                font-family: monospace;
                line-height: 1.35;
                color: #d8e0f0;
                display: flex;
                flex-direction: column;
                gap: 0.3em;
                pointer-events: auto;
                /* Taller than any viewport: without a scroll region the last
                   sections sat off the bottom, out of reach of a pointer.
                   This is real screen px and the viewport is the bound. */
                max-height: calc(100dvh - 24px);
                overflow-y: auto;
            }

            /* Every entry the same: full width, the panel's own font, text
               left and wrapped, never clipped. The sprite viewer's entry is
               its own component and says the same in its own styles. */
            .debug-panel button {
                font: inherit;
                text-align: left;
                min-height: 24px;
                width: 100%;
                white-space: normal;
                height: auto;
            }

            section {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .debug-title {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 6px;
                margin-bottom: 2px;
            }

            .debug-title h2 {
                margin: 0;
                font-size: 1.15em;
                color: #ffd76a;
            }

            /* Minimize, Close and the width presets: their own size, not
               the full-width rows every other entry is. */
            .debug-panel .chrome {
                width: auto;
                flex: 0 0 auto;
            }

            .title-actions {
                display: flex;
                gap: 6px;
                margin-left: auto;
            }

            /* Six tabs as two even rows of three at the default width. */
            .hub-tabs {
                margin: 0.25em 0;
                --pmd-tab-flex: 1 1 30%;
            }

            .hub-panel {
                display: flex;
                flex-direction: column;
                gap: 0.3em;
            }

            .width-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px 6px;
                margin-bottom: 2px;
            }

            .width-label {
                color: #aab4c8;
                font-size: 0.9em;
            }

            /* The folded hub: a tab on the left edge, halfway down, clear of
               the top-left corner the story slot's banner holds. On a phone
               held upright the middle of the screen is the touch deck, so
               there it sits at the top right of the canvas strip instead. */
            .hub-tab {
                position: fixed;
                left: 0;
                top: 50%;
                transform: translateY(-50%);
                font-family: monospace;
                font-size: 1em;
                line-height: 1.2;
                min-height: 24px;
                min-width: 24px;
                padding: 0.5em 0.75em;
                border-radius: 0 6px 6px 0;
                pointer-events: auto;
            }

            @media (orientation: portrait) and (pointer: coarse) {
                .hub-tab {
                    top: max(8px, env(safe-area-inset-top));
                    right: max(8px, env(safe-area-inset-right));
                    left: auto;
                    transform: none;
                    border-radius: 6px;
                }
            }

            .hint-inline {
                color: #aab4c8;
            }

            .hint {
                margin: 0 0 2px;
                color: #aab4c8;
                font-size: 0.9em;
            }

            /* The asset-base override is invisible once the URL is gone —
               and a forgotten one means judging the WRONG assets, so it is
               stated in the header, not buried in a section. */
            .debug-override {
                display: flex;
                flex-direction: column;
                gap: 4px;
                border: 1px solid #7a6a3a;
                background: #2a2412;
                border-radius: 4px;
                padding: 4px 6px;
                color: #ffd76a;
                word-break: break-all;
            }

            .debug-section {
                margin: 8px 0 0;
                color: #c8d0e0;
                text-transform: uppercase;
                font-size: 0.9em;
                letter-spacing: 0.08em;
            }

            .debug-subsection {
                margin: 6px 0 0;
                font-size: 0.9em;
                color: #c8d0e0;
            }

            .toggle-row {
                display: flex;
                align-items: center;
                gap: 6px;
                min-height: 24px;
            }

            .toggle-label {
                flex: 1;
            }

            .hotkey {
                font: inherit;
                padding: 0 4px;
                border: 1px solid #6a7a9a;
                border-radius: 3px;
                color: #ffd76a;
            }

            .range-row {
                display: flex;
                align-items: center;
                gap: 6px;
            }

            .range-row input {
                flex: 1;
            }

            .readout {
                min-width: 5ch;
                text-align: right;
                font-variant-numeric: tabular-nums;
            }

            .danger {
                color: #ffb4b4;
            }

            .cafe-slot {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .cafe-slot-label {
                color: #aab4c8;
                font-size: 0.9em;
            }

            .debug-status {
                margin-top: 6px;
                color: #9fe8a8;
                min-height: 1.2em;
            }
        `,
    ],
})
export class DebugMenuComponent {
    protected readonly t = injectText();
    protected readonly inputDevice = inject(InputDeviceService);
    private readonly assets = inject(AssetService);
    private readonly save = inject(SaveService);
    protected readonly packHome = inject(PackHomeService);
    private readonly runs = inject(DungeonRunService);
    private readonly hudArrange = inject(HudArrangeService);
    private readonly sync = inject(SyncService);
    private readonly crafting = inject(CraftingService);
    private readonly prizeHome = inject(PrizeHomeLoader);
    private readonly progress = inject(ProgressService);
    private readonly progression = inject(ProgressionService);
    private readonly storyState = inject(StoryStateService);
    private readonly db = inject(DatabaseService);
    private readonly deeds = inject(HomeDeedsService);
    protected readonly gallery = inject(AssetGalleryService);
    private readonly garden = inject(GardenService);
    private readonly scenes = inject(SceneService);
    private readonly cafeRecords = inject(RestaurantRecordsService);
    private readonly kitchenSession = inject(RestaurantSessionService);
    protected readonly tools = inject(DebugToolsService);
    private readonly dialogs = inject(DialogService);
    protected readonly lighting = inject(TownLightingService);
    protected readonly storyDirector = inject(StoryDirectorService);
    protected readonly squareWeatherRows = SQUARE_WEATHER_ROWS;
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);

    /** Top of the rank ladder — named on the button so the two never drift. */
    protected readonly topRank = RANK_TIERS[RANK_TIERS.length - 1];

    /** The open tab and preview kind, remembered in this browser. */
    protected readonly hubTab = signal<DevHubTab>(readStored(DEV_HUB_TAB_KEY, DEV_HUB_TABS, 'story'));
    protected readonly previewTab = signal<DevPreviewTab>(
        readStored(DEV_PREVIEW_TAB_KEY, DEV_PREVIEW_TABS.filter(id => !PACK_PREVIEWS.has(id) || isDevMode()), 'models'),
    );
    /** The pack board is on a developer's machine: only the dev build lists it. */
    protected readonly previewRows = PREVIEW_ROWS.filter(row => !PACK_PREVIEWS.has(row.id) || isDevMode());
    protected readonly hubTabRows = computed<readonly PmdTab<DevHubTab>[]>(() =>
        DEV_HUB_TABS.map(key => ({ key, label: this.t(HUB_TAB_KEYS[key]) })),
    );

    protected readonly widthRows = WIDTH_ROWS;
    /** The panel's width preset, remembered in this browser. */
    protected readonly width = signal<DevHubWidth>(readHubWidth());
    protected readonly widthCols = computed(() => DEV_HUB_WIDTHS[this.width()]);

    protected readonly dungeonToggles = DUNGEON_TOGGLES;
    protected readonly mapsToggles = MAPS_TOGGLES;
    protected readonly seasonRows = SEASON_ROWS;
    /** The season the camps are held in, or null: the week's. */
    protected readonly season = signal(pinnedSeason());
    protected readonly networkToggles = NETWORK_TOGGLES;

    /** The Café section is up while the café is the live scene (`isCafeScene`). */
    protected readonly inCafe = computed(() => isCafeScene(this.scenes.currentScene()));
    protected readonly cafeDays = CAFE_DEV_DAYS;
    /** The day *Start a run* starts on. */
    protected readonly cafeDay = signal(1);
    protected readonly cafeSlots = CAFE_SLOT_ROWS;
    /** Spawn group's sizes: a customer group is one or two. */
    protected readonly cafeGroupSizes = [
        { size: 1, labelKey: 'devTools.cafe.groupOne' },
        { size: CAFE_DEV_GROUP_MAX, labelKey: 'devTools.cafe.groupTwo' },
    ] as const;
    protected readonly cafeGroupSize = signal<number>(1);
    /** Each seat's picked dish, `''` for the kitchen's own pick. */
    protected readonly cafeOrder = signal<readonly string[]>(Array.from({ length: CAFE_DEV_GROUP_MAX }, () => ''));
    protected readonly cafeSeats = computed(() => Array.from({ length: this.cafeGroupSize() }, (_, i) => i));
    /** Today's cook menu in the running service (none outside one): what a dev group may order. */
    protected readonly cafeDishes = computed(() => {
        const state = this.kitchenSession.state();
        return (state ? cookMenu(state) : []).map(id => ({ id, nameKey: getDish(id)?.nameKey ?? id }));
    });
    /** The cosmetic worn in each slot, defaults included: the pressed button. */
    protected readonly cafeWorn = computed(() => {
        const style = cafeStyle(this.cafeRecords.record());
        return { awning: style.awning.id, cloth: style.cloth.id, sign: style.sign.id } satisfies Record<CafeCosmeticSlot, string>;
    });

    /**
     * The asset gallery's own render gate. It is opened from the hub, and in
     * the e2e build by `__pmdTestApi.gallery.open` with no flag, so it also
     * renders under the e2e-hooks switch (`isDevMode() || debugHooks`),
     * which this change leaves alone.
     */
    protected readonly galleryAllowed = computed(
        () => isDevMode() || environment.debugHooks || this.tools.canUseDevTools(),
    );

    protected readonly status = signal<string | null>(null);
    protected readonly wipeArmed = signal(false);
    protected readonly teamResetArmed = signal(false);
    protected readonly assetMapOpen = signal(false);
    protected readonly zoneBrowserOpen = signal(false);

    /**
     * The zone browser's own gate (`zoneDevToolsOpen`): a dev build or the
     * e2e build's `debugHooks`, and never the developer gate alone — an
     * admin in production gets the hub but not this panel.
     */
    protected readonly zoneBrowserAllowed = zoneDevToolsOpen();

    /** The staging base in force (doc 30 §3.4), or null for the real CDN. */
    protected readonly assetOverride = signal(this.assets.getBaseOverride());
    /** The base every asset is read from right now. */
    protected readonly assetBase = this.assets.getAssetUrl('').replace(/\/+$/, '');
    /** The sprite load meter is decided once, at boot (a dev build, or the flag). */
    protected readonly spriteMeterOn = spriteLoadMeter.isEnabled();

    /** Where focus was before the hub opened, to hand it back on close. */
    private returnFocus: HTMLElement | null = null;

    constructor() {
        // While the hub is up it holds the pad and the walker (a fixed panel,
        // not a CDK pane, so it says so itself): the d-pad walks its
        // controls, B closes it, and nothing underneath moves or opens.
        effect(onCleanup => {
            if (!this.tools.hubOpen()) return;
            const release = untracked(() => {
                this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                const claim = this.dialogs.claimInput({ element: this.host.nativeElement, cancel: () => this.close() });
                const modal = this.dialogs.holdModal();
                return () => {
                    claim();
                    modal();
                };
            });
            // Focus starts on the hub's heading once it has rendered, so the
            // keyboard and the pad begin inside it.
            afterNextRender(
                () => this.host.nativeElement.querySelector<HTMLElement>('#dev-tools-title')?.focus(),
                { injector: this.injector },
            );
            onCleanup(() => {
                release();
                this.assetMapOpen.set(false);
                this.zoneBrowserOpen.set(false);
                this.wipeArmed.set(false);
                this.status.set(null);
                const back = this.returnFocus;
                this.returnFocus = null;
                if (back?.isConnected) back.focus();
            });
        });
    }

    protected close(): void {
        this.tools.closeHub();
    }

    /** Fold to the tab: the hub hands the keys and the pad back, and focus goes where it was. */
    protected minimize(): void {
        this.tools.minimizeHub();
    }

    /** The tab: the hub as it was. */
    protected restore(): void {
        this.tools.openHub();
    }

    protected setHubTab(tab: DevHubTab): void {
        this.hubTab.set(tab);
        writeStored(DEV_HUB_TAB_KEY, tab);
    }

    protected setPreviewTab(tab: DevPreviewTab): void {
        this.previewTab.set(tab);
        writeStored(DEV_PREVIEW_TAB_KEY, tab);
    }

    protected setWidth(width: DevHubWidth): void {
        this.width.set(width);
        writeHubWidth(width);
    }

    /** A switch's checkbox. */
    protected setSeason(season: CampSeason | null): void {
        pinSeason(season);
        this.season.set(season);
    }

    protected onSwitch(id: DevToolToggle, event: Event): void {
        const box = event.target as HTMLInputElement;
        if (!this.tools.setToggle(id, box.checked)) box.checked = this.tools.stored(id);
    }

    /**
     * The two asset panels and the zone browser share the column to the
     * right of this menu, so only one of them is up at a time — two
     * overlapping fixed panels is the bug, not a layout to solve.
     */
    protected toggleAssetMap(): void {
        const next = !this.assetMapOpen();
        this.assetMapOpen.set(next);
        if (next) {
            this.gallery.setOpen(false);
            this.zoneBrowserOpen.set(false);
        }
    }

    protected toggleGallery(): void {
        const next = !this.gallery.open();
        this.gallery.setOpen(next);
        if (next) {
            this.assetMapOpen.set(false);
            this.zoneBrowserOpen.set(false);
        }
    }

    protected toggleZoneBrowser(): void {
        const next = !this.zoneBrowserOpen();
        this.zoneBrowserOpen.set(next);
        if (next) {
            this.assetMapOpen.set(false);
            this.gallery.setOpen(false);
        }
    }

    /**
     * Drop the override and reload. The base is read once at boot, so
     * nothing short of a reload can put this client back on the CDN.
     */
    protected clearAssetOverride(): void {
        try {
            window.localStorage.removeItem(ASSET_BASE_OVERRIDE_KEY);
        } catch {
            /* storage disabled — the reload below still drops a ?assets= URL */
        }
        const url = new URL(window.location.href);
        url.searchParams.delete('assets');
        window.location.replace(url.toString());
    }

    /**
     * Record the next frame's render graph and hand it over. Not `run()`:
     * that one's status promises "applies on next scene entry", and this
     * changes nothing.
     */
    protected async dumpRenderGraph(): Promise<void> {
        this.wipeArmed.set(false);
        const game = this.scenes.getCurrentScene()?.game;
        if (!game) {
            this.status.set('✖ Render graph: no scene yet');
            return;
        }
        try {
            const graph = await captureRenderGraph(game);
            const compact = compactRenderGraph(graph);
            console.info(`[Dev tools] render graph, one frame:\n${compact}`);
            const copied = await copyText(compact, document);
            this.status.set(
                `✔ Render graph: ${renderGraphNodeCount(graph)} nodes in ` +
                    `${renderGraphNodeCount(compact)} lines — in the console` +
                    (copied ? ' and on the clipboard' : ' (the clipboard refused)'),
            );
        } catch (error) {
            this.status.set(`✖ Render graph: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    /** A dialog opened from the hub (sprite viewer, a browser): the hub steps aside for it. */
    protected steppedAside(): void {
        this.close();
    }

    /** Story → the story browser on one of its tabs: the hub closes, so the browser has the screen. */
    protected openStoryBrowser(tab: StoryDevTab): void {
        this.close();
        void openStoryDevPanel(this.dialogs, { tab });
    }

    /** Home and garden → Model viewer: the hub closes, so the viewer has the pad. */
    protected async openModelViewer(): Promise<void> {
        if (await openModelViewer(this.dialogs, this.tools)) this.close();
    }

    /** Previews → Furnished rooms: the hub closes, so the page has the pad. */
    protected async openPackRoom(): Promise<void> {
        if (await openPackRoom(this.dialogs, this.tools)) this.close();
    }

    /** Previews → Furnished rooms → Sudowoodo's Wares: likewise. */
    protected async openWaresPreview(): Promise<void> {
        if (await openWaresPreview(this.dialogs, this.tools)) this.close();
    }

    /** Pokémon → Cosmetics preview (owner, 2026-12-02): the hub closes, so the page has the pad. */
    protected async openCosmeticsPreview(): Promise<void> {
        if (await openCosmeticsPreview(this.dialogs, this.tools)) this.close();
    }

    /** Music → Music page (owner R19): the hub closes, so the page has the pad. */
    protected async openMusicPage(): Promise<void> {
        if (await openMusicPage(this.dialogs, this.tools)) this.close();
    }

    /** Maps → Map browser: the hub closes, so the preview has the screen. */
    protected openPackBoard(): void {
        window.open(PACK_BOARD_URL, '_blank', 'noopener');
    }

    protected async openMapBrowser(): Promise<void> {
        this.close();
        const { MapBrowserDialogComponent } = await import(
            '../dialog/map-browser-dialog/map-browser-dialog.component'
        );
        this.dialogs.open(MapBrowserDialogComponent);
    }

    /**
     * A dungeon button (`dungeon-dev-actions.ts`): next floor, boss floor,
     * the generator, defeat every enemy. Off a floor it says so; one that
     * opens a dialog closes the hub so the dialog has the pad, and so does
     * defeating every enemy, whose faints, recruit offers and boss outro
     * are for the player to watch and answer.
     */
    protected dungeon(action: DungeonDevAction): void {
        this.wipeArmed.set(false);
        const refusal = runDungeonDevAction(this.scenes.getCurrentScene(), action);
        if (refusal) {
            this.status.set(`✖ ${this.t(REFUSAL_KEYS[refusal])}`);
            return;
        }
        const done = DONE_KEYS[action];
        if (!done) {
            this.close();
            return;
        }
        this.status.set(`✔ ${this.t(done)}`);
    }

    /** The dungeon HUD's arrange mode (doc 116 §7), which has the pad and the keys in the hub's place. */
    protected arrangeHud(): void {
        this.wipeArmed.set(false);
        if (this.hudArrange.open()) this.close();
        else this.status.set(`✖ ${this.t(REFUSAL_KEYS['not-in-dungeon'])}`);
    }

    protected onCafeDay(event: Event): void {
        const day = Math.round(Number((event.target as HTMLInputElement).value));
        this.cafeDay.set(Math.max(1, Math.min(CAFE_DEV_DAYS, Number.isFinite(day) ? day : 1)));
    }

    /**
     * Café → *Unlock everything* (`RestaurantRecordsService.devUnlockEverything`).
     * Not `run()`: the café reads its record at once, so "applies on next
     * scene entry" would be wrong.
     */
    protected async unlockCafe(): Promise<void> {
        this.wipeArmed.set(false);
        try {
            const record = await this.cafeRecords.devUnlockEverything();
            this.status.set(
                `✔ ${this.t('devTools.cafe.unlocked', {
                    level: cafeLevel(record.xp),
                    dishes: unlockedDishes(record).length,
                    layouts: record.blueprints.length,
                    records: record.records?.length ?? 0,
                    cosmetics: record.cosmetics?.owned.length ?? 0,
                })}`,
            );
        } catch (error) {
            console.error('[Dev tools] café unlock', error);
            this.status.set(`✖ ${this.t('devTools.cafe.unlockFailed')}`);
        }
    }

    protected pickCafeDish(seat: number, dish: string): void {
        this.cafeOrder.update(order => order.map((was, i) => (i === seat ? dish : was)));
    }

    /**
     * Café → *Spawn group*: the picked size, each seat's dish (one the cook
     * menu no longer lists, after a new day, goes back to the kitchen's pick).
     */
    protected spawnCafeGroup(): Promise<void> {
        const menu = new Set(this.cafeDishes().map(dish => dish.id));
        const order = this.cafeOrder()
            .slice(0, this.cafeGroupSize())
            .map(dish => (menu.has(dish) ? dish : ''));
        return this.cafe({ kind: 'spawn', order });
    }

    protected startCafeRun(): Promise<void> {
        return this.cafe({ kind: 'startRun', day: this.cafeDay() });
    }

    /**
     * A café button on the live scene (`cafe-dev-actions.ts`). A started run
     * closes the hub, so its planning panel has the pad, and so does an ended
     * service, for its results.
     */
    protected async cafe(action: CafeDevAction): Promise<void> {
        this.wipeArmed.set(false);
        if (action.kind === 'startRun') this.status.set(this.t('devTools.cafe.planting', { day: action.day }));
        const refusal = this.tools.canUseDevTools()
            ? await runCafeDevAction(this.scenes.getCurrentScene(), action)
            : 'gate';
        if (refusal) {
            this.status.set(`✖ ${this.t(CAFE_REFUSAL_KEYS[refusal], { days: CAFE_DEV_DAYS })}`);
            return;
        }
        if (action.kind === 'startRun') {
            this.status.set(`✔ ${this.t('devTools.cafe.started', { day: action.day })}`);
            this.close();
            return;
        }
        if (action.kind === 'spawn') {
            this.status.set(`✔ ${this.t('devTools.cafe.spawned', { count: action.order.length })}`);
            return;
        }
        if (action.kind === 'close') {
            // The day's results come up: the hub gives them the pad.
            this.status.set(`✔ ${this.t('devTools.cafe.closed')}`);
            this.close();
            return;
        }
        const cosmetic = getCafeCosmetic(action.id);
        this.status.set(`✔ ${this.t('devTools.cafe.worn', { name: cosmetic ? this.t(cosmeticKey(cosmetic.id)) : action.id })}`);
    }

    /** The pinned hour as a clock (19:30); null on the live clock. */
    protected devHourClock(): string | null {
        const hour = this.lighting.pinnedHour();
        if (hour === undefined) return null;
        const whole = Math.floor(hour);
        return `${String(whole).padStart(2, '0')}:${hour - whole >= 0.5 ? '30' : '00'}`;
    }

    protected onDevHour(event: Event): void {
        this.lighting.setDevHour(Number((event.target as HTMLInputElement).value));
    }

    protected onDevHourLive(): void {
        this.lighting.setDevHour(undefined);
    }

    /** F3: open or close the hub, wherever focus is. Behind a closed gate F3 is the browser's. */
    onToggle(event: Event): void {
        if (!this.tools.canUseDevTools()) return;
        event.preventDefault(); // browser default F3 = find
        // A held F3 is one press
        if (event instanceof KeyboardEvent && event.repeat) return;
        this.tools.toggleHub();
    }

    /**
     * Keys pressed INSIDE the hub are the hub's (owner 2026-11-04, testing
     * the garden over the 3D camp): Tab moves between its controls instead of
     * opening the town menu (a document listener), and SPACE / ENTER / the
     * arrows do not also reach the walker (Phaser listens on the window).
     * Escape closes it; F3 goes on to the toggle above. The 3D camera's own
     * keys are heard in the capture phase and are not affected.
     */
    protected keepKeys(event: KeyboardEvent): void {
        if (event.key === 'F3') return;
        if (event.key === 'Escape' && this.tools.hubOpen()) {
            event.preventDefault();
            this.close();
        }
        event.stopPropagation();
    }

    /** Run one action; report success/failure inline (actions may override the label). */
    protected async run(label: string, action: () => Promise<void | string>): Promise<void> {
        this.wipeArmed.set(false);
        this.teamResetArmed.set(false);
        try {
            const detail = await action();
            this.status.set(`✔ ${detail ?? label} — applies on next scene entry`);
        } catch (error) {
            console.error('[Debug menu]', label, error);
            this.status.set(`✖ ${label} failed (see console)`);
        }
    }

    protected readonly resetStoryAll = async (): Promise<void> => {
        await this.storyState.resetStory();
    };

    protected readonly resetStoryAct1 = async (): Promise<void> => {
        await this.storyState.resetStory('act1');
    };

    /** Clears a stuck board (2026-09-23) without touching the rest of the save. */
    protected readonly resetMissions = async (): Promise<string> => {
        const removed = await this.save.resetMissions();
        return `Missions reset (${removed} removed)`;
    };

    protected readonly resetProgress = async (): Promise<void> => {
        await this.progress.reset();
        await this.progression.refresh();
    };

    /**
     * Advance the progression one dungeon without playing it.
     *
     * "Next" is the lowest-index dungeon that is OPEN and not yet cleared —
     * not `getDungeonByIndex(highestUnlockedIndex)`, which was the chain's
     * definition and stopped being a definition when the web landed (doc 21
     * §3.3: `index` is an id, and `highestUnlockedIndex` is now a permissive
     * bound that may well name a dungeon in a region you have not reached).
     */
    protected readonly clearNextDungeon = async (): Promise<string> => {
        await this.progression.refresh();
        const def = DUNGEON_REGISTRY.find(
            d => this.progress.isUnlocked(d.id) && !this.progress.isCleared(d.id),
        );
        if (!def) throw new Error('Every open dungeon is already cleared');
        await this.progression.recordClear(def);
        return `Cleared ${def.displayName} (d${def.index})`;
    };

    /** Every dungeon cleared at once. */
    protected readonly clearAllDungeons = async (): Promise<string> => {
        for (const def of DUNGEON_REGISTRY) {
            await this.progress.markCleared(def.index, def.id);
        }
        await this.progression.refresh();
        return `Cleared all ${DUNGEON_REGISTRY.length} dungeons`;
    };

    /**
     * Jump to the top rank tier. This is the debug menu's answer to the
     * storage cap as much as to the badge: rank decides `bagSlots` and
     * `storageCap` (rank.config), so a Normal-rank save has 200 storage
     * spaces and cannot hold the furniture catalogue below. Several town
     * features gate on a rank tier too (town-features.ts).
     *
     * Goes through `awardRp`, not a profile patch, so the crossed tiers'
     * money lands and their prize items are QUEUED in the grant ledger the
     * way an earned rank-up queues them — they arrive at the next hub entry.
     */
    protected readonly maxRank = async (): Promise<string> => {
        const profile = await this.save.getProfile();
        const gap = Math.max(0, this.topRank.rpNeeded - profile.rankPoints);
        const { newRp, crossed } = await this.save.awardRp(gap);
        return `Rank ${this.topRank.name} — ${newRp} RP, ${crossed.length} tier(s) crossed`;
    };

    /** Back to the starting level — the "fresh game" team state. */
    protected readonly resetLevels = async (): Promise<void> => {
        const roster = await this.save.getRoster();
        for (const entry of roster) {
            await this.save.updateRosterEntry(entry.id, { level: 5, xp: 0 });
        }
    };

    protected readonly levelUp10 = (): Promise<string> => this.setTeamLevels(l => l + 10);

    protected readonly setLevel50 = (): Promise<string> => this.setTeamLevels(() => 50);

    /**
     * Re-level the whole roster, storage members included — the base and the
     * team are the same save, and a debug jump that skipped the bench would
     * be a trap the next time one is swapped in.
     *
     * `xp: 0` matches `resetLevels`: xp is progress WITHIN the level, so
     * carrying it across a jump means nothing. Stored movesets are left
     * alone; an entry with an empty `moves` array (how the roster is seeded)
     * derives a level-appropriate kit at dungeon entry, so it follows the
     * new level by itself.
     */
    private async setTeamLevels(next: (level: number) => number): Promise<string> {
        const roster = await this.save.getRoster();
        let changed = 0;
        for (const entry of roster) {
            const level = Math.max(1, Math.min(MAX_TEAM_LEVEL, Math.round(next(entry.level))));
            if (level === entry.level) continue;
            await this.save.updateRosterEntry(entry.id, { level, xp: 0 });
            changed++;
        }
        return `Leveled ${changed}/${roster.length} team member(s)`;
    }

    /**
     * Full PP for everyone. `pp` is parallel to `moves` and an ABSENT entry
     * reads as the move's max, so an empty array is "fully rested" for any
     * moveset — it cannot go stale against a kit that changes with level.
     */
    protected readonly restTeam = async (): Promise<string> => {
        const roster = await this.save.getRoster();
        for (const entry of roster) {
            await this.save.updateRosterEntry(entry.id, { pp: [] });
        }
        return `Rested ${roster.length} team member(s)`;
    };

    protected readonly addMoney = async (): Promise<void> => {
        await this.save.earnMoney(1000);
    };

    /** Enough to actually buy something — deeds alone cost 77,500. */
    protected readonly addBigMoney = async (): Promise<void> => {
        await this.save.earnMoney(100000);
    };

    // ─── base building (doc 22) ───

    /**
     * Hand over the west-road plot without Persian's cutscene (doc 22 §2).
     *
     * The scene does exactly two things — mark `square.plot` and stamp home
     * tier 0 — and `HomeDeedsService.healGrantedPlot()` is already the
     * second of them (it exists to repair saves that got the beat without
     * the tier). So this marks the beat and lets the heal do the stamping,
     * rather than writing `pmdHome` from here. Idempotent both times.
     */
    protected readonly unlockPlot = async (): Promise<string> => {
        await this.storyState.markBeat(PLOT_GRANT_BEAT);
        const granted = await this.deeds.healGrantedPlot();
        const tier = await this.deeds.ownedTier();
        return granted ? 'Plot granted (campsite, tier 0)' : `Plot already granted (tier ${tier})`;
    };

    /**
     * Walk the whole deed ladder — campsite → cabin → house → extension →
     * yard — so the editor has real rooms to decorate.
     *
     * Deeds are paid from the BANK (doc 22 §9), so the vault is topped up
     * first and every purchase still goes through `HomeDeedsService.buy`:
     * the gate check, `growHomeRooms` and the refund-on-failure all live
     * behind it, and reproducing them here would be a second implementation
     * of the one thing that must not disagree with itself.
     */
    protected readonly buyAllDeeds = async (): Promise<string> => {
        await this.unlockPlot();
        const owed = HOME_TIERS.reduce((sum, tier) => sum + tier.loanPoke, 0);
        const banked = (await this.save.getProfile()).bankMoney ?? 0;
        const short = Math.max(0, owed - banked);
        if (short > 0) {
            await this.save.earnMoney(short);
            await this.save.depositMoney(short);
        }
        const bought: number[] = [];
        // Bounded rather than `while (true)`: a `buy` that reported success
        // without advancing the tier would otherwise spin forever.
        for (let step = 0; step < HOME_TIERS.length; step++) {
            const next = await this.deeds.nextTier();
            if (!next) break;
            const result = await this.deeds.buy(next.tier);
            if (!result.ok) {
                return `Stopped at tier ${next.tier} (${result.reason}) — bought ${bought.length}`;
            }
            bought.push(next.tier);
        }
        return `Home at tier ${await this.deeds.ownedTier()} — bought ${bought.length} deed(s)`;
    };

    /**
     * One of every furniture row (doc 22 §5.1), which is what the base
     * editor's palette is built from (`HomeEditorStore.refreshCatalogue`
     * reads storage + bag and keeps the ids `FURNITURE_REGISTRY` knows).
     */
    protected readonly grantFurniture = (): Promise<string> =>
        this.grantEach(Object.keys(FURNITURE_REGISTRY), 'furniture');

    /**
     * A small fixed set of exclusive items (doc 88 §8 EX-1g, parent #7091):
     * one per EX-1 effect kind, the Grass family and Scizor's line, read
     * from the registry's `exclusive` rows (`exclusiveGrantSet`). Players
     * have no way to get one until EX-2 to EX-5, so this is how a tester
     * puts them in a bag. The label carries the count asked for, and
     * `grantEach`'s line says where each went.
     */
    protected readonly grantExclusiveItems = (): Promise<string> => {
        const ids = exclusiveGrantSet(ITEM_REGISTRY);
        return this.grantEach(ids, `${ids.length} exclusive items`);
    };

    /**
     * A bounded starter set of wallpapers and floors, not the catalogue:
     * `SWATCH_LIST` is two per dungeon atlas over 104 dungeons, and the
     * storeroom holds 64 at Normal rank. Wall + floor for the first four
     * dungeons covers the static (`atlas`) shape, and every `sheet` row is
     * included because those are the handful of ANIMATED swatches (doc 31
     * §2.2, D3) and there is no other cheap way to see one. A retired row is
     * left out: the editor would not list it.
     */
    protected readonly grantSwatches = (): Promise<string> => {
        const early = new Set(DUNGEON_REGISTRY.slice(0, 4).map(d => d.id));
        const ids = SWATCH_LIST.filter(
            s => (s.art.kind === 'sheet' && !s.retired) || early.has(s.dungeonId),
        ).map(s => s.id);
        return this.grantEach(ids, 'swatches');
    };

    /**
     * Put one of each id somewhere the base editor's placement debit can
     * actually REACH: usable storage under the rank cap first, the bag
     * second. This is `HomeEditorStore.returnToInventory`'s routing, and
     * deliberately not `bankToStorage` — that path's over-cap surplus lands
     * in the withdraw-only `lockedQty` bin, which neither
     * `consumeFromStorage` nor `removeFromBag` can touch, so a "granted"
     * piece would list in the palette and then refuse to place. That is the
     * bug fixed on 2026-09-20; handing it back through a debug button would
     * be reintroducing it under a friendlier name.
     *
     * Room is made BEFORE granting, not apologised for after. Each id counts
     * toward its own limit (doc 57): furniture is home storage's, whose
     * campsite number already holds the 97-row catalogue, and materials go
     * on their own high shelf, but anything that
     * counts toward Kangaskhan's limit is held to the rank (80 at Normal,
     * rank.config). That cap IS the rank, so when the ids would overflow it
     * the rank goes up — and the status line says it did, because a button
     * that silently promotes your team is worse than one that refuses.
     * Nothing is deleted to make room, and any refusal that still happens is
     * COUNTED and reported rather than swallowed.
     */
    private async grantEach(itemIds: readonly string[], label: string): Promise<string> {
        const [storage, caps] = await Promise.all([this.save.getStorage(), this.save.getStorageCaps()]);
        const wanted = [...storage, ...itemIds.map(itemId => ({ itemId, qty: 1 }))];
        let note = '';
        if (poolUsage(wanted, 'kangaskhan') > caps.kangaskhan) {
            await this.maxRank();
            note = `, rank → ${this.topRank.name} for room`;
        }
        let stored = 0;
        let bagged = 0;
        let refused = 0;
        for (const itemId of itemIds) {
            if (await this.save.storeGranted(itemId, 1)) stored++;
            else if (await this.save.addToBag(itemId, 1, { enforceCap: true })) bagged++;
            else refused++;
        }
        const parts = [`${stored} → storage`];
        if (bagged > 0) parts.push(`${bagged} → bag`);
        if (refused > 0) parts.push(`${refused} REFUSED (no room)`);
        return `Granted ${label}: ${parts.join(', ')}${note}`;
    }

    // ─── the garden (doc 31 §2.1) ───

    /**
     * Flowers to plant and the can to water them with (owner request
     * 2026-09-20: "not sure if I'm seeing watering mechanics").
     *
     * "Grant every furniture piece" above already includes the ten beds —
     * they are furniture rows — but NOT the watering can, which is a bag
     * ITEM and the one gate `GardenService.water` actually checks. So a
     * tester who pressed every button in the Base-building block still got
     * "this wants a watering can" at the flower. This grants both, plus a
     * handful of cans so losing one to a bag sort is not the end of it.
     *
     * The two rows granted here are the ones the starter garden plants, so
     * the palette can extend a planted bed rather than starting a third
     * species nothing can cross with.
     */
    protected readonly grantGardenKit = async (): Promise<string> => {
        const beds = BALANCE.debugStarterGarden.map(row => row.furnitureId);
        const granted = await this.grantEach([...new Set(beds)], 'flower beds');
        const cans = await this.save.addToBag(WATERING_CAN_ID, GARDEN_KIT_CANS, {
            enforceCap: true,
        });
        return `${granted}; watering can ×${GARDEN_KIT_CANS} ${cans ? '→ bag' : 'REFUSED (bag full)'}`;
    };

    /**
     * The Crafting Table, one of each tool, every recipe scroll learned, and
     * enough of each material for both table upgrades and a few crafts after.
     */
    protected readonly grantCraftingKit = async (): Promise<string> => {
        const tools = [...new Set(CRAFT_RECIPES.flatMap(recipe => recipe.tools ?? []))];
        const made = new Set(CRAFT_RECIPES.map(recipe => recipe.output.id));
        const raw = [...new Set(CRAFT_RECIPES.flatMap(recipe => recipe.inputs.map(({ itemId }) => itemId)))]
            .filter(id => !made.has(id) && ITEM_REGISTRY[id]?.category === 'material');
        const upgrades = CRAFT_TABLE_UPGRADES.flatMap(recipe => recipe.inputs);
        const granted = await this.grantEach([CRAFTING_TABLE_ID, ...tools], 'table and tools');
        await this.prizeHome.arrived(CRAFTING_TABLE_ID);
        let refused = 0;
        for (const id of new Set([...raw, ...upgrades.map(({ itemId }) => itemId)])) {
            const need = upgrades.reduce((sum, { itemId, qty }) => (itemId === id ? sum + qty : sum), 0);
            if (!await this.save.storeGranted(id, need + CRAFTING_KIT_SPARE)) refused++;
        }
        const learned = await this.crafting.learn(offeredCraftRecipes().filter(recipe => recipe.learn === 'scroll').map(({ id }) => id));
        return `${granted}; ${learned.length} recipes learned${refused ? `; ${refused} materials REFUSED (no room)` : ''}`;
    };

    /**
     * Put six beds in the yard without the editor.
     *
     * Goes through the live PlotScene, not through `HomeEditorStore` from
     * here: the scene owns the yard's geometry (which cells the terrain
     * refuses, where the house stands) and the redraw, and a placement
     * written behind its back would sit in the save without appearing until
     * the next scene entry. The honest failure — "you are not on the plot" —
     * is better than a button that writes something nobody can see.
     */
    protected readonly plantGarden = async (): Promise<string> => {
        const scene = this.scenes.getCurrentScene() as unknown as {
            debugPlantGarden?: () => Promise<{ planted: number; reason?: string }>;
        } | undefined;
        if (!scene?.debugPlantGarden) {
            return 'Not on the plot — walk the west road first, then press this';
        }
        const result = await scene.debugPlantGarden();
        if (result.planted === 0) return `Planted nothing (${result.reason ?? 'unknown'})`;
        return `Planted ${result.planted} bed(s) — water them, then advance a day`;
    };

    /**
     * Turn the garden's day over.
     *
     * Prefers the scene's hook, which rolls AND redraws, so the beds you
     * just watered visibly grow; falls back to the service off the plot, for
     * setting a garden up before walking to it. Never touches the real daily
     * clock — it moves the garden's own pointer, which is what
     * `GardenService.debugAdvanceDay` is for.
     */
    protected readonly advanceGardenDay = async (): Promise<string> => {
        const scene = this.scenes.getCurrentScene() as unknown as {
            debugAdvanceGardenDay?: () => Promise<{ dayKey: string | null }>;
        } | undefined;
        if (scene?.debugAdvanceGardenDay) {
            const state = await scene.debugAdvanceGardenDay();
            return `Garden day → ${state.dayKey ?? '?'} (yard redrawn)`;
        }
        const report = await this.garden.debugAdvanceDay();
        return `Garden day → ${report.dayKey} (off the plot — redraws on entry)`;
    };

    /**
     * A night in the bed, without the bed. Idempotent within one real day
     * (doc 31 §2.3: one night to a day), which is exactly why the button
     * above exists beside it.
     */
    protected readonly sleepNight = async (): Promise<string> => {
        const scene = this.scenes.getCurrentScene() as unknown as {
            debugSleep?: () => Promise<{ dayKey: string | null }>;
        } | undefined;
        if (scene?.debugSleep) {
            const state = await scene.debugSleep();
            return `Slept — garden at ${state.dayKey ?? '?'}`;
        }
        const report = await this.garden.rollForSleep();
        return `Slept — garden at ${report.dayKey}`;
    };

    /** Every piece, wall and floor of the art packs to furnish with, inside and out; pressed again, only what is owned. */
    protected readonly toggleEveryPiece = async (): Promise<string> => {
        const count = await this.packHome.useEveryPiece(!this.packHome.hasEveryPiece());
        return count ? `${count.toLocaleString('en')} pieces, walls and floors to furnish with` : 'Only what this save owns';
    };

    /** Everything from the start, with the Pokémon this save has: to walk into the first camp again. */
    protected readonly resetAllButTeam = async (): Promise<void> => {
        await this.db.clearRunState();
        await this.save.resetAllButTeam();
        this.runs.clearLastRunLog();
        await this.progress.reset();
        await this.storyState.resetStory();
        await this.save.setStoryFlag(TEAM_NAMED_FLAG);
        this.sync.markDirty();
        window.location.reload();
    };

    protected readonly wipeSave = async (): Promise<void> => {
        await this.db.clearDatabase();
        window.location.reload();
    };

    protected reload(): void {
        window.location.reload();
    }
}
