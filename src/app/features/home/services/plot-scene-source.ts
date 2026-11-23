import type { TerrainId } from '../../../shared/config/terrain-registry';
import type { Cell, PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { Home3dYardHouse } from './home-3d-yard-house';
import type {
    WalkChatLine,
    WalkDigFrame,
    WalkEffectFrame,
    WalkEmoteFrame,
    WalkKeyedActorFrame,
    WalkLeaderFrame,
    WalkPickupFrame,
    WalkPromptFrame,
    WalkShadeFrame,
    WalkStageActorFrame,
} from './walk-frame';

/*
 * The outdoor camp's rendering contract (ticket #3303): the facts and the
 * frame a camp source hands the 3D view, and the source itself. Types only,
 * so both `Camp3dWalkService` (the camp walk's source) and
 * `Home3dOverlayService` (the docked editor's, doc 77 Option A) can import it
 * without an import cycle between them (`scripts/check-import-cycles.mjs`).
 */

/** A point in plot-world px: the camp painting's own pixels. */
export interface PlotPoint {
    readonly x: number;
    readonly y: number;
}

/**
 * Where a click (or a tap) on the camp's 3D canvas landed, for the plot's
 * click to walk (owner 2026-11-21): `point` is the ground under it, or the
 * walk-up point of what it hit (the house's door, a sign, a pickup), in plot
 * px; `piece` is the yard piece it hit, by instance id, or null.
 */
export interface PlotTap {
    readonly point: PlotPoint;
    readonly piece: string | null;
}

/**
 * Where a click (or a tap) on the room's 3D walk canvas landed: the cell
 * under it (`cell`, the anchor of the piece hit, if one was), the floor
 * point itself in room tiles (`point`, fractional), and the piece hit, by
 * instance id, or null.
 */
export interface RoomTap {
    readonly cell: Cell;
    readonly point: Cell;
    readonly piece: string | null;
}

/**
 * A way off the camp (owner playtest 2026-11-13), in plot-world px: the
 * trigger the 2D walker leaves by, the road patch leading into it and the
 * way it points — the plot's `ExitSign`s (`district-exit-signs.ts`), so the
 * 3D view draws exactly what the 2D map draws and fires on.
 */
export interface PlotExitFact {
    readonly dir: 'left' | 'right' | 'up' | 'down';
    readonly trigger: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
    readonly path: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/**
 * A friend-plot slot's sign on the camp (doc 22 §6.4; doc 76 P4): where
 * the 2D road stands it, in plot-world px (`friendPlotSigns`), and the
 * words painted over it (`PlotScene.plotSignLabel`: "For sale", or the
 * holder's team). `label` is null while the 2D sign is not standing: the
 * road not read yet, or a camp that shows no slots.
 */
export interface PlotLotSignFact extends PlotPoint {
    readonly slot: number;
    readonly label: string | null;
}

/** A slot sign standing on the 2D camp this frame, with the words it reads now (`PlotFrame.lotSigns`). */
export interface PlotLotSignFrame {
    readonly slot: number;
    readonly label: string;
}

/**
 * What only the outdoor plot SCENE knows about the camp on screen, read once
 * when the 3D view opens (ticket #3303, step 2). Every position is
 * plot-world px — the painting's pixels, never cell space — and height is
 * the renderer's to apply (B3D-3/9), never written here.
 *
 *  - `painting`: the camp's below-player art — its texture key in the game,
 *    its CDN-relative path (null for a camp with no painting), and the
 *    map's size in px.
 *  - `yardOrigin`: top-left of the yard grid (`base-ground.ts`); `yard` is
 *    the yard room with its placed pieces, or null without one.
 *  - `house`: the structure standing on its door (`home3dYardHouse`), its
 *    door in plot-world px. Null when its sheet has not landed.
 *  - `sign`: the road sign's point, or null on a map that authors none.
 *  - `dressing`: the camp's own pieces that stand (`camp-dressing.config.ts`,
 *    the Forest's campfire), on the yard's grid like `yard.placed`; the
 *    view draws them with the yard's builders. Absent or empty: none.
 *  - `exits`: the ways off the camp (`PlotExitFact`): a dirt trail down
 *    each road patch and a marker on each trigger. Absent or empty: none
 *    (a friend plot's lot view has no road of its own).
 *  - `lotSigns`: every friend-plot slot the camp's map carries a point for
 *    (`PlotLotSignFact`), with its words as the facts were read. Which of
 *    them stand, and what they say, follows the frame (`PlotFrame.lotSigns`).
 *    Absent or empty: none (a friend plot's lot view).
 *  - `stations`: every point the map lets a player walk up to or arrive
 *    on (`campStations`: the map's stations but the house, whose door is
 *    the yard's, and its arrival spot), so a 3D view keeps its tall cover
 *    off them (the wild flowers, `campFlowerKeepOut`). Absent: none known.
 *  - `wares`: where Sudowoodo's stand stands on the owner's own camp, its
 *    model's middle, in front of where he stands (`waresStandPoint`, in
 *    `wares-stall.ts`). Sudowoodo himself is a body in the frame
 *    (`PlotFrame.residents`), behind it.
 *    Absent or null: no stall (a visit, a lot view).
 *
 * A LOCAL rendering contract: none of this is saved or sent, and it is
 * static for a staging — nothing in it ticks.
 */
export interface PlotFacts {
    readonly terrainId: TerrainId;
    readonly painting: {
        readonly key: string;
        readonly image: string | null;
        readonly w: number;
        readonly h: number;
    };
    readonly yardOrigin: PlotPoint;
    readonly yard: RoomLayout | null;
    readonly house: Home3dYardHouse | null;
    readonly sign: PlotPoint | null;
    readonly dressing?: readonly PlacedItem[];
    readonly exits?: readonly PlotExitFact[];
    readonly lotSigns?: readonly PlotLotSignFact[];
    readonly stations?: readonly PlotPoint[];
    readonly wares?: PlotPoint | null;
}

/**
 * The yard's garden as the 2D camp has it this frame (F3 Garden panel,
 * owner request 2026-11-04). `PlotFacts.yard` is read once per staging, so
 * a bed planted, watered or grown under an open 3D view needs this to show:
 *
 *  - `yard`: the yard room as the scene holds it. Compared by IDENTITY — the
 *    editor store replaces the room object on every write and keeps it
 *    otherwise — so a new object is a changed yard, and nothing is copied.
 *  - `day`: the garden's day (a flower watered on it wears the damp look).
 */
export interface PlotGardenFrame {
    readonly yard: RoomLayout | null;
    readonly day: string | null;
}

/**
 * What the outdoor plot is showing RIGHT NOW (ticket #3303, step 2), read by
 * the camp's 3D view once per animation frame — `Home3dRoomFrame`'s twin
 * for the camp. Plot-world px throughout, the painting's own pixels.
 *
 *  - `leader`: our walker; `sitting` the yard's seat verb, `running` the
 *    sprint while moving.
 *  - `ghosts`: the party-mates on THIS plot, filtered exactly as the plot's
 *    own ghosts are (`roomPeers`), each in its town coat.
 *  - `residents`: the bodies the plot stands that are not ours: the room's
 *    residents, and Sudowoodo behind his stall on the owner's camp.
 *  - `prompt`: the walk-up prompt, or null whenever the 2D prompt is hidden.
 *  - `chat`: the lines floating over the walker and the ghosts.
 *  - `pickups`: the ground pickups the 2D camp has drawn (step 6), each
 *    with its material, gone the frame after it is taken.
 *  - `stageActors`: a story's cast on the plot's `CutsceneStage`, empty
 *    with no story playing (B3D-12).
 *  - `camera`: Phaser's main camera — its centre, and whether it follows
 *    the walker or a cutscene has panned it away (B3D-12).
 *  - `garden`: the yard room and the garden's day, so the view can restage
 *    the yard when either changes (`PlotGardenFrame`).
 *  - `effects`: the one-shot effects playing (a bell's ring, a watering),
 *    each listed for its lifetime under a rising id (`WalkEffectFrame`);
 *    absent while none plays.
 *  - `dig`: the dig-up carry's target outline while 2D shows it, else absent.
 *  - `lotSigns`: the friend-plot slot signs standing on the 2D camp, each
 *    with the words it reads now (a slot sold, its holder renamed); absent
 *    from a source that has none, where the facts' words stand.
 *  - `emotes`: a story's emotion glyphs up over a body (`WalkEmoteFrame`),
 *    absent while none shows.
 *  - `shade`: the main camera's fade or flash (`WalkShadeFrame`): sleep's
 *    fade to black, a story's fade to white. Absent while it covers nothing.
 *
 * A body's `anim` (`WalkActorFrame`) is what its 2D sprite plays beyond its
 * walk and rest: an emote's Dance on the walker or a ghost.
 */
export interface PlotFrame {
    readonly terrainId: TerrainId;
    readonly leader: WalkLeaderFrame;
    readonly ghosts: readonly WalkKeyedActorFrame[];
    readonly residents: readonly WalkKeyedActorFrame[];
    readonly prompt: WalkPromptFrame | null;
    readonly chat: readonly WalkChatLine[];
    readonly pickups: readonly WalkPickupFrame[];
    readonly stageActors: readonly WalkStageActorFrame[];
    readonly camera: PlotPoint & { readonly following: boolean };
    /** The yard's garden this frame (`PlotGardenFrame`); absent from a source that has none. */
    readonly garden?: PlotGardenFrame;
    /** The one-shot effects playing this frame; absent while none plays. */
    readonly effects?: readonly WalkEffectFrame[];
    /** The dig-up carry's target outline; absent while 2D shows none. */
    readonly dig?: WalkDigFrame;
    /** The slot signs standing this frame and their words; absent from a source that has none. */
    readonly lotSigns?: readonly PlotLotSignFrame[];
    /** A story's emotion glyphs up this frame; absent while none shows. */
    readonly emotes?: readonly WalkEmoteFrame[];
    /** The main camera's fade or flash; absent while it covers nothing. */
    readonly shade?: WalkShadeFrame;
}

/**
 * What the outdoor plot registers (`attachSource`): the facts read once
 * when the view opens, and the frame read every animation frame. `frame()`
 * is null while the scene has no walker to report.
 */
export interface PlotSceneSource {
    facts(): PlotFacts;
    frame(): PlotFrame | null;
    /**
     * The yard's garden this frame when `frame()` cannot carry it: the
     * docked editor's source (`Home3dOverlayService.attachYardCamp`, doc 77
     * §2.2) has no walker, so its `frame()` is null, and the camp still
     * restages the yard on each commit through this. Null when there is no
     * yard to report. The camp walk's sources leave it unset: their
     * `PlotFrame.garden` already carries it.
     */
    garden?(): PlotGardenFrame | null;
    /**
     * A one-finger tap or a click on the 3D canvas (doc 77 §6, W2), which
     * hides the Phaser canvas and so its pointer: a seated leader stands up,
     * and otherwise the leader walks to what it landed on (`PlotTap`), or
     * stays put for null (it missed the ground).
     */
    tap?(at: PlotTap | null): void;
    /**
     * The right button held over the 3D canvas, at the ground point under
     * it: the leader turns to face it without a step (the dungeon's rule).
     */
    face?(at: PlotPoint): void;
    /**
     * The main camera's fade or flash right now (`cameraShade`), read once
     * by `Camp3dWalkService.leavePlot` as the source goes. Phaser sets a
     * fade-out's alpha to 1 in the same step that emits FADE_OUT_COMPLETE,
     * and the road home leaves on that event, so no frame the view drew
     * ever carried the 1: its shade stopped at the step before (0.97 on
     * the operator's run, 2026-11-22). This is that last step. Null while
     * the camera covers nothing.
     */
    shade?(): WalkShadeFrame | null;
}
