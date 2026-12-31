import {
    ACCESSORY_FIT_FACINGS,
    ACCESSORY_FIT_REACH,
    ACCESSORY_FIT_RULES,
    ACCESSORY_FIT_SLOTS,
    formatAccessoryFitTokens,
    parseAccessoryFitTokens,
    type AccessoryFit,
    type AccessoryNudge,
    type PlayerBadge,
} from '@singularity/pmd-contracts';
import { DEFAULT_SLOT_SEATS } from '../lib/sprites/accessory-pose';
import type { AccessoryDefinition, AccessoryFrameRule, AccessorySlot } from '../lib/sprites/accessory-pose';
import type { Direction8 } from '../types/grid';
import { BALANCE } from './balance.config';
import { craftedAccessoryEarnedBy } from './craft-recipes.config';

/** Original, code-authored pixel art. '.' is transparent; no CDN deployment needed. */
export const ACCESSORY_PALETTE = {
    '0': '#42394b', '1': '#a76f36', '2': '#e5b85b', '3': '#ffffc7',
    '4': '#8b3449', '5': '#dd6470', '6': '#397cad', '7': '#83d6ea',
    '8': '#ffffff', '9': '#000000', A: '#635a63', B: '#f6d788',
    C: '#37694a', D: '#80aa65', E: '#735485', F: '#bea1cb',
};

/**
 * The most art a slot draws, in art pixels — the size its café pieces settled
 * on (a hat the top hat's, a face piece the sunglasses' width and the
 * monocle's height, a neck piece the pendant's width with room to hang). `scripts/convert-wardrobe-art.ts` fits a source PNG inside
 * it, and the pose spec holds every converted piece to it.
 */
