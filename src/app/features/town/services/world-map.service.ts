import { Injectable, inject, signal } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { placementFor } from '../../../shared/config/regions/regions.config';
import {
    SetOutDialogComponent,
    type SetOutResult,
    type SetOutStoryRun,
    type SetOutVisit,
} from '../../dungeon/ui/dialog/set-out-dialog/set-out-dialog.component';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { WorldMapArtService } from './world-map-art.service';
import { WorldMapHereService } from './world-map-here.service';

/** The gate's answer is a region visit (R2), not a place to enter. */
export function isRegionVisit(result: SetOutResult | undefined): result is SetOutVisit {
    return !!result && 'kind' in result && result.kind === 'visit';
}

/** The gate's answer is a story run left for later (R74), started from the Story tab. */
export function isStoryRunChoice(result: SetOutResult | undefined): result is SetOutStoryRun {
    return !!result && 'kind' in result && result.kind === 'story-run';
}

/**
 * The region the gate's answer sets out to: a visit's region, or the region
 * a chosen place stands in. Null for the Pit, a raid, a story run, a place
 * on no region (a story descent) and backing out.
 */
export function setOutRegion(result: SetOutResult | undefined): string | null {
    if (!result) return null;
    if (isRegionVisit(result)) return result.regionId;
    if (isStoryRunChoice(result)) return null;
    return placementFor(result.id)?.regionId ?? null;
}

/**
 * The square's gate door: Set Out Exploring (doc 69 §4).
 *
 * Since the owner's playtest of 2026-11-03 the world map is the gate's own
 * Map view (a List / Map toggle in its header), not a second overlay the
 * gate closed itself to open, so "how do I get back to Set Out Exploring
 * from the map" has no answer to give: you never left it. The old
 * design-space overlay (doc 41) and its dungeon list are gone.
 *
 * `openGate()` resolves with what the gate closes with: the chosen
 * `DungeonDef`, the Pit/Raid id-only sentinel, a `SetOutVisit` (R2), a
 * `SetOutStoryRun` (R74), or undefined for "backed out". `isOpen` stays true while the gate is up, for
 * the scenes that OR it into their input gates; `close()` takes it down (a
 * scene handoff). The region an answer sets out to is stamped on
 * `WorldMapHereService`, the map's "You are here" for the next open.
 */
@Injectable({ providedIn: 'root' })
export class WorldMapService {
    private readonly dialogs = inject(DialogService);
    private readonly art = inject(WorldMapArtService);
    private readonly here = inject(WorldMapHereService);

    private readonly _isOpen = signal(false);
    readonly isOpen = this._isOpen.asReadonly();

    private ref: DialogRef<SetOutResult, SetOutDialogComponent> | null = null;

    /** Open Set Out Exploring; resolves with its answer. A second ask while it is up waits on the same gate. */
    async openGate(): Promise<SetOutResult | undefined> {
        // The Map view's painting, in flight before anyone presses Map. The
        // square starts it on arrival; this covers a gate opened before that
        // landed (a cold cache, a slow CDN). A no-op once started.
        this.art.ensureLoaded();
        const ref =
            this.ref ??
            this.dialogs.open<SetOutDialogComponent, never, SetOutResult>(SetOutDialogComponent, {
                ariaModal: true,
            });
        this.ref = ref;
        this._isOpen.set(true);
        try {
            const result = await firstValueFrom(ref.closed);
            this.here.setOutTo(setOutRegion(result));
            return result;
        } finally {
            if (this.ref === ref) {
                this.ref = null;
                this._isOpen.set(false);
            }
        }
    }

    /** Take the gate down with no answer (a scene handoff). */
    close(): void {
        this.ref?.close();
    }
}
