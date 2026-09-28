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
