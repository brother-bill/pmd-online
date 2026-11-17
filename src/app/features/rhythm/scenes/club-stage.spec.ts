import { describe, expect, it } from 'vitest';

import STADIUM_RAVE from '../../../../../public/beatmaps/stadium-rave.json';
import EN from '../../../../../public/i18n/en.json';
import ES from '../../../../../public/i18n/es.json';
import JA from '../../../../../public/i18n/ja.json';
import {
    CLUB_BAR,
    CLUB_BARFLY_TALK,
    CLUB_CAST,
    CLUB_CONTROLS_CARD,
    CLUB_DANCER_ANIMATIONS,
    CLUB_FLOOR,
    CLUB_PULSE,
    CLUB_SITTER_ANIMATIONS,
    CLUB_SPOTLIGHTS,
    CLUB_WALK,
    CLUB_ZOOM,
    DEFAULT_CHART_ID,
    type ClubFloorDef,
    type SpotlightDef,
} from '../config/rhythm.config';
import { getItemDef } from '../../../shared/config/item-registry';
import { Scenes } from '../../../shared/enums/scenes';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    DISTRICT_DEPTHS as DEPTHS,
    SHADOW_DEPTH_GAP as SHADOW_GAP,
    WALKER_FEET_DY,
} from '../../../core/scenes/district-kit/district-plumbing';
import {
    pickBarflyLine,
    approachZoom,
    beatPulse,
    clubFeetY,
    clubWalkBounds,
    dancerSpots,
    floorRingStep,
    floorTileColour,
    floorTiles,
    resolveClubVisit,
    sortClubActor,
    spotlightAngleDeg,
    stoolSpots,
} from './club-stage';
import { coneTriangle, hsvToInt, hueRing } from '../../../shared/lib/lights/rgb-rig';

/** The districts' one walk-up knob, spelled once for the club's tests. */
const WALK_UP_RADIUS_PX = BALANCE.walkUpPromptRadiusPx;

const LIGHT: SpotlightDef = {
    anchorX: 0.5,
    colour: 0xffffff,
    fromDeg: -30,
    toDeg: 30,
    periodMs: 4000,
};

describe('spotlightAngleDeg', () => {
    it('sweeps there and back over one period', () => {
        expect(spotlightAngleDeg(LIGHT, 0, false)).toBeCloseTo(-30, 6);
        expect(spotlightAngleDeg(LIGHT, 1000, false)).toBeCloseTo(0, 6);
        expect(spotlightAngleDeg(LIGHT, 2000, false)).toBeCloseTo(30, 6);
        expect(spotlightAngleDeg(LIGHT, 3000, false)).toBeCloseTo(0, 6);
        expect(spotlightAngleDeg(LIGHT, 4000, false)).toBeCloseTo(-30, 6);
    });

    it('stays inside its own arc for any elapsed time, including absurd ones', () => {
        for (const ms of [0, 37, 1999, 123_456, 9_999_999]) {
            const angle = spotlightAngleDeg(LIGHT, ms, false);
            expect(angle).toBeGreaterThanOrEqual(-30);
            expect(angle).toBeLessThanOrEqual(30);
        }
    });

    it('never divides by zero on a degenerate period', () => {
        const angle = spotlightAngleDeg({ ...LIGHT, periodMs: 0 }, 5, false);
        expect(Number.isFinite(angle)).toBe(true);
    });

    it('parks — does not vanish — under the reduced-motion opt-out', () => {
        for (const ms of [0, 1000, 2000, 3000]) {
            expect(spotlightAngleDeg(LIGHT, ms, true)).toBe(LIGHT.fromDeg);
        }
    });

    it('holds for every shipped light', () => {
        for (const light of CLUB_SPOTLIGHTS) {
            const lo = Math.min(light.fromDeg, light.toDeg);
            const hi = Math.max(light.fromDeg, light.toDeg);
            for (const ms of [0, 500, 1500, 5000, 60_000]) {
                const angle = spotlightAngleDeg(light, ms, false);
                expect(angle).toBeGreaterThanOrEqual(lo - 1e-9);
                expect(angle).toBeLessThanOrEqual(hi + 1e-9);
            }
        }
    });
});

