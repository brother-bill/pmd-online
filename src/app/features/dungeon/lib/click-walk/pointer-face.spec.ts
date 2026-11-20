import { describe, expect, it } from 'vitest';
import { faceTowardPointer } from './pointer-face';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { Direction8 } from '../../../../shared/types/grid';

/** The leader faces the pointer's octant; inside its own tile, nothing. */

const leader = { x: 120, y: 84 };
const FAR = 60;

describe('faceTowardPointer', () => {
    const octants: [Direction8, number, number][] = [
        ['right', FAR, 0],
        ['down-right', FAR, FAR],
        ['down', 0, FAR],
        ['down-left', -FAR, FAR],
        ['left', -FAR, 0],
        ['up-left', -FAR, -FAR],
        ['up', 0, -FAR],
        ['up-right', FAR, -FAR],
    ];

    it.each(octants)('faces %s for a pointer that way', (dir, dx, dy) => {
        expect(faceTowardPointer(leader, { x: leader.x + dx, y: leader.y + dy })).toBe(dir);
    });

    it.each(octants)('gives %s its whole 45° arc', (dir, dx, dy) => {
        const centre = Math.atan2(dy, dx);
        for (const off of [-0.37, 0.37]) {
            // Just inside each edge of the arc (22.5° = 0.3927 rad).
            const a = centre + off;
            const p = { x: leader.x + Math.cos(a) * FAR, y: leader.y + Math.sin(a) * FAR };
            expect(faceTowardPointer(leader, p)).toBe(dir);
        }
    });

    it('is null while the pointer is inside the leader’s own tile', () => {
        const dead = BALANCE.dungeonClickWalk.pointerFaceDeadZonePx;
        expect(faceTowardPointer(leader, leader)).toBeNull();
        expect(faceTowardPointer(leader, { x: leader.x + dead - 1, y: leader.y - dead + 1 })).toBeNull();
        expect(faceTowardPointer(leader, { x: leader.x - dead + 0.5, y: leader.y })).toBeNull();
    });

    it('reads a direction as soon as the pointer leaves the tile on either axis', () => {
        const dead = BALANCE.dungeonClickWalk.pointerFaceDeadZonePx;
        expect(faceTowardPointer(leader, { x: leader.x + dead, y: leader.y })).toBe('right');
        expect(faceTowardPointer(leader, { x: leader.x, y: leader.y - dead })).toBe('up');
        expect(faceTowardPointer(leader, { x: leader.x + 2, y: leader.y + dead })).toBe('down');
    });

    it('is half a dungeon tile', () => {
        expect(BALANCE.dungeonClickWalk.pointerFaceDeadZonePx * 2).toBe(24);
    });
});
