import type { LightingFrame, LightingRegistration, WindowSeed } from '../../../shared/lib/lighting/lighting.types';
import { composeLightingTint } from '../../../shared/lib/lighting/town-lighting';
import { guildFacadeTint, type OpeningLight } from './guild-grounds-lighting';
import type Phaser from 'phaser';
import type { DistrictObject, MapPoint } from './district-map';
import { WALKER_FEET_DY, districtPropDepth } from './district-plumbing';

/**
 * Spinda's Café, from OUTSIDE (doc 45 §5.2).
 *
 * The operator's painting (doc 45 §5.4, facade-v1, owner-approved 2026-09-27)
 * — `feature/district/restaurant-facade.png`, 120×80 — standing on the
 * Spinda station's anchor: a cream plaster café under a red tile gable, a
 * stone chimney on the right shoulder, a blank cream signboard, a striped
 * awning, two arched windows, a chalkboard left of the doors and both doors
 * open. It is fitted to the shapes' own layout (`facadeLayout`): origin
 * (0.5, 1) at (anchor.x, baseY), the eaves −60…+60, the chimney's top at
 * baseY − 80. Over it the facade still draws what the painting cannot know:
 * the café's NAME on the blank board (R18 renames it), Spinda's spiral at
 * the board's end, today's special on the chalkboard, the warm pool on the
 * lawn while open, and — shut — the two doorways filled in, since the
 * painting's doors stand open.
 *
 * The scene preloads the texture (`RESTAURANT_FACADE_TEXTURE`). If it never
 * arrives (a 404, an offline CDN), `drawFront()` draws the v1 stand-in from
 * Phaser shapes instead — the `ClubMarquee` idiom: a roof, a chimney, a
 * striped awning, a sign, two windows, two doors and a chalk board over them
 * — and nothing outside this file has to know which one is drawn.
 *
 * The doc drew the menu board as an A-frame on the grass. The grass here is
 * PMDO's picnic ground — a painted jar right of the door, townsfolk left of
 * it, the stump tables below — and an A-frame stood on one of them wherever
 * it went, so the board is on the wall, where a café's menu is anyway.
 *
 * ## Open, shut and busy
 *
 * - **Shut** (the town has not remembered the café — doc 19's fiction): the
 *   windows are dark, the door is closed, there is no special on the board
 *   and no light on the grass. Spinda stands at the door tinted out
 *   (`forgottenAs: 'gray'`), so the place reads as closed rather than absent.
 * - **Open**: lit windows, an open door with light spilling out of it, and
 *   the menu board.
 * - **Busy** (any party member's presence is `restaurant`): the chimney
 *   smokes — a soft puff every few seconds, or one still wisp under reduced
 *   motion — and a banner over the roof says how many are inside, so friends
 *   in the grounds can see where everybody went (§1.1).
 *
 * ## Nothing here is solid
 *
 * For exactly the reason `club-marquee.ts` gives: the map's colliders stay
 * the map's, so `station-reach.ts` stays honest about what is solid outdoors.
 * The building backs into the tree line, so the only ground it overlaps is
 * the strip of lawn under its front — and a walker who wanders in behind it
 * is faded through (`standsBehindFacade`), never walled off.
 *
 * ## Depth
 *
 * One prop standing on `baseY` in the districts' y-sort (W8), like the
 * marquee: a player on the lawn draws in front of it, a player behind it
 * draws behind it.
 */

