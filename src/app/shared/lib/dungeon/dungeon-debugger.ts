import type { Scene } from 'phaser';
import { DungeonConfig } from '../../config/dungeon.config';
import type { LoggerService } from '../../../core/services/logger/logger.service';

export class DungeonDebugger {
    private debugGraphics: Phaser.GameObjects.Graphics;
    private debugEnabled = false;
    private hoverGraphics: Phaser.GameObjects.Graphics;
    private coordsText: Phaser.GameObjects.Text;

    constructor(
        private scene: Scene,
        private readonly logger: Pick<LoggerService, 'debug'>,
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

        // Toggle on backtick (`) — the conventional debug-console key. It
        // used to be 'D', which now drives WASD movement, so every step
        // right flashed this grid on/off.
        scene.input.keyboard?.addKey('BACKTICK').on('down', () => {
            this.debugEnabled = !this.debugEnabled;
            if (this.debugEnabled) {
                this.drawDebugGrid();
                this.setupHoverDebug();
                this.coordsText.setVisible(true);
            } else {
                this.debugGraphics.clear();
                this.hoverGraphics.clear();
                this.coordsText.setVisible(false);
            }
            this.logger.debug('Debug mode:', this.debugEnabled ? 'ON' : 'OFF');
        });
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
