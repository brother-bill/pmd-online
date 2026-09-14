import type { ElementRef, OnDestroy } from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    effect,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { MinimapStair } from '../../../lib/dungeon/turn-system';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';

const PIXELS_PER_TILE = 6;
const MAX_WIDTH = 600;
const MAX_HEIGHT = 400;
/** Player-dot blink cadence. */
const BLINK_MS = 450;

/**
 * Floor minimap, PMD-style glass overlay (2026-07-18 redesign):
 * transparent background — only explored WALLS draw, as white outlines.
 * Marker language: blue dot = floor item, hollow cyan square = stairs,
 * red dot = enemy, yellow dot = ally, blinking white dot = you.
 * Rooms reveal whole (turn-engine marks the full room + wall ring on entry).
 */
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
                background: transparent;
                image-rendering: pixelated;
            }
        `,
    ],
})
export class DungeonMinimapComponent implements OnDestroy {
    protected readonly store = inject(DungeonTurnStore);

    protected readonly canvasWidth = signal(MAX_WIDTH);
    protected readonly canvasHeight = signal(MAX_HEIGHT);

    private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('minimapCanvas');

    /** Drives the player-dot blink; flipped on an interval. */
    private readonly blinkOn = signal(true);
    private readonly blinkTimer = setInterval(
        () => this.blinkOn.update(v => !v),
        BLINK_MS,
    );

    constructor() {
        // Re-render on entity/exploration/POI changes AND each blink tick
        effect(() => {
            const entities = this.store.entities();
            const exploredTiles = this.store.exploredTiles();
            const terrainData = this.store.terrainData();
            const stairs = this.store.minimapStairs();
            const items = this.store.minimapItems();
            const blink = this.blinkOn();

            const canvas = this.canvasRef()?.nativeElement;
            if (!canvas) return;

            this.render(canvas, entities, exploredTiles, terrainData, stairs, items, blink);
        });
    }

    ngOnDestroy(): void {
        clearInterval(this.blinkTimer);
    }

    private render(
        canvas: HTMLCanvasElement,
        entities: { position: { x: number; y: number }; isPlayer: boolean; isAlly: boolean }[],
        exploredTiles: string[],
        terrainData: number[][] | null,
        stairs: MinimapStair[],
        items: { x: number; y: number }[],
        blink: boolean,
    ): void {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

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

        // Glass minimap: NOTHING is painted except explored walls + markers
        ctx.clearRect(0, 0, w, h);

        const exploredSet = new Set(exploredTiles);
        const tilesWide = Math.min(floorW, Math.floor(w / PIXELS_PER_TILE));
        const tilesHigh = Math.min(floorH, Math.floor(h / PIXELS_PER_TILE));

        // Explored WALL tiles only, as white outline blocks — floors, water
        // and everything else stay transparent so the game shows through
        ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
        for (let tx = 0; tx < tilesWide; tx++) {
            for (let ty = 0; ty < tilesHigh; ty++) {
                if (!exploredSet.has(`${tx},${ty}`)) continue;
                const tileType = terrainData?.[tx]?.[ty] ?? 0;
                if (tileType !== 0) continue; // only walls draw
                ctx.fillRect(
                    tx * PIXELS_PER_TILE,
                    ty * PIXELS_PER_TILE,
                    PIXELS_PER_TILE,
                    PIXELS_PER_TILE,
                );
            }
        }

        const dot = (tx: number, ty: number, color: string, radius = PIXELS_PER_TILE * 0.45) => {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(
                tx * PIXELS_PER_TILE + PIXELS_PER_TILE / 2,
                ty * PIXELS_PER_TILE + PIXELS_PER_TILE / 2,
                radius,
                0,
                Math.PI * 2,
            );
            ctx.fill();
        };

        // Items: blue dots (explored tiles only — no wallhack shopping)
        for (const item of items) {
            if (!exploredSet.has(`${item.x},${item.y}`)) continue;
            dot(item.x, item.y, '#3aa0ff');
        }

        // Stairs: hollow cyan square — gold for the hidden staircase, which
        // only reaches this list once it has been seen (doc 30 §1.3)
        for (const stair of stairs) {
            if (!exploredSet.has(`${stair.x},${stair.y}`)) continue;
            ctx.strokeStyle = stair.hidden ? '#ffcc33' : '#33ffee';
            ctx.lineWidth = 2;
            ctx.strokeRect(
                stair.x * PIXELS_PER_TILE + 1,
                stair.y * PIXELS_PER_TILE + 1,
                PIXELS_PER_TILE - 2,
                PIXELS_PER_TILE - 2,
            );
        }

        // Entities: red = enemy (explored only), yellow = ally
        for (const entity of entities) {
            const { x, y } = entity.position;
            if (x < 0 || x >= tilesWide || y < 0 || y >= tilesHigh) continue;
            if (entity.isPlayer) continue; // drawn last, blinking
            if (!entity.isAlly) {
                if (!exploredSet.has(`${x},${y}`)) continue;
                dot(x, y, '#ff4444');
            } else {
                dot(x, y, '#ffdd33');
            }
        }

        // You: blinking white dot, slightly larger so it reads instantly
        const player = entities.find(e => e.isPlayer);
        if (player && blink) {
            dot(player.position.x, player.position.y, '#ffffff', PIXELS_PER_TILE * 0.6);
        }
    }
}