export const ACCESSORY_ART_BOX: Readonly<Record<AccessorySlot, { width: number; height: number }>> = {
    hat: { width: 11, height: 9 },
    face: { width: 11, height: 6 },
    neck: { width: 9, height: 9 },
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
 * globally, from a probe compositing each piece on the six town regulars' real
 * Idle frames (doc 45 §16.7). Those are the slots' DEFAULT seats
 * (`DEFAULT_SLOT_SEATS`), and every offset below is written against them: a
 * body measured by `pnpm run audit:cosmetics` (`cosmetic-fit.generated.ts`)
 * moves each piece from that default onto its own crown and eyes, facing by
 * facing, and keeps what the piece adds of its own.
 */
const CAFE_HAT_Y = DEFAULT_SLOT_SEATS.hat.down.y;
const CAFE_FACE_Y = DEFAULT_SLOT_SEATS.face.down.y;
const hatSeat = (facing: Direction8, y = CAFE_HAT_Y) => ({ offset: { x: DEFAULT_SLOT_SEATS.hat[facing].x, y } });
const faceSeat = (facing: Direction8, dx = 0) => ({ offset: { x: DEFAULT_SLOT_SEATS.face[facing].x + dx, y: CAFE_FACE_Y } });

/**
 * A slight roll on the sides. A hat sits ON the head, so in every facing it
 * draws over it: from behind, the brim's back edge is in front of the skull
 * (owner, 2026-12-02: "hats above"). The two diagonals turned away drew it
 * behind until 2026-12-21, when hats took their measured seats there
 * (`fitted-facings.ts`): on its seat, behind, the head swallowed the brim.
 */
const TOQUE_DIRECTIONS: AccessoryDefinition['directions'] = {
    'down-right': { rotation: 4, ...hatSeat('down-right') }, right: { rotation: 6, ...hatSeat('right') },
    'up-right': { rotation: 4 },
    'up-left': { rotation: -4 }, left: { rotation: -6, ...hatSeat('left') },
    'down-left': { rotation: -4, ...hatSeat('down-left') },
};

/** No roll: back off the snout in profile, at brim height `y`; over the head from every side. */
function hatDirections(y: number): AccessoryDefinition['directions'] {
    return {
        'down-right': hatSeat('down-right', y), right: hatSeat('right', y),
        left: hatSeat('left', y), 'down-left': hatSeat('down-left', y),
    };
}
const CAFE_HAT_DIRECTIONS = hatDirections(CAFE_HAT_Y);

/**
 * Across both eyes from the front. In profile the pair is cut to what that
 * facing shows of it (owner, 2026-12-02: "one set of eyes is always hidden
 * when looking sideways"; `eyewear-lenses.ts`): the near lens on the one eye
 * that shows, with its temple arm back toward the ear. Straight away, BEHIND
 * the head (owner, 2026-12-02: "glasses behind the head when facing away"):
 * the skull covers the lenses and only what a wide pair holds past the
 * head's sides shows, as the arms would. Only on a measured body
 * (`seatedOnly`); elsewhere, and everywhere before the placement audit,
 * hidden.
 *
 * The diagonals are the ones from before the audit (owner review,
 * 2026-12-03, `fitted-facings.ts`): both lenses as authored toward the camera, hidden
 * turned away. The quarter cut #2180 drew there is off.
 */
const BEHIND_THE_HEAD = { layer: 'behind', seatedOnly: true } as const;
const GLASSES_DIRECTIONS: AccessoryDefinition['directions'] = {
    'down-right': faceSeat('down-right'), right: { ...faceSeat('right'), lenses: 'profile' },
    'down-left': faceSeat('down-left'), left: { ...faceSeat('left'), lenses: 'profile' },
    'up-right': { hidden: true }, up: BEHIND_THE_HEAD, 'up-left': { hidden: true },
};

/** On the right eye: gone whenever that eye faces away (a single lens behind the head reads as nothing). */
const RIGHT_EYE_DIRECTIONS: AccessoryDefinition['directions'] = {
    'down-right': faceSeat('down-right'), right: faceSeat('right', 1),
    left: { hidden: true }, 'up-left': { hidden: true }, up: { hidden: true }, 'up-right': { hidden: true },
};

/** Hung from the BODY dot: swung toward the facing in profile, hidden from behind. */
const NECK_DIRECTIONS: AccessoryDefinition['directions'] = {
    right: { offset: DEFAULT_SLOT_SEATS.neck.right, rotation: -15 },
    left: { offset: DEFAULT_SLOT_SEATS.neck.left, rotation: 15 },
    'up-right': { hidden: true }, up: { hidden: true }, 'up-left': { hidden: true },
};

// ── Kecleon Wares' Wardrobe shelf (2026-10-04): 48 pieces converted from
// docs/art/wardrobe-src by `pnpm run convert:wardrobe-art` — re-run it rather
// than hand-editing a row; `wardrobe-art.spec.ts` fails on drift. Each one is
// posed like its nearest café sibling: a hat like the top hat, glasses like
// the sunglasses, the eyepatch like the monocle, a neck piece like the bow tie.
// Since crafting v2 (doc 53 §15) fourteen of the 48 are made, not sold: each
// names its recipe in `earnedBy`, so the shelf skips it and the wardrobe says
// which station makes it.

/**
 * What grants a Wares piece (`earnedBy`): the Wardrobe catalogue that
 * `scripts/generate-market-items.ts` emits into pmd-contracts' `WARES_CATALOG`,
 * which api-time rolls the day's Wardrobe shelf from (#4598).
 */
export const WARDROBE_WARES = 'wares';

interface WaresOptions {
    tier?: 'plain' | 'fancy';
    /** Brim height above the head dot; a halo floats, headphones sit low. */
    y?: number;
    /**
     * What owns it instead of the Wardrobe shelf: a crafted piece's recipe
     * (`craftedAccessoryEarnedBy`). Such a piece has no `waresTier`, since
     * nobody sells it.
     */
    earnedBy?: string;
    /** It glows: stays bright at night (`AccessoryDefinition.emissive`). */
    emissive?: true;
}

function waresPiece(
    id: string, slot: AccessoryDefinition['slot'], pixels: readonly string[], options: WaresOptions,
    pose: Pick<AccessoryDefinition, 'anchor' | 'pivot' | 'placement' | 'directions'>,
): AccessoryDefinition {
    const earnedBy = options.earnedBy ?? WARDROBE_WARES;
    return {
        id, slot, unlock: 'earned', earnedBy,
        ...(earnedBy === WARDROBE_WARES ? { waresTier: options.tier ?? 'plain' } : {}),
        ...(options.emissive ? { emissive: true } : {}),
        frameRules: HIDE_PRONE, pixels, ...pose,
    };
}

/** Brim on the bottom row, centred — the top hat's pose. */
function waresHat(id: string, pixels: readonly string[], options: WaresOptions = {}): AccessoryDefinition {
    const y = options.y ?? CAFE_HAT_Y;
    return waresPiece(id, 'hat', pixels, options, {
        anchor: 'head', pivot: { x: pixels[0].length / 2, y: pixels.length - 1 },
        placement: { offset: { x: 0, y }, rotation: 0, layer: 'front', hidden: false },
        directions: y === CAFE_HAT_Y ? CAFE_HAT_DIRECTIONS : hatDirections(y),
    });
}

/** Lens line through the middle row, centred — the sunglasses' pose. */
function waresFace(id: string, pixels: readonly string[], options: WaresOptions = {}): AccessoryDefinition {
    return waresPiece(id, 'face', pixels, options, {
        anchor: 'head', pivot: { x: pixels[0].length / 2, y: Math.floor(pixels.length / 2) },
        placement: { offset: { x: 0, y: CAFE_FACE_Y }, rotation: 0, layer: 'front', hidden: false },
        directions: GLASSES_DIRECTIONS,
    });
}

/** The patch on the right eye, the strap running up off it — the monocle's pose. */
function waresEyepatch(id: string, pixels: readonly string[], options: WaresOptions = {}): AccessoryDefinition {
    return waresPiece(id, 'face', pixels, options, {
        anchor: 'head', pivot: { x: pixels[0].length - 3, y: pixels.length - 2 },
        placement: { offset: { x: 2, y: CAFE_FACE_Y }, rotation: 0, layer: 'front', hidden: false },
        directions: RIGHT_EYE_DIRECTIONS,
    });
}

/** Hung by its top row from the body dot — the bow tie's pose. */
function waresNeck(id: string, pixels: readonly string[], options: WaresOptions = {}): AccessoryDefinition {
    return waresPiece(id, 'neck', pixels, options, {
        anchor: 'body', pivot: { x: pixels[0].length / 2, y: 0 },
        placement: { offset: { x: 0, y: 0 }, rotation: 0, layer: 'front', hidden: false },
        directions: NECK_DIRECTIONS,
    });
}

/**
 * A cape hangs down the BACK: behind the body while the wearer faces the
 * camera or side-on, over it on the three back facings — the reverse of
 * every other neck piece, which is why it is the one that is never hidden.
 */
function waresCape(id: string, pixels: readonly string[], options: WaresOptions = {}): AccessoryDefinition {
    return waresPiece(id, 'neck', pixels, options, {
        anchor: 'body', pivot: { x: pixels[0].length / 2, y: 0 },
        placement: { offset: { x: 0, y: -1 }, rotation: 0, layer: 'behind', hidden: false },
        directions: {
            right: { offset: { x: -2, y: -1 } }, left: { offset: { x: 2, y: -1 } },
            'up-right': { layer: 'front' }, up: { layer: 'front' }, 'up-left': { layer: 'front' },
        },
    });
}

const WARES_ACCESSORIES: readonly AccessoryDefinition[] = [
    waresHat('flower-crown', [
        '...000A0...',
        '..B200A150.',
        '.200...055.',
        '0220.0.00B0',
        '.0550B0.01.',
        '..0032100..',
        '.....0.....',
    ], { earnedBy: craftedAccessoryEarnedBy('flower_crown') }),
    waresHat('wizard-hat', [
        '....00....',
        '....00....',
        '....2C0...',
        '...0660...',
        '...6CC6...',
        '..0DC660..',
        '.06EE6CE0.',
        '066D6E66E0',
        '..000000..',
    ]),
    waresHat('pirate-hat', [
        '....0.0....',
        '...02020...',
        '..0011000..',
        '.000000000.',
        '01000600000',
        '.000000000.',
        '...00000...',
    ]),
    waresHat('cowboy-hat', [
        '....0.0....',
        '...01110...',
        '.0011111.0.',
        '01011110010',
        '0111F110110',
        '.114140110.',
        '..1111100..',
        '...000.....',
    ]),
    waresHat('beanie', [
        '...00...',
        '...88...',
        '..0400..',
        '.055550.',
        '.555555.',
        '05555550',
        '05555550',
        '05555550',
        '..0000..',
    ], { earnedBy: craftedAccessoryEarnedBy('beanie') }),
    waresHat('cap', [
        '.....00....',
        '...0EE6000.',
        '..06E666E0.',
        '..667666E60',
        '..666666E60',
        '.0EEEE66EE0',
        '0066666E60.',
        '00..6660...',
        '.....0.....',
    ]),
    waresHat('witch-hat', [
        '.....0....',
        '....000...',
        '...00000..',
        '...00000..',
        '...0000...',
        '.00E04000.',
        '000EEE0000',
        '.00000000.',
        '...00000..',
    ]),
    waresHat('crown', [
        '.....0.....',
        '.....0.....',
        '00220302200',
        '.002120200.',
        '.021212020.',
        '.012252210.',
        '..0221220..',
        '..002220...',
        '....000....',
    ], { tier: 'fancy' }),
    waresHat('tiara', [
        '.....A.....',
        '....670....',
        '...67670...',
        '..0076700..',
        '.8AFA8A0F8.',
        '0A000000F00',
        '00.......00',
    ], { tier: 'fancy' }),
    waresHat('viking-helm', [
        '.0.......0.',
        '00...0...00',
        '030.070.030',
        '03B11711B30',
        '.0210811A0.',
        '.0A11A11F0.',
        '..FADFF08..',
        '...00000...',
    ], { tier: 'fancy' }),
    waresHat('santa-hat', [
        '....00.....',
        '...5555....',
        '..555555...',
        '.055554500.',
        '.0555554A80',
        '080000F808.',
        '088888880..',
        '08FFFFF8...',
        '.000000....',
    ]),
    waresHat('bunny-ears', [
        '00.....00',
        '0F.....F0',
        '05F...550',
        '0550.05F0',
        '.F50.05F.',
        '.0550F50.',
        '..00..0..',
        '.0.....0.',
        '.0.....0.',
    ]),
    waresHat('sailor-hat', [
        '...00000...',
        '00088888000',
        '0A088888AA0',
        '.08AAAAF80.',
        '.088808880.',
        '.000000000.',
        '...00000...',
    ]),
    waresHat('pith-helmet', [
        '.....0.....',
        '....22B....',
        '..0BBBBB0..',
        '..2BB2B21..',
        '.0222B2220.',
        '0B22212BB20',
        '.0111112B0.',
        '...00000...',
    ], { earnedBy: craftedAccessoryEarnedBy('pith_helmet') }),
    waresHat('grad-cap', [
        '....000....',
        '.000000000.',
        '00000022000',
        '..00000000.',
        '..00000000.',
        '..000000A0.',
        '...0000002.',
        '.........0.',
    ]),
    waresHat('headphones', [
        '....000....',
        '..0055500..',
        '.00.....00.',
        '.00.....00.',
        '.000...000.',
        '0540...0050',
        '0500...0050',
        '0540...0450',
        '.00.....00.',
    ], { y: CAFE_HAT_Y + 3 }),
    waresHat('bandana-head', [
        '...000.....',
        '.0066660...',
        '.06666EE000',
        '0E066EEEEE0',
        '066666EE00.',
        '000000000E0',
        '........0E0',
        '.........00',
    ], { earnedBy: craftedAccessoryEarnedBy('bandana_head') }),
    waresHat('visor', [
        '...0000....',
        '..02222220.',
        '.0222222200',
        '0B2222222..',
        '00.00000...',
    ]),
    waresHat('propeller-cap', [
        '..00.0.00F.',
        'AF110100...',
        '.8.02214...',
        '..0222110..',
        '.002222140.',
        '06602221550',
        '0E0DDDDD050',
        '0ADD000DD10',
        '.000...000.',
    ]),
    waresHat('knight-helm', [
        '...0...',
        '..050..',
        '.0FFF0.',
        '.7F88F.',
        '0FAFFF0',
        '0A07AA0',
        '.0FFA0.',
        '.0FFF0.',
        '...0...',
    ], { tier: 'fancy' }),
    waresHat('mushroom-hat', [
        '....000....',
        '..0855580..',
        '.0855558F0.',
        '.555888555.',
        '085588F5580',
        '05540000550',
        '.002211200.',
        '..0B1B2B0..',
        '...00000...',
    ]),
    waresHat('halo', [
        '..2111122..',
        '.222222222.',
        '122.....222',
        '12222222222',
        '.222222222.',
        '...00000...',
    ], { tier: 'fancy', y: CAFE_HAT_Y - 3, emissive: true }),
    waresHat('cat-ears', [
        '000.....000',
        '0E00...00E0',
        '0E4000000.0',
        '000.....000',
        '.0.......0.',
        '.0.......0.',
        '.0.......0.',
    ]),
    waresHat('leaf-hat', [
        '........00.',
        '....00000D0',
        '...DDDDDD0.',
        '.0DDDDDDDD0',
        '.0DDDDDDDD0',
        '.0DDDDD0DD.',
        '.0DDDD0.00.',
        '0DDDDDD....',
        '0000000....',
    ], { earnedBy: craftedAccessoryEarnedBy('leaf_hat') }),
    waresHat('sprout', [
        '......00.',
        '.000.DDD.',
        '.0DDDDD0.',
        '..00000..',
        '...000...',
        '..DDDDD..',
        '.000000D.',
        '00.....00',
        '00......0',
    ]),
    waresFace('round-glasses', [
        '.......0...',
        '..0.....0..',
        '.0880.0870.',
        '07878088770',
        '07770.07770',
        '.000...000.',
    ], { earnedBy: craftedAccessoryEarnedBy('round_glasses') }),
    waresFace('star-glasses', [
        '..0.....0..',
        '.02.....20.',
        '02000000020',
        '.222202222.',
        '.0220.0220.',
        '.0.00.00.0.',
    ]),
    waresFace('heart-glasses', [
        '.0.0...0.0.',
        '05050.05050',
        '05550005550',
        '05550.05550',
        '.050...050.',
        '..0.....0..',
    ]),
    waresFace('goggles', [
        '..0000000..',
        '.011111110.',
        '01102020000',
        '0A6720B6FA0',
        '0A6A1016A10',
        '01110001110',
    ], { earnedBy: craftedAccessoryEarnedBy('goggles') }),
    waresEyepatch('eyepatch', [
        '00........',
        '.0........',
        '..00......',
        '....0022..',
        '.....11100',
        '......000.',
    ]),
    waresFace('3d-glasses', [
        '..00...00..',
        '.080...080.',
        '00000000000',
        '07678885FF0',
        '06668885550',
        '.0000.0000.',
    ]),
    waresFace('nerd-glasses', [
        '.00.....00.',
        '0080....000',
        '00000.00000',
        '08880008880',
        '08880008880',
        '.0000.0000.',
    ]),
    waresFace('masquerade', [
        '00.....00',
        '0EE0.00E0',
        '0E0EEF0E0',
        '..00.0000',
        '....0..00',
        '........0',
    ], { tier: 'fancy' }),
    waresFace('ski-goggles', [
        '.000000000.',
        '0F112115220',
        '05121122110',
        '05221112110',
        '012118A1120',
        '.0000.0000.',
    ]),
    waresFace('snorkel', [
        '.0000000EE0',
        '02DDDDDD060',
        '0D7D66662D0',
        '0D7662C6200',
        '02D2002D060',
        '.0000000060',
    ]),
    waresNeck('scarf-red', [
        '..000..',
        '.55555.',
        '0555550',
        '.55555.',
        '.50005.',
        '050.050',
        '054.050',
        '.00.05.',
        '....0..',
    ], { earnedBy: craftedAccessoryEarnedBy('scarf_red') }),
    waresNeck('scarf-striped', [
        '..000..',
        '.E7E6E0',
        '0000060',
        '0776860',
        '0000000',
        '060.060',
        '060.070',
        '000.060',
        '....00.',
    ], { earnedBy: craftedAccessoryEarnedBy('scarf_striped') }),
    waresNeck('neck-bandana', [
        '.000000.',
        '..0222..',
        '.000020.',
        '020..020',
        '02200220',
        '.222222.',
        '.022220.',
        '..0220..',
        '...00...',
    ], { earnedBy: craftedAccessoryEarnedBy('neck_bandana') }),
    waresNeck('pearl-necklace', [
        '....0....',
        '.00.0.A0.',
        '.A.....8.',
        '00.....00',
        '00.....80',
        '.00...0F.',
        '.0080000.',
        '....0....',
    ], { tier: 'fancy' }),
    waresNeck('bell-collar', [
        '..00000..',
        '055000550',
        '050...050',
        '055000550',
        '.0000000.',
        '....0....',
        '...020...',
        '....0....',
    ], { earnedBy: craftedAccessoryEarnedBy('bell_collar') }),
    waresNeck('flower-lei', [
        '.000000.',
        '.0D..D0.',
        '..0..0..',
        '00.....0',
        '00....00',
        '..0..0E.',
        '.0500DC.',
        '..0..0..',
        '...00...',
    ], { earnedBy: craftedAccessoryEarnedBy('flower_lei') }),
    waresCape('cape', [
        '..0..00..',
        '.0505550.',
        '.0505050.',
        '.5044405.',
        '.5045405.',
        '.0445440.',
        '004454400',
        '000050000',
        '.0.....0.',
    ], { tier: 'fancy' }),
    waresNeck('medal', [
        '.00000.',
        '0100010',
        '.A0.0A.',
        '..00A..',
        '..000..',
        '..222..',
        '.02220.',
        '..222..',
        '...0...',
    ], { tier: 'fancy' }),
    waresNeck('necktie', [
        '0000',
        '066.',
        '.00.',
        '.E6.',
        '0660',
        '0660',
        '0660',
        '0660',
        '.00.',
    ]),
    waresNeck('choker', [
        '..00000..',
        '.0000000.',
        '000...000',
        '000000000',
        '..00000..',
        '....0....',
        '...00....',
    ]),
    waresNeck('bowtie-polka', [
        '000...000',
        '055500550',
        '085050550',
        '055500550',
        '000...000',
    ]),
    waresNeck('clover-pin', [
        '.00000.',
        '0DDDDD0',
        '0DDCDD0',
        '00DCDD0',
        '0DD0DD0',
        '0DD0DD0',
        '..0D00.',
        '.0D0...',
        '..0....',
    ], { earnedBy: craftedAccessoryEarnedBy('clover_pin') }),
    waresNeck('feather-pin', [
        '.....00',
        '...0660',
        '..07660',
        '.06660.',
        '.6660..',
        '0666...',
        '000....',
        '0......',
        '0......',
    ], { earnedBy: craftedAccessoryEarnedBy('feather_pin') }),
];

// ── Crafted pieces (doc 53 §10, and crafting v2's in §15) ──
// Earned by crafting, never bought: each piece's `earnedBy` names the recipe
// in `craft-recipes.config.ts` that makes it, and the craft owns it. Posed
// like the Wares pieces of the same slot.
const CRAFTED_ACCESSORIES: readonly AccessoryDefinition[] = [
    // Green knit, a ribbed cream brim and a bobble.
    waresHat('knit-beanie', [
        '....000....',
        '...03330...',
        '....000....',
        '..0DDDDD0..',
        '.0DCDCDCD0.',
        '.0DDDDDDD0.',
        '0DCDCDCDCD0',
        '03838383830',
        '.000000000.',
    ], { earnedBy: craftedAccessoryEarnedBy('knit_beanie') }),
    // A cloth band with one blue feather tucked in.
    waresHat('feather-headband', [
        '........00.',
        '.......0760',
        '......07760',
        '......0760.',
        '.....0760..',
        '.....070...',
        '.000000000.',
        '05553335550',
        '.000000000.',
    ], { earnedBy: craftedAccessoryEarnedBy('feather_headband') }),
    // Little pink shells down a cord, a cream one at the bottom.
    waresNeck('shell-necklace', [
        '0.......0',
        '05.....50',
        '.0.....0.',
        '.80...08.',
        '..0...0..',
        '...050...',
        '..05850..',
        '..08580..',
        '...000...',
    ], { earnedBy: craftedAccessoryEarnedBy('shell_necklace') }),
    // Blue woven cloth, both tails knotted to one side, a cream fringe.
    waresNeck('cloth-scarf', [
        '.0000000.',
        '066776660',
        '066666660',
        '.0006660.',
        '...06670.',
        '...06660.',
        '...06670.',
        '...03830.',
        '...0.0.0.',
    ], { earnedBy: craftedAccessoryEarnedBy('cloth_scarf') }),
    // ── crafting v2 (doc 53 §15), from docs/art/wardrobe-src by `pnpm run
    // convert:wardrobe-art`, posed like the Wares piece the art order names:
    // the scarves like the red scarf, the bands like the head bandana, the
    // specs like the round glasses. A held item's look carries none of its
    // effect, which is why those ids end in `-look`.
    // The Pecha Scarf look: pink, striped darker at the ends. A look only.
    waresNeck('pecha-scarf-look', [
    '..0000..',
    '05555550',
    '05000050',
    '05500550',
    '.005500.',
    '.050050.',
    '05500550',
    '054..450',
    '.00..00.',
    ], { earnedBy: craftedAccessoryEarnedBy('pecha_scarf_look') }),
    // The Defense Scarf look: thick blue, a shield on the knot. A look only.
    waresNeck('defense-scarf-look', [
    '..00000..',
    '.666EE66.',
    '06E000E60',
    '066000060',
    '0EE666EE0',
    '.0068600.',
    '..EE00E0.',
    '.0E0.0EE.',
    '.00...00.',
    ], { earnedBy: craftedAccessoryEarnedBy('defense_scarf_look') }),
    // The Power Band look: a red headband with a white flash. A look only.
    waresHat('power-band-look', [
    '...00000...',
    '.005555500.',
    '05000000050',
    '05555555550',
    '05555555550',
    '.000000000.',
    '......055..',
    '......050..',
    '......00...',
    ], { earnedBy: craftedAccessoryEarnedBy('power_band_look') }),
    // The Special Band look: a violet headband with a star. A look only.
    waresHat('special-band-look', [
    '.00EEEEE00.',
    '00EEEEEEE00',
    '0EEEE1EEEE0',
    '0EEEE2EEEE0',
    '.0EEE1EEE0.',
    '..0000000..',
    '......0E0..',
    '......000..',
    ], { earnedBy: craftedAccessoryEarnedBy('special_band_look') }),
    // The Zinc Band look: a teal headband with a silver stud. A look only.
    waresHat('zinc-band-look', [
    '.00CCCCC00.',
    '00CCCCCCC00',
    '0CDDDCCCDD0',
    '0CDC77CCCC0',
    '.0CCCACCC0.',
    '..0000000..',
    '......0C0..',
    '......000..',
    ], { earnedBy: craftedAccessoryEarnedBy('zinc_band_look') }),
    // The X-Ray Specs look: round glasses, green spiral lenses. A look only.
    waresFace('xray-specs-look', [
    '.0.....0.',
    '.........',
    '000...000',
    '0DDD0CDD0',
    '0DD0.0DD0',
    '.00...00.',
    ], { earnedBy: craftedAccessoryEarnedBy('xray_specs_look') }),
    // The Insomniscope look: heavy night goggles, yellow lenses. A look only.
    waresFace('insomniscope-look', [
    '..0000..',
    '.000000.',
    '00AACA00',
    '0A0AA0A0',
    '02200200',
    '.00..00.',
    ], { earnedBy: craftedAccessoryEarnedBy('insomniscope_look') }),
    // An Exploration Team badge on a ribbon: the winged crest in gold.
    waresNeck('guild-badge', [
    '...000...',
    '...676...',
    '...060...',
    '00..B..00',
    '022222220',
    '.1122211.',
    '..02210..',
    '...000...',
    ], { earnedBy: craftedAccessoryEarnedBy('guild_badge') }),
    // A wide brown explorer's hat with a feather in its band.
    waresHat('explorer-hat', [
    '....000..00',
    '...01110010',
    '..0111111A.',
    '..01111010.',
    '01A011A0010',
    '011A1AAA110',
    '.011111110.',
    '...00000...',
    ], { earnedBy: craftedAccessoryEarnedBy('explorer_hat') }),
    // A big soft-yellow ribbon bow, worn on one side.
    waresHat('ribbon-bow', [
    '1221...1221',
    '0BB2101BBB0',
    '02220202BB0',
    '02220102BB0',
    '02222021220',
    '..022.120..',
    '.0B20.0220.',
    '...00.00...',
    ], { earnedBy: craftedAccessoryEarnedBy('ribbon_bow') }),
    // Flower crafts (2026-11-18): a ring of leaves set with red blooms, made
    // from picked flowers (docs/art/orders/2026-11-18-flower-craft-art.md).
    waresHat('bloom-crown', [
    '.....4.....',
    '..DD1550C..',
    '.CD1551DDC.',
    '151D0CCD154',
    '151C...C155',
    'A1.......CC',
    '.A.......C.',
    ], { earnedBy: craftedAccessoryEarnedBy('bloom_crown') }),
];

// ── The Weekly Trial (doc 87 §10.2) ──
/** What earns the Trial Laurel: clearing all 99 floors in a week's rewarded Weekly Trial attempt. */
export const WEEKLY_TRIAL_CLEAR = 'weekly-trial-clear';

/**
 * The milestones the SERVER keeps, and the player-card badge that says each
 * was reached. A piece one of them earns is owned while the account's card
 * carries the badge (`WardrobeOwnershipService`), so it is never granted into
 * the save, and a save that lists it is not believed (`wardrobe-records.ts`).
 */
const CARD_MILESTONES: Readonly<Partial<Record<string, PlayerBadge>>> = { [WEEKLY_TRIAL_CLEAR]: 'trial-master' };

const TRIAL_ACCESSORIES: readonly AccessoryDefinition[] = [
    // A low wreath of gold leaves, open at the top, a blue stone at the brow.
    // Gold, so it is told from the Champion's Laurel, whose leaves are green.
    waresHat('trial-laurel', [
        '.0.......0.',
        '0B00...00B0',
        '02CB000BC20',
        '0B2C272C2B0',
        '.022C6C220.',
        '..0000000..',
    ], { earnedBy: WEEKLY_TRIAL_CLEAR }),
];

// ── The Marowak Dojo's prize (doc 25 §2.2) ──
/** What earns the Dojo Headband: buying it with dojo tickets (`DOJO_PRIZES`). */
export const DOJO_PRIZE = 'dojo-prize';

const DOJO_ACCESSORIES: readonly AccessoryDefinition[] = [
    // Black belt cloth with a white bone across the brow (owner's pick,
    // design B, 2026-12-22).
    waresHat('dojo-headband', [
        '.000000000.',
        '09889998890',
        '0A9888889A0',
        '09889998890',
        '.000000000.',
    ], { earnedBy: DOJO_PRIZE }),
];

// ── Colosseum Renown (doc 64 §17) ──
/**
 * The two worn looks Renown opens, drawn in code like the café's: the medal
 * hangs like the bow tie, the laurel sits like the top hat. Each `earnedBy` is
 * the milestone `RENOWN_MILESTONES` names. They are in `ACCESSORIES` only while
 * `BALANCE.colosseum.renownOpen` is on: the wardrobe lists every piece there,
 * and with it off nobody could earn these.
 */
export const RENOWN_ACCESSORIES: readonly AccessoryDefinition[] = [
    {
        // A gold medal on a violet ribbon. Never red or blue, which say whose
        // side is whose in the pit.
        id: 'arena-medal', slot: 'neck', anchor: 'body', pivot: { x: 3.5, y: 1 },
        unlock: 'earned', earnedBy: 'colosseum-medal',
        placement: { offset: { x: 0, y: 0 }, rotation: 0, layer: 'front', hidden: false },
        directions: NECK_DIRECTIONS,
        frameRules: HIDE_PRONE,
        pixels: [
            '0E...E0',
            '.0E.E0.',
            '..0E0..',
            '.02B20.',
            '.0B3B0.',
            '.02B20.',
            '..000..',
        ],
    },
    {
        // A low wreath of upright leaves with gold berries, tallest at the
        // temples. Its pivot is a row above its foot, so it sits on the brow.
        id: 'champion-laurel', slot: 'hat', anchor: 'head', pivot: { x: 5.5, y: 4 },
        unlock: 'earned', earnedBy: 'colosseum-laurel',
        placement: { offset: { x: 0, y: CAFE_HAT_Y }, rotation: 0, layer: 'front', hidden: false },
        directions: CAFE_HAT_DIRECTIONS,
        frameRules: HIDE_PRONE,
        pixels: [
            '.0.......0.',
            '0D0.0.0.0D0',
            '0DD0D0D0DD0',
            '0CD2DCD2DC0',
            '.0DCD2DCD0.',
            '..0000000..',
        ],
    },
];

/** Art geometry belongs to each definition; renderer/depth tuning lives in BALANCE. */
export const ACCESSORIES: readonly AccessoryDefinition[] = [
    {
        id: 'straw-hat', slot: 'hat', anchor: 'head', pivot: { x: 7.5, y: 6 },
        placement: { offset: { x: 0, y: -5 }, rotation: 0, layer: 'front', hidden: false },
        // The three originals predate the café's seats: their brim is lower
        // (y -5). They step back off the snout and draw over the head like
        // every hat, on the diagonals too since 2026-12-21.
        directions: {
            'down-right': { rotation: 8, ...hatSeat('down-right', -5) }, right: { rotation: 12, ...hatSeat('right', -5) },
            'up-right': { rotation: 8 },
            'up-left': { rotation: -8 }, left: { rotation: -12, ...hatSeat('left', -5) },
            'down-left': { rotation: -8, ...hatSeat('down-left', -5) },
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
            right: { rotation: 8, ...hatSeat('right', -5) }, left: { rotation: -8, ...hatSeat('left', -5) },
            'down-right': hatSeat('down-right', -5), 'down-left': hatSeat('down-left', -5),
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
        directions: NECK_DIRECTIONS,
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
        // On the right eye.
        id: 'monocle', slot: 'face', anchor: 'head', pivot: { x: 2, y: 2 },
        placement: { offset: { x: 2, y: CAFE_FACE_Y }, rotation: 0, layer: 'front', hidden: false },
        directions: RIGHT_EYE_DIRECTIONS,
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
        directions: GLASSES_DIRECTIONS,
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
        directions: NECK_DIRECTIONS,
        frameRules: HIDE_PRONE,
        pixels: [
            '00.....00',
            '055404550',
            '055404550',
            '00.....00',
        ],
    },
    ...WARES_ACCESSORIES,
    ...CRAFTED_ACCESSORIES,
    ...TRIAL_ACCESSORIES,
    ...DOJO_ACCESSORIES,
    ...(BALANCE.colosseum.renownOpen ? RENOWN_ACCESSORIES : []),
];

/** Earned (or bought) pieces are worn only once owned (doc 45 §16.7); everything else is in every wardrobe. */
export function isEarnedAccessory(def: AccessoryDefinition): boolean {
    return def.unlock === 'earned';
}

/** May the LOCAL player equip it? Never asked of a peer's piece — peers are drawn as sent. */
export function canWearAccessory(def: AccessoryDefinition, owned: ReadonlySet<string>): boolean {
    return !isEarnedAccessory(def) || owned.has(def.id);
}

/** The player-card badge that owns `def`, or undefined for a piece the save's owned set (or everybody) owns. */
export function cardBadgeFor(def: AccessoryDefinition): PlayerBadge | undefined {
    return isEarnedAccessory(def) && def.earnedBy ? CARD_MILESTONES[def.earnedBy] : undefined;
}

/** The pieces a card carrying `badges` owns. */
export function accessoriesOwnedByCard(badges: readonly string[]): string[] {
    return ACCESSORIES.filter(def => badges.includes(cardBadgeFor(def) ?? '')).map(def => def.id);
}

/** Every earned piece a milestone grants — one call per milestone, whoever reached it. Never `WARDROBE_WARES`: those are bought one at a time. */
export function accessoriesEarnedBy(milestone: string): string[] {
    if (milestone === WARDROBE_WARES) return [];
    return ACCESSORIES.filter(def => isEarnedAccessory(def) && def.earnedBy === milestone).map(def => def.id);
}

/**
 * The i18n key for a piece's name, or a slot's (`hat` / `face` / `neck`) —
 * `story.wardrobe.<id>`, the rows the wardrobe dialog reads through its own
 * scoped `t()`. Built here, once, for any other surface that names a piece.
 */
export function wardrobeKey(idOrSlot: string): string {
    return `story.wardrobe.${idOrSlot}`;
}

/** The pieces Kecleon Wares sells, in catalogue order. */
export function waresAccessories(): AccessoryDefinition[] {
    return ACCESSORIES.filter(def => isEarnedAccessory(def) && def.earnedBy === WARDROBE_WARES);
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

/**
 * The look string read whole: the worn ids, as `parseAccessoryIds` reads
 * them, and each worn slot's cosmetic nudge, any single facing's own included
 * (pmd-contracts `accessory-fit.ts`). A legacy string has no nudge; a nudge for a slot with
 * nothing worn in it is dropped.
 */
export interface AccessoryLook {
    ids: string[];
    fit: AccessoryFit;
}

/** `profile.settings["accessories:<rosterId>"]`, or presence's `accessories`, read whole. */
export function parseAccessoryLook(value: unknown): AccessoryLook {
    const ids = parseAccessoryIds(value);
    if (typeof value !== 'string' || ids.length === 0) return { ids, fit: {} };
    return { ids, fit: wornFit(selectAccessories(ids), parseAccessoryFitTokens(value.split(','))) };
}

/**
 * The look string for `ids` wearing `fit`: the worn ids (as
 * `selectAccessories` keeps them), then the nudges' tokens. The nudge of
 * a slot with no worn piece is dropped, so emptying a slot clears its nudge
 * while swapping the piece in it keeps it. At most an id a slot and
 * `ACCESSORY_FIT_MAX_TOKENS`.
 *
 * A nudge is written as far as a look can hold it (`ACCESSORY_FIT_REACH`): a
 * look string knows no sprite. The wardrobe saves it, and every body draws it,
 * inside the sprite's own frame (`accessoryReach`).
 */
export function formatAccessoryLook(ids: readonly string[], fit: AccessoryFit): string {
    const worn = selectAccessories(ids);
    return [...worn.map(def => def.id), ...formatAccessoryFitTokens(wornFit(worn, fit), ACCESSORY_FIT_REACH)].join(',');
}

/**
 * A look string as it may travel: the known ids and the valid, clamped
 * nudges of the worn slots, junk dropped (`formatAccessoryLook` of
 * `parseAccessoryLook`). Presence goes through it on send and on receive.
 */
export function normalizeAccessoryLook(value: unknown): string {
    const look = parseAccessoryLook(value);
    return formatAccessoryLook(look.ids, look.fit);
}

/**
 * `fit` with only the nudges of the slots `ids` wears (as `selectAccessories`
 * keeps them): what a saved look keeps when its pieces change
 * (`AppearanceService.set`), for a caller that shows the change before the
 * save lands (the player card's Edit look).
 */
export function wornAccessoryFit(ids: readonly string[], fit: AccessoryFit): AccessoryFit {
    return wornFit(selectAccessories(ids), fit);
}

function wornFit(worn: readonly AccessoryDefinition[], fit: AccessoryFit): AccessoryFit {
    const kept: AccessoryFit = {};
    for (const def of worn) {
        const slotFit = fit[def.slot];
        if (slotFit) kept[def.slot] = slotFit;
    }
    return kept;
}

/** The far corner of all a nudge can hold: the largest number a wide token writes. */
const FAR_CORNER: AccessoryNudge = {
    x: ACCESSORY_FIT_REACH.x.max,
    y: ACCESSORY_FIT_REACH.y.max,
    rotation: ACCESSORY_FIT_RULES.rotation.max,
    layer: 'behind',
};

/** The longest fit tokens there are: every slot, and every facing of it, in the far corner. */
const LONGEST_FIT_TOKENS = formatAccessoryFitTokens(
    Object.fromEntries(
        ACCESSORY_FIT_SLOTS.map(slot => [
            slot,
            { ...FAR_CORNER, facings: Object.fromEntries(ACCESSORY_FIT_FACINGS.map(facing => [facing, FAR_CORNER])) },
        ]),
    ),
    ACCESSORY_FIT_REACH,
);

// The whole catalogue is an upper bound even for duplicate-slot input.
const ACCESSORY_WIRE_MAX_LENGTH = [...ACCESSORIES.map(def => def.id), ...LONGEST_FIT_TOKENS].join(',').length;

export function accessorySettingsKey(rosterId: string): string {
    return `accessories:${rosterId}`;
}
