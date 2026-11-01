import { DIR_ORDER } from '../../../shared/lib/dungeon/grid-util';
import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { peerSpriteVariant } from '../../../shared/lib/dungeon/dungeon-player/sprite-variant';
import type { SpriteVariant } from '../../../shared/lib/dungeon/dungeon-player/sprite-variant';
import type { Home3dChatLine, Home3dKeyedActorFrame, Home3dRoomFrame } from '../../services/home/home-3d-overlay.service';
import type { PeerPresence } from '../../services/party/party-session.service';
import { ROOM_ORIGIN } from './room-map';

/** Where a room-scene peer is: whose plot, and which room on it. */
export interface RoomPeerFilter {
    /** The plot's key (`VisitService.plotKey()`): its OWNER's peer id. */
    readonly plotKey: string;
    readonly selfId: string;
    /** The room as presence names it: a saved room id, 'tent', or '' for the yard. */
    readonly roomKey: string;
}

/**
 * The peers whose ghost belongs in this room (doc 22 §6.1's ghost rule): on
 * this plot, in this room, and not us. `PlotScene.peersHere` and the 3D
 * frame both read it, so the two views can never show different company.
 */
export function roomPeers(peers: readonly PeerPresence[], here: RoomPeerFilter): PeerPresence[] {
    return peers.filter(
        peer =>
            peer.location === 'plot' &&
            (peer.homeOwner ?? '') === here.plotKey &&
            peer.peerId !== here.selfId &&
            (peer.homeRoom ?? '') === here.roomKey,
    );
}

/** A body as the scene holds it: world px, feet. */
export interface WorldActor {
    readonly species: string;
    readonly variant: SpriteVariant;
    readonly x: number;
    readonly y: number;
    readonly dir: Direction8;
    readonly moving: boolean;
}

/** Everything `roomFrame` reads, in the room scene's WORLD px. */
export interface RoomFrameInput extends RoomPeerFilter {
    readonly leader: WorldActor & { readonly running: boolean; readonly sitting: boolean };
    /** Every peer the session knows; `roomPeers` picks the ones here. */
    readonly peers: readonly PeerPresence[];
    readonly residents: readonly (WorldActor & { readonly id: string })[];
    /**
     * The walk-up prompt as `updatePrompt` left it: its text, whether it is
     * showing, and the point it names (null: it rides on the leader).
     */
    readonly prompt: {
        readonly text: string;
        readonly visible: boolean;
        readonly anchor: { readonly x: number; readonly y: number } | null;
    } | null;
    /** The room's chat bubbles as its layer floats them (`ChatBubbleManager.describe`). */
    readonly chat?: readonly Home3dChatLine[];
}

/** World px → cell-space px (doc 58 §1.2). */
function cellSpace<T extends { x: number; y: number }>(point: T): T {
    return { ...point, x: point.x - ROOM_ORIGIN.x, y: point.y - ROOM_ORIGIN.y };
}

/** Presence's `dir` is a bare string on the wire; anything else faces down. */
function direction(dir: string | undefined): Direction8 {
    return DIR_ORDER.find(candidate => candidate === dir) ?? 'down';
}

/**
 * A peer's ghost as a frame body, in the scene's WORLD px and its town
 * coat. The room frame moves it into cell space; the camp's (`plot-frame.ts`)
 * keeps it where it stands.
 */
export function peerGhostFrame(peer: PeerPresence): Home3dKeyedActorFrame {
    return {
        id: peer.peerId,
        species: peer.species,
        variant: peerSpriteVariant(peer, 'town'),
        x: peer.x,
        y: peer.y,
        dir: direction(peer.dir),
        moving: peer.mv === 1,
    };
}

/**
 * The room this frame, as the 3D view draws it (doc 58 §1.2). Pure: the
 * scene gathers what it holds and this decides what the renderer sees —
 * which ghosts, where in cell space, and whether there is a prompt at all.
 * A prompt the 2D room is not showing (UI captured, nothing in reach) is
 * null here too.
 */
export function roomFrame(input: RoomFrameInput): Home3dRoomFrame {
    const leader = cellSpace(input.leader);
    const prompt = input.prompt;
    const anchor = prompt?.anchor ? cellSpace(prompt.anchor) : leader;
    return {
        roomId: input.roomKey,
        leader,
        ghosts: roomPeers(input.peers, input).map(peer => cellSpace(peerGhostFrame(peer))),
        residents: input.residents.map((resident): Home3dKeyedActorFrame => cellSpace(resident)),
        prompt: prompt?.visible && prompt.text.trim()
            ? { text: prompt.text, x: anchor.x, y: anchor.y }
            : null,
        chat: input.chat ?? [],
    };
}
