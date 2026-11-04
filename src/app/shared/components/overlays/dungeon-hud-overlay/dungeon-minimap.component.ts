import type { ElementRef, OnDestroy } from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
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
import type { MinimapSize } from '../../../../core/services/ui-settings/dungeon-hud-prefs';

const PIXELS_PER_TILE = 6;
const MAX_WIDTH = 600;
const MAX_HEIGHT = 400;
/**
 * The SMALL size's box (doc 69 §3 [C]), design px. The canvas still paints
 * at 6px a tile up to the large size's 600x400 (no rendering change); small
 * only caps how big the plate draws it, so a typical 56x32 floor (336x192)
 * is pixel for pixel and only a big floor is scaled down to fit.
 */
export const MINIMAP_SMALL_BOX = { width: 360, height: 240 } as const;
/** Player-dot blink cadence. */
const BLINK_MS = 450;
/** Explored WALL fill. */
export const WALL_FILL = 'rgba(255, 255, 255, 0.75)';

/**
 * Every marker's colour, by what it marks. The families differ in SHAPE as
 * well (dot, hollow square, cross, diamond), so none of these is the only
 * thing that tells two markers apart (1.4.1). Each holds 3:1 against the
 * map's outline (`--dhud-map-outline`, drawn round every mark by the
 * canvas's filter), which is what makes them read on a white floor, where
 * the red, blue and orange fall under 3:1 against the plate alone.
 */
export const MARKER_COLOURS = {
    item: '#3aa0ff',
    stairs: '#33ffee',
    /** The hidden staircase, once seen (doc 30 §1.3). */
    hiddenStairs: '#ffcc33',
    trap: '#ff8a3d',
    foe: '#ff4444',
    ally: '#ffdd33',
    /** A teammate lying down: the ally colour, as a hollow diamond. */
    downed: '#ffdd33',
    player: '#ffffff',
} as const;

/** Either kind of 2D context the minimap paints into. */
type MinimapContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * The explored tiles, parsed ONCE per change of the store's `"x,y"` list
 * into numeric keys — so the per-tile wall scan and every marker test is a
 * number lookup, never a template string built and hashed per tile.
 */
export class ExploredGrid {
    private readonly keys = new Set<number>();

    constructor(tiles: readonly string[]) {
        for (const tile of tiles) {
            const comma = tile.indexOf(',');
            this.keys.add(ExploredGrid.key(Number(tile.slice(0, comma)), Number(tile.slice(comma + 1))));
        }
    }

    has(x: number, y: number): boolean {
        return this.keys.has(ExploredGrid.key(x, y));
    }

    /** Unique for any floor under 65536 tiles high. */
    private static key(x: number, y: number): number {
        return x * 65536 + y;
    }
}

/**
 * The static layer's surface: an OffscreenCanvas where there is one, a
 * detached canvas where there is not. Never in the DOM either way.
 */
function createLayerCanvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
}

/** The walls, painted once and composited under every marker frame. */
interface WallLayer {
    readonly canvas: OffscreenCanvas | HTMLCanvasElement;
    readonly ctx: MinimapContext;
    explored: ExploredGrid;
    terrain: number[][] | null;
    w: number;
    h: number;
}

