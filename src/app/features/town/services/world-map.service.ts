import { Injectable, inject, signal } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import {
    SetOutDialogComponent,
    type SetOutResult,
    type SetOutVisit,
} from '../../../shared/components/dialog/set-out-dialog/set-out-dialog.component';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { WorldMapArtService } from './world-map-art.service';

/** The gate's answer is a region visit (R2), not a place to enter. */
export function isRegionVisit(result: DungeonDef | SetOutVisit | undefined): result is SetOutVisit {
    return !!result && 'kind' in result && result.kind === 'visit';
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
 * `DungeonDef`, the Pit/Raid id-only sentinel, a `SetOutVisit` (R2), or
 * undefined for "backed out". `isOpen` stays true while the gate is up, for
 * the scenes that OR it into their input gates; `close()` takes it down (a
 * scene handoff).
 */
@Injectable({ providedIn: 'root' })
export class WorldMapService {
    private readonly dialogs = inject(DialogService);
    private readonly art = inject(WorldMapArtService);

    private readonly _isOpen = signal(false);
    readonly isOpen = this._isOpen.asReadonly();

    private ref: DialogRef<SetOutResult, SetOutDialogComponent> | null = null;

    /** Open Set Out Exploring; resolves with its answer. A second ask while it is up waits on the same gate. */
    async openGate(): Promise<DungeonDef | SetOutVisit | undefined> {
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
            return await firstValueFrom(ref.closed);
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
