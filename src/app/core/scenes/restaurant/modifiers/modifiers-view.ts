import type Phaser from 'phaser';
import { ingredientName } from '../../../../shared/config/recipes.config';
import { gridOf } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import {
    DISTRICT_DEPTHS,
    WALKER_FEET_DY,
    districtActorDepth,
    districtPropDepth,
} from '../../../../features/town/scenes/district/district-plumbing';
import type { KitchenLayerContext } from '../kitchen-layers';
import { chefAt } from '../kitchen-view';
import { ROOM_CELL_PX, unitsToWorld } from '../restaurant-map';
import { TextPool } from '../stations/kitchen-pools';
import { modifierCues } from './modifier-cues';
import type { ModifierCues } from './modifier-cues';
import { KITCHEN_TEXT_PX } from '../kitchen-text';
import { CAFE_ATLAS, CAFE_MOP_STAND } from '../../../../shared/config/restaurant/cafe-furniture';

const PX = ROOM_CELL_PX;
/** Over the stations' rows, under their labels — the stations layer's own UI band. */
const OVER_DEPTH = DISTRICT_DEPTHS.stationLabel - 1.5;
/** On the floor: above the room's flat blocks, below anything that stands. */
const FLOOR_DEPTH = districtPropDepth(0) - 0.2;

const COLOURS = {
    water: 0x5b8fd0,
    waterEdge: 0xa9cdf2,
    dark: 0x0a0a14,
    flicker: 0xfff0a0,
    warn: 0xf8d030,
    soldOut: 0xff6a5a,
    mopHandle: 0x9a6b3e,
    mopHead: 0xe8e4d8,
    bucket: 0x8a948e,
    pelipperBody: 0xf4f4f0,
    pelipperWing: 0x3d6fb3,
    pelipperBeak: 0xf2c230,
    crowd: 0x2a2230,
} as const;

/**
 * The world side of the day's rule (doc 45 §14) — R15's `modifiers/` slot.
 * Draws only what `modifierCues` says, once a frame, from primitives: the
 * stoves flickering then dark, the puddles and the mop, the rationed crate's
 * count, Pelipper with the restock, and the crowd at the door before a rush.
 *
 * Nothing here moves under `prefers-reduced-motion`: the flicker is a steady
 * amber outline, puddles do not ripple, Pelipper is not drawn in flight (the
 * pop and its line still say it came), and the crowd stands still.
 */
export class ModifiersView {
    private readonly floor: Phaser.GameObjects.Graphics;
    private readonly over: Phaser.GameObjects.Graphics;
    /** One per chef holding the mop, at that chef's depth. */
    private readonly carried = new Map<number, Phaser.GameObjects.Graphics>();
    /** Each mop stand's art (the café atlas's mop and bucket), by cell. */
    private readonly stands = new Map<number, Phaser.GameObjects.Image>();
    private readonly labels: TextPool;
    private readonly counts: TextPool;

    constructor(private readonly ctx: KitchenLayerContext) {
        const { scene } = ctx;
        this.floor = scene.add.graphics().setDepth(FLOOR_DEPTH);
        this.over = scene.add.graphics().setDepth(OVER_DEPTH);
        this.labels = new TextPool(() => ctx.text(0, 0, '', KITCHEN_TEXT_PX.label, { stroke: '#000000', strokeThickness: 2 }));
        this.counts = new TextPool(() =>
            ctx.text(0, 0, '', KITCHEN_TEXT_PX.label, { stroke: '#000000', strokeThickness: 2, fontStyle: 'bold' }),
        );
    }

    render(state: KitchenState, prev: KitchenState, alpha: number): void {
        this.floor.clear();
        this.over.clear();
        for (const g of this.carried.values()) g.clear();
        this.labels.begin();
        this.counts.begin();

        const grid = gridOf(state);
        const cues = modifierCues(state, grid);
        this.drawPuddles(cues, grid.w);
        this.drawMops(state, prev, alpha, cues, grid.w);
        this.drawStoves(cues, grid.w);
        this.drawCrate(state, cues, grid.w);
        this.drawRush(cues, grid);

        this.labels.end();
        this.counts.end();
    }

    // ─── Rainy Day ───

