/**
 * Alakazam's hand (doc 70 A3-7e, doc 71 §1): the dotted red road he draws on
 * the map, `the-map-road` (`regions.config.ts`, `STORY_ROADS`). ONE style,
 * shared by the cutscene's map (`story-map-overlay.component.ts`, where he
 * draws it) and the Gate map's story layer (`story-route-layer.component.ts`,
 * where Act 4's segment is that road), so the two never drift apart.
 *
 * Big round dots far apart (`2 30` at 18 px) over a pale under-stroke. The
 * story layer's other segments are a thin trail (`2 22` at 8 to 10 px, no
 * under-stroke), so Act 4's road differs from them by its dash and weight as
 * well as its color (WCAG 1.4.1). A spec holds the two dashes apart.
 *
 * Design space: lengths are stage px of the 1920x1080 painting, which both
 * maps draw under their own transform. No backticks in this string: one ends
 * the literal (CLAUDE.md, "A backtick inside a template: or styles:").
 */

/** The hand's ink. */
export const ALAKAZAM_HAND_INK = '#a8322a';

/** The hand's dash, read by the spec that holds it apart from the trail's. */
export const ALAKAZAM_HAND_DASH = '2 30';

/** The story layer's trail (`story-route-layer.component.ts`): every other segment's dash. */
export const STORY_TRAIL_DASH = '2 22';

/** `.hand-road` (the dots) and `.hand-road-under` (the pale stroke beneath them). */
export const ALAKAZAM_HAND_STYLES = `
    .hand-road {
        fill: none;
        stroke: ${ALAKAZAM_HAND_INK};
        stroke-width: 18;
        stroke-linecap: round;
        stroke-dasharray: ${ALAKAZAM_HAND_DASH};
    }

    .hand-road-under {
        fill: none;
        stroke: #fff4d6;
        stroke-width: 30;
        stroke-opacity: 0.35;
    }
`;