describe('dancerSpots', () => {
    const bounds = { left: 300, right: 1620, frontY: 760, backY: 640 };

    it('places exactly as many dancers as asked for', () => {
        for (const count of [0, 1, 2, 5, 6, 9]) {
            expect(dancerSpots(count, bounds)).toHaveLength(count);
        }
    });

    it('uses two staggered rows', () => {
        const spots = dancerSpots(6, bounds);
        expect(spots.filter(s => s.y === bounds.frontY)).toHaveLength(3);
        expect(spots.filter(s => s.y === bounds.backY)).toHaveLength(3);
        // Staggered: no back-row dancer shares an x with a front-row one.
        const front = spots.filter(s => s.y === bounds.frontY).map(s => s.x);
        for (const back of spots.filter(s => s.y === bounds.backY)) {
            expect(front).not.toContain(back.x);
        }
    });

    it('keeps the crowd out of the star’s lane', () => {
        const centre = (bounds.left + bounds.right) / 2;
        for (const spot of dancerSpots(8, bounds, 140)) {
            expect(Math.abs(spot.x - centre)).toBeGreaterThanOrEqual(140);
        }
    });

    it('gives neighbours different animation phases', () => {
        const phases = dancerSpots(6, bounds).map(s => s.phaseMs);
        expect(new Set(phases).size).toBe(phases.length);
    });

    it('is deterministic — the same call twice is the same floor', () => {
        expect(dancerSpots(6, bounds, 140)).toEqual(dancerSpots(6, bounds, 140));
    });
});

describe('the spotlight cone (coneTriangle)', () => {
    it('hangs straight down at angle 0', () => {
        const cone = coneTriangle(100, 0, 0, 200, 10);
        expect(cone.x1).toBe(100);
        expect(cone.y2).toBeGreaterThan(cone.y1);
        expect(cone.y3).toBeGreaterThan(cone.y1);
        // Symmetric about the apex.
        expect(cone.x2 - 100).toBeCloseTo(-(cone.x3 - 100), 6);
    });

    it('leans right for a positive angle', () => {
        const cone = coneTriangle(100, 0, 30, 200, 10);
        expect((cone.x2 + cone.x3) / 2).toBeGreaterThan(100);
    });

    it('keeps the cone as long as asked — it never stops short', () => {
        const cone = coneTriangle(0, 0, 0, 500, 12);
        expect(Math.hypot(cone.x2, cone.y2)).toBeCloseTo(500, 6);
        expect(Math.hypot(cone.x3, cone.y3)).toBeCloseTo(500, 6);
    });
});

describe('floorTiles', () => {
    const def: ClubFloorDef = {
        cols: 4,
        rows: 3,
        backY: 700,
        frontY: 1000,
        backSpan: 0.5,
        frontSpan: 1,
        gapPx: 4,
        alpha: 0.3,
        reducedAlpha: 0.2,
        cyclePeriodMs: 8000,
        tileHueStep: 0.06,
        ringSize: 64,
        saturation: 0.8,
        value: 0.9,
    };

    it('lays out exactly cols × rows tiles', () => {
        expect(floorTiles(def, 1920)).toHaveLength(12);
        expect(floorTiles({ ...def, cols: 0 }, 1920)).toHaveLength(0);
        expect(floorTiles({ ...def, rows: 0 }, 1920)).toHaveLength(0);
    });

    it('stays inside the band it was given', () => {
        for (const tile of floorTiles(def, 1920)) {
            expect(tile.y).toBeGreaterThanOrEqual(def.backY);
            expect(tile.y + tile.height).toBeLessThanOrEqual(def.frontY + 1e-9);
            expect(tile.width).toBeGreaterThan(0);
            expect(tile.height).toBeGreaterThan(0);
        }
    });

    it('widens toward the camera — that is what makes it a floor', () => {
        const tiles = floorTiles(def, 1920);
        const back = tiles[0]!;
        const front = tiles[tiles.length - 1]!;
        expect(front.width).toBeGreaterThan(back.width);
        // …and stays centred on the stage while it does.
        const centreOf = (row: number) => {
            const rowTiles = floorTiles(def, 1920).slice(row * def.cols, (row + 1) * def.cols);
            const first = rowTiles[0]!;
            const last = rowTiles[rowTiles.length - 1]!;
            return (first.x + last.x + last.width) / 2;
        };
        // Within half a grout line of the stage's centre: `width` is the
        // tile, which is a gap narrower than the slot it sits in.
        expect(Math.abs(centreOf(0) - 960)).toBeLessThanOrEqual(def.gapPx);
        expect(Math.abs(centreOf(2) - 960)).toBeLessThanOrEqual(def.gapPx);
    });

    it('gives every tile a hue offset inside the ring', () => {
        for (const tile of floorTiles(def, 1920)) {
            expect(tile.hueOffset).toBeGreaterThanOrEqual(0);
            expect(tile.hueOffset).toBeLessThan(1);
        }
    });

    it('is deterministic', () => {
        expect(floorTiles(def, 1920)).toEqual(floorTiles(def, 1920));
    });
});

