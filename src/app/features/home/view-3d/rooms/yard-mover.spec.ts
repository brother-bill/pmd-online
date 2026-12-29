import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { MoveState, YardBox, YardSpots } from './pack-yard-plot';
import { YardMover } from './yard-mover';

const HERE = { x: 0, y: 0 };

/** A house in the yard's middle and a shop four cells right of it; nothing may stand farther left than two cells. */
function yard({ kept = { house: HERE, shop: HERE } as YardSpots, pieces = [] as YardBox[] } = {}) {
    let now = kept;
    const block = (x: number): THREE.Group => new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(x, 0.5, 0)));
    const movable = { house: block(0), shop: block(2) };
    const states: MoveState[] = [];
    const keep = vi.fn((at: YardSpots) => { now = at; });
    const onKept = vi.fn();
    const mover = new YardMover({
        drawn: kept,
        now: () => now,
        trouble: ({ house, shop }) => (house.x < -2 ? 'way' : house.x === shop.x + 4 && house.y === shop.y ? 'blocked' : null),
        needs: ({ house }) => ({
            bodies: [{ minX: house.x - 0.5, maxX: house.x + 0.5, minZ: house.y - 0.5, maxZ: house.y + 0.5 }],
            ways: [{ minX: house.x - 0.2, maxX: house.x + 0.2, minZ: house.y + 0.5, maxZ: house.y + 1.5 }],
        }),
        keep,
    }, { movable, cell: 0.5 }, { standing: () => pieces, onState: state => states.push(state), onKept });
    return { mover, movable, keep, onKept, last: () => states.at(-1)! };
}

describe('moving the house and the shop about the yard', () => {
    it('goes a whole cell at a time, however it is pushed, and is kept once set down', () => {
        const { mover, movable, keep, onKept, last } = yard();
        mover.choose('house');
        mover.push(0.6, 0);
        expect(movable.house.position.x).toBe(0);
        mover.push(0.6, -2);
        expect(movable.house.position.toArray()).toEqual([0.5, 0, -1]);
        expect(keep).not.toHaveBeenCalled();
        expect(last()).toEqual({ which: 'house', trouble: null, away: ['house'] });
        expect(mover.setDown()).toBe(true);
        expect(keep).toHaveBeenCalledExactlyOnceWith({ house: { x: 1, y: -2 }, shop: HERE });
        expect(onKept).toHaveBeenCalledOnce();
        expect(last().which).toBeNull();
    });

    it('takes one step along the nearer of the yard’s ways, whichever way the view is turned', () => {
        const { mover, movable } = yard();
        mover.choose('house');
        mover.step(0.7, 0.72);
        mover.step(-0.9, 0.1);
        expect(movable.house.position.toArray()).toEqual([-0.5, 0, 0.5]);
    });

    it('goes on by whole cells from between two of them, and stands there still when it is let go of', () => {
        const { mover, movable, keep } = yard({ kept: { house: { x: 0.25, y: -1.5 }, shop: HERE } });
        mover.choose('house');
        mover.choose(null);
        expect(movable.house.position.toArray()).toEqual([0, 0, 0]);
        mover.choose('house');
        mover.step(1, 0);
        expect(mover.setDown()).toBe(true);
        expect(keep).toHaveBeenCalledExactlyOnceWith({ house: { x: 1.25, y: -1.5 }, shop: HERE });
    });

    it('may be carried over where it cannot stay, but not be set down there', () => {
        const { mover, keep, last } = yard();
        mover.choose('house');
        for (let i = 0; i < 4; i++) mover.step(1, 0);
        expect(last().trouble).toBe('blocked');
        expect(mover.setDown()).toBe(false);
        expect(mover.chosen).toBe('house');
        mover.step(1, 0);
        expect(last().trouble).toBeNull();
        expect(mover.setDown()).toBe(true);
        expect(keep).toHaveBeenCalledOnce();
    });

    it.each([
        ['overlaps the player’s own furniture', { minX: 1.2, maxX: 1.9, minZ: 0, maxZ: 0.4 }, null],
        ['does not swallow it', { minX: 1.1, maxX: 1.6, minZ: 0, maxZ: 0.4 }, 'pieces'],
        ['does not have it in front of the door', { minX: 1.1, maxX: 1.6, minZ: 1, maxZ: 1.4 }, 'pieces'],
    ])('%s', (_name, piece, trouble) => {
        const { mover, last } = yard({ pieces: [piece] });
        mover.choose('house');
        mover.step(1, 0);
        expect(last().trouble).toBe(trouble);
        expect(mover.setDown()).toBe(!trouble);
    });

    it('goes back where it was when it is let go of, and to the camp’s own place when it is asked to', () => {
        const kept = { house: { x: 2, y: 1 }, shop: HERE };
        const { mover, movable, keep, last } = yard({ kept });
        // The camp was drawn with the house there already.
        expect(movable.house.position.toArray()).toEqual([0, 0, 0]);
        mover.choose('house');
        mover.step(1, 0);
        mover.choose(null);
        expect(movable.house.position.toArray()).toEqual([0, 0, 0]);
        expect(keep).not.toHaveBeenCalled();
        mover.choose('house');
        mover.home();
        expect(last()).toEqual({ which: 'house', trouble: null, away: [] });
        mover.setDown();
        expect(keep).toHaveBeenCalledWith({ house: HERE, shop: HERE });
    });

    it('set down where it was picked up, it writes nothing', () => {
        const { mover, keep, onKept } = yard();
        mover.choose('shop');
        expect(mover.setDown()).toBe(true);
        expect(keep).not.toHaveBeenCalled();
        expect(onKept).not.toHaveBeenCalled();
    });

    it('tells which of the two is under the pointer, where it now stands', () => {
        const { mover } = yard();
        const down = (x: number): THREE.Raycaster => new THREE.Raycaster(new THREE.Vector3(x, 9, 0), new THREE.Vector3(0, -1, 0));
        expect(mover.hit(down(2))?.which).toBe('shop');
        expect(mover.hit(down(4))).toBeNull();
        mover.choose('house');
        mover.push(8, 0);
        expect(mover.hit(down(4))?.which).toBe('house');
        expect(mover.hit(down(0))).toBeNull();
    });

    it('is not taken up where its model never came', () => {
        const { mover, movable } = yard();
        movable.shop.clear();
        mover.choose('shop');
        expect(mover.chosen).toBeNull();
    });
});
