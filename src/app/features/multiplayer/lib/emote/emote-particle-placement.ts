import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Where an emote's PMD `Emote_*` particle goes when the speaker's glyph
 * bubble is up at the same time (owner 2026-09-29: "If the particle is
 * appearing while a chat bubble appears, just put the particle above the
 * bubble or to the side").
 *
 * Both the sheets and the bubble are drawn over the head — the sheets are
 * authored centred on it and reach up to 26 px above — so left where they
 * are, they overlap. The order of preference:
 *
 * 1. **No bubble** — on the head, where PMD draws it.
 * 2. **Above the bubble**, still centred over the speaker, its centre
 *    `BALANCE.emoteParticleOverBubblePx` over the bubble's top edge — which
 *    is the furthest any sheet draws below its centre, so none reaches the
 *    box.
 * 3. **Beside the bubble**, only when "above" would put the particle's top
 *    off the camera's view (a speaker at the top of the screen, or a tall
 *    multi-line bubble): level with the bubble's middle, its centre
 *    `BALANCE.emoteParticleReachPx` out from the right edge — or from the
 *    left edge, when the right would leave the view too.
 *
 * Pure, so the whole decision is specced without a scene.
 */

/** A world-px point. */
export interface WorldPoint {
    x: number;
    y: number;
}

/** The two edges of the camera's `worldView` a placement can run off. */
export interface WorldEdges {
    top: number;
    right: number;
}

/**
 * @param head   the bubble's anchor, its tail tip (`chatBubbleAnchor`)
 * @param bubble the bubble's size above that tip (`ChatBubbleManager.extentOf`)
 * @param view   what the camera shows, or null when it cannot be read
 */
export function placeEmoteParticle(
    head: WorldPoint,
    bubble: { width: number; height: number } | null,
    view: WorldEdges | null,
): WorldPoint {
    if (!bubble) return { x: head.x, y: head.y };
    const reach = BALANCE.emoteParticleReachPx;
    const top = head.y - bubble.height;

    const above = { x: head.x, y: top - BALANCE.emoteParticleOverBubblePx };
    if (!view || above.y - reach >= view.top) return above;

    const y = head.y - Math.round(bubble.height / 2);
    const right = head.x + bubble.width / 2 + reach;
    if (right + reach <= view.right) return { x: right, y };
    return { x: head.x - bubble.width / 2 - reach, y };
}
