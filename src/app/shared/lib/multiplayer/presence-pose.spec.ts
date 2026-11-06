import { describe, expect, it } from 'vitest';
import { parsePresence } from './parse';
import { peerFacing, quarterPx, townPose } from './presence-pose';

describe('presence pose (doc 73 phase P)', () => {
    it('sends 1/4-px floats, a whole-degree heading and the dir derived from it', () => {
        expect(townPose(412.3, 96.7, 223.6)).toEqual({ x: 412.25, y: 96.75, hd: 224, dir: 'up-right' });
        // An integer position is still exactly itself: every older record means what it meant.
        expect(townPose(1480, 612, 0)).toEqual({ x: 1480, y: 612, hd: 0, dir: 'down' });
        // 359.6° is 0°, never 360, and `dir` agrees with the heading sent.
        expect(townPose(0, 0, 359.6)).toEqual({ x: 0, y: 0, hd: 0, dir: 'down' });
    });

    it('rounds px to the quarter, never writing -0', () => {
        expect(quarterPx(10.12)).toBe(10);
        expect(quarterPx(10.13)).toBe(10.25);
        expect(quarterPx(-3.4)).toBe(-3.5);
        expect(Object.is(quarterPx(-0.1), 0)).toBe(true);
    });

    it('is a record an older peer still parses, degrading to dir', () => {
        const pose = townPose(412.3, 96.7, 100);
        const record = { name: 'Team', species: 'Eevee', badge: '⚪', floor: 0, hp: 0, maxHp: 0, ...pose };
        // This build reads every key…
        expect(parsePresence(record)).toMatchObject(pose);
        // …and a pre-doc-73 build drops `hd` as unknown and keeps a valid `dir`.
        const { hd: _hd, ...older } = record;
        expect(parsePresence(older)?.dir).toBe('left');
    });

    it('faces a ghost by hd when present, by dir otherwise', () => {
        expect(peerFacing({ hd: 270, dir: 'left' })).toBe('right');
        expect(peerFacing({ hd: 0 })).toBe('down');
        expect(peerFacing({ dir: 'up-left' })).toBe('up-left');
        expect(peerFacing({ dir: 'sideways' })).toBeUndefined();
        expect(peerFacing({})).toBeUndefined();
    });
});
