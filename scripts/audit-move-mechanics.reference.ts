/**
 * What Bulbapedia's Mystery Dungeon pages say about moves the audit
 * (`audit-move-mechanics.ts`) flagged as unchecked: damaging moves in no
 * doc-83 category whose mainline effect no turn-system file names, so the
 * dungeon plays them as plain damage. Each row was read off the move's
 * Bulbapedia page ("In the Mystery Dungeon series", the Explorers row) and
 * cites it. A move no Mystery Dungeon game has is read off the same page's
 * main-series Effect section, which is what doc 83 gives a move EoS never had
 * with no later Mystery Dungeon reading. Keyed by dex id.
 *
 * Below it, the tracking the audit's `## Open items` is written from
 * (`AUDIT_TRACKING`, `CATEGORY_TICKETS`): the ticket, or the reason for none,
 * of each candidate the audit lists under `## Needs a decision`, and of each
 * category ticket that owns a difference.
 */

/** The category ticket under #5461 that owns a gap (doc 83 §3's rule files), or none of them. */
export type ReferenceOwner =
    | 'multi-hit'
    | 'fixed-damage'
    | 'range'
    | 'recoil-drain'
    | 'deferred'
    | 'trapping'
    | 'stat-stages'
    | 'status-chance'
    | 'protection'
    | 'counter'
    | 'self-ko'
    | 'none';

export interface MdReference {
    /** What the Explorers row says the move does, in brief. */
    readonly explorers: string;
    /** Whether the game's current behavior differs from it. */
    readonly differs: boolean;
    /** The gap, said as the audit table says it. */
    readonly gap: string;
    readonly owner: ReferenceOwner;
    /** The file a fix starts in. */
    readonly file: string;
    /** The page read. */
    readonly source: string;
}

const BP = 'https://bulbapedia.bulbagarden.net/wiki/';
const RESOLVER = 'src/app/features/dungeon/lib/turn-system/combat-resolver.ts';
const MOVE_SUPPORT = 'src/app/features/dungeon/lib/turn-system/move-support.ts';

/**
 * Read 2026-12-05 through the wiki's API (`action=parse&prop=wikitext`),
 * the "Pokémon Mystery Dungeon series" section of each page. A move EoS
 * never had is read off its Gates to Infinity, Super Mystery Dungeon or
 * Rescue Team DX rows, whichever Mystery Dungeon data there is for it.
 */
