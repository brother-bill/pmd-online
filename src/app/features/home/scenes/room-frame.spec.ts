import { describe, expect, it } from 'vitest';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import { ROOM_ORIGIN } from './room-map';
import { peerGhostFrame, roomFrame, roomPeers } from './room-frame';
import type { RoomFrameInput } from './room-frame';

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

function input(over: Partial<RoomFrameInput> = {}): RoomFrameInput {
    return {
        plotKey: 'owner',
        selfId: 'me',
        roomKey: 'main',
        leader: {
            species: 'Pikachu',
            variant: { shiny: true },
            x: 88,
            y: 136,
            dir: 'up-right',
            moving: true,
            running: false,
            sitting: false,
        },
        peers: [],
        residents: [],
        prompt: null,
        ...over,
    };
}

describe('roomFrame (doc 58 §1.2)', () => {
    it('puts every body in cell space: world px minus ROOM_ORIGIN', () => {
        // The origin is not (0,0) — a frame that forgot to subtract it would
        // stand everybody one wall row too low.
        expect(ROOM_ORIGIN.y).not.toBe(0);
        const frame = roomFrame(input({
            peers: [peer()],
            residents: [{
                id: 'r1', species: 'Bulbasaur', variant: {}, x: 24, y: 72, dir: 'right', moving: false,
            }],
        }));

        expect(frame.roomId).toBe('main');
        expect(frame.leader).toEqual({
            species: 'Pikachu',
            variant: { shiny: true },
            x: 88 - ROOM_ORIGIN.x,
            y: 136 - ROOM_ORIGIN.y,
            dir: 'up-right',
            moving: true,
            running: false,
            sitting: false,
        });
        expect(frame.ghosts).toEqual([{
            id: 'mate',
            species: 'Eevee',
            variant: {},
            x: 40 - ROOM_ORIGIN.x,
            y: 64 - ROOM_ORIGIN.y,
            dir: 'left',
            moving: true,
        }]);
        expect(frame.residents).toEqual([{
            id: 'r1',
            species: 'Bulbasaur',
            variant: {},
            x: 24 - ROOM_ORIGIN.x,
            y: 72 - ROOM_ORIGIN.y,
            dir: 'right',
            moving: false,
        }]);
    });

    it('reports the leader sitting and running as the scene holds them', () => {
        const leader = { ...input().leader, moving: false, sitting: true };
        expect(roomFrame(input({ leader })).leader.sitting).toBe(true);
        expect(roomFrame(input({ leader: { ...leader, sitting: false, moving: true, running: true } })).leader)
            .toMatchObject({ sitting: false, running: true });
    });

    it('draws only the ghosts peersHere draws: this plot, this room, never us', () => {
        const here = peer({ peerId: 'here' });
        const peers = [
            here,
            peer({ peerId: 'me' }),
            peer({ peerId: 'other-plot', homeOwner: 'somebody-else' }),
            peer({ peerId: 'other-room', homeRoom: 'attic' }),
            peer({ peerId: 'in-the-yard', homeRoom: '' }),
            peer({ peerId: 'older-peer', homeRoom: undefined }),
            peer({ peerId: 'in-town', location: 'hub' }),
        ];
        const frame = roomFrame(input({ peers }));
        expect(frame.ghosts.map(ghost => ghost.id)).toEqual(['here']);
        expect(roomPeers(peers, input())).toEqual([here]);
        // The yard's own room key ('') takes the yard's peers, and an older
        // peer with no room field stands there too.
        expect(roomPeers(peers, input({ roomKey: '' })).map(p => p.peerId)).toEqual(['in-the-yard', 'older-peer']);
    });

    it('builds a ghost in world px first, and the room frame moves THAT into cell space', () => {
        const ghost = peerGhostFrame(peer());
        expect(ghost).toEqual({ id: 'mate', species: 'Eevee', variant: {}, x: 40, y: 64, dir: 'left', moving: true });
        expect(roomFrame(input({ peers: [peer()] })).ghosts[0])
            .toEqual({ ...ghost, x: ghost.x - ROOM_ORIGIN.x, y: ghost.y - ROOM_ORIGIN.y });
    });

    it('stands, faces and walks a ghost where its 2D body is drawn, not on the raw report', () => {
        // Mid-glide: the report says (40, 64) walking left, the 2D body is
        // still at (31, 60) and has just turned up-left (owner 2026-12-01).
        const drawn = { x: 31, y: 60, dir: 'up-left' as const, moving: true };
        const [ghost] = roomFrame(input({ peers: [peer()], ghostDrawn: id => (id === 'mate' ? drawn : undefined) })).ghosts;
        expect(ghost).toMatchObject({ x: 31 - ROOM_ORIGIN.x, y: 60 - ROOM_ORIGIN.y, dir: 'up-left', moving: true });
        // No 2D body yet (its sheet still loading): the report stands in.
        const [raw] = roomFrame(input({ peers: [peer()], ghostDrawn: () => undefined })).ghosts;
        expect(raw).toMatchObject({ x: 40 - ROOM_ORIGIN.x, y: 64 - ROOM_ORIGIN.y, dir: 'left', moving: true });
    });

    it('dresses a ghost in its town coat and faces down when its dir is junk', () => {
        const [ghost] = roomFrame(input({
            peers: [peer({ shiny: 1, mega: 'Mega', dir: 'sideways', mv: 0 })],
        })).ghosts;
        // Town never shows the forme last fought in (`MegaRule`), only the coat
        // and the forme a held stone shows (`tm`).
        expect(ghost.variant).toEqual({ shiny: true });
        expect(ghost.dir).toBe('down');
        expect(ghost.moving).toBe(false);
        const [held] = roomFrame(input({ peers: [peer({ mega: 'Mega', tm: 'Mega-Y' })] })).ghosts;
        expect(held.variant).toEqual({ mega: 'Mega-Y' });
        // The 3D view loads by dex number, so the form has to be in the coat.
        const [alolan] = roomFrame(input({ peers: [peer({ species: 'Marowak-Alola' })] })).ghosts;
        expect(alolan.variant).toEqual({ form: '0001' });
    });

    it('shows the prompt only when the 2D room does, at its anchor in cell space', () => {
        const shown = { text: '[E] Bed', visible: true, anchor: { x: 56, y: 104 } };
        expect(roomFrame(input({ prompt: shown })).prompt)
            .toEqual({ text: '[E] Bed', x: 56 - ROOM_ORIGIN.x, y: 104 - ROOM_ORIGIN.y });
        // No anchor: it rides on the leader (the interior's verbs, standing up).
        expect(roomFrame(input({ prompt: { ...shown, anchor: null } })).prompt)
            .toEqual({ text: '[E] Bed', x: 88 - ROOM_ORIGIN.x, y: 136 - ROOM_ORIGIN.y });
        // Hidden — a dialog has the input, or nothing is in reach.
        expect(roomFrame(input({ prompt: { ...shown, visible: false } })).prompt).toBeNull();
        expect(roomFrame(input({ prompt: { ...shown, text: '  ' } })).prompt).toBeNull();
        expect(roomFrame(input({ prompt: null })).prompt).toBeNull();
    });

    it('carries the piece the prompt is about, for the 3D outline', () => {
        const shown = { text: '[E] Bed', visible: true, anchor: null, target: { kind: 'piece', instanceId: 'bed-1' } } as const;
        expect(roomFrame(input({ prompt: shown })).prompt?.target).toEqual({ kind: 'piece', instanceId: 'bed-1' });
        expect(roomFrame(input({ prompt: { ...shown, target: null } })).prompt).not.toHaveProperty('target');
    });

    it('carries the 2D room\'s chat lines through for walk mode to hang (doc 23 §2)', () => {
        const chat = [{ speaker: 'self', text: 'welcome in!' }, { speaker: 'p-bob', text: 'nice rug' }];
        expect(roomFrame(input({ chat })).chat).toEqual(chat);
        expect(roomFrame(input()).chat).toEqual([]);
    });

    it('moves the one-shot effects and the dig target into cell space', () => {
        const ring = { id: 3, kind: 'ring' as const, instanceId: 'bell-1', x: 120, y: 152, startedMs: 50 };
        const water = { id: 4, kind: 'water' as const, x: 40, y: 64, startedMs: 60 };
        const frame = roomFrame(input({ effects: [ring, water], dig: { x: 72, y: 96, w: 16, h: 32 } }));
        expect(frame.effects).toEqual([
            { ...ring, x: 120 - ROOM_ORIGIN.x, y: 152 - ROOM_ORIGIN.y },
            { ...water, x: 40 - ROOM_ORIGIN.x, y: 64 - ROOM_ORIGIN.y },
        ]);
        expect(frame.dig).toEqual({ x: 72 - ROOM_ORIGIN.x, y: 96 - ROOM_ORIGIN.y, w: 16, h: 32 });
    });

    it('adds no effects and no dig target while nothing plays and nothing is carried', () => {
        for (const frame of [roomFrame(input()), roomFrame(input({ effects: [], dig: null }))]) {
            expect('effects' in frame).toBe(false);
            expect('dig' in frame).toBe(false);
        }
    });

    it("carries the garden's day the beds are drawn on, once the scene has one", () => {
        expect(roomFrame(input({ gardenDay: '2026-11-18' })).gardenDay).toBe('2026-11-18');
        expect('gardenDay' in roomFrame(input())).toBe(false);
    });
});

