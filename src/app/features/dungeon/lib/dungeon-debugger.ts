import type { Scene } from 'phaser';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import type { LoggerService } from '../../../core/services/logger/logger.service';
import type { DevToolToggle } from '../../../core/services/dev-state/dev-tool-toggles';

/**
 * The Dev tools switches a dungeon overlay reads (`DebugToolsService`'s
 * `isOn` and `flipToggle`): the switch AND the gate, and a flip for the
 * overlay's own hotkey. An interface here rather than a `Pick` of the
 * service, so this file never pulls the service's graph into whatever
 * imports it (the scripts project does).
 */
export interface DevToolSwitches {
    isOn(id: DevToolToggle): boolean;
    flipToggle(id: DevToolToggle): boolean;
}

/**
 * The tile grid and coordinate hover (Dev tools → Dungeon → Tile grid).
 *
 * Built only behind the developer gate. What it shows is the hub's
 * `tileGrid` switch, off by default: the hub's checkbox and the backtick
 * hotkey flip the same switch, and {@link sync} (each frame, from the scene)
 * draws or clears it, so a flip in the hub applies on the floor at once.
 */
export class DungeonDebugger {
    private debugGraphics: Phaser.GameObjects.Graphics;
    private debugEnabled = false;
    private hoverGraphics: Phaser.GameObjects.Graphics;
    private coordsText: Phaser.GameObjects.Text;

    constructor(
        private scene: Scene,
        private readonly logger: Pick<LoggerService, 'debug'>,
        private readonly switches: DevToolSwitches,
    ) {
        // Create graphics
        this.debugGraphics = scene.add.graphics();
        this.hoverGraphics = scene.add.graphics();

        this.debugGraphics.setDepth(9999);
        this.hoverGraphics.setDepth(9999);

        // Add coordinate display text
        this.coordsText = scene.add.text(10, 10, '', {
            fontSize: '14px',
            backgroundColor: '#000000',
            padding: { x: 5, y: 5 },
            color: '#ffffff',
        });
        this.coordsText.setDepth(1001);
        this.coordsText.setScrollFactor(0);
        this.coordsText.setVisible(false);

        // Backtick (`), the conventional debug-console key, flips the hub's
        // switch. It used to be 'D', which now drives WASD movement, so every
        // step right flashed this grid on/off.
        scene.input.keyboard?.addKey('BACKTICK').on('down', () => {
            this.switches.flipToggle('tileGrid');
            this.sync();
        });
        // Once, not per switch-on: a listener added on every flip piled up.
        this.setupHoverDebug();
        this.sync();
    }

    /** Draw or clear the grid to match the switch. Cheap when nothing changed. */
    sync(): void {
        const on = this.switches.isOn('tileGrid');
        if (on === this.debugEnabled) return;
        this.debugEnabled = on;
        if (on) {
            this.drawDebugGrid();
            this.coordsText.setVisible(true);
        } else {
            this.debugGraphics.clear();
            this.hoverGraphics.clear();
            this.coordsText.setVisible(false);
        }
        this.logger.debug('Tile grid:', on ? 'ON' : 'OFF');
    }

    private drawDebugGrid() {
        this.debugGraphics.clear();
        const tileSize = DungeonConfig.TILE.TILE_SIZE;

        // Draw tile grid
        this.debugGraphics.lineStyle(1, 0xff0000, 0.2);

        // Draw world bounds
        const worldWidth = DungeonConfig.TILE.PATCHED.FLOOR_MAX_X * tileSize;
        const worldHeight = DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y * tileSize;

        // Vertical lines
        for (let x = 0; x <= DungeonConfig.TILE.PATCHED.FLOOR_MAX_X; x++) {
            this.debugGraphics.beginPath();
            this.debugGraphics.moveTo(x * tileSize, 0);
            this.debugGraphics.lineTo(x * tileSize, worldHeight);
            this.debugGraphics.strokePath();
        }

        // Horizontal lines
        for (let y = 0; y <= DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y; y++) {
            this.debugGraphics.beginPath();
            this.debugGraphics.moveTo(0, y * tileSize);
            this.debugGraphics.lineTo(worldWidth, y * tileSize);
            this.debugGraphics.strokePath();
        }
    }

    private setupHoverDebug() {
        this.scene.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
            if (!this.debugEnabled) return;

            const camera = this.scene.cameras.main;

            // Convert screen coordinates to world coordinates
            const worldX = pointer.x / camera.zoom + camera.scrollX;
            const worldY = pointer.y / camera.zoom + camera.scrollY;

            // Convert to tile coordinates
            const tileX = Math.floor(worldX / DungeonConfig.TILE.TILE_SIZE);
            const tileY = Math.floor(worldY / DungeonConfig.TILE.TILE_SIZE);

            // Clear and redraw hover highlight
            this.hoverGraphics.clear();
            this.hoverGraphics.lineStyle(2, 0xffff00, 1);
            this.hoverGraphics.strokeRect(
                tileX * DungeonConfig.TILE.TILE_SIZE,
                tileY * DungeonConfig.TILE.TILE_SIZE,
                DungeonConfig.TILE.TILE_SIZE,
                DungeonConfig.TILE.TILE_SIZE,
            );

            // Update coordinates text
            this.coordsText.setText(
                `Tile: (${tileX}, ${tileY})\n` +
                    `World: (${Math.floor(worldX)}, ${Math.floor(worldY)})\n` +
                    `Screen: (${Math.floor(pointer.x)}, ${Math.floor(pointer.y)})\n` +
                    `Zoom: ${camera.zoom.toFixed(2)}`,
            );
        });
    }

    public destroy() {
        this.debugGraphics.destroy();
        this.hoverGraphics.destroy();
        this.coordsText.destroy();
    }
}
