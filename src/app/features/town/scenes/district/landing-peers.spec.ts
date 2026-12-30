import { describe, expect, it, vi } from 'vitest';
import SOUTH_OBSTACLES from '../../../../../testing/fixtures/south-obstacles.json';
import type { ObstacleFixture } from '../../../../../testing/station-reach';
import { stageGround } from '../../../../shared/lib/cutscene-stage/stage-ground';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { isLakeOpen } from '../../../fishing/lib/pier/pier-anglers';
import { LandingPeers, PIER_SPOTS } from './landing-peers';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/** Where the Landing draws the other players (`landing-peers.ts`). */

const FIXTURE = SOUTH_OBSTACLES as ObstacleFixture;
const ground = stageGround({ width: FIXTURE.mapWidth, height: FIXTURE.mapHeight, colliders: FIXTURE.colliders, home: { x: 480, y: 60 } });
const peer = (peerId: string, x: number, y: number, extra: Partial<PeerPresence> = {}) => ({ peerId, x, y, dir: 'up', mv: 1, ...extra }) as PeerPresence;
const fishing = (peerId: string): PeerPresence => peer(peerId, 640, 604, { fl: 1 });
const peers = () => new LandingPeers(() => ground);
const at = ({ x, y }: { x: number; y: number }) => ({ x, y });

describe('LandingPeers: who is fishing', () => {
    it('has twelve places, six a side of the walkway, nearest the middle first', () => {
        expect(PIER_SPOTS).toHaveLength(12);
        expect(PIER_SPOTS.filter(spot => spot.x < 480)).toHaveLength(6);
        const out = PIER_SPOTS.map(spot => Math.abs(spot.x - 480));
        out.slice(2).forEach((value, i) => expect(value).toBeGreaterThan(out[i]));
    });

    it('stands each at a place of their own, facing the water and still, and keeps it as others come and go', () => {
        expect(isLakeOpen(fishing('a'))).toBe(true);
        const map = peers();
        const [a, b] = map.place([fishing('a'), fishing('b')]);
        expect(at(a)).toEqual(PIER_SPOTS[0]);
        expect(at(b)).toEqual(PIER_SPOTS[1]);
        expect(b).toMatchObject({ dir: 'down', mv: 0 });
        const [still, next] = map.place([fishing('b'), fishing('c')]);
        expect(at(still)).toEqual(PIER_SPOTS[1]);
        expect(at(next)).toEqual(PIER_SPOTS[0]);
    });

    it('leaves the thirteenth where they are, and a peer who stops goes back to their own walk', () => {
        const map = peers();
        const all = Array.from({ length: 13 }, (_, i) => fishing(`p${i}`));
        const placed = map.place(all);
        expect(new Set(placed.map(row => `${row.x},${row.y}`)).size).toBe(13);
        expect(placed[12]).toBe(all[12]);
        const walking = peer('p0', 480, 400);
        expect(map.place([walking])).toEqual([walking]);
    });
});

describe('LandingPeers: a build from before this map', () => {
    /** Where people stand on the old, smaller beach: its arrival, the middle, the shore, the old pier, the way west. */
    const OLD = [[252, 12], [252, 258], [272, 398], [252, 460], [40, 254], [460, 254], [126, 414], [324, 236]];

    it('draws every place of the old beach on ground a walker could be on', () => {
        for (const [x, y] of OLD) {
            const [placed] = peers().place([peer('old', x, y)]);
            const near = ground.nearest(placed);
            expect(Math.hypot(near.x - placed.x, near.y - placed.y), `${x},${y} -> ${placed.x},${placed.y}`).toBeLessThanOrEqual(8);
        }
    });

    it('passes a peer on good ground on untouched, and one with no position at all', () => {
        const good = peer('new', 480, 350);
        const none = peer('none', NaN, NaN);
        expect(peers().place([good, none])).toEqual([good, none]);
        expect(peers().place([good])[0]).toBe(good);
    });

    it('answers the same list with the same places, without looking at the ground again', () => {
        const read = vi.fn(() => ground);
        const map = new LandingPeers(read);
        const list = [peer('old', 252, 12)];
        expect(map.place(list)).toBe(map.place(list));
        map.place([...list]);
        expect(read).toHaveBeenCalledTimes(1);
    });
});