export const RESTAURANT_FACADE = {
    /** The front's ground line, px below the anchor (Spinda's post, in the doorway). */
    baseDy: 2,
    /** Half the front's width: the painting's 120 px less the roof's overhang, wide enough for a double door. */
    halfWidth: 56,
    /** Ground floor: from the ground line up to the eaves (room for the menu board over the door). */
    wallHeight: 48,
    /** The roof, overhanging the wall a little either side. */
    roofHeight: 24,
    roofOverhang: 4,
    /** The chimney, on the roof's right shoulder (x offset from the anchor) — the painting's, so smoke leaves its cap. */
    chimneyDx: 42,
    chimneyWidth: 10,
    chimneyHeight: 14,
    /** The awning over the whole frontage. */
    awningHeight: 7,
    awningStripes: 8,
    /**
     * The double door — the door over Spinda's post and its other leaf to the
     * right, both into the one café, as the painting has them — and two windows.
     */
    doorWidth: 20,
    doorHeight: 26,
    secondDoorDx: 24,
    windowLeftDx: -38,
    windowRightDx: 46,
    windowWidth: 16,
    windowHeight: 12,
    /** Window sill above the ground line. */
    windowDy: 12,
    /** The sign board: the painting's blank board, centred on the anchor, its middle `signDy` over the ground line. */
    signWidth: 60,
    signHeight: 10,
    signDy: 50,
    /** Sign text size in world px (the districts' crisp-text scale, as the marquee's). */
    signSizeWorldPx: 8,
    /**
     * The widest the name may letter, world px: the board right of the
     * spiral. A longer name (R18: the player's own, up to 24 characters) is
     * squeezed to it rather than painted past the board's edge.
     */
    signTextMaxWidth: 46,
    /** Spinda's spiral, painted on the sign's left end. */
    spiralRadius: 4,
    /**
     * Over the PAINTING the name hangs on its own plate (owner 2026-10-21:
     * "Spinda's café sign is hard to read"). The painted board is 60×10, so
     * 8px lettering was all it could hold, dark on cream under the crisp
     * text's navy outline. The plate is a wider board nailed over it — the
     * style's board colour with a cream rim, the same pair the stand-in
     * sign wears — and the name letters at 13px in the style's cream, so
     * the outline reads as an outline. Centred on the painted board, it
     * covers it and the gable trim round it and stops short of the awning.
     */
    namePlateWidth: 84,
    namePlateHeight: 18,
    namePlateSizeWorldPx: 13,
    /** Room for the spiral at the plate's left end, and a margin at its right. */
    namePlateSpiralInset: 4,
    namePlatePadding: 3,
    /** The chalk menu board on the wall, under the awning's lip and over the door. */
    boardInset: 4,
    boardGap: 3,
    boardHeight: 10,
    boardSizeWorldPx: 6,
    /** The painting's chalkboard, left of the doors: its centre from (anchor.x, baseY), and how wide the special may letter. */
    chalkDx: -20,
    chalkDy: 20,
    chalkTextMaxWidth: 20,
    /**
     * The painting's two open doorways, filled in while the café is shut:
     * each one's left edge from the anchor, their width, and their top and
     * bottom above the ground line (the steps below stay painted).
     */
    doorwayDxs: [-7, 16],
    doorwayWidth: 14,
    doorwayTopDy: 23,
    doorwayBottomDy: 6,
    /** The warm pool on the grass in front of the open door. */
    poolDy: 8,
    poolWidth: 48,
    poolHeight: 14,
    poolAlpha: 0.22,
    /** The "N inside" banner over the roof while the kitchen is busy. */
    busyDy: 6,
    busySizeWorldPx: 6,
    /** Smoke: one puff per period, three in the air, each rising this far. */
    smokePeriodMs: 2400,
    smokePuffs: 3,
    smokeRise: 20,
    smokeRadius: 3.5,
    smokeAlpha: 0.45,

    wallColour: 0xefdcb6,
    wallShadeColour: 0xc9ad84,
    roofColour: 0x7b4a2d,
    roofEdgeColour: 0x4f2d1a,
    chimneyColour: 0x8b6a55,
    /** Spinda's two colours: the awning's stripes and the sign. */
    creamColour: 0xf6ead0,
    redColour: 0xc8423a,
    signColour: 0x5a3521,
    signTextColour: '#fff3d6',
    doorColour: 0x4a2c1c,
    doorwayLitColour: 0xffcf7a,
    windowLitColour: 0xffd98a,
    windowDarkColour: 0x2b3440,
    frameColour: 0x5a3521,
    boardColour: 0x3a2a1e,
    boardTextColour: '#fff3d6',
    busyTextColour: '#ffd54f',
    smokeColour: 0xe8e8ec,

    /** Opacity while the walker stands behind the building, and the step toward it. */
    occludedAlpha: 0.5,
    occludeStep: 0.08,
} as const;

/** The painting (doc 45 §5.4): Phaser texture key and CDN path. The scene preloads it; the facade draws it when it landed. */
export const RESTAURANT_FACADE_TEXTURE = {
    key: 'restaurant-facade',
    path: 'feature/district/restaurant-facade.png',
    width: 120,
    height: 80,
} as const;

/** Native 120×80 image coordinates, inspected on restaurant-facade.png.
 * Bound panes/doorways individually so plaster, sign and chalkboard never emit. */
export const RESTAURANT_FACADE_LIGHTING = {
    windows: [
        // Four panes per arch. The dark edge seeds include the blue glass via
        // the bounded rim, without flooding the wooden crossbars between panes.
        { x: 16, y: 59, opening: { x: 14, y: 59, width: 3, height: 5 }, maxPixels: 15 },
        { x: 18, y: 61, opening: { x: 18, y: 59, width: 4, height: 5 }, maxPixels: 20 },
        { x: 14, y: 70, opening: { x: 14, y: 66, width: 3, height: 5 }, maxPixels: 15 },
        { x: 18, y: 68, opening: { x: 18, y: 66, width: 4, height: 5 }, maxPixels: 20 },
        { x: 100, y: 61, opening: { x: 100, y: 59, width: 3, height: 5 }, maxPixels: 15 },
        { x: 106, y: 61, opening: { x: 104, y: 59, width: 3, height: 5 }, maxPixels: 15 },
        { x: 102, y: 69, opening: { x: 100, y: 66, width: 3, height: 5 }, maxPixels: 15 },
        { x: 104, y: 70, opening: { x: 104, y: 66, width: 3, height: 5 }, maxPixels: 15 },
        { x: 60, y: 64, opening: { x: 53, y: 57, width: 14, height: 17 }, maxPixels: 238 },
        { x: 82, y: 64, opening: { x: 76, y: 57, width: 14, height: 17 }, maxPixels: 238 },
    ] satisfies readonly WindowSeed[],
    pool: { x: 0, y: RESTAURANT_FACADE.poolDy, width: RESTAURANT_FACADE.poolWidth, height: RESTAURANT_FACADE.poolHeight },
} as const;

interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** Every shape of the front, in world pixels. */
export interface FacadeLayout {
    /** The ground line the whole building sorts on. */
    baseY: number;
    wall: Rect;
    /** Roof trapezoid: the eaves (bottom) are wider than the ridge (top). */
    roof: { eavesY: number; ridgeY: number; eavesLeft: number; eavesRight: number; ridgeLeft: number; ridgeRight: number };
    chimney: Rect;
    /** Top of the chimney's flue, where smoke leaves. */
    flue: MapPoint;
    awning: Rect;
    door: Rect;
    /** The double door's right leaf; `door` is the one over the anchor. */
    secondDoor: Rect;
    windows: [Rect, Rect];
    sign: Rect;
    signText: MapPoint;
    spiral: MapPoint;
    /** Over the painting: the name's own plate, its spiral, and where (and how wide) the name letters. */
    namePlate: Rect;
    namePlateSpiral: MapPoint;
    namePlateText: MapPoint;
    namePlateTextMaxWidth: number;
    board: Rect;
    boardText: MapPoint;
    /** The painting's chalkboard, where the special goes when the painting is drawn. */
    chalkText: MapPoint;
    /** The painting's two open doorways (filled in while shut). */
    doorways: [Rect, Rect];
    pool: Rect;
    busyText: MapPoint;
    /** The whole building's bounds, smoke included — what the cull and the fade test. */
    bounds: Rect;
}

export function facadeLayout(anchor: MapPoint, def = RESTAURANT_FACADE): FacadeLayout {
    const baseY = anchor.y + def.baseDy;
    const eavesY = baseY - def.wallHeight;
    const ridgeY = eavesY - def.roofHeight;
    const left = anchor.x - def.halfWidth;
    const wall = { x: left, y: eavesY, w: def.halfWidth * 2, h: def.wallHeight };
    const roof = {
        eavesY,
        ridgeY,
        eavesLeft: left - def.roofOverhang,
        eavesRight: anchor.x + def.halfWidth + def.roofOverhang,
        ridgeLeft: left + def.roofOverhang * 2,
        ridgeRight: anchor.x + def.halfWidth - def.roofOverhang * 2,
    };
    const chimney = {
        x: anchor.x + def.chimneyDx - def.chimneyWidth / 2,
        y: ridgeY - def.chimneyHeight + 6,
        w: def.chimneyWidth,
        h: def.chimneyHeight,
    };
    const awning = { x: left - 2, y: eavesY, w: def.halfWidth * 2 + 4, h: def.awningHeight };
    const door = {
        x: anchor.x - def.doorWidth / 2,
        y: baseY - def.doorHeight,
        w: def.doorWidth,
        h: def.doorHeight,
    };
    const secondDoor = { ...door, x: door.x + def.secondDoorDx };
    const windowAt = (dx: number): Rect => ({
        x: anchor.x + dx - def.windowWidth / 2,
        y: baseY - def.windowDy - def.windowHeight,
        w: def.windowWidth,
        h: def.windowHeight,
    });
    const sign = {
        x: anchor.x - def.signWidth / 2,
        y: baseY - def.signDy - def.signHeight / 2,
        w: def.signWidth,
        h: def.signHeight,
    };
    const spiral = { x: sign.x + def.spiralRadius + 3, y: sign.y + sign.h / 2 };
    const namePlate = {
        x: anchor.x - def.namePlateWidth / 2,
        y: sign.y + sign.h / 2 - def.namePlateHeight / 2,
        w: def.namePlateWidth,
        h: def.namePlateHeight,
    };
    const namePlateSpiral = {
        x: namePlate.x + def.namePlateSpiralInset + def.spiralRadius,
        y: namePlate.y + namePlate.h / 2,
    };
    const nameLeft = namePlateSpiral.x + def.spiralRadius + def.namePlatePadding;
    const nameRight = namePlate.x + namePlate.w - def.namePlatePadding;
    const doorwayAt = (dx: number): Rect => ({
        x: anchor.x + dx,
        y: baseY - def.doorwayTopDy,
        w: def.doorwayWidth,
        h: def.doorwayTopDy - def.doorwayBottomDy,
    });
    const board = {
        x: left + def.boardInset,
        y: eavesY + def.awningHeight + def.boardGap,
        w: def.halfWidth * 2 - def.boardInset * 2,
        h: def.boardHeight,
    };
    const pool = {
        x: anchor.x - def.poolWidth / 2,
        y: baseY + def.poolDy - def.poolHeight / 2,
        w: def.poolWidth,
        h: def.poolHeight,
    };
    const flue = { x: chimney.x + chimney.w / 2, y: chimney.y };
    const busyText = { x: anchor.x, y: Math.min(ridgeY, flue.y) - def.busyDy };
    // The highest a puff reaches: it leaves 2px over the flue, rises
    // `smokeRise`, and has doubled its radius by then (`smokePuffs`).
    const smokeTop = flue.y - 2 - def.smokeRise - def.smokeRadius * 2;
    const top = Math.min(busyText.y - def.busySizeWorldPx, smokeTop);
    const bottom = Math.max(board.y + board.h, pool.y + pool.h);
    const boundsLeft = Math.min(roof.eavesLeft, awning.x);
    const boundsRight = roof.eavesRight;
    return {
        baseY,
        wall,
        roof,
        chimney,
        flue,
        awning,
        door,
        secondDoor,
        windows: [windowAt(def.windowLeftDx), windowAt(def.windowRightDx)],
        sign,
        // Centred on the board right of the spiral.
        signText: { x: (spiral.x + def.spiralRadius + sign.x + sign.w) / 2, y: sign.y + sign.h / 2 },
        spiral,
        namePlate,
        namePlateSpiral,
        namePlateText: { x: (nameLeft + nameRight) / 2, y: namePlate.y + namePlate.h / 2 },
        namePlateTextMaxWidth: nameRight - nameLeft,
        board,
        boardText: { x: board.x + board.w / 2, y: board.y + board.h / 2 },
        chalkText: { x: anchor.x + def.chalkDx, y: baseY - def.chalkDy },
        doorways: [doorwayAt(def.doorwayDxs[0]), doorwayAt(def.doorwayDxs[1])],
        pool,
        busyText,
        bounds: { x: boundsLeft, y: top, w: boundsRight - boundsLeft, h: bottom - top },
    };
}

