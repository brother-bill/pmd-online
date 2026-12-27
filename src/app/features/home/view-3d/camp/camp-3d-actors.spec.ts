import { describe, expect, it } from 'vitest';

import type { PlotFrame } from '../../services/camp-3d-walk.service';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CUTSCENE_WALK_ANIMATIONS, HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { campTestField, RAMP_BASE, RAMP_STEP } from '../../../../../testing/camp-3d-field';
import { BALANCE } from '../../../../shared/config/balance.config';
import { STAGE_SET_MIN_CINEMATIC_PITCH, StageSetCamera } from '../../../../shared/lib/three/stage-set-camera';
import { camp3dActors, camp3dCinematic } from './camp-3d-actors';

/**
 * The camp's bodies on its ground (ticket #3303): the plot's frame in
 * plot-world px, laid on the heightfield, keyed as the room keys them.
 */

const body = { species: 'Pikachu', variant: { shiny: false }, dir: 'right' as const, moving: false };

function frame(leader: { x: number; y: number }, ghosts: { id: string; x: number; y: number }[] = [], residents: { id: string; x: number; y: number }[] = []): PlotFrame {
    return {
        terrainId: 'forest',
        leader: { ...body, ...leader, running: false, sitting: false },
        ghosts: ghosts.map(ghost => ({ ...body, ...ghost })),
        residents: residents.map(resident => ({ ...body, ...resident })),
        prompt: null,
        chat: [],
        pickups: [],
        stageActors: [],
        camera: { x: 0, y: 0, following: true },
    };
}

describe('camp3dActors', () => {
    it('plays the running leader\'s Walk at the run\'s speed, and a walking leader and a ghost at 1 (doc 77 §6)', () => {
        const base = frame({ x: 10, y: 10 }, [{ id: 'p1', x: 20, y: 20 }]);
        const ghosts = [{ ...base.ghosts[0], moving: true }];
        const run = camp3dActors(campTestField(), { ...base, leader: { ...base.leader, moving: true, running: true }, ghosts });
        expect(run.map(actor => [actor.animation, actor.speed])).toEqual([['Walk', BALANCE.walkerRunLegsTimeScale], ['Walk', 1]]);
        const walk = camp3dActors(campTestField(), { ...base, leader: { ...base.leader, moving: true }, ghosts });
        expect([walk[0].animation, walk[0].speed]).toEqual(['Walk', 1]);
    });

    it('holds a seated leader on Idle facing down, and marks it seated (doc 77 §6)', () => {
        const base = frame({ x: 10, y: 10 }, [{ id: 'p1', x: 20, y: 20 }]);
        const [leader, ghost] = camp3dActors(campTestField(), { ...base, leader: { ...base.leader, sitting: true } });
        expect(leader).toMatchObject({ animation: 'Idle', dir: 'down', facing: { x: 0, z: 1 }, speed: 1, seated: true });
        expect(ghost.seated).toBe(false);
    });

    it('stands a leader on a seat of the packs\' as high as it is, looking its own way', () => {
        const base = frame({ x: 10, y: 10 });
        const [ground] = camp3dActors(campTestField(), base);
        const [leader] = camp3dActors(campTestField(), { ...base, leader: { ...base.leader, dir: 'left', lift: 0.25 } });
        expect(leader.feetY).toBeCloseTo(ground.feetY + 0.25);
        expect(leader).toMatchObject({ animation: 'Idle', dir: 'left', seated: false });
    });

    it('draws nobody without a frame', () => {
        expect(camp3dActors(campTestField(), null)).toEqual([]);
    });

    it("plays an emote's animation on the walker and a ghost as 2D plays it, else Walk or Idle (gap 5)", () => {
        const base = frame({ x: 10, y: 10 }, [{ id: 'p1', x: 20, y: 20 }]);
        const actors = camp3dActors(campTestField(), {
            ...base,
            leader: { ...base.leader, anim: 'Dance', moving: true },
            ghosts: [{ ...base.ghosts[0], moving: true }],
        });
        expect(actors.map(actor => actor.animation)).toEqual(['Dance', 'Walk']);
    });

    it('stands each body on the slope at the heightfield\'s height, and higher uphill', () => {
        const field = campTestField();
        // Both on the ramp (texel columns 2..7), on the same row, the second further east.
        const [low, high] = camp3dActors(field, frame({ x: 28, y: 300 }, [{ id: 'a', x: 52, y: 300 }]));
        expect(low.feetY).toBeCloseTo(field.heightAt(28, 300), 12);
        expect(high.feetY).toBeCloseTo(field.heightAt(52, 300), 12);
        // Three texel columns east: three ramp steps up.
        const perStep = (RAMP_STEP * CAMP_3D.heightWorld) / 255;
        expect(high.feetY - low.feetY).toBeCloseTo(3 * perStep, 9);
        expect(low.feetY).toBeGreaterThan((RAMP_BASE * CAMP_3D.heightWorld) / 255);
        // And on the ground plane where the painting puts it.
        expect(low.anchor).toEqual({ x: 28 * field.worldPerPx, z: 300 * field.worldPerPx });
    });

    it('keys the leader, ghosts and residents as the room does, with the room\'s animation sets', () => {
        const actors = camp3dActors(campTestField(), frame({ x: 10, y: 10 }, [{ id: 'p1', x: 20, y: 20 }], [{ id: 'r1', x: 30, y: 30 }]));
        expect(actors.map(actor => actor.id)).toEqual(['leader', 'peer:p1', 'roster:r1']);
        expect(actors.map(actor => actor.animations)).toEqual([HUB_PLAYER_ANIMATIONS, HUB_PLAYER_ANIMATIONS, HUB_NPC_ANIMATIONS]);
    });

    it('faces the frame\'s direction on the ground and walks while moving', () => {
        const [still] = camp3dActors(campTestField(), frame({ x: 10, y: 10 }));
        expect(still.facing).toEqual({ x: 1, z: 0 });
        expect(still.animation).toBe('Idle');
        const moving = { ...frame({ x: 10, y: 10 }) };
        const [walker] = camp3dActors(campTestField(), { ...moving, leader: { ...moving.leader, moving: true, dir: 'up' } });
        expect(walker.facing).toEqual({ x: 0, z: -1 });
        expect(walker.animation).toBe('Walk');
    });

    it("stands a story's cast after everybody else, keyed stage:<id>, on the cutscene's walk set (B3D-12)", () => {
        const field = campTestField();
        const cast = (id: string, alpha: number) => ({ ...body, id, x: 40, y: 300, moving: true, alpha });
        const actors = camp3dActors(field, { ...frame({ x: 10, y: 10 }, [{ id: 'p1', x: 20, y: 20 }]), stageActors: [cast('1', 1), cast('2', 0.25), cast('3', 0)] });
        expect(actors.map(actor => actor.id)).toEqual(['leader', 'peer:p1', 'stage:1', 'stage:2', 'stage:3']);
        const [, , first] = actors;
        expect(first.animations).toBe(CUTSCENE_WALK_ANIMATIONS);
        expect(first.animation).toBe('Walk');
        expect(first.feetY).toBeCloseTo(field.heightAt(40, 300), 12);
        // A fading member still stands; one faded out (or hidden) is not drawn.
        expect(actors.map(actor => actor.visible)).toEqual([true, true, true, true, false]);
        expect(first).not.toHaveProperty('alpha');
    });
});

