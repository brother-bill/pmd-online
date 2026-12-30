import type { LanternWord } from '@singularity/pmd-contracts';

/**
 * The town's own lanterns on the lantern wall (doc 92 §4): the words the
 * festival scenes already say, hung on the Landing's shore for the rest of the year.
 * Authored, so they may hold names the player's closed list never offers
 * (`LANTERN_TOWN_WORDS`); a word a townsperson shares with the list uses the
 * list's key. The server never knows this table.
 *
 * The wall shows the set of the latest festival this save has seen
 * (`townsfolkLanterns`). Latias and Latios float lanterns in A4-4a with no
 * words given, so they are not here; nor are the hero's and the Partner's
 * own festival lanterns (doc 92 §2.2).
 */

/** The townsfolk's words that are not on the player's list: `story.lanterns.town.<id>`. */
export const LANTERN_TOWN_WORDS = [
    'manaphy',
    'bidoof-refuse',
    'bidoof-take',
    'tyranitar',
    'zangoose',
    'whiscash',
    'kecleon-dinner',
    'ogerpon',
] as const;
export type LanternTownWord = (typeof LANTERN_TOWN_WORDS)[number];

/** Whose lantern it is: `story.lanterns.owner.<id>`, the panel's "Munchlax: …". */
export const LANTERN_OWNERS = [
    'kecleon',
    'tmshop',
    'munchlax',
    'kangaskhan',
    'pachirisu',
    'smeargle',
    'ampharos',
    'manaphy',
    'jirachi',
    'bidoof-gang',
    'bidoof',
    'tyranitar',
    'zangoose',
    'nib',
    'whiscash',
    'kecleon-brothers',
    'ogerpon',
    'partner-jirachi',
] as const;
export type LanternOwner = (typeof LANTERN_OWNERS)[number];

/** What a lantern says: a word of the closed list, or one of the town's own. */
export type LanternText =
    | { readonly kind: 'word'; readonly word: LanternWord }
    | { readonly kind: 'town'; readonly id: LanternTownWord };

/** When an Act 4 row is hung: always, or on one of the save's choices. */
export type LanternTownsfolkWhen = 'always' | 'savings-refuse' | 'savings-take' | 'kecleon-dinner' | 'kecleon-apart';

export interface LanternTownsfolkRow {
    readonly owner: LanternOwner;
    readonly text: LanternText;
    /** The festival that hung it: A2-4b's set, or A4-4a's. */
    readonly festival: 'act2' | 'act4';
    readonly when: LanternTownsfolkWhen;
}

const word = (id: LanternWord): LanternText => ({ kind: 'word', word: id });
const town = (id: LanternTownWord): LanternText => ({ kind: 'town', id });

/** A2-4b's beat, Jirachi's day 4: the wall goes up with it (doc 92 §2.1). */
export const LANTERN_WALL_BEAT = 'act2.jirachi-day-4';
/** A4-4a's beat: from it on the wall carries the Act 4 set. */
export const LANTERN_ACT4_BEAT = 'act4.festival';
/** A2-5's dinner: the Kecleon brothers hang one lantern between them after it. */
export const LANTERN_KECLEON_DINNER_BEAT = 'act2.epilogue.kecleon-dinner';

/**
 * Every townsfolk lantern, in the order the panel lists them (doc 92 §4's
 * two tables). Each Act 2 line is the crowd's line in
 * `story.act2.festival.crowd.*`; each Act 4 one is A4-4a's narration.
 */
export const LANTERN_TOWNSFOLK: readonly LanternTownsfolkRow[] = [
    // After A2-4b, nine lanterns.
    { owner: 'kecleon', text: word('old-sign'), festival: 'act2', when: 'always' },
    { owner: 'tmshop', text: word('old-sign'), festival: 'act2', when: 'always' },
    { owner: 'munchlax', text: word('last-rice-ball'), festival: 'act2', when: 'always' },
    { owner: 'kangaskhan', text: word('good-street'), festival: 'act2', when: 'always' },
    { owner: 'pachirisu', text: word('acorn'), festival: 'act2', when: 'always' },
    { owner: 'smeargle', text: word('dusk'), festival: 'act2', when: 'always' },
    { owner: 'ampharos', text: word('one-name'), festival: 'act2', when: 'always' },
    { owner: 'manaphy', text: town('manaphy'), festival: 'act2', when: 'always' },
    { owner: 'jirachi', text: word('blank'), festival: 'act2', when: 'always' },
    // After A4-4a: these replace the Kecleon brothers' and Jirachi's, and join the rest.
    { owner: 'bidoof-gang', text: town('bidoof-refuse'), festival: 'act4', when: 'savings-refuse' },
    { owner: 'bidoof', text: town('bidoof-take'), festival: 'act4', when: 'savings-take' },
    { owner: 'tyranitar', text: town('tyranitar'), festival: 'act4', when: 'always' },
    { owner: 'zangoose', text: town('zangoose'), festival: 'act4', when: 'always' },
    { owner: 'nib', text: word('blank'), festival: 'act4', when: 'always' },
    { owner: 'whiscash', text: town('whiscash'), festival: 'act4', when: 'always' },
    { owner: 'kecleon-brothers', text: town('kecleon-dinner'), festival: 'act4', when: 'kecleon-dinner' },
    // Without the dinner, two lanterns that drift apart: both the old sign.
    { owner: 'kecleon-brothers', text: word('old-sign'), festival: 'act4', when: 'kecleon-apart' },
    { owner: 'kecleon-brothers', text: word('old-sign'), festival: 'act4', when: 'kecleon-apart' },
    { owner: 'ogerpon', text: town('ogerpon'), festival: 'act4', when: 'always' },
    { owner: 'partner-jirachi', text: word('blank'), festival: 'act4', when: 'always' },
];

/** The Act 2 owners whose lanterns the Act 4 set replaces (doc 92 §4). */
const REPLACED_BY_ACT4: ReadonlySet<LanternOwner> = new Set(['kecleon', 'tmshop', 'jirachi']);

/** What the townsfolk set reads off the save. */
export interface LanternTownState {
    /** A2-4b has played: the wall is up. */
    readonly act2: boolean;
    /** A4-4a has played. */
    readonly act4: boolean;
    /** `bidoof-savings`, or null when it was never answered. */
    readonly savings: 'take' | 'refuse' | null;
    /** The Kecleon brothers' dinner has played. */
    readonly kecleonDinner: boolean;
}

function hangs(when: LanternTownsfolkWhen, state: LanternTownState): boolean {
    switch (when) {
        case 'always':
            return true;
        case 'savings-refuse':
            return state.savings === 'refuse';
        case 'savings-take':
            return state.savings === 'take';
        case 'kecleon-dinner':
            return state.kecleonDinner;
        case 'kecleon-apart':
            return !state.kecleonDinner;
    }
}

/**
 * The townsfolk lanterns on this save's wall: none before the first
 * festival, A2-4b's nine after it, and from A4-4a on the Act 2 set less the
 * three it replaces, plus the Act 4 rows this save's choices hang.
 */
export function townsfolkLanterns(state: LanternTownState): LanternTownsfolkRow[] {
    if (!state.act2) return [];
    if (!state.act4) return LANTERN_TOWNSFOLK.filter(row => row.festival === 'act2');
    return LANTERN_TOWNSFOLK.filter(row =>
        row.festival === 'act2' ? !REPLACED_BY_ACT4.has(row.owner) : hangs(row.when, state),
    );
}
