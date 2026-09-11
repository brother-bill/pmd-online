/**
 * Guild Register presentation constants (doc 28 §2).
 *
 * The seal is a 12 px glyph AND a text label, always both. The CDN carries
 * no `icon/guild-seal` art (probed 2026-09-10, 404), so the Angular surfaces
 * draw the two-colour primitive in `RegisteredSealComponent` and the Phaser
 * surfaces — hub ghost labels, which are canvas text and cannot host an SVG
 * — use the emoji below next to the keyed word. Colour never carries the
 * state on its own anywhere.
 */

/** Canvas-text stand-in for the seal glyph (hub ghost labels). */
export const REGISTERED_SEAL_EMOJI = '🛡';

/** i18n keys for the seal's two states — one word each, keyed in en/es/ja. */
export const REGISTERED_LABEL_KEY = 'story.register.seal.registered';
export const UNREGISTERED_LABEL_KEY = 'story.register.seal.unregistered';
