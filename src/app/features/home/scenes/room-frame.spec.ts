import { describe, expect, it } from 'vitest';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import { ghostFrames, peerGhostFrame, roomPeers, walkExtras } from './room-frame';

function peer(over: Partial<PeerPresence> = {}): PeerPresence {
    return {
        peerId: 'mate',
        name: 'Mate',
        species: 'Eevee',
        badge: '',
        floor: 0,
        hp: 1,
        maxHp: 1,
        x: 40,
        y: 64,
        location: 'plot',
        homeOwner: 'owner',
        homeRoom: 'main',
        dir: 'left',
        mv: 1,
        lastSeen: 0,
        ...over,
    };
}

const HERE = { plotKey: 'owner', selfId: 'me', roomKey: 'main' };

describe('who is drawn here (doc 22 §6.1)', () => {
    it('is on this plot, in this room, and never us', () => {
        const peers = [
            peer({ peerId: 'here' }),
            peer({ peerId: 'me' }),
            peer({ peerId: 'yard', homeRoom: '' }),
            peer({ peerId: 'other-plot', homeOwner: 'someone' }),
            peer({ peerId: 'town', location: 'hub' }),
        ];
        expect(roomPeers(peers, HERE).map(each => each.peerId)).toEqual(['here']);
        expect(ghostFrames(peers, HERE).map(each => each.id)).toEqual(['here']);
    });
});

describe('a ghost in a 3D frame', () => {
    it('is the raw report without a 2D body, and stands, faces and walks as the 2D body does with one (owner 2026-12-01)', () => {
        expect(peerGhostFrame(peer())).toEqual({ id: 'mate', species: 'Eevee', variant: {}, x: 40, y: 64, dir: 'left', moving: true });
        const drawn = { x: 31, y: 60, dir: 'up-left' as const, moving: true };
        const [ghost] = ghostFrames([peer()], HERE, { ghostDrawn: id => (id === 'mate' ? drawn : undefined) });
        expect(ghost).toMatchObject(drawn);
    });

    it('wears its town coat and faces down when its dir is junk', () => {
        const ghost = peerGhostFrame(peer({ shiny: 1, mega: 'Mega', dir: 'sideways', mv: 0 }));
        // Town never shows the forme last fought in (`MegaRule`), only the coat
        // and the forme a held stone shows (`tm`).
        expect(ghost.variant).toEqual({ shiny: true });
        expect(ghost.dir).toBe('down');
        expect(ghost.moving).toBe(false);
        expect(peerGhostFrame(peer({ mega: 'Mega', tm: 'Mega-Y' })).variant).toEqual({ mega: 'Mega-Y' });
        // The 3D view loads by dex number, so the form has to be in the coat.
        expect(peerGhostFrame(peer({ species: 'Marowak-Alola' })).variant).toEqual({ form: '0001' });
    });

    it('carries what it plays only when it plays something', () => {
        expect(ghostFrames([peer()], HERE, { ghostAnimation: () => 'Dance' })[0].anim).toBe('Dance');
        expect('anim' in peerGhostFrame(peer())).toBe(false);
    });
});

describe('walkExtras', () => {
    const shifted = <T extends { x: number; y: number }>(point: T): T => ({ ...point, x: point.x - 10, y: point.y - 20 });

    it('moves the dig target and the emotes into the frame\'s space, and carries a fade that covers something', () => {
        expect(walkExtras({
            dig: { x: 30, y: 40, w: 24, h: 24 },
            emotes: [{ glyph: '!', color: '#fff', x: 11, y: 22 }],
            shade: { alpha: 0.5, color: 'rgb(0, 0, 0)' },
        }, shifted)).toEqual({
            dig: { x: 20, y: 20, w: 24, h: 24 },
            emotes: [{ glyph: '!', color: '#fff', x: 1, y: 2 }],
            shade: { alpha: 0.5, color: 'rgb(0, 0, 0)' },
        });
    });

    it('adds nothing while nothing plays, nothing is carried and nothing fades', () => {
        expect(walkExtras({ effects: [], dig: null, emotes: [], shade: { alpha: 0, color: 'rgb(0, 0, 0)' } }, shifted)).toEqual({});
    });
});