/**
 * Is a walker standing BEHIND the building — feet above its ground line and
 * inside its width — so the y-sort (correctly) draws the front over them?
 * The front then fades rather than hide them (the marquee's answer).
 */
export function standsBehindFacade(
    body: MapPoint | null | undefined,
    layout: FacadeLayout,
    feetDy: number,
): boolean {
    if (!body) return false;
    return (
        body.y + feetDy < layout.baseY &&
        body.x > layout.roof.eavesLeft &&
        body.x < layout.roof.eavesRight
    );
}

/**
 * Where each smoke puff is at `timeMs`: `phase` 0 leaves the flue, 1 has
 * risen `smokeRise` and faded out. Staggered evenly so one leaves every
 * `smokePeriodMs / smokePuffs`. Pure, so the puffs are the same on every
 * client that shares a clock and a spec can read them.
 */
export function smokePuffs(
    flue: MapPoint,
    timeMs: number,
    def = RESTAURANT_FACADE,
): { x: number; y: number; r: number; alpha: number }[] {
    const out: { x: number; y: number; r: number; alpha: number }[] = [];
    for (let i = 0; i < def.smokePuffs; i++) {
        const t = (timeMs + (i * def.smokePeriodMs) / def.smokePuffs) % def.smokePeriodMs;
        const phase = t / def.smokePeriodMs;
        // A drift to the right as it rises — the wind off the sea, and a
        // straight column reads as a pipe, not a fire.
        out.push({
            x: flue.x + phase * 6,
            y: flue.y - 2 - phase * def.smokeRise,
            r: def.smokeRadius * (1 + phase),
            alpha: def.smokeAlpha * (1 - phase),
        });
    }
    return out;
}

/** The one wisp reduced motion draws instead: parked, never moving. */
export function stillWisp(flue: MapPoint, def = RESTAURANT_FACADE): { x: number; y: number; r: number; alpha: number }[] {
    return [
        { x: flue.x, y: flue.y - 3, r: def.smokeRadius, alpha: def.smokeAlpha * 0.8 },
        { x: flue.x + 2, y: flue.y - 9, r: def.smokeRadius * 1.3, alpha: def.smokeAlpha * 0.5 },
    ];
}

/**
 * The café's outdoor seating: PMDO's own picnic ground in front of the door
 * has two stump tables (`north.json`'s `stump_table` points), and a berry
 * basket on each makes them the café's lawn tables (doc 45 §5.2) with no
 * new placement at all. Real `objects/` sprites, mounted by the scene with
 * its other decorations.
 */
