import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { placementFor } from '../../../shared/config/regions/regions.config';
import type {
    SetOutDialogComponent,
    SetOutDialogData,
    SetOutJoinRun,
    SetOutResult,
    SetOutStoryRun,
    SetOutVisit,
} from '../../dungeon/ui/dialog/set-out-dialog/set-out-dialog.component';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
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

/** The gate's answer is to join the party's run in progress (doc 50 §7a.5). */
export function isJoinRunChoice(result: SetOutResult | undefined): result is SetOutJoinRun {
    return !!result && 'kind' in result && result.kind === 'join-run';
}

/**
 * The region the gate's answer sets out to: a visit's region, or the region
 * a chosen place stands in. Null for the Pit, a raid, a story run, a join
 * (the party's run is wherever the party is), a place on no region (a story
 * descent) and backing out.
 */
export function setOutRegion(result: SetOutResult | undefined): string | null {
    if (!result) return null;
    if (isRegionVisit(result)) return result.regionId;
    if (isStoryRunChoice(result)) return null;
    if (isJoinRunChoice(result)) return null;
    return placementFor(result.id)?.regionId ?? null;
}

/**
 * Set Out Exploring's component, fetched on first use. It is a chunk of its
 * own (with the gate's map, tabs and route cards, ~145 KB) so it is off the
 * boot path the title screen downloads (PMD-04, 2026-12-13, when the boot
 * closure went over `BOOT_JS_BUDGET`). The square starts the fetch on
 * arrival ({@link WorldMapService.prefetch}), so the gate does not wait on it.
 */
let setOutDialogLoad: Promise<typeof SetOutDialogComponent> | null = null;
function loadSetOutDialog(): Promise<typeof SetOutDialogComponent> {
    setOutDialogLoad ??= import('../../dungeon/ui/dialog/set-out-dialog/set-out-dialog.component').then(
        module => module.SetOutDialogComponent,
        (error: unknown) => {
            // A failed fetch (a deploy mid-session) is asked for again next time.
            setOutDialogLoad = null;
            throw error;
        },
    );
    return setOutDialogLoad;
}

/** How the gate gets its component: the lazy chunk above (a spec hands in a stand-in). */
export const SET_OUT_DIALOG_LOADER = new InjectionToken<() => Promise<typeof SetOutDialogComponent>>(
    'SET_OUT_DIALOG_LOADER',
    { providedIn: 'root', factory: () => loadSetOutDialog },
);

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
 * the scenes that OR it into their input gates, and from the moment it is
 * asked for, while its component is still being fetched; `close()` takes it
 * down (a scene handoff), and a gate closed before its component landed
 * never opens. The region an answer sets out to is stamped on
 * `WorldMapHereService`, the map's "You are here" for the next open.
 */
@Injectable({ providedIn: 'root' })
export class WorldMapService {
    private readonly dialogs = inject(DialogService);
    private readonly art = inject(WorldMapArtService);
    private readonly here = inject(WorldMapHereService);
    private readonly crashReports = inject(CrashReportService);
    private readonly loadDialog = inject(SET_OUT_DIALOG_LOADER);

    private readonly _isOpen = signal(false);
    readonly isOpen = this._isOpen.asReadonly();

    /** The gate being asked for or up: a second ask waits on the same one. */
    private gate: Promise<SetOutResult | undefined> | null = null;
    private ref: DialogRef<SetOutResult, SetOutDialogComponent> | null = null;
    /** `close()` came while the component was still being fetched. */
    private closedWhileLoading = false;

    /** Start fetching the gate's component (the square, on arrival). A no-op once started. */
    prefetch(): void {
        this.loadDialog().catch(() => undefined); // openGate asks again, and reports
    }

    /**
     * Open Set Out Exploring; resolves with its answer. A second ask while it
     * is up waits on the same gate. `data.focus` opens it on one row or one
     * region (`SetOutDialogData.focus`): the board's Daily Descent notice
     * (doc 87 §4.4), a region map's door or its own gate (doc 68 §5). A
     * gate opened with no `focus` opens on the dungeon last entered
     * (`SetOutDialogData.lastDungeon`, owner 2026-12-23). A
     * region map that opens it hands the answer to the square
     * (`set-out-handoff.ts`), which starts the run.
     */
    openGate(data?: SetOutDialogData): Promise<SetOutResult | undefined> {
        this.gate ??= this.runGate(data);
        return this.gate;
    }

    private async runGate(data?: SetOutDialogData): Promise<SetOutResult | undefined> {
        // The Map view's painting, in flight before anyone presses Map. The
        // square starts it on arrival; this covers a gate opened before that
        // landed (a cold cache, a slow CDN). A no-op once started.
        this.art.ensureLoaded();
        this._isOpen.set(true);
        this.closedWhileLoading = false;
        try {
            let component: typeof SetOutDialogComponent;
            try {
                component = await this.loadDialog();
            } catch (error) {
                // The chunk did not come (offline, a deploy mid-session): the
                // gate answers "backed out", so the door can be tried again.
                this.crashReports.reportRejection('world-map/set-out-dialog')(error);
                return undefined;
            }
            // Opened for nothing in particular, it opens on the dungeon last entered.
            const lastDungeon = data?.focus ? null : this.here.dungeon();
            const opensWith = lastDungeon ? { ...data, lastDungeon } : data;
            let result: SetOutResult | undefined;
            if (!this.closedWhileLoading) {
                const ref = this.dialogs.open<SetOutDialogComponent, SetOutDialogData, SetOutResult>(component, {
                    ariaModal: true,
                    ...(opensWith ? { data: opensWith } : {}),
                });
                this.ref = ref;
                result = await firstValueFrom(ref.closed);
            }
            this.here.setOutTo(setOutRegion(result));
            return result;
        } finally {
            this.ref = null;
            this.gate = null;
            this._isOpen.set(false);
        }
    }

    /** Take the gate down with no answer (a scene handoff). */
    close(): void {
        if (this.gate && !this.ref) this.closedWhileLoading = true;
        this.ref?.close();
    }
}
