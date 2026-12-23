// The three arrows the owner picks from, the word that goes with them, and the
// angles the map may turn them to. Read by `check.mjs` (what a drawing must
// match) and `on-map.mjs` (where it stands). `ink` and `tip` are the drawing's
// own pixels in its 24x32 frame; `TIP_AT` is stage px from the region ring's
// center (one drawing pixel is 3 stage px; the ring's radius is 60, the white
// scope ring's 78 and the story halo's about 91, so the tip stops at 96).

/** The arrow's rim, and the word's: a light line that reads on land and sea. */
export const RIM = '#F8F8E8';

/** The arrow's red: what a raw drawing's highlight is painted over with. */
export const RED = '#F03848';

/** The word is game text, never part of the picture, so it is translated. */
export const WORD = {
    text: { en: 'YOU', es: 'TÚ', ja: 'きみ' },
    // 16px is the game font's own grid. Red on a light rim (5.5:1), and a
    // thin dark line outside it for snow and cloud.
    css: [
        'font: bold 16px/0.75 "Pokemon-MD", "Pixel Operator", "Press Start 2P", monospace',
        'color: #c8102e',
        '-webkit-text-stroke: 3px #f8f8e8',
        'paint-order: stroke fill',
        'filter: drop-shadow(0 0 0.5px #393142)',
        'white-space: nowrap',
        'pointer-events: none',
        'z-index: 2',
    ].join(';'),
};

/** How far the tip stands from the ring's center, and how far it may be pushed out. */
export const TIP_AT = 96;

/**
 * The four angles. The art is one drawing, pointing down; the map turns it
 * about its tip and never turns the word. `turn` is CSS degrees, `from` the
 * side of the ring the arrow stands on, `reach` the farthest its tip may be
 * pushed out to clear a name plate (a slanted arrow farther out than that no
 * longer points at its ring). `words` are the places the word may take at the
 * arrow's tail, first choice first: a side of the tail, and the share of the
 * word's own width that lies to the left of it.
 */
export const ANGLES = [
    { id: 'down', turn: 0, from: [0, -1], reach: 240, words: [['above', 0.5], ['above', 0.2], ['above', 0.8]] },
    { id: 'down-left', turn: 45, from: [Math.SQRT1_2, -Math.SQRT1_2], reach: 120, words: [['above', 0.3], ['right', 0]] },
    { id: 'down-right', turn: -45, from: [-Math.SQRT1_2, -Math.SQRT1_2], reach: 120, words: [['above', 0.7], ['left', 1]] },
    { id: 'up', turn: 180, from: [0, 1], reach: 240, words: [['below', 0.5], ['below', 0.2], ['below', 0.8]] },
];

/** `ink` is the inclusive box the drawing may use in frame 1 (left, top, right, bottom), rim included. */
export const VARIANTS = [
    { id: 'straight', what: 'dead straight: a thick shaft and a head twice as wide', ink: [0, 1, 23, 29], tip: [11, 29] },
    { id: 'lean', what: 'nearly straight: the top of the shaft leans a little to the left', ink: [2, 1, 20, 29], tip: [12, 29] },
    { id: 'wedge', what: 'straight, with a shaft that grows from a thin tail into the head', ink: [2, 0, 22, 29], tip: [12, 29] },
];
