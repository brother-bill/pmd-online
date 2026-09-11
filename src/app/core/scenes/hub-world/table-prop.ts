import type Phaser from 'phaser';

/**
 * A Play Yard table (design doc 26 §2) — the thing you walk up to.
 *
 * Drawn from PRIMITIVES on purpose: there is no board art in the CDN and
 * none is being commissioned for this ticket, so a placeholder that is
 * obviously a placeholder beats a mismatched sprite lifted from somewhere
 * else. Everything that identifies the table is the label above it, which
 * is keyed — swapping in real art later is one method, and no strings move.
 *
 * The prop is scenery only. Walk-up detection, the interact prompt and the
 * dialog all run through the existing hub station machinery; the table just
 * has to be visibly there and visibly a table.
 */
export interface TablePropStyle {
    /** Table-top fill. */
    top: number;
    /** Leg / shadow fill. */
    legs: number;
}

const DEFAULT_STYLE: TablePropStyle = { top: 0x8d6e4a, legs: 0x53381f };

const TOP_WIDTH = 34;
const TOP_HEIGHT = 20;
const LEG_WIDTH = 4;
const LEG_HEIGHT = 8;

export class TableProp {
    private readonly graphics: Phaser.GameObjects.Graphics;

    constructor(
        scene: Phaser.Scene,
        private readonly x: number,
        private readonly y: number,
        style: Partial<TablePropStyle> = {},
    ) {
        const colors = { ...DEFAULT_STYLE, ...style };
        this.graphics = scene.add.graphics();
        // Depth 5: above the map floor, below the hub NPC layer (40) so a
        // townsfolk sprite standing at the table is drawn in front of it.
        this.graphics.setDepth(5);
        this.draw(colors);
    }

    private draw(colors: TablePropStyle): void {
        const halfWidth = TOP_WIDTH / 2;
        const halfHeight = TOP_HEIGHT / 2;
        const g = this.graphics;

        // Legs first so the top overlaps them.
        g.fillStyle(colors.legs, 1);
        g.fillRect(this.x - halfWidth + 3, this.y + halfHeight - 2, LEG_WIDTH, LEG_HEIGHT);
        g.fillRect(this.x + halfWidth - 3 - LEG_WIDTH, this.y + halfHeight - 2, LEG_WIDTH, LEG_HEIGHT);

        // Soft ground shadow — sells that it stands ON the square.
        g.fillStyle(0x000000, 0.25);
        g.fillEllipse(this.x, this.y + halfHeight + LEG_HEIGHT - 1, TOP_WIDTH, 7);

        g.fillStyle(colors.top, 1);
        g.fillRoundedRect(this.x - halfWidth, this.y - halfHeight, TOP_WIDTH, TOP_HEIGHT, 3);
        g.lineStyle(1, colors.legs, 1);
        g.strokeRoundedRect(this.x - halfWidth, this.y - halfHeight, TOP_WIDTH, TOP_HEIGHT, 3);

        // A playing surface inset, so it reads as a board and not a crate.
        g.fillStyle(0xf2e7cf, 0.85);
        g.fillRect(this.x - halfWidth + 5, this.y - halfHeight + 4, TOP_WIDTH - 10, TOP_HEIGHT - 8);
        g.lineStyle(1, colors.legs, 0.8);
        g.strokeRect(this.x - halfWidth + 5, this.y - halfHeight + 4, TOP_WIDTH - 10, TOP_HEIGHT - 8);
    }

    destroy(): void {
        this.graphics.destroy();
    }
}