/**
 * Floor minimap, PMD-style glass overlay (2026-07-18 redesign) on the
 * dungeon HUD's map plate (layout B of #3114): the canvas itself stays
 * transparent — only explored WALLS draw, as white blocks — and sits on the
 * family's lighter plate fill, every mark ringed in a dark outline, so the
 * map reads on a snow floor as well as a cave.
 * Marker language: blue dot = floor item, hollow cyan square = stairs,
 * orange cross = a trap you have found, red dot = enemy, yellow dot = ally,
 * hollow yellow diamond = a teammate lying down (doc 10 §5),
 * blinking white dot = you.
 * Rooms reveal whole (turn-engine marks the full room + wall ring on entry).
 *
 * TWO LAYERS. The walls only change when the explored set, the floor or the
 * size does, so they are painted into an off-DOM layer and rebuilt then; a
 * blink tick or an entity move composites that layer and redraws only the
 * markers. The blink used to rescan every tile of the floor twice a second.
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
        <div class="minimap-plate" [class.small]="size() === 'small'" [class.hidden]="size() === 'hidden'">
            <canvas
                #minimapCanvas
                [width]="canvasWidth()"
                [height]="canvasHeight()"
                class="minimap-canvas"></canvas>
        </div>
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
            @use './dungeon-hud-chrome' as chrome;

            /* Design space (inside .overlay-wrapper): raw 1920x1080 px, and
               only the font size takes --ui-font-scale — ui-scale.config.ts */
            :host {
                display: block;
                pointer-events: none;
                /* Room for the last panel's drop, which the map slot's
                   overflow would otherwise clip (chrome's 2px drop) */
                padding-bottom: 2px;
            }

            /* The map's plate (layout B of #3114): the family frame on the
               lighter plate fill, at the canvas's own size, so the walls
               and markers read over a snow floor and the floor still shows
               through between them. A wrapper, not a frame on the canvas:
               panel-frame is border-box, and a border on the canvas itself
               would squeeze its bitmap and blur every tile. */
            .minimap-plate {
                @include chrome.panel-frame(plate);
                width: fit-content;
                padding: 6px;
            }

            /* The outline: one hard pixel of --dhud-map-outline round every
               wall and marker, four unblurred drops chained so the corners
               fill too. It is what holds the red, blue and orange markers
               to 3:1 where the plate alone cannot (over a white floor the
               plate composites to #565b6b; dungeon-minimap.component.spec).
               A filter rather than a canvas pass, so what is drawn, and
               where, is untouched. */
            .minimap-canvas {
                display: block;
                background: transparent;
                image-rendering: pixelated;
                filter: drop-shadow(1px 0 0 var(--dhud-map-outline))
                    drop-shadow(-1px 0 0 var(--dhud-map-outline))
                    drop-shadow(0 1px 0 var(--dhud-map-outline))
                    drop-shadow(0 -1px 0 var(--dhud-map-outline));
            }

            :host-context(.phone) .minimap-plate {
                padding: 4px;
            }

            /* Small: the same bitmap, capped to the small box. Auto width
               and height under both maxima keep the floor's aspect. */
            .minimap-plate.small .minimap-canvas {
                width: auto;
                height: auto;
                max-width: 360px;
                max-height: 240px;
            }

            /* Hidden: the plate goes, the Specs and Blinder lines stay (they
               are the only words for what the map would show) */
            .minimap-plate.hidden {
                display: none;
            }

            /* The Specs or Blinder line: its own panel of the family under
               the plate, never bare text over the floor. Gold, as before;
               the pair is held to AA over a white floor in
               ui-colours.config.spec. */
            .xray-tag {
                @include chrome.panel-frame;
                width: fit-content;
                max-width: 100%;
                margin: 4px 0 0;
                padding: 2px 6px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold);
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

    /** Small, large or hidden (`DungeonHudPrefs.minimap`), from the overlay. */
    readonly size = input<MinimapSize>('large');

    protected readonly canvasWidth = signal(MAX_WIDTH);
    protected readonly canvasHeight = signal(MAX_HEIGHT);

    private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('minimapCanvas');

    /** Parsed once per explored-tiles change, not once per frame. */
    private readonly explored = computed(() => new ExploredGrid(this.store.exploredTiles()));

    /** Built on first paint; rebuilt only when what it shows changes. */
    private wallLayer: WallLayer | null = null;

    /** Drives the player-dot blink; flipped on an interval. */
    private readonly blinkOn = signal(true);
    private readonly blinkTimer = setInterval(
        () => this.blinkOn.update(v => !v),
        BLINK_MS,
    );

    constructor() {
        // Re-render on entity/exploration/POI changes AND each blink tick —
        // the wall layer inside it is only repainted when it is stale
        effect(() => {
            const entities = this.store.entities();
            const explored = this.explored();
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
                canvas, entities, explored, terrainData, stairs, items, traps, downed,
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
        explored: ExploredGrid,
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
        // Angular signal binding resizing (which clears canvas after drawing).
        // Only on a real change: assigning width/height reallocates the bitmap
        // even when the number is the same.
        const w = Math.min(floorW * PIXELS_PER_TILE, MAX_WIDTH);
        const h = Math.min(floorH * PIXELS_PER_TILE, MAX_HEIGHT);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
            this.canvasWidth.set(w);
            this.canvasHeight.set(h);
        }

        // Glass minimap: NOTHING is painted except explored walls + markers
        ctx.clearRect(0, 0, w, h);

        // Blinker: the clear above is the whole render. Returning HERE rather
        // than skipping the draw calls one by one is deliberate — it is the
        // only shape in which "you cannot read the map" cannot be partially
        // true, and the explored set is untouched, so the map you had comes
        // straight back when the Blinker does.
        if (blinded) return;

        const tilesWide = Math.min(floorW, Math.floor(w / PIXELS_PER_TILE));
        const tilesHigh = Math.min(floorH, Math.floor(h / PIXELS_PER_TILE));

        const layer = this.wallsFor(explored, terrainData, w, h, tilesWide, tilesHigh);
        if (layer) ctx.drawImage(layer.canvas, 0, 0);

        this.paintMarkers(
            ctx, entities, explored, stairs, items, traps, downed, blink, reveals,
            tilesWide, tilesHigh,
        );
    }

    /**
     * The wall layer for this explored set, floor and size — the cached one
     * when none of the three has changed, which is every blink and every
     * turn that revealed nothing. Null only where no 2D context exists.
     */
    private wallsFor(
        explored: ExploredGrid,
        terrainData: number[][] | null,
        w: number,
        h: number,
        tilesWide: number,
        tilesHigh: number,
    ): WallLayer | null {
        let layer = this.wallLayer;
        if (
            layer &&
            layer.explored === explored &&
            layer.terrain === terrainData &&
            layer.w === w &&
            layer.h === h
        ) {
            return layer;
        }
        if (!layer) {
            const surface = createLayerCanvas(w, h);
            const layerCtx = surface.getContext('2d') as MinimapContext | null;
            if (!layerCtx) return null;
            layer = { canvas: surface, ctx: layerCtx, explored, terrain: terrainData, w, h };
            this.wallLayer = layer;
        } else if (layer.canvas.width !== w || layer.canvas.height !== h) {
            // Resizing reallocates, and clears, the bitmap
            layer.canvas.width = w;
            layer.canvas.height = h;
        } else {
            layer.ctx.clearRect(0, 0, w, h);
        }
        layer.explored = explored;
        layer.terrain = terrainData;
        layer.w = w;
        layer.h = h;

        // Explored WALL tiles only, as white outline blocks — floors, water
        // and everything else stay transparent so the game shows through
        const lctx = layer.ctx;
        lctx.fillStyle = WALL_FILL;
        for (let tx = 0; tx < tilesWide; tx++) {
            for (let ty = 0; ty < tilesHigh; ty++) {
                if (!explored.has(tx, ty)) continue;
                const tileType = terrainData?.[tx]?.[ty] ?? 0;
                if (tileType !== 0) continue; // only walls draw
                lctx.fillRect(
                    tx * PIXELS_PER_TILE,
                    ty * PIXELS_PER_TILE,
                    PIXELS_PER_TILE,
                    PIXELS_PER_TILE,
                );
            }
        }
        return layer;
    }

    /** Everything that moves or blinks, drawn over the composited walls. */
    private paintMarkers(
        ctx: MinimapContext,
        entities: {
            position: { x: number; y: number };
            isPlayer: boolean;
            isAlly: boolean;
        }[],
        explored: ExploredGrid,
        stairs: MinimapStair[],
        items: { x: number; y: number }[],
        traps: MinimapTrap[],
        downed: readonly DownedTeammate[],
        blink: boolean,
        reveals: readonly MinimapReveal[],
        tilesWide: number,
        tilesHigh: number,
    ): void {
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
            if (explored.has(x, y)) return true;
            if (!reveals.includes(kind)) return false;
            if (radius === null) return true;
            return !!leader && chebyshev(leader, { x, y }) <= radius;
        };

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
            dot(item.x, item.y, MARKER_COLOURS.item);
        }

        // Stairs: hollow cyan square — gold for the hidden staircase, which
        // only reaches this list once it has been seen (doc 30 §1.3).
        // Deliberately NOT routed through `shows()`: there is no 'stairs'
        // reveal family, because a held item that hands you the hidden
        // staircase makes doc 30's discovery rule unobservable.
        for (const stair of stairs) {
            if (!explored.has(stair.x, stair.y)) continue;
            ctx.strokeStyle = stair.hidden ? MARKER_COLOURS.hiddenStairs : MARKER_COLOURS.stairs;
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
        // `explored` alone, and adding a 'traps' reveal family to the
        // registry would not be enough to switch it on.
        //
        // A cross rather than a fourth dot colour: 1.4.1 again — the marker
        // families here differ in SHAPE (dot / hollow square / cross), so
        // the map still reads with the colours stripped out.
        // Sized to match the dots' visual weight: a 6px tile gives the item
        // dot a 5.4px diameter, so the cross spans ~4.6px rather than the
        // ~3px a conservative arm would leave — at this scale a smaller one
        // anti-aliases into an orange smudge.
        ctx.strokeStyle = MARKER_COLOURS.trap;
        ctx.lineWidth = 1.5;
        const armPx = PIXELS_PER_TILE * 0.38;
        for (const trap of traps) {
            if (!explored.has(trap.x, trap.y)) continue;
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
        // Deliberately NOT routed through `shows()` or `explored`, which
        // makes this the one marker that can appear on ground you have never
        // walked. That is the whole point of the notice the owner asked for:
        // where your friend fell is PARTY knowledge (the rail already shows
        // their floor, the host ordered the faint for everyone), not a floor
        // discovery you have to earn — and a marker you cannot see is no use
        // for walking to a body.
        ctx.strokeStyle = MARKER_COLOURS.downed;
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
                dot(x, y, MARKER_COLOURS.foe);
            } else {
                dot(x, y, MARKER_COLOURS.ally);
            }
        }

        // You: blinking white dot, slightly larger so it reads instantly
        const player = entities.find(e => e.isPlayer);
        if (player && blink) {
            dot(player.position.x, player.position.y, MARKER_COLOURS.player, PIXELS_PER_TILE * 0.6);
        }
    }
}
