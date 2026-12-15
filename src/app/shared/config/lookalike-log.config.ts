/**
 * The lines the lookalike items say (doc 06 §3.12, #6643): the vocabulary
 * every lookalike effect block reads, so none of them edits the language
 * packs for lookalike text. Each is a key with a row in en, es and ja
 * (`lookalike-log.config.spec.ts`); an item name is a param, never part of
 * a line (item names stay English data, #5348).
 */
export const LOOKALIKE_LOG = {
    /** Oren Berry: `{ name, item, amount }`. */
    hurt: 'dungeon.log.lookalike.hurt',
    /** Via Seed, before the warp's own `dungeon.log.item.warped`: `{ name }`. */
    seeYa: 'dungeon.log.lookalike.see-ya',
    /**
     * Gone Pebble's scene, in order, each `{ name, item }` (`tears` and
     * `resolve` read only `name`). The Endure after it is the status's own
     * `dungeon.log.status.enduring.applied`.
     */
    sob: [
        'dungeon.log.lookalike.sob.look',
        'dungeon.log.lookalike.sob.tears',
        'dungeon.log.lookalike.sob.resolve',
    ],
    /** Mix Elixir or Gravelyrock, eaten by the wrong species: `{ name, item }`. */
    nothingFor: 'dungeon.log.lookalike.nothing-for',
    reviser: {
        /** `{ name, item }`. */
        revived: 'dungeon.log.lookalike.reviser.revived',
        /** `{ name }`. */
        laughing: 'dungeon.log.lookalike.reviser.laughing',
        /** `{ item, result }`: the Reviser Seed's name, the Plain Seed's. */
        plain: 'dungeon.log.lookalike.reviser.plain',
    },
    dough: {
        /** `{ name, item }`. */
        eaten: 'dungeon.log.lookalike.dough.eaten',
        /** On arriving at the floor after: no params. */
        nextFloor: 'dungeon.log.lookalike.dough.next-floor',
        /** Eaten in Aegis Cave: `{ item }`. */
        aegis: 'dungeon.log.lookalike.dough.aegis',
    },
    /** No-Slip Cap, an item in the bag gone sticky: `{ item }`. */
    sticky: 'dungeon.log.lookalike.sticky',
} as const;

/**
 * The minimap's notice for a leader holding Y-Ray Specs, beside the
 * Blinker's `story.dungeon.status.blinker-map`.
 */
export const Y_RAY_MAP_NOTICE = 'story.dungeon.status.y-ray-map';
