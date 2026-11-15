import type Phaser from 'phaser';
import type { CellKind } from '../../../../shared/config/restaurant/blueprints';

/**
 * Appliance fallback on a kitchen station's counter block (R23): a hob and
 * its burner, a board and its knife, a basin and its tap, a drying rack, a
 * juicer, a lidded bin, the pass's shelf under its lamp, a hatch framed like
 * a window, a call bell. Published `Cafe_*` sheets and the stove's animated
 * strip are mounted by the room; these primitives remain for an unloaded
 * sheet or a station without one.
 *
 * Each is drawn to read as what it does and as nothing in the dining room:
 * the board used to stand on a tree stump and nobody could find it (owner's
 * playtest, 2026-09-25). They keep to the block's top face (y + 1 … y + 11
 * of the cell) so the front stays clear for the station's tag
 * (`station-tags.ts`).
 *
 * The ROOM draws these (`RestaurantScene.drawRoom`, with the resolved grid's
 * kinds in a service), not the stations layer: "Look around" has no layer,
 * and a stove that is only a stove while the doors are open is a counter
 * the rest of the time.
 */

const COLOURS = {
    hob: 0x2a2c33,
    hobEdge: 0x0f1013,
    burner: 0x1b1c20,
    burnerRing: 0x6a6e78,
    board: 0xf2dfb4,
    knife: 0xcfd6dc,
    basin: 0x4d7896,
    water: 0x8ec3e6,
    pressShell: 0xf0cd6a,
} as const;

/**
 * Draw `kind`'s appliance into the cell whose top-left is (`x`, `y`); anything
 * else draws nothing. True when it drew something.
 */
export function drawStationArt(g: Phaser.GameObjects.Graphics, kind: CellKind, x: number, y: number): boolean {
    switch (kind) {
        case 'stove':
            // A hob plate and one burner, under whatever vessel stands on it.
            g.fillStyle(COLOURS.hob, 1).fillRoundedRect(x + 1, y + 1, 14, 11, 1.5);
            g.lineStyle(1, COLOURS.hobEdge, 1).strokeRoundedRect(x + 1, y + 1, 14, 11, 1.5);
            g.fillStyle(COLOURS.burner, 1).fillCircle(x + 8, y + 7, 4.5);
            g.lineStyle(1, COLOURS.burnerRing, 1).strokeCircle(x + 8, y + 7, 4.5).strokeCircle(x + 8, y + 7, 2.5);
            break;
        case 'board':
            // A wooden board with a hanging hole, the knife laid beside it.
            g.fillStyle(0x9a6b3e, 1).fillRoundedRect(x + 1, y + 2.5, 12, 9, 2);
            g.fillStyle(COLOURS.board, 1).fillRoundedRect(x + 1.5, y + 2, 11, 8.5, 2);
            g.fillStyle(0x9a6b3e, 1).fillCircle(x + 11, y + 4, 0.8);
            g.fillStyle(COLOURS.knife, 1).fillRect(x + 13.5, y + 1, 1.5, 6);
            g.fillStyle(0x3b2a1a, 1).fillRect(x + 13.5, y + 7, 1.5, 3.5);
            break;
        case 'sink':
            // A steel surround, the basin and its water, the tap behind.
            g.fillStyle(0xaab4bd, 1).fillRoundedRect(x + 1, y + 1.5, 14, 10.5, 2);
            g.fillStyle(COLOURS.basin, 1).fillRoundedRect(x + 2.5, y + 4, 11, 7, 2);
            g.fillStyle(COLOURS.water, 0.7).fillRoundedRect(x + 3.5, y + 7, 9, 3.5, 1.5);
            g.fillStyle(COLOURS.knife, 1).fillRect(x + 7, y + 0.5, 2, 3).fillRect(x + 7, y + 2.5, 4, 1.2);
            break;
        case 'bin':
            // A lidded bin: body, ridges, lid and its grip.
            g.fillStyle(0x55605a, 1).fillRoundedRect(x + 4, y + 3.5, 8, 8.5, 1);
            g.lineStyle(1, 0x3a423d, 1).lineBetween(x + 6.5, y + 5, x + 6.5, y + 11).lineBetween(x + 9.5, y + 5, x + 9.5, y + 11);
            g.fillStyle(0x7d8a82, 1).fillRoundedRect(x + 3, y + 2, 10, 2.5, 1);
            g.fillStyle(0x3a423d, 1).fillRect(x + 7, y + 1, 2, 1.2);
            break;
        case 'press':
            // A juicer: the cup, its reamer, the spout.
            g.fillStyle(COLOURS.pressShell, 1).fillRoundedRect(x + 3, y + 6, 10, 6, 2);
            g.fillStyle(0xfff4c8, 1).fillTriangle(x + 5, y + 6.5, x + 8, y + 1, x + 11, y + 6.5);
            g.fillStyle(0x7a5a1a, 1).fillRect(x + 12.5, y + 7.5, 2.5, 1.5);
            break;
        case 'rack':
            // A drying rack: its tray and the wire tines the plates stand in.
            g.fillStyle(0x8a7a66, 1).fillRect(x + 1.5, y + 9.5, 13, 2.5);
            g.lineStyle(1, 0x6c747a, 1);
            for (let i = 0; i < 5; i++) g.lineBetween(x + 3 + i * 2.5, y + 3, x + 3 + i * 2.5, y + 9.5);
            break;
        case 'pass':
        case 'hatch':
            // The pass's steel shelf under its heat lamp; the hatch's is framed like a window.
            if (kind === 'hatch') g.fillStyle(0x8a5a2b, 1).fillRect(x + 1, y + 1, 14, 11);
            g.fillStyle(0x2a2320, 1).fillRect(x + 2, y + 2, 12, 5);
            g.fillStyle(0xffc860, 1).fillRect(x + 3, y + 2.5, 10, 1);
            g.fillStyle(0xd7dde2, 1).fillRect(x + 1.5, y + 7.5, 13, 3.5);
            g.fillStyle(0xffffff, 0.6).fillRect(x + 1.5, y + 7.5, 13, 1);
            break;
        case 'bell':
            // A call bell: dome, button, base.
            g.fillStyle(0x8a6b45, 1).fillRoundedRect(x + 3.5, y + 9, 9, 2.5, 1);
            g.fillStyle(0xf0c040, 1).fillEllipse(x + 8, y + 8.5, 9, 7);
            g.fillStyle(0xfff0a0, 1).fillEllipse(x + 6.5, y + 7, 2.5, 1.8);
            g.fillStyle(0x6e5a2a, 1).fillRect(x + 7.25, y + 3, 1.5, 2.5);
            break;
        default:
            return false;
    }
    return true;
}