describe('roomFrame: what the scene draws as Phaser objects (2026-11-18 parity audit, gaps 5, 7, 12)', () => {
    it("carries what each 2D body plays beyond its walk and rest: the walker's emote, a ghost's, a resident's mood idle", () => {
        const frame = roomFrame(input({
            leader: { ...input().leader, anim: 'Dance' },
            peers: [peer(), peer({ peerId: 'still' })],
            ghostAnimation: peerId => (peerId === 'mate' ? 'Pose' : undefined),
            residents: [{ id: 'r1', species: 'Bulbasaur', variant: {}, x: 24, y: 72, dir: 'right', moving: false, anim: 'Sleep' }],
        }));
        expect(frame.leader.anim).toBe('Dance');
        expect(frame.ghosts.find(ghost => ghost.id === 'mate')?.anim).toBe('Pose');
        expect('anim' in frame.ghosts.find(ghost => ghost.id === 'still')!).toBe(false);
        expect(frame.residents[0].anim).toBe('Sleep');
    });

    it("moves a story's emotion glyphs into cell space, as copies, and leaves them out with none up", () => {
        const emote = { glyph: '!', color: '#fff23c', x: 100, y: 200 };
        const frame = roomFrame(input({ emotes: [emote] }));
        expect(frame.emotes).toEqual([{ glyph: '!', color: '#fff23c', x: 100 - ROOM_ORIGIN.x, y: 200 - ROOM_ORIGIN.y }]);
        expect(frame.emotes![0]).not.toBe(emote);
        expect('emotes' in roomFrame(input({ emotes: [] }))).toBe(false);
    });

    it("carries the camera's fade while it covers anything (sleep's fade to black), and nothing otherwise", () => {
        expect(roomFrame(input({ shade: { alpha: 0.5, color: 'rgb(0, 0, 0)' } })).shade).toEqual({ alpha: 0.5, color: 'rgb(0, 0, 0)' });
        expect('shade' in roomFrame(input({ shade: null }))).toBe(false);
        expect('shade' in roomFrame(input({ shade: { alpha: 0, color: 'rgb(0, 0, 0)' } }))).toBe(false);
    });

    it('dresses a ghost with what it plays only when it plays something', () => {
        expect(peerGhostFrame(peer(), 'Dance').anim).toBe('Dance');
        expect('anim' in peerGhostFrame(peer())).toBe(false);
    });
});
