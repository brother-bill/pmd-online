import type { PlotFrame, PlotGardenFrame, PlotLotSignFrame } from '../services/camp-3d-walk.service';
import type {
    WalkChatLine,
    WalkDigFrame,
    WalkEffectFrame,
    WalkKeyedActorFrame,
    WalkPickupFrame,
    WalkStageActorFrame,
} from '../services/walk-frame';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { peerGhostFrame, roomPeers, walkExtras } from './room-frame';
import type { RoomPeerFilter, WorldActor } from './room-frame';

/** Everything `plotFrame` reads, in the outdoor plot's WORLD px — which is the frame's own space. */
export interface PlotFrameInput extends RoomPeerFilter {
    readonly terrainId: TerrainId;
    readonly leader: WorldActor & { readonly running: boolean; readonly sitting: boolean };
    /** Every peer the session knows; `roomPeers` (with the yard's '' room key) picks the ones on this plot. */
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
    /** The plot's chat bubbles as its layer floats them (`ChatBubbleManager.describe`). */
    readonly chat?: readonly WalkChatLine[];
    /** The ground pickups the plot has drawn (`CampPickupsService.available()`, ticket #3303 step 6). */
    readonly pickups?: readonly WalkPickupFrame[];
    /** A story's cast on the plot's stage (`CutsceneStage.actorFrames`); absent or empty with none playing. */
    readonly stageActors?: readonly WalkStageActorFrame[];
    /** Phaser's main camera: its centre in world px, and whether it is following the walker. */
    readonly camera: { readonly x: number; readonly y: number; readonly following: boolean };
    /** The yard and the garden's day, passed through by reference: the room's identity is the change signal. */
    readonly garden?: PlotGardenFrame;
    /** The one-shot effects playing (`WalkEffectLog.active()`); absent or empty with none. */
    readonly effects?: readonly WalkEffectFrame[];
    /** The dig-up carry's target outline while 2D shows it; absent or null otherwise. */
    readonly dig?: WalkDigFrame | null;
    /** The friend-plot slot signs standing on the camp and their words (`PlotScene.drawPlotSigns`); absent with none to say. */
    readonly lotSigns?: readonly PlotLotSignFrame[];
}

/**
 * The outdoor plot this frame, as the camp's 3D view draws it (ticket
 * #3303, step 2). Pure, like `roomFrame`: the scene gathers what it holds
 * and this decides what the renderer sees — which ghosts, and whether there
 * is a prompt at all. Unlike the room there is NO origin to subtract: the
 * camp painting is the world, so every px passes through as it stands, and
 * any height is the renderer's to apply.
 */
export function plotFrame(input: PlotFrameInput): PlotFrame {
    const { leader, prompt } = input;
    const anchor = prompt?.anchor ?? leader;
    return {
        terrainId: input.terrainId,
        leader: { ...leader },
        ghosts: roomPeers(input.peers, input).map(peerGhostFrame),
        residents: input.residents.map((resident): WalkKeyedActorFrame => ({ ...resident })),
        prompt: prompt?.visible && prompt.text.trim()
            ? { text: prompt.text, x: anchor.x, y: anchor.y }
            : null,
        chat: input.chat ?? [],
        // Only what the frame names, and copies: a node is authored config,
        // and its qty is the take's business, not the renderer's.
        pickups: (input.pickups ?? []).map(({ id, itemId, x, y }) => ({ id, itemId, x, y })),
        stageActors: (input.stageActors ?? []).map(({ id, species, variant, x, y, dir, moving, alpha }) =>
            ({ id, species, variant, x, y, dir, moving, alpha })),
        camera: { x: input.camera.x, y: input.camera.y, following: input.camera.following },
        ...(input.garden ? { garden: { yard: input.garden.yard, day: input.garden.day } } : {}),
        ...walkExtras(input, point => point),
        ...(input.lotSigns ? { lotSigns: input.lotSigns.map(({ slot, label }) => ({ slot, label })) } : {}),
    };
}