export function picnicBaskets(tables: readonly MapPoint[]): DistrictObject[] {
    const names = ['Berry_Basket_Red', 'Berry_Basket_Blue'];
    return tables.map((table, i) => ({
        name: names[i % names.length],
        x: table.x + (i % 2 === 0 ? -6 : 6),
        // The table's top, not its feet: a basket stands ON the stump.
        y: table.y - 8,
        props: {},
    }));
}

/** What the facade needs of a scene, and nothing more. */
export interface FacadeHost {
    add: Pick<Phaser.GameObjects.GameObjectFactory, 'graphics' | 'image'>;
    textures: Pick<Phaser.Textures.TextureManager, 'exists'>;
    cameras: { main?: { worldView: { x: number; y: number; width: number; height: number } } };
}

/**
 * The café's cosmetics as the facade wears them (doc 45 §16.4): the awning's
 * two stripe colours and the sign's board and lettering. Absent = Spinda's
 * own cream-and-red with the painted sign.
 *
 * Over the PAINTING only the lettering changes (operator decision, #873:
 * keep the painting, no shape fallback per style), and it takes the style's
 * BOARD colour — the painted board is cream, and every sign's lettering
 * colour is a cream too, so lettering in it would vanish.
 */
export interface FacadeStyle {
    awning: readonly [number, number];
    sign: readonly [number, number];
}

export interface FacadeOptions {
    /** The town has remembered the café (doc 19): lit, open, a special on the board. */
    open: boolean;
    /** Live business read; the night clock never opens a forgotten café. */
    isOpen?: () => boolean;
    lighting?: () => LightingFrame;
    registerArt?: (sprite: Phaser.GameObjects.Image) => LightingRegistration | undefined;
    lightOpenings?: (sprite: Phaser.GameObjects.Image, seeds: readonly WindowSeed[]) => OpeningLight;
    reducedMotion: boolean;
    /** Crisp world text at the scene's zoom; may decline. */
    addText?: (
        at: MapPoint,
        text: string,
        sizeWorldPx: number,
        colour: string,
    ) => Phaser.GameObjects.Text | undefined;
    /** The café's name for the sign — `rename` changes it (R18). */
    name: string;
    /** Today's special, already worded for the board (empty = no board). */
    special: string;
    /** The local walker, for the walk-behind fade. */
    walkerAt?: () => MapPoint | null | undefined;
    /** Party members inside right now, and the banner's wording for it. */
    inside?: () => number;
    busyLabel?: (count: number) => string;
}

export class RestaurantFacade {
    readonly layout: FacadeLayout;
    readonly lightingProfile = RESTAURANT_FACADE_LIGHTING;
    private readonly spill: Phaser.GameObjects.Graphics;
    private readonly artRegistration?: LightingRegistration;
    private readonly openingLight?: OpeningLight;
    private boardText?: Phaser.GameObjects.Text;
    private open: boolean;
    private grade = 0xffffff;
    private emission = 1;
    private dead = false;
    /** The pool on the lawn over the painting, or the whole stand-in front without it. */
    private readonly front: Phaser.GameObjects.Graphics;
    /** The painting, when its texture landed; absent = the shapes are the building. */
    private readonly painting?: Phaser.GameObjects.Image;
    /** Keep the chalkboard behind the special readable at night. */
    private readonly readableArt: Phaser.GameObjects.Image[] = [];
    /** Over the painting: the plate the name hangs on (ungraded, like the chalkboard crop). */
    private readonly namePlate?: Phaser.GameObjects.Graphics;
    /** Over the painting: the spiral, and the doorways while shut. */
    private readonly marks?: Phaser.GameObjects.Graphics;
    private readonly smoke: Phaser.GameObjects.Graphics;
    private readonly texts: Phaser.GameObjects.Text[] = [];
    private readonly busyText?: Phaser.GameObjects.Text;
    private readonly signText?: Phaser.GameObjects.Text;
    /** The sign lettering's crisp-text scale before any squeeze. */
    private readonly signScale: number = 1;
    private style?: FacadeStyle;
    private frontAlpha = 1;
    private lastInside = -1;
    /** Reduced motion draws its wisp once; the redraw is skipped until `inside` changes. */
    private smokeParked = false;

