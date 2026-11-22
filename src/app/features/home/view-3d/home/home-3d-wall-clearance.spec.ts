import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import FRAMES from '../../../../../testing/fixtures/sprite-frame-sizes.json';
import { frameRows, type FrameSize, type SpriteFrameSizes } from '../../../../../testing/sprite-frames';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { orbitPosition } from '../../../../shared/lib/three/orbit-placement';
import { PMD_BILLBOARD_SET_FRONT, PmdBillboard, type BillboardView } from '../../../../shared/lib/three/pmd-billboard';
import type { PmdAnimationSheet, PmdSpriteSheet } from '../../../../shared/lib/three/pmd-sprite-sheets';
import type { Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import { ROOM_ORIGIN, roomWalkBounds } from '../../scenes/room-map';
import { home3dActorInsideWalls, home3dActors, home3dRoomBodyWidth, home3dScaleWithin, home3dUpdateWithin } from './home-3d-actors';
import { home3dShell } from './home-3d-layout';

/**
 * The walker in the 3D room against its walls, per house tier, with the
 * roster's real frames (owner playtest 2026-11-21: "when i walk my pokemon
 * to the top edge of my indoor house, i clip through the wall, or part of
 * my sprite does … regardless of pokemon size").
 *
 * The browser twin is `e2e/tests/walker-wall-clearance.spec.ts`'s room test,
 * which leans the starter on the walls on the real CDN. This one asks the
 * question the browser cannot afford: every room of every tier
 * (`BALANCE.homeRoomsByTier`), the 2D walk bounds' extreme feet
 * (`roomWalkBounds`, the 16 px feet box), the smallest, the widest walking
 * and the widest frame of any animation in the roster
 * (`sprite-frame-sizes.json`, read as whole frames: an upper bound on the
 * opaque texels the room measures), at the room's own stage camera
 * (`HOME_3D_STAGE`) from its nearest zoom to its farthest, on three buffers.
 * Each is drawn the way `Home3dScene.drawActor` draws it, and judged the way
 * `e2e/helpers/wall-clearance.ts` judges the probe.
 */

const sizes = FRAMES as SpriteFrameSizes;
const rows = frameRows(sizes);
const widest = (pick: (frames: (typeof rows)[number][1]) => FrameSize) =>
    rows.reduce((best, row) => (pick(row[1])[0] > pick(best[1])[0] ? row : best));
const narrowest = rows.reduce((best, row) => (row[1].walk[0] < best[1].walk[0] ? row : best));
const walking = widest(frames => (frames.walk[0] >= frames.idle[0] ? frames.walk : frames.idle));
const anyFrame = widest(frames => frames.max);

const BODIES: { readonly name: string; readonly frame: FrameSize }[] = [
    { name: `the narrowest Walk (${narrowest[0]})`, frame: narrowest[1].walk },
    { name: `the widest Walk/Idle (${walking[0]})`, frame: walking[1].walk[0] >= walking[1].idle[0] ? walking[1].walk : walking[1].idle },
    { name: `the widest frame of any animation (${anyFrame[0]})`, frame: anyFrame[1].max },
];

/** The stage camera's zoom range, and the distances where the integer scale rounds UP the most on these buffers. */
const DISTANCES = [HOME_3D_STAGE.minDistance, HOME_3D_STAGE.startDistance, 9, 12.35, 13.2, HOME_3D_STAGE.maxDistance];
/** A small pane, a 1080p desktop and a capped-DPR phone held upright. */
const BUFFERS = [480, 1080, 1688];
/** A float's worth, as the e2e judge allows. */
const TOUCH = 1e-3;

/** One sheet of `frame`'s size, eight rows: its opaque texels unmeasured, so its reach is its whole frame. */
function sheetOf(frame: FrameSize): PmdSpriteSheet {
    const [w, h] = frame;
    const frames = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (let row = 0; row < 8; row++) frames.set(`${row}_0`, { x: 0, y: row * h, w, h });
    const anim: PmdAnimationSheet = {
        name: 'Walk',
        texture: new THREE.Texture(),
        imageSize: { w, h: 8 * h },
        frameSize: { w, h },
        durations: [30],
        frames,
        offsets: [],
        feetTexels: Math.round(h / 4),
    };
    return { dexId: '0000', variantId: '0000', animations: new Map([['Walk', anim]]) };
}

/** The leader's 3D feet for 2D feet at cell-space px (`roomFrame`'s cell space). */
function leaderFeet(room: { w: number; h: number }, x: number, y: number): { x: number; z: number } {
    const frame: Home3dRoomFrame = {
        roomId: 'main',
        leader: { species: 'Pikachu', variant: {}, x, y, dir: 'up', moving: false, running: false, sitting: false },
        ghosts: [],
        residents: [],
        prompt: null,
    };
    return home3dActors(room, frame)[0].anchor;
}

interface Drawn {
    readonly x: number;
    readonly left: number;
    readonly right: number;
    readonly depthZ: number;
    readonly upright: boolean;
    readonly pxPerTexel: number;
}

/**
 * `Home3dScene.drawActor`, a second of frames on: anchor at last frame's x,
 * update, clamp inside the walls, anchor again. The clamp reads the reach at
 * LAST frame's x, and the reach grows a little as the anchor moves away from
 * a close camera, so the first frames after a stop can sit a few hundredths
 * of a world unit off; a resting body (what the e2e probe reads, after
 * `leanInto` has settled) is at the fixed point.
 */
function draw(billboard: PmdBillboard, camera: THREE.PerspectiveCamera, viewportPx: THREE.Vector2, shell: ReturnType<typeof home3dShell>, feet: { x: number; z: number }, capped: boolean): Drawn {
    const width = capped ? home3dRoomBodyWidth(shell) : null;
    const view: BillboardView = {
        camera,
        viewportPx,
        tint: new THREE.Color(1, 1, 1),
        worldPerTexel: HOME_3D.worldPerTexel,
        upright: PMD_BILLBOARD_SET_FRONT,
    };
    let x = feet.x;
    for (let frame = 0; frame < 60; frame++) {
        const anchor = new THREE.Vector3(x, 0, feet.z);
        billboard.setAnchor(anchor);
        home3dUpdateWithin(billboard, 0, view, width, anchor);
        x = home3dActorInsideWalls(feet.x, billboard.drawnHalfWidths(camera), shell);
        billboard.setAnchor(new THREE.Vector3(x, 0, feet.z));
    }
    return { x, ...billboard.reach(camera), pxPerTexel: billboard.pxPerTexel };
}

function stageCamera(shell: ReturnType<typeof home3dShell>, pivotX: number, dist: number): THREE.PerspectiveCamera {
    const camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, 16 / 9, HOME_3D.cameraNear, HOME_3D.cameraFar);
    const pivot = new THREE.Vector3(pivotX, shell.centre.y, shell.centre.z);
    orbitPosition({ az: 0, polar: HOME_3D_STAGE.pitch, dist }, pivot, camera.position);
    camera.lookAt(pivot);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    return camera;
}

