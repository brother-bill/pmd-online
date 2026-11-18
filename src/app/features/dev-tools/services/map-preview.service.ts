import { Injectable, computed, inject, signal } from '@angular/core';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { Scenes } from '../../../shared/enums/scenes';
import { mapPreviewEntry, mapPreviewRoute } from '../../../shared/config/maps/map-preview-registry';
import type { MapPreviewEntry, MapPreviewSceneKey } from '../../../shared/config/maps/map-preview-registry';
import { DebugToolsService } from './debug-tools.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { SaveService } from '../../../core/services/save/save.service';
import { sameSaveContent } from '../../../core/services/sync/save-content';
import { MapPreviewStateService } from '../../../core/services/dev-state/map-preview-state.service';

/** The slice of a live scene a preview moves through (`BaseScene`). */
export interface MapPreviewScene {
    scene: { key: string; restart(data?: object): void };
    transitionTo(key: Scenes, data?: object): Promise<void>;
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
            // A camp stands on its own preview ground. Any other stop keeps
            // the ground already up: it means nothing off the plot, and
            // dropped here, BEFORE the handoff, it set the plot being left
            // restarting onto the save's own ground under the transition
            // (nightly run 44364007468: the beach preview never came, and
            // the plot stayed the current scene; `BaseScene.handingOff`).
            const terrain = route.scene === Scenes.Plot ? route.terrain : this.state.terrain();
            this.state.begin(entry.id, terrain);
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
        await current.transitionTo(key, { ...data });
    }
}
