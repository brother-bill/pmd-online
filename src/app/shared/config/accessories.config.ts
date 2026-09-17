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
];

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
