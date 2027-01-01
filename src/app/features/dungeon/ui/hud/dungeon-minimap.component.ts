import type { ElementRef, OnDestroy } from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import type { GridPosition } from '../../../../shared/types/grid';
import {
    MAP_CURSOR_KEYS,
    mapCursorOffset,
    mapTileAt,
    stepMapCursor,
    type MapBounds,
    type MapCursorThing,
} from './minimap-cursor';
import type { MinimapItem, MinimapStair, MinimapTrap, StandingTeammate } from '../../lib/turn-system';
import { DungeonTurnStore } from '../../lib/turn-system';
import type { MinimapReveal } from '../../../../shared/config/item-registry';
import { minimapHidesFor, minimapRevealsFor } from '../../../../shared/config/item-registry';
import { Y_RAY_MAP_NOTICE } from '../../../../shared/config/lookalike-log.config';
import { workingHeldItem } from '../../lib/turn-system/held-item-gate';
import { BALANCE } from '../../../../shared/config/balance.config';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import { injectText } from '../../../../core/services/i18n/inject-text';
import type { MinimapSize } from '../../../../core/services/ui-settings/dungeon-hud-prefs';
import type { SecondaryTerrainKind } from '../../lib/turn-system/terrain-traversal';
import { TerrainType } from '../../../../shared/lib/floor-generator';

const PIXELS_PER_TILE = 6;
/** The notice under the map while the leader wears X-Ray Specs. */
const XRAY_SPECS_NOTICE = 'story.dungeon.specs.xray-active';
/** The notice under the map while the leader wears Goggle Specs (doc 06 §3.14). */
const GOGGLE_SPECS_NOTICE = 'story.dungeon.specs.goggle-active';
/** The notice under the map while a team member's Frisk shows items (doc 06 §3.7). */
const FRISK_NOTICE = 'story.dungeon.specs.frisk-active';
const MAX_WIDTH = 600;
const MAX_HEIGHT = 400;
/** Player-dot blink cadence. */
const BLINK_MS = 450;
/** Explored WALL fill. */
export const WALL_FILL = 'rgba(255, 255, 255, 0.75)';

/**
 * Explored secondary terrain (water, lava or a chasm, owner 2026-12-09: the
 * map never drew it, so a player could not see that the way was cut or
 * where the liquid lay). One colour per kind, which is the dungeon's
 * (`secondaryTerrainFor`), and every kind drawn as the same striped tile
 * (`SECONDARY_BANDS`), a texture nothing else on the map has: the solid
 * wall block and the striped liquid tell apart with the colours stripped
 * out (1.4.1), and the spoken cursor line names the kind in words. Each
 * holds 3:1 against the outline that rings its bands and against the plate
 * over a black floor, as the markers do (dungeon-minimap.component.spec).
 */
export const SECONDARY_FILLS: Readonly<Record<SecondaryTerrainKind, string>> = {
    water: '#4f8cff',
    lava: '#ff7b29',
    chasm: '#b07cff',
};

/**
 * The bands a secondary tile is drawn as, `[top, height]` in pixels inside
 * its six: two two-pixel stripes with a pixel of outline under each, so a
 * lake reads as ripples across the map.
 */
export const SECONDARY_BANDS: readonly (readonly [number, number])[] = [
    [0, 2],
    [3, 2],
];

/** Generator terrain the engine reads as the floor's secondary kind (`dmaTypeForTerrain`). */
function isSecondaryTerrain(terrainType: number): boolean {
    return terrainType === TerrainType.TERRAIN_SECONDARY || terrainType === TerrainType.TERRAIN_CHASM;
}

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
    /**
     * An item buried in a wall (X-Ray Specs only): the item blue, as a
     * hollow DOWNWARD triangle, a shape no other marker has, so "an item,
     * but in the rock" survives greyscale (1.4.1).
     */
    buried: '#3aa0ff',
    stairs: '#33ffee',
    /** The hidden staircase, once seen (doc 30 §1.3). */
    hiddenStairs: '#ffcc33',
    trap: '#ff8a3d',
    foe: '#ff4444',
    /**
     * A wild shiny (owner 2026-12-06: shinies were hard to spot): the shiny
     * sparkle's gold (`SPARKLE_GOLD`), as a filled four-point STAR a size
     * up from a dot, a shape no other marker has, so "that one is shiny"
     * survives greyscale (1.4.1) and does not read as the yellow ally dot.
     */
    shinyFoe: '#ffe680',
    ally: '#ffdd33',
    /**
     * Another player on their feet: the ally colour, as a SOLID diamond
     * half as wide again as a tile, so a friend is found at a glance and is
     * not taken for one of the Pokémon you brought (the dot).
     */
    teammate: '#ffdd33',
    /** A teammate lying down: the same diamond, HOLLOW. */
    downed: '#ffdd33',
    player: '#ffffff',
    /**
     * The walk-to cursor: four corner brackets round a three-tile box, a
     * shape nothing else on the map has, so white is free to share with you.
     */
    cursor: '#ffffff',
} as const;