    constructor(
        private readonly scene: FacadeHost,
        anchor: MapPoint,
        private readonly opts: FacadeOptions,
        private readonly def = RESTAURANT_FACADE,
    ) {
        this.open = opts.isOpen?.() ?? opts.open;
        this.grade = guildFacadeTint(opts.lighting?.());
        this.emission = opts.lighting?.().emissiveStrength ?? 1;
        this.layout = facadeLayout(anchor, def);
        const depth = districtPropDepth(this.layout.baseY);
        this.spill = scene.add.graphics().setDepth(depth);
        this.front = scene.add.graphics().setDepth(depth);
        this.drawPool();
        if (scene.textures.exists(RESTAURANT_FACADE_TEXTURE.key)) {
            this.painting = scene.add
                .image(anchor.x, this.layout.baseY, RESTAURANT_FACADE_TEXTURE.key)
                .setOrigin(0.5, 1)
                .setDepth(depth + 0.0001);
            this.marks = scene.add.graphics().setDepth(depth + 0.00015);
            // Only the building joins the grade. A crop preserves the original
            // backing colour behind the chalk text, with no new texture; the
            // name has its own plate, which is never graded either.
            const left = anchor.x - RESTAURANT_FACADE_TEXTURE.width / 2;
            const top = this.layout.baseY - RESTAURANT_FACADE_TEXTURE.height;
            const chalk = {
                x: this.layout.chalkText.x - def.chalkTextMaxWidth / 2,
                y: this.layout.chalkText.y - def.boardSizeWorldPx / 2,
                w: def.chalkTextMaxWidth, h: def.boardSizeWorldPx,
            };
            this.readableArt.push(scene.add.image(anchor.x, this.layout.baseY, RESTAURANT_FACADE_TEXTURE.key)
                .setOrigin(0.5, 1).setCrop(chalk.x - left, chalk.y - top, chalk.w, chalk.h)
                .setDepth(depth + 0.00012));
            this.namePlate = scene.add.graphics().setDepth(depth + 0.00012);
            this.drawNamePlate();
            this.artRegistration = opts.registerArt?.(this.painting);
            this.openingLight = opts.lightOpenings?.(this.painting, this.lightingProfile.windows);
            this.drawMarks();
        } else {
            this.drawFront();
        }

        const text = (at: MapPoint, value: string, size: number, colour: string) => {
            const made = value ? opts.addText?.(at, value, size, colour) : undefined;
            if (made) {
                made.setDepth(depth + 0.0003);
                this.texts.push(made);
            }
            return made;
        };
        this.signText = text(
            this.painting ? this.layout.namePlateText : this.layout.signText,
            opts.name,
            this.painting ? def.namePlateSizeWorldPx : def.signSizeWorldPx,
            def.signTextColour,
        );
        if (this.signText) {
            this.signScale = this.signText.scaleX;
            this.fitSign();
        }
        {
            const board = text(
                this.painting ? this.layout.chalkText : this.layout.boardText,
                opts.special,
                def.boardSizeWorldPx,
                def.boardTextColour,
            );
            this.boardText = board;
            board?.setVisible(this.open);
            // The painted chalkboard is ~20 px across: the special is squeezed onto it.
            if (board && this.painting) fitWidth(board, board.scaleX, def.chalkTextMaxWidth);
        }
        this.busyText = text(this.layout.busyText, ' ', def.busySizeWorldPx, def.busyTextColour);
        this.busyText?.setVisible(false);

        this.smoke = scene.add.graphics().setDepth(depth + 0.0002);
        this.updateLighting();
    }

    /** Once a frame: the walk-behind fade, and the chimney while anyone is inside. */
    update(timeMs: number): void {
        if (this.dead) return;
        this.updateOcclusion();
        this.updateLighting();
        const inside = this.open ? this.opts.inside?.() ?? 0 : 0;
        if (inside !== this.lastInside) {
            this.lastInside = inside;
            this.smokeParked = false;
            if (this.busyText) {
                this.busyText.setVisible(inside > 0);
                if (inside > 0) this.busyText.setText(this.opts.busyLabel?.(inside) ?? String(inside));
            }
        }
        if (this.smokeParked || !this.onCamera()) return;
        this.smoke.clear();
        if (inside <= 0) {
            this.smokeParked = true;
            return;
        }
        const puffs = this.opts.reducedMotion
            ? stillWisp(this.layout.flue, this.def)
            : smokePuffs(this.layout.flue, timeMs, this.def);
        for (const puff of puffs) {
            this.smoke.fillStyle(this.def.smokeColour, puff.alpha).fillCircle(puff.x, puff.y, puff.r);
        }
        if (this.opts.reducedMotion) this.smokeParked = true;
    }

    private updateLighting(): void {
        const frame = this.opts.lighting?.();
        const grade = guildFacadeTint(frame);
        const emission = frame?.emissiveStrength ?? 1;
        const open = this.opts.isOpen?.() ?? this.opts.open;
        const changed = open !== this.open;
        if (changed || grade !== this.grade) {
            this.open = open;
            this.grade = grade;
            this.front.clear();
            if (!this.painting) this.drawFront();
            this.marks?.clear();
            this.drawMarks();
            this.boardText?.setVisible(open);
        }
        if (changed || emission !== this.emission) {
            this.emission = emission;
            this.drawPool();
        }
        // Mild daytime warmth preserves the open business cue. Only the strong
        // window light and existing lawn spill follow dusk; no pulse/flicker.
        this.openingLight?.update(open ? this.def.poolAlpha + (1 - this.def.poolAlpha) * emission : 0);
    }

