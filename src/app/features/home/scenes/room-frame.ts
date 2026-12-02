import type { Direction8 } from '../../../shared/types/grid';
import { peerSpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { Home3dChatLine, Home3dKeyedActorFrame, Home3dRoomFrame } from '../services/home-3d-overlay.service';
import type { WalkDigFrame, WalkEffectFrame, WalkEmoteFrame, WalkPromptTarget, WalkShadeFrame } from '../services/walk-frame';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import { peerFacing } from '../../multiplayer/lib/presence-pose';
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

/** A body as the scene holds it: world px, feet, and what it plays beyond its walk and rest (`WalkActorFrame.anim`). */
export interface WorldActor {
    readonly species: string;
    readonly variant: SpriteVariant;
    readonly x: number;
    readonly y: number;
    readonly dir: Direction8;
    readonly moving: boolean;
    readonly anim?: string;
}

/**
 * What both frame builders read beyond the bodies (`walkExtras`): the
 * one-shot effects, the dig target, a story's emotes, the camera's shade,
 * and what each ghost's 2D body plays.
 */
export interface WalkExtrasInput {
    /** The one-shot effects playing (`WalkEffectLog.active()`), world px; absent or empty with none. */
    readonly effects?: readonly WalkEffectFrame[];
    /** The dig-up carry's target outline while 2D shows it, world px; absent or null otherwise. */
    readonly dig?: WalkDigFrame | null;
    /** A story's emotion glyphs up now (`CutsceneDirector.activeEmotes`), world px; absent or empty with none. */
    readonly emotes?: readonly WalkEmoteFrame[];
    /** The main camera's fade or flash (`cameraShade`); absent or null while it covers nothing. */
    readonly shade?: WalkShadeFrame | null;
    /**
     * What a ghost's 2D body plays beyond its walk and rest, by peer id
     * (`DistrictScene.bodyAnimation`): an emote's Dance, a flourish.
     */
    readonly ghostAnimation?: (peerId: string) => string | undefined;
    /**
     * Where a ghost's 2D body is drawn this frame, by peer id
     * (`DistrictScene.peerGhostDrawn`): the 2D room eases each body toward
     * its peer's last report every frame (`easeGhostToward`) and a warp
     * snaps it, so a 3D view placing the same body there glides exactly as
     * 2D does. Undefined while 2D has no body for that peer (its sheet still
     * loading): the raw report stands in.
     */
    readonly ghostDrawn?: (peerId: string) => DrawnGhostPose | undefined;
}

/** A ghost's 2D body this frame, as `WalkExtrasInput.ghostDrawn` reports it: world px, the facing and walk it plays. */
export interface DrawnGhostPose {
    readonly x: number;
    readonly y: number;
    readonly dir: Direction8;
    readonly moving: boolean;
}

/** Everything `roomFrame` reads, in the room scene's WORLD px. */
export interface RoomFrameInput extends RoomPeerFilter, WalkExtrasInput {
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
        /** What it is about, for a 3D view's outline (`WalkPromptTarget`); absent or null for nothing drawn as one object. */
        readonly target?: WalkPromptTarget | null;
    } | null;
    /** The room's chat bubbles as its layer floats them (`ChatBubbleManager.describe`). */
    readonly chat?: readonly Home3dChatLine[];
    /** The garden's day the scene draws its flowers on (`flowerLook`); absent before the first roll. */
    readonly gardenDay?: string;
}

/** World px → cell-space px (doc 58 §1.2). */
function cellSpace<T extends { x: number; y: number }>(point: T): T {
    return { ...point, x: point.x - ROOM_ORIGIN.x, y: point.y - ROOM_ORIGIN.y };
}

/**
 * A peer's ghost as a frame body, in the scene's WORLD px and its town
 * coat. The room frame moves it into cell space; the camp's (`plot-frame.ts`)
 * keeps it where it stands.
 *
 * With `drawn` (the 2D body this frame) the body stands, faces and walks as
 * 2D draws it, mid-glide between two presence reports. Without one it is the
 * raw report, which jumps from report to report (owner 2026-12-01: "very
 * choppy/laggy" in 3D, "not smooth like it is in 2d view").
 */
export function peerGhostFrame(peer: PeerPresence, anim?: string, drawn?: DrawnGhostPose): Home3dKeyedActorFrame {
    return {
        id: peer.peerId,
        species: peer.species,
        variant: peerSpriteVariant(peer, 'town'),
        x: drawn?.x ?? peer.x,
        y: drawn?.y ?? peer.y,
        // By `hd` when the peer sends one, `dir` otherwise (doc 73 §4); neither faces down.
        dir: drawn?.dir ?? peerFacing(peer) ?? 'down',
        moving: drawn?.moving ?? peer.mv === 1,
        ...(anim ? { anim } : {}),
    };
}

/**
 * The ghosts here, each where its 2D body is drawn and with what it plays
 * (`WalkExtrasInput.ghostDrawn` / `ghostAnimation`), in world px.
 */
export function ghostFrames(
    peers: readonly PeerPresence[],
    here: RoomPeerFilter,
    bodies: Pick<WalkExtrasInput, 'ghostAnimation' | 'ghostDrawn'> = {},
): Home3dKeyedActorFrame[] {
    return roomPeers(peers, here).map(peer =>
        peerGhostFrame(peer, bodies.ghostAnimation?.(peer.peerId), bodies.ghostDrawn?.(peer.peerId)));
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
        ghosts: ghostFrames(input.peers, input, input).map(cellSpace),
        residents: input.residents.map((resident): Home3dKeyedActorFrame => cellSpace(resident)),
        prompt: prompt?.visible && prompt.text.trim()
            ? { text: prompt.text, x: anchor.x, y: anchor.y, ...(prompt.target ? { target: prompt.target } : {}) }
            : null,
        chat: input.chat ?? [],
        ...walkExtras(input, cellSpace),
        ...(input.gardenDay ? { gardenDay: input.gardenDay } : {}),
    };
}

/**
 * The frame's optional one-shot effects, dig target, story emotes and
 * camera shade, the points moved into the frame's space by `place`, each
 * field present only when it has something to say: nothing playing,
 * nothing carried and no fade adds nothing to the frame. `roomFrame` and
 * `plotFrame` both build them here.
 */
export function walkExtras(
    input: Omit<WalkExtrasInput, 'ghostAnimation' | 'ghostDrawn'>,
    place: <T extends { x: number; y: number }>(point: T) => T,
): { effects?: readonly WalkEffectFrame[]; dig?: WalkDigFrame; emotes?: readonly WalkEmoteFrame[]; shade?: WalkShadeFrame } {
    const effects = input.effects?.length ? input.effects.map(effect => place({ ...effect })) : undefined;
    const dig = input.dig ? place({ x: input.dig.x, y: input.dig.y, w: input.dig.w, h: input.dig.h }) : undefined;
    const emotes = input.emotes?.length
        ? input.emotes.map(({ glyph, color, x, y }) => place({ glyph, color, x, y }))
        : undefined;
    const shade = input.shade && input.shade.alpha > 0 ? { alpha: input.shade.alpha, color: input.shade.color } : undefined;
    return {
        ...(effects ? { effects } : {}),
        ...(dig ? { dig } : {}),
        ...(emotes ? { emotes } : {}),
        ...(shade ? { shade } : {}),
    };
}

