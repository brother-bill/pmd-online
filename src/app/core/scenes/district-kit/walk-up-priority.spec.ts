import { describe, expect, it } from 'vitest';

import { pickPointerTarget, pickWalkUpTarget, type WalkUpCandidate } from './walk-up-priority';

/**
 * The one target rule every town input reads (owner 2026-12-03): the map's
 * walk-ups before the players on it. The scenes' own wiring is pinned in
 * `district-peer-card.spec.ts`.
 */
describe('pickWalkUpTarget', () => {
    const RADIUS = 56;
    const board: WalkUpCandidate = { key: 'board', x: 0, y: 0, reachPx: 24 };
    const peerOnBoard: WalkUpCandidate = { key: 'peer:a', x: 0, y: 4 };

    it('a world walk-up in its own reach wins over a nearer player', () => {
        expect(pickWalkUpTarget(0, 20, RADIUS, [board], [{ key: 'peer:a', x: 0, y: 18 }])?.key).toBe('board');
    });

    it('a player in reach never takes a world walk-up inside the map radius, past its own reach', () => {
        expect(pickWalkUpTarget(0, 30, RADIUS, [board], [peerOnBoard])?.key).toBe('board');
    });

    it('with no player near, a world walk-up keeps its own reach', () => {
        expect(pickWalkUpTarget(0, 30, RADIUS, [board], [])).toBeNull();
    });

    it('a player has it when no world walk-up is inside the map radius', () => {
        expect(pickWalkUpTarget(0, 60, RADIUS, [board], [{ key: 'peer:a', x: 0, y: 70 }])?.key).toBe('peer:a');
    });

    it('the nearest world walk-up in its own reach wins over one merely inside the radius', () => {
        const gate: WalkUpCandidate = { key: 'gate', x: 40, y: 30, reachPx: 16 };
        expect(pickWalkUpTarget(36, 30, RADIUS, [board, gate], [peerOnBoard])?.key).toBe('gate');
    });

    it('nothing in reach at all is null', () => {
        expect(pickWalkUpTarget(500, 500, RADIUS, [board], [peerOnBoard])).toBeNull();
    });
});

describe('pickPointerTarget', () => {
    const hits = (walkUp: string | null, own: boolean, peer: string | null) => ({
        walkUpAt: () => walkUp,
        ownAt: () => own,
        peerAt: () => peer,
    });

    it('a world walk-up under the press wins over every walker drawn across it', () => {
        expect(pickPointerTarget({ x: 0, y: 0 }, hits('board', true, 'a'))).toEqual({ kind: 'walk-up', target: 'board' });
    });

    it('your own walker, then a peer, only with no walk-up there', () => {
        expect(pickPointerTarget({ x: 0, y: 0 }, hits(null, true, 'a'))).toEqual({ kind: 'own' });
        expect(pickPointerTarget({ x: 0, y: 0 }, hits(null, false, 'a'))).toEqual({ kind: 'peer', peerId: 'a' });
        expect(pickPointerTarget({ x: 0, y: 0 }, hits(null, false, null))).toBeNull();
    });
});
