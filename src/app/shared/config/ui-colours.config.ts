/**
 * Canvas mirrors of the semantic colour tokens in `styles.scss`.
 *
 * A Phaser text style is a string handed to a 2D canvas, which cannot
 * resolve `var(--pmd-info)`, so a scene that paints in a token's colour
 * needs the value itself. This is the ONE place that value is spelled for
 * TypeScript: a scene imports it, never restates the hex (UI audit
 * 2026-09-11 #9). `ui-colours.config.spec.ts` fails if a mirror drifts from
 * its `:root` declaration.
 *
 * CSS never imports these — a stylesheet uses the var.
 */

/** `--pmd-info`: neutral information — here, a peer's name over their ghost. */
export const PMD_INFO = '#80d8ff';

/** `--pmd-gold`: the menus' accent — here, the loading screen's progress fill. */
export const PMD_GOLD = '#ffd76a';

/**
 * The party-tag palette (doc 50 §7a.3): `pt mod 8` picks one of these for a
 * party's ghost labels and roster rows, so several parties in one world read
 * apart at a glance. Colour is never the whole mark — `party-tag.config.ts`
 * pairs every colour with a shape and a letter (WCAG 1.4.1).
 *
 * Light tints, one per hue, because every surface that paints them sits on a
 * dark ground: the world-label stroke and the dialog panels.
 * `party-tag.config.spec.ts` holds each above AA against the label stroke.
 */
export const PARTY_TAG_COLOURS = [
    '#ff8a80',
    '#ffab40',
    '#ffff8d',
    '#ccff90',
    '#84ffff',
    '#82b1ff',
    '#b388ff',
    '#ff80ab',
] as const;