export const MD_REFERENCE: Readonly<Record<string, MdReference>> = {
    acrobatics: {
        explorers: 'Super Mystery Dungeon: double damage when the user holds no item (Gates to Infinity: +50%).',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-move-power.ts',
        source: `${BP}Acrobatics_(move)`,
    },
    hex: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: 50% more damage on a target with a bad status condition.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-move-power.ts',
        source: `${BP}Hex_(move)`,
    },
    venoshock: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: double damage on a poisoned target.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-move-power.ts',
        source: `${BP}Venoshock_(move)`,
    },
    stompingtantrum: {
        explorers: 'Rescue Team DX: more damage when the user\'s last move failed.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/features/dungeon/lib/turn-system/move-outcome.ts',
        source: `${BP}Stomping_Tantrum_(move)`,
    },
    dragontail: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage, then the enemy is blown back ten tiles (5 HP to it and anyone it hits), as Roar and Whirlwind do.',
        differs: false,
        gap: '',
        owner: 'none',
        file: MOVE_SUPPORT,
        source: `${BP}Dragon_Tail_(move)`,
    },
    circlethrow: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage, then the enemy is blown back ten tiles (5 HP to it and anyone it hits), as Roar and Whirlwind do.',
        differs: false,
        gap: '',
        owner: 'none',
        file: MOVE_SUPPORT,
        source: `${BP}Circle_Throw_(move)`,
    },
    voltswitch: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage, then the user swaps places with a teammate right behind it.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Volt_Switch_(move)`,
    },
    retaliate: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: a Pokémon that knows it gets its Attack sharply raised when a teammate faints.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/features/dungeon/lib/turn-system/retaliate.ts',
        source: `${BP}Retaliate_(move)`,
    },
    clearsmog: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage, and the enemy\'s stat changes are reset.',
        differs: true,
        gap: 'plain damage: the target\'s stages are not reset',
        owner: 'stat-stages',
        file: 'src/app/shared/lib/pokemon-data/move-rules/stat-stages.ts',
        source: `${BP}Clear_Smog_(move)`,
    },
    fellstinger: {
        explorers: 'Super Mystery Dungeon: when it makes its target faint, the user\'s Attack rises two stages.',
        differs: true,
        gap: 'plain damage: no Attack rise on a knockout',
        owner: 'stat-stages',
        file: 'src/app/shared/lib/pokemon-data/move-rules/stat-stages.ts',
        source: `${BP}Fell_Stinger_(move)`,
    },
    smackdown: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: a Flying or levitating enemy is left Grounded, so Ground moves hit it.',
        differs: true,
        gap: 'plain damage: no Grounded status',
        owner: 'status-chance',
        file: 'src/app/shared/lib/pokemon-data/move-rules/status-chance.ts',
        source: `${BP}Smack_Down_(move)`,
    },
    throatchop: {
        explorers: 'Rescue Team DX: damage, and the Throat Chop status stops the target using sound-based moves.',
        differs: true,
        gap: 'plain damage: no Throat Chop status',
        owner: 'status-chance',
        file: 'src/app/shared/lib/pokemon-data/move-rules/status-chance.ts',
        source: `${BP}Throat_Chop_(move)`,
    },
    chipaway: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: ignores the target\'s Defense and evasion stages.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-damage.ts',
        source: `${BP}Chip_Away_(move)`,
    },
    sacredsword: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: ignores the target\'s Defense and evasion stages.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-damage.ts',
        source: `${BP}Sacred_Sword_(move)`,
    },
    psyshock: {
        explorers: 'Gates to Infinity and Super Mystery Dungeon: damage from the target\'s Defense, not its Sp. Def.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/pmd-damage.ts',
        source: `${BP}Psyshock_(move)`,
    },

    // ─── Doc 06 §3.11's eleven held Scarlet and Violet TMs ───
    // Read 2026-12-13 off the Wayback Machine's December 2026 snapshots of
    // each page (Bulbapedia's own API answered this job's requests with a
    // Cloudflare challenge). Only the Pledges have a Mystery Dungeon section;
    // the other eight are in no Mystery Dungeon game, so each row is the
    // main series' Effect section held to doc 83's rules. A row that reads
    // `same` is a move doc 06 §3.11's rule sells; a `differs` row stays off
    // `TM_LIST` until its owner's fix lands.
    alluringvoice: {
        explorers: 'No Mystery Dungeon game. Main series: damage, and the target is confused if its stats rose earlier that turn.',
        differs: true,
        gap: 'plain damage: no confusion on a target whose stats rose',
        owner: 'status-chance',
        file: 'src/app/shared/lib/pokemon-data/move-rules/status-chance.ts',
        source: `${BP}Alluring_Voice_(move)`,
    },
    burningjealousy: {
        explorers: 'No Mystery Dungeon game. Main series: damage to every adjacent foe, and a foe whose stats rose earlier that turn is burned.',
        differs: true,
        gap: 'plain damage: no burn on a target whose stats rose',
        owner: 'status-chance',
        file: 'src/app/shared/lib/pokemon-data/move-rules/status-chance.ts',
        source: `${BP}Burning_Jealousy_(move)`,
    },
    firepledge: {
        explorers: 'Super Mystery Dungeon: damage; with Water or Grass Pledge in an Alliance, a rainbow or a sea of fire. Rescue Team DX: the combination fires with an adjacent teammate who knows the partner Pledge. This game has neither Alliances nor that combination, so a lone Pledge is damage, as in the main series.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Fire_Pledge_(move)`,
    },
    grasspledge: {
        explorers: 'Super Mystery Dungeon: damage; with Water or Fire Pledge in an Alliance, a swamp or a sea of fire. Rescue Team DX: the combination fires with an adjacent teammate who knows the partner Pledge. This game has neither Alliances nor that combination, so a lone Pledge is damage, as in the main series.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Grass_Pledge_(move)`,
    },
    waterpledge: {
        explorers: 'Super Mystery Dungeon: damage; with Fire or Grass Pledge in an Alliance, a rainbow or a swamp. Rescue Team DX: the combination fires with an adjacent teammate who knows the partner Pledge. This game has neither Alliances nor that combination, so a lone Pledge is damage, as in the main series.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Water_Pledge_(move)`,
    },
    flipturn: {
        explorers: 'No Mystery Dungeon game. Main series: damage, then the user switches out, as Volt Switch does; here it takes Volt Switch\'s dungeon shape (trade places with the teammate right behind).',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/shared/lib/pokemon-data/move-rules/teammate-swap.ts',
        source: `${BP}Flip_Turn_(move)`,
    },
    grassyglide: {
        explorers: 'No Mystery Dungeon game. Main series: damage, with +1 priority while a grounded user stands on Grassy Terrain.',
        differs: true,
        gap: 'plain front-1 hit: no front-2 dash on Grassy Terrain (§4.2 makes +1 priority the dash)',
        owner: 'range',
        file: 'src/app/shared/lib/pokemon-data/move-rules/range.ts',
        source: `${BP}Grassy_Glide_(move)`,
    },
    poltergeist: {
        explorers: 'No Mystery Dungeon game. Main series: damage only when the target holds an item; against an empty hand it fails.',
        differs: true,
        gap: 'plain damage: hits a target that holds no item',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Poltergeist_(move)`,
    },
    supercellslam: {
        explorers: 'No Mystery Dungeon game. Main series: damage; a miss hurts the user by half its max HP.',
        differs: true,
        gap: 'plain damage: a miss costs the user nothing (no crash damage, #6485)',
        owner: 'recoil-drain',
        file: RESOLVER,
        source: `${BP}Supercell_Slam_(move)`,
    },
    temperflare: {
        explorers: 'No Mystery Dungeon game. Main series: double power when the user\'s last move failed, Stomping Tantrum\'s rule, which it takes here.',
        differs: false,
        gap: '',
        owner: 'none',
        file: 'src/app/features/dungeon/lib/turn-system/move-outcome.ts',
        source: `${BP}Temper_Flare_(move)`,
    },
    terablast: {
        explorers: 'No Mystery Dungeon game. Main series: damage; only a Terastallized user changes its type or category, and this game has no Terastal.',
        differs: false,
        gap: '',
        owner: 'none',
        file: RESOLVER,
        source: `${BP}Tera_Blast_(move)`,
    },
};

// ─── Tracking ──────────────────────────────────────────────────────────────

/**
 * How one piece of the audit's undone work is tracked: the ticket that holds
 * it (`#1234`, or another repository's `api-time#620`), or `none` with the
 * reason it needs no ticket. It becomes the opening of the doc's Open items
 * bullet (docs/design/README.md, "Open items"; `pnpm run lint:doc-followups`).
 */
export type Tracking = { readonly ticket: string } | { readonly none: string };

/** The `AUDIT_TRACKING` key of the row for every unchecked move without a row of its own. */
export const UNCHECKED_GROUP = 'unchecked-group';

/**
 * The tracking of each Needs a decision candidate the audit emits: a
 * priority move not yet checked against Bulbapedia, or a difference no
 * category ticket under #5461 owns. Keyed by dex id, or `UNCHECKED_GROUP`
 * for every unchecked move without a row of its own. A candidate with no row
 * renders an Open items bullet with no ticket, which `lint:doc-followups`
 * fails, so a new candidate cannot land untracked.
 */
export const AUDIT_TRACKING: Readonly<Record<string, Tracking>> = {
    /** #6320: check the unchecked moves against Bulbapedia's Mystery Dungeon pages (#6319 files it as its own ticket). */
    [UNCHECKED_GROUP]: { ticket: '#6320' },
};

/**
 * The category ticket under #5461 that owns each category's differences
 * (doc 83 §7). The children were filed without numbers of their own in this
 * repository: every category commit cites the parent ("Stat moves: … (#5461)",
 * "(#5461, deferred)"), and the owner confirmed on 2026-12-12 that there are
 * no separate child tickets, so each row cites #5461. A category with no row renders its Open items bullet with no ticket.
 */
export const CATEGORY_TICKETS: Readonly<Partial<Record<Exclude<ReferenceOwner, 'none'>, Tracking>>> = {
    'multi-hit': { ticket: '#5461' },
    'fixed-damage': { ticket: '#5461' },
    range: { ticket: '#5461' },
    'recoil-drain': { ticket: '#5461' },
    deferred: { ticket: '#5461' },
    trapping: { ticket: '#5461' },
    'stat-stages': { ticket: '#5461' },
    'status-chance': { ticket: '#5461' },
    protection: { ticket: '#5461' },
    counter: { ticket: '#5461' },
    'self-ko': { ticket: '#5461' },
};