    private drawPuddles(cues: ModifierCues, w: number): void {
        const g = this.floor;
        const now = this.ctx.scene.time.now;
        for (const puddle of cues.puddles) {
            const { x, y } = centre(w, puddle.c);
            // Shrinks a little as it dries, so an old puddle reads as nearly gone.
            const size = 0.55 + 0.45 * puddle.wet;
            g.fillStyle(COLOURS.water, 0.3 + 0.35 * puddle.wet).fillEllipse(x, y + 2, 14 * size, 8 * size);
            g.lineStyle(1, COLOURS.waterEdge, 0.6).strokeEllipse(x, y + 2, 14 * size, 8 * size);
            if (!this.ctx.reducedMotion) {
                const ripple = ((now / 900 + puddle.c * 0.37) % 1) * size;
                g.lineStyle(1, COLOURS.waterEdge, 0.5 * (1 - ripple)).strokeEllipse(x, y + 2, 12 * ripple, 6 * ripple);
            }
            if (puddle.mop > 0) {
                const start = -Math.PI / 2;
                this.over.lineStyle(2, COLOURS.mopHead, 1).beginPath()
                    .arc(x, y - 2, 6, start, start + puddle.mop * Math.PI * 2).strokePath();
            }
        }
    }

    /** The mop: on its stand (a bucket and a handle), or over the chef who took it. */
    private drawMops(state: KitchenState, prev: KitchenState, alpha: number, cues: ModifierCues, w: number): void {
        for (const stand of cues.mops) {
            const { x, y } = centre(w, stand.c);
            if (this.ctx.scene.textures.exists(CAFE_ATLAS.key)) {
                // The café art's bucket, feet on the cell's bottom, the mop in it while it is home.
                const art = stand.home ? CAFE_MOP_STAND.home : CAFE_MOP_STAND.out;
                let image = this.stands.get(stand.c);
                if (!image) {
                    image = this.ctx.scene.add
                        .image(x, y + PX / 2, CAFE_ATLAS.key, art.frame)
                        .setOrigin(0.5, 1)
                        .setDepth(districtPropDepth(y + PX / 2));
                    this.stands.set(stand.c, image);
                } else if (image.frame.name !== art.frame) {
                    image.setFrame(art.frame);
                }
                continue;
            }
            this.over.fillStyle(COLOURS.bucket, 1).fillRoundedRect(x - 4, y + 1, 8, 6, 1);
            if (stand.home) this.drawMop(this.over, x + 1, y - 1);
        }
        for (const index of cues.mopHeldBy) {
            const to = state.chefs[index];
            if (!to) continue;
            const units = chefAt(prev.chefs[index] ?? to, to, alpha);
            const at = unitsToWorld(units.x, units.y);
            const depth = districtActorDepth(at.y + WALKER_FEET_DY) + 0.004;
            let g = this.carried.get(index);
            if (!g) {
                g = this.ctx.scene.add.graphics();
                this.carried.set(index, g);
            }
            if (g.depth !== depth) g.setDepth(depth);
            this.drawMop(g, at.x + 5, at.y - 6);
        }
    }

    private drawMop(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
        g.lineStyle(1.5, COLOURS.mopHandle, 1).lineBetween(x, y - 7, x, y + 4);
        g.fillStyle(COLOURS.mopHead, 1).fillEllipse(x, y + 5, 7, 3.5);
    }

    // ─── Power Cut ───

    private drawStoves(cues: ModifierCues, w: number): void {
        if (!cues.outage || cues.stoves.length === 0) return;
        const g = this.over;
        const lit = this.ctx.reducedMotion || Math.floor(this.ctx.scene.time.now / 110) % 3 !== 0;
        for (const c of cues.stoves) {
            const x = (c % w) * PX;
            const y = Math.floor(c / w) * PX;
            if (cues.outage === 'out') {
                g.fillStyle(COLOURS.dark, 0.6).fillRect(x, y, PX, PX);
                this.counts.take('⚡', x + PX / 2, y + PX - 2, OVER_DEPTH + 0.1, '#8a8a9a');
            } else if (this.ctx.reducedMotion) {
                g.lineStyle(2, COLOURS.warn, 1).strokeRect(x + 1, y + 1, PX - 2, PX - 2);
            } else {
                g.fillStyle(lit ? COLOURS.flicker : COLOURS.dark, lit ? 0.35 : 0.45).fillRect(x, y, PX, PX);
            }
        }
        const first = centre(w, cues.stoves[0]);
        const key = cues.outage === 'out' ? 'story.restaurant.daycard.powerOut' : 'story.restaurant.day.outageSoon';
        this.labels.take(this.ctx.storyText(key), first.x, first.y - PX / 2 - 1, OVER_DEPTH + 0.2, '#f8d030');
    }

    // ─── Short Supply, and Pelipper ───

