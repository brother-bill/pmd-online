import type Phaser from 'phaser';
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { WALKER_BODY_DY } from '../../../../shared/class/walker-body';
import { freshSeed } from '../../../../features/dungeon/lib/rng';
import type { KitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import { compileKitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import { customerSpecies, gridOf } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { LightingPhase } from '../../../../shared/lib/lighting/lighting-clock';
import type { MapPoint } from '../../../../features/town/scenes/district/district-map';
import type { RestaurantLayout } from '../restaurant-map';
import { CafeCrowdLayer } from './cafe-crowd-layer';
import { SpindaRounds, cellAt } from './spinda-rounds';
import type { SpindaHost } from './spinda-rounds';

/**
 * Everything that makes the café feel lived in while nobody is cooking
 * (owner 2026-11-06), behind one object the scene ticks: the crowd
 * (`cafe-crowd.ts`, drawn by `CafeCrowdLayer`) and Spinda's rounds
 * (`spinda-rounds.ts`).
 *
 * Which room it is decides what runs (`CafeRoomMode`):
 *
 * - `lobby` — walking in, or just visiting: the crowd in the blueprint's own
 *   room, and Spinda pottering.
 * - `planning` — between two days of a run: the crowd in the run's room as
 *   the machine has it (`gridOf`), keeping off any table still holding
 *   plates. Spinda stays at her post: the chefs own the kitchen floor.
 * - `shift` — a service from its countdown to its results, or one being
 *   fetched to watch: no crowd at all (the machine's customers are the
 *   room's), and Spinda back at her post at once.
 *
 * Nothing here is scored, saved or sent, and no input is read: it is
 * set dressing only, and two players in one café each see their own.
 */

export type CafeRoomMode = { kind: 'lobby' } | { kind: 'planning'; state: KitchenState } | { kind: 'shift' };

/** What the scene lends: the room, the clock, the walker, Spinda, and whether a dialog owns the screen. */
export interface CafeAmbienceHost {
    scene: Phaser.Scene;
    layout: RestaurantLayout;
    /** The palette dungeon's spawn table: the café's customers come from it (`customerSpecies`). */
    speciesPool: readonly string[];
    /** The lobby's menu: what a guest orders when no run says otherwise. */
    lobbyMenu: readonly string[];
    storyText: (key: string) => string;
    reducedMotion: boolean;
    /** The hub clock's phase now (`lightingPhaseAtTime` on `TownLightingService.now()`). */
    phase(): LightingPhase;
    /** The walker's sprite position, or null while it is hidden or not built. */
    walkerAt(): MapPoint | null;
    spinda: Pick<SpindaHost, 'body' | 'moveStation'>;
    /** A dialog, a cutscene or the menu owns the room. */
    busy(): boolean;
}

/** The phase is a clock read; once every few seconds is plenty for "is it night yet". */
const PHASE_REFRESH_MS = 5000;

export class CafeAmbience {
    private crowd?: CafeCrowdLayer;
    private crowdGrid?: KitchenGrid;
    private readonly spinda: SpindaRounds;
    private readonly rng: () => number;
    private readonly cast: string[];
    private phaseNow?: LightingPhase;
    private phaseAgeMs = 0;
    private wasLobby = false;
    private destroyed = false;

    constructor(
        private readonly host: CafeAmbienceHost,
        rng: () => number = mulberry32(freshSeed()),
    ) {
        this.rng = rng;
        this.cast = customerSpecies(rng, host.speciesPool).slice(0, BALANCE.restaurant.ambience.castSize);
        this.spinda = new SpindaRounds(host.layout, { ...host.spinda, held: () => this.spindaHeld() }, rng);
    }

    /** Once a frame. */
    update(deltaMs: number, mode: CafeRoomMode): void {
        if (this.destroyed) return;
        this.phaseAgeMs += deltaMs;
        const lobby = mode.kind === 'lobby';
        if (lobby) this.spinda.update(deltaMs);
        else if (this.wasLobby) this.spinda.home();
        this.wasLobby = lobby;

        const grid = this.gridFor(mode);
        if (grid !== this.crowdGrid) {
            this.crowd?.destroy();
            this.crowd = grid && mode.kind !== 'shift' ? this.makeCrowd(grid, mode) : undefined;
            this.crowdGrid = grid;
        }
        this.crowd?.update(deltaMs);
    }

    /** For `__pmdTestApi.cafeCrowd()`: guests in the room and where Spinda's walk-up stands. */
    snapshot(): { guests: number; spinda: MapPoint | null } {
        const body = this.host.spinda.body();
        return {
            guests: this.crowd?.guestCount() ?? 0,
            spinda: body ? { x: Math.round(body.sprite.x), y: Math.round(body.sprite.y) } : null,
        };
    }

    destroy(): void {
        this.destroyed = true;
        this.crowd?.destroy();
        this.crowd = undefined;
        this.crowdGrid = undefined;
    }

    private gridFor(mode: CafeRoomMode): KitchenGrid | undefined {
        switch (mode.kind) {
            case 'shift':
                return undefined;
            case 'planning':
                return gridOf(mode.state);
            case 'lobby':
                // Customer routes read only the cells; no upgrade moves a seat.
                return compileKitchenGrid(this.host.layout.blueprint.id, [], this.host.lobbyMenu);
        }
    }

    private makeCrowd(grid: KitchenGrid, mode: CafeRoomMode): CafeCrowdLayer {
        const state = mode.kind === 'planning' ? mode.state : undefined;
        const menu = state ? state.menu : this.host.lobbyMenu;
        return new CafeCrowdLayer({
            scene: this.host.scene,
            room: { grid, menu, cast: this.cast },
            layout: this.host.layout,
            phase: () => this.phase(),
            storyText: this.host.storyText,
            reducedMotion: this.host.reducedMotion,
            rng: this.rng,
            firstId: 1 + Math.floor(this.rng() * 1_000_000),
            seatTaken: seat => this.walkerCell() === seat,
            // Between days a table may still hold the day's plates.
            tableBusy: state
                ? t => (state.cells[t]?.count ?? 0) > 0 || (state.cells[t]?.holds.length ?? 0) > 0
                : undefined,
        });
    }

    private phase(): LightingPhase {
        if (this.phaseNow === undefined || this.phaseAgeMs >= PHASE_REFRESH_MS) {
            this.phaseNow = this.host.phase();
            this.phaseAgeMs = 0;
        }
        return this.phaseNow;
    }

    /** The cell under the walker's feet (its box hangs `WALKER_BODY_DY` below the sprite). */
    private walkerCell(): number {
        const at = this.host.walkerAt();
        return at ? cellAt(this.host.layout, { x: at.x, y: at.y + WALKER_BODY_DY }) : -1;
    }

    private spindaHeld(): boolean {
        if (this.host.busy()) return true;
        const body = this.host.spinda.body();
        const at = this.host.walkerAt();
        if (!body || !at) return false;
        return Math.hypot(at.x - body.sprite.x, at.y - body.sprite.y) < BALANCE.restaurant.ambience.spinda.playerNearPx;
    }
}