/**
 * The marker families a held item can reveal, as `shows` reads them.
 * `walkedTo` false is a marker walking past does not show: a buried item,
 * and a trap nobody has found. It defaults to true for every family but
 * `buried`. `surprise` true is a marker Frisk leaves out
 * (`MinimapItem.surprise`).
 */
type ShowsMarker = (kind: MinimapReveal, x: number, y: number, walkedTo?: boolean, surprise?: boolean) => boolean;

/**
 * What the team does to the map, per marker family: the leader's held item,
 * X-Ray Specs' `reveals` (`minimapRevealsFor`) and Y-Ray Specs' `hides`
 * (`minimapHidesFor`, doc 06 §3.12), and any member's ability, Frisk's
 * `abilityReveals` (`abilityMapReveals`). One item is held at a time, so at
 * most one of the first two is ever non-empty.
 */
export interface MapSight {
    readonly reveals: readonly MinimapReveal[];
    /** Shown as `reveals` are, less the surprises (`MinimapItem.surprise`). */
    readonly abilityReveals: readonly MinimapReveal[];
    readonly hides: readonly MinimapReveal[];
}

/**
 * The floor's hazard traps for the map: the ones it has given up
 * (`minimapTraps`) and the ones nobody has found (`minimapHiddenTraps`,
 * which only the Goggle Specs draw).
 */
interface MapTraps {
    readonly found: readonly MinimapTrap[];
    readonly unfound: readonly { x: number; y: number }[];
}

/**
 * THE visibility rule for every marker on this map, and for what the
 * cursor says is under it (the spoken line can never name a marker the map
 * does not draw).
 *
 * Walked-to ground always shows what is on it; a held item may widen
 * that, per marker family, out to `xrayRevealRadiusTiles` from the
 * leader (null = the whole floor, which is what ships). What walked-to
 * ground does NOT show is a buried item and a trap nobody has found
 * (`walkedTo` false): walking past a wall does not show what is inside
 * it, nor does walking past a hidden trap, so those are on the map only
 * while the leader's reveals include their family (`buried`, X-Ray Specs;
 * `traps`, Goggle Specs, doc 06 §3.14), explored or not. A team member's
 * ability widens it the same way (Frisk's `items`), except to a marker that
 * would give a surprise away (`surprise`). A family the leader's
 * held item HIDES (Y-Ray Specs) is never on the map, explored ground or
 * not, and that goes first. Walls are
 * NOT routed through here on purpose — the drawn shape of the floor
 * is the map itself, and revealing that is a Luminous Orb, not a
 * pair of Specs.
 */
function markerShows(
    explored: ExploredGrid,
    sight: MapSight,
    leader: { x: number; y: number } | undefined,
): ShowsMarker {
    const radius = BALANCE.xrayRevealRadiusTiles;
    const { reveals, abilityReveals, hides } = sight;
    return (kind, x, y, walkedTo = kind !== 'buried', surprise = false) => {
        if (hides.includes(kind)) return false;
        if (walkedTo && explored.has(x, y)) return true;
        if (!reveals.includes(kind) && (surprise || !abilityReveals.includes(kind))) return false;
        if (radius === null) return true;
        return !!leader && chebyshev(leader, { x, y }) <= radius;
    };
}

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

/**
 * The canvas's size for a floor and the tiles it draws: the whole floor at
 * `PIXELS_PER_TILE`, capped at `MAX_WIDTH` × `MAX_HEIGHT` (a patched floor
 * past the cap draws its top-left part). A floor not built yet is 56 × 32.
 */
function mapSize(terrainData: number[][] | null): { w: number; h: number; wide: number; high: number } {
    const floorW = terrainData?.length ?? 56;
    const floorH = terrainData?.[0]?.length ?? 32;
    const w = Math.min(floorW * PIXELS_PER_TILE, MAX_WIDTH);
    const h = Math.min(floorH * PIXELS_PER_TILE, MAX_HEIGHT);
    return {
        w,
        h,
        wide: Math.min(floorW, Math.floor(w / PIXELS_PER_TILE)),
        high: Math.min(floorH, Math.floor(h / PIXELS_PER_TILE)),
    };
}

function mapBounds(terrainData: number[][] | null): MapBounds {
    const { wide, high } = mapSize(terrainData);
    return { wide, high };
}

/**
 * The walk-to cursor: four corner brackets round the three tiles centered
 * on it, so it frames the dot under it rather than covering it.
 */
function paintCursor(ctx: MinimapContext, cursor: GridPosition): void {
    const left = (cursor.x - 1) * PIXELS_PER_TILE;
    const top = (cursor.y - 1) * PIXELS_PER_TILE;
    const size = PIXELS_PER_TILE * 3;
    const arm = PIXELS_PER_TILE;
    ctx.strokeStyle = MARKER_COLOURS.cursor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [cx, cy, sx, sy] of [
        [left, top, 1, 1],
        [left + size, top, -1, 1],
        [left, top + size, 1, -1],
        [left + size, top + size, -1, -1],
    ] as const) {
        ctx.moveTo(cx + sx * arm, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + sy * arm);
    }
    ctx.stroke();
}

