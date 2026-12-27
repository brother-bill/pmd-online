import type Phaser from 'phaser';
import { PROMPT_LIFT_PX, type MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { interactableKey } from '../../../../core/scenes/district-kit/district-interactables';
import type { DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import { hashString } from '@singularity/pmd-contracts';
import { LANTERN_PALETTE } from '../../../story/lib/lantern-flame';
import { BLEND_ADD } from '../../../story/scenes/story-lanterns';
import type { LanternWallRow } from '../../../story/lib/lantern-wall';
import { HUB_DESCRIPTOR } from './square-stations';

/**
 * The lantern wall in the square (doc 92 §2.1): a timber frame strung with
 * paper lanterns, up from the night of the first festival
 * (`LANTERN_WALL_BEAT`, A2-4b) for good. Walking up and pressing `[E]` opens
 * the wall's panel (`LANTERN_DIALOG`, `mode: 'wall'`), where every lantern
 * is read as text and the player writes theirs once a game day.
 *
 * **Where.** One of `LANTERN_WALL_PLACES`, at `LANTERN_WALL_PLACE` until the
 * owner has picked. Today's is against the plaza's south edge in its south-west quarter, across
 * the south road from the Old Well (`square-old-well.ts`), which has the
 * south-east quarter. The well's own corner has no room left: Pecharunt
 * stands east of the rim, with a street lamp and the dome's wall behind him
 * (`square-v5-reach.spec.ts` holds the road and the stations open with both
 * standing, and the wall's front standable).
 *
 * **What is drawn.** The crescent moon (`square-lantern-wall-crescent.ts`,
 * `LanternWallScenery`; the owner, 2026-12-22: "something more like a ramadan
 * moon, and lanterns hanging off its crescent"). While its sheet is
 * not here (not uploaded yet, or a failed load), this file's own drawing stands in at the same
 * point on the same foot, in code: two posts, a beam and two strings, with up to `LANTERN_WALL_LOOK.slots` paper lanterns
 * hung on them. **No words on any lantern** (doc 92 §2.5): the panel reads
 * them. The player's own lantern is always the first and carries a tied
 * ribbon, so it is never marked by color alone (WCAG 1.4.1). A blank lantern
 * is white paper; any other carries a few ink strokes, never letters.
 *
 * **Lit at dusk and night, dark by day**: the glow layer's alpha is
 * `lanternWallGlow`, the town's own night (`emissiveStrength`) over a
 * daylight floor (`BALANCE.lanternWall.dayGlow`).
 */

/**
 * Where the wall can stand: its feet line, centered, map px. All three are
 * kept until the owner has picked one (2026-12-22: "not sure I like the
 * location"); `square-v5-reach.spec.ts` walks the square with each.
 *
 * - `plaza`: today's, on the sand of the plaza's south-west quarter.
 * - `south-road`: on the grass at the east side of the road down to the
 *   Landing, where the festival's pond is, past the end of the hedge.
 * - `bank-corner`: on the strip of grass between the plaza's north-east
 *   corner and the bank's path, at the edge of the east-west road.
 */
export const LANTERN_WALL_PLACES = {
    plaza: { x: 461, y: 376 },
    'south-road': { x: 552, y: 598 },
    'bank-corner': { x: 583, y: 292 },
} as const satisfies Record<string, MapPoint>;
export type LanternWallPlace = keyof typeof LANTERN_WALL_PLACES;

/** The one that stands. */
export const LANTERN_WALL_PLACE: LanternWallPlace = 'plaza';
export const LANTERN_WALL_POINT: MapPoint = LANTERN_WALL_PLACES[LANTERN_WALL_PLACE];

/** The frame's box over its feet line, map px. */
export const LANTERN_WALL_ART = { w: 40, h: 34 } as const;

/** Its interactable key: a landmark, so the prompt names it. */
export const LANTERN_WALL_KEY = interactableKey('poi', HUB_DESCRIPTOR.key, 'lantern-wall');
/** The walk-up prompt's label. */
export const LANTERN_WALL_LABEL_KEY = 'story.lanterns.wall.prompt';
/**
 * What `[E]` narrates when the panel cannot open (the interactable runner's
 * own path, the debug hooks'): the square's scene opens the panel instead.
 */
export const LANTERN_WALL_LINES = ['story.lanterns.wall.look'] as const;

/** How the frame and its lanterns are drawn, in map px from the feet line's center. */
export const LANTERN_WALL_LOOK = {
    /** Lanterns drawn at most: two strings of five. The panel lists every one. */
    slots: 10,
    perString: 5,
    /** The two strings' heights over the feet line. */
    stringYs: [-27, -15],
    /** A lantern's paper. */
    lantern: { w: 5, h: 7 },
    /** Its glow, an additive disc around the paper. */
    glowRadius: 6,
    glowAlpha: 0.55,
    timber: 0x6b4a2b,
    ribbon: 0xd9415c,
} as const;

/** The posts' feet: the walker bumps into the frame's foot rather than through it. */
export function lanternWallFootprint(at: MapPoint = LANTERN_WALL_POINT): { x: number; y: number; w: number; h: number } {
    return { x: at.x - 18, y: at.y - 6, w: 36, h: 6 };
}

/** Where the prompt hangs: at the frame, a little over its foot. */
export function lanternWallPromptPoint(at: MapPoint = LANTERN_WALL_POINT): MapPoint {
    return { x: at.x, y: at.y - 14 };
}

/**
 * The wall as the interactable the scene registers. Its `[E]` is the scene's
 * (`HubWorldScene.interactWith`). Its label hangs clear over a frame `height`
 * map px tall.
 */
export function lanternWallInteractable(height: number = LANTERN_WALL_ART.h, at: MapPoint = LANTERN_WALL_POINT): DistrictInteractable {
    const point = lanternWallPromptPoint(at);
    const overFrame = height - (at.y - point.y);
    return {
        key: LANTERN_WALL_KEY,
        x: point.x,
        y: point.y,
        labelLiftPx: Math.max(PROMPT_LIFT_PX.target, overFrame),
        label: { key: LANTERN_WALL_LABEL_KEY },
        response: { kind: 'talk', lines: LANTERN_WALL_LINES, faceSpeaker: false },
    };
}

/** How one drawn lantern looks: blank paper, the player's own (ribboned), and its ink. */
export interface LanternWallSlot {
    /** From the feet line's center, the lantern's middle. */
    readonly dx: number;
    readonly dy: number;
    readonly blank: boolean;
    readonly own: boolean;
    /** A seed for its few brush strokes (none on a blank one). */
    readonly strokes: number;
}

/** Is this row a blank lantern (Jirachi's `blank`)? */
function isBlank(row: LanternWallRow): boolean {
    return row.text.kind === 'word' && row.text.word === 'blank';
}

function strokeSeed(row: LanternWallRow, index: number): number {
    const id = row.text.kind === 'word' ? row.text.word : row.text.id;
    return hashString(`${id}:${index}`);
}

/**
 * The drawn lanterns, in the panel's order (yours first): at most
 * `LANTERN_WALL_LOOK.slots`, five to a string, each string's lanterns spread
 * evenly across the frame.
 */
export function lanternWallSlots(rows: readonly LanternWallRow[]): LanternWallSlot[] {
    const look = LANTERN_WALL_LOOK;
    const shown = rows.slice(0, look.slots);
    return shown.map((row, index) => {
        const string = Math.floor(index / look.perString);
        const onString = Math.min(look.perString, shown.length - string * look.perString);
        const at = index % look.perString;
        const span = LANTERN_WALL_ART.w - 10;
        const dx = onString === 1 ? 0 : Math.round(-span / 2 + (span * at) / (onString - 1));
        return {
            dx,
            dy: look.stringYs[string] + look.lantern.h / 2 + 1,
            blank: isBlank(row),
            own: row.kind === 'own',
            strokes: strokeSeed(row, index),
        };
    });
}

/**
 * The glow's strength, 0..1: `dayGlow` in full daylight, full as the town's
 * night comes on (`emissiveStrength` 0..1).
 */
export function lanternWallGlow(emissiveStrength: number, dayGlow: number): number {
    const night = Math.min(1, Math.max(0, emissiveStrength));
    return dayGlow + (1 - dayGlow) * night;
}

/** The wall's two layers. The caller owns both and destroys them together. */
export interface LanternWallArt {
    readonly frame: Phaser.GameObjects.Graphics;
    readonly glow: Phaser.GameObjects.Graphics;
}

/** Draw the frame and `slots` standing at `at`. */
export function mountLanternWall(scene: Phaser.Scene, slots: readonly LanternWallSlot[], at: MapPoint = LANTERN_WALL_POINT): LanternWallArt {
    const look = LANTERN_WALL_LOOK;
    const { x, y } = at;
    const half = LANTERN_WALL_ART.w / 2;
    const top = -LANTERN_WALL_ART.h;
    const frame = scene.add.graphics({ x, y });
    // Two posts and the beam over them.
    frame.fillStyle(look.timber, 1);
    frame.fillRect(-half, top, 3, LANTERN_WALL_ART.h);
    frame.fillRect(half - 3, top, 3, LANTERN_WALL_ART.h);
    frame.fillRect(-half - 1, top, LANTERN_WALL_ART.w + 2, 3);
    frame.lineStyle(1, LANTERN_PALETTE.dark, 0.8);
    frame.strokeRect(-half, top, LANTERN_WALL_ART.w, 3);
    // The strings, sagging a pixel at the middle.
    for (const sy of look.stringYs) {
        frame.lineStyle(1, LANTERN_PALETTE.dark, 0.9);
        frame.beginPath().moveTo(-half + 3, sy).lineTo(0, sy + 1).lineTo(half - 3, sy).strokePath();
    }
    const glow = scene.add.graphics({ x, y });
    const { w, h } = look.lantern;
    for (const slot of slots) {
        const left = slot.dx - Math.floor(w / 2);
        const upper = slot.dy - Math.floor(h / 2);
        // The cord from the string.
        frame.lineStyle(1, LANTERN_PALETTE.dark, 0.9);
        frame.beginPath().moveTo(slot.dx, upper - 2).lineTo(slot.dx, upper).strokePath();
        // The paper and its outline.
        frame.fillStyle(slot.blank ? LANTERN_PALETTE.blank : LANTERN_PALETTE.color, 1);
        frame.fillRect(left, upper, w, h);
        frame.lineStyle(1, LANTERN_PALETTE.dark, 1);
        frame.strokeRect(left, upper, w, h);
        // A few brush strokes, never letters.
        if (!slot.blank) {
            frame.lineStyle(1, LANTERN_PALETTE.ink, 0.85);
            const strokes = 1 + (slot.strokes % 2);
            for (let i = 0; i < strokes; i++) {
                const sx = left + 1 + ((slot.strokes >> (i * 3)) % Math.max(1, w - 2));
                frame.beginPath().moveTo(sx, upper + 2 + i).lineTo(sx, upper + h - 2).strokePath();
            }
        }
        // The player's own carries a ribbon tied under it.
        if (slot.own) {
            frame.fillStyle(look.ribbon, 1);
            frame.fillTriangle(slot.dx, upper + h, slot.dx - 2, upper + h + 3, slot.dx + 2, upper + h + 3);
        }
        glow.fillStyle(LANTERN_PALETTE.glow, look.glowAlpha);
        glow.fillCircle(slot.dx, slot.dy, look.glowRadius);
    }
    const depth = districtPropDepth(y);
    frame.setDepth(depth);
    // Additive light over the paper, under nothing that stands in front.
    glow.setDepth(depth + 0.01).setBlendMode(BLEND_ADD);
    return { frame, glow };
}
