/**
 * The room the Colosseum's overlay leaves the picture, in design px (1080
 * tall, as wide as the canvas). The 2D camera (`ColosseumScene.view`) and the
 * 3D one (`Colosseum3dViewComponent.viewRect`) both frame the fight in it, so
 * a switch between them never moves the fight under a panel.
 */

/** The top bar. */
const HUD_TOP_PX = 72;
/** The scoreboard, while a bout plays. */
const HUD_SCOREBOARD_PX = 132;
/** The column on the right: the run's step, the result, the kit and the log. */
const HUD_SIDE_PANEL_PX = 656;
/** The hop-in's order panel, over the scoreboard, while the bout waits on it. */
const HUD_HOP_PANEL_PX = 370;
/** The placement panel's column on the right. */
const PLACEMENT_PANEL_PX = 440;
/**
 * The Champion screen, along the foot of the arena. A phone on its side
 * magnifies the HUD more than the canvas, so the same screen takes more.
 */
const CHAMPION_PX = 570;
const CHAMPION_SIDEWAYS_PX = 700;
/** What stays clear under the picture when no scoreboard is up. */
const HUD_FOOT_PX = 16;

export interface HudRoomState {
    /** `champion`: the Final is won, and its screen is up (doc 64 polish, finding 3). */
    readonly stage: 'ready' | 'watching' | 'placing' | 'champion';
    /** The kit or the log is open. */
    readonly panel: boolean;
    /** The bout waits on the hop-in. */
    readonly hop: boolean;
    /**
     * A phone held upright, where the top bar, the scoreboard and the panels
     * are all under the canvas (`colosseum-sheet.scss`): nothing is left over
     * the picture, so the fight has all of it.
     */
    readonly upright: boolean;
    /** A phone held on its side. */
    readonly sideways: boolean;
}

export function hudRoom(state: HudRoomState, canvas: { w: number; h: number }): { x: number; y: number; w: number; h: number } {
    if (state.upright) return { x: 0, y: HUD_FOOT_PX, w: canvas.w, h: canvas.h - 2 * HUD_FOOT_PX };
    const watching = state.stage === 'watching';
    let side = 0;
    let bottom = watching ? HUD_SCOREBOARD_PX : HUD_FOOT_PX;
    if (state.stage === 'champion' && !state.panel) bottom = state.sideways ? CHAMPION_SIDEWAYS_PX : CHAMPION_PX;
    else if (state.stage === 'placing') side = PLACEMENT_PANEL_PX;
    else if (!watching || state.panel) side = HUD_SIDE_PANEL_PX;
    if (watching && state.hop) bottom += HUD_HOP_PANEL_PX;
    return { x: 0, y: HUD_TOP_PX, w: canvas.w - side, h: canvas.h - HUD_TOP_PX - bottom };
}
