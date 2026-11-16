import { Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { Scenes } from '../../../shared/enums/scenes';
import { mapPreviewEntry, mapPreviewRoute } from '../../../shared/config/map-preview-registry';
import type { MapPreviewEntry, MapPreviewSceneKey } from '../../../shared/config/map-preview-registry';
import { DebugToolsService } from '../debug-tools/debug-tools.service';
import { SceneService } from '../scene/scene.service';
import { SyncService } from '../sync/sync.service';
import { SaveService } from '../save/save.service';
import { sameSaveContent } from '../sync/save-content';
import { MapPreviewStateService } from './map-preview-state.service';

/** The slice of a live scene a preview moves through (`BaseScene`). */
export interface MapPreviewScene {
    scene: { key: string; restart(data?: object): void };
    transitionTo(key: Scenes, SceneClass: new (...args: never[]) => unknown, data?: object): Promise<void>;
}

/** Resolves a scene key to its class: lazy, so the scenes stay out of this service's chunk. */
export type MapPreviewSceneLoader = (key: MapPreviewSceneKey) => Promise<new (...args: never[]) => unknown>;

/** The scene classes a preview can stand in, each a dynamic import (`enter-zone.ts`'s way). */
export const MAP_PREVIEW_SCENE_LOADER = new InjectionToken<MapPreviewSceneLoader>('MAP_PREVIEW_SCENE_LOADER', {
    providedIn: 'root',
    factory: () => loadPreviewScene,
});

async function loadPreviewScene(key: MapPreviewSceneKey): Promise<new (...args: never[]) => unknown> {
    switch (key) {
        case Scenes.HubWorld: return (await import('../../../features/town/scenes/hub-world/hub-world.scene')).HubWorldScene;
        case Scenes.DistrictNorth: return (await import('../../../features/town/scenes/district/guild-grounds.scene')).GuildGroundsScene;
        case Scenes.DistrictSouth: return (await import('../../../features/town/scenes/district/landing.scene')).LandingScene;
        case Scenes.Club: return (await import('../../../features/rhythm/scenes/club.scene')).ClubScene;
        case Scenes.Restaurant: return (await import('../../scenes/restaurant/restaurant.scene')).RestaurantScene;
        case Scenes.Plot: return (await import('../../../features/home/scenes/plot.scene')).PlotScene;
        case Scenes.HomeRoom: return (await import('../../../features/home/scenes/home-room.scene')).HomeRoomScene;
        case Scenes.BeachIntro: return (await import('../../../features/story/scenes/beach-intro/beach-intro.scene')).BeachIntroScene;
        case Scenes.Zone: return (await import('../../../features/town/scenes/zone/zone.scene')).ZoneScene;
        case Scenes.MapPreview: return (await import('../../scenes/map-preview/backdrop-preview.scene')).BackdropPreviewScene;
    }
}

/**
 * Where a preview may START: a town scene with nothing in flight, which
 * Return can rebuild from the save alone (no slug, no run, no shift).
 */
export const MAP_PREVIEW_ORIGINS: ReadonlySet<string> = new Set<string>([
    Scenes.HubWorld,
    Scenes.DistrictNorth,
    Scenes.DistrictSouth,
    Scenes.Plot,
    Scenes.HomeRoom,
]);

export type MapPreviewRefusal = 'gate' | 'no-target' | 'no-scene' | 'origin' | 'busy';

/**
 * The developer map browser's teleport (Dev tools → Maps → Map browser,
 * owner 2026-10-22). Behind the developer gate (`?dev` and an
 * admin; a dev build waives the admin half), like the square v3 preview.
 *
 * ## The no-persistence guarantee, in two layers
 *
 * 1. **Quiet.** While a preview is up (`MapPreviewStateService.active`), the
 *    story director hands out no beat, the square skips its whole entry
 *    flow (grants, gifts, story, team name), the plot skips its day roll,
 *    seeding and home story, the beach shows its stage without the script,
 *    a camp is drawn from the preview's ground rather than a written pick,
 *    and the cloud checkpoint holds its push until the preview ends.
 * 2. **Put back.** The first preview snapshots the save
 *    (`SyncService.buildSaveBlob`, the blob the cloud stores). Return builds
 *    it again and, if anything at all still changed it, restores the
 *    snapshot (`SaveService.importBlob`) BEFORE walking back. Only then does
 *    the preview end and the player arrive where they started.
 *
 * Previews chain: picking another map from the banner keeps the first
 * snapshot and the first origin.
 */
@Injectable({ providedIn: 'root' })
export class MapPreviewService {
    private readonly state = inject(MapPreviewStateService);
    private readonly tools = inject(DebugToolsService);
    private readonly scenes = inject(SceneService);
    private readonly sync = inject(SyncService);
    private readonly save = inject(SaveService);
    private readonly loadScene = inject(MAP_PREVIEW_SCENE_LOADER);

    private snapshot: PmdSaveBlob | null = null;
    private origin: MapPreviewSceneKey | null = null;
    private busy = false;
    private readonly _lastRestored = signal(false);

    readonly active = this.state.active;
    /** The row on screen, while previewing. */
    readonly entry = computed(() => {
        const id = this.state.entryId();
        return id === null ? null : mapPreviewEntry(id) ?? null;
    });
    /** Did the last Return have to put the save back? (A diagnostic: it should not.) */
    readonly lastRestored = this._lastRestored.asReadonly();

    /** The developer gate (`DebugToolsService.canUseDevTools`). */
    available(): boolean {
        return this.tools.canUseDevTools();
    }

    /** Could a preview start from the scene on screen right now? */
    canStartHere(): boolean {
        if (this.state.active()) return true;
        const key = this.scenes.getCurrentScene()?.scene.key;
        return key !== undefined && MAP_PREVIEW_ORIGINS.has(key);
    }

    /** Teleport into `entry`'s map in preview mode. Resolves with why it refused, or null once entered. */
    async preview(entry: MapPreviewEntry): Promise<MapPreviewRefusal | null> {
        if (!this.available()) return 'gate';
        if (!entry.target) return 'no-target';
        if (this.busy) return 'busy';
        const current = this.currentScene();
        if (!current) return 'no-scene';
        const first = !this.state.active();
        if (first && !MAP_PREVIEW_ORIGINS.has(current.scene.key)) return 'origin';
        this.busy = true;
        try {
            if (first) {
                this.snapshot = await this.sync.buildSaveBlob();
                this.origin = current.scene.key as MapPreviewSceneKey;
            }
            const route = mapPreviewRoute(entry.target);
            this.state.begin(entry.id, route.terrain);
            await this.enter(current, route.scene, route.data);
            return null;
        } finally {
            this.busy = false;
        }
    }

    /**
     * Back where the first preview started, with the save exactly as it was
     * then. False when no preview is up.
     */
    async returnFromPreview(): Promise<boolean> {
        if (!this.state.active() || this.busy) return false;
        this.busy = true;
        try {
            const snapshot = this.snapshot;
            let restored = false;
            if (snapshot) {
                const now = await this.sync.buildSaveBlob();
                if (!sameSaveContent(now, snapshot)) {
                    await this.save.importBlob(snapshot);
                    restored = true;
                }
            }
            this._lastRestored.set(restored);
            const origin = this.origin ?? Scenes.HubWorld;
            this.snapshot = null;
            this.origin = null;
            // Ended BEFORE the walk back: the origin is entered as in play.
            this.state.end();
            const current = this.currentScene();
            if (current) await this.enter(current, origin, {});
            return true;
        } finally {
            this.busy = false;
        }
    }

    private currentScene(): MapPreviewScene | undefined {
        return this.scenes.getCurrentScene() as unknown as MapPreviewScene | undefined;
    }

    /** The scene's own entry; a restart when it is already the live one (camp → camp). */
    private async enter(current: MapPreviewScene, key: MapPreviewSceneKey, data: object): Promise<void> {
        if (current.scene.key === key) {
            current.scene.restart({ ...data });
            return;
        }
        const SceneClass = await this.loadScene(key);
        await current.transitionTo(key, SceneClass, { ...data });
    }
}
