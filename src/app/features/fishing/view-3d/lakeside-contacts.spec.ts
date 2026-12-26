import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { FISHING_3D as F } from '../config/fishing-3d.config';
import { landHeight } from './lake-layout';
import { lakeContactBlobs, LakesideContacts, landNormal, type LakeFootprint } from './lakeside-contacts';
import { DECK_SHADE_GLSL, WATER_FRAGMENT } from './lakeside-shaders';

/**
 * The lake's contact shadows (#4819): the lake has no shadow map, so these
 * are what ground a piece on the deck or the shore. Each reaches past its
 * piece's foot (the lens is low), lies on the land's slope, and none is laid
 * on the water; the jetty's own is in the water's and the land's shaders.
 */

const C = F.contact;

function foot(extra: Partial<LakeFootprint> = {}): LakeFootprint {
    return { x: -3, y: 0.4, z: 6, w: 0.6, d: 0.4, yaw: 0.3, onDeck: false, ...extra };
}

describe('lakeContactBlobs', () => {
    it('spreads a piece past its foot, capped at `maxReach` a side, and keeps an actor at its own size', () => {
        const [small] = lakeContactBlobs([foot()]);
        expect(small.w).toBeCloseTo(0.6 * C.spread, 9);
        expect(small.d).toBeCloseTo(0.4 * C.spread, 9);
        expect(small.w).toBeGreaterThan(0.6);
        const [wide] = lakeContactBlobs([foot({ w: 4, d: 3 })]);
        expect(wide.w).toBeCloseTo(4 + 2 * C.maxReach, 9);
        expect(wide.d).toBeCloseTo(3 + 2 * C.maxReach, 9);
        const [actor] = lakeContactBlobs([foot({ actor: true, onDeck: true, y: 0.45 })]);
        expect([actor.w, actor.d]).toEqual([0.6, 0.4]);
        expect(small.yaw).toBe(0.3);
    });

    it('lays a deck piece flat on the deck, and a shore piece on the land along its slope', () => {
        const [deck] = lakeContactBlobs([foot({ onDeck: true, y: 0.45, x: -0.5, z: -2 })]);
        expect(deck.normal).toEqual([0, 1, 0]);
        expect(deck.y).toBeCloseTo(0.45 + C.lift, 9);
        // On the beach's slope, a unit up from the waterline (`landHeight` is flat from 2 up).
        const [shore] = lakeContactBlobs([foot({ z: 2.8 })]);
        const n = landNormal(-3, 2.8);
        expect(shore.normal[0]).toBeCloseTo(n.x, 9);
        expect(shore.normal[2]).toBeCloseTo(n.z, 9);
        // The beach slopes up from the water: the normal leans back toward the lake (-z).
        expect(n.z).toBeLessThan(-0.05);
        expect(shore.y).toBeCloseTo(landHeight(-3, 2.8) + n.y * C.lift, 9);
    });

    it('lays nothing under a piece standing in the water, or with no size', () => {
        expect(lakeContactBlobs([foot({ y: -0.35 }), foot({ y: 0.02 }), foot({ w: 0 }), foot({ d: Number.NaN })])).toEqual([]);
        // The deck stands over the water, but it is a floor.
        expect(lakeContactBlobs([foot({ onDeck: true, y: 0.45 })])).toHaveLength(1);
    });

    it('agrees with the land: the normal is perpendicular to the slope it reads', () => {
        const n = landNormal(4, 9);
        const e = 0.05;
        const along = new THREE.Vector3(2 * e, landHeight(4 + e, 9) - landHeight(4 - e, 9), 0);
        expect(Math.abs(n.dot(along.normalize()))).toBeLessThan(1e-6);
    });
});

describe('LakesideContacts', () => {
    it('is one instanced draw that grows to the blobs, tilted onto each normal, named for the look switch', () => {
        const contacts = new LakesideContacts();
        expect(contacts.group.name).toMatch(/-(shadows|contacts)-group$/);
        const blobs = lakeContactBlobs(Array.from({ length: 30 }, (_, i) => foot({ x: -10 + i * 0.7 })));
        contacts.set(blobs);
        expect(contacts.count).toBe(30);
        expect(contacts.instanced.visible).toBe(true);
        expect(contacts.group.children).toEqual([contacts.instanced]);
        const m = new THREE.Matrix4();
        contacts.instanced.getMatrixAt(4, m);
        const up = new THREE.Vector3(0, 1, 0).transformDirection(m);
        expect(up.x).toBeCloseTo(blobs[4].normal[0], 6);
        expect(up.y).toBeCloseTo(blobs[4].normal[1], 6);
        expect(up.z).toBeCloseTo(blobs[4].normal[2], 6);
        const material = contacts.instanced.material as THREE.MeshBasicMaterial;
        expect(material.depthWrite).toBe(false);
        expect(material.opacity).toBe(C.alpha);
        contacts.set([]);
        expect(contacts.instanced.visible).toBe(false);
        contacts.dispose();
    });
});

describe('the jetty shade', () => {
    it('is in the water, before the fog, from one rectangle the land reads too', () => {
        expect(WATER_FRAGMENT).toContain(DECK_SHADE_GLSL);
        const shade = WATER_FRAGMENT.indexOf('deckShade(vWorld.xz)');
        expect(shade).toBeGreaterThan(-1);
        expect(shade).toBeLessThan(WATER_FRAGMENT.indexOf('uFogColor, smoothstep'));
        const { deck } = C.deckShade;
        // The procedural deck (1.6 by 7.5, its middle at z 0.25) and the model's row agree.
        expect(deck).toEqual({ x: 0, z: 0.25, w: 1.6, d: 7.5 });
        expect(C.deckShade.strength).toBeGreaterThan(0);
        expect(C.deckShade.strength).toBeLessThan(1);
    });

    it('takes the pier\'s arms as one more rectangle, the nearer edge of the two counting', () => {
        expect(DECK_SHADE_GLSL).toContain('uniform vec4 uArmsRect;');
        // One `min`, no loop and no texture: the Light water pays the same few operations.
        expect(DECK_SHADE_GLSL).toContain('float d = min(max(outside.x, outside.y), max(arms.x, arms.y));');
    });
});