    /**
     * Wear the café's cosmetics (§16.4). The sign's lettering takes the
     * style's lettering colour everywhere; the stand-in is redrawn once, and
     * over the painting only the name plate is (the building stays painted).
     */
    restyle(style: FacadeStyle): void {
        this.style = style;
        const lettering = style.sign[1];
        this.signText?.setColor('#' + lettering.toString(16).padStart(6, '0'));
        if (this.painting) {
            this.drawNamePlate();
            return;
        }
        this.front.clear();
        this.drawFront();
    }

    /** Hang a new name on the sign (R18) — the player's own café, or Spinda's. */
    rename(name: string): void {
        if (!this.signText || this.signText.text === name) return;
        this.signText.setText(name);
        this.fitSign();
    }

    /** Squeeze the lettering to the board: its own scale, or narrower for a long name. */
    private fitSign(): void {
        const max = this.painting ? this.layout.namePlateTextMaxWidth : this.def.signTextMaxWidth;
        if (this.signText) fitWidth(this.signText, this.signScale, max);
    }

    /** The name's plate over the painted board: the style's board colour, a dark edge, a cream rim. */
    private drawNamePlate(): void {
        const g = this.namePlate;
        if (!g) return;
        const { x, y, w, h } = this.layout.namePlate;
        const board = this.style?.sign[0] ?? this.def.signColour;
        g.clear();
        g.fillStyle(this.def.roofEdgeColour, 1).fillRect(x, y, w, h);
        g.fillStyle(board, 1).fillRect(x + 1, y + 1, w - 2, h - 2);
        g.lineStyle(1, this.def.creamColour, 1).strokeRect(x + 2.5, y + 2.5, w - 5, h - 5);
    }

    destroy(): void {
        if (this.dead) return;
        this.dead = true;
        this.openingLight?.destroy();
        this.artRegistration?.destroy();
        this.spill.destroy();
        this.front.destroy();
        this.painting?.destroy();
        for (const art of this.readableArt) art.destroy();
        this.namePlate?.destroy();
        this.marks?.destroy();
        this.smoke.destroy();
        for (const text of this.texts) text.destroy();
    }

    private onCamera(): boolean {
        const view = this.scene.cameras.main?.worldView;
        if (!view) return true;
        const b = this.layout.bounds;
        return (
            b.x < view.x + view.width &&
            b.x + b.w > view.x &&
            b.y < view.y + view.height &&
            b.y + b.h > view.y
        );
    }

    private updateOcclusion(): void {
        if (!this.opts.walkerAt) return;
        const target = standsBehindFacade(this.opts.walkerAt(), this.layout, WALKER_FEET_DY)
            ? this.def.occludedAlpha
            : 1;
        const gap = target - this.frontAlpha;
        if (gap === 0) return;
        // Snap the last step (the marquee's reason: an eased value that
        // overshoots its target flickers forever).
        this.frontAlpha =
            this.opts.reducedMotion || Math.abs(gap) <= this.def.occludeStep
                ? target
                : this.frontAlpha + Math.sign(gap) * this.def.occludeStep;
        this.spill.setAlpha(this.frontAlpha);
        this.front.setAlpha(this.frontAlpha);
        this.painting?.setAlpha(this.frontAlpha);
        for (const art of this.readableArt) art.setAlpha(this.frontAlpha);
        this.namePlate?.setAlpha(this.frontAlpha);
        this.marks?.setAlpha(this.frontAlpha);
        this.smoke.setAlpha(this.frontAlpha);
        for (const text of this.texts) text.setAlpha(this.frontAlpha);
    }

    /** Light on the grass in front of the open door, drawn under the building. */
    private drawPool(): void {
        this.spill.clear();
        if (!this.open) return;
        const pool = this.layout.pool;
        this.spill
            .fillStyle(this.def.doorwayLitColour, this.def.poolAlpha * this.emission)
            .fillEllipse(pool.x + pool.w / 2, pool.y + pool.h / 2, pool.w, pool.h);
    }

    /** Spinda's spiral at the sign's left end — the plate's, over the painting. */
    private drawSpiral(g: Phaser.GameObjects.Graphics): void {
        const spiral = this.painting ? this.layout.namePlateSpiral : this.layout.spiral;
        const def = this.def;
        g.fillStyle(def.creamColour, 1).fillCircle(spiral.x, spiral.y, def.spiralRadius);
        g.lineStyle(1, def.redColour, 1)
            .strokeCircle(spiral.x, spiral.y, def.spiralRadius - 1)
            .strokeCircle(spiral.x + 1, spiral.y, def.spiralRadius / 2);
    }

