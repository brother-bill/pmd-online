import type { GridPosition } from '../lib/turn-system';
import { GraypatchWash } from '../../story/lib/graypatch-wash';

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
    /**
     * The graypatch reveal cue (`GRAYPATCH_REVEAL_SFX`), played as the color
     * starts coming back when the player walks out of the patch. Leaving by
     * the stairs while still inside plays nothing: the color comes back with
     * the next floor, not in front of the player, under the stairs' own sound.
     */
    revealCue?(): void;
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
    /** Armed with the leader already standing in the patch: the tile it starts on, until its first step. */
    private startTile: GridPosition | null;

    constructor(
        private readonly deps: GraypatchDeps,
        /** The patch: the stairs' room (`storyObjectRoom`), which may be the spawn room. */
        private readonly roomIndex: number,
        /**
         * Where the leader stands as the patch arms, when that is inside the
         * patch (the stairs share the spawn room). The patch then counts as
         * entered on the leader's first step: the wash and the silence start
         * there, rather than under the floor's arrival or never at all (a
         * player who starts inside crosses no doorway into it).
         */
        startsInsideAt?: GridPosition | null,
    ) {
        this.startTile = startsInsideAt ? { ...startsInsideAt } : null;
    }

    /** Cheap per-frame poll — reacts only on room transitions. */
    update(playerPos: GridPosition): void {
        if (this.state === 'done') return;
        if (this.startTile) {
            if (playerPos.x === this.startTile.x && playerPos.y === this.startTile.y) return;
            this.startTile = null;
        }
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
        this.washLayer = new GraypatchWash(this.deps.scene, { revealCue: () => this.deps.revealCue?.() });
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