describe('the hue ring', () => {
    it('produces the asked-for number of distinct colours', () => {
        const ring = hueRing(64, 0.85, 0.92);
        expect(ring).toHaveLength(64);
        expect(new Set(ring).size).toBeGreaterThan(50);
        for (const colour of ring) {
            expect(colour).toBeGreaterThanOrEqual(0);
            expect(colour).toBeLessThanOrEqual(0xffffff);
        }
    });

    it('agrees with hand-computed HSV corners', () => {
        expect(hsvToInt(0, 1, 1)).toBe(0xff0000);
        expect(hsvToInt(1 / 3, 1, 1)).toBe(0x00ff00);
        expect(hsvToInt(2 / 3, 1, 1)).toBe(0x0000ff);
        expect(hsvToInt(0, 0, 1)).toBe(0xffffff);
        expect(hsvToInt(0.5, 1, 0)).toBe(0x000000);
        // Wraps rather than clamping, for both a negative hue and one past 1.
        expect(hsvToInt(-1 / 3, 1, 1)).toBe(hsvToInt(2 / 3, 1, 1));
        expect(hsvToInt(1 + 1 / 3, 1, 1)).toBe(hsvToInt(1 / 3, 1, 1));
    });

    it('never divides by zero on a degenerate size', () => {
        expect(hueRing(0, 1, 1)).toHaveLength(1);
    });
});

/**
 * WCAG 2.3.1. The floor is the largest changing surface in the game, so the
 * three-flashes rule is asserted rather than asserted-by-comment: inside the
 * third of a second the rule measures, the ring must not have turned far
 * enough to be a flash.
 */
describe('floorRingStep', () => {
    const def = {
        cols: 12,
        rows: 5,
        backY: 700,
        frontY: 1000,
        backSpan: 0.6,
        frontSpan: 1,
        gapPx: 6,
        alpha: 0.34,
        reducedAlpha: 0.22,
        cyclePeriodMs: 8000,
        tileHueStep: 0.06,
        ringSize: 64,
        saturation: 0.85,
        value: 0.92,
    } satisfies ClubFloorDef;

    it('walks the ring once per cycle and wraps', () => {
        expect(floorRingStep(def, 0, false)).toBe(0);
        expect(floorRingStep(def, def.cyclePeriodMs / 2, false)).toBe(def.ringSize / 2);
        expect(floorRingStep(def, def.cyclePeriodMs, false)).toBe(0);
        expect(floorRingStep(def, def.cyclePeriodMs * 3.25, false)).toBe(def.ringSize / 4);
    });

    it('stays inside the ring for any elapsed time', () => {
        for (const ms of [0, 37, 7999, 123_456, 9_999_999]) {
            const step = floorRingStep(def, ms, false);
            expect(step).toBeGreaterThanOrEqual(0);
            expect(step).toBeLessThan(def.ringSize);
        }
    });

    it('turns slowly enough that it cannot flash (2.3.1)', () => {
        // Three flashes a second is the limit; the rule's window is 1/3 s.
        const stepsPerThirdSecond =
            floorRingStep(def, 1000 / 3, false) - floorRingStep(def, 0, false);
        expect(stepsPerThirdSecond).toBeLessThanOrEqual(4);
        // Four of 64 steps is at most a 6% turn of the hue wheel per window.
        expect(stepsPerThirdSecond / def.ringSize).toBeLessThan(0.1);
    });

    it('parks — does not go dark — under the reduced-motion opt-out', () => {
        for (const ms of [0, 1000, 4000, 60_000]) {
            expect(floorRingStep(def, ms, true)).toBe(0);
        }
    });

    it('colours a tile by its own offset plus the ring step', () => {
        const ring = hueRing(8, 1, 1);
        const tile = { x: 0, y: 0, width: 1, height: 1, hueOffset: 0.25 };
        expect(floorTileColour(ring, tile, 0)).toBe(ring[2]);
        expect(floorTileColour(ring, tile, 6)).toBe(ring[0]);
        expect(floorTileColour([], tile, 0)).toBe(0xffffff);
    });
});