    /** Over the painting, drawn ONCE: the spiral, and the doorways shut while the café is. */
    private drawMarks(): void {
        const g = this.marks;
        if (!g) return;
        this.drawSpiral(g);
        if (this.open) return;
        for (const doorway of this.layout.doorways) {
            g.fillStyle(this.def.doorColour, 1).fillRect(doorway.x, doorway.y, doorway.w, doorway.h);
        }
    }

    /** The stand-in building, drawn ONCE when the painting did not load. Everything per-frame is on `smoke`. */
    private drawFront(): void {
        const { wall, roof, chimney, awning, door, secondDoor, windows, sign, board } = this.layout;
        const def = this.def;
        const g = this.front;
        const open = this.open;
        const colour = (value: number) => composeLightingTint(value, this.grade);

        // Chimney behind the roof, the roof over the wall's top.
        g.fillStyle(colour(def.chimneyColour), 1).fillRect(chimney.x, chimney.y, chimney.w, chimney.h);
        g.fillStyle(colour(def.roofEdgeColour), 1).fillRect(chimney.x - 1, chimney.y - 2, chimney.w + 2, 3);
        g.fillStyle(colour(def.wallColour), 1).fillRect(wall.x, wall.y, wall.w, wall.h);
        g.fillStyle(colour(def.wallShadeColour), 1).fillRect(wall.x, wall.y + wall.h - 3, wall.w, 3);
        // Phaser 4 types `fillPoints` as `Vector2[]`; it reads only x/y.
        g.fillStyle(colour(def.roofColour), 1).fillPoints(
            [
                { x: roof.eavesLeft, y: roof.eavesY },
                { x: roof.ridgeLeft, y: roof.ridgeY },
                { x: roof.ridgeRight, y: roof.ridgeY },
                { x: roof.eavesRight, y: roof.eavesY },
            ] as Phaser.Math.Vector2[],
            true,
        );
        g.lineStyle(1, colour(def.roofEdgeColour), 1).lineBetween(
            roof.eavesLeft,
            roof.eavesY,
            roof.eavesRight,
            roof.eavesY,
        );

        // The awning: Spinda's cream and red (or the stripes bought from her), with a scalloped lip.
        const [stripeA, stripeB] = this.style?.awning ?? [def.redColour, def.creamColour];
        const stripe = awning.w / def.awningStripes;
        for (let i = 0; i < def.awningStripes; i++) {
            g.fillStyle(colour(i % 2 === 0 ? stripeA : stripeB), 1);
            g.fillRect(awning.x + i * stripe, awning.y, stripe, awning.h);
            g.fillCircle(awning.x + i * stripe + stripe / 2, awning.y + awning.h, stripe / 2);
        }

        // Windows and the door, framed.
        for (const pane of windows) {
            g.fillStyle(colour(def.frameColour), 1).fillRect(pane.x - 1, pane.y - 1, pane.w + 2, pane.h + 2);
            g.fillStyle(open ? def.windowLitColour : colour(def.windowDarkColour), 1).fillRect(
                pane.x,
                pane.y,
                pane.w,
                pane.h,
            );
            g.fillStyle(colour(def.frameColour), 1).fillRect(pane.x + pane.w / 2 - 0.5, pane.y, 1, pane.h);
        }
        for (const entry of [door, secondDoor]) {
            g.fillStyle(colour(def.frameColour), 1).fillRect(entry.x - 2, entry.y - 2, entry.w + 4, entry.h + 2);
            g.fillStyle(open ? def.doorwayLitColour : colour(def.doorColour), 1).fillRect(entry.x, entry.y, entry.w, entry.h);
        }

        // The sign, hung on the roof's face, with the spiral at its end.
        g.fillStyle(this.style?.sign[0] ?? def.signColour, 1).fillRoundedRect(sign.x, sign.y, sign.w, sign.h, 2);
        g.lineStyle(1, def.creamColour, 1).strokeRoundedRect(sign.x, sign.y, sign.w, sign.h, 2);
        this.drawSpiral(g);

        // The menu board, only when there is a special to chalk on it.
        if (open && this.opts.special) {
            g.fillStyle(def.boardColour, 1).fillRect(board.x, board.y, board.w, board.h);
            g.lineStyle(1, colour(def.frameColour), 1).strokeRect(board.x, board.y, board.w, board.h);
        }
    }
}

/** Squeeze a text to `max` world px wide: its own `scale`, or narrower for a long line. */
function fitWidth(text: Phaser.GameObjects.Text, scale: number, max: number): void {
    text.setScale(scale);
    if (text.displayWidth > max) text.setScale(scale * (max / text.displayWidth));
}
