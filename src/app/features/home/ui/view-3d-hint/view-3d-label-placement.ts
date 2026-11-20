import { boundPromptLabel } from '../../../../core/services/input/input-device.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HOME_3D_WALK } from '../../config/home-3d-walk.config';

/**
 * How much of a sign's words show with the leader `cells` from the sign
 * (owner 2026-11-20: not three permanent boxes over the scene): all of them
 * within `full`, none from `gone`, a straight ramp between, in steps of
 * `step`, so a walk across the ramp is a few change-detection passes.
 */
export function signLabelFade(
    cells: number,
    full: number = HOME_3D_WALK.signLabelFullCells,
    gone: number = HOME_3D_WALK.signLabelGoneCells,
    step: number = HOME_3D_WALK.labelFadeStep,
): number {
    if (!Number.isFinite(cells) || cells >= gone) return 0;
    if (cells <= full) return 1;
    const ramp = (gone - cells) / (gone - full);
    // Whole steps, then off the float noise a step of 0.1 leaves (0.7000000000000001).
    return Math.round(Math.round(ramp / step) * step * 1000) / 1000;
}

/**
 * Whether the walk-up prompt up now names this sign: the plot words a
 * sign's prompt with the sign's own words (`PlotScene.anchorLabel`), so the
 * sign steps aside rather than say them twice, one over the other.
 */
export function signAimed(promptText: string | null | undefined, signLabel: string): boolean {
    return !!promptText && boundPromptLabel(promptText) === signLabel;
}

/**
 * One label em in CSS px: what `app-view-3d-label` resolves its host font
 * size to beside the canvas, from the same three numbers. For a clearance
 * the view measures in the label's own ems (`labelLeaderClearanceEm`).
 */
export function labelEmPx(magnification: number, textScale: number, hudTextFloorPx = 12): number {
    const magnified = Number.isFinite(magnification) && magnification > 0 ? 12 * magnification : 0;
    return Math.max(BALANCE.canvasTextMinCssPx * textScale, hudTextFloorPx, magnified);
}

/** `labelEmPx` for this document as it stands: its published `--ui-magnification`, and the player's text size. */
export function documentLabelEmPx(doc: Document, textScale: number): number {
    const root = doc.documentElement;
    const read = (name: string) => Number.parseFloat(doc.defaultView?.getComputedStyle(root).getPropertyValue(name) ?? '');
    const floor = read('--pmd-hud-text-floor');
    return labelEmPx(read('--ui-magnification'), textScale, Number.isFinite(floor) ? floor : 12);
}