describe('beatPulse', () => {
    const pulse = { beatMs: 720, offsetMs: 0, amplitude: 0.09 };

    it('peaks on the beat and has decayed by the next one', () => {
        expect(beatPulse(0, pulse)).toBeCloseTo(1, 6);
        expect(beatPulse(720, pulse)).toBeCloseTo(1, 6);
        expect(beatPulse(360, pulse)).toBeLessThan(0.2);
        expect(beatPulse(700, pulse)).toBeLessThan(0.001);
    });

    it('is bounded 0..1 everywhere, including before the offset', () => {
        for (const ms of [-5000, -1, 0, 123, 719, 100_000]) {
            const value = beatPulse(ms, pulse);
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThanOrEqual(1);
        }
    });

    it('honours the chart offset', () => {
        expect(beatPulse(CLUB_PULSE.offsetMs, { ...pulse, offsetMs: CLUB_PULSE.offsetMs })).toBeCloseTo(1, 6);
    });

    it("is the shipped chart's own grid, so the room is on the kick", () => {
        // CLUB_PULSE is a copy of what `scripts/rhythm-chart/build_chart.py`
        // measured; a regenerated chart that moves the grid has to move it too.
        const beatMs = 60_000 / STADIUM_RAVE.timing.bpm;
        expect(CLUB_PULSE.beatMs).toBeCloseTo(beatMs, 3);
        expect(CLUB_PULSE.offsetMs).toBeCloseTo(STADIUM_RAVE.timing.offsetMs, 3);
        // ...and it stays on the chart for the whole song: the swell peaks
        // on the beat nearest the LAST note, not just the first.
        const onBeat = STADIUM_RAVE.difficulties.normal.notes.filter(note => {
            const beats = ((note[0] as number) - STADIUM_RAVE.timing.offsetMs) / beatMs;
            return Math.abs(beats - Math.round(beats)) < 0.01;
        });
        const lastBeatMs = onBeat[onBeat.length - 1]![0] as number;
        expect(beatPulse(lastBeatMs)).toBeGreaterThan(0.99);
    });

    it('cannot flash: the room swells under three times a second (2.3.1)', () => {
        // One swell per beat. 479.9 ms is 2.08 Hz, under the 3-per-second
        // ceiling, and the amplitude it scales is a few percent of alpha.
        expect(1000 / CLUB_PULSE.beatMs).toBeLessThan(3);
        expect(CLUB_PULSE.amplitude).toBeLessThan(0.15);
    });

    it('never divides by zero on a degenerate beat', () => {
        expect(Number.isFinite(beatPulse(5, { ...pulse, beatMs: 0 }))).toBe(true);
    });
});

describe('stoolSpots', () => {
    const bar = { x: 1460, width: 420, y: 690, height: 92 };

    it('places the stools asked for, left to right, in front of the counter', () => {
        const spots = stoolSpots(bar, 3, 118, 78);
        expect(spots).toHaveLength(3);
        expect(spots[0]!.x).toBeLessThan(spots[1]!.x);
        expect(spots[1]!.x).toBeLessThan(spots[2]!.x);
        for (const spot of spots) expect(spot.y).toBeGreaterThan(bar.y + bar.height);
    });

    it('never marches a stool past the end of the bar', () => {
        for (const spot of stoolSpots(bar, 12, 118, 78)) {
            expect(spot.x).toBeGreaterThanOrEqual(bar.x);
            expect(spot.x).toBeLessThanOrEqual(bar.x + bar.width);
        }
    });

    it('is empty for no stools', () => {
        expect(stoolSpots(bar, 0, 118, 78)).toEqual([]);
    });

    it('seats every barfly the cast declares', () => {
        expect(CLUB_BAR.stools).toBeGreaterThanOrEqual(CLUB_CAST.barflies.length);
    });
});

