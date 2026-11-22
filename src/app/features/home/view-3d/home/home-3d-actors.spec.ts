import { describe, expect, it } from 'vitest';
import type { Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { DIRECTION_OFFSETS, DIR_ORDER } from '../../../../shared/lib/grid/grid-util';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { BALANCE } from '../../../../shared/config/balance.config';
import { home3dActorInsideWalls, home3dActors } from './home-3d-actors';
import { home3dShell } from './home-3d-layout';

export function actorFrame(): Home3dRoomFrame {
    const actor = { species: 'Pikachu', variant: { shiny: true }, x: CELL_PX, y: CELL_PX * 2, dir: 'down' as const, moving: false };
    return { roomId: 'main', leader: { ...actor, running: false, sitting: false }, ghosts: [{ ...actor, id: 'same' }], residents: [{ ...actor, id: 'same', moving: true }], prompt: null };
}

describe('home3dActors', () => {
    it('plays the running leader\'s Walk at the run\'s speed, and a walking leader, a ghost and a resident at 1 (doc 77 §6)', () => {
        const frame = actorFrame();
        const moving = { ...frame.leader, moving: true };
        const run = home3dActors({ w: 8, h: 6 }, { ...frame, leader: { ...moving, running: true }, ghosts: [{ ...frame.ghosts[0], moving: true }] });
        expect(run.map(actor => [actor.animation, actor.speed])).toEqual([['Walk', BALANCE.walkerRunLegsTimeScale], ['Walk', 1], ['Walk', 1]]);
        const walk = home3dActors({ w: 8, h: 6 }, { ...frame, leader: moving });
        expect([walk[0].animation, walk[0].speed]).toEqual(['Walk', 1]);
    });

    it('holds a seated leader on Idle facing down, and marks it seated (doc 77 §6)', () => {
        const frame = actorFrame();
        const [leader, ghost] = home3dActors({ w: 8, h: 6 }, { ...frame, leader: { ...frame.leader, dir: 'up-right', sitting: true } });
        expect(leader).toMatchObject({ animation: 'Idle', dir: 'down', facing: { x: 0, z: 1 }, speed: 1, seated: true });
        expect(ghost.seated).toBe(false);
    });

    it('maps feet, roles, coats and collision-free ids for all actor kinds', () => {
        const actors = home3dActors({ w: 8, h: 6 }, actorFrame());
        expect(actors.map(actor => actor.id)).toEqual(['leader', 'peer:same', 'roster:same']);
        expect(actors.map(actor => actor.animations)).toEqual([HUB_PLAYER_ANIMATIONS, HUB_PLAYER_ANIMATIONS, HUB_NPC_ANIMATIONS]);
        expect(actors.map(actor => actor.animation)).toEqual(['Idle', 'Idle', 'Walk']);
        for (const actor of actors) {
            expect(actor.anchor).toEqual({ x: -3 * HOME_3D.cellWorld, z: -HOME_3D.cellWorld });
            expect(actor.variant).toEqual({ shiny: true });
        }
        expect(home3dActors({ w: 8, h: 6 }, null)).toEqual([]);
    });

    it("plays what each 2D body plays beyond its walk and rest: a resident's mood idle, an emote on the walker (gaps 5, 12)", () => {
        const frame = actorFrame();
        const actors = home3dActors({ w: 8, h: 6 }, {
            ...frame,
            leader: { ...frame.leader, anim: 'Dance' },
            residents: [{ ...frame.residents[0], anim: 'Sleep' }],
        });
        expect(actors.map(actor => actor.animation)).toEqual(['Dance', 'Idle', 'Sleep']);
    });

    it('maps every facing through the canonical direction table and retains fractional positions', () => {
        for (const dir of DIR_ORDER) {
            const frame = actorFrame();
            const actor = home3dActors({ w: 8, h: 6 }, { ...frame, leader: { ...frame.leader, dir, x: CELL_PX * 4.25 } })[0];
            expect(actor.facing).toEqual({ x: DIRECTION_OFFSETS[dir].x, z: DIRECTION_OFFSETS[dir].y });
            expect(actor.anchor.x).toBe(HOME_3D.cellWorld / 4);
        }
    });
});

describe('home3dActorInsideWalls (owner playtest 2026-11-21: "always keep them within the walls")', () => {
    // An 8-wide room: its floor is 4 world units across, its side walls' faces at x = -2 and 2.
    const room = home3dShell({ id: 'main', w: 8, h: 6 });
    const yard = home3dShell({ id: 'yard', w: 8, h: 6 });
    const wallL = room.floor.x - room.floor.w / 2;
    const wallR = room.floor.x + room.floor.w / 2;
    const gap = HOME_3D.wallClearance;
    // The 2D body's half (8 px) from the wall: as near as the room's physics lets the feet go.
    const edge = 8 * (HOME_3D.cellWorld / CELL_PX);
    // A Pichu, a medium body and the largest sprite a player can lead, world units either side of the feet.
    const BODIES = [{ left: 0.3, right: 0.28 }, { left: 0.7, right: 0.6 }, { left: 1.5, right: 1.4 }];

    it('leaves a body that already fits where its feet are', () => {
        expect(home3dActorInsideWalls(0, BODIES[1], room)).toBe(0);
        expect(home3dActorInsideWalls(wallL + 1, BODIES[0], room)).toBe(wallL + 1);
    });

    it('moves a body on the edge column in until all of it is inside the wall, for every size', () => {
        for (const reach of BODIES) {
            const left = home3dActorInsideWalls(wallL + edge, reach, room);
            const right = home3dActorInsideWalls(wallR - edge, reach, room);
            expect(left - reach.left).toBeCloseTo(Math.max(wallL + gap, wallL + edge - reach.left), 9);
            expect(left - reach.left).toBeGreaterThanOrEqual(wallL);
            expect(right + reach.right).toBeLessThanOrEqual(wallR);
        }
    });

    it('stands a body wider than the room in its middle, and leaves the yard (no walls) alone', () => {
        expect(home3dActorInsideWalls(wallL, { left: 3, right: 3 }, room)).toBeCloseTo(room.floor.x, 9);
        expect(home3dActorInsideWalls(wallL, BODIES[2], yard)).toBe(wallL);
    });
});
