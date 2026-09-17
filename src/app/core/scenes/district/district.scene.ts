import { AppearanceService } from '../../services/appearance/appearance.service';
import { parseAccessoryIds } from '../../../shared/config/accessories.config';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { InputDeviceService } from '../../services/input/input-device.service';
import { inject, isDevMode } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BaseScene } from '../base/base.scene';
import { HubWorldPlayer } from '../../../shared/class/HubWorldPlayer';
import { AssetService } from '../../services/asset.service';
import { DialogService } from '../../services/dialog/dialog.service';
import { SaveService } from '../../services/save/save.service';
import type { PmdRosterEntry } from '../../services/database/database.service';
import { MusicService } from '../../services/music/music.service';
import { PartySessionService } from '../../services/party/party-session.service';
import type { PeerPresence } from '../../services/party/party-session.service';
import { HubMenuService } from '../../services/hub-menu/hub-menu.service';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../shared/config/balance.config';
import { PokemonLoaderService } from '../../../shared/lib/dungeon/dungeon-player/pokemon-loader.service';
import { PortraitLoaderService } from '../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { StoryStateService } from '../../services/story/story-state.service';
import { ChatService } from '../../services/chat/chat.service';
import { HubChatterService } from '../../services/story/hub-chatter.service';
import { PMDAnimationDriver } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { HUB_NPC_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import { CutsceneStage } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { CutsceneAnimationDecl } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import { StoryScript } from '../../../shared/lib/story/story-script';
import { StoryTextDialogComponent } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type {
    StoryLine,
    StoryTextData,
    StoryTextResult,
} from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { DistrictMapData, MapPoint, MapRect, TiledMapJson } from './district-map';
import { nearestWithin } from './district-map';
import type { DistrictDescriptor, DistrictExit, MountedDistrictMap } from './district-descriptor';
import { releaseCollider } from './collider-swap';
import { bindPromptUpdates } from './prompt-lifetime';
import {
    aboveTextureKey,
    belowTextureKey,
    districtCacheKey,
    mountDistrictMap,
} from './district-descriptor';
import type { DistrictStationDef } from './district-stations';
import { FORGOTTEN_LABEL_COLOR, FORGOTTEN_TINT } from './district-stations';
import type { ChatterHost } from './district-chatter';
import { DistrictChatter, castWithinEarshot } from './district-chatter';
import type { BubbleLike } from '../../../shared/lib/chat/chat-bubbles';
import { AppEvents } from '../../../shared/events';
import { activeGamepad, padButtonPressed } from '../../../shared/lib/input/gamepad-poll';
import { BeamRenderer } from '../../../shared/lib/dungeon/sheets/beam-renderer.service';
import {
    emitColumn,
    fadeSpriteForColumn,
    resolveBeamGeometry,
} from '../../../shared/lib/dungeon/sheets/column-vfx';
import { worldToTile } from '../../../shared/config/dungeon.config';
import {
    DISTRICT_DEPTHS,
    addWorldText,
    fadeCameraToBlack,
    followWithFixedZoom,
    keepLabelOnMap,
} from './district-plumbing';
import { installDistrictPhysics } from './district-physics';
import type { CameraFadeEvents } from './district-plumbing';

/**
 * The camera-fade event names, read off the real bundle here so
 * `district-plumbing` can stay `import type Phaser` only (a spec drives it
 * with plain strings against a camera double).
 */
const CAMERA_FADE_EVENTS: CameraFadeEvents = {
    outComplete: Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE,
    inStart: Phaser.Cameras.Scene2D.Events.FADE_IN_START,
};

/** One walk-up target for the `[E]` prompt. */
export interface DistrictPromptTarget extends MapPoint {
    key: string;
}

/** A station's live sprites, for cutscene reactions and chatter anchors. */
export interface DistrictStationNpc {
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
}

/** A peer standing on this map, drawn as a translucent ghost. */
interface DistrictGhost {
    species: string;
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.GameObject & { x: number; y: number };
    label: Phaser.GameObjects.Text;
    driver: PMDAnimationDriver;
    direction: Direction8;
    walking: boolean;
}

/**
 * One outdoor map (doc 32 §1/§6, H1).
 *
 * The square and the west road had grown two copies of the same eleven
 * things: station point anchors, exit rect anchors, object-layer colliders
 * (including ellipse→circle), a fixed-zoom lerp-follow camera with
 * `fixedStep = false` and `roundPixels`, a `HubWorldPlayer` plus its
 * initialisation wait and collider re-attach, crisp world text at that zoom,
 * the nearest-within-radius `[E]` prompt glued on postupdate, the
 * `isUiCaptured` gate, an exit zone with a walked-INTO-it intent check and a
 * fade-out handoff, presence broadcast with ghost reconcile, the `?debug`
 * click logger, the story-text wrapper, and the anti-pop-in alpha fade with
 * its per-visit reset. A third outdoor map would have been a third copy, so
 * all of it lives here and each map states only what it IS
 * (`DistrictDescriptor`) and what it does for a living (the hooks below).
 *
 * Subclass hooks, in the order they run:
 * - `onDistrictPreload()` — extra art for this map;
 * - `onDistrictCreate()` — props, stations, stores (the player, colliders and
 *   camera all exist by now);
 * - `onDistrictReady()` — input handlers and extra update listeners, after the
 *   prompt and the exits are live and just before the scene fades in.
 *
 * All four outdoor maps ride this now: the west road and the two painted
 * districts from H1–H3, and the square itself since H4 — which is why the
 * square's two shapes that nothing else had (a map with NO "Stations" layer,
 * and a walker loaded scoped to the leader's own moves) are descriptor flags
 * and hooks here rather than a fourth copy of the plumbing over there.
 */
export abstract class DistrictScene extends BaseScene {
    protected readonly inputDevice = inject(InputDeviceService);

    protected readonly assetService = inject(AssetService);
    protected readonly dialogService = inject(DialogService);
    protected readonly save = inject(SaveService);
    protected readonly appearance = inject(AppearanceService);
    private releaseAppearance?: () => void;

    protected readonly musicService = inject(MusicService);
    protected readonly session = inject(PartySessionService);
    protected readonly hubMenu = inject(HubMenuService);
    protected readonly trans = inject(TranslationService);
    protected readonly pokemonLoader = inject(PokemonLoaderService);
    protected readonly portraits = inject(PortraitLoaderService);
    protected readonly storyState = inject(StoryStateService);
    private readonly chatCapture = inject(ChatService);
    protected readonly chatterService = inject(HubChatterService);
    protected readonly beamRenderer = inject(BeamRenderer);

    /** Position broadcast tick (hub PRESENCE_SEND_MS sibling). */
    private static readonly PRESENCE_SEND_MS = 50;

    /** The walker. Named `player` — `__pmdTestApi.playerPos()` reads it. */
    player!: HubWorldPlayer;

    protected map!: DistrictMapData;
    protected obstacles?: Phaser.Physics.Arcade.StaticGroup;
    protected playerCollider?: Phaser.Physics.Arcade.Collider;
    protected spawnPoint: MapPoint = { x: 0, y: 0 };
    /** Exit rects in play this visit, keyed as on the map's "Exits" layer. */
    protected exitRects = new Map<string, MapRect>();

    protected interactPrompt?: Phaser.GameObjects.Text;
    /** The prompt target the walk-up resolved this frame, or null. */
    protected nearestTarget: string | null = null;
    protected dialogBusy = false;
    protected departing = false;
    /**
     * The `from` this visit arrived with (the road we came down, 'dungeon'
     * for a team home from an expedition). Set before any hook runs.
     */
    protected arrivedFrom?: string;

    /** Prompt depth; the plot raises it above its interior overlay. */
    protected promptDepth: number = DISTRICT_DEPTHS.ghostLabel;
    /**
     * Nudge world labels — station names and the walk-up prompt — fully
     * inside the map. On for the square, whose dungeon gate sits at x=881 of
     * 944 and whose label would otherwise run off the camera bounds; off for
     * the plot and the districts, which never clamped.
     */
    protected clampLabelsToMap = false;

    /** Station positions this visit — the map's anchors over the defaults. */
    protected readonly stationPoints = new Map<string, MapPoint>();
    /** Station keepers by key — cutscene reactions and chatter hang off these. */
    protected readonly stationNpcs = new Map<string, DistrictStationNpc>();
    protected readonly stationLabels = new Map<string, Phaser.GameObjects.Text>();

    /** True while a scripted scene owns input (gates stations and exits). */
    protected cutsceneActive = false;
    protected sceneDirector?: CutsceneDirector;
    protected sceneStage?: CutsceneStage;
    /** The ambient-chatter layer, once a map has mounted one. */
    protected chatterLayer?: DistrictChatter;

    private exitZones: Phaser.GameObjects.Zone[] = [];
    private exitOverlaps: Phaser.Physics.Arcade.Collider[] = [];
    private ghosts = new Map<string, DistrictGhost>();
    private ghostsLoading = new Set<string>();
    private lastPresenceSync = 0;

    /**
     * What this map IS, this visit.
     *
     * Not `readonly` any more, and only one scene moves it: the plot, whose
     * ground is a save read (doc 33 §3, W5a). `resolveDescriptor` below is
     * where that happens, and it happens before anything is loaded or drawn.
     */
    protected descriptor: DistrictDescriptor;

    constructor(baseDescriptor: DistrictDescriptor) {
        super(baseDescriptor.key);
        this.descriptor = baseDescriptor;
    }

    /**
     * Does this map know which descriptor it is before `preload` runs?
     *
     * Every district does — `north.json` is the Guild Grounds and always will
     * be — so the map, the painting and the tileset are queued in `preload`
     * with everything else. The plot does NOT: which of doc 33's seven camps
     * you are standing on comes out of `pmdHome`, which is an RxDB read, and
     * Phaser's `preload` is synchronous. So it declares this, skips the
     * preload queue, and `onCreate` runs the loader itself once the answer is
     * in (`ensureDistrictAssets`).
     */
    protected readonly resolvesDescriptorLate: boolean = false;

    /** Placeholder markers and the click logger show only under ?debug. */
    protected get debugMarkers(): boolean {
        return new URLSearchParams(window.location.search).has('debug');
    }

    // ─── preload ───

    override onPreload(): void {
        if (!this.resolvesDescriptorLate) this.queueDistrictAssets(this.descriptor);
        this.onDistrictPreload();
    }

    /**
     * Queue a descriptor's own art and map, skipping anything already held.
     *
     * Everything is keyed by `districtCacheKey`, so a scene that draws more
     * than one map over its life (the plot's seven camps) keeps one set of
     * assets per map rather than one per scene — see `cacheKey`'s note.
     */
    private queueDistrictAssets(descriptor: DistrictDescriptor): void {
        const key = districtCacheKey(descriptor);
        if (!this.cache.tilemap.exists(key)) {
            this.load.tilemapTiledJSON(
                key,
                descriptor.mapOnCdn
                    ? this.assetService.getAssetUrl(descriptor.mapJson)
                    : descriptor.mapJson,
            );
        }
        if (descriptor.image && !this.textures.exists(belowTextureKey(descriptor))) {
            this.load.image(
                belowTextureKey(descriptor),
                this.assetService.getAssetUrl(descriptor.image),
            );
        }
        if (descriptor.imageAbove && !this.textures.exists(aboveTextureKey(descriptor))) {
            this.load.image(
                aboveTextureKey(descriptor),
                this.assetService.getAssetUrl(descriptor.imageAbove),
            );
        }
        const tileset = descriptor.tileset;
        // The tileset image is usually already in the game (an outdoor map is
        // reached from another one), so only fetch it when it is not.
        if (tileset?.imageUrl && !this.textures.exists(tileset.textureKey)) {
            this.load.image(tileset.textureKey, this.assetService.getAssetUrl(tileset.imageUrl));
        }
    }

    /**
     * Which map this visit is. Answered before anything is loaded or drawn.
     *
     * The default is "the one the constructor was given", which is every
     * district. The plot overrides it — see `resolvesDescriptorLate`.
     */
    protected async resolveDescriptor(): Promise<DistrictDescriptor> {
        return this.descriptor;
    }

    /**
     * Run the loader mid-`create` for a descriptor resolved too late to ride
     * `preload`, and settle when its assets are actually in the cache.
     *
     * Phaser's loader is perfectly happy to be started outside `preload`; what
     * it will not do is tell `create` to wait. So this returns a promise on
     * `COMPLETE` — and resolves immediately when nothing was queued, which is
     * the second and every later visit to the same terrain.
     */
    private ensureDistrictAssets(descriptor: DistrictDescriptor): Promise<void> {
        this.queueDistrictAssets(descriptor);
        if (this.load.list.size === 0) return Promise.resolve();
        return new Promise<void>(resolve => {
            this.load.once(Phaser.Loader.Events.COMPLETE, () => resolve());
            this.load.start();
        });
    }

    /** Extra art this map needs. */
    protected onDistrictPreload(): void {}

    // ─── create ───

    override async onCreate(data?: object): Promise<void> {
        // Scene instances are reused across transitions (remove: false) —
        // reset per-visit state or a second visit arrives pre-departed.
        this.departing = false;
        this.dialogBusy = false;
        this.cutsceneActive = false;
        this.nearestTarget = null;
        this.playerCollider = undefined;
        this.exitZones = [];
        this.exitOverlaps = [];
        this.chatterLayer = undefined;
        this.stationPoints.clear();
        this.stationNpcs.clear();
        this.stationLabels.clear();
        this.resetVisitState();

        // Hold the scene invisible until staged (the hub's anti-pop-in).
        this.cameras.main.setAlpha(0);

        // Which map this is, and its assets, BEFORE the zoom, the music or
        // the first `add.image`: on the plot all three are the terrain's.
        if (this.resolvesDescriptorLate) {
            this.descriptor = await this.resolveDescriptor();
            if (!this.scene.isActive()) return;
            await this.ensureDistrictAssets(this.descriptor);
            if (!this.scene.isActive()) return;
        }

        this.cameras.main.setZoom(this.descriptor.zoom);
        this.musicService.play(this.descriptor.bgm, { crossfadeMs: 600, fadeInMs: 600 });

        const json = this.mapJson();
        if (!json) {
            console.error(`[District] ${this.descriptor.key}: map JSON missing from the cache`);
            return;
        }
        const from = (data as { from?: string } | undefined)?.from;
        this.arrivedFrom = from;
        const mounted = mountDistrictMap(this, this.descriptor, json, {
            from,
            debug: isDevMode(),
        });
        this.adoptMap(mounted);
        installDistrictPhysics(this);

        const leader = await this.save.getLeader();
        if (!this.scene.isActive()) return;
        const leaderDexId = String(leader?.dexNo ?? 0).padStart(4, '0');
        this.onLeaderResolved(leaderDexId, leader);
        this.player = this.injectableService.createInjectableClass(HubWorldPlayer, [
            this,
            this.spawnPoint.x,
            this.spawnPoint.y,
            leaderDexId,
            this.playerAnimations(leader),
        ]);
        await this.waitForPlayerInitialization();
        if (!this.scene.isActive()) return;

        // Resolve the arrival before building the walker: sprite, shadow and
        // Arcade body start together, then the camera follows that position.
        // Outdoor walkers have no dungeon grid to warp after construction.
        await this.applyLeaderAppearance(leader);
        if (!this.scene.isActive()) return;
        this.player.face(mounted.facing);
        this.attachPlayerCollider();
        followWithFixedZoom(this, this.player.sprite, this.descriptor.zoom, {
            width: this.map.widthPx,
            height: this.map.heightPx,
        });

        // Any open dialog / the Tab menu owns input: the walker stops (Phaser
        // reads key STATE, so only a shared gate can stop it).
        this.player.isUiCaptured = () => this.isUiCaptured();

        if (isDevMode()) this.setupClickLogger();

        await this.onDistrictCreate();
        if (!this.scene.isActive()) return;

        this.interactPrompt = this.addDistrictText(0, 0, '', 12, { color: '#ffd54f' })
            .setOrigin(0.5, 1)
            .setDepth(this.promptDepth)
            .setVisible(false);
        this.attachExitOverlaps();

        // The prompt GLUES to the sprite on postupdate — after physics has
        // moved it this frame. Setting it in update() lags one step behind and
        // the label visibly shakes against the smooth sprite.
        const prompt = this.interactPrompt;
        bindPromptUpdates(this.events, prompt, {
            update: () => this.updatePrompt(),
            follow: () => this.followPrompt(),
            release: () => {
                if (this.interactPrompt !== prompt) return;
                this.interactPrompt = undefined;
                this.nearestTarget = null;
            },
        });
        // Presence: peers see us HERE, never as a ghost on another map.
        const syncPresence = () => this.syncPresence();
        this.events.on('update', syncPresence);
        this.events.once('shutdown', () => this.events.off('update', syncPresence));

        await this.onDistrictReady();
        if (!this.scene.isActive()) return;

        this.cameras.main.setAlpha(1);
        this.cameras.main.fadeIn(400, 0, 0, 0);
    }

    /** Per-visit state a subclass must clear before anything is staged. */
    protected resetVisitState(): void {}

    /** Bind the current roster identity even when two leaders share a species. */
    protected async applyLeaderAppearance(leader?: PmdRosterEntry): Promise<void> {
        this.releaseAppearance?.();
        const player = this.player;
        if (!leader) {
            player?.driver?.setAccessories([]);
            this.session.updateLocalStatus({ accessories: '' });
            return;
        }
        this.releaseAppearance = await this.appearance.bind(this, leader.id, ids => {
            player?.driver?.setAccessories(ids);
            this.session.updateLocalStatus({ accessories: ids.join(',') });
        });
    }

    /**
     * The leader is known and nothing of this visit has loaded yet — the one
     * moment a map can sweep the sprite cache (the square does: a run's whole
     * cast is still in it and the square's own is not in yet) or broadcast
     * something read off the leader. Nothing is on screen at this point.
     */
    protected onLeaderResolved(_leaderDexId: string, _leader?: PmdRosterEntry): void {}

    /**
     * The animation set the walker loads (see `sprite-animation-sets`).
     * Undefined takes `HubWorldPlayer`'s own default; the square narrows it to
     * the leader's own moves, because the square is where the Tab menu's move
     * flourish is used and a FULL variant load is ~35 atlases per species.
     */
    protected playerAnimations(_leader?: PmdRosterEntry): readonly string[] | undefined {
        return undefined;
    }

    /** Props, stations and stores — the player and camera already exist. */
    protected async onDistrictCreate(): Promise<void> {}

    /** Input handlers and extra update listeners, just before the fade-in. */
    protected async onDistrictReady(): Promise<void> {}

    /** The raw Tiled JSON, as `load.tilemapTiledJSON` left it in the cache. */
    private mapJson(): TiledMapJson | undefined {
        const entry = this.cache.tilemap.get(districtCacheKey(this.descriptor)) as
            | { data?: TiledMapJson }
            | undefined;
        return entry?.data;
    }

    /** Take the mounted map's numbers, then let the subclass read its own. */
    private adoptMap(mounted: MountedDistrictMap): void {
        this.map = mounted.data;
        this.obstacles = mounted.obstacles;
        this.exitRects = mounted.exits;
        this.spawnPoint = mounted.spawn;
        this.anchorStations(mounted.data);
        this.onMapRead(mounted.data);
    }

    /** Anchors this map's own features (the plot's door/sign/pond points). */
    protected onMapRead(_map: DistrictMapData): void {}

    // ─── the player ───

    /**
     * (Re)attach the player↔obstacles collider. The leader sprite can be
     * rebuilt under us (a leader swap, an evolution), and the collider holds
     * the OLD sprite object.
     */
    protected attachPlayerCollider(): void {
        // Cleared BEFORE the destroy, and the destroy guarded on the collider
        // still belonging to a world. Phaser's `Collider.destroy()` calls
        // `this.world.removeCollider(this)` and then nulls `world`, so a second
        // destroy — or one after the physics world was torn down — dereferences
        // null and takes the scene down with it. That is a whole class of bug
        // rather than one call site, so it is refused here rather than policed
        // at each caller.
        const stale = this.playerCollider;
        this.playerCollider = undefined;
        releaseCollider(stale);
        if (!this.player?.sprite || !this.obstacles) return;
        this.playerCollider = this.physics.add.collider(this.player.sprite, this.obstacles);
    }

    /**
     * Everything that references the walking sprite, re-pointed at a rebuilt
     * one: the collider, the exit overlaps and the camera follow.
     */
    protected reattachToPlayerSprite(): void {
        this.attachPlayerCollider();
        this.attachExitOverlaps();
        if (this.player?.sprite) this.cameras.main.startFollow(this.player.sprite, true, 0.1, 0.1);
    }

    protected async waitForPlayerInitialization(): Promise<void> {
        const maxWait = 5000;
        const pollInterval = 50;
        let waited = 0;
        while (!this.player?.sprite && waited < maxWait) {
            if (!this.scene.isActive()) return;
            await new Promise(resolve => setTimeout(resolve, pollInterval));
            waited += pollInterval;
        }
        if (!this.player?.sprite && this.scene.isActive()) {
            throw new Error(`${this.descriptor.key} player sprite failed to initialize`);
        }
    }

    /** The shared input gate; a subclass ORs its own overlays onto it. */
    protected isUiCaptured(): boolean {
        return this.dialogService.hasOpenDialogs() || this.hubMenu.open() ||
            this.cutsceneActive || this.chatCapture.inputCaptured();
    }

    // ─── the stations (doc 32 §3) ───

    /**
     * The counters this map mounts, as data. A district states its table and
     * `openStation` handlers; everything below — the anchors, the labels, the
     * keepers, the forgotten rendering, the prompt and the `[E]` — is the
     * same on every map, which is why the Landing (H3) added three stations
     * and no second copy of any of it.
     */
    protected districtStations(): readonly DistrictStationDef[] {
        return [];
    }

    /**
     * Anchor every station to the map's "Stations" layer.
     *
     * The painted districts ship their interactables ON the map, so a point
     * that is missing there is a converter regression, not a design choice —
     * say so rather than drift silently. The square ships no such layer at
     * all (`stationsOnMap: false`), so its table IS the source and the
     * fallback is the normal path, not a warning eleven times a visit.
     */
    private anchorStations(map: DistrictMapData): void {
        const expectAnchors = this.descriptor.stationsOnMap !== false;
        for (const station of this.districtStations()) {
            const anchor = map.anchors.get(station.anchor);
            if (!anchor && expectAnchors) {
                console.warn(
                    `[District] ${this.descriptor.key}: ${this.descriptor.mapJson} has no ` +
                        `'${station.anchor}' point — station '${station.key}' falls back to ` +
                        `(${station.x},${station.y})`,
                );
            }
            this.stationPoints.set(station.key, anchor ?? { x: station.x, y: station.y });
        }
    }

    /** Live position of a station (the yard's tables, the pond's bank). */
    protected stationPoint(station: DistrictStationDef): MapPoint {
        return this.stationPoints.get(station.key) ?? { x: station.x, y: station.y };
    }

    /** Live position of any station by key, or null — cutscene anchors. */
    protected stationAt(key: string): MapPoint | null {
        const point = this.stationPoints.get(key);
        return point ? { ...point } : null;
    }

    /**
     * Is this station's gate shut right now? A forgotten place states that in
     * WORDS as well as by colour (WCAG 1.4.1) — see `stationLabel`.
     */
    protected stationForgotten(_station: DistrictStationDef): boolean {
        return false;
    }

    /** The words over a station. */
    protected stationLabel(station: DistrictStationDef): string {
        if (station.label !== undefined) return station.label;
        return station.labelKey ? this.storyText(station.labelKey) : '';
    }

    /** The colour of those words — gray while a gate is shut (doc 19). */
    protected stationLabelColor(station: DistrictStationDef, forgotten: boolean): string {
        if (forgotten) return FORGOTTEN_LABEL_COLOR;
        return station.labelColor ?? '#ffffff';
    }

    /** Extra art for one station (the Play Yard's table stand-ins). */
    protected decorateStation(_station: DistrictStationDef, _point: MapPoint): void {}

    /**
     * Stage the map's counters: a label, and a keeper for the ones that have
     * one. A station whose gate is shut renders the way it did in the square
     * — `hidden` (no keeper, the closed dojo) or `gray` (the keeper tinted
     * out, the sleeping pond), declared per row rather than branched on here.
     */
    protected async createStations(): Promise<void> {
        for (const station of this.districtStations()) {
            await this.createStation(station);
            if (!this.scene.isActive()) return;
        }
    }

    /**
     * Stage ONE counter. Factored out of the loop above for the square's
     * daily visitor (doc 20 §8), which cannot exist until the day has
     * resolved — it arrives a network round-trip after the map is built and
     * has to be staged exactly the way every other station was.
     */
    protected async createStation(station: DistrictStationDef): Promise<void> {
        const point = this.stationPoint(station);
        // Runtime-added stations (the visitor) were never anchored, so record
        // the point here — `__pmdTestApi.districtStations()` reads this map,
        // and a station missing from it reads as absent.
        this.stationPoints.set(station.key, point);
        const forgotten = this.stationForgotten(station);

        this.decorateStation(station, point);

        const label = this.addDistrictText(
            point.x,
            point.y - 30 + (station.labelOffsetY ?? 0),
            this.stationLabel(station),
            12,
            { color: this.stationLabelColor(station, forgotten) },
        )
            .setOrigin(0.5, 1)
            .setDepth(DISTRICT_DEPTHS.stationLabel);
        this.keepOnMap(label);
        this.stationLabels.set(station.key, label);

        if (station.sublabelKey) {
            this.keepOnMap(
                this.addDistrictText(point.x, point.y - 16, this.storyText(station.sublabelKey), 8, {
                    color: '#ffffff',
                })
                    .setOrigin(0.5, 1)
                    .setDepth(DISTRICT_DEPTHS.stationLabel),
            );
        }

        if (!station.npcId) return;
        if (forgotten && (station.forgottenAs ?? 'hidden') === 'hidden') return;
        try {
            // Counter NPCs only idle — skip the ~30 combat/cutscene atlases a
            // full variant load would fetch per species.
            const manager = await this.pokemonLoader.loadPokemon(
                this,
                station.npcId,
                station.npcName ?? station.key,
                { animations: HUB_NPC_ANIMATIONS, shiny: station.shiny },
            );
            if (!manager || !this.scene.isActive()) return;
            // The manager is cached per SPECIES, so a variant switch is
            // global — but an already-playing idle keeps its own animation
            // key. Switch, start the idle, switch back.
            if (station.npcVariant) await manager.switchVariant(station.npcVariant);
            const driver = new PMDAnimationDriver(this, manager);
            const sprites = driver.initSprites(point.x, point.y);
            driver.ensureAnimations();
            driver.setIdle('down');
            sprites.sprite.setDepth(DISTRICT_DEPTHS.stationNpc);
            if (forgotten) sprites.sprite.setTint(FORGOTTEN_TINT).setAlpha(0.85);
            this.stationNpcs.set(station.key, sprites);
            if (station.npcVariant) await manager.switchVariant('0000');
        } catch {
            /* the keeper's sprite is flavor — the station still works */
        }
    }

    /**
     * Re-read every label and tint whose text states a live condition (the
     * dojo's doors, the pond's water). Called when a dialog closes: a station
     * visit can be the very thing that opens the gate next door.
     */
    protected refreshStationLabels(): void {
        for (const station of this.districtStations()) {
            const forgotten = this.stationForgotten(station);
            const label = this.stationLabels.get(station.key);
            if (label) {
                label
                    .setText(this.stationLabel(station))
                    .setColor(this.stationLabelColor(station, forgotten));
                this.keepOnMap(label);
            }
            const npc = this.stationNpcs.get(station.key);
            if (!npc) continue;
            if (forgotten) npc.sprite.setTint(FORGOTTEN_TINT).setAlpha(0.85);
            else npc.sprite.clearTint().setAlpha(1);
        }
    }

    /**
     * Open a station without the walk (`__pmdTestApi.openDistrictStation`) —
     * the district's `openHubStation`. Runs the REAL handler, gates and all.
     */
    openDebugStation(key: string): Promise<void> {
        return this.openStation(key);
    }

    /** What walking up and pressing E does here. */
    protected async openStation(_key: string): Promise<void> {}

    protected interactWithNearestStation(): void {
        if (!this.nearestTarget || this.dialogBusy || this.cutsceneActive) return;
        if (this.isUiCaptured()) return;
        void this.openStation(this.nearestTarget);
    }

    /**
     * E / Space / gamepad X open the nearest station, and any UI closing
     * re-reads what the town looks like now. Both are the same on every
     * district with counters on it; a map with none never calls this.
     */
    protected installStationInput(): void {
        this.input.keyboard?.on('keydown-E', () => this.interactWithNearestStation());
        this.input.keyboard?.on('keydown-SPACE', () => this.interactWithNearestStation());
        // Gamepad X (W3C button 2) = interact, the pad equivalent of E.
        let prevPadInteract = false;
        const updatePadInteract = () => {
            const pressed = padButtonPressed(activeGamepad(), LibGamepadButton.X);
            if (pressed && !prevPadInteract) this.interactWithNearestStation();
            prevPadInteract = pressed;
        };
        // A station visit can change rank, party or a story beat — all of
        // them gate chatter, so re-snapshot on the way out.
        let uiWasCaptured = false;
        const updateUiCapture = () => {
            const captured = this.dialogService.hasOpenDialogs() || this.hubMenu.open();
            if (uiWasCaptured && !captured) {
                void this.chatterService.refresh();
                this.onUiClosed();
            }
            uiWasCaptured = captured;
        };
        this.events.on('update', updatePadInteract);
        this.events.on('update', updateUiCapture);
        this.events.once('shutdown', () => {
            this.events.off('update', updatePadInteract);
            this.events.off('update', updateUiCapture);
        });
    }

    /** Any dialog just closed — re-read whatever it might have changed. */
    protected onUiClosed(): void {
        this.refreshStationLabels();
    }

    /**
     * Who can be overheard on this map (doc 20 §5).
     *
     * The cast ids ARE the station keys, so a keeper who moves districts
     * keeps every line they had — the content did not move, only the sprites
     * did. An exchange whose other speaker stayed behind simply stops being
     * eligible on both maps, which is what `chatterMatches` already does for
     * a gated station.
     */
    protected stationChatterHost(): ChatterHost {
        return {
            speakerAt: castId => {
                const npc = this.stationNpcs.get(castId);
                if (!npc || !npc.sprite.visible) return null;
                // Above the NPC AND above its station sign (labels sit at
                // y-30 with a 12px box), so a line never covers the name of
                // the counter it is about.
                return { x: npc.sprite.x, y: npc.sprite.y - 46 };
            },
            castInEarshot: () => castWithinEarshot(this.player?.sprite, this.castSprites()),
            busy: () =>
                this.cutsceneActive ||
                this.dialogBusy ||
                this.dialogService.hasOpenDialogs() ||
                this.hubMenu.open() ||
                this.chatterBusy(),
            alive: () => this.scene.isActive(),
        };
    }

    /** Map-specific reasons the town should hold its tongue. */
    protected chatterBusy(): boolean {
        return false;
    }

    /** Station sprites keyed by CAST id (a table has no voice). */
    private *castSprites(): Generator<[string, DistrictStationNpc]> {
        for (const station of this.districtStations()) {
            if (!station.cast) continue;
            const npc = this.stationNpcs.get(station.key);
            if (npc) yield [station.cast, npc];
        }
    }

    // ─── the walk-up prompt ───

    /** Walk-up targets on this map; nearest within the radius wins. */
    protected promptTargets(): DistrictPromptTarget[] {
        return this.districtStations().map(station => ({
            key: station.key,
            ...this.stationPoint(station),
        }));
    }

    /** The prompt text for a target, WITHOUT the `[E]`. */
    protected promptLabel(key: string): string {
        const station = this.districtStations().find(candidate => candidate.key === key);
        return station ? this.stationLabel(station) : '';
    }

    protected interactionPrompt(label: string): string {
        return this.inputDevice.prompt(label, ['E'], [LibGamepadButton.X]);
    }

    protected updatePrompt(): void {
        const sprite = this.player?.sprite;
        if (!sprite || !this.interactPrompt) return;
        const nearest = nearestWithin(
            sprite.x,
            sprite.y,
            BALANCE.walkUpPromptRadiusPx,
            this.promptTargets(),
        );
        this.nearestTarget = nearest?.key ?? null;
        if (nearest) {
            this.interactPrompt.setText(this.interactionPrompt(this.promptLabel(nearest.key))).setVisible(true);
        } else {
            this.interactPrompt.setVisible(false);
        }
    }

    private followPrompt(): void {
        const sprite = this.player?.sprite;
        if (!sprite || !this.interactPrompt?.visible) return;
        this.interactPrompt.setPosition(sprite.x, sprite.y - 24);
        this.keepOnMap(this.interactPrompt);
    }

    /** Nudge a world label inside the map, on maps that ask for it. */
    protected keepOnMap(label: Phaser.GameObjects.Text): void {
        if (!this.clampLabelsToMap) return;
        keepLabelOnMap(label, this.map.widthPx, this.map.heightPx);
    }

    // ─── the ways out ───

    /** (Re)attach every exit overlap — the leader sprite can be rebuilt. */
    protected attachExitOverlaps(): void {
        for (const overlap of this.exitOverlaps) overlap.destroy();
        this.exitOverlaps = [];
        if (!this.player?.sprite) return;
        for (const [name, rect] of this.exitRects) {
            const exit = this.descriptor.exits[name];
            if (!exit) continue;
            let zone = this.exitZones.find(candidate => candidate.name === name);
            if (!zone) {
                zone = this.add.zone(
                    rect.x + rect.w / 2,
                    rect.y + rect.h / 2,
                    rect.w,
                    rect.h,
                );
                zone.name = name;
                this.physics.add.existing(zone, true);
                this.exitZones.push(zone);
            }
            this.exitOverlaps.push(
                this.physics.add.overlap(this.player.sprite, zone, () =>
                    this.maybeDepart(name, exit),
                ),
            );
        }
    }

    /**
     * Walking INTO an exit departs; standing in it does not. The check is on
     * input INTENT, not body velocity — at a map's edge Arcade zeroes velocity
     * every step, so the body is still even while the player holds the key.
     */
    protected maybeDepart(name: string, exit: DistrictExit): void {
        if (this.departing || this.dialogBusy || this.cutsceneActive) return;
        if (!this.canDepart(name)) return;
        if (this.dialogService.hasOpenDialogs()) return;
        if (!this.player?.isMoving) return;
        if (exit.intent && !this.player.direction.includes(exit.intent)) return;
        this.departing = true;
        this.player.inputLocked = true;
        // A road out reads as a portal (doc 30 §3.3, A5) — a white column on
        // the leader, under the fade out.
        if (exit.portal) {
            emitColumn(exit.portal);
            fadeSpriteForColumn(this, this.player.sprite, exit.portal);
        }
        this.cameras.main.fadeOut(300, 0, 0, 0);
        this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
            void this.departTo(exit);
        });
    }

    /**
     * Hand off to an exit's destination.
     *
     * A key alone is enough for every road that leads HOME — the square is
     * always registered, because the game came through it. The square's own
     * roads are the other direction, and the plot and the two districts may
     * never have been built, so it overrides this with `transitionTo`, which
     * constructs the target through the injector first.
     */
    protected departTo(exit: DistrictExit): Promise<void> | void {
        this.transitionToKey(exit.to, { from: exit.spawnOnArrival });
    }

    /** Subclass veto: an interior is open, a visit is in flight, a cutscene. */
    protected canDepart(_name: string): boolean {
        return true;
    }

    // ─── presence and ghosts (doc 10 §2) ───

    protected syncPresence(): void {
        if (!this.session.isActive()) {
            if (this.ghosts.size > 0) this.destroyGhosts();
            return;
        }
        this.renderGhosts();

        const now = Date.now();
        if (now - this.lastPresenceSync < DistrictScene.PRESENCE_SEND_MS) return;
        this.lastPresenceSync = now;
        const sprite = this.player?.sprite;
        if (!sprite) return;
        this.session.updateLocalStatus({
            location: this.descriptor.presence,
            ...this.presenceExtras(),
            x: Math.round(sprite.x),
            y: Math.round(sprite.y),
            dir: this.player.direction,
            mv: this.player.isMoving ? 1 : 0,
        });
    }

    /** Map-specific presence fields (the plot's `homeOwner`). */
    protected presenceExtras(): Record<string, string | number> {
        return {};
    }

    /** Peers whose ghost belongs on THIS map, excluding ourselves. */
    protected peersHere(): PeerPresence[] {
        return this.session
            .peersIn(this.descriptor.presence)
            .filter(peer => peer.peerId !== this.session.selfId);
    }

    /**
     * Ghosts for the party members standing here.
     *
     * Deliberately simpler than the hub's interpolation buffer: an outdoor map
     * is a place where people stand and talk, not a floor where a mispredicted
     * step costs a turn, so a direct lerp reads fine and is a third of the code.
     */
    private renderGhosts(): void {
        const here = this.peersHere();
        const present = new Set(here.map(peer => peer.peerId));

        for (const [peerId, ghost] of this.ghosts) {
            if (present.has(peerId)) continue;
            this.destroyGhost(ghost);
            this.ghosts.delete(peerId);
        }

        for (const peer of here) {
            let ghost = this.ghosts.get(peer.peerId);
            if (ghost && ghost.species !== peer.species) {
                // A leader change needs a new body, not just a position update.
                this.destroyGhost(ghost);
                this.ghosts.delete(peer.peerId);
                ghost = undefined;
            }
            if (!ghost) {
                if (this.ghostsLoading.has(peer.peerId)) continue;
                this.ghostsLoading.add(peer.peerId);
                void this.spawnGhost(peer.peerId, peer.species, peer.name, peer.x, peer.y);
                continue;
            }
            ghost.driver.setAccessories(parseAccessoryIds(peer.accessories));
            // Ease toward the last reported position; a warp (a scene change,
            // a visit swap) snaps instead of sliding across the map.
            const dist = Phaser.Math.Distance.Between(
                ghost.sprite.x,
                ghost.sprite.y,
                peer.x,
                peer.y,
            );
            const x = dist > 160 ? peer.x : Phaser.Math.Linear(ghost.sprite.x, peer.x, 0.25);
            const y = dist > 160 ? peer.y : Phaser.Math.Linear(ghost.sprite.y, peer.y, 0.25);
            ghost.sprite.setPosition(x, y);
            ghost.shadow.x = x;
            ghost.shadow.y = y;
            ghost.label.setPosition(x, y - 26);

            const dir = (peer.dir as Direction8) || ghost.direction;
            const moving = peer.mv === 1;
            if (moving && (!ghost.walking || dir !== ghost.direction)) {
                ghost.driver.playWalk(dir);
                ghost.walking = true;
            } else if (!moving && (ghost.walking || dir !== ghost.direction)) {
                ghost.driver.setIdle(dir);
                ghost.walking = false;
            }
            ghost.direction = dir;
        }
    }

    private async spawnGhost(
        peerId: string,
        species: string,
        name: string,
        x: number,
        y: number,
    ): Promise<void> {
        try {
            const spriteInfo = getPMDSpriteInfo(species);
            const manager = await this.pokemonLoader.loadPokemon(this, spriteInfo.spriteId, species, {
                animations: HUB_NPC_ANIMATIONS,
            });
            // The player may have walked out while the sprite loaded
            if (!manager || this.ghosts.has(peerId) || !this.scene.isActive()) return;
            const driver = new PMDAnimationDriver(this, manager);
            const sprites = driver.initSprites(x, y);
            driver.ensureAnimations();
            driver.setIdle('down');
            sprites.sprite.setAlpha(0.85).setDepth(DISTRICT_DEPTHS.ghost);
            sprites.shadow.setAlpha(0.4);
            const label = this.addDistrictText(x, y - 26, name, 8, { color: '#80d8ff' })
                .setOrigin(0.5, 1)
                .setDepth(DISTRICT_DEPTHS.ghostLabel);
            this.ghosts.set(peerId, {
                species,
                sprite: sprites.sprite,
                shadow: sprites.shadow,
                label,
                driver,
                direction: 'down',
                walking: false,
            });
        } catch {
            /* a ghost sprite is flavor — the party sidebar still shows them */
        } finally {
            this.ghostsLoading.delete(peerId);
        }
    }

    private destroyGhost(ghost: DistrictGhost): void {
        ghost.sprite.destroy();
        ghost.shadow.destroy();
        ghost.label.destroy();
    }

    protected destroyGhosts(): void {
        for (const ghost of this.ghosts.values()) this.destroyGhost(ghost);
        this.ghosts.clear();
    }

    // ─── ambient chatter (doc 20 §5) ───

    /**
     * Mount the town-chatter layer on this map (doc 32 §6 H2).
     *
     * The plumbing is `DistrictChatter`'s; what each map states is who can
     * speak on it and where their bubble hangs. A map that never calls this
     * is simply a quiet one — the plot is, deliberately: the west road has
     * one tent and no cast.
     *
     * (The square still runs its own copy until H4 rebases it onto this
     * class; it calls the same `DistrictChatter`, so there is one
     * implementation of the layer rather than two.)
     */
    protected mountChatter(host: ChatterHost, createBubble: (text: string) => BubbleLike): void {
        this.chatterLayer = new DistrictChatter(this, this.chatterService, host, createBubble);
        // Glued on postupdate for the same reason the prompt is: update()
        // lags a physics step and the text shakes against the sprite.
        const followChatter = () => this.chatterLayer?.follow();
        const updateChatter = () => this.chatterLayer?.update();
        this.events.on('postupdate', followChatter);
        this.events.on('update', updateChatter);
        this.events.once('shutdown', () => {
            this.events.off('postupdate', followChatter);
            this.events.off('update', updateChatter);
        });
        // One cooldown of quiet on arrival: the map fades in, story beats get
        // first refusal, and nobody bickers over a cutscene.
        this.chatterLayer.quietForOneCooldown();
        void this.chatterService.refresh();
    }

    /**
     * The column channel (doc 30 §3.3, A5): a `PLAY_BEAM` with `column: true`
     * lands as a shaft of light on the leader. The square installs the same
     * listener; a map that never installs it still fades the sprite, it just
     * does not draw the shaft.
     */
    protected installColumnChannel(): void {
        this.onBus(AppEvents.PLAY_BEAM, data => {
            const geometry = resolveBeamGeometry(data, () => {
                const sprite = this.player?.sprite;
                return sprite ? { x: worldToTile(sprite.x), y: worldToTile(sprite.y) } : null;
            });
            if (!geometry) return;
            void this.beamRenderer.play(this, geometry.from, geometry.to, data.key, {
                fps: data.fps,
                holdMs: data.holdMs,
                flashFrame: data.flashFrame,
            });
        });
    }

    // ─── scripted scenes (doc 13 / doc 15 §0) ───

    /** PMD story dialogue (portraits + emotions); resolves the choices made. */
    protected async sayStory(lines: (string | StoryLine)[]): Promise<StoryTextResult> {
        const ref = this.dialogService.open<StoryTextDialogComponent, StoryTextData>(
            StoryTextDialogComponent,
            {
                data: { lines },
                disableClose: true,
                backdropClass: 'cdk-overlay-transparent-backdrop',
            },
        );
        const picks = (await firstValueFrom(ref.closed)) as unknown as
            | StoryTextResult
            | undefined;
        return picks ?? {};
    }

    /** The keyed say-pipeline bound to the recorded cast; null pre-cast. */
    protected async buildStoryScript(): Promise<StoryScript | null> {
        const cast = await this.storyState.cast();
        if (!cast) return null;
        return new StoryScript(this.trans, cast);
    }

    /**
     * Degraded pipeline for scenes with no Partner lines: the leader fills
     * both cast slots. Null pre-quiz (empty roster).
     */
    protected async buildLeaderStandInScript(): Promise<StoryScript | null> {
        const leader = await this.save.getLeader();
        if (!leader) return null;
        const stand = {
            rosterId: leader.id,
            species: leader.species,
            dexNo: leader.dexNo,
            name: this.storyState.speciesName(leader.species),
        };
        return new StoryScript(this.trans, { hero: stand, partner: stand });
    }

    /**
     * Scene-entry helper (doc 15 §0): input/camera boilerplate, portrait
     * pre-warm and the cast-swap garnish, hoisted out of the square by
     * doc 32 §6 H2 — the Play Yard's opening beat moved north with its
     * station, and a second copy of this would have been the third.
     *
     * `animations` is the scene's up-front declaration (`CutsceneStage`):
     * those animations are in place before the first beat and the cast loads
     * scoped to them.
     */
    protected async runStoryScene<T>(
        script: StoryScript,
        portraitDexNos: number[],
        scene: () => Promise<T>,
        animations?: CutsceneAnimationDecl,
    ): Promise<T | undefined> {
        this.sceneDirector = new CutsceneDirector(this);
        this.sceneStage = new CutsceneStage(this, this.pokemonLoader);
        this.cutsceneActive = true;
        this.player.inputLocked = true;
        this.session.updateLocalStatus({ inCutscene: 1 });
        try {
            // Warm all portraits so emotion swaps never flash mid-dialogue
            await this.portraits.preloadPortraitsFor(portraitDexNos);

            const leader = await this.save.getLeader();
            if (
                leader &&
                leader.id !== script.cast.hero.rosterId &&
                !(await this.save.getStoryFlag('act1-castswap-said'))
            ) {
                await this.sayStory([script.partner('story.common.castswap.1', 'Happy')]);
                await this.save.setStoryFlag('act1-castswap-said');
            }

            return await this.sceneStage.present(animations, scene);
        } finally {
            this.sceneStage.destroyAll();
            this.sceneDirector = undefined;
            this.sceneStage = undefined;
            this.cutsceneActive = false;
            this.player.inputLocked = false;
            this.setPlayerVisible(true);
            this.session.updateLocalStatus({ inCutscene: 0 });
            this.restoreCameraFollow();
        }
    }

    protected restoreCameraFollow(): void {
        if (this.player?.sprite) {
            this.cameras.main.startFollow(this.player.sprite, true, 0.1, 0.1);
        }
    }

    /** Story scenes stage the cast as actors; the live player hides meanwhile. */
    protected setPlayerVisible(visible: boolean): void {
        this.player?.sprite?.setVisible(visible);
        this.player?.shadow?.setVisible(visible);
    }

    // ─── helpers ───

    /**
     * Awaitable fade to black. Settles on the arrival fade-in taking the
     * effect over as well as on its own completion — read `fadeCameraToBlack`
     * before touching this; waiting on `FADE_OUT_COMPLETE` alone wedges the
     * scene for good.
     */
    protected fadeOut(ms: number): Promise<void> {
        return fadeCameraToBlack(this.cameras.main, ms, CAMERA_FADE_EVENTS);
    }

    /** One story key to prose (a missing key renders AS the key, doc 14 §3). */
    protected storyText(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** Crisp world text at this map's fixed zoom. */
    protected addDistrictText(
        x: number,
        y: number,
        text: string,
        sizeWorldPx: number,
        overrides: Phaser.Types.GameObjects.Text.TextStyle = {},
    ): Phaser.GameObjects.Text {
        return addWorldText(this, this.descriptor.zoom, x, y, text, sizeWorldPx, overrides);
    }

    /**
     * Coordinate picker: click anywhere to log that spot's world coords plus
     * the player's exact position — every anchor on a hand-painted map is a
     * first pass, so keep the logger handy.
     */
    private setupClickLogger(): void {
        this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
            const sprite = this.player?.sprite;
            console.info(
                `[${this.descriptor.key} dev] click { x: ${Math.round(pointer.worldX)}, ` +
                    `y: ${Math.round(pointer.worldY)} }` +
                    (sprite
                        ? ` | player { x: ${Math.round(sprite.x)}, y: ${Math.round(sprite.y)} }`
                        : ''),
            );
        });
    }

    protected override onShutdown(): void {
        this.chatterLayer?.destroy();
        this.chatterLayer = undefined;
        this.stationNpcs.clear();
        this.stationLabels.clear();
        this.destroyGhosts();
        this.ghostsLoading.clear();
        this.player?.destroy();
        this.obstacles?.destroy(true, true);
        this.obstacles = undefined;
    }
}
