import type { GridPosition } from '../../../shared/lib/dungeon/turn-system';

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
 *  - crossing INTO it kills the music mid-note and desaturates the screen;
 *    no dialog fires — the Partner gets one '…' and nothing is explained
 *  - crossing OUT holds a deliberate 2-second hole of silence, then the
 *    music returns and exactly one Partner line fires
 *
 * Pure presentation + a local story beat: nothing here touches shared MP
 * state (each player meets their own first graypatch).
 */
export class GraypatchRoom {
    private state: 'armed' | 'inside' | 'done' = 'armed';
    private overlay?: Phaser.GameObjects.Rectangle;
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

    destroy(): void {
        this.overlay?.destroy();
        this.overlay = undefined;
        this.state = 'done';
    }

    private enter(): void {
        this.deps.stopMusic();
        const camera = this.deps.scene.cameras.main;
        this.overlay = this.deps.scene.add
            .rectangle(
                camera.width / 2,
                camera.height / 2,
                camera.width * 2,
                camera.height * 2,
                0x9aa0a8,
            )
            .setScrollFactor(0)
            .setDepth(8990)
            .setAlpha(0);
        this.deps.scene.tweens.add({ targets: this.overlay, alpha: 0.4, duration: 350 });
        this.deps.emotePartner();
    }

    private async exit(): Promise<void> {
        const overlay = this.overlay;
        if (overlay) {
            this.deps.scene.tweens.add({
                targets: overlay,
                alpha: 0,
                duration: 900,
                onComplete: () => overlay.destroy(),
            });
            this.overlay = undefined;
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
 * Pick the patch room: the lowest room index on the floor that is NOT the
 * spawn room (deterministic per layout — same seed, same patch). Returns
 * null when the floor has no second room to give.
 */
export function chooseGraypatchRoom(
    roomIndexAt: (pos: GridPosition) => number,
    spawn: GridPosition,
    floorSize: { width: number; height: number },
): number | null {
    const spawnRoom = roomIndexAt(spawn);
    let best: number | null = null;
    for (let x = 0; x < floorSize.width; x++) {
        for (let y = 0; y < floorSize.height; y++) {
            const room = roomIndexAt({ x, y });
            // 0xf0+ are corridors/special markers in the generator's scheme
            if (room >= 0xf0 || room === spawnRoom) continue;
            if (best === null || room < best) best = room;
        }
    }
    return best;
}
