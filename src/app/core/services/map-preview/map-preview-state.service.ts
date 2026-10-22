import { Injectable, computed, signal } from '@angular/core';
import type { TerrainId } from '../../../shared/config/terrain-registry';

/**
 * What a developer map preview (Settings → Developer → Map browser) is
 * showing right now, and nothing else: no dependencies, so the services the
 * preview has to quieten (`StoryDirectorService`, `SyncService`,
 * `HomeTerrainService`) can read it without a cycle through
 * `MapPreviewService`, which needs them.
 *
 * While `active()` is true the game is in PREVIEW: story moments hand out no
 * beat, the cloud checkpoint holds its push, and the plot draws
 * `terrain()` instead of the player's own ground. The save is snapshotted
 * before the first preview and put back on Return if anything still
 * changed it (`MapPreviewService.returnFromPreview`).
 */
@Injectable({ providedIn: 'root' })
export class MapPreviewStateService {
    private readonly _entryId = signal<string | null>(null);
    private readonly _terrain = signal<TerrainId | null>(null);
    private readonly afterPreview: (() => void)[] = [];

    /** The registry id of the map on screen, or null outside a preview. */
    readonly entryId = this._entryId.asReadonly();
    readonly active = computed(() => this._entryId() !== null);
    /** The ground a camp preview stands on (`PlotScene` reads it through `HomeTerrainService`). */
    readonly terrain = this._terrain.asReadonly();

    begin(entryId: string, terrain: TerrainId | null = null): void {
        this._entryId.set(entryId);
        this._terrain.set(terrain);
    }

    /** Leave preview mode and run whatever was held for it, once each. */
    end(): void {
        this._entryId.set(null);
        this._terrain.set(null);
        for (const run of this.afterPreview.splice(0)) {
            try {
                run();
            } catch {
                /* a deferred checkpoint is best-effort */
            }
        }
    }

    /**
     * Run `work` once the preview ends (now, when none is active). The cloud
     * checkpoint parks itself here rather than pushing a save mid-preview.
     */
    whenInactive(work: () => void): void {
        if (!this.active()) {
            work();
            return;
        }
        this.afterPreview.push(work);
    }
}