describe('the club cast', () => {
    it('fills the room with no species twice (owner 2026-10-21: "too many duplicate sprites")', () => {
        const bodies = [
            CLUB_CAST.star,
            CLUB_CAST.dj,
            CLUB_CAST.barkeep,
            ...CLUB_CAST.crowd,
            ...CLUB_CAST.barflies,
        ];
        expect(bodies.length).toBeGreaterThanOrEqual(14);
        const species = new Set(bodies.map(member => member.dexNo));
        expect(species.size).toBe(bodies.length);
        expect(new Set(bodies.map(member => member.name)).size).toBe(bodies.length);
    });

    it('asks for four-digit dex ids, which is what the loader pads to', () => {
        for (const member of [CLUB_CAST.star, CLUB_CAST.dj, CLUB_CAST.barkeep, ...CLUB_CAST.crowd, ...CLUB_CAST.barflies]) {
            expect(member.dexNo).toMatch(/^\d{4}$/);
            expect(member.name.length).toBeGreaterThan(0);
        }
    });

    it('never loads a FULL sheet — the animation sets stay narrow', () => {
        expect(CLUB_DANCER_ANIMATIONS.length).toBeLessThanOrEqual(5);
        expect(CLUB_SITTER_ANIMATIONS.length).toBeLessThanOrEqual(3);
        // The dance chain's every step has to be loadable, or the degrade
        // lands on an animation nobody asked the manager for.
        for (const name of ['Dance', 'Twirl', 'Rotate', 'Idle']) {
            expect(CLUB_DANCER_ANIMATIONS).toContain(name);
        }
    });
});

describe('the bar sells a real item', () => {
    it('names something the registry actually has', () => {
        const item = getItemDef(CLUB_BAR.itemId);
        expect(item, `${CLUB_BAR.itemId} is not in the item registry`).toBeDefined();
        expect(item!.category).toBe('drink');
    });

    it('charges at least what the item is worth, and never mints money', () => {
        const item = getItemDef(CLUB_BAR.itemId)!;
        expect(CLUB_BAR.price).toBeGreaterThanOrEqual(item.sellPrice);
    });

    it('is bar-exclusive — Kecleon never stocks it and no floor drops it', () => {
        const item = getItemDef(CLUB_BAR.itemId)!;
        expect(item.shopWeight).toBe(0);
        expect(item.floorLoot).toBeFalsy();
    });
});

// ────────────────────────────────────────── walking in the room (2026-09-20)

/** The smallest thing `sortClubActor` will accept, with a recording setter. */
function fakeBody(y: number): {
    y: number;
    depth: number;
    setDepth(depth: number): unknown;
    writes: number;
} {
    return {
        y,
        depth: 0,
        writes: 0,
        setDepth(depth: number) {
            this.depth = depth;
            this.writes++;
            return this;
        },
    };
}

describe('clubFeetY', () => {
    it('is the districts constant, scaled to this room', () => {
        // A district draws at scale 1 under a camera zoomed to 3; this room
        // is a painting at zoom 1 and draws at scale 3, so the same body is
        // three times as many WORLD pixels tall.
        expect(clubFeetY(700, 1)).toBe(700 + WALKER_FEET_DY);
        expect(clubFeetY(700, 3)).toBe(700 + WALKER_FEET_DY * 3);
    });
});

describe('sortClubActor', () => {
    it('puts a body further down the floor IN FRONT of one further up', () => {
        const behind = fakeBody(790); // the crowd's back row
        const infront = fakeBody(905); // the crowd's front row
        expect(sortClubActor(infront, undefined, 3)).toBeGreaterThan(
            sortClubActor(behind, undefined, 3),
        );
    });

    it('sorts the WALKER against a dancer from both sides of it', () => {
        const dancer = fakeBody(905);
        const dancerDepth = sortClubActor(dancer, undefined, 3);
        const above = fakeBody(905 - 40);
        const below = fakeBody(905 + 40);
        expect(sortClubActor(above, undefined, 3)).toBeLessThan(dancerDepth);
        expect(sortClubActor(below, undefined, 3)).toBeGreaterThan(dancerDepth);
    });

    it('keeps the whole floor inside the actor band, clear of the overheads', () => {
        // Anywhere a body can stand: the star on her plinth at the top, the
        // walker at the very front of the floor at the bottom.
        for (const y of [CLUB_FLOOR.backY - 150, CLUB_WALK.minY, CLUB_WALK.maxY]) {
            const depth = sortClubActor(fakeBody(y), undefined, CLUB_WALK.scale);
            expect(depth).toBeGreaterThan(DEPTHS.actor - 1);
            expect(depth).toBeLessThan(DEPTHS.actor + 1);
        }
    });

    it('drops the shadow exactly one notch under its own body', () => {
        const sprite = fakeBody(900);
        const shadow = fakeBody(900);
        const depth = sortClubActor(sprite, shadow, 3);
        expect(shadow.depth).toBeCloseTo(depth - SHADOW_GAP, 9);
    });

    it('writes nothing when the row has not changed — it runs every frame', () => {
        const sprite = fakeBody(900);
        const shadow = fakeBody(900);
        sortClubActor(sprite, shadow, 3);
        const writes = sprite.writes + shadow.writes;
        sortClubActor(sprite, shadow, 3);
        sortClubActor(sprite, shadow, 3);
        expect(sprite.writes + shadow.writes).toBe(writes);
    });
});

