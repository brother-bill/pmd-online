import { describe, expect, it } from 'vitest';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import { plotFrame } from './plot-frame';
import type { PlotFrameInput } from './plot-frame';
import { roomPeers } from './room-frame';

function peer(over: Partial<PeerPresence> = {}): PeerPresence {
    return {
        peerId: 'mate',
        name: 'Mate',
        species: 'Eevee',
        badge: '',
        floor: 0,
        hp: 1,
        maxHp: 1,
        x: 340,
        y: 264,
        location: 'plot',
        homeOwner: 'owner',
        homeRoom: '',
        dir: 'left',
        mv: 1,
        lastSeen: 0,
        ...over,
    };
}

function input(over: Partial<PlotFrameInput> = {}): PlotFrameInput {
    return {
        plotKey: 'owner',
        selfId: 'me',
        roomKey: '',
        terrainId: 'forest',
        leader: {
            species: 'Pikachu',
            variant: { shiny: true },
            x: 488,
            y: 336,
            dir: 'up-right',
            moving: true,
            running: false,
            sitting: false,
        },
        peers: [],
        residents: [],
        prompt: null,
        camera: { x: 480, y: 300, following: true },
        ...over,
    };
}

describe('plotFrame (ticket #3303, step 2)', () => {
    it('passes every body through in plot-world px — the painting is the world, there is no origin', () => {
        const frame = plotFrame(input({
            peers: [peer()],
            residents: [{ id: 'r1', species: 'Bulbasaur', variant: {}, x: 24, y: 72, dir: 'right', moving: false }],
        }));

        expect(frame.terrainId).toBe('forest');
        expect(frame.leader).toEqual({
            species: 'Pikachu',
            variant: { shiny: true },
            x: 488,
            y: 336,
            dir: 'up-right',
            moving: true,
            running: false,
            sitting: false,
        });
        expect(frame.ghosts).toEqual([{
            id: 'mate', species: 'Eevee', variant: {}, x: 340, y: 264, dir: 'left', moving: true,
        }]);
        expect(frame.residents).toEqual([{
            id: 'r1', species: 'Bulbasaur', variant: {}, x: 24, y: 72, dir: 'right', moving: false,
        }]);
        // Copies, never the scene's own objects: a renderer that keeps a frame
        // must not watch the walker move under it.
        const source = input();
        expect(plotFrame(source).leader).not.toBe(source.leader);
    });

    it('reports the leader sitting and running as the yard holds them', () => {
        const leader = { ...input().leader, moving: false, sitting: true };
        expect(plotFrame(input({ leader })).leader.sitting).toBe(true);
        expect(plotFrame(input({ leader: { ...leader, sitting: false, moving: true, running: true } })).leader)
            .toMatchObject({ sitting: false, running: true });
    });

    it("draws only the ghosts the plot's own peersHere draws: this plot, outdoors, never us", () => {
        const here = peer({ peerId: 'here' });
        const older = peer({ peerId: 'older-peer', homeRoom: undefined });
        const peers = [
            here,
            older,
            peer({ peerId: 'me' }),
            peer({ peerId: 'other-plot', homeOwner: 'somebody-else' }),
            peer({ peerId: 'indoors', homeRoom: 'main' }),
            peer({ peerId: 'in-the-tent', homeRoom: 'tent' }),
            peer({ peerId: 'in-town', location: 'hub' }),
        ];
        const frame = plotFrame(input({ peers }));
        // The yard's room key is '', and an older peer with no room field stands there too.
        expect(frame.ghosts.map(ghost => ghost.id)).toEqual(['here', 'older-peer']);
        expect(roomPeers(peers, input())).toEqual([here, older]);
    });

    it('dresses a ghost in its town coat and faces down when its dir is junk', () => {
        const [ghost] = plotFrame(input({
            peers: [peer({ shiny: 1, mega: 'Mega', dir: 'sideways', mv: 0 })],
        })).ghosts;
        // Town never shows a mega (`MegaRule`), only the coat.
        expect(ghost.variant).toEqual({ shiny: true });
        expect(ghost.dir).toBe('down');
        expect(ghost.moving).toBe(false);
    });

    it('shows the prompt only when the 2D camp does, at its anchor in plot px', () => {
        const shown = { text: '[E] Sign', visible: true, anchor: { x: 556, y: 404 } };
        expect(plotFrame(input({ prompt: shown })).prompt).toEqual({ text: '[E] Sign', x: 556, y: 404 });
        // No anchor: it rides on the leader (the yard's stool, standing up).
        expect(plotFrame(input({ prompt: { ...shown, anchor: null } })).prompt)
            .toEqual({ text: '[E] Sign', x: 488, y: 336 });
        // Hidden — a dialog has the input, or nothing is in reach.
        expect(plotFrame(input({ prompt: { ...shown, visible: false } })).prompt).toBeNull();
        expect(plotFrame(input({ prompt: { ...shown, text: '  ' } })).prompt).toBeNull();
        expect(plotFrame(input({ prompt: null })).prompt).toBeNull();
    });

    it('carries what the prompt is about, for the 3D outline, and nothing for a prompt about no one object', () => {
        const shown = { text: '[E] Door', visible: true, anchor: { x: 556, y: 404 } };
        expect(plotFrame(input({ prompt: { ...shown, target: { kind: 'house' } } })).prompt)
            .toEqual({ text: '[E] Door', x: 556, y: 404, target: { kind: 'house' } });
        expect(plotFrame(input({ prompt: { ...shown, target: { kind: 'lot', slot: 2 } } })).prompt?.target).toEqual({ kind: 'lot', slot: 2 });
        expect(plotFrame(input({ prompt: { ...shown, target: null } })).prompt).not.toHaveProperty('target');
        // A hidden prompt outlines nothing either.
        expect(plotFrame(input({ prompt: { ...shown, visible: false, target: { kind: 'sign' } } })).prompt).toBeNull();
    });

    it("carries the 2D camp's chat lines through for the view to hang (doc 23 §2)", () => {
        const chat = [{ speaker: 'self', text: 'nice camp' }, { speaker: 'p-bob', text: 'thanks' }];
        expect(plotFrame(input({ chat })).chat).toEqual(chat);
        expect(plotFrame(input()).chat).toEqual([]);
    });

    it('lists the ground pickups the camp has drawn, by id, item and plot px (#3303 step 6)', () => {
        const node = { id: 'fallen-branch', itemId: 'wood', qty: 1, x: 352, y: 152 };
        const frame = plotFrame(input({ pickups: [node, { id: 'twig-pile', itemId: 'twigs', x: 160, y: 360 }] }));
        expect(frame.pickups).toEqual([
            { id: 'fallen-branch', itemId: 'wood', x: 352, y: 152 },
            { id: 'twig-pile', itemId: 'twigs', x: 160, y: 360 },
        ]);
        // A copy that names only the frame's fields: never the node itself.
        expect(frame.pickups[0]).not.toBe(node);
        expect(frame.pickups[0]).not.toHaveProperty('qty');
        // None drawn (a visit, a camp with no nodes, every one taken): an empty list.
        expect(plotFrame(input()).pickups).toEqual([]);
        expect(plotFrame(input({ pickups: [] })).pickups).toEqual([]);
    });

    it("carries the main camera's centre and whether it follows, for B3D-12", () => {
        expect(plotFrame(input()).camera).toEqual({ x: 480, y: 300, following: true });
        const panned = { x: 120, y: 90, following: false };
        const frame = plotFrame(input({ camera: panned }));
        expect(frame.camera).toEqual(panned);
        expect(frame.camera).not.toBe(panned);
    });

    it("carries a story's cast as copies of the frame's fields, none with no story on (B3D-12)", () => {
        const actor = {
            id: '2', species: 'Lopunny', variant: { shiny: true }, x: 210, y: 180, dir: 'left' as const, moving: true, alpha: 0.4,
            // Anything else the stage holds stays the stage's.
            sprite: {},
        };
        const frame = plotFrame(input({ stageActors: [actor] }));
        expect(frame.stageActors).toEqual([
            { id: '2', species: 'Lopunny', variant: { shiny: true }, x: 210, y: 180, dir: 'left', moving: true, alpha: 0.4 },
        ]);
        expect(frame.stageActors[0]).not.toBe(actor);
        expect(plotFrame(input()).stageActors).toEqual([]);
    });

    it('passes the one-shot effects and the dig target through in plot px, as copies', () => {
        const ring = { id: 7, kind: 'ring' as const, instanceId: 'bell-1', x: 210, y: 180, startedMs: 1234 };
        const water = { id: 8, kind: 'water' as const, instanceId: 'rose-2', x: 96, y: 120, startedMs: 1300 };
        const dig = { x: 64, y: 96, w: 32, h: 16 };
        const frame = plotFrame(input({ effects: [ring, water], dig }));
        expect(frame.effects).toEqual([ring, water]);
        expect(frame.effects?.[0]).not.toBe(ring);
        expect(frame.dig).toEqual(dig);
        expect(frame.dig).not.toBe(dig);
    });

    it('passes the standing slot signs and their words through as copies, and none from a source with none (doc 76 P4)', () => {
        const sold = { slot: 1, label: 'Team Ember' };
        const frame = plotFrame(input({ lotSigns: [{ slot: 0, label: 'For sale: plot 1' }, sold] }));
        expect(frame.lotSigns).toEqual([{ slot: 0, label: 'For sale: plot 1' }, sold]);
        expect(frame.lotSigns?.[1]).not.toBe(sold);
        // An empty list is said: the road stands no sign now.
        expect(plotFrame(input({ lotSigns: [] })).lotSigns).toEqual([]);
        expect('lotSigns' in plotFrame(input())).toBe(false);
    });

    it('adds no effects and no dig target while nothing plays and nothing is carried', () => {
        for (const frame of [plotFrame(input()), plotFrame(input({ effects: [], dig: null }))]) {
            expect('effects' in frame).toBe(false);
            expect('dig' in frame).toBe(false);
        }
    });
});

describe('plotFrame: what the scene draws as Phaser objects (2026-11-18 parity audit, gaps 5 and 7)', () => {
    it("carries the walker's and a ghost's 2D animation, a story's glyphs and the camera's fade, in plot px", () => {
        const frame = plotFrame(input({
            leader: { ...input().leader, anim: 'Dance' },
            peers: [peer()],
            ghostAnimation: () => 'Pose',
            emotes: [{ glyph: '?', color: '#ffffff', x: 300, y: 260 }],
            shade: { alpha: 1, color: 'rgb(0, 0, 0)' },
        }));
        expect(frame.leader.anim).toBe('Dance');
        expect(frame.ghosts[0].anim).toBe('Pose');
        expect(frame.emotes).toEqual([{ glyph: '?', color: '#ffffff', x: 300, y: 260 }]);
        expect(frame.shade).toEqual({ alpha: 1, color: 'rgb(0, 0, 0)' });
    });

    it('adds none of them with nothing to say', () => {
        const frame = plotFrame(input());
        expect('anim' in frame.leader).toBe(false);
        expect('emotes' in frame).toBe(false);
        expect('shade' in frame).toBe(false);
    });
});
