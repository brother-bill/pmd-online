import { describe, expect, it } from 'vitest';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import { initKitchen, stepKitchen } from '../../../../shared/lib/kitchen/kitchen-machine';
import { unitsToWorld } from '../restaurant-map';
import { WALK_SPACING_PX } from './customer-layer';
import { recordTrail, trailingPoint, WalkSpacing, type WalkPoint } from './walk-spacing';

/**
 * The kitchen machine walks both members of a group from the door in step,
 * on one route (#4264 item 9). The drawing keeps the second a spacing behind
 * the first while they walk, and puts both exactly where the machine has them
 * the moment they stop or sit.
 */

const dist = (a: WalkPoint, b: WalkPoint) => Math.hypot(a.x - b.x, a.y - b.y);

/** An L of a route from the door, the way the machine walks it: one axis at a time, 2 px a frame. */
function route(): WalkPoint[] {
    const points: WalkPoint[] = [];
    for (let y = 200; y >= 120; y -= 2) points.push({ x: 100, y });
    for (let x = 102; x <= 180; x += 2) points.push({ x, y: 120 });
    return points;
}

describe('WalkSpacing', () => {
    it('draws two members on one route at least the spacing apart while walking, then exactly on their seats', () => {
        const spacing = new WalkSpacing(WALK_SPACING_PX);
        const path = route();
        const door = path[0];
        // Spawned on the door cell together, standing (the machine's `arrive`).
        expect(
            spacing.place([
                { key: 'g:0', at: door, walking: false },
                { key: 'g:1', at: door, walking: false },
            ]),
        ).toEqual([door, door]);
        let leaderWalked = 0;
        for (let i = 1; i < path.length; i++) {
            leaderWalked += dist(path[i - 1], path[i]);
            const at = path[i];
            const [lead, follow] = spacing.place([
                { key: 'g:0', at, walking: true },
                { key: 'g:1', at, walking: true },
            ]);
            expect(lead).toEqual(at);
            if (leaderWalked >= WALK_SPACING_PX) {
                expect(dist(lead, follow)).toBeGreaterThanOrEqual(WALK_SPACING_PX - 1e-9);
            } else {
                // Not a spacing in yet: the second waits at the door, never in front.
                expect(follow).toEqual(door);
            }
            // Behind the leader, never more than a spacing and a step back.
            expect(dist(lead, follow)).toBeLessThanOrEqual(WALK_SPACING_PX + 1e-9);
        }

        // They sit, at two neighbouring seats: both land exactly where the machine has them.
        const seat0 = { x: 180, y: 120 };
        const seat1 = { x: 196, y: 120 };
        const [lead, follow] = spacing.place([
            { key: 'g:0', at: seat0, walking: false },
            { key: 'g:1', at: seat1, walking: false },
        ]);
        expect(lead).toEqual(seat0);
        expect(follow).toEqual(seat1);
    });

    it('snaps a member who stops even when stacked on the one ahead (the queue slot)', () => {
        const spacing = new WalkSpacing(WALK_SPACING_PX);
        for (let y = 200; y >= 150; y -= 2) {
            spacing.place([
                { key: 'g:0', at: { x: 100, y }, walking: true },
                { key: 'g:1', at: { x: 100, y }, walking: true },
            ]);
        }
        const slot = { x: 100, y: 150 };
        expect(
            spacing.place([
                { key: 'g:0', at: slot, walking: false },
                { key: 'g:1', at: slot, walking: false },
            ]),
        ).toEqual([slot, slot]);
    });

    it('leaves a member already a spacing away exactly where the machine has them', () => {
        const spacing = new WalkSpacing(WALK_SPACING_PX);
        const far = { x: 100, y: 100 + WALK_SPACING_PX + 4 };
        const [, follow] = spacing.place([
            { key: 'g:0', at: { x: 100, y: 100 }, walking: true },
            { key: 'g:1', at: far, walking: true },
        ]);
        expect(follow).toEqual(far);
    });

    it('keeps the second on its OWN route: a point it has walked through', () => {
        const spacing = new WalkSpacing(WALK_SPACING_PX);
        const walked: WalkPoint[] = [];
        // The follower comes up from below; the leader comes in from the left onto the same cell.
        for (let k = 0; k <= 20; k++) {
            const mine = { x: 100, y: 140 - k };
            const lead = { x: 80 + k, y: 120 };
            walked.push(mine);
            const [, follow] = spacing.place([
                { key: 'g:0', at: lead, walking: true },
                { key: 'g:1', at: mine, walking: true },
            ]);
            expect(follow.x).toBeCloseTo(100, 9);
            expect(follow.y).toBeGreaterThanOrEqual(mine.y);
            expect(follow.y).toBeLessThanOrEqual(140);
        }
    });

    it('forgets the members no longer in the room', () => {
        const spacing = new WalkSpacing(WALK_SPACING_PX);
        const walk = (y: number) =>
            spacing.place([
                { key: 'g:0', at: { x: 0, y }, walking: true },
                { key: 'g:1', at: { x: 0, y }, walking: true },
            ]);
        for (let y = 0; y <= 40; y += 2) walk(y);
        spacing.sweep(new Set());
        // A fresh trail: the second has nowhere behind to be drawn but where it is.
        const [, follow] = walk(42);
        expect(follow).toEqual({ x: 0, y: 42 });
    });
});