describe('clubWalkBounds', () => {
    const bounds = clubWalkBounds(CLUB_WALK, CLUB_WALK.scale);

    it('lets the SPRITE reach every edge of the box it was given', () => {
        const half = (WALKER_FEET_DY / 2) * CLUB_WALK.scale;
        expect(bounds.x + half).toBe(CLUB_WALK.minX);
        expect(bounds.x + bounds.width - half).toBe(CLUB_WALK.maxX);
        expect(bounds.y).toBe(CLUB_WALK.minY);
        expect(bounds.y + bounds.height - WALKER_FEET_DY * CLUB_WALK.scale).toBe(CLUB_WALK.maxY);
    });

    it('keeps the walker on the dance floor, never on the back wall', () => {
        // Every edge of the floor the tiles are painted on.
        expect(CLUB_WALK.minY).toBeGreaterThan(CLUB_FLOOR.backY);
        expect(clubFeetY(CLUB_WALK.maxY, CLUB_WALK.scale)).toBeLessThanOrEqual(CLUB_FLOOR.frontY + 8);
    });

    it('excludes the DJ booth and the star plinth WITHOUT needing a collider', () => {
        // Both end above the box's top edge; that is why the room owns one
        // collider (the bar counter) and not four.
        const BOOTH_BOTTOM_Y = 660;
        const PLINTH_BOTTOM_Y = 710;
        expect(CLUB_WALK.minY).toBeGreaterThan(BOOTH_BOTTOM_Y);
        expect(CLUB_WALK.minY).toBeGreaterThan(PLINTH_BOTTOM_Y);
    });

    it('DOES need the bar counter, because it hangs into the walkable band', () => {
        expect(CLUB_BAR.y + CLUB_BAR.height).toBeGreaterThan(CLUB_WALK.minY);
    });

    it('spawns the player inside its own box, on the floor', () => {
        expect(CLUB_WALK.spawnX).toBeGreaterThanOrEqual(CLUB_WALK.minX);
        expect(CLUB_WALK.spawnX).toBeLessThanOrEqual(CLUB_WALK.maxX);
        expect(CLUB_WALK.spawnY).toBeGreaterThanOrEqual(CLUB_WALK.minY);
        expect(CLUB_WALK.spawnY).toBeLessThanOrEqual(CLUB_WALK.maxY);
    });

    it('spawns clear of every walk-up target, so nothing fires on arrival', () => {
        const radius = WALK_UP_RADIUS_PX * CLUB_WALK.scale;
        const targets = [
            { id: 'dance', x: 820, y: 720 },
            { id: 'bar', x: CLUB_BAR.x + CLUB_BAR.width / 2, y: CLUB_BAR.y + CLUB_BAR.height + 18 },
            { id: 'leave', x: 210, y: 1000 },
        ];
        for (const target of targets) {
            const distance = Math.hypot(target.x - CLUB_WALK.spawnX, target.y - CLUB_WALK.spawnY);
            expect(distance, `spawned on top of ${target.id}`).toBeGreaterThan(radius);
        }
    });
});