describe('camp3dCinematic (B3D-12)', () => {
    const panned = (x: number, y: number): PlotFrame => ({ ...frame({ x: 10, y: 10 }), camera: { x, y, following: false } });

    it("is the director's camera centre on the ground while it does not follow the walker", () => {
        const field = campTestField();
        const goal = camp3dCinematic(field, panned(200, 120), CAMP_3D.cinematic);
        expect(goal?.x).toBe(200 * field.worldPerPx);
        expect(goal?.z).toBe(120 * field.worldPerPx);
    });

    it("frames the cast from the cinematic's own distance, front stop and pitch, not the walker's (player report 2026-12-07)", () => {
        const goal = camp3dCinematic(campTestField(), panned(200, 120), CAMP_3D.cinematic);
        const { camera, cinematic } = CAMP_3D;
        expect(goal).toMatchObject({ dist: cinematic.dist, pitch: cinematic.pitch, stop: cinematic.stop });
        // The front stop: where the walk starts, facing the set.
        expect(camera.stops[cinematic.stop]).toBe(camera.startAzimuth);
    });

    it('stands the camera higher over the cast than the walk does, inside the camera\'s clamps', () => {
        const { camera, cinematic } = CAMP_3D;
        // Higher in angle (a smaller polar from straight down) and in height
        // over the pivot than the walk's start framing.
        expect(cinematic.pitch).toBeLessThan(camera.pitch);
        expect(cinematic.dist * Math.cos(cinematic.pitch)).toBeGreaterThan(camera.startDistance * Math.cos(camera.pitch));
        expect(cinematic.dist).toBeGreaterThanOrEqual(camera.startDistance);
        expect(cinematic.dist).toBeLessThanOrEqual(camera.maxDistance);
        expect(cinematic.pitch).toBeGreaterThanOrEqual(STAGE_SET_MIN_CINEMATIC_PITCH);
    });

    it('lands on that framing on the stage-set camera, and the release hands back the player\'s', () => {
        const stage = new StageSetCamera({ reducedMotion: true, config: CAMP_3D.camera });
        stage.turn(1);
        stage.zoomTo(CAMP_3D.camera.minDistance);
        const goal = camp3dCinematic(campTestField(), panned(200, 120), CAMP_3D.cinematic);
        if (!goal) throw new Error('no cinematic');
        stage.cinematic(goal);
        expect(stage.step(1 / 60, null)).toEqual({ az: CAMP_3D.camera.startAzimuth, polar: CAMP_3D.cinematic.pitch, dist: CAMP_3D.cinematic.dist });
        stage.release();
        expect(stage.step(1 / 60, null)).toEqual({ az: CAMP_3D.camera.free.step, polar: CAMP_3D.camera.pitch, dist: CAMP_3D.camera.minDistance });
    });

    it('is nothing while the camera follows, with no frame, or off any point', () => {
        const field = campTestField();
        expect(camp3dCinematic(field, frame({ x: 10, y: 10 }), CAMP_3D.cinematic)).toBeNull();
        expect(camp3dCinematic(field, null, CAMP_3D.cinematic)).toBeNull();
        expect(camp3dCinematic(field, { ...frame({ x: 10, y: 10 }), camera: { x: Number.NaN, y: 0, following: false } }, CAMP_3D.cinematic)).toBeNull();
    });
});
