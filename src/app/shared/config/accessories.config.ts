import type { AccessoryDefinition, AccessoryFrameRule } from '../lib/dungeon/dungeon-player/accessory-pose';

/** Original, code-authored pixel art. '.' is transparent; no CDN deployment needed. */
export const ACCESSORY_PALETTE = {
    '0': '#42394b', '1': '#a76f36', '2': '#e5b85b', '3': '#ffffc7',
    '4': '#8b3449', '5': '#dd6470', '6': '#397cad', '7': '#83d6ea',
    '8': '#ffffff', '9': '#000000', A: '#635a63', B: '#f6d788',
    C: '#37694a', D: '#80aa65', E: '#735485', F: '#bea1cb',
};

const HIDE_PRONE: readonly AccessoryFrameRule[] = ['Sleep', 'Faint', 'Tumble'].map(animation => ({
    animation, placement: { hidden: true },
}));

/** The chef's toque (doc 45 §16.7): tall, pleated, one crease run — the golden toque recolours it. */
const TOQUE_PIXELS: readonly string[] = [
    '..0000000..',
    '.088888880.',
    '08883888880',
    '08838883880',
    '.088888880.',
    '..0888880..',
    '..0833380..',
    '..0888880..',
    '..0000000..',
];

/**
 * The café's pieces ride SpriteCollab's "head" dot, which the regulars' sheets
 * put at the MOUTH rather than the crown — so a hat's brim sits `CAFE_HAT_Y`
 * above it, and in profile everything moves back off the snout. Tuned once,
 * globally, from a probe compositing each piece on the six town regulars'
 * real Idle frames (doc 45 §16.7 — a per-species table is out of scope).
 */
const CAFE_HAT_Y = -7;
const CAFE_FACE_Y = -3;
const cafeHatOffset = (x: number) => ({ offset: { x, y: CAFE_HAT_Y } });

/** Behind the head on the three back facings; a slight roll on the sides. */
const TOQUE_DIRECTIONS: AccessoryDefinition['directions'] = {
    'down-right': { rotation: 4, ...cafeHatOffset(-1) }, right: { rotation: 6, ...cafeHatOffset(-2) },
    'up-right': { rotation: 4, layer: 'behind' }, up: { layer: 'behind' },
    'up-left': { rotation: -4, layer: 'behind' }, left: { rotation: -6, ...cafeHatOffset(2) },
    'down-left': { rotation: -4, ...cafeHatOffset(1) },
};

/** No roll: behind on the back facings, back off the snout in profile. */
const CAFE_HAT_DIRECTIONS: AccessoryDefinition['directions'] = {
    'down-right': cafeHatOffset(-1), right: cafeHatOffset(-2), left: cafeHatOffset(2), 'down-left': cafeHatOffset(1),
    'up-right': { layer: 'behind' }, up: { layer: 'behind' }, 'up-left': { layer: 'behind' },
};