    private drawCrate(state: KitchenState, cues: ModifierCues, w: number): void {
        const crate = cues.crate;
        if (!crate) return;
        const { x, y } = centre(w, crate.c);
        if (crate.soldOut) {
            this.over.fillStyle(COLOURS.soldOut, 0.35).fillRect(x - PX / 2, y - PX / 2, PX, PX);
            this.counts.take(this.ctx.storyText('story.restaurant.day.soldOut'), x, y + 3, OVER_DEPTH + 0.1, '#ff9a8a');
        } else {
            this.counts.take(`×${crate.count}`, x + 4, y + 7, OVER_DEPTH + 0.1);
        }

        const restock = cues.restock;
        if (!restock) return;
        const short = state.run?.today?.short ?? '';
        if (restock.phase === 'incoming') {
            if (this.ctx.reducedMotion) return;
            // In from the door's side of the room, in an arc that lands on the crate.
            const door = centre(w, gridOf(state).door);
            const t = restock.t;
            const px = door.x + (x - door.x) * t;
            const py = door.y + (y - door.y) * t - Math.sin(t * Math.PI) * PX * 3;
            this.drawPelipper(px, py, Math.floor(this.ctx.scene.time.now / 140) % 2 === 0);
            return;
        }
        const rise = this.ctx.reducedMotion ? 0 : restock.t * 6;
        const amount = state.run?.today?.restock ?? 0;
        this.counts.take(`+${amount}`, x, y - 6 - rise, OVER_DEPTH + 0.2, '#9be89b');
        const item = ingredientName(short);
        this.labels.take(
            this.ctx.storyText('story.restaurant.day.restock', { item }),
            x,
            y - 14 - rise,
            OVER_DEPTH + 0.2,
            '#ffffff',
        );
    }

    /** Pelipper from primitives: a white body, blue wing tips, the big yellow bill, a crate below. */
    private drawPelipper(x: number, y: number, wingsUp: boolean): void {
        const g = this.over;
        g.fillStyle(0x9a6b3e, 1).fillRect(x - 3, y + 5, 6, 4);
        g.fillStyle(COLOURS.pelipperWing, 1);
        if (wingsUp) {
            g.fillTriangle(x - 3, y, x - 11, y - 6, x - 9, y + 1);
            g.fillTriangle(x + 3, y, x + 11, y - 6, x + 9, y + 1);
        } else {
            g.fillTriangle(x - 3, y, x - 11, y + 5, x - 8, y + 1);
            g.fillTriangle(x + 3, y, x + 11, y + 5, x + 8, y + 1);
        }
        g.fillStyle(COLOURS.pelipperBody, 1).fillEllipse(x, y, 9, 7);
        g.fillStyle(COLOURS.pelipperBeak, 1).fillEllipse(x, y + 3, 8, 3.5);
        g.fillStyle(0x000000, 1).fillRect(x - 2, y - 2, 1, 1).fillRect(x + 1, y - 2, 1, 1);
    }

    // ─── Lunch Rush ───

    /** A crowd at the door: gathering while the rush is coming, then pouring in. */
    private drawRush(cues: ModifierCues, grid: { w: number; door: number; queue: readonly number[] }): void {
        const rush = cues.rush;
        if (!rush) return;
        const w = grid.w;
        const cells = [grid.door, ...grid.queue.slice(0, 2)];
        const heads = rush.phase === 'soon' ? 2 + Math.round(rush.t * 4) : 6;
        const now = this.ctx.scene.time.now;
        for (let i = 0; i < heads; i++) {
            const cell = centre(w, cells[i % cells.length]);
            const ox = ((i * 5) % 11) - 5;
            const oy = ((i * 3) % 7) - 3;
            const bob = this.ctx.reducedMotion ? 0 : Math.sin(now / 160 + i) * 0.8;
            this.over.fillStyle(COLOURS.crowd, 0.75).fillCircle(cell.x + ox, cell.y + oy - 4 + bob, 2.5);
            this.over.fillStyle(COLOURS.crowd, 0.6).fillEllipse(cell.x + ox, cell.y + oy + 1 + bob, 5, 5);
        }
        const door = centre(w, grid.door);
        const key = rush.phase === 'soon' ? 'story.restaurant.daycard.rushSoon' : 'story.restaurant.daycard.rush';
        this.labels.take(this.ctx.storyText(key), door.x, door.y - PX / 2 - 2, OVER_DEPTH + 0.2, '#f8d030');
    }

    destroy(): void {
        this.floor.destroy();
        this.over.destroy();
        for (const g of this.carried.values()) g.destroy();
        this.carried.clear();
        for (const image of this.stands.values()) image.destroy();
        this.stands.clear();
        this.labels.destroy();
        this.counts.destroy();
    }
}

function centre(w: number, c: number): { x: number; y: number } {
    return { x: (c % w) * PX + PX / 2, y: Math.floor(c / w) * PX + PX / 2 };
}