describe('a real pair from the machine', () => {
    it('walks in from the door a spacing apart and sits exactly where the machine seats them', () => {
        // The Diner with one pair and nobody cooking: `arrive` puts both on
        // the door cell and `seatQueue` routes them in step.
        let s: KitchenState = initKitchen({
            seed: 20260923,
            blueprintId: 'diner',
            menu: ['apple_slices', 'oran_stew'],
            chefs: [{ peer: 'aaa', species: 'Pikachu' }],
            countdownSeconds: 0,
        });
        s.schedule = [{ tick: 1, size: 2, species: ['Bidoof', 'Marill'], order: ['apple_slices', 'oran_stew'] }];
        const spacing = new WalkSpacing(WALK_SPACING_PX);
        let door: WalkPoint | undefined;
        let walkingFrames = 0;
        let stackedFrames = 0;
        let seatedFrames = 0;
        for (let tick = 0; tick < 2000 && seatedFrames < 4; tick++) {
            const prev = s;
            s = stepKitchen(s, []);
            const group = s.customers[0];
            if (!group) continue;
            const was = prev.customers.find(g => g.id === group.id);
            for (const alpha of [0.25, 0.5, 0.75, 1]) {
                const members = group.members.map((m, i) => {
                    const from = was?.members[i] ?? m;
                    const a = unitsToWorld(from.x + (m.x - from.x) * alpha, from.y + (m.y - from.y) * alpha);
                    return { key: `${group.id}:${i}`, at: a, walking: m.x !== from.x || m.y !== from.y };
                });
                door ??= members[0].at;
                const drawn = spacing.place(members);
                const [lead, follow] = drawn;
                if (members.every(m => m.walking) && dist(members[0].at, door) >= WALK_SPACING_PX) {
                    walkingFrames += 1;
                    if (dist(members[0].at, members[1].at) < 1) stackedFrames += 1;
                    expect(dist(lead, follow)).toBeGreaterThanOrEqual(WALK_SPACING_PX - 1e-9);
                }
                if (group.members.every(m => m.seat >= 0 && m.path.length === 0) && !members.some(m => m.walking)) {
                    seatedFrames += 1;
                    group.members.forEach((m, i) => expect(drawn[i]).toEqual(unitsToWorld(m.x, m.y)));
                }
            }
        }
        // The case under test really happened: they walked stacked, then sat.
        expect(walkingFrames).toBeGreaterThan(8);
        expect(stackedFrames).toBeGreaterThan(8);
        expect(seatedFrames).toBeGreaterThanOrEqual(4);
    });
});

describe('recordTrail / trailingPoint', () => {
    it('keeps only the route asked for, newest first', () => {
        const trail: WalkPoint[] = [];
        for (let x = 0; x <= 100; x += 2) recordTrail(trail, { x, y: 0 }, 20);
        expect(trail[0]).toEqual({ x: 100, y: 0 });
        expect(trail[trail.length - 1]).toEqual({ x: 80, y: 0 });
    });

    it('starts again after a jump rather than drawing a line across the room', () => {
        const trail = recordTrail(recordTrail([], { x: 0, y: 0 }, 40), { x: 2, y: 0 }, 40);
        recordTrail(trail, { x: 300, y: 0 }, 40);
        expect(trail).toEqual([{ x: 300, y: 0 }]);
    });

    it('finds the point exactly a spacing back on a straight trail', () => {
        const trail = [
            { x: 0, y: 30 },
            { x: 0, y: 0 },
        ];
        expect(trailingPoint(trail, { x: 0, y: 30 }, 12)).toEqual({ x: 0, y: 18 });
    });
});
