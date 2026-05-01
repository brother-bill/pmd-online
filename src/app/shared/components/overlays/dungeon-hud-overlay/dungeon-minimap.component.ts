import type { ElementRef } from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    effect,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';

const PIXELS_PER_TILE = 3;
const MAX_WIDTH = 300;
const MAX_HEIGHT = 200;

@Component({
    selector: 'app-dungeon-minimap',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <canvas
            #minimapCanvas
            [width]="canvasWidth()"
            [height]="canvasHeight()"
            class="minimap-canvas"></canvas>
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }

            .minimap-canvas {
                background: rgba(0, 0, 0, 0.6);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 2px;
                image-rendering: pixelated;
            }
        `,
    ],
})
export class DungeonMinimapComponent {
    protected readonly store = inject(DungeonTurnStore);

    protected readonly canvasWidth = signal(MAX_WIDTH);
    protected readonly canvasHeight = signal(MAX_HEIGHT);

    private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('minimapCanvas');

    constructor() {
        // Re-render whenever entities or explored tiles change
        effect(() => {
            const entities = this.store.entities();
            const exploredTiles = this.store.exploredTiles();
            const terrainData = this.store.terrainData();

            const canvas = this.canvasRef()?.nativeElement;
            if (!canvas) return;

            this.render(canvas, entities, exploredTiles, terrainData);
        });
    }

    private render(
        canvas: HTMLCanvasElement,
        entities: { position: { x: number; y: number }; isPlayer: boolean; isAlly: boolean }[],
        exploredTiles: string[],
        terrainData: number[][] | null,
    ): void {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Determine floor dimensions from terrain data
        const floorW = terrainData?.length ?? 56;
        const floorH = terrainData?.[0]?.length ?? 32;

        // Size canvas to fit the full floor — set directly on element to avoid
        // Angular signal binding resizing (which clears canvas after drawing)
        const w = Math.min(floorW * PIXELS_PER_TILE, MAX_WIDTH);
        const h = Math.min(floorH * PIXELS_PER_TILE, MAX_HEIGHT);
        canvas.width = w;
        canvas.height = h;
        this.canvasWidth.set(w);
        this.canvasHeight.set(h);

        // Clear to black — unexplored tiles stay black
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);

        const exploredSet = new Set(exploredTiles);

        const tilesWide = Math.min(floorW, Math.floor(w / PIXELS_PER_TILE));
        const tilesHigh = Math.min(floorH, Math.floor(h / PIXELS_PER_TILE));

        // Draw explored tiles with distinct colors per terrain type
        for (let tx = 0; tx < tilesWide; tx++) {
            for (let ty = 0; ty < tilesHigh; ty++) {
                const key = `${tx},${ty}`;
                if (!exploredSet.has(key)) continue;

                let tileType = 0;
                if (
                    terrainData &&
                    terrainData[tx] !== undefined &&
                    terrainData[tx][ty] !== undefined
                ) {
                    tileType = terrainData[tx][ty];
                }

                if (tileType === 0) {
                    // Explored wall — dark outline to define room/corridor shapes
                    ctx.fillStyle = '#1a1a2e';
                } else if (tileType === 1) {
                    // Walkable floor — bright blue
                    ctx.fillStyle = '#4488cc';
                } else if (tileType === 2) {
                    // Secondary terrain (water/lava) — teal
                    ctx.fillStyle = '#336677';
                } else {
                    // Chasm — dark purple
                    ctx.fillStyle = '#442255';
                }

                ctx.fillRect(
                    tx * PIXELS_PER_TILE,
                    ty * PIXELS_PER_TILE,
                    PIXELS_PER_TILE,
                    PIXELS_PER_TILE,
                );
            }
        }

        // Draw entities
        for (const entity of entities) {
            const ex = entity.position.x;
            const ey = entity.position.y;
            if (ex < 0 || ex >= tilesWide || ey < 0 || ey >= tilesHigh) continue;

            if (!entity.isPlayer && !entity.isAlly) {
                const key = `${entity.position.x},${entity.position.y}`;
                if (!exploredSet.has(key)) continue;
                ctx.fillStyle = '#ff4444';
            } else if (entity.isPlayer) {
                ctx.fillStyle = '#44ff44';
            } else {
                ctx.fillStyle = '#44ffff';
            }

            ctx.fillRect(
                ex * PIXELS_PER_TILE,
                ey * PIXELS_PER_TILE,
                PIXELS_PER_TILE,
                PIXELS_PER_TILE,
            );
        }

        // Draw player dot larger (3x3 centered) so it stands out
        const player = entities.find(e => e.isPlayer);
        if (player) {
            const px = player.position.x * PIXELS_PER_TILE - 1;
            const py = player.position.y * PIXELS_PER_TILE - 1;
            ctx.fillStyle = '#44ff44';
            ctx.fillRect(px, py, PIXELS_PER_TILE + 2, PIXELS_PER_TILE + 2);
        }
    }
}
