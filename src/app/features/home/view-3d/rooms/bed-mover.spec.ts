import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { BedMover } from './bed-mover';
import type { BedNews, YardBeds } from './pack-yard-plot';

const YARD = { id: 'yard', w: 7, h: 7, placed: [] } as RoomLayout;

function garden({ fits = true } = {}) {
    let held: ReturnType<YardBeds['held']> = null;
    let tell: ((news: BedNews) => void) | null = null;
    const beds = {
        held: () => held,
        drawn: () => YARD,
        moveBy: vi.fn((cols: number, rows: number) => {
            held = held && { ...held, x: held.x + cols, y: held.y + rows };
            tell?.('moved');
        }),
        setDown: vi.fn(async () => true),
        putBack: vi.fn(),
        watch: vi.fn((view: ((news: BedNews) => void) | null) => { tell = view; }),
    } satisfies YardBeds;
    const rose = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(2, 0.5, 0)));
    const tulip = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(-2, 0.5, 0)));
    const redraw = vi.fn(async () => true);
    const host = { onTaken: vi.fn(), onGround: vi.fn() };
    const mover = new BedMover(beds, { beds: { parts: () => new Map([['rose', rose], ['tulip', tulip]]), redraw }, cell: 0.5 }, host);
    const say = (news: BedNews, next: typeof held = held): void => { held = next; tell?.(news); };
    const at = (id: string, x: number, y: number) => ({ id, x, y, fits, fast: false });
    return { beds, mover, rose, tulip, redraw, host, say, at };
}

describe('moving a garden bed about the yard', () => {
    it('stays where it was drawn when taken up, and then goes by whole cells', () => {
        const { mover, rose, tulip, host, say, at, beds } = garden();
        say('moved', at('rose', 3, 3));
        expect(host.onTaken).toHaveBeenCalledOnce();
        expect(rose.position.toArray()).toEqual([0, 0, 0]);
        mover.push(0.6, 0);
        expect(beds.moveBy).not.toHaveBeenCalled();
        mover.push(0.6, -2);
        expect(rose.position.toArray()).toEqual([0.5, 0, -1]);
        expect(tulip.position.toArray()).toEqual([0, 0, 0]);
        expect(host.onTaken).toHaveBeenCalledOnce();
    });

    it('is drawn anew where it is held when it was turned or brought out, and goes on from there', async () => {
        const { mover, rose, redraw, say, at } = garden();
        say('looks', at('rose', 5, 5));
        await vi.waitFor(() => expect(redraw).toHaveBeenCalledExactlyOnceWith(YARD));
        await Promise.resolve();
        expect(rose.position.toArray()).toEqual([0, 0, 0]);
        mover.step(-0.9, 0.1);
        expect(rose.position.toArray()).toEqual([-0.5, 0, 0]);
    });

    it('is put down only where it fits, and the ground is told of', () => {
        const kept = garden();
        kept.say('moved', kept.at('rose', 3, 3));
        expect(kept.mover.setDown()).toBe(true);
        kept.say('ground', null);
        expect(kept.host.onGround).toHaveBeenCalledOnce();
        const blocked = garden({ fits: false });
        blocked.say('moved', blocked.at('rose', 3, 3));
        expect(blocked.mover.setDown()).toBe(false);
        expect(blocked.beds.setDown).not.toHaveBeenCalled();
    });

    it('tells which bed is pressed, and says nothing more once it is gone', () => {
        const { mover, beds } = garden();
        const ray = new THREE.Raycaster(new THREE.Vector3(-2, 5, 0), new THREE.Vector3(0, -1, 0));
        expect(mover.hit(ray)?.id).toBe('tulip');
        mover.dispose();
        expect(beds.watch).toHaveBeenLastCalledWith(null);
    });
});
