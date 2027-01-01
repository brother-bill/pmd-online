import type { Direction8 } from '../../../shared/types/grid';
import { peerSpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { Home3dKeyedActorFrame } from '../services/home-3d-frame';
import type { WalkDigFrame, WalkEffectFrame, WalkEmoteFrame, WalkShadeFrame } from '../services/walk-frame';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import { peerFacing } from '../../multiplayer/lib/presence-pose';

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
     * (`DistrictScene.peerGhostDrawn`): the 2D room draws each body between
     * its peer's reports every frame (`GhostTrack`) and a warp snaps it, so
     * a 3D view placing the same body there glides exactly as 2D does.
     * Undefined while 2D has no body for that peer (its sheet still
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