/** Art geometry belongs to each definition; renderer/depth tuning lives in BALANCE. */
export const ACCESSORIES: readonly AccessoryDefinition[] = [
    {
        id: 'straw-hat', slot: 'hat', anchor: 'head', pivot: { x: 7.5, y: 6 },
        placement: { offset: { x: 0, y: -5 }, rotation: 0, layer: 'front', hidden: false },
        directions: {
            'down-right': { rotation: 8 }, right: { rotation: 12 },
            'up-right': { rotation: 8, layer: 'behind' }, up: { layer: 'behind' },
            'up-left': { rotation: -8, layer: 'behind' }, left: { rotation: -12 },
            'down-left': { rotation: -8 },
        },
        frameRules: HIDE_PRONE,
        pixels: [
            '.....00000.....',
            '....0332220....',
            '....0322210....',
            '....0444440....',
            '..00055555000..',
            '.0332222222110.',
            '..00000000000..',
        ],
    },
    {
        id: 'ribbon-hat', slot: 'hat', anchor: 'head', pivot: { x: 6.5, y: 8 },
        placement: { offset: { x: 0, y: -5 }, rotation: 0, layer: 'front', hidden: false },
        directions: {
            right: { rotation: 8 }, left: { rotation: -8 },
            'up-right': { layer: 'behind' }, up: { layer: 'behind' },
            'up-left': { layer: 'behind' },
        },
        frameRules: HIDE_PRONE,
        pixels: [
            '...0000000...',
            '...0776660...',
            '...0766660...',
            '...0666660...',
            '...0666660...',
            '...0445440...',
            '.00045554000.',
            '0776666666660',
            '.00000000000.',
        ],
    },
    {
        id: 'gold-pendant', slot: 'neck', anchor: 'body', pivot: { x: 4.5, y: 0 },
        placement: { offset: { x: 0, y: 0 }, rotation: 0, layer: 'front', hidden: false },
        directions: {
            right: { offset: { x: 3, y: 0 }, rotation: -15 },
            left: { offset: { x: -3, y: 0 }, rotation: 15 },
            'up-right': { hidden: true }, up: { hidden: true }, 'up-left': { hidden: true },
        },
        frameRules: HIDE_PRONE,
        pixels: [
            '02.....20',
            '.02...20.',
            '..02320..',
            '...030...',
            '..03730..',
            '...060...',
            '....0....',
        ],
    },

    // ── Spinda's Café (doc 45 §16.7): the chef's toque, its rewards, and what customers wear ──
    {
        id: 'chef-toque', slot: 'hat', anchor: 'head', pivot: { x: 5.5, y: 8 },
        placement: { offset: { x: 0, y: CAFE_HAT_Y }, rotation: 0, layer: 'front', hidden: false },
        directions: TOQUE_DIRECTIONS,
        frameRules: HIDE_PRONE,
        pixels: TOQUE_PIXELS,
    },
    {
        // The day-10 prize: the toque's shape in gold.
        id: 'golden-toque', slot: 'hat', anchor: 'head', pivot: { x: 5.5, y: 8 },
        unlock: 'earned', earnedBy: 'cafe-day-10',
        placement: { offset: { x: 0, y: CAFE_HAT_Y }, rotation: 0, layer: 'front', hidden: false },
        directions: TOQUE_DIRECTIONS,
        frameRules: HIDE_PRONE,
        pixels: TOQUE_PIXELS.map(row => row.replace(/3/g, '2').replace(/8/g, 'B')),
    },
    {
        id: 'top-hat', slot: 'hat', anchor: 'head', pivot: { x: 5.5, y: 8 },
        unlock: 'earned', earnedBy: 'cafe-remix',
        placement: { offset: { x: 0, y: CAFE_HAT_Y }, rotation: 0, layer: 'front', hidden: false },
        directions: CAFE_HAT_DIRECTIONS,
        frameRules: HIDE_PRONE,
        pixels: [
            '..0000000..',
            '..09A9990..',
            '..09A9990..',
            '..0999990..',
            '..0999990..',
            '..0444440..',
            '..0999990..',
            '00999999900',
            '.000000000.',
        ],
    },
    {
        id: 'party-hat', slot: 'hat', anchor: 'head', pivot: { x: 3.5, y: 8 },
        unlock: 'earned', earnedBy: 'cafe-three-stars',
        placement: { offset: { x: 0, y: CAFE_HAT_Y }, rotation: 0, layer: 'front', hidden: false },
        directions: CAFE_HAT_DIRECTIONS,
        frameRules: HIDE_PRONE,
        pixels: [
            '..333..',
            '..030..',
            '..050..',
            '.07770.',
            '.05550.',
            '0777770',
            '0555550',
            '0222220',
            '0000000',
        ],
    },
    {
        id: 'critic-beret', slot: 'hat', anchor: 'head', pivot: { x: 5.5, y: 4 },
        unlock: 'earned', earnedBy: 'cafe-critic',
        placement: { offset: { x: 0, y: CAFE_HAT_Y + 1 }, rotation: 0, layer: 'front', hidden: false },
        directions: {
            'down-right': { rotation: 6, offset: { x: -1, y: CAFE_HAT_Y + 1 } },
            right: { rotation: 10, offset: { x: -2, y: CAFE_HAT_Y + 1 } },
            'up-right': { rotation: 6 }, 'up-left': { rotation: -6 },
            left: { rotation: -10, offset: { x: 2, y: CAFE_HAT_Y + 1 } },
            'down-left': { rotation: -6, offset: { x: 1, y: CAFE_HAT_Y + 1 } },
        },
        frameRules: HIDE_PRONE,
        pixels: [
            '.....0.....',
            '...00400...',
            '.004555400.',
            '04555555540',
            '.000000000.',
        ],
    },
    {
        // Tucked over an ear, so it moves to whichever side faces the camera.
        id: 'daisy-pin', slot: 'hat', anchor: 'head', pivot: { x: 2.5, y: 4 },
        placement: { offset: { x: 4, y: CAFE_HAT_Y + 1 }, rotation: 0, layer: 'front', hidden: false },
        directions: {
            // In profile the dot is at the snout, so the pin goes back onto the head.
            'down-right': { offset: { x: 2, y: CAFE_HAT_Y + 1 } }, right: { offset: { x: -2, y: CAFE_HAT_Y + 1 } },
            'down-left': { offset: { x: -2, y: CAFE_HAT_Y + 1 } }, left: { offset: { x: 2, y: CAFE_HAT_Y + 1 } },
            'up-left': { offset: { x: -4, y: CAFE_HAT_Y + 1 } }, up: { hidden: true },
        },
        frameRules: HIDE_PRONE,
        pixels: [
            '.080.',
            '08280',
            '.080.',
            '..D..',
            '..D..',
        ],
    },
    {
        // On the right eye: gone whenever that eye faces away.
        id: 'monocle', slot: 'face', anchor: 'head', pivot: { x: 2, y: 2 },
        placement: { offset: { x: 2, y: CAFE_FACE_Y }, rotation: 0, layer: 'front', hidden: false },
        directions: {
            'down-right': { offset: { x: -2, y: CAFE_FACE_Y } }, right: { offset: { x: -3, y: CAFE_FACE_Y } },
            left: { hidden: true }, 'up-left': { hidden: true }, up: { hidden: true }, 'up-right': { hidden: true },
        },
        frameRules: HIDE_PRONE,
        pixels: [
            '.222.',
            '27772',
            '27772',
            '.222.',
            '...2.',
            '....2',
        ],
    },
    {
        id: 'sunglasses', slot: 'face', anchor: 'head', pivot: { x: 5.5, y: 1 },
        placement: { offset: { x: 0, y: CAFE_FACE_Y }, rotation: 0, layer: 'front', hidden: false },
        directions: {
            'down-right': { offset: { x: -2, y: CAFE_FACE_Y } }, right: { offset: { x: -4, y: CAFE_FACE_Y } },
            'down-left': { offset: { x: 2, y: CAFE_FACE_Y } }, left: { offset: { x: 4, y: CAFE_FACE_Y } },
            'up-right': { hidden: true }, up: { hidden: true }, 'up-left': { hidden: true },
        },
        frameRules: HIDE_PRONE,
        pixels: [
            '.000...000.',
            '09960009960',
            '.000...000.',
        ],
    },
    {
        id: 'bow-tie', slot: 'neck', anchor: 'body', pivot: { x: 4.5, y: 0 },
        unlock: 'earned', earnedBy: 'cafe-day-5',
        placement: { offset: { x: 0, y: 0 }, rotation: 0, layer: 'front', hidden: false },
        directions: {
            right: { offset: { x: 3, y: 0 }, rotation: -15 },
            left: { offset: { x: -3, y: 0 }, rotation: 15 },
            'up-right': { hidden: true }, up: { hidden: true }, 'up-left': { hidden: true },
        },
        frameRules: HIDE_PRONE,
        pixels: [
            '00.....00',
            '055404550',
            '055404550',
            '00.....00',
        ],
    },
];

