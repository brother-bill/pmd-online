import type { ElementRef, OnDestroy } from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { DownedTeammate, MinimapStair, MinimapTrap } from '../../../lib/dungeon/turn-system';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import type { MinimapReveal } from '../../../config/item-registry';
import { minimapRevealsFor } from '../../../config/item-registry';
import { BALANCE } from '../../../config/balance.config';
import { chebyshev } from '../../../lib/dungeon/grid-util';

const PIXELS_PER_TILE = 6;
const MAX_WIDTH = 600;
const MAX_HEIGHT = 400;
/** Player-dot blink cadence. */
const BLINK_MS = 450;

/**
 * Floor minimap, PMD-style glass overlay (2026-07-18 redesign):
 * transparent background — only explored WALLS draw, as white outlines.
 * Marker language: blue dot = floor item, hollow cyan square = stairs,
 * orange cross = a trap you have found, red dot = enemy, yellow dot = ally,
 * hollow yellow diamond = a teammate lying down (doc 10 §5),
 * blinking white dot = you.
 * Rooms reveal whole (turn-engine marks the full room + wall ring on entry).
 *
 * WHAT YOU ARE ALLOWED TO SEE IS ONE PREDICATE (doc 06 §3.7). Every marker
 * family asks `shows(kind, x, y)`; nothing here tests for an item. X-Ray
 * Specs widen that predicate — they do not add a second drawing pass, a
 * second colour, or an `if` per loop — so the answer to "what do the Specs
 * reveal" is `minimapRevealsFor()` in the registry and not an audit of this
 * file. A revealed marker is drawn IDENTICALLY to a walked-to one, which is
 * also why this is 1.4.1-clean: the Specs introduce no colour that encodes
 * anything, and the fact that they are ON is stated in TEXT beside the map
 * rather than left to be inferred from extra dots.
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
        <!-- The Specs, said in words. A canvas has no accessible content and
             extra dots are not a perceivable state change, so the ONLY
             non-visual and non-colour signal that the map is showing more
             than you have walked is this line. role="status": it appears
             when the item is equipped, which is never mid-emergency. -->
        @if (blinderNotice(); as notice) {
        <p class="xray-tag" role="status">{{ notice }}</p>
        } @else if (xrayNotice(); as notice) {
        <p class="xray-tag" role="status">{{ notice }}</p>
        }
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

            /* Design space (inside .overlay-wrapper): raw 1920x1080 px, and
               only the font size takes --ui-font-scale — ui-scale.config.ts */
            .xray-tag {
                margin: 2px 0 0;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold);
                text-shadow: var(--hud-text-shadow);
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
            }
        `,
    ],
})
export class DungeonMinimapComponent implements OnDestroy {
    protected readonly store = inject(DungeonTurnStore);
    private readonly trans = inject(TranslationService);

    /**
     * What the LEADER's held item reveals (doc 06 §3.7). The leader, not the
     * party: PMD's Specs are worn by whoever is being driven, and the snapshot
     * only carries `heldItem` for the player entity anyway. Recomputed from
     * the entity snapshot, so a mid-floor give/take is live.
     */
    private readonly reveals = computed<readonly MinimapReveal[]>(() =>
        minimapRevealsFor(this.store.entities().find(e => e.isPlayer)?.heldItem),
    );

    /**
     * Blinker (doc 30 §1.1, G4d): the leader cannot see, so there is no map.
     *
     * Read off the LEADER's snapshot and nobody else's, the same rule
     * `reveals` above follows and the same rule `visibleTiles` follows — the
     * party sees what the leader sees, so a blinded partner hides nothing.
     *
     * Blanking the canvas is only half of it: the map is a canvas and a
     * canvas has no accessible content, so the reason it went blank has to be
     * said in TEXT as well (WCAG 1.1.1 / 1.4.1), exactly as the X-Ray notice
     * beside it already is.
     */
    protected readonly blinded = computed(() =>
        (this.store.entities().find(e => e.isPlayer)?.statuses ?? []).some(
            status => status.type === 'blinker',
        ),
    );

    /** The line that replaces the map while the leader is blinded. */
    protected readonly blinderNotice = computed(() => {
        if (!this.blinded()) return null;
        const value = this.trans.instant('story.dungeon.status.blinker-map');
        return typeof value === 'string' ? value : 'story.dungeon.status.blinker-map';
    });

    /** The line beside the map when the Specs are on; null when they are not. */
    protected readonly xrayNotice = computed(() => {
        if (this.reveals().length === 0) return null;
        const value = this.trans.instant('story.dungeon.specs.xray-active');
        return typeof value === 'string' ? value : 'story.dungeon.specs.xray-active';
    });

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
            const traps = this.store.minimapTraps();
            const downed = this.store.downedTeammates();
            const blink = this.blinkOn();
            const reveals = this.reveals();
            const blinded = this.blinded();

            const canvas = this.canvasRef()?.nativeElement;
            if (!canvas) return;

            this.render(
                canvas, entities, exploredTiles, terrainData, stairs, items, traps, downed,
                blink, reveals, blinded,
            );
        });
    }

    ngOnDestroy(): void {
        clearInterval(this.blinkTimer);
    }

    private render(
        canvas: HTMLCanvasElement,
        entities: {
            position: { x: number; y: number };
            isPlayer: boolean;
            isAlly: boolean;
        }[],
        exploredTiles: string[],
        terrainData: number[][] | null,
        stairs: MinimapStair[],
        items: { x: number; y: number }[],
        traps: MinimapTrap[],
        downed: readonly DownedTeammate[],
        blink: boolean,
        reveals: readonly MinimapReveal[],
        blinded: boolean,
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

        // Blinker: the clear above is the whole render. Returning HERE rather
        // than skipping the draw calls one by one is deliberate — it is the
        // only shape in which "you cannot read the map" cannot be partially
        // true, and the explored set is untouched, so the map you had comes
        // straight back when the Blinker does.
        if (blinded) return;

        const exploredSet = new Set(exploredTiles);
        const tilesWide = Math.min(floorW, Math.floor(w / PIXELS_PER_TILE));
        const tilesHigh = Math.min(floorH, Math.floor(h / PIXELS_PER_TILE));

        /**
         * THE visibility rule for every marker on this map.
         *
         * Walked-to ground always shows what is on it; a held item may widen
         * that, per marker family, out to `xrayRevealRadiusTiles` from the
         * leader (null = the whole floor, which is what ships). Walls are
         * NOT routed through here on purpose — the drawn shape of the floor
         * is the map itself, and revealing that is a Luminous Orb, not a
         * pair of Specs.
         */
        const leader = entities.find(e => e.isPlayer)?.position;
        const radius = BALANCE.xrayRevealRadiusTiles;
        const shows = (kind: MinimapReveal, x: number, y: number): boolean => {
            if (exploredSet.has(`${x},${y}`)) return true;
            if (!reveals.includes(kind)) return false;
            if (radius === null) return true;
            return !!leader && chebyshev(leader, { x, y }) <= radius;
        };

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

        // Items: blue dots. Explored ground, or anywhere at all with X-Ray
        // Specs on — which is the whole point of the item.
        for (const item of items) {
            if (!shows('items', item.x, item.y)) continue;
            dot(item.x, item.y, '#3aa0ff');
        }

        // Stairs: hollow cyan square — gold for the hidden staircase, which
        // only reaches this list once it has been seen (doc 30 §1.3).
        // Deliberately NOT routed through `shows()`: there is no 'stairs'
        // reveal family, because a held item that hands you the hidden
        // staircase makes doc 30's discovery rule unobservable.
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

        // Traps you have already found: an orange CROSS, kept for the rest
        // of the floor (doc 30 §1.2). The engine only lists revealed ones,
        // so there is nothing here that could leak a hidden trap.
        //
        // Deliberately NOT routed through `shows()`, exactly like the stairs
        // and for a stated reason rather than an oversight: the owner's
        // ruling is that nothing reveals traps you have not met, and X-Ray
        // Specs are named in it — that was a different pair of glasses in
        // the original games and this game does not have it. So the gate is
        // `exploredSet` alone, and adding a 'traps' reveal family to the
        // registry would not be enough to switch it on.
        //
        // A cross rather than a fourth dot colour: 1.4.1 again — the marker
        // families here differ in SHAPE (dot / hollow square / cross), so
        // the map still reads with the colours stripped out.
        // Sized to match the dots' visual weight: a 6px tile gives the item
        // dot a 5.4px diameter, so the cross spans ~4.6px rather than the
        // ~3px a conservative arm would leave — at this scale a smaller one
        // anti-aliases into an orange smudge.
        ctx.strokeStyle = '#ff8a3d';
        ctx.lineWidth = 1.5;
        const armPx = PIXELS_PER_TILE * 0.38;
        for (const trap of traps) {
            if (!exploredSet.has(`${trap.x},${trap.y}`)) continue;
            const cx = trap.x * PIXELS_PER_TILE + PIXELS_PER_TILE / 2;
            const cy = trap.y * PIXELS_PER_TILE + PIXELS_PER_TILE / 2;
            ctx.beginPath();
            ctx.moveTo(cx - armPx, cy - armPx);
            ctx.lineTo(cx + armPx, cy + armPx);
            ctx.moveTo(cx + armPx, cy - armPx);
            ctx.lineTo(cx - armPx, cy + armPx);
            ctx.stroke();
        }

        // A teammate lying down (doc 10 §5): a HOLLOW diamond in the ally
        // colour — the dot they were, opened up. Third distinct shape on the
        // map, so "somebody is down here" survives greyscale, and the same
        // yellow because they are still your teammate and not a hazard.
        //
        // Deliberately NOT routed through `shows()` or `exploredSet`, which
        // makes this the one marker that can appear on ground you have never
        // walked. That is the whole point of the notice the owner asked for:
        // where your friend fell is PARTY knowledge (the rail already shows
        // their floor, the host ordered the faint for everyone), not a floor
        // discovery you have to earn — and a marker you cannot see is no use
        // for walking to a body.
        ctx.strokeStyle = '#ffdd33';
        ctx.lineWidth = 1.5;
        const armDown = PIXELS_PER_TILE * 0.42;
        for (const body of downed) {
            const cx = body.x * PIXELS_PER_TILE + PIXELS_PER_TILE / 2;
            const cy = body.y * PIXELS_PER_TILE + PIXELS_PER_TILE / 2;
            ctx.beginPath();
            ctx.moveTo(cx, cy - armDown);
            ctx.lineTo(cx + armDown, cy);
            ctx.lineTo(cx, cy + armDown);
            ctx.lineTo(cx - armDown, cy);
            ctx.closePath();
            ctx.stroke();
        }

        // Entities: red = enemy (explored only), yellow = ally
        for (const entity of entities) {
            const { x, y } = entity.position;
            if (x < 0 || x >= tilesWide || y < 0 || y >= tilesHigh) continue;
            if (entity.isPlayer) continue; // drawn last, blinking
            if (!entity.isAlly) {
                if (!shows('foes', x, y)) continue;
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
