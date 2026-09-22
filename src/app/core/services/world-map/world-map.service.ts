import { Injectable, signal } from '@angular/core';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';

/**
 * The dungeon gate's world map (doc 41), as a bridge between the scene that
 * asks for it and the overlay that draws it — the `HubMenuService` shape.
 *
 * The map is a design-space overlay, not a CDK dialog (doc 41 §3.1), so it
 * does NOT count toward `DialogService.hasOpenDialogs()`. Scenes read
 * `isOpen` instead and OR it into their own input gate
 * (`DistrictScene.isUiCaptured`), exactly as they do the Tab menu.
 *
 * `open()` resolves with what the gate dialog always closed with: the chosen
 * `DungeonDef`, the Pit/Raid id-only sentinel, or undefined for "backed out".
 * The launch path downstream of that promise does not change (§7.2).
 */
@Injectable({ providedIn: 'root' })
export class WorldMapService {
    private readonly _isOpen = signal(false);
    readonly isOpen = this._isOpen.asReadonly();

    private settle?: (result: DungeonDef | undefined) => void;

    /** Show the map; resolves once the player picks a door or backs out. */
    open(): Promise<DungeonDef | undefined> {
        // A second ask while it is up gets the first one's answer, never a
        // stranded promise.
        this.settle?.(undefined);
        this._isOpen.set(true);
        return new Promise(resolve => {
            this.settle = resolve;
        });
    }

    /** The overlay's half: take the map down and answer whoever opened it. */
    close(result?: DungeonDef): void {
        const settle = this.settle;
        this.settle = undefined;
        this._isOpen.set(false);
        settle?.(result);
    }
}