/**
 * The shiny star's outer and inner radius, in pixels: nearly twice the 0.45
 * dot, and fat enough at the waist to read as a star, not a thin plus, at
 * six pixels a tile (a 0.24 waist did, in the 2026-12-06 probe).
 */
export const SHINY_STAR_OUTER = PIXELS_PER_TILE * 0.85;
export const SHINY_STAR_INNER = PIXELS_PER_TILE * 0.36;

/**
 * A wild shiny's marker: a filled four-point star (the ✦ the sparkle draws)
 * in the shiny gold, centered on its tile, the first point straight up.
 */
function shinyStar(ctx: MinimapContext, tx: number, ty: number): void {
    const cx = tx * PIXELS_PER_TILE + PIXELS_PER_TILE / 2;
    const cy = ty * PIXELS_PER_TILE + PIXELS_PER_TILE / 2;
    ctx.fillStyle = MARKER_COLOURS.shinyFoe;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
        const r = i % 2 === 0 ? SHINY_STAR_OUTER : SHINY_STAR_INNER;
        const angle = (i / 8) * Math.PI * 2 - Math.PI / 2;
        const px = cx + Math.cos(angle) * r;
        const py = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
}

/**
 * A teammate's diamond, from its center to a point, in pixels: solid when they
 * stand, hollow when they are down. The hole is the whole difference between
 * the two (1.4.1), and at the 0.42 of a tile the fallen one used to have it
 * was a single pixel, which read as one more dot.
 */
export const TEAMMATE_ARM = PIXELS_PER_TILE * 0.75;

/** Trace a teammate's diamond on a tile; the caller fills it or strokes it. */
function teammateDiamond(ctx: MinimapContext, tx: number, ty: number): void {
    const cx = tx * PIXELS_PER_TILE + PIXELS_PER_TILE / 2;
    const cy = ty * PIXELS_PER_TILE + PIXELS_PER_TILE / 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - TEAMMATE_ARM);
    ctx.lineTo(cx + TEAMMATE_ARM, cy);
    ctx.lineTo(cx, cy + TEAMMATE_ARM);
    ctx.lineTo(cx - TEAMMATE_ARM, cy);
    ctx.closePath();
}

/** Teammates for the markers: on their feet, and lying down. */
interface MapTeammates {
    readonly standing: readonly StandingTeammate[];
    readonly downed: readonly StandingTeammate[];
}

/** The walls and the secondary terrain, painted once and composited under every marker frame. */
interface WallLayer {
    readonly canvas: OffscreenCanvas | HTMLCanvasElement;
    readonly ctx: MinimapContext;
    explored: ExploredGrid;
    terrain: number[][] | null;
    kind: SecondaryTerrainKind;
    w: number;
    h: number;
}

/**
 * Floor minimap, PMD-style glass overlay (2026-07-18 redesign) on the
 * dungeon HUD's map plate (layout B of #3114): the canvas itself stays
 * transparent — only explored WALLS draw, as white blocks, and explored
 * water, lava or chasm, as striped tiles in the kind's colour
 * (`SECONDARY_FILLS`) — and sits on the
 * family's lighter plate fill, every mark ringed in a dark outline, so the
 * map reads on a snow floor as well as a cave.
 * Marker language: blue dot = floor item, hollow cyan square = stairs,
 * orange cross = a trap (one you have found, or any with Goggle Specs on),
 * red dot = enemy, gold four-point
 * star = a shiny enemy, yellow dot = one of the Pokémon you brought,
 * solid yellow diamond = another player, hollow = that player lying down
 * (doc 10 §5),
 * hollow blue downward triangle = an item buried in a wall (X-Ray Specs
 * only), blinking white dot = you.
 * Rooms reveal whole (turn-engine marks the full room + wall ring on entry).
 *
 * TWO LAYERS. The walls and the liquid only change when the explored set,
 * the floor, its secondary kind or the size does, so they are painted into an off-DOM layer and rebuilt then; a
 * blink tick or an entity move composites that layer and redraws only the
 * markers. The blink used to rescan every tile of the floor twice a second.
 *
 * WHAT YOU ARE ALLOWED TO SEE IS ONE PREDICATE (doc 06 §3.7). Every marker
 * family asks `shows(kind, x, y)`; nothing here tests for an item. X-Ray
 * Specs widen that predicate — they do not add a second drawing pass, a
 * second colour, or an `if` per loop — so the answer to "what do the Specs
 * reveal" is `minimapRevealsFor()` in the registry and not an audit of this
 * file. Frisk goes through the same predicate, as an ability's reveal beside
 * the held item's. A revealed marker is drawn IDENTICALLY to a walked-to one, which is
 * also why this is 1.4.1-clean: the Specs introduce no colour that encodes
 * anything, and the fact that they are ON is stated in TEXT beside the map
 * rather than left to be inferred from extra dots. The buried item is the
 * one marker only the Specs draw, and it has a shape of its own.
 */