describe('approachZoom (hold-to-zoom, owner 2026-09-20)', () => {
    const { max, rateHz, epsilon } = CLUB_ZOOM;

    /** Run the approach for `ms` at `fps`, and say where it got to. */
    function run(from: number, target: number, ms: number, fps: number): number {
        const frame = 1000 / fps;
        let zoom = from;
        for (let t = 0; t < ms; t += frame) zoom = approachZoom(zoom, target, frame, rateHz, epsilon);
        return zoom;
    }

    it('is fast enough to complete a tap inside one beat', () => {
        // Stadium Rave's beat is 480 ms (CLUB_PULSE); a tap has to get most
        // of the way IN and most of the way back OUT inside one of them.
        const halfBeat = CLUB_PULSE.beatMs / 2;
        const zoomedIn = run(1, max, halfBeat, 60);
        expect(zoomedIn).toBeGreaterThan(1 + (max - 1) * 0.9);
        // Back to *visually* normal, not to machine-exact: `epsilon` lands the
        // last 0.002 to let the caller park, and reaching it from 1.6 takes
        // ~410 ms. The half-beat gets it 95% of the way home (it measures
        // 97%: ~0.018 of zoom, ~35 px of a 1920-wide room, still closing) —
        // see `run(…, 2000)` below for the exact landing.
        const backOut = run(zoomedIn, 1, halfBeat, 60);
        expect(backOut - 1).toBeLessThan((max - 1) * 0.05);
    });

    it('takes the same wall-clock time at 12 fps as at 60', () => {
        // This room measures ~12 fps under a software rasteriser. A zoom that
        // was five times slower there would be a different feature.
        const slow = run(1, max, 200, 12);
        const fast = run(1, max, 200, 60);
        expect(Math.abs(slow - fast)).toBeLessThan(0.05);
    });

    it('reverses instantly from wherever it got to — no tween to unwind', () => {
        const midway = run(1, max, 60, 60);
        expect(midway).toBeGreaterThan(1);
        expect(midway).toBeLessThan(max);
        // One frame of release already moves back towards 1.
        const releasing = approachZoom(midway, 1, 1000 / 60, rateHz, epsilon);
        expect(releasing).toBeLessThan(midway);
    });

    it('cannot be driven into a backlog by spamming it on the beat', () => {
        // Four taps a second for two seconds. The property that matters is
        // that nothing ACCUMULATES: a tween-per-press would either queue (so
        // the camera keeps moving long after the last release) or stack (so
        // it runs past `max`). An approach does neither — every frame is a
        // fresh step towards whatever the target is right now.
        let zoom = 1;
        for (let tap = 0; tap < 8; tap++) {
            zoom = run(zoom, max, 120, 60);
            zoom = run(zoom, 1, 130, 60);
            expect(zoom).toBeGreaterThanOrEqual(1);
            expect(zoom).toBeLessThanOrEqual(max);
        }
        // And the release after the last tap parks exactly, in the same time
        // one from a standing zoom would take — there is no queue behind it.
        expect(run(zoom, 1, 600, 60)).toBe(1);
    });

    it('lands exactly on the target so the caller can park', () => {
        expect(run(1, max, 2000, 60)).toBe(max);
        expect(run(max, 1, 2000, 60)).toBe(1);
    });

    it('does nothing on a zero or negative frame', () => {
        expect(approachZoom(1.3, max, 0, rateHz, epsilon)).toBe(1.3);
        expect(approachZoom(1.3, max, -16, rateHz, epsilon)).toBe(1.3);
    });

    it('never overshoots, at any frame length', () => {
        for (const frameMs of [4, 16, 33, 100, 500, 5000]) {
            const inward = approachZoom(1, max, frameMs, rateHz, epsilon);
            expect(inward).toBeGreaterThanOrEqual(1);
            expect(inward).toBeLessThanOrEqual(max);
            const outward = approachZoom(max, 1, frameMs, rateHz, epsilon);
            expect(outward).toBeGreaterThanOrEqual(1);
            expect(outward).toBeLessThanOrEqual(max);
        }
    });

    it('keeps the zoomed view smaller than the room it is bounded to', () => {
        // The camera is bounded to the 1920x1080 painting, so any zoom above
        // 1 shows strictly less of it — which is what makes the clamp able to
        // keep the view inside the room at all.
        expect(CLUB_ZOOM.max).toBeGreaterThan(1);
        expect(1920 / CLUB_ZOOM.max).toBeLessThan(1920);
    });
});

describe('resolveClubVisit', () => {
    it('leaves for whatever opened the room, and falls back to the square out loud', () => {
        expect(resolveClubVisit({ from: Scenes.DistrictNorth })).toEqual({
            returnTo: Scenes.DistrictNorth,
            chartId: DEFAULT_CHART_ID,
            missingFrom: false,
        });
        // The reused scene's trap: a visit that names no door must not
        // inherit the last visit's. The fallback is explicit, and flagged.
        expect(resolveClubVisit({})).toEqual({
            returnTo: Scenes.HubWorld,
            chartId: DEFAULT_CHART_ID,
            missingFrom: true,
        });
        expect(resolveClubVisit(undefined).missingFrom).toBe(true);
        expect(resolveClubVisit({ from: Scenes.HubWorld, chartId: 'x' }).chartId).toBe('x');
    });
});