const ROOMS = BALANCE.homeRoomsByTier.flatMap((rooms, tier) => rooms.map(([w, h], index) => ({ tier, id: index === 0 ? 'main' : 'back', w, h })));

describe('the walker in the 3D room stays wholly inside its walls, every tier, every size (owner playtest 2026-11-21)', () => {
    /** Where even 1 px a texel was wider than the floor, filled by the room tests above, read by the one after them. */
    const floored: string[] = [];

    it('reads a room for every tier from 1 up, and the tent (tier 0) has none', () => {
        expect(BALANCE.homeRoomsByTier[0]).toEqual([]);
        expect(new Set(ROOMS.map(room => room.tier))).toEqual(new Set([1, 2, 3, 4]));
    });

    for (const room of ROOMS) {
        describe(`tier ${room.tier}, the ${room.id} room (${room.w}×${room.h})`, () => {
            const shell = home3dShell(room);
            const faceL = shell.floor.x - shell.floor.w / 2;
            const faceR = shell.floor.x + shell.floor.w / 2;
            // The 2D walk bounds in cell space: the feet box's top on row 1, its 16 px centred on the feet.
            const walk = roomWalkBounds(room);
            const top = walk.y - ROOM_ORIGIN.y;
            const leftmost = walk.x - ROOM_ORIGIN.x + CELL_PX / 2;
            const rightmost = walk.x - ROOM_ORIGIN.x + walk.width - CELL_PX / 2;

            it('stands the walker\'s feet ON the back wall\'s face at the top of its walk, no nearer', () => {
                expect(leaderFeet(room, (leftmost + rightmost) / 2, top).z).toBeCloseTo(shell.wallZ, 9);
                expect(leaderFeet(room, leftmost, top).x).toBeCloseTo(faceL + HOME_3D.cellWorld / 2, 9);
                expect(leaderFeet(room, rightmost, top).x).toBeCloseTo(faceR - HOME_3D.cellWorld / 2, 9);
            });

            for (const body of BODIES) {
                it(`${body.name}, ${body.frame.join('×')} texels: on the back wall and in either back corner, its depth in front of the wall and all of it between the side walls`, () => {
                    for (const [label, x] of [['back wall', (leftmost + rightmost) / 2], ['back-left corner', leftmost], ['back-right corner', rightmost]] as const) {
                        const feet = leaderFeet(room, x, top);
                        for (const dist of DISTANCES) {
                            for (const buffer of BUFFERS) {
                                for (const pivotX of [shell.centre.x, feet.x]) {
                                    const camera = stageCamera(shell, pivotX, dist);
                                    const billboard = new PmdBillboard(sheetOf(body.frame), { facing: { x: 0, z: -1 } });
                                    const drawn = draw(billboard, camera, new THREE.Vector2(buffer * (16 / 9), buffer), shell, feet, true);
                                    billboard.dispose();
                                    const where = `${label} dist=${dist} buffer=${buffer} pivot=${pivotX.toFixed(2)} scale=${drawn.pxPerTexel}`;
                                    // The back wall: the whole card sorts on the upright plane, in front of the face (its top edge as much as its feet).
                                    expect(drawn.upright, where).toBe(true);
                                    expect(drawn.depthZ, where).toBeGreaterThan(shell.wallZ);
                                    // The side walls: its widest texels inside both faces…
                                    expect(drawn.pxPerTexel, where).toBeGreaterThanOrEqual(1);
                                    if (drawn.pxPerTexel === 1 && drawn.left + drawn.right > shell.floor.w) {
                                        // …unless even 1 px a texel is wider than the floor (the floor of the
                                        // integer scale, D7): then it stands in the middle, as little in
                                        // either wall as can be drawn.
                                        floored.push(`tier ${room.tier} ${room.id} w=${room.w}: ${body.frame.join('×')} ${where}`);
                                        expect(drawn.x, where).toBeCloseTo(shell.floor.x, 6);
                                        continue;
                                    }
                                    expect(drawn.x - drawn.left, where).toBeGreaterThanOrEqual(faceL - TOUCH);
                                    expect(drawn.x + drawn.right, where).toBeLessThanOrEqual(faceR + TOUCH);
                                }
                            }
                        }
                    }
                });
            }
        });
    }

    it('reaches the 1 px a texel floor only with a whole attack frame, in the 8-wide rooms, on the small pane zoomed all the way out', () => {
        // Whole frames over-state a body (the room measures its opaque texels): 0384's widest frame is 176 texels with its padding.
        for (const line of floored) {
            expect(line).toMatch(new RegExp(`^tier \\d (main|back) w=8: ${BODIES[2].frame.join('×')} .* buffer=480 `));
            expect(line).toMatch(new RegExp(`dist=(${HOME_3D_STAGE.maxDistance}|13\\.2|12\\.35)`));
        }
    });

    it('without the width cap, the widest frame reaches into the cabin\'s walls: the cap is what holds it', () => {
        const room = ROOMS.find(candidate => candidate.tier === 1)!;
        const shell = home3dShell(room);
        const faceL = shell.floor.x - shell.floor.w / 2;
        const faceR = shell.floor.x + shell.floor.w / 2;
        let through = 0;
        for (const dist of DISTANCES) {
            for (const buffer of BUFFERS) {
                const camera = stageCamera(shell, shell.centre.x, dist);
                const billboard = new PmdBillboard(sheetOf(BODIES[2].frame), { facing: { x: 0, z: -1 } });
                const drawn = draw(billboard, camera, new THREE.Vector2(buffer * (16 / 9), buffer), shell, { x: shell.centre.x, z: shell.wallZ }, false);
                billboard.dispose();
                if (drawn.x - drawn.left < faceL - TOUCH || drawn.x + drawn.right > faceR + TOUCH) through++;
            }
        }
        expect(through).toBeGreaterThan(0);
    });
});