@Component({
    selector: 'app-dungeon-minimap',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        <div
            class="minimap-plate"
            data-hud-obstacle
            data-hud-group="map"
            [class.small]="size() === 'small'"
            [class.hidden]="size() === 'hidden'">
            <!-- The map is a button (owner 2026-12-04): a click or a tap
                 walks the leader to that spot. By keyboard or pad it is a
                 group with an opt-in (doc 86 §2.3, §6 row 3): F6, R3 or a
                 Tab lands on the map with no cursor, Enter, Space or A
                 brings the cursor up on the leader, the arrows or the
                 d-pad move it, Enter, Space or A walks to it, and Escape
                 or B puts it away again. Shift+M / L3 is the walk key, so
                 it lands with the cursor already up. mousedown is
                 cancelled so a click leaves focus with the game, where
                 Space attacks, as the party panel's collapse tab does. -->
            <button
                type="button"
                libGameBtn
                variant="ghost"
                class="map-button"
                [disabled]="blinded()"
                [attr.aria-label]="t('dungeon.hud.map.label')"
                aria-describedby="dhud-map-hint"
                (mousedown)="$event.preventDefault()"
                (blur)="cursor.set(null)"
                (keydown)="onMapKey($event)"
                (click)="onMapClick($event)">
                <canvas
                    #minimapCanvas
                    [width]="canvasWidth()"
                    [height]="canvasHeight()"
                    class="minimap-canvas"></canvas>
            </button>
            <span id="dhud-map-hint" class="sr-only">{{ t('dungeon.hud.map.hint') }}</span>
            <!-- Where the cursor is and what is there, said as it moves: the
                 canvas has no content of its own to read. -->
            <span class="sr-only" aria-live="polite">{{ cursorLine() }}</span>
        </div>
        <!-- The Specs, said in words. A canvas has no accessible content and
             extra dots are not a perceivable state change, so the ONLY
             non-visual and non-colour signal that the map is showing more
             than you have walked (X-Ray Specs), or less (Y-Ray Specs), is
             this line. role="status": it appears
             when the item is equipped, which is never mid-emergency.
             Frisk's line is its own, because the leader can wear Goggle
             Specs while a partner has Frisk. -->
        @if (blinderNotice(); as notice) {
        <p class="xray-tag" role="status">{{ notice }}</p>
        } @else if (yRayNotice(); as notice) {
        <p class="xray-tag" role="status">{{ notice }}</p>
        } @else if (xrayNotice(); as notice) {
        <p class="xray-tag" role="status">{{ notice }}</p>
        }
        @if (friskNotice(); as notice) {
        <p class="xray-tag" role="status">{{ notice }}</p>
        }
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* MAX_WIDTH and MAX_HEIGHT, above */
            $max-width: 600px;
            $max-height: 400px;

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
                padding: 0;
            }

            /* The whole plate is the press target, the canvas's own box
               inside it: a press on the edge takes the nearest edge tile.
               The host lets presses through to the game everywhere else. */
            .map-button {
                display: block;
                padding: 6px;
                min-height: 0;
                min-width: 0;
                border: 0;
                pointer-events: auto;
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

            :host-context(.phone) .map-button {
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

            /* Both sizes keep to the room a big text size leaves: the width
               the HUD publishes (--dhud-map-room), and the height over the
               requests, the Face strip and the bar. None of these caps is
               under the map's own size in a 1920x1080 box, the smallest the
               normal text size has. */
            :host-context(app-dungeon-hud-overlay:not(.phone)) .minimap-canvas {
                width: auto;
                height: auto;
                max-width: min(#{$max-width}, var(--dhud-map-room, #{$max-width}));
                max-height: min(#{$max-height}, calc(var(--ui-box-h, 1080px) - 330px));
            }

            /* A phone's map leaves the floor counter the middle of the
               screen at every HUD size (hudTopRow). */
            :host-context(app-dungeon-hud-overlay.centered.phone) .minimap-plate .minimap-canvas {
                width: auto;
                height: auto;
                max-width: min(#{$max-width}, var(--dhud-map-room, #{$max-width}));
            }

            :host-context(app-dungeon-hud-overlay.centered.phone) .minimap-plate.small .minimap-canvas {
                max-width: min(360px, var(--dhud-map-room, 360px));
            }

            :host-context(app-dungeon-hud-overlay:not(.phone)) .minimap-plate.small .minimap-canvas {
                max-width: min(360px, 0.25 * var(--ui-box-w, 1920px), var(--dhud-map-room, 360px));
                max-height: min(240px, 0.28 * var(--ui-box-h, 1080px));
            }

            /* A phone on its side with its touch buttons up: as tall as what
               R leaves (--dhud-map-most), so nothing of it is under a button
               (#8414). Never under 24 CSS px, the least a press needs. */
            :host-context(.hud-frame.sideways.deck-corners) .minimap-plate .minimap-canvas {
                $most: max(calc(24 * var(--ui-real-px, 1px)), var(--dhud-map-most, #{$max-height}));
                width: auto;
                height: auto;
                max-height: min(#{$max-height}, #{$most});
            }

            :host-context(.hud-frame.sideways.deck-corners) .minimap-plate.small .minimap-canvas {
                $most: max(calc(24 * var(--ui-real-px, 1px)), var(--dhud-map-most, 240px));
                max-height: min(240px, #{$most});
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
    protected readonly t = injectText();
    protected readonly store = inject(DungeonTurnStore);
    private readonly trans = inject(TranslationService);

    /**
     * What the LEADER's held item reveals (X-Ray Specs, doc 06 §3.7) and
     * hides (Y-Ray Specs, §3.12). The leader, not the
     * party: PMD's Specs are worn by whoever is being driven. An ability
     * works from anyone on this player's team (Frisk): the snapshot holds
     * the leader and the partners on their feet, never another player's
     * Pokémon. Recomputed from
     * the entity snapshot, so a mid-floor give/take, a faint or a lost
     * ability is live.
     */
    private readonly sight = computed<MapSight>(() => {
        const entities = this.store.entities();
        const leader = entities.find(e => e.isPlayer);
        const held = leader ? workingHeldItem(leader) : null;
        return {
            reveals: minimapRevealsFor(held),
            abilityReveals: entities.flatMap(e => (e.isPlayer || e.isAlly ? (e.mapReveals ?? []) : [])),
            hides: minimapHidesFor(held),
        };
    });

    /**
     * Blinker (doc 30 §1.1, G4d): the leader cannot see, so there is no map.
     *
     * Read off the LEADER's snapshot and nobody else's, the same rule
     * `sight` above follows and the same rule `visibleTiles` follows — the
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

    /**
     * Y-Ray Specs on the leader (doc 06 §3.12): the markers they hide are
     * gone from the canvas, so the reason is said in TEXT too, the way the
     * Blinder's is (WCAG 1.1.1). Null while nothing is hidden.
     */
    protected readonly yRayNotice = computed(() => {
        if (this.sight().hides.length === 0) return null;
        const value = this.trans.instant(Y_RAY_MAP_NOTICE);
        return typeof value === 'string' ? value : Y_RAY_MAP_NOTICE;
    });

    /**
     * The line beside the map when the Specs are on; null when they are not.
     * Which Specs, by what they reveal: the Goggle Specs' traps, or the
     * X-Ray Specs' items, foes and buried items.
     */
    protected readonly xrayNotice = computed(() => {
        const reveals = this.sight().reveals;
        if (reveals.length === 0) return null;
        const key = reveals.includes('traps') ? GOGGLE_SPECS_NOTICE : XRAY_SPECS_NOTICE;
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    });

    /**
     * Frisk's line, while it adds to the map: null when the leader is
     * blinded, and when the leader's held item already shows the items
     * (X-Ray Specs, whose own line says so) or hides them (Y-Ray Specs).
     */
    protected readonly friskNotice = computed(() => {
        const { reveals, abilityReveals, hides } = this.sight();
        if (this.blinded() || !abilityReveals.some(kind => !reveals.includes(kind) && !hides.includes(kind))) return null;
        return this.t(FRISK_NOTICE);
    });

    /** Small, large or hidden (`DungeonHudPrefs.minimap`), from the overlay. */
    readonly size = input<MinimapSize>('large');

    /**
     * What this dungeon's secondary tiles are (`secondaryTerrainFor` of the floor's
     * tileset, the scene's own rule), from the overlay: their color
     * on the map and their name in the cursor's line.
     */
    readonly secondaryTerrain = input<SecondaryTerrainKind>('water');

    /**
     * A spot picked on the map for the leader to walk to: a click or tap
     * there, or the cursor and Enter, Space or Ⓐ. The overlay asks the scene
     * (`DungeonTurnStore.requestMapWalk`) and hands focus back to the game.
     */
    readonly walk = output<GridPosition>();

    /**
     * The walk-to cursor, while the player has opted in to it on the
     * focused map (null otherwise, doc 86 §2.3). It starts on the leader and
     * rests only on explored tiles and on teammates (`stepMapCursor`).
     */
    readonly cursor = signal<GridPosition | null>(null);

    /** The tiles the map draws, the same sum the render makes. */
    private readonly bounds = computed<MapBounds>(() => mapBounds(this.store.terrainData()));

    /** Where the cursor is from the leader and what is there, said as it moves. */
    protected readonly cursorLine = computed(() => {
        const cursor = this.cursor();
        if (!cursor) return '';
        const entities = this.store.entities();
        const leader = entities.find(e => e.isPlayer)?.position;
        const thing = this.thingAt(cursor, leader);
        const what = this.t(`dungeon.hud.map.thing.${thing}`);
        if (!leader || thing === 'leader') return what;
        const { east, south } = mapCursorOffset(leader, cursor);
        const parts: string[] = [];
        if (east !== 0) parts.push(this.t(east > 0 ? 'dungeon.hud.map.east' : 'dungeon.hud.map.west', { n: Math.abs(east) }));
        if (south !== 0) parts.push(this.t(south > 0 ? 'dungeon.hud.map.south' : 'dungeon.hud.map.north', { n: Math.abs(south) }));
        return this.t('dungeon.hud.map.cursor', { where: parts.join(this.t('dungeon.hud.map.joiner')), what });
    });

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
            const buried = this.store.minimapBuried();
            const traps = this.store.minimapTraps();
            const hiddenTraps = this.store.minimapHiddenTraps();
            const mates = { standing: this.store.standingTeammates(), downed: this.store.downedTeammates() };
            const blink = this.blinkOn();
            const sight = this.sight();
            const blinded = this.blinded();
            const cursor = this.cursor();
            const kind = this.secondaryTerrain();

            const canvas = this.canvasRef()?.nativeElement;
            if (!canvas) return;

            this.render(
                canvas, entities, explored, terrainData, stairs, items, buried, { found: traps, unfound: hiddenTraps },
                mates, blink, sight, blinded, cursor, kind,
            );
        });
        // Blinded, the map is gone, and so is its cursor.
        effect(() => {
            if (this.blinded()) this.cursor.set(null);
        });
    }

    ngOnDestroy(): void {
        clearInterval(this.blinkTimer);
    }

    /**
     * Opt in to the cursor (doc 86 §2.3): it comes up on the leader. Enter,
     * Space or A on the focused map with no cursor up, and the overlay's
     * Shift+M / L3, which is the walk key itself. False when there is
     * nothing to put it on (blinded, no leader) or it is already up.
     */
    optIn(): boolean {
        if (this.blinded() || this.cursor()) return false;
        const leader = this.store.entities().find(e => e.isPlayer)?.position;
        if (!leader) return false;
        this.cursor.set({ x: leader.x, y: leader.y });
        return true;
    }

    /**
     * Opt out: the cursor goes, and focus stays on the map (Escape here,
     * or the pad's B through the overlay). False when no cursor was up, so
     * Escape or B goes on to leave HUD focus mode as it does elsewhere.
     */
    optOut(): boolean {
        if (!this.cursor()) return false;
        this.cursor.set(null);
        return true;
    }

    /**
     * With the cursor up, the arrows move it (the d-pad arrives here as
     * arrow keys, from the overlay's focus pad) and Escape puts it away.
     * Handled, they go no further, so the overlay neither steps to the next
     * control nor leaves focus mode. With no cursor up nothing here is
     * answered: the arrows do nothing on the map until Enter opts in.
     */
    protected onMapKey(event: KeyboardEvent): void {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'Escape') {
            if (!this.optOut()) return;
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        const step = MAP_CURSOR_KEYS[event.key];
        const from = this.cursor();
        if (!step || !from) return;
        event.preventDefault();
        event.stopPropagation();
        const explored = this.explored();
        // A teammate's marker can stand on ground nobody here has walked, and
        // a mouse can click it there: the arrows stop on it too.
        const mates = [...this.store.standingTeammates(), ...this.store.downedTeammates()];
        const known = (x: number, y: number) => explored.has(x, y) || mates.some(mate => mate.x === x && mate.y === y);
        this.cursor.set(stepMapCursor(from, step.dx, step.dy, known, this.bounds()));
    }

    /**
     * A press on the map. A click with no pointer behind it (Enter or Space
     * on the focused map, or the focus pad's Ⓐ, both `detail` 0) opts in
     * to the cursor when it is not up, and walks to it when it is; a mouse
     * click or a tap walks to the tile under it. The leader's own tile is
     * nothing to walk to.
     */
    protected onMapClick(event: MouseEvent): void {
        if (this.blinded()) return;
        if (event.detail === 0 && this.optIn()) return;
        const tile = event.detail === 0 ? this.cursor() : this.tileUnder(event);
        const leader = this.store.entities().find(e => e.isPlayer)?.position;
        if (!tile || (leader && leader.x === tile.x && leader.y === tile.y)) return;
        this.walk.emit(tile);
    }

    private tileUnder(event: MouseEvent): GridPosition | null {
        const canvas = this.canvasRef().nativeElement;
        return mapTileAt(event.clientX, event.clientY, canvas.getBoundingClientRect(), canvas, PIXELS_PER_TILE, this.bounds());
    }

    /** What the map shows on `tile`, by the markers' own rules and drawing order (topmost first). */
    private thingAt(tile: GridPosition, leader: { x: number; y: number } | undefined): MapCursorThing {
        const { x, y } = tile;
        if (leader && leader.x === x && leader.y === y) return 'leader';
        const explored = this.explored();
        const shows = markerShows(explored, this.sight(), leader);
        const body = this.store.entities().find(e => !e.isPlayer && e.position.x === x && e.position.y === y);
        if (body?.isAlly || this.store.standingTeammates().some(mate => mate.x === x && mate.y === y)) return 'ally';
        if (body && shows('foes', x, y)) return body.isShiny ? 'shinyFoe' : 'foe';
        if (this.store.downedTeammates().some(d => d.x === x && d.y === y)) return 'downed';
        const onTile = (trap: { x: number; y: number }) => trap.x === x && trap.y === y;
        if (
            (this.store.minimapTraps().some(onTile) && shows('traps', x, y)) ||
            (this.store.minimapHiddenTraps().some(onTile) && shows('traps', x, y, false))
        ) {
            return 'trap';
        }
        if (explored.has(x, y)) {
            const stair = this.store.minimapStairs().find(st => st.x === x && st.y === y);
            if (stair) return stair.hidden ? 'hiddenStairs' : 'stairs';
        }
        if (this.store.minimapItems().some(item => item.x === x && item.y === y && shows('items', x, y, true, item.surprise))) return 'item';
        if (this.store.minimapBuried().some(item => item.x === x && item.y === y) && shows('buried', x, y)) return 'buried';
        if (!explored.has(x, y)) return 'unexplored';
        const terrain = this.store.terrainData()?.[x]?.[y] ?? 0;
        if (isSecondaryTerrain(terrain)) return this.secondaryTerrain();
        return terrain === 0 ? 'wall' : 'floor';
    }

    private render(
        canvas: HTMLCanvasElement,
        entities: {
            position: { x: number; y: number };
            isPlayer: boolean;
            isAlly: boolean;
            isShiny?: boolean;
        }[],
        explored: ExploredGrid,
        terrainData: number[][] | null,
        stairs: MinimapStair[],
        items: MinimapItem[],
        buried: { x: number; y: number }[],
        traps: MapTraps,
        mates: MapTeammates,
        blink: boolean,
        sight: MapSight,
        blinded: boolean,
        cursor: GridPosition | null = null,
        kind: SecondaryTerrainKind = 'water',
    ): void {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Size canvas to fit the full floor — set directly on element to avoid
        // Angular signal binding resizing (which clears canvas after drawing).
        // Only on a real change: assigning width/height reallocates the bitmap
        // even when the number is the same.
        const { w, h, wide: tilesWide, high: tilesHigh } = mapSize(terrainData);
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

        const layer = this.wallsFor(explored, terrainData, kind, w, h, tilesWide, tilesHigh);
        if (layer) ctx.drawImage(layer.canvas, 0, 0);

        this.paintMarkers(
            ctx, entities, explored, stairs, items, buried, traps, mates, blink, sight,
            tilesWide, tilesHigh,
        );
        if (cursor) paintCursor(ctx, cursor);
    }

    /**
     * The wall layer for this explored set, floor, secondary kind and size —
     * the cached one when none of them has changed, which is every blink and
     * every turn that revealed nothing. Null only where no 2D context exists.
     */
    private wallsFor(
        explored: ExploredGrid,
        terrainData: number[][] | null,
        kind: SecondaryTerrainKind,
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
            layer.kind === kind &&
            layer.w === w &&
            layer.h === h
        ) {
            return layer;
        }
        if (!layer) {
            const surface = createLayerCanvas(w, h);
            const layerCtx = surface.getContext('2d') as MinimapContext | null;
            if (!layerCtx) return null;
            layer = { canvas: surface, ctx: layerCtx, explored, terrain: terrainData, kind, w, h };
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
        layer.kind = kind;
        layer.w = w;
        layer.h = h;

        // Explored WALL tiles as white outline blocks; floors and everything
        // else stay transparent so the game shows through
        const lctx = layer.ctx;
        lctx.fillStyle = WALL_FILL;
        const liquid: [number, number][] = [];
        for (let tx = 0; tx < tilesWide; tx++) {
            for (let ty = 0; ty < tilesHigh; ty++) {
                if (!explored.has(tx, ty)) continue;
                const tileType = terrainData?.[tx]?.[ty] ?? 0;
                if (isSecondaryTerrain(tileType)) {
                    liquid.push([tx, ty]);
                    continue;
                }
                if (tileType !== 0) continue; // plain ground draws nothing
                lctx.fillRect(
                    tx * PIXELS_PER_TILE,
                    ty * PIXELS_PER_TILE,
                    PIXELS_PER_TILE,
                    PIXELS_PER_TILE,
                );
            }
        }
        // …then explored water, lava or chasm as striped tiles in the
        // kind's colour. A floor with none of it sets no second fill.
        if (liquid.length > 0) {
            lctx.fillStyle = SECONDARY_FILLS[kind];
            for (const [tx, ty] of liquid) {
                for (const [top, height] of SECONDARY_BANDS) {
                    lctx.fillRect(tx * PIXELS_PER_TILE, ty * PIXELS_PER_TILE + top, PIXELS_PER_TILE, height);
                }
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
            isShiny?: boolean;
        }[],
        explored: ExploredGrid,
        stairs: MinimapStair[],
        items: MinimapItem[],
        buried: { x: number; y: number }[],
        traps: MapTraps,
        mates: MapTeammates,
        blink: boolean,
        sight: MapSight,
        tilesWide: number,
        tilesHigh: number,
    ): void {
        // THE visibility rule for every marker (`markerShows`).
        const shows = markerShows(explored, sight, entities.find(e => e.isPlayer)?.position);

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

        // Buried items: a hollow blue triangle pointing down, into the
        // rock. Only with X-Ray Specs on (`shows('buried', …)` ignores
        // explored ground), and under everything else: it sits in a wall,
        // where no other marker is drawn. The stroke style is set per marker
        // so a floor with none of them draws nothing here at all.
        const armBuried = PIXELS_PER_TILE * 0.42;
        for (const item of buried) {
            if (!shows('buried', item.x, item.y)) continue;
            const cx = item.x * PIXELS_PER_TILE + PIXELS_PER_TILE / 2;
            const cy = item.y * PIXELS_PER_TILE + PIXELS_PER_TILE / 2;
            ctx.strokeStyle = MARKER_COLOURS.buried;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(cx - armBuried, cy - armBuried);
            ctx.lineTo(cx + armBuried, cy - armBuried);
            ctx.lineTo(cx, cy + armBuried);
            ctx.closePath();
            ctx.stroke();
        }

        // Items: blue dots. Explored ground, or anywhere at all with X-Ray
        // Specs on — which is the whole point of the item — or, less the
        // surprises, with Frisk on the team.
        for (const item of items) {
            if (!shows('items', item.x, item.y, true, item.surprise)) continue;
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

        // Traps: an orange CROSS. One the floor has given up (doc 30 §1.2)
        // shows on walked-to ground and stays for the rest of the floor;
        // one nobody has found shows only through the Goggle Specs'
        // `traps` reveal (doc 06 §3.14), which also shows found ones on
        // ground you have not walked. Both go through `shows()`, so the
        // Specs add no second drawing pass and no color of their own: a
        // trap the Specs show looks exactly like a trap you stepped on.
        // X-Ray Specs do not reveal traps: that was always the Goggle
        // Specs' job, and the owner's ruling kept it off the X-Ray pair.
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
        const cross = (trap: { x: number; y: number }) => {
            const cx = trap.x * PIXELS_PER_TILE + PIXELS_PER_TILE / 2;
            const cy = trap.y * PIXELS_PER_TILE + PIXELS_PER_TILE / 2;
            ctx.beginPath();
            ctx.moveTo(cx - armPx, cy - armPx);
            ctx.lineTo(cx + armPx, cy + armPx);
            ctx.moveTo(cx + armPx, cy - armPx);
            ctx.lineTo(cx - armPx, cy + armPx);
            ctx.stroke();
        };
        for (const trap of traps.found) {
            if (shows('traps', trap.x, trap.y)) cross(trap);
        }
        for (const trap of traps.unfound) {
            if (shows('traps', trap.x, trap.y, false)) cross(trap);
        }

        // The other players (doc 10 §5): a diamond in the ally colour,
        // HOLLOW when they are lying down and solid when they are up, so
        // which is which survives greyscale.
        //
        // Deliberately NOT routed through `shows()` or `explored`, which
        // makes these the only markers that can appear on ground you have
        // never walked. Where your friend is, or fell, is PARTY knowledge,
        // not a floor discovery you have to earn, and a marker you cannot
        // see is no use for walking to them. The ground, the items and the
        // foes round them stay as unknown as they were.
        ctx.strokeStyle = MARKER_COLOURS.downed;
        ctx.lineWidth = 1.5;
        for (const mate of mates.downed) {
            teammateDiamond(ctx, mate.x, mate.y);
            ctx.stroke();
        }
        for (const mate of mates.standing) {
            ctx.fillStyle = MARKER_COLOURS.teammate;
            teammateDiamond(ctx, mate.x, mate.y);
            ctx.fill();
        }

        // Entities: red = enemy (explored only), gold star = a shiny enemy
        // (the same rule: it is an enemy the map may show), yellow = ally
        for (const entity of entities) {
            const { x, y } = entity.position;
            if (x < 0 || x >= tilesWide || y < 0 || y >= tilesHigh) continue;
            if (entity.isPlayer) continue; // drawn last, blinking
            if (!entity.isAlly) {
                if (!shows('foes', x, y)) continue;
                if (entity.isShiny) shinyStar(ctx, x, y);
                else dot(x, y, MARKER_COLOURS.foe);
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