describe("the Dream Bar's Psyduck (owner 2026-10-21: cultivation quotes)", () => {
    const lookup = (pack: unknown, key: string): unknown =>
        key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);

    it('says one of sixteen sayings, each in all three packs and none twice', () => {
        expect(CLUB_BARFLY_TALK.lines.length).toBe(16);
        expect(new Set(CLUB_BARFLY_TALK.lines).size).toBe(CLUB_BARFLY_TALK.lines.length);
        for (const pack of [EN, ES, JA]) {
            const said = CLUB_BARFLY_TALK.lines.map(key => lookup(pack, key));
            for (const [index, line] of said.entries()) {
                expect(typeof line, CLUB_BARFLY_TALK.lines[index]).toBe('string');
            }
            expect(new Set(said).size).toBe(said.length);
        }
        expect(CLUB_CAST.barflies[CLUB_BARFLY_TALK.seat]?.name).toBe('Psyduck');
    });

    // Owner, same day: "shouldn't sound so drunk/say Psy ... a more stern silly
    // gentleman ... Just saying Playing the pig to eat the tiger without much
    // extra fluff is fine".
    it('questions the player like a stern old gentleman: no "Psy", no trailing-off, no morals, short, opening on the pig and the tiger', () => {
        expect(lookup(EN, CLUB_BARFLY_TALK.lines[0] ?? '')).toBe('What do you know about playing the pig to eat the tiger?');
        expect(lookup(EN, CLUB_BARFLY_TALK.lines[1] ?? '')).toBe('Do you know the difference between heaven and earth?');
        expect(CLUB_BARFLY_TALK.emotion).not.toBe('Dizzy');
        for (const pack of [EN, ES, JA]) {
            for (const key of CLUB_BARFLY_TALK.lines) {
                const line = lookup(pack, key) as string;
                expect(line, key).not.toMatch(/psy|コダ|\.\.\.|…|hiccup|head hurts/i);
                expect(line.length, key).toBeLessThanOrEqual(80);
                // Owner, on the PR: question the player, let them judge. Every
                // line ends on a question, never a moral or an instruction.
                expect(line, key).toMatch(/[?？]$/);
                expect(line, key).not.toMatch(/\b(do not|don't|remember that|observe)\b/i);
            }
        }
    });

    it('never repeats the line he said last', () => {
        const count = CLUB_BARFLY_TALK.lines.length;
        for (let previous = -1; previous < count; previous++) {
            const seen = new Set<number>();
            for (let i = 0; i <= 200; i++) {
                const next = pickBarflyLine(count, previous, i / 200);
                expect(next).toBeGreaterThanOrEqual(0);
                expect(next).toBeLessThan(count);
                expect(next).not.toBe(previous);
                seen.add(next);
            }
            // …and every other line is still reachable.
            expect(seen.size).toBe(previous < 0 ? count : count - 1);
        }
        expect(pickBarflyLine(0, -1, 0.5)).toBe(-1);
        expect(pickBarflyLine(1, 0, 0.5)).toBe(0);
        expect(pickBarflyLine(2, 0, 0.99)).toBe(1);
        expect(pickBarflyLine(2, 1, 0)).toBe(0);
    });
});

describe('the controls card (owner 2026-10-21: "way too small", then "takes up a lot of the dance floor")', () => {
    it('asks for at least 14 CSS px on any screen (16+ on desktop), scaled by the player text size', () => {
        expect(CLUB_CONTROLS_CARD.minCssPx).toBeGreaterThanOrEqual(14);
        // Bigger than the 18 world px the three bare lines were.
        expect(CLUB_CONTROLS_CARD.sizeWorldPx).toBeGreaterThan(18);
    });

    it('sits in the top-left corner, above the floor band and clear of the DJ', () => {
        expect(CLUB_CONTROLS_CARD.left).toBeLessThan(100);
        expect(CLUB_CONTROLS_CARD.top).toBeLessThan(120);
        // Two lines at the requested size plus padding end well above the
        // walkable floor's top edge.
        const bottom = CLUB_CONTROLS_CARD.top + 2 * CLUB_CONTROLS_CARD.sizeWorldPx * 1.6 + 4 * CLUB_CONTROLS_CARD.padY;
        expect(bottom).toBeLessThan(CLUB_WALK.minY);
    });
});