/** Earned pieces are worn only once owned (doc 45 §16.7); everything else is in every wardrobe. */
export function isEarnedAccessory(def: AccessoryDefinition): boolean {
    return def.unlock === 'earned';
}

/** May the LOCAL player equip it? Never asked of a peer's piece — peers are drawn as sent. */
export function canWearAccessory(def: AccessoryDefinition, owned: ReadonlySet<string>): boolean {
    return !isEarnedAccessory(def) || owned.has(def.id);
}

/** Every earned piece a milestone grants — one call per milestone, whoever reached it. */
export function accessoriesEarnedBy(milestone: string): string[] {
    return ACCESSORIES.filter(def => isEarnedAccessory(def) && def.earnedBy === milestone).map(def => def.id);
}

/** Ignore unknown ids, dedupe, and allow only one accessory in each slot. */
export function selectAccessories(ids: readonly string[]): AccessoryDefinition[] {
    return ACCESSORIES.filter(def => ids.includes(def.id))
        .filter((def, index, all) => all.findIndex(other => other.slot === def.slot) === index);
}

/** Flat, bounded presence/settings representation; never accept asset URLs or art. */
export function parseAccessoryIds(value: unknown): string[] {
    if (typeof value !== 'string' || value.length > ACCESSORY_WIRE_MAX_LENGTH) return [];
    return selectAccessories(value.split(',')).map(def => def.id);
}

// The whole catalogue is an upper bound even for duplicate-slot input.
const ACCESSORY_WIRE_MAX_LENGTH = ACCESSORIES.map(def => def.id).join(',').length;

export function accessorySettingsKey(rosterId: string): string {
    return `accessories:${rosterId}`;
}