describe('home3dScaleWithin (the whole scale a body may be drawn at to fit the floor)', () => {
    it('keeps a scale that fits or has no cap, and steps down whole scales until it fits, never below 1', () => {
        // 1 world a scale step: 3 world across at scale 3.
        expect(home3dScaleWithin(3, 3, null)).toBe(3);
        expect(home3dScaleWithin(3, 3, 3)).toBe(3);
        expect(home3dScaleWithin(3, 3, 2.5)).toBe(2);
        expect(home3dScaleWithin(3, 3, 1.9)).toBe(1);
        expect(home3dScaleWithin(3, 3, 0.4)).toBe(1);
    });

    it('draws the billboard at exactly that scale, pixel-exact, and lets it be when it fits', () => {
        const shell = home3dShell({ id: 'main', w: 8, h: 6 });
        const camera = stageCamera(shell, 0, HOME_3D_STAGE.startDistance);
        const viewportPx = new THREE.Vector2(1920, 1080);
        const anchor = new THREE.Vector3(0, 0, shell.wallZ);
        const billboard = new PmdBillboard(sheetOf([64, 64]), { facing: { x: 0, z: -1 } });
        billboard.setAnchor(anchor);
        const view: BillboardView = { camera, viewportPx, tint: new THREE.Color(1, 1, 1), worldPerTexel: HOME_3D.worldPerTexel };
        home3dUpdateWithin(billboard, 0, view, null, anchor);
        const free = billboard.pxPerTexel;
        const reach = billboard.drawnHalfWidths(camera);
        const across = reach.left + reach.right;
        expect(free).toBeGreaterThan(2);
        home3dUpdateWithin(billboard, 0, view, across + 1e-6, anchor);
        expect(billboard.pxPerTexel).toBe(free);
        home3dUpdateWithin(billboard, 0, view, across - 1e-6, anchor);
        expect(billboard.pxPerTexel).toBe(free - 1);
        const smaller = billboard.drawnHalfWidths(camera);
        expect(smaller.left + smaller.right).toBeCloseTo((across * (free - 1)) / free, 9);
        home3dUpdateWithin(billboard, 0, view, across / free / 2, anchor);
        expect(billboard.pxPerTexel).toBe(1);
        billboard.dispose();
    });
});
