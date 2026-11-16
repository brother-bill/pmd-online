import type { GridPosition } from '../../../shared/lib/dungeon/turn-system';
import { GraypatchWash } from '../../../features/story/lib/graypatch-wash';

/** How gray the patch room goes (1 = no colour left at all). */
const ROOM_WASH_AMOUNT = 0.9;
const ROOM_WASH_IN_MS = 600;
const ROOM_WASH_OUT_MS = 900;

/** Everything the graypatch beat needs from the dungeon scene. */
export interface GraypatchDeps {
    scene: Phaser.Scene;
    /** Room membership of a grid tile (0xff = corridor / out of bounds). */
    roomIndexAt(pos: GridPosition): number;
    /** Hard-stop the floor BGM (the CUT is the point — no fade). */
    stopMusic(): void;
    /** Bring the floor BGM back after the silence. */
    resumeMusic(): void;
    /** '…' over the partner's head, if an ally is following. */
    emotePartner(): void;
    /** The single exit line + beat write (fires once, after the hole). */
    onExited(): Promise<void>;
}

/**
 * Doc 15 A1-5 `first-graypatch` — the Silence's first on-screen appearance
 * (d3 f3, once per profile). One room of the generated floor is the patch:
 *
 *  - crossing INTO it kills the music mid-note and desaturates the screen
 *    (`GraypatchWash`: a real grayscale camera filter + cool vignette);
 *    no dialog fires — the Partner gets one '…' and nothing is explained
 *  - crossing OUT holds a deliberate 2-second hole of silence, then the
 *    music returns and exactly one Partner line fires
 *
 * Pure presentation + a local story beat: nothing here touches shared MP
 * state (each player meets their own first graypatch).
 */
export class GraypatchRoom {
    private state: 'armed' | 'inside' | 'done' = 'armed';
    private washLayer?: GraypatchWash;
    private lastRoom = 0xff;

    constructor(
        private readonly deps: GraypatchDeps,
        /** The room chosen as the patch (never the spawn room). */
        private readonly roomIndex: number,
    ) {}

    /** Cheap per-frame poll — reacts only on room transitions. */
    update(playerPos: GridPosition): void {
        if (this.state === 'done') return;
        const room = this.deps.roomIndexAt(playerPos);
        if (room === this.lastRoom) return;
        this.lastRoom = room;

        if (this.state === 'armed' && room === this.roomIndex) {
            this.state = 'inside';
            this.enter();
        } else if (this.state === 'inside' && room !== this.roomIndex) {
            this.state = 'done';
            void this.exit();
        }
    }

    /** The wash while it is on screen (diagnostics read it). */
    get wash(): GraypatchWash | undefined {
        return this.washLayer;
    }

    /** The player is in the patch room right now. */
    get inside(): boolean {
        return this.state === 'inside';
    }

    /**
     * The floor is ending with the player still inside — the patch is the
     * stairs' room, so this is the common way out. The colour comes back
     * with the new floor (no fade, no silence hole: the next floor's music
     * is already starting), and the one exit line still plays, once.
     */
    async leaveFloor(): Promise<void> {
        if (this.state !== 'inside') {
            this.destroy();
            return;
        }
        this.destroy();
        await this.deps.onExited();
    }

    destroy(): void {
        this.washLayer?.destroy();
        this.washLayer = undefined;
        this.state = 'done';
    }

    private enter(): void {
        this.deps.stopMusic();
        this.washLayer = new GraypatchWash(this.deps.scene);
        void this.washLayer.wash(ROOM_WASH_AMOUNT, ROOM_WASH_IN_MS);
        this.deps.emotePartner();
    }

    private async exit(): Promise<void> {
        const wash = this.washLayer;
        if (wash) {
            void wash.heal(ROOM_WASH_OUT_MS).then(() => {
                wash.destroy();
                if (this.washLayer === wash) this.washLayer = undefined;
            });
        }
        // The deliberate hole: the world stays silent a beat after the color
        // comes back, so the player notices the silence by its ending
        await new Promise<void>(resolve =>
            this.deps.scene.time.delayedCall(2000, () => resolve()),
        );
        this.deps.resumeMusic();
        await this.deps.onExited();
    }
}

/**
 * Pick the patch room.
 *
 * The room that holds the stairs, when that is not the spawn room: every
 * player heading down walks into it, so the beat cannot be skipped by a
 * player who never detours (owner playtest 2026-11-03 — the old pick, the
 * lowest-index room, was often off the route and never fired). Otherwise
 * the lowest room index on the floor that is NOT the spawn room. Both are
 * deterministic per layout — same seed, same patch. Returns null when the
 * floor has no second room to give.
 */
export function chooseGraypatchRoom(
    roomIndexAt: (pos: GridPosition) => number,
    spawn: GridPosition,
    floorSize: { width: number; height: number },
    stairs?: GridPosition | null,
): number | null {
    const spawnRoom = roomIndexAt(spawn);
    if (stairs) {
        const stairsRoom = roomIndexAt(stairs);
        // 0xf0+ are corridors/special markers in the generator's scheme
        if (stairsRoom < 0xf0 && stairsRoom !== spawnRoom) return stairsRoom;
    }
    let best: number | null = null;
    for (let x = 0; x < floorSize.width; x++) {
        for (let y = 0; y < floorSize.height; y++) {
            const room = roomIndexAt({ x, y });
            if (room >= 0xf0 || room === spawnRoom) continue;
            if (best === null || room < best) best = room;
        }
    }
    return best;
}
