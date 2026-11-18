import { DANGER_RANGE_TILES } from '../multiplayer/lib/floor-state';
import type { TypeName } from '@pkmn/data';
import { LibGamepadButton } from '@singularity/ngx-ui';
import {
    WORLD_CAPACITY_DEFAULT, WORLD_NAMES_DEFAULT, isVaultEligible, stallSlotsForTier,
} from '@singularity/pmd-contracts';
import { BALANCE, BOARD } from '../../shared/config/balance.config';
import {
    CRAFT_RECIPES, CRAFT_STATIONS, starterCraftRecipeIds, type CraftStationId,
} from '../../shared/config/craft-recipes.config';
import {
    DUNGEON_REGISTRY, MAX_DUNGEON_FLOORS, MIN_DUNGEON_FLOORS,
    bossLevel, dungeonLevel, enemyLevelForFloor, floorsForDungeon, rankBand, recommendedLevel,
} from '../../shared/config/dungeon-registry';
import { FACE_IN_PLACE_KEYS } from '../../shared/config/dungeon-grid/dungeon.config';
import { FLOWER_SPECIES_DEFS } from '../../shared/config/flower-genetics';
import { FURNITURE_REGISTRY } from '../../shared/config/furniture-registry';
import { FURNITURE_SETS, type FurnitureSetId } from '../home/config/furniture-sets.config';
import { HOME_TIERS } from '../../shared/config/home.config';
import { DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS, type InputAction } from '../../shared/config/input-bindings.config';
import type { ItemCategoryId, ItemDef } from '../../shared/config/item-registry';
import { ITEM_REGISTRY, WATERING_CAN_ID, describeItem, getItemDef } from '../../shared/config/item-registry';
import { PIT_BOSS_INTERVAL, PIT_ENTRY_LEVEL, PIT_SEGMENT_FLOORS } from '../../shared/config/pit-config';
import { RAID_DUNGEON_LEVEL, RAID_FLOORS, raidBossLevel } from '../../shared/config/raid-config';
import { RANK_TIERS } from '../../shared/config/rank.config';
import { REGIONS, THREADS } from '../../shared/config/regions/regions.config';
import {
    RESCUE_CODE_GROUP_SIZE, RESCUE_CODE_LENGTH,
} from '../dungeon/lib/rescue-code/rescue-code';
import { STARTER_HOME_THEMES } from '../../shared/config/home/starter-home.config';
import { STORY_QUESTS } from '../story/config/story-quests';
import { TRAP_DEFS, TrapType, trapDisplayName } from '../../shared/config/trap-table';
import { TOWN_FEATURES } from '../../shared/config/town/town-features';
import { STATUS_META, wonderTileCureLists } from '../dungeon/lib/turn-system/status-engine';
import { isMoveImplemented } from '../dungeon/lib/turn-system/move-support';
import { PMD_ABILITY_EFFECTS } from '../../shared/lib/pokemon-data/pmd-ability-effects';
import type { PMDAbilityEffect } from '../../shared/lib/pokemon-data/pmd-ability-effects';
import { IQ_SKILLS } from '../../shared/lib/pokemon-data/pmd-iq';
import { pmdGenerations } from '../../shared/lib/pokemon-data/pmd-generations';
import { PMD_VARIABLE_DAMAGE } from '../../shared/lib/pokemon-data/pmd-move-overrides';
import { calcPMDTypeEffectiveness } from '../../shared/lib/pokemon-data/pmd-type-effectiveness';
import { COLOSSEUM_CONSUMABLES, CONSUMABLE_IDS } from '../colosseum/lib/colosseum-consumables';
import { KIT_TEMPLATES } from '../colosseum/lib/colosseum-kit';
import { FINAL_BOUT, ladderRowFor, opponentLevelFor } from '../colosseum/lib/colosseum-opponents';
import { KIT_RARITIES, type ConsumableId, type KitRarity } from '../colosseum/lib/colosseum-types';
import { countsByStack } from '../../shared/lib/items/storage-pools';
import { TRADE_CATEGORY_RULES } from '../../shared/lib/items/item-trade';
import { firstClearLevelCap } from '../dungeon/lib/progression/first-clear-cap';
import { lostLimit } from '../restaurant/lib/kitchen/kitchen-run';
import { stageToMultiplier } from '../../shared/lib/pokemon-data/pmd-types';
import type { WikiSection, WikiTable } from './wiki.models';

const TYPES: readonly TypeName[] = [
    'Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison',
    'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy',
];
const gen = pmdGenerations.get(9);

/** Derived from the SAME chart converter combat uses; unlisted pairings are neutral. */
export const TYPE_CHART: WikiTable = {
    caption: 'Single-type matchups: move type → defending types (unlisted types take ×1)',
    headings: ['Move type', '×1.4', '×0.7', '×0.5', 'Declared ×0*'],
    rows: TYPES.map(attack => [
        attack,
        ...[1.4, 0.7, 0.5, 0].map(multiplier => TYPES.filter(defend =>
            calcPMDTypeEffectiveness(attack, [defend], gen) === multiplier,
        ).join(', ') || 'None'),
    ]),
};

export const ACCURACY_STAGES: WikiTable = {
    caption: 'Accuracy and evasion stage multipliers (these are not the damage-stat multipliers)',
    headings: ['Stage relative to neutral', 'Multiplier'],
    rows: Array.from({ length: 21 }, (_, stage) => [
        stage > 10 ? `+${stage - 10}` : String(stage - 10),
        `×${stageToMultiplier(stage)}`,
    ]),
};

// ─────────────────────────────────────────────────────────────────────────
// Derived reference tables
//
// Everything below reads the SAME registry the game runs on. That is the
// whole design: a hand-kept list of 900 moves or 100 abilities is wrong the
// week after it is written, and nothing tells you. These regenerate on every
// build, and `wiki.content.spec.ts` fences the few places where this file
// still has to know something the registry cannot say — each of those is a
// named constant below with a spec that fails if the registry moves under it.
// ─────────────────────────────────────────────────────────────────────────

/** `a, b and c` — a list as a sentence says it. */
function listAnd(items: readonly string[]): string {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function listOr(items: readonly string[]): string {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

function percent(fraction: number): string {
    return `${Math.round(fraction * 1000) / 10}%`;
}

// ─── Moves ───

/**
 * Why a move the game will never hand you is blocked. Derived from the dex
 * entry, not from a list: `isMoveImplemented` is the gate, and these buckets
 * only explain its answer. A new mechanic moves names OUT of here the day it
 * lands, with no edit to this file.
 */
function blockedReason(move: {
    sideCondition?: unknown;
    terrain?: unknown;
    pseudoWeather?: unknown;
    slotCondition?: unknown;
    selfSwitch?: unknown;
    forceSwitch?: unknown;
    volatileStatus?: unknown;
}): string {
    if (move.sideCondition) return 'Team-wide field effect';
    if (move.terrain || move.pseudoWeather) return 'Battlefield rule';
    if (move.slotCondition) return 'Delayed wish';
    if (move.selfSwitch || move.forceSwitch) return 'Switching a Pokémon out';
    if (move.volatileStatus) return 'A condition the engine has no state for';
    return 'Something else the engine does not model';
}

/** The order blocked-move buckets are presented in (worst-understood last). */
const BLOCKED_REASON_ORDER: readonly string[] = [
    'Team-wide field effect',
    'Battlefield rule',
    'Switching a Pokémon out',
    'Delayed wish',
    'A condition the engine has no state for',
    'Something else the engine does not model',
];

interface MoveSupportSplit {
    total: number;
    implemented: number;
    statusTotal: number;
    statusImplemented: number;
    blocked: Map<string, string[]>;
}

function splitMoves(): MoveSupportSplit {
    const blocked = new Map<string, string[]>();
    let total = 0;
    let implemented = 0;
    let statusTotal = 0;
    let statusImplemented = 0;
    for (const move of gen.moves) {
        total++;
        const isStatus = move.category === 'Status';
        if (isStatus) statusTotal++;
        if (isMoveImplemented(move.name)) {
            implemented++;
            if (isStatus) statusImplemented++;
            continue;
        }
        const reason = blockedReason(move);
        const names = blocked.get(reason) ?? [];
        names.push(move.name);
        blocked.set(reason, names);
    }
    return { total, implemented, statusTotal, statusImplemented, blocked };
}

export const MOVE_SUPPORT: MoveSupportSplit = splitMoves();

export const BLOCKED_MOVES: WikiTable = {
    caption: 'Moves the game will never teach, spawn or let you cast, and why (read from the game data)',
    headings: ['Reason it is blocked', 'How many', 'Moves'],
    rows: BLOCKED_REASON_ORDER
        .filter(reason => MOVE_SUPPORT.blocked.has(reason))
        .map(reason => {
            const names = [...(MOVE_SUPPORT.blocked.get(reason) ?? [])].sort();
            return [reason, String(names.length), names.join(', ')];
        }),
};

// ─── Status conditions ───

export const STATUS_TABLE: WikiTable = {
    caption: 'Every condition the dungeon engine models (read from the game data)',
    headings: ['Condition', 'Kind', 'How long it lasts', 'Types it cannot touch', 'On a boss'],
    rows: Object.values(STATUS_META).map(meta => [
        meta.label,
        meta.beneficial
            ? 'A guard you put on yourself'
            : meta.major
                ? 'Major — only one major condition at a time'
                : 'Minor — stacks with anything',
        meta.duration === null
            ? 'Until cured, or the floor ends'
            : meta.duration[0] === meta.duration[1]
                ? `${meta.duration[0]} turn${meta.duration[0] === 1 ? '' : 's'}`
                : `${meta.duration[0]}–${meta.duration[1]} turns`,
        meta.immuneTypes.length > 0 ? `${meta.immuneTypes.join(', ')} types` : 'No type resists it',
        meta.bossBlocked
            ? 'Never lands'
            : meta.bossMaxTurns !== undefined
                ? `Halved, then capped at ${meta.bossMaxTurns} turn${meta.bossMaxTurns === 1 ? '' : 's'}`
                : 'Halved duration',
    ]),
};

/**
 * PMD conditions the engine does NOT have (design doc 30 §1.1). Curated —
 * an absence cannot be derived from a registry that has no row for it — but
 * fenced: `wiki.content.spec.ts` fails if any name here turns up as a real
 * `STATUS_META` label, which is exactly what happens when one gets built.
 *
 * Eight names left this list in one change (G4d) and the two survivors are
 * both held back for a stated reason rather than for want of attention:
 *
 *  - **Cross-Eyed** shows every enemy as a random OTHER species. The state
 *    and a producer are the easy half; the consumer is a live per-enemy
 *    sprite swap, which means loading an atlas per body on the floor — a
 *    cost this game measures (`pnpm run measure:sprite-load`) and does not
 *    spend on a status effect without a budget for it.
 *  - **Transformed** turns the user into a Pokémon that can appear on this
 *    floor: a second species' stats, moveset, typing and sprite worn by an
 *    entity that already has all four. It is its own ticket.
 */
export const UNMODELLED_STATUSES: readonly string[] = ['Cross-Eyed', 'Transformed'];

// ─── Traps ───

/**
 * What each trap does, in a player's words. The trap TABLE owns identity,
 * art and spawn weights; the effects live in the turn system, which is code
 * rather than data, so these sentences are the one part of this section that
 * is written rather than read. `wiki.content.spec.ts` requires this map's
 * keys to be exactly the table's rows, so a new trap cannot ship undocumented
 * and a removed one cannot linger here.
 */
const TRAP_EFFECTS: Record<TrapType, string> = {
    [TrapType.Warp]: 'Throws whoever steps on it to a random spot elsewhere on the floor.',
    [TrapType.Spin]: 'Spins the stepper on the spot, leaving it confused and facing the wrong way.',
    [TrapType.Poison]: 'Poisons the stepper, which then bleeds HP until it is cured or the floor ends.',
    [TrapType.Trip]: 'Trips whoever steps on it, shaking one item loose onto the floor. Only the leader carries the Treasure Bag, so only the leader loses a bag item; everyone else drops what it was holding, and an empty-handed one just trips.',
    [TrapType.Mud]: `Knocks ${BALANCE.trapMudStages} stage off one of the stepper's stats.`,
    [TrapType.Grimy]: 'Turns food in the bag grimy, so eating it may poison or sleep you.',
    [TrapType.Summon]: `Calls ${BALANCE.trapSummonMin}–${BALANCE.trapSummonMax} enemies to the tiles around the stepper.`,
    [TrapType.Pitfall]: 'Drops the stepper straight through to the next floor, alone.',
    [TrapType.Gust]: 'A blast of wind that blows the stepper back and can leave it reeling.',
    [TrapType.Slumber]: 'Puts the stepper to sleep.',
    [TrapType.Slow]: 'Lowers the stepper’s travel speed, so it moves less often than everyone else.',
    [TrapType.Seal]: 'Seals the stepper’s moves: only the regular attack is left until it wears off.',
    [TrapType.SelfDestruct]: `Explodes on the stepper and the ring of tiles around it, for ${percent(BALANCE.trapSelfDestructHpFraction)} of each victim’s own maximum HP (never less than ${BALANCE.trapBlastMinDamage}).`,
    [TrapType.Explosion]: `A bigger blast, ${BALANCE.trapExplosionRadius} tiles across, for ${percent(BALANCE.trapExplosionHpFraction)} of each victim’s own maximum HP (never less than ${BALANCE.trapBlastMinDamage}).`,
    [TrapType.PpZero]: 'Empties the PP of one of the stepper’s moves.',
    [TrapType.Chestnut]: `Drops a chestnut for a flat ${BALANCE.trapChestnutDamage} damage — it never scales with level, so it stings early and is nothing late.`,
    [TrapType.Pokemon]: `Turns up to ${BALANCE.trapPokemonMaxSpawns} items lying on the floor into enemies.`,
    [TrapType.Random]: 'Fires a different trap’s effect at random.',
    [TrapType.Sticky]: 'Glues one pile in the bag shut — or the item the stepper is holding. A stuck pile cannot be used, thrown, given, dropped or sold, and a stuck held item cannot be taken off at all; a Cleanse Orb is the only way out.',
    [TrapType.Trigger]: 'Rings the floor rather than doing anything itself — everything nearby knows where you are.',
    [TrapType.Grudge]: BALANCE.grudgeTrapRelativeToStepper
        ? 'Turns whoever sprang it against the other side: every Pokémon opposing the stepper bears a grudge, and knocking one out empties the PP of the move that did it.'
        : 'Nothing happens to the stepper. Every enemy on the floor bears a grudge instead, and knocking one out empties the PP of the move that did it — so a Grudge Trap is paid for later, one move at a time. The regular attack has no PP, so it is always free.',
    [TrapType.WonderTile]: 'Not a trap at all. A permanent, always-visible tile that wipes stat changes and shakes off conditions.',
};

const WONDER_TILE = wonderTileCureLists();

export const WONDER_TILE_TABLE: WikiTable = {
    caption: 'What a Wonder Tile shakes off, and what it leaves alone (read from the game data)',
    headings: ['Outcome', 'Conditions'],
    rows: [
        ['Cured', WONDER_TILE.cured.map(type => STATUS_META[type].label).join(', ')],
        ['Left on you', WONDER_TILE.kept.map(type => STATUS_META[type].label).join(', ')],
    ],
};

/**
 * How many hazards and how many always-on tiles the registry holds. Read
 * rather than written, because the prose beside the table used to say
 * "Twenty traps and one tile" — a sentence that was correct on the day it
 * was typed and would have been a lie the moment the Grudge row landed.
 */
export const TRAP_COUNTS = {
    traps: TRAP_DEFS.filter(def => def.kind === 'trap').length,
    tiles: TRAP_DEFS.filter(def => def.kind === 'tile').length,
};

export const TRAP_TABLE_WIKI: WikiTable = {
    caption: 'Traps and floor tiles a dungeon can lay (read from the game data)',
    headings: ['Name', 'Hidden?', 'Can a floater avoid it?', 'Where it shows up', 'What it does'],
    rows: TRAP_DEFS.map(def => {
        const bands = (['early', 'mid', 'late'] as const)
            .filter(band => def.weight[band] > 0)
            .map(band => `${band} ${def.weight[band]}`);
        return [
            trapDisplayName(def.type),
            def.kind === 'tile' ? 'No — always drawn' : 'Yes, until stepped on or revealed',
            def.ground ? 'Yes — Flying types and Levitate float over it' : 'No — it catches everyone',
            bands.length > 0 ? bands.join(', ') : 'Never laid',
            TRAP_EFFECTS[def.type],
        ];
    }),
};

// ─── Abilities ───

/**
 * Abilities whose `mechanic` is `none` in the PMD table but which DO change
 * the game somewhere else. Today that is exactly one: Levitate is a movement
 * rule, resolved by the terrain system, and never reaches the battle engine.
 * Fenced by the spec — a name here that stops being `none` is a red test,
 * which is the moment the ability got a real mechanic and this row is a lie.
 */
const ABILITY_HANDLED_ELSEWHERE: Record<string, string> = {
    Levitate: 'Works, but as movement, not as a battle effect: the holder is airborne, so it crosses water, lava and chasms and floats over ground traps. It does not grant the main series’ Ground immunity here.',
};

function abilityState(name: string, kind: string): string {
    if (ABILITY_HANDLED_ELSEWHERE[name]) return 'Works — outside the battle engine';
    switch (kind) {
        case 'none': return 'Described only — no effect yet';
        case 'declined': return 'Does nothing, on purpose';
        case 'smogonDamage': return 'Works — through the damage calculator';
        default: return 'Works — this game’s own engine applies it';
    }
}

/**
 * The third column. A declined ability says WHY in its own data, and that
 * sentence is worth more to a reader than repeating a description of
 * something that will never happen — so it replaces it, the same way the
 * handled-elsewhere note replaces Levitate's.
 */
function abilityDetail(effect: PMDAbilityEffect): string {
    if (ABILITY_HANDLED_ELSEWHERE[effect.name]) return ABILITY_HANDLED_ELSEWHERE[effect.name];
    if (effect.mechanic.kind === 'declined') {
        return `${effect.pmdDesc} — deliberately not modeled: ${effect.mechanic.reason}`;
    }
    return effect.pmdDesc;
}

export const ABILITY_TABLE: WikiTable = {
    caption: 'Abilities with a Mystery Dungeon description, and whether this game acts on them (read from the game data)',
    headings: ['Ability', 'State', 'What it is supposed to do'],
    rows: Object.values(PMD_ABILITY_EFFECTS)
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(effect => [
            effect.name,
            abilityState(effect.name, effect.mechanic.kind),
            abilityDetail(effect),
        ]),
};

export const ABILITY_COUNTS = {
    total: Object.keys(PMD_ABILITY_EFFECTS).length,
    /**
     * Described and not built — the honest gap. Distinct from `declined`,
     * which is "we looked at this and decided not to", and from the
     * handled-elsewhere row, which works but not in the battle engine.
     */
    inert: Object.values(PMD_ABILITY_EFFECTS).filter(
        e => e.mechanic.kind === 'none' && !ABILITY_HANDLED_ELSEWHERE[e.name],
    ).length,
    /** Deliberately not modelled, each with its reason printed in the table. */
    declined: Object.values(PMD_ABILITY_EFFECTS).filter(e => e.mechanic.kind === 'declined')
        .length,
};

/**
 * How the abilities section opens about its gaps — a sentence rather than a
 * number, because the number is now zero and "0 abilities are described but
 * do nothing" is a worse way of saying "none are". It still READS the count,
 * so the day one is added the page says so on its own.
 */
export function abilityGapSentence(): string {
    const declined = `${ABILITY_COUNTS.declined} do nothing on purpose, and the table gives the reason for each`;
    return ABILITY_COUNTS.inert === 0
        ? `Every one of them now does something, or says why it does not: ${declined}.`
        : `Of those, ${ABILITY_COUNTS.inert} are described and not yet built, and a further ${declined}.`;
}

/** The declined abilities and their reasons, for the prose below the table. */
export const ABILITY_DECLINED: WikiTable = {
    caption: 'Abilities this game deliberately does not model, and why (read from the game data)',
    headings: ['Ability', 'Why it does nothing'],
    rows: Object.values(PMD_ABILITY_EFFECTS)
        .filter(e => e.mechanic.kind === 'declined')
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(e => [e.name, e.mechanic.kind === 'declined' ? e.mechanic.reason : '']),
};

// ─── IQ skills ───

/**
 * IQ skills that unlock but do nothing, and why (design doc 30 §1.5 and the
 * header of `turn-system/iq-skills.ts`). Curated for the same reason as the
 * statuses: "there is no code for this" is not a field on a data row. The
 * spec checks every name is a real skill, so a rename in the generated table
 * is caught here rather than discovered by a player. Empty since 2026-11-18,
 * when the last five got an effect (`IQ_SKILLS_ADAPTED`); the counts and the
 * sentences below read it, so a skill put back here shows up everywhere.
 */
const IQ_SKILLS_INERT: Record<string, string> = {};

/**
 * Skills that work, but as the closest version of the original this game can
 * build, because the exact Explorers of Sky rule needs something it does not
 * have. The table prints this text instead of the original's one-liner, so a
 * player reads what the skill does HERE. The spec checks these are real
 * skills and on no other list.
 */
const IQ_SKILLS_ADAPTED: Record<string, string> = {
    Escapist: 'Once its HP is down to a quarter, it backs away from every foe it can see, the way the “Get away from here” order makes an ally do. A cornered Pokémon still fights, and “Wait there” still holds it to its tile.',
    Collector: 'A foe it knocks out sometimes leaves a Nifty, Heavy or Dainty Box where it fell (a 4% chance). Beaten foes drop nothing here otherwise, so this starts from nothing rather than multiplying a drop rate.',
    'Item Master': 'An ally uses the item it is holding when it needs it: a healing berry at half HP or less, a cure for a condition it has, a Leppa Berry for a move out of PP. A held Reviver Seed revives it on the spot, without asking and without touching the bag. It does nothing for the leader, whose pockets are the bag.',
    'Item Catcher': 'It catches anything thrown at it into the bag — seeds and thorns included — when it is the first Pokémon the throw reaches. Nothing in this game throws items at your team, so this is about your own team’s throws; food and other harmless items are caught with or without it.',
    'Nature Gifter': 'When the leader eats a berry or seed that heals, cures or restores PP, every ally on the floor who needs it gets the same effect. A seed that harms, like a Sleep Seed, stays the leader’s alone.',
};

/**
 * Skills that unlock and change nothing because nothing was MISSING — the
 * ally AI already behaves this way for everyone. Split out of the inert map
 * on 2026-09-21: counting them as gaps overstated what is unbuilt, and the
 * difference matters to a player deciding whether a Gummi was wasted. The
 * spec checks these names are real skills, exactly as it does the inert ones.
 */
const IQ_SKILLS_ALREADY_COVERED: Record<string, string> = {
    'Course Checker': 'Nothing to add: the ally AI already refuses to fire a move that cannot reach.',
    'Exclusive Move-User': 'Nothing to add: the ally AI already prefers a real move over the regular attack.',
    'Status Checker': 'Nothing to add: the ally AI already skips a status move aimed at an already-afflicted target.',
};

function iqState(name: string): string {
    if (IQ_SKILLS_INERT[name]) return 'Unlocks, but does nothing';
    if (IQ_SKILLS_ALREADY_COVERED[name]) return 'Works — it was already how allies behave';
    if (IQ_SKILLS_ADAPTED[name]) return 'Works — this game’s closest version';
    return 'Works';
}

export const IQ_TABLE: WikiTable = {
    caption: 'Every IQ skill, the IQ that unlocks it, and whether it does anything (read from the game data)',
    headings: ['Skill', 'IQ needed', 'IQ groups', 'State', 'Effect'],
    rows: IQ_SKILLS.map(skill => [
        skill.name,
        String(skill.iqvReq),
        skill.groups.length === 10 ? 'All groups' : skill.groups.split('').join(', '),
        iqState(skill.name),
        IQ_SKILLS_INERT[skill.name] ??
            IQ_SKILLS_ALREADY_COVERED[skill.name] ??
            IQ_SKILLS_ADAPTED[skill.name] ??
            skill.effect,
    ]),
};

export const IQ_COUNTS = {
    total: IQ_SKILLS.length,
    inert: Object.keys(IQ_SKILLS_INERT).length,
    alreadyCovered: Object.keys(IQ_SKILLS_ALREADY_COVERED).length,
    adapted: Object.keys(IQ_SKILLS_ADAPTED).length,
};

/**
 * The opening count of the IQ section, which has to read like English when
 * no skill is inert — derived, so a skill put back on the inert list brings
 * the number back by itself.
 */
export function iqGapSentence(): string {
    const working = IQ_COUNTS.total - IQ_COUNTS.inert;
    return IQ_COUNTS.inert === 0
        ? `There are ${IQ_COUNTS.total} skills, and every one of them does something.`
        : `There are ${IQ_COUNTS.total} skills. ${working} of them do something; ${IQ_COUNTS.inert} unlock and then sit there.`;
}

// ─── Items ───

/**
 * The two Specs hooks the game's own `describeItem` has no sentence for yet.
 * Read off the same `held` flags the engine reads (`minimapRevealsFor`,
 * `canZoomDungeon`), so a third pair — or a rename — needs no edit here.
 */
function specsLine(item: ItemDef): string | null {
    const reveals = item.held?.revealsOnMap ?? [];
    if (reveals.length > 0) {
        const what = reveals.map(kind => (kind === 'foes' ? 'Pokémon' : 'items')).join(' and ');
        const reach = BALANCE.xrayRevealRadiusTiles === null
            ? 'anywhere on the floor, explored or not'
            : `within ${BALANCE.xrayRevealRadiusTiles} tiles of you, explored or not`;
        return `While the leader holds it, the minimap shows ${what} ${reach}.`;
    }
    if (item.held?.dungeonZoom) {
        const { min, max } = BALANCE.dungeonZoom;
        return `While the leader holds it, the dungeon camera zooms between ×${min} and ×${max}. Without it the view is pinned.`;
    }
    return null;
}

function itemLine(item: ItemDef): string {
    const parts = [describeItem(item.id)];
    const specs = specsLine(item);
    if (specs) parts.push(specs);
    if (item.megaStone) {
        parts.push('Mega stone: the matching species holds it and enters dungeons already Mega Evolved.');
    }
    if (item.evolutionItem) parts.push('Used up at the Luminous Spring, not carried into battle.');
    // Crafting stock and tools are sold from fixed shelves, never a daily
    // roll (doc 53 §2.3), so a zero weight says nothing about where to buy.
    const shelved = item.category === 'furniture' || item.category === 'material' || item.category === 'tool';
    if (item.shopWeight === 0 && !shelved) parts.push('Kecleon never stocks it.');
    if (item.stackable === false) parts.push('Does not stack — every copy takes its own bag slot.');
    // The Post's own rule, not `ItemDef.vaultEligible`: that flag is a
    // leftover the market generator no longer reads, and it says yes to the
    // Mega stones and evolution items the server refuses.
    if (isVaultEligible(item.id)) parts.push('May be listed at Pelipper’s Trade Post.');
    return parts.join(' ');
}

function itemTable(caption: string, match: (item: ItemDef) => boolean): WikiTable {
    return {
        caption: `${caption} (read from the item registry)`,
        headings: ['Item', 'What it does'],
        rows: Object.values(ITEM_REGISTRY)
            .filter(match)
            .sort((a, b) => a.name.localeCompare(b.name))
            .map(item => [item.name, itemLine(item)]),
    };
}

const isPlainHeld = (item: ItemDef): boolean =>
    item.category === 'held' && !item.megaStone && !item.evolutionItem;

export const FOOD_TABLE = itemTable('Food, berries and drinks',
    i => i.category === 'food' || i.category === 'berry' || i.category === 'drink');
export const SEED_ORB_TABLE = itemTable('Seeds and orbs',
    i => i.category === 'seed' || i.category === 'orb');
export const HELD_TABLE = itemTable('Held items', isPlainHeld);
export const STONE_TABLE = itemTable('Mega stones and evolution items',
    i => !!i.megaStone || !!i.evolutionItem);
export const THROWABLE_TM_TABLE = itemTable('Ammunition and TMs',
    i => i.category === 'throwable' || i.category === 'tm');
/**
 * The Key, the boxes (doc 30 §1.3.3–§1.3.4) and the Link Box (owner,
 * 2026-09-22). Their own table because they are the only items in the game
 * that are spent somewhere other than the bag — one at a door, one on a pair
 * of moves, the rest at a counter — and the catalogue spec requires every
 * non-furniture row to be listed exactly once.
 */
export const KEY_BOX_TABLE = itemTable('Keys, deposit boxes and the Link Box',
    i => i.category === 'key' || i.category === 'box');
/**
 * Crafting stock and tools (doc 53 §1), one table each: a material is spent
 * at a station, a tool is kept. Neither is used from the bag, so neither
 * belongs beside the consumables.
 */
export const MATERIAL_TABLE = itemTable('Crafting materials', i => i.category === 'material');
export const TOOL_TABLE = itemTable('Tools', i => i.category === 'tool');

/** The Specs, found by the flags the engine gates on — never by id. */
export const XRAY_ITEMS: readonly ItemDef[] = Object.values(ITEM_REGISTRY)
    .filter(item => (item.held?.revealsOnMap?.length ?? 0) > 0);
export const ZOOM_ITEMS: readonly ItemDef[] = Object.values(ITEM_REGISTRY)
    .filter(item => item.held?.dungeonZoom === true);

export const SPECS_TABLE: WikiTable = {
    caption: 'The Specs (read from the item registry)',
    headings: ['Item', 'What it does', 'Buy', 'Sell'],
    rows: [...XRAY_ITEMS, ...ZOOM_ITEMS].map(item => [
        item.name,
        specsLine(item) ?? describeItem(item.id),
        `${item.buyPrice.toLocaleString('en')} Poké`,
        `${item.sellPrice.toLocaleString('en')} Poké`,
    ]),
};

export const ITEM_COUNTS = {
    total: Object.keys(ITEM_REGISTRY).length,
    furniture: Object.values(ITEM_REGISTRY).filter(i => i.category === 'furniture').length,
    stones: Object.values(ITEM_REGISTRY).filter(i => i.megaStone).length,
};

/** Small numeric item descriptions read the registry instead of copying its tuning. */
function recoveryItem(id: string): readonly string[] {
    const item = getItemDef(id);
    if (!item) throw new Error(`Wiki item missing: ${id}`);
    const effect = item.effect;
    let description: string;
    switch (effect.kind) {
        case 'heal-hp': description = `Restores up to ${effect.amount} HP, capped at maximum HP (before healing IQ bonuses).`; break;
        case 'heal-belly': description = `Restores ${effect.amount} Belly.${effect.grimyRisk ? ' May also cause poison or sleep.' : ''}`; break;
        case 'restore-pp': description = effect.amount === 'all'
            ? 'Restores all PP for all moves.'
            : `Restores ${effect.amount} PP to the first move slot that is below full PP.`; break;
        case 'cure-status': description = effect.statuses === 'all'
            ? 'Clears all currently stored statuses.'
            : `Cures: ${effect.statuses.join(', ')}.`; break;
        case 'permanent-stat': description = `Permanently adds ${effect.amount} to ${effect.stat}.`; break;
        default: throw new Error(`Wiki recovery item needs a description: ${id}`);
    }
    return [item.name, description];
}

// ─── Storage limits (doc 57) ───

/** The throwables Kangaskhan counts one per stack, by name, from the registry. */
const STACKED_THROWABLES = Object.values(ITEM_REGISTRY)
    .filter(item => item.category === 'throwable' && countsByStack(item.id))
    .map(item => item.name)
    .sort((a, b) => a.localeCompare(b));

/** "500 at the Campsite, … 2,000 at the Yard": the home limit by house tier. */
const HOME_STORAGE_BY_TIER = HOME_TIERS.map(
    tier => `${BALANCE.homeStorageStacksByTier[tier.tier].toLocaleString('en')} at the ${tier.id.charAt(0).toUpperCase()}${tier.id.slice(1)}`,
).join(', ');

// ─── Team rank ───

/**
 * The town menu's rows, in order, as en.json names them. The component's own
 * list is private to it (and importing a component here would pull Angular
 * into this chunk), so `wiki.content.spec.ts` reads `MAIN_ROWS` out of
 * hub-menu.component.ts and holds this copy to it.
 */
export const HUB_MENU_ROWS: readonly string[] = ['Bag', 'Moves', 'Team', 'Online', 'Wiki', 'Settings'];

/** Which tiers have badge art and which still draw their emoji, from the ladder itself. */
export const RANK_BADGE_ART = RANK_TIERS.filter(tier => tier.badge.image).map(tier => tier.name);
export const RANK_BADGE_GLYPH = RANK_TIERS.filter(tier => !tier.badge.image).map(tier => tier.name);

export const RANK_TABLE: WikiTable = {
    caption: 'The rank ladder (read from the game data)',
    headings: ['Rank', 'Rank points', 'Bag slots', 'Kangaskhan storage', 'Recruit bonus', 'Trade Post stalls', 'Reward for reaching it'],
    rows: RANK_TIERS.map(tier => {
        const rewards: string[] = [];
        if (tier.rewardMoney > 0) rewards.push(`${tier.rewardMoney.toLocaleString('en')} Poké`);
        for (const item of tier.rewardItems) {
            const def = getItemDef(item.itemId);
            rewards.push(item.qty > 1 ? `${def?.name ?? item.itemId} ×${item.qty}` : def?.name ?? item.itemId);
        }
        if (tier.unlocksPhrases?.length) rewards.push(`${tier.unlocksPhrases.length} more Quick Chat phrases`);
        return [
            tier.name,
            tier.rpNeeded.toLocaleString('en'),
            String(tier.bagSlots),
            String(tier.storageCap),
            tier.recruitBonus > 0 ? `+${percent(tier.recruitBonus)}` : 'None',
            String(stallSlotsForTier(tier.tier)),
            rewards.length > 0 ? rewards.join(', ') : 'The badge itself',
        ];
    }),
};

// ─── Dungeon scale ───

const SCALE_SAMPLES: readonly number[] = [1, 5, 6, 10, 20, 40, 60, 80, 96, DUNGEON_REGISTRY.length];

export const DUNGEON_SCALE_TABLE: WikiTable = {
    caption: 'How an expedition grows across the main quest (read from the dungeon registry)',
    headings: ['Dungeon', 'Name', 'Regular floors', 'Floor levels', 'Boss level', 'Map band'],
    rows: SCALE_SAMPLES.map(index => {
        const def = DUNGEON_REGISTRY[index - 1];
        const dl = dungeonLevel(index);
        const floors = floorsForDungeon(index);
        const top = enemyLevelForFloor(dl, floors, floors);
        return [
            `#${index}`,
            def?.displayName ?? '—',
            String(floors),
            dl === top ? String(dl) : `${dl}–${top}`,
            String(bossLevel(dl)),
            rankBand(index),
        ];
    }),
};

// ─── Regions (doc 21 §2.2) ───

/**
 * English names for the region ids, the same way `TOWN_FEATURE_NAMES` does
 * it: keyed, so adding a region to `regions.config.ts` without naming it
 * here fails loudly in `wiki.content.spec.ts` rather than printing a slug.
 *
 * The config itself carries an i18n key rather than a string — this page is
 * an English reference, separate from the translated in-game text, so it
 * keeps its own copy rather than reaching into a locale bundle.
 */
const REGION_NAMES: Record<string, string> = {
    'the-hometown-wilds': 'Hometown Wilds',
    'the-sealed-coast': 'The Sealed Coast',
    'the-spine-of-the-sky': 'The Spine of the Sky',
    'the-riven-hours': 'The Riven Hours',
    'the-northern-reach': 'The Northern Reach',
    'the-lantern-marches': 'The Lantern Marches',
    'the-riftfall-isles': 'The Riftfall Isles',
    'the-sunless-span': 'The Sunless Span',
    'the-hollow-crown': 'The Hollow Crown',
    'the-worlds-edge': 'The World’s Edge',
};

/** The lateral routes, same rule: keyed, so an unnamed one fails loudly. */
const THREAD_NAMES: Record<string, string> = {
    'the-crater-dare': 'The Crater Dare',
    'the-ruin-scholars': 'The Ruin Scholars',
    'the-lake-guardians': 'The Lake Guardians',
    'the-tidal-errand': 'The Tidal Errand',
    'the-swords-of-justice': 'The Swords of Justice',
    'the-island-trials': 'The Island Trials',
    'the-ultra-verge': 'The Ultra Verge',
    'the-tower-of-two-fists': 'The Tower of Two Fists',
    'the-treasures-of-ruin': 'The Treasures of Ruin',
    'the-loyal-three': 'The Loyal Three',
};

// ─── Town features ───

/** Friendly names for the story beats the town gates read; anything else stays vague. */
const BEAT_NAMES: Record<string, string> = {
    'square.charter': 'recovering the guild’s Charter',
    'act1.guild-induction': 'joining the guild',
};

function gateText(gate: {
    kind: string;
    of?: readonly unknown[];
    beat?: string;
    dungeonId?: string;
    tier?: number;
    regionId?: string;
    count?: number;
    times?: number;
}): string {
    switch (gate.kind) {
        case 'beat': return BEAT_NAMES[gate.beat ?? ''] ?? 'a story moment';
        case 'cleared': {
            const name = DUNGEON_REGISTRY.find(d => d.id === gate.dungeonId)?.displayName ?? gate.dungeonId;
            return (gate.times ?? 1) > 1 ? `clearing ${name} ${gate.times} times` : `clearing ${name}`;
        }
        case 'rank': return `reaching ${RANK_TIERS.find(t => t.tier === gate.tier)?.name ?? `rank ${gate.tier}`} rank`;
        // The two kinds the dungeon web added (doc 21 §2.2 / §2.4b). An
        // unshipped one still reads as English rather than as its kind name:
        // the table is generated from the real gates, and half of them name
        // a mechanism that is written down and not built yet.
        case 'region': return `traveling to ${REGION_NAMES[gate.regionId ?? ''] ?? gate.regionId}`;
        case 'token': return `${gate.count} gang tokens`;
        case 'key': return 'a key item';
        case 'all': return (gate.of ?? []).map(g => gateText(g as { kind: string })).join(' and ');
        case 'any': return (gate.of ?? []).map(g => gateText(g as { kind: string })).join(' or ');
        default: return gate.kind;
    }
}

const CAFE = BALANCE.restaurant;

/** The groove tolerance, in ms rather than machine ticks. */
function cafeGrooveMs(): number {
    return Math.round((CAFE.grooveToleranceTicks * 1000) / CAFE.tickHz);
}

/** An assist table as the lobby labels it: "×1, ×1.5, ×2", with 0 named by `zero`. */
function cafeAssistList(values: readonly number[], zero = '0'): string {
    return values.map(value => (value === 0 ? zero : `×${value}`)).join(', ');
}

/** Player-facing names for the town-feature ids; keyed so a new id fails loudly. */
const TOWN_FEATURE_NAMES: Record<string, string> = {
    chat: 'Talking to other players',
    pond: 'The pond',
    yard: 'The Play Yard',
    dojo: 'The dojo',
    plot: 'Your own plot',
    post: 'The Trade Post',
    restaurant: "Spinda's Café",
    oldwell: 'The Old Well',
};

export const REGION_TABLE: WikiTable = {
    caption: 'The regions of the map, what it takes to reach each, and the lateral routes inside it (read from the game data)',
    headings: ['Region', 'Dungeons', 'How you get there', 'Ways sideways'],
    rows: REGIONS.map(region => [
        REGION_NAMES[region.id] ?? region.id,
        String(region.dungeons[1] - region.dungeons[0] + 1),
        region.travel.kind === 'all' && region.travel.of.length === 0
            ? 'Where you start'
            : gateText(region.travel),
        THREADS.filter(t => t.regionId === region.id)
            .map(t => `${THREAD_NAMES[t.id] ?? t.id} (${t.dungeonIds.length})`)
            .join(', ') || '—',
    ]),
};

export const TOWN_FEATURE_TABLE: WikiTable = {
    caption: 'Places the town can remember, and the two ways to remember each (read from the game data)',
    headings: ['Place', 'Has a station?', 'Usual route', 'The slow route', 'Who mentions it in the Charter'],
    rows: TOWN_FEATURES.map(feature => [
        TOWN_FEATURE_NAMES[feature.id] ?? feature.id,
        feature.station
            ? 'Yes — walk up to it'
            : feature.id === 'oldwell'
              ? 'No — a story place, by the crossroads stone'
              : 'No — it is part of the interface',
        gateText(feature.unlock),
        gateText(feature.slowPath),
        feature.keeper,
    ]),
};

// ─── The first-clear level cap (doc 02 §3.1, doc 55 §4.7) ───

/** Every dungeon whose first clear is capped, found by asking the cap itself. */
const FIRST_CLEAR_CAPPED = DUNGEON_REGISTRY.filter(def =>
    firstClearLevelCap(def, { kind: 'expedition', cleared: false }) !== null);

export const FIRST_CLEAR_CAP = {
    count: FIRST_CLEAR_CAPPED.length,
    first: FIRST_CLEAR_CAPPED[0],
    firstLevel: FIRST_CLEAR_CAPPED[0] ? recommendedLevel(FIRST_CLEAR_CAPPED[0].index) : 0,
};

// ─── Home (docs 56–58) ───

/** One tent per starter line the quiz can hand out. */
export const STARTER_TENT_COUNT = STARTER_HOME_THEMES.length;

/**
 * A set's name and what finishing it does, as en.json words them
 * (`story.home.sets.*`, `story.home.set-effects.*`). Typed by the set id, so a
 * new set does not compile without a row; the spec holds both to en.json.
 */
export const FURNITURE_SET_NAMES: Readonly<Record<FurnitureSetId, string>> = {
    cottage: 'Woodland Cottage',
    cafe: 'Corner Café',
    crystal: 'Crystal Grotto',
    music: 'Music Room',
    spooky: 'Haunted Parlor',
    winter: 'Winter Lodge',
};
export const FURNITURE_SET_EFFECTS: Readonly<Record<FurnitureSetId, string>> = {
    cottage: 'fireflies drift here now',
    cafe: 'morning light fills the room now',
    crystal: 'the room sparkles under moonlight now',
    music: 'music plays here now',
    spooky: 'a hush falls over the room now',
    winter: 'snow falls by candlelight here now',
};

const sentenceCase = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const FURNITURE_SET_TABLE: WikiTable = {
    caption: 'Furniture sets, and what a finished one does to its room (read from the game data)',
    headings: ['Set', 'Pieces', 'To finish it', 'A finished room'],
    rows: FURNITURE_SETS.map(set => [
        FURNITURE_SET_NAMES[set.id],
        set.members.map(id => getItemDef(id)?.name ?? id).join(', '),
        `Any ${set.minPieces} of the ${set.members.length}, in one room`,
        `${sentenceCase(FURNITURE_SET_EFFECTS[set.id])}.`,
    ]),
};

// ─── Player trade (doc 54) ───

/** What each item category is called in a sentence. Typed by category, like the trade table it reads. */
const CATEGORY_PHRASE: Readonly<Record<ItemCategoryId, string>> = {
    food: 'food',
    berry: 'berries',
    seed: 'seeds',
    orb: 'orbs',
    drink: 'drinks',
    tm: 'TMs',
    throwable: 'throwables',
    held: 'held items (Mega stones and evolution items among them)',
    furniture: 'furniture',
    material: 'crafting materials',
    tool: 'tools (the Watering Can among them)',
    key: 'Keys and Link Boxes',
    box: 'deposit boxes',
};

/** Read from the trade picker's own table, so a category that changes rule moves list here. */
export const TRADE_YES = (Object.keys(TRADE_CATEGORY_RULES) as ItemCategoryId[])
    .filter(category => TRADE_CATEGORY_RULES[category] === 'yes')
    .map(category => CATEGORY_PHRASE[category]);
export const TRADE_NEVER = (Object.keys(TRADE_CATEGORY_RULES) as ItemCategoryId[])
    .filter(category => TRADE_CATEGORY_RULES[category] !== 'yes')
    .map(category => CATEGORY_PHRASE[category]);

// ─── Crafting (doc 53) ───

/** The stations as en.json names them (`story.crafting.station.*`); the spec holds this to it. */
export const CRAFT_STATION_NAMES: Readonly<Record<CraftStationId, string>> = {
    table: 'Crafting Table',
    anvil: 'Anvil',
    spinning: 'Spinning Wheel',
    loom: 'Loom',
    sewing: 'Sewing Machine',
    potter: 'Potter’s Wheel',
};

const recipeOutputName = (recipe: (typeof CRAFT_RECIPES)[number]): string =>
    recipe.output.kind === 'accessory' ? recipe.output.id : getItemDef(recipe.output.id)?.name ?? recipe.output.id;

export const STARTER_RECIPES: readonly string[] = starterCraftRecipeIds()
    .map(id => CRAFT_RECIPES.find(recipe => recipe.id === id)!)
    .map(recipeOutputName);

export const CRAFT_STATION_TABLE: WikiTable = {
    caption: 'The crafting stations (read from the game data)',
    headings: ['Station', 'Where it can stand', 'Recipes made there', 'Known from the start'],
    rows: CRAFT_STATIONS.map(station => {
        const piece = Object.values(FURNITURE_REGISTRY).find(def => def.station === station);
        const recipes = CRAFT_RECIPES.filter(recipe => recipe.station === station);
        return [
            CRAFT_STATION_NAMES[station],
            piece?.outdoors ? 'In the house or the yard' : 'In the house only',
            String(recipes.length),
            String(recipes.filter(recipe => recipe.learn === 'starter').length),
        ];
    }),
};

/** Tools no recipe asks for yet. The Watering Can is the garden's, not crafting's. */
export const UNUSED_TOOLS: readonly string[] = Object.values(ITEM_REGISTRY)
    .filter(item => item.category === 'tool' && item.id !== WATERING_CAN_ID)
    .filter(item => !CRAFT_RECIPES.some(recipe => recipe.tools?.includes(item.id)))
    .map(item => item.name)
    .sort((a, b) => a.localeCompare(b));

const materialNames = (ids: readonly string[]): string =>
    ids.map(id => getItemDef(id)?.name ?? id).join(', ') || '—';

export const HAUL_TABLE: WikiTable = {
    caption: 'What a clear brings home, by the kind of place it is (read from the game data). A dungeon that is several kinds at once draws from every one of its rows.',
    headings: ['Kind of place', 'Common', 'Less common', 'Rare'],
    rows: Object.entries(BALANCE.crafting.haul.table).map(([tag, bands]) => [
        sentenceCase(tag),
        materialNames(bands.common),
        materialNames(bands.uncommon),
        materialNames(bands.rare),
    ]),
};

// ─── Marowak's Colosseum (doc 64 v2.1) ───
// Every number below is read from `BALANCE.colosseum`, the bindings or the
// run core, so a retune moves the manual with it.

const COLOSSEUM = BALANCE.colosseum;

const commas = (n: number): string => n.toLocaleString('en');

/** Bout `bout` (0-based) as the HUD names it. */
const colosseumBoutName = (bout: number): string => (bout === FINAL_BOUT ? 'The Final' : `Bout ${bout + 1}`);

/** "bouts 3 and 5" for 0-based bout indexes. */
const colosseumBoutList = (bouts: readonly number[]): string => `bout${bouts.length === 1 ? '' : 's'} ${listAnd(bouts.map(b => String(b + 1)))}`;

/**
 * The pad buttons the Colosseum binds, by the short name the pad prints.
 * Copied, not imported: en.json's `story.controls.pad.*` says them in full
 * ("Y button"), and `wiki.content.spec.ts` holds each to that row.
 */
export const COLOSSEUM_PAD_NAMES: Readonly<Record<number, string>> = {
    [LibGamepadButton.X]: 'X',
    [LibGamepadButton.Y]: 'Y',
    [LibGamepadButton.LB]: 'LB',
    [LibGamepadButton.RB]: 'RB',
    [LibGamepadButton.START]: 'START',
    [LibGamepadButton.L3]: 'L3',
};

/** An action's default key and pad button: "K (pad: Y)". Rebinding is under Settings → Controls. */
export function colosseumBinding(action: InputAction): string {
    const { keys, buttons } = DEFAULT_INPUT_BINDINGS[action];
    const key = keys[0]?.toUpperCase() ?? '';
    const button = buttons[0] === undefined ? undefined : COLOSSEUM_PAD_NAMES[buttons[0]];
    return button ? `${key} (pad: ${button})` : key;
}

/** The turn limit a bout of the army run has: no bout fields more than `teamCap` a side. */
export const COLOSSEUM_TURN_LIMIT = COLOSSEUM.teamCap * 2 >= COLOSSEUM.turnLimitLargeFromBodies
    ? COLOSSEUM.turnLimitLarge
    : COLOSSEUM.turnLimit;

/** The hop-in bell's chance in bout `bout` of a run (it reads the bout's ladder row, `hopInBell`). */
export function colosseumHopChance(bout: number): number {
    return COLOSSEUM.hopInChance[Math.min(ladderRowFor(bout), COLOSSEUM.hopInChance.length - 1)] ?? 0;
}

const COLOSSEUM_BOUTS = Array.from({ length: COLOSSEUM.bouts }, (_, bout) => bout);

/** Every prize before the Final: the most a purse can hold going into it. */
const COLOSSEUM_PURSE_MAX = COLOSSEUM.prizes.slice(0, FINAL_BOUT).reduce((sum, prize) => sum + prize, 0);

/** How many bouts won in a row put a run's purse past its entry fee, or null when no purse before the Final does. */
export const COLOSSEUM_BREAK_EVEN = ((): number | null => {
    let purse = 0;
    for (let bout = 0; bout < FINAL_BOUT; bout++) {
        purse += COLOSSEUM.prizes[bout] ?? 0;
        if (purse > COLOSSEUM.entryFee) return bout + 1;
    }
    return null;
})();

/** The most a run can pay: the whole purse doubled on the Final, plus the Final's prize (`runCeiling`). */
export const COLOSSEUM_RUN_CEILING = COLOSSEUM_PURSE_MAX * COLOSSEUM.finalBetMultiple + COLOSSEUM.finalPrize;

export const COLOSSEUM_CARD_TABLE: WikiTable = {
    caption: 'The card, bout by bout (read from the game data). Your whole army fights at its bout’s level; the opponent averages the level shown, its own Pokémon a little either side.',
    headings: ['Bout', 'Your army', 'Opponent', 'Your level', 'Opponent level', 'Pit (tiles)', 'Hop-in bell', 'A win pays'],
    rows: COLOSSEUM_BOUTS.map(bout => {
        const [w, h] = COLOSSEUM.pits[bout]!;
        const chance = colosseumHopChance(bout);
        return [
            colosseumBoutName(bout),
            String(Math.min(COLOSSEUM.teamCap, COLOSSEUM.armyCap[bout]!)),
            String(Math.min(COLOSSEUM.teamCap, COLOSSEUM.opponentCap[bout]!)),
            String(COLOSSEUM.armyLevel[bout]),
            `about ${opponentLevelFor(bout)}`,
            `${w} × ${h}`,
            chance <= 0 ? 'never' : chance >= 1 ? 'always' : `about ${percent(chance)}`,
            bout === FINAL_BOUT
                ? `${commas(COLOSSEUM.finalPrize)} P bonus`
                : `${commas(COLOSSEUM.prizes[bout] ?? 0)} P to the purse`,
        ];
    }),
};

export const COLOSSEUM_END_TABLE: WikiTable = {
    caption: 'How a run ends, and what it puts back in your carried Poké. The entry fee is never returned, except on a card Marowak calls off.',
    headings: ['End', 'When', 'Pays'],
    rows: [
        ['Champion', 'You win the Final.', `The purse plus the Final’s ${commas(COLOSSEUM.finalPrize)} P. With the bet: the purse ${COLOSSEUM.finalBetMultiple === 2 ? 'twice over' : `${COLOSSEUM.finalBetMultiple} times over`}, plus the ${commas(COLOSSEUM.finalPrize)} P.`],
        ['Cash out', 'You choose it, on the screen before any bout.', 'The purse.'],
        ['Final drawn', 'The Final ends level.', 'The purse (a bet is handed back); no Final prize.'],
        ['Final lost, with the bet', 'You lose the Final after staking the purse.', 'Nothing: the bet took the purse, whatever your hearts.'],
        ['Final lost', 'You lose the Final without the bet and a heart is left.', 'The purse.'],
        ['Out of hearts', 'You lose your last heart (in the Final too, without the bet).', `${percent(COLOSSEUM.bustKeepShare)} of the purse, rounded down.`],
        ['Called off', 'An update changed the card while your run was open.', 'The purse and the entry fee.'],
    ],
};

/** A plain piece's rolls: "+6–10% (common), +12–18% (uncommon), +22–30% (rare)". */
function kitRolls(rolls: Readonly<Partial<Record<KitRarity, readonly [number, number]>>>, sign = '+'): string {
    return (['common', 'uncommon', 'rare'] as const)
        .filter(rarity => rolls[rarity])
        .map(rarity => `${sign}${rolls[rarity]![0]}–${rolls[rarity]![1]}% (${rarity})`)
        .join(', ');
}

const KIT_ROLLS = COLOSSEUM.pieceRolls;

/**
 * Each kit piece's name and what it does, by template id. Curated, because
 * the in-game names and texts live in en.json; `wiki.content.spec.ts` holds
 * the ids to `KIT_TEMPLATES` and the names to en.json's.
 */
export const COLOSSEUM_KIT_PIECES: Readonly<Record<string, { name: string; effect: string }>> = {
    muscleBand: { name: 'Muscle Band', effect: `Attack ${kitRolls(KIT_ROLLS.stat)}.` },
    wiseGlasses: { name: 'Wise Glasses', effect: `Sp. Atk ${kitRolls(KIT_ROLLS.stat)}.` },
    defenseScarf: { name: 'Defense Scarf', effect: `Defense ${kitRolls(KIT_ROLLS.stat)}.` },
    zincBand: { name: 'Zinc Band', effect: `Sp. Def ${kitRolls(KIT_ROLLS.stat)}.` },
    oranCharm: { name: 'Oran Charm', effect: `Max HP ${kitRolls(KIT_ROLLS.hp)}, from the bell.` },
    leftovers: { name: 'Leftovers', effect: `Each fighter heals a share of its max HP at the end of every turn: ${kitRolls(KIT_ROLLS.regen, '')}.` },
    typeBoost: { name: 'Type items (Charcoal, Mystic Water and the rest)', effect: `Fighters of the item’s type: Attack and Sp. Atk ${kitRolls(KIT_ROLLS.type)}.` },
    rallyFlag: { name: 'Rally Flag', effect: `Attack and Sp. Atk, for each fighter your side fields past the first ${COLOSSEUM.swarmFrom}: ${kitRolls(KIT_ROLLS.swarm)}.` },
    giantsBelt: { name: 'Giant’s Belt', effect: `Max HP ${kitRolls(KIT_ROLLS.titan)}, but only when the other side fields at least ${1 / COLOSSEUM.titanShare}× as many fighters. Bouts are matched head for head, so it rarely applies.` },
    choiceBand: { name: 'Choice Band', effect: `Attack +${COLOSSEUM.choicePct}%, but each fighter keeps using the first move it picks.` },
    choiceSpecs: { name: 'Choice Specs', effect: `Sp. Atk +${COLOSSEUM.choicePct}%, but each fighter keeps using the first move it picks.` },
    focusSash: { name: 'Focus Sash', effect: 'Each fighter survives the first hit that would knock it out, with 1 HP.' },
    lumBerry: { name: 'Lum Berry', effect: 'Your side cannot be put to sleep, poisoned, burned, paralyzed, frozen or confused.' },
    quickClaw: { name: 'Quick Claw', effect: 'Your side strikes first: each turn it acts before every fighter as fast as it.' },
    tm: { name: 'TM (a move)', effect: `Each fighter forgets its weakest move and learns the TM’s, one of ${COLOSSEUM.tutorMoves.length} strong attacks (${listAnd(COLOSSEUM.tutorMoves)}).` },
    reviverSeed: { name: 'Reviver Seed', effect: `The first ${percent(COLOSSEUM.reviveShare)} of your side to faint (at least one) get back up once, with ${COLOSSEUM.reviveHpPct}% HP.` },
    callForBackup: { name: 'Call for Backup', effect: `${COLOSSEUM.reinforceRare} more fighter joins at the bell: a copy of your strongest.` },
    linkCable: { name: 'Link Cable', effect: 'Every fighter that can evolve fights as its evolution.' },
    teraShard: { name: 'Tera Shard', effect: 'At the bell, your side turns the one type that best resists the other side’s moves.' },
    heatRock: { name: 'Heat Rock', effect: 'The bout is fought in harsh sunlight, for both sides: Fire moves hit harder, Water moves weaker.' },
    dampRock: { name: 'Damp Rock', effect: 'The bout is fought in the rain, for both sides: Water moves hit harder, Fire moves weaker.' },
    sacredAsh: { name: 'Sacred Ash', effect: `Every fighter gets back up once after fainting, with ${COLOSSEUM.sacredAshHpPct}% HP.` },
    rescueTeam: { name: 'Rescue Team', effect: `${COLOSSEUM.reinforceLegendary} more fighters join at the bell: copies of your strongest.` },
    soulDew: { name: 'Soul Dew', effect: `Attack, Sp. Atk, Defense and Sp. Def +${COLOSSEUM.soulDewPct}% each.` },
    wishingStar: { name: 'Wishing Star', effect: 'The Quick Claw, the Lum Berry and the Focus Sash in one: your side strikes first, shrugs off the major conditions, and each fighter survives its first knock-out blow.' },
};

const RARITY_NAMES: Readonly<Record<KitRarity, string>> = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', legendary: 'Legendary' };

export const COLOSSEUM_KIT_TABLE: WikiTable = {
    caption: 'Kit pieces (read from the game’s piece list). A plain piece rolls its number when it is offered; the rest are fixed. Every piece works on your whole army, every bout of the run.',
    headings: ['Piece', 'Rarity', 'What it does'],
    rows: KIT_TEMPLATES.map(template => {
        const piece = COLOSSEUM_KIT_PIECES[template.id];
        const rarities = template.rarities.map(r => RARITY_NAMES[r]);
        return [
            piece?.name ?? template.id,
            rarities.length > 1 ? `${rarities[0]} to ${rarities[rarities.length - 1]!.toLowerCase()}` : rarities[0] ?? '—',
            piece?.effect ?? '—',
        ];
    }),
};

/** What each seed or orb does in the pit, keyed like the run's pouch. */
const COLOSSEUM_TOKEN_EFFECTS: Readonly<Record<ConsumableId, string>> = {
    blast_seed: `${COLOSSEUM.blastSeedPct}% of the target’s max HP, as damage.`,
    sleep_seed: 'Puts it to sleep. A hit may wake it.',
    stun_seed: 'Paralyzes it.',
    heal_seed: `Cures its conditions and heals ${COLOSSEUM.healSeedPct}% of its max HP.`,
    violent_seed: `Attack and Sp. Atk up ${COLOSSEUM.violentSeedStages} stages for the bout.`,
    reviver_seed: `It holds the seed: if it faints this bout, it gets back up once with ${COLOSSEUM.reviverSeedHpPct}% HP.`,
    slumber_orb: 'Puts them to sleep.',
    petrify_orb: 'Petrifies them until each is hit.',
    totter_orb: 'Confuses them.',
    all_protect_orb: `Protects them from every attack for ${COLOSSEUM.allProtectTurns === 1 ? 'that turn' : `${COLOSSEUM.allProtectTurns} turns`}.`,
};

const ORB_SIZE = COLOSSEUM.orbRadius * 2 + 1;

export const COLOSSEUM_TOKEN_TABLE: WikiTable = {
    caption: 'Seeds and orbs in the Colosseum (read from the game data). They are tokens of the run, not bag items.',
    headings: ['Token', 'Aimed at', 'In the pit', 'A stall stack'],
    rows: CONSUMABLE_IDS.map(id => {
        const token = COLOSSEUM_CONSUMABLES[id];
        const aim = token.area === 'square'
            ? `A ${ORB_SIZE} × ${ORB_SIZE} square of ${token.aim === 'foe' ? 'foes' : 'your fighters'}, up to ${COLOSSEUM.orbMaxTargets}`
            : token.aim === 'foe' ? 'One foe' : 'One of your fighters';
        const count = COLOSSEUM.stackCount[token.family];
        return [
            getItemDef(id)?.name ?? id,
            aim,
            COLOSSEUM_TOKEN_EFFECTS[id],
            `${count} for ${commas(COLOSSEUM.stallStackPrices[token.family])} P`,
        ];
    }),
};

const rarityWeights = (weights: Readonly<Record<KitRarity, number>>): string => {
    const total = (Object.values(weights) as number[]).reduce((sum, w) => sum + w, 0);
    return KIT_RARITIES
        .filter(r => weights[r] > 0)
        .map(r => `${RARITY_NAMES[r].toLowerCase()} ${percent(weights[r] / total)}`)
        .join(', ');
};

/**
 * Add a section here; navigation and rendering need no change. Evidence paths
 * are repository-relative and checked by wiki.content.spec.ts. This is an
 * English reference page, separate from translated in-game story/dialogue.
 */
export const WIKI_SECTIONS: readonly WikiSection[] = [
    {
        id: 'questions', title: 'Questions new players ask',
        summary: 'Short answers to the questions that come up in the first few hours, each pointing at the section with the whole rule.',
        sources: [
            'src/app/features/dungeon/lib/turn-system/turn-engine.ts',
            'src/app/features/dungeon/lib/turn-system/iq-skills.ts',
            'src/app/features/multiplayer/services/floor-sync.service.ts',
            'src/app/features/multiplayer/lib/floor-state.ts',
            'src/app/features/town/scenes/hub-world/hub-world.scene.ts',
            'src/app/features/dungeon/lib/rescue-code/rescue-code.ts',
            'src/app/shared/config/town/town-features.ts',
            'src/app/features/dungeon/lib/progression/first-clear-cap.ts',
        ],
        topics: [
            { title: 'What is the Belly, and what happens when it runs out?', paragraphs: [
                'The Belly is hunger, and it only matters in a dungeon. It starts at 100 and drops by one every three turns you take (every four with the Energy Saver IQ skill). The log warns you at 20 and again at 10. At zero you lose 1 HP every turn instead, and that can knock you out.',
                `Eat to fill it: an Apple or a Big Apple, or a Gummi in a pinch. A night in your own bed before you set out makes the next expedition’s Belly ${BALANCE.home.restedMaxBellyBonus} bigger (Home & decorating).`,
            ] },
            { title: 'How do turns work when I play with friends?', paragraphs: [
                'Away from enemies, everybody walks freely and nobody waits for anybody. Once you are close to an enemy you are in a round: each player in danger takes their action — a fast Pokémon may get two — and the round ends when all of them have acted. The party rail shows who the round is waiting on.',
                'The floor host settles every hit on an enemy, so all of you see the same numbers. Playing together has the details.',
            ] },
            { title: 'How do I get back to town?', paragraphs: [
                'Beat the boss on the last floor and the run ends in success. Before that, an Escape Orb takes the team out with everything it is carrying, and so does Shedinja’s counter in the Secret Bazaar.',
                `The other ways out cost you. Losing your whole team ends the run in a collapse, and staying on one floor past its ${BALANCE.floorTurnLimit.toLocaleString('en')}-turn limit gets the team swept out by the wind.`,
            ] },
            { title: 'What do I lose if my team faints?', paragraphs: [
                `A collapse costs every Poké you were carrying and about ${percent(BALANCE.collapseItemLossPct)} of the bag. Money banked with Persian is safe, and so is storage. A fallen team can post an SOS on the board or hand a rescue code to a friend instead of taking the loss straight away.`,
            ] },
            { title: 'How do I find my home?', paragraphs: [
                'Your plot is down the square’s west road. The road opens once Persian grants you the plot — the Charter lists what that takes. Until you buy a deed your home is a tent, and the tent is your starter’s.',
            ] },
            { title: 'How do I play with friends?', paragraphs: [
                `Talk to Chimecho in the square to open Play Together: start a party and share its code, or type a friend’s code in. A party holds up to ${BALANCE.partyMaxPlayers} players. Signed in, you can also join Zosma, meet people in town and invite them from the roster.`,
            ] },
            { title: 'What is a rescue code?', paragraphs: [
                `A rescue code is a fallen team’s dungeon, written down as ${RESCUE_CODE_LENGTH} letters and digits. Pass it to a friend any way you like; they type it in, the game builds the very same floor, and they walk in to fetch you. It needs no account and no connection. Team rank & jobs has the whole of it.`,
            ] },
            { title: 'Why is that door closed?', paragraphs: [
                'The Charter is the town’s record of what it has opened to your team: the pond, the Play Yard, the dojo, the café, your plot and the rest. Each place has a usual route — a story beat, a cleared dungeon or a team rank — and a slower one, so an unfinished story thread does not shut you out for good. The table under Dungeons & town lists every place and both routes.',
            ] },
            { title: 'Why did my Pokémon’s level drop when I walked in?', paragraphs: [
                `That is the first-clear level cap. The first time a team enters a dungeon recommended for level ${BALANCE.firstClearCapMinRecommendedLevel} or above, a Pokémon above that level goes in at it. Moves are kept, experience still counts toward the real level, and the cap lifts once you clear the dungeon. Dungeons & town has the rule.`,
            ] },
            { title: 'Can I play offline?', paragraphs: [
                'Yes, for anything you do on your own: dungeons, the town, your home, the daily board. Saving is local first and synced when a connection comes back.',
                'Playing with other people needs a connection, and Zosma, the Trade Post and board rescues also need you to be signed in. The garden grows only on a day the game’s server has confirmed, so offline it waits and catches up later.',
            ] },
        ],
    },
    {
        id: 'exploring', title: 'Dungeons & town',
        summary: 'Build a rescue team, take on expeditions, and return to a town with more to do as you progress.',
        sources: [
            'src/app/shared/config/dungeon-registry.ts',
            'src/app/shared/config/regions/regions.config.ts',
            'src/app/shared/config/town/town-features.ts',
            'src/app/features/dungeon/lib/turn-system/turn-engine.ts',
            'src/app/features/dungeon/services/dungeon-run.service.ts',
            'src/app/features/dungeon/lib/progression/first-clear-cap.ts',
        ],
        topics: [
            { title: 'Your expedition loop', bullets: [
                'Choose a dungeon at the gate, explore its floors, collect items and Poké, and find the stairs. Dungeon entries define their floors, enemies, bosses, and unlock requirements; not every destination has the same rules.',
                'Movement, attacks, moves and item actions take turns. Position and facing matter: moves can target the tile ahead, lines, nearby tiles, or a room. Check the move’s range before spending PP.',
                'Watch HP, Belly, and move PP. Food restores Belly; Elixirs restore PP. Your regular attack does not spend move PP.',
                'A leader faint normally ends a solo run unless a Reviver Seed intervenes. In multiplayer nobody is sent home for falling: you lie where you fell and watch, the party is told, a teammate can stand you back up with a seed, and reaching the next floor brings you back on its own. Playing together has the whole rule.',
                'A knockout you land pays your own team in full and your partner half. In a party it pays every player who was in that fight rather than only whoever swung last. Level-ups can teach new moves.',
            ] },
            { title: 'The first-clear level cap', paragraphs: [
                `The first time you take a team into one of the late dungeons, it goes in at that dungeon’s level. From ${FIRST_CLEAR_CAP.first?.displayName ?? 'the late dungeons'} (dungeon #${FIRST_CLEAR_CAP.first?.index ?? '—'}, recommended level ${FIRST_CLEAR_CAP.firstLevel}) to the end — ${FIRST_CLEAR_CAP.count} dungeons — a Pokémon above the recommended level enters as a copy at that level, with its stats worked out for it. Dungeons recommended below level ${BALANCE.firstClearCapMinRecommendedLevel} are never capped, and once you have cleared a dungeon its cap is gone for good.`,
                'Nothing is lost to it. Every move comes with you, including the ones learned above the cap, and experience still goes to your Pokémon’s real level — the log says when the real level rises. The real level is the one that is saved.',
                'In a party there is one cap for everyone: if anybody entering has not cleared the dungeon, the whole party goes in capped, veterans included. The gate shows the cap before you enter, and a capped Pokémon wears a Capped tag on the floor. The Pit, the weekly raid and the dojo have their own level rules and are never capped.',
            ] },
            { title: 'The shape of the main quest', paragraphs: [
                `There are ${DUNGEON_REGISTRY.length} main-quest dungeons, each ending in a boss floor, and they run in National Dex order of their bosses rather than in order of difficulty of the place. Dungeon #1 is Tiny Woods and its boss is a pair of Bidoof; the last is level 100.`,
                `Expeditions get longer as you go, the way they do in the Mystery Dungeon games. Tiny Woods has ${MIN_DUNGEON_FLOORS} regular floors before its boss, no Act 1 dungeon reaches 25 floors, and every dungeon up to the end of Act 4 stays under 30 floors counting the boss floor. After that they stretch out, up to ${MAX_DUNGEON_FLOORS} regular floors in the last one. Enemy levels ramp across those floors from the dungeon’s own level to ${BALANCE.dungeonFloorLevelSpan} above it, and the boss waits ${BALANCE.dungeonBossLevelOffset} above that.`,
                'The band shown beside a dungeon on the map (Normal, Bronze, Silver and so on) is decoration that tracks the dungeon number. It is not your team rank, and clearing a Gold-band dungeon does not make you Gold.',
            ], table: DUNGEON_SCALE_TABLE },
            { title: 'Where the doors are', paragraphs: [
                `The ${DUNGEON_REGISTRY.length} dungeons are grouped into ${REGIONS.length} regions, and a region is a place you travel to. Arriving opens its dungeons as a cluster rather than a line, so you are usually choosing between several rather than continuing to the only one.`,
                `Inside a region there are also lateral routes — ${THREADS.length} of them, named side arcs with their own way in. The main road never asks you to finish one, which is what makes them optional rather than homework.`,
            ], table: REGION_TABLE,
            note: `Unlocking is no longer a chain. The ${REGIONS.length} regions above are places you travel to, and arriving opens a region's dungeons as a cluster rather than a line, so several doors are open at once and the one you cannot beat is not the end of the road. A handful of dungeons open on what happened instead — Sky Tower waits for any two of Kyogre, Groudon and Deoxys, in either order. Every region also has a slow route through team rank, so being stuck is never a dead end. What is still tied to the dungeon number is the DIFFICULTY: levels are computed from it (floor counts are set by hand for each dungeon), and the tier bands beside a region are a label until that is authored too.` },
            { title: 'Other ways to spend a run', bullets: [
                `The Pit is an endless descent. Everyone enters as a level-${PIT_ENTRY_LEVEL} copy of their Pokémon and levels normally inside, but nothing about the party persists afterwards; the bag does. The scenery changes every ${PIT_SEGMENT_FLOORS} floors and a boss arena lands every ${PIT_BOSS_INTERVAL}.`,
                `The weekly raid is a ${RAID_FLOORS}-floor, level-${RAID_DUNGEON_LEVEL}-and-above wall holding a shiny legendary, and one member of the winning team may take it home — whoever has not already claimed that week. A veteran can re-run it purely to carry somebody to their own copy.`,
                'The bulletin board posts a fresh set of jobs every day, the same set for everybody. Player rescues go up when somebody’s team collapses.',
            ], note: `The raid’s difficulty does not look at who is playing: it is a flat ${RAID_FLOORS}-floor, level-${RAID_DUNGEON_LEVEL} expedition ending in a level-${raidBossLevel()} boss, and it is offered from the moment you clear the first dungeon. There is no level requirement to enter: any team may attempt it at whatever level it likes, and a veteran can carry a newcomer — the raid itself never changes to suit who walks in.` },
            { title: 'A town worth returning to', bullets: [
                'Pokémon Square is the central hub for shops, storage, banking, team preparation, missions, and story conversations. Follow the district roads to other activities.',
                'The Guild Grounds contain the Play Yard and dojo. The Landing contains the pond and Trade Post. Your home plot is another place to explore and furnish.',
                'The Charter records town features. Story progress, cleared dungeons, and team rank open activities. Many have an alternate progression route, so an unfinished story thread need not lock you out forever.',
                'Beyond story dungeons, look for board missions, player rescues, weekly raids, and the Pit. Their entry screens show the rules and rewards for that activity.',
                'Signed in, you can join Zosma, the public town, and find other players walking about the square and the districts. Playing together explains it.',
            ], table: TOWN_FEATURE_TABLE },
        ],
    },
    {
        id: 'controls', title: 'Menus & controls',
        summary: 'One menu for the things you need anywhere, and one door for everything a character in town looks after.',
        sources: [
            'src/app/features/town/ui/hub-menu/hub-menu.component.ts',
            'src/app/shared/config/scene-registry.ts',
            'src/app/features/settings/ui/dialog/audio-settings-dialog/audio-settings-dialog.component.ts',
            'src/app/features/settings/ui/dialog/controls-dialog/controls-dialog.component.ts',
            'src/app/core/services/input/page-owner.service.ts',
            'docs/design/59-menus-and-entry-points.md',
        ],
        topics: [
            { title: 'The town menu', paragraphs: [
                'Tab, or START on a pad, opens the town menu anywhere in town. Escape opens it too — in the square, the Guild Grounds, the Landing, your plot and your house. The two exceptions are the Stadium, where Escape takes you back out, and Spinda’s Café, where it pauses the kitchen.',
                `The menu has ${HUB_MENU_ROWS.length} rows: ${listAnd(HUB_MENU_ROWS)}. Team lists your party, each member opening the same Status panel the dungeon shows, then the Team Log, the combat log of your last expedition and Rename team. Online holds Co-op Status and, while the public town world is open to you, Zosma; when Zosma is not, Online opens Co-op Status straight away. Wiki opens this handbook without leaving the game. Settings covers sound, interface size and chat, and its Change controls button remaps any key or pad button.`,
                'In a dungeon the same key opens the ground menu instead: Moves, Items, Party, Co-op and Options. Throwing is an item’s own choice under Items, Status is a team member’s first choice under Party, and Unstuck sits in Options while a floor is live.',
            ], difference: 'The Bag in the town menu is for browsing. Eating and throwing are dungeon actions, so nothing in it is used up in town.' },
            { title: 'One door per place', paragraphs: [
                'Anything a character in town looks after opens from that character, and only there: walk up and press E or Space (Ⓧ on a pad). Chansey’s desk in the square is where you change who is in your party, hand out held items and see your Pokémon storage, laid out as a box under your party. The town menu’s Team page shows your party but does not edit it.',
                'A few shortcuts exist and are labeled where they appear: Enter in the square opens the world map, the chat panel can open Play Together to invite somebody, and the guild door and the bookshelf at home both open the Team Log.',
            ] },
            { title: 'Paging through lists', paragraphs: [
                'Page Up and Page Down, or LT and RT on a pad, turn the page of the list you are looking at in the top-most window — you do not have to move the cursor into the list first. When a window shows two lists, the one you are working in is the one that turns. A text box or a number picker keeps those keys for itself while you are typing in it.',
                'In the 3D home view the triggers also zoom the camera. With the room selected they zoom; with the furniture palette selected they turn its page.',
            ] },
            { title: 'Default controls', table: {
                caption: 'Default bindings. Settings lists the ones for the device you are using, and Change controls remaps them',
                headings: ['Action', 'Keyboard', 'Pad', 'Touch'],
                rows: [
                    ['Move', 'Arrow keys / WASD', 'Left stick / d-pad', 'On-screen stick'],
                    ['Attack (dungeon)', 'Space', 'Ⓐ', 'A'],
                    ['Talk, open a door, use a station (town)', 'E / Space', 'Ⓧ', 'X'],
                    ['Quick moves', 'Hold Q, then a direction', 'Hold LT or RT, then the stick, d-pad or a face button', 'L / R, then tap a move'],
                    ['Menu', 'Tab / Esc', 'START (Ⓧ in a dungeon)', 'Menu (X in a dungeon)'],
                    ['Aim at a target', 'Hold Z, C or R', 'Ⓨ', 'Y'],
                    ['Run', 'Shift / B', 'Ⓑ', 'B'],
                    ['Message history', 'T', '—', '—'],
                ],
            } },
        ],
    },
    {
        id: 'floors', title: 'Inside a floor',
        summary: 'What a generated floor can contain, how long you may stay, and what is watching you.',
        sources: [
            'src/app/shared/config/balance.config.ts',
            'src/app/shared/config/dungeon-grid/dungeon.config.ts',
            'src/app/features/dungeon/lib/turn-system/terrain-traversal.ts',
            'src/app/features/dungeon/lib/turn-system/tile-interaction-handler.ts',
            'src/app/features/dungeon/lib/turn-system/enemy-ai.ts',
            'src/app/features/dungeon/lib/turn-system/dungeon-turn.store.ts',
            'src/app/features/dungeon/scenes/dungeon.scene.ts',
        ],
        topics: [
            { title: 'Sight, stairs and the clock', bullets: [
                `In a room you see ${BALANCE.roomSight} tiles around you; in a corridor, ${BALANCE.corridorSight}. Enemies use the same rule, so a corridor cuts both ways.`,
                `A floor has a turn limit of ${BALANCE.floorTurnLimit} turns (${BALANCE.pitFloorTurnLimit} in the Pit). You are warned three times as it runs down, and then a wind sweeps the team out of the dungeon entirely. Boss arenas and dojo mats have no clock.`,
                `Enemies restock. A floor holds up to ${BALANCE.maxEnemiesPerFloor} at once, and every ${BALANCE.reinforcementIntervalTurns} turns on that floor something stirs and adds one, up to ${BALANCE.maxEnemiesAfterReinforcements}. Lingering costs you; exploring does not.`,
                `Walking heals: the team recovers 1 HP every ${BALANCE.naturalRegenEveryTurns} turns. An empty Belly, a damaging status, damaging weather or attacking all pause it.`,
                'Resting at a quicksave carries the floor clock with it — sleeping at turn 990 does not buy you a fresh thousand.',
                BALANCE.dungeonZoomRequiresSpecs
                    ? `The dungeon camera sits at ×${BALANCE.dungeonZoom.base} and stays there. Pulling the view out is a held item — see the Specs under Items — and until the leader is wearing that pair the wheel and the pinch will say so rather than move. Town and the districts are not gated.`
                    : `The dungeon camera starts at ×${BALANCE.dungeonZoom.base}; the wheel and a two-finger pinch move it between ×${BALANCE.dungeonZoom.min} and ×${BALANCE.dungeonZoom.max}.`,
            ] },
            { title: 'What can be on a floor', bullets: [
                `Items and Poké. Roughly ${BALANCE.floorItemDensityByDL[0].density}–${BALANCE.floorItemDensityByDL[0].density + 3} pickups on a starter floor, growing to ${BALANCE.floorItemDensityByDL[3].density}–${BALANCE.floorItemDensityByDL[3].density + 3} deep down; about ${percent(BALANCE.moneyPileChance)} of them are Poké piles rather than items, and a pile is worth more the deeper you are.`,
                'Water, lava and chasms. Water is crossed by Water types, anything airborne and Ghosts; lava by Fire types, anything airborne and Ghosts, and it burns anyone crossing who is not Fire; a chasm is a hole, so only something that flies gets over it. Ghosts walk through walls. The All-Terrain Hiker and Absolute Mover IQ skills grant the first two and the last.',
                `Monster Houses: a room that wakes up all at once. The music changes to the ambush theme, and the wave — ${BALANCE.monsterHouseWaveSize} more of them — falls into the room from above rather than appearing in it. The whole drop takes well under a second and nothing waits on it; the engine has already placed every one of them before the first sprite moves. The music returns to the floor's once the room is clear and nothing is still on your heels.`,
                `Kecleon shops. His wares sit on a carpet; pick one up and you are holding it, not owning it. Pay at the counter on the way out or he and his relatives will take it up with you. Prices climb about ${percent(BALANCE.dungeonShopDepthMarkup)} per floor of depth, and he pays roughly ${percent(BALANCE.dungeonShopSellShare)} of a price when buying from you.`,
                `Hidden stairs. About a ${percent(BALANCE.hiddenStairsChance)} chance per floor, invisible until you are next to them unless something senses them. They lead to one of two rooms, on a ${percent(BALANCE.secretBazaarChance)} coin flip: a ${BALANCE.secretRoomWidth}×${BALANCE.secretRoomHeight} secret room with about ${BALANCE.secretRoomItems} items in it and nothing to fight, or the Secret Bazaar. Either exit puts you on the floor you would have reached anyway.`,
                `The Secret Bazaar. A lamplit hall with five keepers standing behind a counter: Kirlia heals the whole team, Mime Jr. fills your Belly, Shedinja opens a way out of the dungeon with everything you are carrying, Ursaring lays out ${BALANCE.secretBazaarWares} wares, and Swalot will either buy an item off you or swallow one and bring up something else. They charge Poké, at the same depth markup Kecleon uses. Step up to a counter to be served; you cannot walk through one.`,
                `Sealed stairs. A second staircase, in plain sight and padlocked, on about a ${percent(BALANCE.sealedChamberChance)} chance per floor. A Key opens it — Keys are a rare floor find and are never for sale — and behind it is a ${BALANCE.sealedChamberWidth}×${BALANCE.sealedChamberHeight} chamber with about ${BALANCE.sealedChamberItems} items and a deposit box. The Key is spent when you turn it, and only if you say yes.`,
                `Shiny Pokémon. About 1 in ${Math.round(1 / BALANCE.shinySpawnChance)} wild spawns, and 1 in ${Math.round(1 / BALANCE.shinyBossChance)} story bosses. A shiny you recruit keeps its colors.`,
                `Darkness. A floor can shrink how far you see: ${BALANCE.darknessSightTiles.dark} tiles around you in a corridor on a dark floor, ${BALANCE.darknessSightTiles.dim} on a dim one, and the room you are standing in lit whole the moment you step into it. What you cannot see you cannot target, and the map remembers only ground you have actually seen. A Luminous Orb burns the darkness off the floor for good.`,
            ], note: 'Darkness IS built, but no dungeon is set dark yet — that call is still being made, so every floor you can currently walk into is fully lit, and boss arenas, dojo mats, the bazaar and the secret rooms will stay that way whatever is decided.' },
            { title: 'Weather', paragraphs: [
                `Each floor rolls weather from its dungeon’s own pool with about a ${percent(BALANCE.floorWeatherChance)} chance. Damaging weather blows out after ${BALANCE.damagingWeatherTurns} turns; the rest lasts the floor. Some abilities set the weather the moment their owner walks in, and Air Lock and Cloud Nine clear it.`,
                `Sandstorm and hail (and snow) chip 1 HP off everybody every ${BALANCE.damagingWeatherTickEvery} turns, except the types that shrug them off. Sun and rain do what you expect to Fire and Water. Fog halves Electric damage and halves how far enemies can see. Cloudy weakens every move that is not Normal, multiplying its damage by ${BALANCE.cloudyNonNormalScalar}.`,
            ], difference: `Fog and Cloudy are Mystery Dungeon weathers with no main-series equivalent, and Snow here does NOT give Ice types the generation-9 Defense boost — in these games Snow is about visibility and Hail is about chip damage, so they are kept as separate weathers. Fog’s sight penalty deliberately applies to enemies only: halving your own party’s range for a floor effect you did not choose is a punishment, not a mechanic.` },
            { title: 'Enemies and your allies', bullets: [
                'Enemies path around obstacles, remember where they last saw you, and choose moves by scoring them. They step on traps just as you do.',
                `Wild enemies never use a move above a base power ceiling set by the dungeon’s level: ${BALANCE.enemyMoveBpCapByDL.slice(0, 3).map(row => `${row.bpCap} up to level ${row.maxDL}`).join(', ')}, uncapped after that. It is why an early Zubat cannot open with something enormous.`,
                'You can give each ally standing orders — seven of them, the same set the original games use — and you can hand leadership to an ally in the middle of a floor.',
                'A move that hits everything in its range hits your own team too. The menu warns you before you fire one next to a partner.',
                'Your allies carry their status conditions the way everything else does: a poisoned partner loses HP on the same beat you would, a seed on it drains into whoever planted it, a bind squeezes until its binder walks off, and everything with a timer runs out. An ally can faint to one, and you are asked before a Reviver Seed is spent on it.',
            ], note: 'An ally ages on ITS OWNER’S clock, not the floor’s: in a party your partner ticks when you act, so a teammate’s fight on the far side of the map never burns your partner’s poison down. Until 2026-09-21 allies did not tick at all.' },
            { title: 'The log beside the floor', paragraphs: [
                'Everything that happens is written down the side of the screen: hits and misses, damage, what a trap did, what a condition is doing to you, what an item was worth. It is the one place that tells you why a number was what it was.',
                'The log speaks your language now. It used to be English wherever you played, because each line was written out as a finished English sentence the moment it happened; the log now records what happened rather than a sentence about it, and the words are chosen when the line is drawn. Switching language therefore re-reads the whole scrollback, including lines from twenty floors ago, instead of leaving old entries frozen in the language you were playing in.',
            ], note: 'The log is written in English, Spanish and Japanese. A line added since the last translation pass shows in English until it is translated. What also stays English is the names inside a line — a Pokémon, a move, an item, a trap — because they come from the game\'s own registries, which are not translated yet.' },
        ],
    },
    {
        id: 'traps', title: 'Traps & tiles',
        summary: TRAP_COUNTS.tiles === 1
            ? `${TRAP_COUNTS.traps} traps, and one tile that is a gift rather than a hazard. The count and the table are both read from the trap registry, so neither can fall behind the game.`
            : `${TRAP_COUNTS.traps} traps, and ${TRAP_COUNTS.tiles} tiles that are gifts rather than hazards. The count and the table are both read from the trap registry, so neither can fall behind the game.`,
        sources: [
            'src/app/shared/config/trap-table.ts',
            'src/app/features/dungeon/lib/turn-system/trap-effect-handler.ts',
            'src/app/features/dungeon/lib/turn-system/tile-interaction-handler.ts',
            'src/app/shared/config/balance.config.ts',
        ],
        topics: [
            { title: 'How traps work here', bullets: [
                'A trap is hidden until something steps on it or a skill uncovers it. Once it is known, it is drawn on the floor, so you can see where it is and walk around it.',
                'Which trap a tile is depends on the floor seed and the tile’s position, and on nothing else — so in multiplayer everybody finds the same trap on the same tile, and reloading does not reroll it.',
                `Deeper floors lay nastier traps. A dungeon level below ${BALANCE.trapBandMidDl} draws from the early weights, ${BALANCE.trapBandMidDl}–${BALANCE.trapBandLateDl - 1} from the middle ones, and from ${BALANCE.trapBandLateDl} onwards the run-ending ones become common.`,
                'Ground traps need a foot on the plate, so Flying types and Pokémon with Levitate float over them. Gas, falling and summoning traps catch everyone.',
                'Trap Seer stops a hidden trap from firing and reveals it instead. Trap Buster gives you a chance to destroy one outright. Trap Avoider keeps allies off them.',
                'Enemies trigger traps too, which is occasionally worth arranging.',
                'A trap you have found stays on the minimap as an orange cross for the rest of the floor. Only ones that have actually been found are marked — no item and no skill puts an unmet trap on the map.',
            ], table: TRAP_TABLE_WIKI,
            note: BALANCE.grudgeTrapRelativeToStepper
                ? 'Every canon trap now has a row. The Grudge Trap curses whichever side did not step on it, so an enemy that springs one puts the grudge on your team.'
                : 'Every canon trap now has a row. The Grudge Trap curses the enemies whoever springs it — a wild Pokémon that steps on one curses its own kind, because the alternative would make an enemy tripping a hazard a favor to you.' },
            { title: 'The Wonder Tile', paragraphs: [
                'The Wonder Tile is the exception to everything above: permanent, always drawn, never used up, and worth walking onto. It wipes every stat change — yours included, so it is not free — and shakes off the conditions a tile is allowed to cure.',
                'Which conditions those are is decided by a rule rather than a list. A guard you put on yourself is never stripped, because a tile that removed your own Reflect would be a hazard wearing a boon’s sprite. An affliction with no timer — the poisons, burn, a Leech Seed — is the kind that needs an item or the end of the floor, and the tile leaves it. Everything with a turn counter of its own is ended early.',
            ], table: WONDER_TILE_TABLE },
        ],
    },
    {
        id: 'battle', title: 'Battle calculations',
        summary: 'This is a hybrid battle engine: generation-9 Pokémon data and Smogon’s calculator, followed by this game’s PMD adjustments.',
        sources: [
            'src/app/shared/lib/pokemon-data/pmd-damage.ts',
            'src/app/shared/lib/pokemon-data/pmd-type-effectiveness.ts',
            'src/app/shared/lib/pokemon-data/pmd-types.ts',
            'src/app/features/dungeon/lib/turn-system/combat-resolver.ts',
            'src/app/features/dungeon/lib/turn-system/iq-skills.ts',
            'src/app/features/dungeon/lib/turn-system/ability-engine.ts',
            'src/app/shared/config/balance.config.ts',
            'src/app/shared/lib/pokemon-data/pmd-move-power.ts',
        ],
        topics: [
            { title: 'From a move to a damage number', paragraphs: [
                'The engine first checks targeting, protection and accuracy. Status moves take their own effect path. For damaging moves, it rolls a critical hit and, where relevant, a multi-hit count.',
                'The base calculator uses species, level, move, stat boosts, abilities and supported weather. It calculates a damage range; our game takes the midpoint, replaces the type-effectiveness factor with PMD factors, then applies its own bonuses and penalties. This is not an exact recreation of an original Mystery Dungeon damage formula.',
                'Sixteen equally spaced rolls run from 87.5% to 112.5% of the adjusted midpoint. Each is rounded down, with a minimum of 1. One is chosen per strike. Multi-hit strikes are summed before burn, enemy difficulty tuning, and screens are applied.',
                'For moves with a 2–5 hit range, the chances are 35% for 2 hits, 35% for 3, 15% for 4, and 15% for 5. Accuracy and the critical flag are rolled once for that attack.',
                'Example: an adjusted midpoint of 40 gives integer rolls from 35 through 45 before later modifiers. Rounding at each step means multiplying a displayed final number backwards will not always recover the original value.',
            ], note: 'If the base calculation throws an error, combat falls back to a small 3–5 damage range. Some abilities and special move interactions follow the base calculator while others have explicit PMD overrides; this page does not promise mainline behavior for every move.' },
            { title: 'Moves that are not an ordinary hit', bullets: [
                `Fixed damage is a number, not a roll: Sonic Boom deals ${PMD_VARIABLE_DAMAGE.sonicBoomDamage}, Dragon Rage ${PMD_VARIABLE_DAMAGE.dragonRageDamage}, Seismic Toss and Night Shade your level, and Psywave between half and one and a half times your level. Super Fang halves the HP the target has left, Endeavor brings it down to yours, and Final Gambit spends all of your HP and faints you. None of them varies, crits or cares about type, except that a move the target is immune to in the main games still does nothing.`,
                'Fissure, Guillotine, Horn Drill and Sheer Cold knock the target out if they land, which they rarely do. Fissure misses anything Flying; Guillotine and Horn Drill miss Ghosts. Sturdy at full HP holds on with 1 HP.',
                `Present is a gift of 40, 80 or 120 power — or, one time in five, it heals the target by ${percent(PMD_VARIABLE_DAMAGE.presentHealFraction)} of its HP, whichever side it is on.`,
                'Hidden Power takes its type and power from the dungeon, the same for every visit. Natural Gift takes them from the Berry you are holding, and leaves the Berry where it is; with no Berry it is a Normal hit.',
                `Counter, Mirror Coat and Metal Burst put a guard on you for ${BALANCE.counterTurns} turns rather than striking. While it lasts, a physical move that hits you comes back at its user in full (Counter); a special move from a foe next to you does the same (Mirror Coat); or half of any hit from a foe next to you goes back (Metal Burst). A hit that knocks you out is not returned.`,
                'Bide spends a turn waiting, then pays back double whatever hit you meanwhile to the foe in front. Beat Up calls your whole team on the floor to stand around you. Fling throws the foe in front at the nearest other foe, hurting both.',
            ], difference: 'In the main games Counter and Mirror Coat strike back at once for double; in Explorers of Sky, and here, they are a state you wear that answers each hit as it lands. Beat Up summons rather than strikes, and Fling throws a Pokémon rather than your held item.' },
            { title: 'The PMD type chart', paragraphs: [
                'A super-effective pairing is ×1.4; a resistance is ×0.7; most mainline immunities are declared ×0.5. Neutral pairings are ×1. For two defending types, convert each pairing first and multiply: two weaknesses give ×1.96, two resistances ×0.49, and a weakness plus resistance ×0.98.',
                'Erratic Player IQ sharpens these factors to ×1.7, ×0.5, and ×0.25 respectively. The declared zero pairings remain zero.',
                'For example, Pikachu’s Thunder Shock against Sandshrew is declared ×0, while Sandshrew’s Earthquake against Pidgey is declared ×0.5. The current calculator returns a 1–1 damage range for both, before later combat modifiers.',
            ], table: TYPE_CHART,
            difference: 'A super-effective hit is ×1.4 here, not ×2, and a resisted one ×0.7, not ×0.5. Almost every immunity is only a heavy resistance. The practical consequence is that type coverage matters far less than in the console games: bringing the wrong type to a dungeon costs you about 30% of your damage, not 75%, and nothing is ever safe to ignore.',
            note: '*The chart declares Normal → Ghost, Ghost → Normal, Electric → Ground, and Fighting → Ghost as zero. However, the current damage routine floors its rolls at 1. Also, a mainline immunity makes the base calculator return zero, so even a declared ×0.5 pairing cannot recover a normal half-damage roll and usually reaches that minimum instead. Do not read either column as a guarantee of zero damage or half damage in combat. Ability absorption and move protection have separate blocking paths.' },
            { title: 'Same-type moves and the regular attack', paragraphs: [
                'A damaging move matching the attacker’s original type normally receives the base calculator’s ×1.5 same-type attack bonus (STAB), or ×2 with Adaptability.',
                'The regular attack borrows Tackle’s power, accuracy, and range but is typeless. It receives no STAB, ignores type weaknesses and resistances, and can hit Ghosts. It also has no attack type for type-absorbing abilities or Type-Advantage Master.',
            ] },
            { title: 'Stat stages: two different scales', paragraphs: [
                'Attack, Defense, Special Attack and Special Defense store stages from 0 to 20, with 10 neutral. For damage, the offset from neutral is multiplied by 0.6, rounded with JavaScript Math.round, and clamped to −6…+6 before going into the base calculator.',
                'For example, +1 and +2 PMD stages both become +1 calculator boost; −1 and −2 both become −1. A +1 calculator boost normally multiplies that stat by 1.5, and −1 by 2/3. More generally, positive boost b uses (2+b)/2 and negative boost b uses 2/(2−b). Critical-hit rules can ignore disadvantageous boosts.',
                'Accuracy and evasion do not use that conversion. They use the table below directly. Movement speed is a separate system, not a damage multiplier.',
            ], table: ACCURACY_STAGES,
            difference: `Stat stages run 0 to 20 with 10 neutral, not −6 to +6, and roughly ${BALANCE.pmdStagesPerMainlineStage} of these stages equal one main-series stage. So a single Swords Dance does noticeably less here than you expect, and stacking them is worth more than it looks.` },
            { title: 'Accuracy', paragraphs: [
                'Hit probability = move accuracy / 100 × attacker accuracy-stage multiplier / defender evasion-stage multiplier × accuracy IQ modifiers. A chance above 100% always succeeds. For example, an 80%-accurate move at +2 accuracy against neutral evasion has 80% × 1.25 = 100% before IQ modifiers.',
                'Moves recorded with accuracy 0 are sure-hit. Sure-Hit Attacker IQ also bypasses the accuracy roll. These bypass accuracy, not protection or ability absorption. Compound Eyes adds two accuracy stages, capped at stage 20.',
                'Concentrator multiplies outgoing accuracy by 1.25 but also makes the holder 1.15 times as easy to hit. Quick Dodger multiplies incoming accuracy by 0.9. Clutch Performer multiplies it by 0.6 at HP ≤ ceil(maximum HP × 0.25). These IQ modifiers multiply together.',
            ] },
            { title: 'Critical hits', paragraphs: [
                `The base critical chance is ${BALANCE.critRate * 100}%. Sharp Shooter adds 15 percentage points; Type-Advantage Master adds another 15 points when the typed attack is super-effective. Battle Armor, Shell Armor, and Critical Dodger block critical hits.`,
                'The critical flag is passed to the generation-9 calculator, where an ordinary critical uses ×1.5 damage and ignores negative attacking boosts and positive defending boosts. Ability interactions can modify it. The combat resolver uses its own critical chance rather than deriving a separate high-critical-move rate.',
            ], difference: 'Every move shares one critical-hit rate. Moves the main series marks as “high critical-hit ratio” — Slash, Stone Edge, Night Slash — get no extra chance here.' },
            { title: 'Other modifiers you can plan around', bullets: [
                'Non-team attackers have calculated damage divided by 340/256 (about ×0.753) before final difficulty tuning.',
                `Ordinary AI enemies attacking the player side then use ×${BALANCE.enemyDamageScalar}, with another ×${BALANCE.enemyRangedPenalty} for non-melee ranges. Story bosses use ×${BALANCE.bossDamageScalar} without that ranged penalty. Player-versus-player hits skip this AI difficulty layer.`,
                `Story bosses also carry ×${BALANCE.bossHpMultiplier} HP, plus ${BALANCE.bossHpPerExtraMember} more for every teammate or party member in the run with you when it spawns (not those who stayed in town) — a bigger team meets a bigger boss.`,
                `Raid bosses use ×${BALANCE.raidBossDamageScalar}, with another ×${BALANCE.raidBossEnrageDamage} below ${BALANCE.raidBossEnrageAtHpFraction * 100}% HP, and ×${BALANCE.raidBossHpMultiplier} HP plus ${BALANCE.raidBossHpPerExtraMember} per extra body.`,
                `Burn reduces physical damage to ×${BALANCE.burnPhysicalScalar} unless the attacker has Guts. Reflect halves physical damage and Light Screen halves special damage after enemy tuning; each retains a 1-damage minimum.`,
                'Below 25% HP, Torrent, Blaze, Overgrow, and Swarm double damage of their matching move type. Guts doubles physical damage while afflicted; Marvel Scale divides incoming physical damage by 1.5 while afflicted. Intimidate multiplies incoming physical damage by 0.8.',
                'Sunny, rain, sandstorm and hail map into the base calculator. Fog halves Electric damage; cloudy multiplies non-Normal damage by 0.75. Snow does not grant the mainline generation-9 Ice Defense bonus.',
                'Vitamins and held stat bands enter damage through tracked flat combat bonuses, expressed as ratios against the calculator’s unboosted stats. Their effect is not an extra stat stage.',
            ], note: `A mercy rule that lets the leader survive the first otherwise-lethal hit on each floor exists as a switch and is turned off (${BALANCE.minPlayerHpAfterFullHit}). Rivalry is the one ability in the table whose effect could be calculated and is not: Pokémon carry a gender now, but the damage path has nowhere to put it.` },
        ],
    },
    {
        id: 'moves', title: 'Moves: what works and what does not',
        summary: 'The game knows every move in generation 9 and performs most of them. The ones it cannot perform are hidden rather than broken — you will never be taught one.',
        sources: [
            'src/app/features/dungeon/lib/turn-system/move-support.ts',
            'src/app/features/dungeon/lib/turn-system/combat-resolver.ts',
            'src/app/features/dungeon/lib/turn-system/range-resolver.ts',
            'src/app/features/dungeon/lib/progression/move-learn.ts',
            'src/app/shared/lib/pokemon-data/pmd-canon-ranges.ts',
            'src/app/shared/lib/pokemon-data/pmd-move-overrides.ts',
        ],
        topics: [
            { title: 'The no-mislabeled-moves rule', paragraphs: [
                `Of the ${MOVE_SUPPORT.total} moves in the generation-9 data, this game performs ${MOVE_SUPPORT.implemented}. The remaining ${MOVE_SUPPORT.total - MOVE_SUPPORT.implemented} are not broken; they are withheld. A move the engine cannot carry out is never offered by a level-up, never rolled onto a wild Pokémon’s moveset, and never given to a boss.`,
                `Almost all of the gap is status moves: ${MOVE_SUPPORT.statusImplemented} of the ${MOVE_SUPPORT.statusTotal} status moves work. Every damaging move works, including fixed damage, weight- and level-based damage, the one-hit knockouts, drain and recoil.`,
                'If an old save still holds a move the engine has since stopped supporting, using it prints a line saying so rather than pretending something happened.',
            ], table: BLOCKED_MOVES,
            note: 'The table above is generated from the same check the engine uses, so it is a live list rather than a snapshot. When one of these mechanics is built, its moves reappear in learnsets and drop out of this table in the same change.' },
            { title: 'Range is the thing to learn first', paragraphs: [
                'Mystery Dungeon moves have a reach on the grid instead of a target in a battle line-up. The ranges the engine resolves are: the tile in front; the three tiles in front; two tiles ahead; a ten-tile line; a ten-tile piercing line; a line that runs until it hits something; all eight tiles around you; the whole room; the user only; and the whole floor.',
                'A single-target line stops at the first body in the way, including your own partner. An area range hits everything standing in it. A dash does not cut corners.',
                'Move ranges come from an override table first, then a table transcribed from the original games’ wiki, then a classifier that reads the move’s animation. Thunderbolt, for example, is a short-range burst here rather than a ranged beam.',
            ], difference: 'A move’s “range” in the main series (how many targets in a double battle) has nothing to do with its range here. Surf does not hit the whole floor and Earthquake does not hit everyone — both are area effects centered on you, which means they hit your partner. Check a move’s reach before firing it in a corridor.' },
            { title: 'PP, Struggle and sealed moves', bullets: [
                'Every move has its own PP. The regular attack is free and always available.',
                'With no PP anywhere, you Struggle, as in the main series.',
                'A Seal Trap shuts your moves for a while, leaving you the regular attack. The move menu shows those as sealed.',
                'Taunt refuses status moves, Torment refuses whatever you used last, Disable seals one named move, Heal Block refuses healing moves, and Encore locks you into repeating one. The move menu, the move wheel and the move cards gray each shut move and say which condition shut it, so you learn it before you cast, not from the log after.',
                'Charging moves take a turn to wind up and recharging moves cost you the turn after. Both are modeled.',
            ] },
        ],
    },
    {
        id: 'statuses', title: 'Status conditions',
        summary: 'Every condition the engine tracks, how long it lasts, and which ones the original games have that this one does not. Conditions are per-Pokémon states, not battle-long afflictions — there is no switching out to shed one.',
        sources: [
            'src/app/features/dungeon/lib/turn-system/status-engine.ts',
            'src/app/shared/types/status.ts',
            'src/app/shared/config/balance.config.ts',
            'src/app/features/dungeon/lib/badges/status-badge-rig.ts',
        ],
        topics: [
            { title: 'The rules that apply to all of them', bullets: [
                'A major condition — sleep, the poisons, burn, paralysis, freeze, petrification — excludes the others. Everything else stacks freely.',
                'A type immune to a condition never receives it, no matter the source: a move, a trap, an orb, an ability’s contact effect. Held items and abilities add their own immunities on top.',
                'Safeguard blocks new major conditions while it holds. It does not block Yawn — but it does block the sleep Yawn turns into.',
                `Bosses take timed conditions at halved duration and then capped again, and refuse petrification and immobilization outright. Sleep on a boss lasts one turn.`,
                `Poison takes ${BALANCE.statusDot.poison.damage} HP every ${BALANCE.statusDot.poison.everyTurns} turns, bad poison ${BALANCE.statusDot.badPoison.damage} every ${BALANCE.statusDot.badPoison.everyTurns}, and burn ${BALANCE.statusDot.burn.damage} every ${BALANCE.statusDot.burn.everyTurns} as well as weakening physical attacks.`,
                `Sleeping Pokémon wake on a hit about ${percent(BALANCE.wakeOnHitChance)} of the time. Paralysis skips about ${percent(BALANCE.paralysisSkipChance)} of turns. Confusion sends about ${percent(BALANCE.confusionRedirectChance)} of your actions somewhere you did not aim them — a step, a swing or a thrown item — including at your own partner, unless the acting Pokémon has Nontraitor.`,
                'Sleep, freeze and petrification take the whole turn. A flinch or a recharge takes exactly one. Being held in place by a Bind, a Wrap, Sand Tomb, a Spider Web or Arena Trap stops walking and nothing else: you can still attack, use moves, eat, use items and throw. Trying to step just turns you to face that way, and does not cost the turn.',
                `Movement speed changes wear off. Each speed-up lasts ${BALANCE.travelSpeedBoostTurns} turns and each slow-down ${BALANCE.travelSpeedSlowTurns}, each on its own counter. However many slow-downs land, you never drop below half speed, and speed-ups stop at four times. Time Tripper, Speed Boost, Steadfast and Unburden last the whole floor.`,
                'Each condition shows as a small animated badge above the Pokémon’s head, with a full-size flash as it lands and a fade as it lifts. Stat changes float an arrow.',
            ], table: STATUS_TABLE },
            { title: 'Conditions with an author', paragraphs: [
                'Some states remember who applied them, and that changes how they end. Leech Seed drains only while the Pokémon that laid it is adjacent or in the same room, and ends the moment that Pokémon leaves the floor or faints. A Bind squeezes only while the binder stays next to you — step away and you are free. Infatuation needs an opposite-gender source and skips about half your turns.',
                'Curse is two different moves wearing one name, as it is in the main series. A Ghost pays a quarter of its own HP to lay a timed bleed on the Pokémon in front; everybody else gets the Attack and Defense up, Speed down trade.',
                'Substitute puts a body on the floor — what these games call a Decoy. It stands on its own tile with its own HP and foes attack it.',
            ], note: 'In multiplayer the host’s game keeps every Decoy, whoever cast it, and every player sees the same one standing on the same tile, blocking it and drawing the same foes, until it falls.' },
            { title: 'Conditions that take a move away, and one that takes the floor away', paragraphs: [
                'Three conditions shut moves rather than turns. Taunt refuses every status move. Torment refuses whichever move you used last, so nothing can be cast twice running — use something else and the tormented move frees up behind you; it lasts as long as you stay on the floor. Disable seals one named move, the one its target had just used, for a few turns. All three leave the regular attack alone: they take your options, never your turn.',
                `Ingrain is the opposite trade. It roots the user where it stands — it cannot walk, and nothing can displace it either: a Warp Trap, a Gust Trap, a Warp Orb and a Warp Seed all fail against roots. In exchange it draws ${BALANCE.ingrainHeal} HP back out of the floor every ${BALANCE.ingrainEveryTurns} turns for ${BALANCE.ingrainTurns} turns. Only the Pokémon casting it is ever rooted, so it is a choice and never something done to you.`,
                `Perish Song is the one condition that is a countdown to a faint rather than a cost. Everything hostile to the singer, anywhere on the floor, starts at ${BALANCE.perishSongTurns} and loses one every turn; at zero it faints outright, whatever its HP. Nothing resists it and no type is immune. The stairs and a Wonder Tile are the two ways out.`,
            ], note: 'In multiplayer each player counts down their own leader\'s Perish Song and the host counts down the enemies\', so the song a wild Pokémon sings reaches your whole team on every screen at once.' },
            { title: 'Conditions from the original games that are not here', paragraphs: [
                `The engine models ${Object.keys(STATUS_META).length} states. The Explorers of Sky set is larger, and these are the ones with no equivalent: ${UNMODELLED_STATUSES.join(', ')}.`,
                'Every move that would inflict one of them is blocked rather than broken — see the moves section. The list of conditions the engine recognizes stays a deliberate whitelist rather than a pass-through: several of the names above have a condition in the move data that looks exactly like one that works here, and reading them straight through would offer the move and then do the wrong thing.',
            ], note: 'Nothing above is scheduled. When one lands, the moves that cause it become learnable again in the same change and it drops out of this list.' },
        ],
    },
    {
        id: 'abilities', title: 'Abilities',
        summary: 'Abilities are described in the words the original games used, and a good many of those descriptions are the only thing that happens.',
        sources: [
            'src/app/shared/lib/pokemon-data/pmd-ability-effects.ts',
            'src/app/features/dungeon/lib/turn-system/ability-engine.ts',
            'src/app/shared/lib/pokemon-data/pmd-damage.ts',
            'src/app/features/dungeon/lib/turn-system/terrain-traversal.ts',
        ],
        topics: [
            { title: 'Three ways an ability can reach the game', paragraphs: [
                `${ABILITY_COUNTS.total} abilities carry a Mystery Dungeon description transcribed from Explorers of Sky, and that description — not the main-series one — is what the game shows you. ${abilityGapSentence()}`,
                'An ability that works does so by one of two routes. Some are handed straight to the damage calculator by name, which is how Thick Fat, Filter, Huge Power, Hustle, Download, Tinted Lens and the rest arrive. The others are implemented here, because the calculator never sees live HP, live status or the floor: the contact effects, the type absorbers, the immunities, the weather setters, Sturdy, Shed Skin, Speed Boost and the pinch quartet.',
                'A few sit in between. Rivalry, Scrappy and the Plus/Minus pair are damage effects the calculator cannot work out for itself — it is handed a species and a level, so it has no gender, no live type chart of ours, and no idea whether a second Pokémon is standing on the floor — so their multipliers are applied here by hand instead.',
                'An ability that is not in the table at all — mostly later-generation ones — still reaches the calculator by name, so it can affect damage even though no Mystery Dungeon description exists for it. What it will not do is anything outside damage.',
            ], table: ABILITY_TABLE,
            difference: 'Several abilities were rewritten by the original Mystery Dungeon games and the table keeps those versions. Intimidate is a flat ×0.8 to incoming physical damage for as long as you hold it, not a one-time drop when you enter; Arena Trap, Shadow Tag and Magnet Pull immobilize an attacker for a few turns rather than preventing switching, because there is no switching to prevent. Truant’s “Paused” is the same one skipped turn Hyper Beam leaves behind. Anticipation’s own in-game description reads, in full, “Effectively useless.”',
            note: `Nothing here is silently missing. An ability marked “does nothing, on purpose” was looked at and turned down for a stated reason, and the reason is beside it in the table — three of them because the original game itself describes them as useless, and the rest because the piece they would need does not exist here. Two more used to sit in that list, Run Away and Stench, both wanting a Terrified condition; the condition was built, and both of them work now.` },
            { title: 'The abilities that do nothing on purpose', paragraphs: [
                `These ${ABILITY_COUNTS.declined} are not a to-do list. Each was considered and declined, and the reason is the useful part: it tells you what this game is built out of. Three want the Pokémon’s live typing or its live ability to change what a hit is worth — and the damage calculation starts from the species, so a Pokémon that changed type mid-floor would go on taking damage as the species it was born as. One wants to put a wild Pokémon on the floor in the middle of a damage roll, which is the one moment the game cannot stop and load a sprite. And three describe themselves, in the original game’s own words, as useless. The list is also shorter than it was: Run Away and Stench were on it because nothing here could be Terrified, and now something can.`,
            ], table: ABILITY_DECLINED },
        ],
    },
    {
        id: 'items', title: 'Items & effects',
        summary: 'Bring food, healing, PP recovery, and escape options. An item’s use, throw, and held effect are different actions.',
        sources: [
            'src/app/shared/config/item-registry.ts',
            'src/app/features/dungeon/lib/turn-system/item-use-handler.ts',
            'src/app/features/dungeon/lib/turn-system/item-throw-path.ts',
            'src/app/shared/lib/items/item-stacking.ts',
            'src/app/shared/lib/items/storage-pools.ts',
            'src/app/features/dungeon/lib/turn-system/turn-engine.ts',
        ],
        topics: [
            { title: 'The bag', bullets: [
                `Your bag holds a number of slots set by team rank, from ${RANK_TIERS[0].bagSlots} to ${RANK_TIERS[RANK_TIERS.length - 1].bagSlots}. Rank-ups are worked out in town, never mid-run, so the bag never changes size while you are underground.`,
                `A stackable item fills a slot to ${BALANCE.itemStackCap} and then opens another. Held items, TMs, tools and furniture never stack, so each copy costs a slot of its own.`,
                'An item you cannot fit is not lost. It is owed to you, and offered back at a make-room panel in town, exactly once.',
                'A Sticky Trap glues one pile shut: it cannot be used, thrown, given, dropped, sold or deposited, and it survives saving and even a collapse. The Cleanse Orb is the only cure.',
                'The same trap can glue on what a Pokémon is HOLDING instead. Only the leader carries the bag, so a partner who steps on one risks its held item and nothing else; a stuck held item cannot be taken back, swapped, given away or even shaken loose by a Trip Trap, and it rides home with its holder. Again the Cleanse Orb is the only cure — and it frees the team as well as the bag.',
                `A team collapse costs you all the Poké you were carrying — money banked with Persian is safe — and about ${percent(BALANCE.collapseItemLossPct)} of what was in the bag.`,
                'Kangaskhan Storage and the Kecleon counter show their stock as a grid of item icons rather than a list of names. Move the cursor over a cell and its name is read out; press it and what you can do with that item opens as a small panel over the grid, so the grid never scrolls away underneath you.',
            ] },
            { title: 'Storage limits', bullets: [
                'What you deposit with Kangaskhan is held to two limits, and which one an item counts toward depends only on what it is. Her screen shows the bag’s slots on the bag tab and both storage limits on the storage tab; the Base & garden filter shows home storage and the other filters show Kangaskhan’s.',
                `Kangaskhan’s limit is set by team rank, from ${RANK_TIERS[0].storageCap} to ${RANK_TIERS[RANK_TIERS.length - 1].storageCap}. It counts every dungeon item one per copy, except the throwables that stack (${STACKED_THROWABLES.join(', ')}): those count one per stack of up to ${BALANCE.itemStackCap}, so a pile of 22 Gravelerocks takes one space.`,
                `Base items (furniture, crafting materials and tools) use home storage instead, counted one per stack of up to ${BALANCE.itemStackCap}, with a piece that does not stack counting as one. It is sized by your house tier: ${HOME_STORAGE_BY_TIER} stacks. Before you have a home you get the Campsite’s amount.`,
                'Loot that arrives when a limit is full is not lost. Run loot the bag cannot take goes to storage, and the results screen names the limit it went to. What arrives past a limit waits, locked, until you free up space, and each counter shows how much is waiting.',
            ] },
            { title: 'Recovery and vitamins', table: {
                caption: 'Common recovery items (amounts read from the item registry)',
                headings: ['Item', 'Effect'],
                rows: ['apple_red', 'big_apple', 'oran_berry', 'sitrus_berry', 'pecha_berry',
                    'cheri_berry', 'chesto_berry', 'aspear_berry', 'heal_seed', 'elixir',
                    'max_elixir', 'protein', 'iron', 'calcium', 'zinc'].map(recoveryItem),
            }, paragraphs: ['HP recovery stops at maximum HP. Status cures can still be consumed when there is nothing to cure. Elixir chooses the first depleted move slot; it does not restore every move by 10.'] },
            { title: 'Seeds, orbs and equipment', table: {
                caption: 'Utility item reference', headings: ['Item', 'What it does'], rows: [
                    ['Reviver Seed / Max Reviver Seed', 'Restore full HP and clear statuses on revival; the ordinary seed restores half PP, the Max seed all PP. Leader faint interception is automatic; ally revival asks before spending a seed. They cannot be eaten directly.'],
                    ['Blast Seed', '40 damage to the target in front when used, or fixed thrown damage.'],
                    ['Sleep Seed / Stun Seed', 'Apply sleep / paralysis to the eater or thrown target; status immunity can prevent the effect.'],
                    ['Warp Seed', 'Warps its target. In a party, a seed thrown at an enemy is settled by the floor host, so the enemy lands on the same tile on every screen.'],
                    ['Joy Seed / Doom Seed', 'Raise / lower the eater’s level by 1.'],
                    ['Escape Orb', 'Ends the run with the escape outcome.'],
                    ['Wonder Orb / Luminous Orb', 'Reveal the map.'],
                    ['Petrify Orb / Foe-Hold Orb', 'Hold foes in the room.'],
                    ['Totter Orb / Warp Orb', 'Confuse / warp foes in the room.'],
                    ['All-Mach Orb', 'Raises team movement speed through a room effect.'],
                    ['Cleanse Orb', 'Removes sticky flags from bag items and from the team’s held items; consumed even if nothing was sticky.'],
                    ['Power Band / Special Band', 'While held, add 10 Attack / Special Attack.'],
                    ['Defense Scarf / Zinc Band', 'While held, add 10 Defense / Special Defense.'],
                    ['Pecha Scarf / Insomniscope', 'Block poison and bad poison / sleep and yawn while held.'],
                    ['Friend Bow', `Adds ${(getItemDef('friend_bow')?.held?.recruitBonus ?? 0) * 100} percentage points to boostable recruitment rolls while held.`],
                    ['Joy Ribbon', 'Awards experience from damage taken.'],
                    ['TMs', 'Teach their named move; compatibility and move-slot handling apply.'],
                    ['Evolution items', 'Used by the evolution flow; carrying a stone is not a general dungeon combat buff.'],
                    ['Furniture and swatches', 'Place or apply them at home; they are not dungeon consumables.'],
                    ['Watering Can', 'Reusable garden tool kept in your bag.'],
                ],
            } },
            { title: 'Throwing and sticky items', paragraphs: [
                `Many seeds deliver their effect to a thrown target. Berries can support teammates. Food and other items with no thrown effect are caught by the teammate they hit and go into their bag, never eaten on the spot — if that bag is full, the item drops at their feet. Straight throws stop at walls and fly up to ${BALANCE.throwRange} tiles, while lobbed rocks sail over them; range and piercing depend on the item and on the Power Pitcher, Pierce Hurler and Gap Prober IQ skills.`,
                'Sticky items are unusable until cleansed. The Cleanse Orb is the explicit counter, and it clears both kinds — bag piles and held items alike. Check what you are throwing: using a status seed yourself can inflict its status on you.',
            ], note: 'A held item can become sticky too. A Sticky Trap rolls over the leader’s bag slots and the stepper’s own held item together, so a partner with nothing but a scarf on will lose the scarf to it every time. Enemies’ held items are never affected.' },
            { title: 'The full catalog', paragraphs: [
                `There are ${ITEM_COUNTS.total} item rows in the game, of which ${ITEM_COUNTS.furniture} are furniture, wallpapers and floors for your home; those are browsed at Wares rather than listed here. The rest are below, generated from the registry.`,
                'Every description is the one the game’s own information panel shows you, so nothing here can quietly disagree with what you read in the bag.',
            ], table: FOOD_TABLE, extraTable: SEED_ORB_TABLE },
            { title: 'Held items and ammunition', table: HELD_TABLE, extraTable: THROWABLE_TM_TABLE },
            { title: 'The Specs, and what you are allowed to see', paragraphs: [
                `Two held items change what you can see rather than what you can do, and the leader is the one who has to be wearing them — an ally holding a pair does nothing for the team.`,
                `${XRAY_ITEMS.map(i => i.name).join(' and ')} put items and other Pokémon on the minimap through ground you have never walked on. ${ZOOM_ITEMS.map(i => i.name).join(' and ')} unlock the dungeon camera: with them the mouse wheel and a two-finger pinch move the view between ×${BALANCE.dungeonZoom.min} and ×${BALANCE.dungeonZoom.max}, a wheel notch at a time or smoothly under a pinch.`,
                BALANCE.dungeonZoomRequiresSpecs
                    ? `Without the zoom pair the dungeon camera is pinned at ×${BALANCE.dungeonZoom.base} for the whole run. The wheel and the pinch are not ignored — they answer, out loud, naming the item that would let them work. Only the dungeon camera is gated: the town, the districts and the club are unchanged.`
                    : `The dungeon camera currently zooms for everybody, so the zoom pair grants something already free.`,
            ], table: SPECS_TABLE,
            difference: 'X-Ray Specs deliberately do not show the stairs, and they do not show traps. Hiding the staircase is a rule this game has (a hidden staircase is only on the map once you have actually been next to it), and an item that handed it to you would make that rule unobservable. Traps were a separate pair of glasses in the original games, and that pair is not in this one — the minimap marks the traps you have already met, and no item widens that.',
            note: `Swapping the leader's held item mid-floor moves the camera on its own, and this is deliberate rather than a glitch: if you are zoomed out at ×3 wearing the zoom pair and you give yourself something else — or hand the lead to a teammate who is not wearing them — the view snaps back to ×${BALANCE.dungeonZoom.base} within a frame. A pulled-out view that outlived the item would be the gate leaking. No item reveals an unmet trap on the map at all.` },
            { title: 'Stones and evolution items', paragraphs: [
                `${ITEM_COUNTS.stones} Mega stones are in the game. A stone is held, not used: equip it on the species it belongs to and that Pokémon walks into the dungeon already Mega Evolved, for the whole run, reversibly.`,
            ], table: STONE_TABLE,
            difference: 'Mega Evolution is a mode you enter the dungeon in, not a once-per-battle transformation. There is no Key Stone and no mid-fight button; you buy the stone in town, equip it, and it holds until you unequip it.',
            note: 'Wands are a category the game does not have at all. Boxes and the keys that open sealed chambers do exist now — they have their own table below.' },
            { title: 'Keys, deposit boxes and the Link Box', paragraphs: [
                'A Key opens one sealed staircase and is then gone. Keys are found on dungeon floors, rarely, and no counter in town sells one: the sealed chamber is meant to be a thing you stumble into prepared, not a thing you buy your way into.',
                'A Link Box joins one pair of moves and is then gone too, spent from the Link Moves page of the ground menu rather than from the bag. Unlike a Key it is ordinary stock: the green Kecleon sells them and dungeon floors drop them at the same modest rate. Breaking a link needs no box.',
                'A deposit box cannot be opened where you find it. Carry it out of the dungeon and Xatu, in the south-east of the square, will open it for nothing and keep nothing. What is inside is one item drawn from the box’s tier: the nifty, heavy and dainty boxes hold something you can otherwise only buy or earn — a Max Reviver Seed, a vitamin, a ribbon, a band — and the rarer boxes hold an evolution item or a Mega stone.',
                'Only the three plainest boxes turn up on dungeon floors. The rest are what a sealed chamber is for, which is also what a Key is for. A run that ends in a faint loses the box with everything else.',
            ], table: KEY_BOX_TABLE,
            difference: 'The original games’ boxes hold *exclusive items* — held items locked to one species, a category this game does not have. Rather than invent one, a box here holds one of the things you otherwise cannot find lying on a floor at all. Xatu also charges nothing: his counter in the original games is an appraisal, and so is this one.',
            note: 'A box is one appraisal, so boxes never stack. Xatu refuses to open one when your bag has no room for what is inside, rather than opening it and dropping the prize.' },
            { title: 'Crafting materials and tools', paragraphs: [
                `A material is crafting stock: wood, string, ore and the like, made to be spent on something else. It stacks to ${BALANCE.itemStackCap} in a slot like any other pile.`,
                'A tool is kept, never used up. The Watering Can is one: it is what lets you water a flower, and owning it is the whole of what it does. A tool never stacks, because a second copy does nothing the first does not.',
                'Neither is ever found on a dungeon floor or rolled into a Kecleon counter’s daily stock, and neither can be listed at Pelipper’s Trade Post. Kangaskhan files both under Base & garden and stores them in home storage rather than her own limit, and the green Kecleon buys them back — except the Watering Can, which is worth nothing to anyone but you.',
                'Where materials come from and what they make is under Crafting. A material can be traded to a friend in your party; a tool cannot.',
            ], table: MATERIAL_TABLE, extraTable: TOOL_TABLE },
        ],
    },
    {
        id: 'party', title: 'Your team',
        summary: 'Levels, moves, evolution and who comes with you.',
        sources: [
            'src/app/shared/lib/xp-engine/xp-engine.ts',
            'src/app/features/dungeon/lib/progression/level-up.ts',
            'src/app/features/dungeon/lib/progression/move-learn.ts',
            'src/app/features/dungeon/lib/progression/evolution.ts',
            'src/app/core/services/save/party-slots.ts',
            'src/app/features/dungeon/lib/turn-system/leader-switch.ts',
            'src/app/features/dungeon/scenes/coop-allies.ts',
        ],
        topics: [
            { title: 'Who goes in', paragraphs: [
                'A dungeon party is the leader plus one partner. It was three for a while and came down to two, because three Pokémon each made bosses trivial. Everyone else waits in storage, and the party is arranged at Chansey’s desk in town.',
                'Playing with other people, each player brings only their leader and the partners stay home — the dungeon screen says so before you enter. A partner exists on its owner’s screen alone, yet it would take up tiles and fight, so on a shared floor it would put every player’s copy out of step.',
                'You can hand leadership to your partner in the middle of a floor. If the leader faints, the next member takes over; when the last one falls, the team collapses.',
                'A run that ends in collapse can be rescued by another player, or abandoned for the ordinary penalty. Either way the items you were carrying live in exactly one place at a time, so nothing is duplicated and nothing is silently dropped.',
            ] },
            { title: 'Experience and levels', paragraphs: [
                'The killer takes full experience and every other party member takes half. That split is about your own allies; in a party of players it works differently, and Playing together explains how.',
                'Leveling uses one curve for every species — total experience is level cubed — so nothing gains levels faster than anything else by being a different species.',
                `The generation-9 data ships no experience yields, so a Pokémon’s worth is approximated as BST² ÷ ${BALANCE.xpBstDivisor}, then scaled by the enemy’s level plus ${BALANCE.xpYieldLevelOffset} and divided by ${BALANCE.xpYieldDivisor}. A catch-up factor means an under-leveled recruit climbs quickly while an over-leveled one gains a trickle; that factor is the main-series one.`,
                'Level-ups can teach a move. When all four slots are full you are asked which to forget. Only moves the engine can actually perform are ever offered.',
                `A move you forget is not gone. Electivire keeps a counter on the Guild Grounds and will give back any level-up move the Pokémon has already reached the level for, at ${BALANCE.relearnCost.toLocaleString('en')} Poké a move. Any team may use that page: it only hands back something the Pokémon already had.`,
                `The same counter sells egg moves — the ones a line hatches knowing and can never learn at any level — at ${BALANCE.eggMoveCost.toLocaleString('en')} Poké each, to ${RANK_TIERS.find(t => t.tier === BALANCE.eggMoveRankTier)?.name ?? `tier ${BALANCE.eggMoveRankTier}`}-rank teams and up. They are read from the mainline egg list of the line's first form, so a Charizard is offered what a Charmander hatches with.`,
                `Moves can be linked in the ground menu: up to ${BALANCE.maxLinkedMoves} adjacent slots chained together fire in sequence on a single turn, each paying its own PP. The whole chain is taxed ${percent(1 - BALANCE.linkedMoveAccuracyScale)} of its accuracy — every move in it, not just the later ones — though a move that never misses still never misses. A chain stops early if its user is knocked out partway through.`,
                'Linking in a dungeon costs a Link Box, and each link eats one: a two-move chain is one box, a three-move chain is two. Link Boxes are found on dungeon floors and sold by the green Kecleon in the square. Breaking a link gives nothing back and costs nothing, so a chain you regret is free to undo — and an empty bag still lets you take one apart.',
            ], difference: 'Explorers of Sky has no egg moves at all, and its relearner is free. Egg moves here are read from the main-series egg learnset of the line’s first form, and both counters charge — the walk to the relearner is four seconds in this game, and a free one would make every move choice reversible for nothing. Linking costs an item here, which is Rescue Team’s rule rather than Sky’s: Sky arranges links at a counter in town, while this game arranges them out in the dungeon — and the Link Box is what doing it there costs.' },
            { title: 'Evolution', paragraphs: [
                'Evolution happens at the Luminous Spring in town and never inside a dungeon. A member that meets its conditions is listed there with a preview of what it becomes.',
                'Four kinds of condition are recognized, taken from the original games rather than from the main series: a level; an IQ threshold, which means Gummis; a specific item, which is consumed; or the catch-all Luminous Ribbon, which stands in for trade and friendship evolutions. Gender and known-move conditions are read too, so Burmy becomes Wormadam or Mothim as it should.',
                'Evolving keeps your moves, your roster entry, your party slot and your experience total, and recomputes stats at the same level. It never jumps you a level.',
                'An evolution whose target has no sprite is hidden rather than shown and then failing.',
            ], difference: 'Friendship and trade evolutions do not exist as such. Those species evolve with a Luminous Ribbon, sold rarely. And IQ — the Gummi stat — is a real evolution condition here, which it never is in the main series.' },
        ],
    },
    {
        id: 'recruitment', title: 'Recruitment & IQ',
        summary: 'Recruitment expands your roster; feeding Gummis develops each Pokémon’s own IQ skills.',
        sources: [
            'src/app/features/dungeon/lib/progression/recruitment.ts',
            'src/app/features/dungeon/lib/progression/pmd-recruit-data.generated.ts',
            'src/app/features/dungeon/lib/turn-system/turn-engine.ts',
            'src/app/features/dungeon/scenes/dungeon.scene.ts',
            'src/app/shared/lib/pokemon-data/pmd-gummi.ts',
            'src/app/shared/lib/pokemon-data/pmd-iq.ts',
            'src/app/shared/lib/pokemon-data/pmd-iq-data.generated.ts',
            'src/app/features/dungeon/lib/turn-system/iq-skills.ts',
        ],
        topics: [
            { title: 'Getting a new teammate', paragraphs: [
                'Wild recruitment is rolled for the local leader’s knockout. The recruit belongs to that player’s private roster, not everybody in the multiplayer room. A recruit can join the party or go to Kangaskhan Storage.',
                'For boostable species, chance = species base rate + leader level bonus + rank bonus + held recruitment bonus + Fast Friend IQ bonus, clamped to 0–100%. Some base rates are negative, so bonuses may be needed before a species can join at all. Fixed recruits and unboostable species have special rules.',
                'Species in the authored recruitment table use those rates. Others use a base-stat-total band, reduced for evolved forms. Do not assume a mainline capture rate or an original PMD rate applies to every newer Pokémon.',
                'Boss revisit recruitment starts at 20%, adds recruitment modifiers, and caps at 40%; the dungeon’s recruitment flow decides when that roll is offered. Fast Friend contributes 5 percentage points. The equipped Friend Bow currently contributes 10 points.',
            ], table: {
                caption: 'Leader level bonus for boostable wild recruitment', headings: ['Leader level', 'Added chance'],
                rows: [['1–29', '0 percentage points'], ['30–39', '5 points'], ['40–49', '7.5 points'], ['50–98', '12.5 points'], ['99–100', '24.5 points']],
            },
            difference: 'Capture rate from the main series has nothing to do with this. Rates come from the original Mystery Dungeon tables, where an evolved Pokémon’s base rate is a negative number: several species genuinely cannot be recruited at all until level bands, rank and a Friend Bow have pushed the total above zero. A legendary boss is only recruitable on a revisit, never on the clear that first beat it, and only once ever.' },
            { title: 'Feeding Gummis', paragraphs: [
                'IQ belongs to an individual Pokémon and is capped at 999. A Gummi matching either of the eater’s types gives +5 IQ. Otherwise, compare the Gummi’s type against each defending type: super-effective gives +4, neutral +3, resisted +2, and immunity +1. For dual types, take the better single-type result, not their product.',
                'Wonder Gummi gives +15 IQ and Nectar +10 regardless of type. In a dungeon, the IQ-gain item path also restores 20 Belly. Feeding at base develops the selected roster member.',
                'IQ groups determine which skills unlock at each threshold. Older species have authored groups; species absent from that table use an egg-group mapping, with F as the fallback. Skills activate when the IQ threshold and group match; this is not a free choice of every skill.',
            ] },
            { title: 'Every IQ skill', paragraphs: [
                `${iqGapSentence()} Which ones a given Pokémon can ever unlock depends on its IQ group, shown in the table — a skill your Pokémon’s group does not include will never appear no matter how many Gummis it eats.`,
                'Skills marked for an ally act on the ally AI and do nothing for whoever is leading; skills marked for the leader are the other way round.',
                `A separate ${IQ_COUNTS.alreadyCovered} — Course Checker, Exclusive Move-User and Status Checker — are listed as working even though unlocking them changes nothing you can see. That is because the ally AI already behaves that way for every ally: it will not fire a move that cannot reach, it prefers a real move to the regular attack, and it does not waste a status move on a target that already has one. Nothing was missing, so there was nothing to switch on.`,
            ], table: IQ_TABLE,
            note: `${IQ_COUNTS.adapted} skills — Escapist, Collector, Item Master, Item Catcher and Nature Gifter — work as the closest version of the original this game can build, and the table says how each one works here. The original rules need things this game does not have: beaten foes here carry and drop nothing, nothing throws items at your team, and a held berry does nothing until a Pokémon decides to eat it. No-Charger used to sit unused as well; two-turn charge moves exist now, so it works — a charge move fires the turn you pick it and costs a second PP for the saved turn.` },
        ],
    },
    {
        id: 'rank', title: 'Team rank & jobs',
        summary: 'Rank is a second track beside your Pokémon’s levels. It buys bag space, storage, better recruiting and a bigger stall at the Trade Post.',
        sources: [
            'src/app/shared/config/rank.config.ts',
            'src/app/shared/lib/rank/rank-engine.ts',
            'src/app/shared/lib/mission-ledger/run-missions.ts',
            'src/app/features/story/config/story-quests.ts',
            'src/app/features/dungeon/lib/rescue-code/rescue-code.ts',
            'src/app/features/dungeon/services/rescue-code.service.ts',
        ],
        topics: [
            { title: 'The ladder', paragraphs: [
                'Rank points come from jobs, side quests, player rescues and, in small amounts, from clearing a dungeon for the first time. They only ever go up, and rank is recalculated in town rather than mid-expedition, so your bag cannot change size underground.',
                `Every badge is drawn from one place in the game data, and every screen that shows one — the hub menu, the guild register, your party, the visit directory, the chat log, the rank-up ceremony — reads it from there and announces the tier by name. ${RANK_BADGE_GLYPH.length ? `${RANK_BADGE_ART.length} of the ${RANK_TIERS.length} tiers have a badge drawn for them (${listAnd(RANK_BADGE_ART)}); ${listAnd(RANK_BADGE_GLYPH)} still show an emoji until theirs is made.` : 'Every tier has a badge drawn for it.'}`,
            ], table: RANK_TABLE },
            { title: 'The bulletin board', bullets: [
                'A new board is generated every day at 2 AM US Eastern (ET), when the game day starts, from that date alone, which means every player in the world sees the same jobs. You can play the board offline; the same list is produced on your own device from the same rule.',
                'Five kinds of job: rescue a Pokémon, defeat an outlaw, find an item, deliver an item, and escort somebody fragile to a destination.',
                `You may hold ${BOARD.maxAcceptedMissions} accepted jobs at once, and several can resolve in the same run — that is encouraged, not an exploit.`,
                'A job pays money and rank points by difficulty, and some pay an item. Deeper target floors pay more than shallow ones in the same dungeon.',
                `Side quests are hand-written and pay more. There are ${STORY_QUESTS.length} of them.`,
            ] },
            { title: 'Player rescues', paragraphs: [
                'A fallen team can post an SOS. A rescuer claims a job and enters the same seeded dungeon to reach the fallen-team marker. These jobs need sign-in and an online service; ordinary solo play does not require a rescue connection.',
                'The rescue mission carries the team name, leader species, collapse floor and dungeon seed. The current mission adapter places a boss-floor collapse marker on the last regular floor (target floor capped at 5).',
                'Rescue rewards include 30 rank points and a difficulty-based item, plus an optional thank-you item from the fallen player. The job can be open, claimed, rescued, or expired; the fallen player can cancel their own request.',
                'You cannot rescue yourself, and a team awaiting rescue cannot start a new story expedition until the matter is settled — though the Pit stays open.',
            ] },
            { title: 'Rescue codes', paragraphs: [
                `A fallen team can also hand out a code: ${RESCUE_CODE_LENGTH} letters and digits in ${RESCUE_CODE_LENGTH / RESCUE_CODE_GROUP_SIZE} groups of ${RESCUE_CODE_GROUP_SIZE}, read off the screen and passed to a friend any way you like. Type it in and the game builds the identical dungeon, the identical floor and the identical layout from the identical number, and you walk in to fetch them. No account, no connection and no board: a floor is a seed, and a code is that seed written down.`,
                'There are four kinds: the call for help, the “we made it out” reply, the thank-you, and sharing a job you liked. A code can also name the species that fell, so a rescuer knows who they are looking for.',
                'The alphabet leaves out the characters that get read wrong — there is no letter O and no digit 1 in a code — and a checksum rides along, so a mistyped code is refused as a mistyped code rather than quietly building some other dungeon. Case and dashes are ignored, so pasting works. Every code records which version of the floor builder minted it; if a later update changes how floors are made, an old code says so by name instead of dropping you into the wrong place.',
                'A code rescue settles as an ordinary job: the rank points and the rescuer\'s reward item are paid when the run ends, offline included. The one piece that waits for a connection is the fallen player\'s own thank-you gift, which is held against their job on the board and catches up the next time you are both online.',
            ], difference: 'This is not Wonder Mail. The original games\' passwords cannot be decoded from what is publicly known about them, and their fields were built around a much smaller Pokédex, so this is our own format rather than an imitation — wider species numbers, a stated version, and a checksum. Codes from the original games will not work here, and codes from here will not work there.' },
        ],
    },
    {
        id: 'multiplayer', title: 'Playing together',
        summary: 'A party is peer to peer, the dungeon is shared by its seed, the public town has one relay, and your save is always yours.',
        sources: [
            'docs/design/10-multiplayer.md',
            'src/app/features/multiplayer/services/party-session.service.ts',
            'src/app/features/multiplayer/services/party-invite.service.ts',
            'src/app/features/multiplayer/lib/world-room.ts',
            'src/app/features/multiplayer/lib/intent-outbox.ts',
            'src/app/features/rhythm/services/rhythm-session.service.ts',
            'src/app/features/multiplayer/services/party-rejoin.service.ts',
            'src/app/features/multiplayer/services/floor-sync.service.ts',
            'src/app/features/multiplayer/services/chat.service.ts',
            'src/app/features/multiplayer/lib/floor-host.ts',
            'src/app/shared/lib/util/rng.ts',
            'src/app/features/dungeon/lib/turn-system/entity-types.ts',
            'src/app/core/services/database/database.service.ts',
        ],
        topics: [
            { title: 'How a shared dungeon works', bullets: [
                'A party’s players connect to each other directly: no game server sits between you in a dungeon, a spar, at a table, in the café kitchen or on a home visit. One player hosts the floor — chosen automatically, not necessarily the party leader, and marked with a crown. (Zosma, the public town, is the one place a server passes things along; it is below.)',
                'The floor itself is generated from a seed, so every player builds the same map, the same items and the same traps from the same number rather than being sent a copy of it.',
                'The host settles everything that happens to an enemy: its HP, its turns, every step it takes, and every hit it takes from anybody. When you attack, your screen plays your swing at once and tells the host what you did; whether it landed, how hard, any condition and any knockout come back from the host, so every screen shows the same answer. A thrown item that reaches an enemy is settled the same way. What you spend — PP, Belly, the items in your bag — is still spent on your own machine.',
                'Everyone who was in a fight is paid for it. Standing near an enemy while it is alive puts you on the list, and every name on that list takes the whole reward, exactly as if it had landed the final blow itself. Two teams clearing a floor together level like two teams clearing it alone. Somebody who never came near the fight gets nothing from it.',
                'On a boss floor every player gets a starting tile of their own, worked out from the shape of the arena and handed out in party order, so nobody spawns inside anybody and nobody is shoved somewhere else to make room. The stand-ins in the cutscene finish their walk on the same tiles the real players take.',
                'Anything you can do alone you can do offline. Saving is local first and synced afterwards; no door in the game waits on a server answer.',
            ], note: `Everything you send the host — a step, a strike, an item claim — is numbered and sent again every couple of seconds until the host confirms it, and the host ignores a repeat, so a lost message is retried rather than lost and never counts twice. If the host still has not answered, a Syncing… marker and then Reconnecting… appear while the game fetches a fresh copy of the floor. The host also checks every ${BALANCE.floorHashIntervalMs / 1000} seconds that everyone’s copy agrees, and repairs one that does not. A strike the host never answers prints that the move did not go through, rather than pretending it landed. While your game is catching up with the host, a step, an attack, a wait or an item does nothing and costs nothing, and the log says so. A Reviver Seed spent on a teammate comes back to your bag if the host never gets to answer.` },
            { title: 'Co-op turns', paragraphs: [
                `A round waits only on players within ${DANGER_RANGE_TILES} tiles of an enemy in the shared floor state, or who have already spent an action. Everyone else walks freely. Attacking engages you even from farther away.`,
                `Each waited-on player has their own ${BALANCE.coopTurnTimeoutMs / 1000}-second clock, starting when the round begins waiting on them. On expiry, the host waits out their remaining actions; it does not kick them from the party. The clock runs only with at least two players standing on the floor.`,
                'Cutscene readers are exempt from the clock. Leaving a cinematic open is not a reason to lose your place in the party. These are the danger-scoped turn rules in doc 10 §2.1.',
            ] },
            { title: 'Items on a shared floor', bullets: [
                'First come, first served. The host settles every pickup, its own included, and the first claim it resolves wins: everybody else watches the item vanish and is told a teammate got there first.',
                'Losing a race costs you nothing. The item leaves the tile, your bag is untouched, and the turn is not spent twice.',
                'Drop something and everyone sees it land, so leaving a spare Oran on a tile for a friend works. A dropped item goes on the floor as its own thing, and can be claimed by whoever reaches it first — including you.',
                'A thrown gift is the same: the first Pokémon to pick it up owns it. One throw is one item, so you cannot throw something to a friend and then collect it yourself.',
                'Join a floor late and you see exactly the items still unclaimed, not the ones the party already took.',
            ] },
            { title: 'When a teammate goes down', paragraphs: [
                'Falling in a party does not end your run and does not end theirs. You stay on the floor as a body, out of the turn order, watching — and the party is told at once: a line in the log, a banner, a hollow diamond on the minimap where you are lying, and a mark beside your name on the party rail. Nobody has to notice on their own any more.',
                'A teammate brings you back by spending a Reviver Seed out of their own bag. There are three ways to spend it: walk onto the tile you are lying on, use a seed from the bag and pick you out of the list of fallen teammates it offers, or throw a seed at your body — a thrown seed breaks on the first body it reaches. The picker has no range limit; aiming it is the aim.',
                'The seed that pays is the reviver\'s. It leaves their bag, not yours, and the plain Reviver Seed is always spent before a Max Reviver Seed. If the revive cannot be done — you are already back up, or another teammate beat them to it — the seed goes back in their bag rather than evaporating.',
                'You stand back up with half your maximum HP, your conditions cleared and half your PP back, on your own tile or the nearest free one if somebody is standing on it. You can fall again on the same floor, and be picked up again.',
                'If nobody reaches you, the team reaching the next floor brings you back by itself, at 1 HP. So a party is never stuck waiting for a seed it does not have.',
            ], note: 'Your own Reviver Seed cannot save you here. It intercepts the hit that would have knocked you out — before you go down — and once you are down your bag is out of reach, because a body does not get to act. Carry seeds for your friends as much as for yourself.' },
            { title: 'If you reload, or drop out', paragraphs: [
                `Refreshing the page is no longer a way out of a party. The game remembers your party’s code for ${Math.round(BALANCE.partyRejoinTtlMs / 60000)} minutes and tries it again when you next reach the square, with a banner that says what is happening and a way to cancel — because somebody who refreshed in order to leave should not be dragged back in.`,
                'Once you are back it asks the party where they are rather than guessing from your own stale copy. Still in town and you stay in town; underground and you follow them into the dungeon, onto the floor they are on, by the same route a fresh invitation would take.',
                'An old code does not fail loudly — it opens an empty room of that name and sits there. The game gives discovery and the connection three bounded attempts; only then is a room with nobody reachable reported as gone and its code cleared. A signaling-network problem says so instead, and keeps the code.',
                'If the player hosting the floor is the one who disappears, somebody else takes over and the floor carries on. Who it is, is worked out the same way on every machine rather than negotiated, so there is never an argument about it.',
            ], note: 'The rejoin runs when you reach the hub, not at the title screen: reporting that you are standing in the square while the main menu is still up would draw a ghost of you for everyone else.' },
            { title: 'Zosma, the public town', paragraphs: [
                `Zosma is the town with everybody in it. Sign in, open Play Together (or Online, then Zosma, in the town menu) and press Join, and the square, the Guild Grounds, the Landing, the Stadium and Spinda’s Café fill with other players. It is never automatic: you join, and Leave takes you out again without touching your party. Reload the page and the game rejoins the world you were in for up to ${Math.round(BALANCE.partyRejoinTtlMs / 60000)} minutes.`,
                `A world holds ${WORLD_CAPACITY_DEFAULT} players. Join picks the fullest one that still has room, and when ${WORLD_NAMES_DEFAULT[0]} is full the next one opens — ${WORLD_NAMES_DEFAULT.slice(1, 4).join(', ')} and so on. Each place sees and hears only who is standing in it. Nobody sees you while you are in a dungeon or at home; the roster just says you are away, and where.`,
                'Strangers see your Pokémon, its accessories, your rank and where you are standing, under a made-up name like “Brave Charizard #4821”; your party sees your team name. Nobody outside your party ever sees your HP, your floor or your stats. Each party wears a colored tag, so you can tell groups apart.',
                'Quick Chat and emotes reach everyone in the same place. Team Talk, the free typing, never leaves your party — in Zosma without a party its box is hidden.',
                `To play with somebody you met, open the roster and press Invite beside their name; if you have no party, inviting makes one. They choose Accept or Decline, and are told if accepting means leaving their own party. An invite nobody answers lapses after ${BALANCE.partyInviteTimeoutMs / 1000} seconds, and somebody in a dungeon, a spar, at a table or on a café shift answers “busy” without being asked. A party holds ${BALANCE.partyMaxPlayers} players.`,
                'Mute & hide, on a stranger’s roster row, hides their Pokémon, drops their emotes, shows their Quick Chat as its icon only and turns down their invites without asking you. It is remembered in your settings, and it is never offered for your own party.',
                'Everything you actually play together still happens in your party: dungeons, spars, tables, the café kitchen, home visits, trades and Team Talk. Zosma carries only who is where, Quick Chat, emotes, the Stadium’s dance and invites — so if it goes down, your party carries on.',
            ], note: 'A dropped connection is retried five times before the row says the world is unavailable, with a Try again button. One account is in one world at a time: a second tab ends the first one’s connection.' },
            // Only while the Zosma café is switched on (doc 75 §2.7): no page for a counter nobody can reach.
            ...(BALANCE.worldCafe
                ? [{ title: 'Eating at Zosma’s café', paragraphs: [
                    `In Zosma, one player at a time runs Spinda’s Café for everyone, and anyone may order from its menu at the counter. Every dish is ${BALANCE.cafeMeal.price} Poké, paid when it is served, so a canceled order costs nothing. The Poké does not go to the cook: the café keeps it.`,
                    `A meal goes with you on your next expedition, as long as it starts within ${BALANCE.cafeMeal.validGameDays} game days, the day you ate counting as the first. Your Belly holds ${BALANCE.cafeMeal.maxBellyBonus.byTier[0]} more for the whole expedition (${BALANCE.cafeMeal.maxBellyBonus.max} for the café’s finest dishes), and it stacks with Well rested. The meal also gives one small boost for the first ${BALANCE.cafeMeal.floors} floors: a hearty dish makes your Belly empty more slowly, a bright one earns you a little more EXP. Neither goes past what the Energy Saver and Exp. Elite IQ skills already give.`,
                    'You carry one meal at a time. Eating again replaces the meal you had, and leaving the dungeon ends it, however the expedition ends. The Pit, raids, the dojo and spars do not use it; it waits for an expedition.',
                    `The head chef and their cooks each earn ${BALANCE.cafeMeal.wage} Poké for every dish served to somebody else, up to ${BALANCE.cafeMeal.wageDailyCap} Poké a game day.`,
                ] }]
                : []),
            { title: 'The Stadium', paragraphs: [
                'The Stadium behind Bellossom\'s doorway on the Guild Grounds is a shared room like any district. Your party sees each other on the dance floor, moving and facing where you actually are — and in Zosma so does everyone else in the Stadium, less anyone you have muted.',
                'You can dance together. Open a dance lobby, or join somebody else’s, and everyone who is ready when it starts plays the same song in time, with a scoreboard beside it. You can also join a song that is already playing, or dance alone. The scoreboard is for show: it pays nothing extra.',
                'Walking in also takes your body out of the Guild Grounds. It used to leave one standing on the lawn, so from outside a dancing friend looked like somebody who had stopped responding; now they simply leave, and reappear on the lawn when they come back out.',
                'Whatever you are wearing comes with you. Hats, pendants and the rest are broadcast from inside the room, so changing outfit or changing leader on the dance floor reaches everybody, and the polished floor reflects it.',
            ] },
            { title: 'Talking', bullets: [
                'Quick Chat is a fixed vocabulary of phrases, available everywhere, and your team rank unlocks more of them. In Zosma it reaches everyone in the same place.',
                'Team Talk is free typing, scoped to your party, and it is on whenever you are in a party. It never reaches anyone outside it.',
                'What is said appears as a bubble over the speaker and in a corner log.',
                'Emotes are bought in town and played from a wheel.',
            ] },
        ],
    },
    {
        id: 'home', title: 'Home & decorating',
        summary: 'Make your own place, walk around it in 3D, sleep in it, grow Reviver Seeds in its yard, and invite friends to see it.',
        sources: [
            'src/app/features/home/services/home-editor.store.ts',
            'src/app/features/home/services/home-visit.store.ts',
            'src/app/shared/lib/save-repair/deed-recovery.ts',
            'src/app/shared/config/furniture-registry.ts',
            'src/app/shared/config/swatch-registry.ts',
            'src/app/shared/config/home.config.ts',
            'src/app/shared/config/home/starter-home.config.ts',
            'src/app/features/home/config/furniture-sets.config.ts',
            'src/app/shared/config/crops.config.ts',
            'src/app/features/home/services/home-3d-walk.service.ts',
            'src/app/features/home/services/home-renderer-preference.service.ts',
            'src/app/core/services/town-ledger/town-records.service.ts',
            'src/app/features/home/lib/home-interact.ts',
        ],
        topics: [
            { title: 'Furniture is inventory', paragraphs: [
                'Buy furniture from Sudowoodo Wares, the counter in Pokémon Square by the east road, then place it with the home editor. A placed piece moves out of the bag: one piece occupies one place. Lift a placed piece to move or turn it where it stands, or Put it away to send it back to your storeroom. Placement checks room limits and blocked spaces.',
                'A piece with a crafting recipe is made, not bought: learn its recipe and build it at a station (Crafting has the whole of it). The stations themselves are always on the Workshop shelf, and Sudowoodo still buys any piece you own back at its usual price.',
                'Furniture, wallpaper, floor swatches, terrain and home upgrades provide different ways to customize the plot. Keep paths and entrances usable as you arrange a room.',
                'Your base stands on one of seven camps: Forest Clearing, Cliff Camp, Cave Rest Stop, Snowfield, Canyon Camp, Luminous Spring and Gracidea Garden. The first is the camp most like your partner’s home, and Change of Ground at Sudowoodo’s Wares moves the base to another. Friend Areas are homes for your Pokémon, not ground for your base. A base that stood on a Friend Area before is moved to the camp most like it, and gets one free Change of Ground.',
                'Live visits show the host’s home. Visitors cannot edit the owner’s layout or water their flowers; those changes belong to the owner.',
            ] },
            { title: 'Growing the house', paragraphs: [
                `Your plot starts as a tent and grows through tiers paid for with Persian’s loans — ${[BALANCE.homeLoanTier1, BALANCE.homeLoanTier2, BALANCE.homeLoanTier3, BALANCE.homeLoanTier4].map(n => n.toLocaleString('en')).join(', ')} Poké. Each tier adds placement slots inside and out, a bigger yard, and room for more residents, and home storage for furniture, materials and tools grows with the house too (Items & effects has the numbers).`,
                'Buying a deed cannot cost you the money and leave you in the old house. The payment writes its own receipt in the same breath it takes the loan, so a tab closed, a crash or a machine losing power in the middle of the purchase leaves proof of what happened. The next time you walk into town the game reads the receipt against the house you actually live in and settles it: either the deed is finished, or the loan goes back into the vault. It never pays twice and never refunds twice.',
                'Wallpapers and floors are chosen in the editor rather than placed; both come from the dungeon tilesets, so a room can be dressed as any place you have been.',
                `Before you buy a deed your home is a tent, and the tent is your starter’s: ${STARTER_TENT_COUNT} starters from the personality quiz each have their own, and evolving or changing leader does not change it. A tent cannot be decorated. A room you have not decorated yet still has its building’s own walls and floor — canvas and straw matting in the tent, planks and boards in a house.`,
            ] },
            { title: 'The 3D view and walk mode', paragraphs: [
                'On a device that can draw it, your house opens in 3D. You walk your Pokémon around the room in 3D exactly as you would in 2D — the same walls, the same doors — and every piece of furniture still does what it does: sit, sleep, read, open storage, water, harvest and craft. The prompt shows over the picture.',
                'Walk mode is for rooms inside the house. The yard, the plot outside and the tent stay 2D. The camera is a fixed side-on stage that follows you; zoom it with = and − (RT and LT on a pad, or the on-screen buttons) and recenter it with C (R3). J, L3 or the “2D view” button switches between 2D and 3D, and your choice is remembered on this device only.',
                'Opening the editor in a 3D room opens the 3D editor, which can also turn the camera, look from above, and slide side to side; closing it puts you back in walk mode. A visitor walks your rooms in 3D if their own device is set to 3D.',
            ], note: '3D needs WebGL 2. Without it, or with the browser’s data saver on, the house stays 2D and says why. If the graphics device resets mid-visit, the room drops back to 2D for the rest of that visit.' },
            { title: 'Furniture sets', paragraphs: [
                `Some furniture belongs to a set of six. Place at least four different pieces of one set in the same room and the set is complete: the room takes on its mood — fireflies, morning light, music. It is purely cosmetic and never a stat, and it only fills in what your wallpaper and floor have not already set. The editor’s Sets tab shows how close each room is and what is missing, and visitors see a finished set too. Every piece is on Sudowoodo’s Wares shelf.`,
            ], table: FURNITURE_SET_TABLE },
            { title: 'Sleeping and “Well rested”', paragraphs: [
                `Choose Sleep on any bed in your own home — a hammock and the tent’s bedding count. The first sleep of each game day leaves you well rested: your next expedition starts with a Belly ${BALANCE.home.restedMaxBellyBonus} bigger than usual, filled to the top. It lasts one expedition, which has to start on that game day or the next. A second nap the same day does nothing.`,
                'Story dungeons, board jobs, rescues and party runs use it up. The Pit, the weekly raid, the dojo and a spar leave it waiting for your next real expedition. In a party it is your own Belly only.',
            ] },
            { title: 'The Reviver Seed Bed', paragraphs: [
                `The yard can grow one crop: Reviver Seeds. The Reviver Seed Bed is crafted at the Crafting Table — its recipe comes from a scroll — and goes in the yard only. Plant it and it starts as a seed; water it each game day (rain counts) and it climbs seed → sprout → bud → ripe. A dry bed waits; it never wilts or dies.`,
                `When it is ripe the Water prompt becomes Harvest: you get ${BALANCE.homeCrops.reviverYield} Reviver Seed and the bed replants itself. Your whole plot gives ${BALANCE.homeCrops.harvestsPerGameDay === 1 ? 'one harvest' : `${BALANCE.homeCrops.harvestsPerGameDay} harvests`} a game day however many beds you have, and visitors cannot harvest yours.`,
            ] },
            { title: 'Home storage, from your own chest', paragraphs: [
                'A chest, a dresser, a wardrobe, a storage box or a fridge in your house opens home storage — the same storeroom Kangaskhan files furniture, materials and tools in. Every one of them shows the same contents; there is no separate box per chest. Dungeon items are not there: Kangaskhan keeps those in town.',
            ] },
        ],
    },
    {
        id: 'crafting', title: 'Crafting',
        summary: 'Bring materials home from dungeons, learn recipes, and make tools, furniture and clothes at stations in your house.',
        sources: [
            'src/app/shared/config/craft-recipes.config.ts',
            'src/app/core/services/craft-bench/crafting.service.ts',
            'src/app/shared/lib/material-haul/material-haul.ts',
            'src/app/shared/config/shops/shop.config.ts',
            'src/app/features/home/lib/home-interact.ts',
            'src/app/shared/config/balance.config.ts',
        ],
        topics: [
            { title: 'Stations and the Craft button', paragraphs: [
                'Crafting happens at home. Place a station in your house or yard, walk up to it and choose Craft. The Crafting window has a tab for every kind of station you have placed anywhere on your plot, so one station reaches them all.',
                `Sudowoodo’s Wares counter in the square has a Workshop shelf. It sells each station until you own one, the Hammer, Saw and Tongs until you own them, and wood, plant fiber and leather in bundles of ${BALANCE.crafting.workshopBundle}, always in stock. The Crafting Table is the one to start with; the other stations can also be made at it once you know their recipes.`,
                'Crafting is instant and never fails. Materials come out of your bag first and then home storage. Tools are checked for and never spent — you only have to own one. What you make goes to home storage, except clothes, which go straight to your wardrobe; each piece of clothing can be made once.',
                'Visiting a friend, you can craft at their stations. What you spend comes from your own bag and storage, and what you make goes into your own.',
            ], table: CRAFT_STATION_TABLE },
            { title: 'Recipes and recipe scrolls', paragraphs: [
                `There are ${CRAFT_RECIPES.length} recipes. ${STARTER_RECIPES.length} are known from the start — ${STARTER_RECIPES.join(', ')} — and every other one is taught by a recipe scroll.`,
                `A recipe scroll is not an item: getting one teaches its recipe for good, and nothing goes into your bag. The Workshop shelf shows ${BALANCE.crafting.workshopScrolls} scrolls a day at ${BALANCE.crafting.scrollPrice} Poké each. They are the same scrolls for every player that day, every scroll comes round in turn, and the ones you already know are hidden.`,
                'The Crafting window lists what you can make first and the recipes you have not learned after them, marked as locked, so you can see what a scroll would open up.',
                'Recipes make refined materials (planks, nails, iron ingots, cloth, string, glass), tools, the other stations, furniture and a few clothes. Some furniture is only ever made: a piece with a recipe has left the daily Wares stock.',
            ], note: UNUSED_TOOLS.length
                ? `${UNUSED_TOOLS.length} tools are not needed by any recipe yet: ${listAnd(UNUSED_TOOLS)}.${UNUSED_TOOLS.includes('Recipe Scroll') ? ' The tool called Recipe Scroll is not a recipe scroll and teaches nothing.' : ''}`
                : undefined },
            { title: 'Materials, and the haul a clear brings home', paragraphs: [
                `Clearing a dungeon brings home materials picked from what that place is made of: wood and twigs from a forest, ore and clay from a cave, sand from a desert, feathers from the sky. A clear is ${BALANCE.crafting.haul.rollsBase} handfuls of ${BALANCE.crafting.haul.qtyMin}–${BALANCE.crafting.haul.qtyMax}, one more for every ${BALANCE.crafting.haul.floorsPerExtraRoll} floors, up to ${BALANCE.crafting.haul.rollsMax}. It comes with every clear, not only the first. The Pit pays none.`,
                `A clear also has a ${percent(BALANCE.crafting.haul.scrollChance)} chance to teach you a recipe you do not know yet, one that uses that place’s materials. The results screen lists both.`,
                'In a party everybody gets the same haul, each into their own save, and the recipe roll picks from each player’s own unknown recipes.',
                'Otherwise materials come from the Workshop shelf and, now and then, from the junk you haul out of Whiscash Pond. They are never found on a dungeon floor or rolled into a shop’s daily stock. A friend in your party can trade you theirs; the Trade Post never lists them.',
            ], table: HAUL_TABLE },
        ],
    },
    {
        id: 'flowers', title: 'Growing flowers',
        summary: 'Water, leave room for seedlings, and breed new colors for your Garden Ledger.',
        sources: [
            'src/app/shared/lib/garden/garden.ts',
            'src/app/shared/config/flower-genetics.ts',
            'src/app/features/home/services/garden.service.ts',
            'src/app/core/services/clock/server-clock.service.ts',
            'src/app/shared/config/balance.config.ts',
        ],
        topics: [
            { title: 'A day in the garden', paragraphs: [
                'Keep a Watering Can in your bag and water each flower once per garden day. Bought beds start in bloom and watered on their planting day. Bred flowers start as seeds.',
                'A garden day is the game day: it turns over at 2 AM US Eastern time, on the game server\'s clock, for everybody at once. When it turns, a watered plant grows one step: seed → sprout → bud → bloom. Rain counts as watering. The garden catches up every day you missed when you next enter your plot.',
                `A bloom wilts after ${BALANCE.flowerWiltDays} dry days and becomes weeds at ${BALANCE.flowerDeathDays}. Water a wilted flower before the next advance to bring it back as a bloom. Young plants wait for water rather than advancing for free.`,
                'Sleeping does not move the garden on. A night in bed catches the garden up to the game day like walking in does, and never grants an extra watering or breeding attempt. Indoors and outdoors both use the garden growth rules.',
            ], note: 'The garden only grows on a day the game\'s server has confirmed. Offline, or before the game has reached its server, you can still water — on the garden\'s last confirmed day — but nothing grows. The first visit after the clock is confirmed catches up every missed day, so playing offline defers growth and never loses it.' },
            { title: 'Breeding and color', paragraphs: [
                `Two watered blooms of the same species can breed when their beds touch, including diagonally. They need a nearby empty, unblocked floor cell for the child. An eligible breeding attempt has a ${BALANCE.flowerBreedChance * 100}% chance to produce a seed; this is not a promise of a child from every pair each morning.`,
                'Each bloom chooses a watered neighbor, and the same pair is attempted at most once that day. A plant can also be chosen by another neighbor. A flower that has just opened does not breed on that same advance. Crowded or blocked plots leave no room for offspring.',
                'Color is inherited through three hidden gene pairs. A child receives one allele from each parent at each pair, then its species’ color table decides the result. Two flowers of the same visible color can carry different genes, so color alone does not predict the next generation.',
                'Garden randomness is seeded by the plot and day: reloading the plot does not give a fresh breeding roll.',
            ], table: {
                caption: 'Flower collections', headings: ['Species', 'Colors', 'Hybrid'],
                rows: Object.values(FLOWER_SPECIES_DEFS).map(def => [def.id, def.colours.join(', '), def.hybrids.join(', ') || 'None']),
            } },
            { title: 'Rewards', paragraphs: [
                `The Garden Ledger records first blooms by species and color. A hybrid’s first bloom awards ${BALANCE.flowerHybridTickets} Play Yard tickets. Collecting every color of a species unlocks its Wild variant in Wares.`,
                'Town beds 1–2 are daisies, Town 3 is a tulip, Town 4–5 are pansies. Tropical 1 and 3 are hibiscus; Tropical 2, 4 and 5 are lilies. Different shop beds can carry different starting genes.',
            ] },
        ],
    },
    {
        id: 'fishing', title: 'Fishing',
        summary: 'Fish at the Landing pond for Pokémon, records, prizes, and Whiscash’s lost lines.',
        sources: [
            'src/app/shared/config/fishing/fishing.config.ts',
            'src/app/shared/config/balance.config.ts',
            'src/app/features/fishing/lib/fishing-machine-3d.ts',
            'src/app/features/fishing/services/fishing.service.ts',
            'src/app/features/fishing/view-3d/lakeside-view.component.ts',
        ],
        topics: [
            { title: 'One strike at the bite', paragraphs: [
                'Whiscash Pond covers the whole screen with the lake. Nothing happens until you cast: press Cast (or your Fishing Strike action), wait for the nibble, then press it again once. If you do not strike in time, the fish gets away and the lake waits for your next cast; there is no reel or timing minigame afterward.',
                `The bite stays open for ${BALANCE.fishStrikeWindowMs / 1000} seconds. Patient fishing, under Controls on the lake, removes that time limit entirely with the same odds. Keyboard, gamepad, and touch all trigger the same cast and strike, and the phase is also announced in words. Reduced motion keeps the lake readable without the catch animation.`,
                'Log and Rods & Prizes are buttons along the top of the pond. They open panels over the lake at any time, even with a line out.',
                'The lake is a 3D scene with the leader, line, bobber, plants, rocks, and trees. If 3D is unavailable, the pond explains that and lets you leave; it does not switch to another fishing game.',
                'Catches can be Pokémon or junk, including pearls, berries, and lost lines. The journal records your catches; daily contests and pond tickets give you further goals.',
            ] },
            { title: 'Better rods', paragraphs: [
                `The game uses your best unlocked rod. The Good Rod requires the pond plus ${BALANCE.fishGoodRodCatches} catches or rank tier ${BALANCE.fishGoodRodRankTier}. The Super Rod requires ${BALANCE.fishSuperRodCatches} catches and the completed lost-lines story beat.`,
                'Rods change rarity weights. Legendary catches additionally require the Super Rod and the associated keeper dungeon clear; a tiny rarity weight alone does not unlock them.',
                `Shiny odds are 1 in ${1 / BALANCE.fishShinyChance}, improving to 1 in ${1 / BALANCE.fishShinyChanceSuperRod} with the Super Rod. These are fishing odds, not dungeon shiny odds.`,
            ], note: 'Every furniture prize the pond awards — the aquarium from the prize wall, and the pieces you haul up as junk — is handed to you as a real item you can place at home; if your bag and storeroom are both full it is owed to you and offered again. Rod skins and pond emotes are cosmetics and never become objects.' },
        ],
    },
    {
        id: 'dojo', title: 'The dojo',
        summary: 'Practice against authored teams and take part in friendly sparring.',
        sources: ['src/app/shared/config/dojo/dojo.config.ts', 'src/app/features/multiplayer/services/dojo-session.service.ts'],
        topics: [
            { title: 'The belt ladder', paragraphs: [
                'Solo bouts award a belt on the first clear and unlock the next challenge. The ladder runs from Marowak through the Bidoof gang, Magnemite patrol, Kecleon dispute, Team Rascal, Team Alakazam, and a final Marowak bout.',
                'Rulesets change the arena and level cap: Bare 15, Pillars 20, Hazard 30, Tide 40, Master 55. Pillars, traps and water make positioning part of the challenge. Some first clears award an item; repeat wins pay tickets.',
                'The dojo also has multiplayer sparring sessions. Their arena and team rules are separate from a normal dungeon expedition; AI enemy damage tuning does not weaken a peer’s attacks.',
            ], difference: 'Sparring caps the level and nothing else. Your moves, your held item and your IQ skills all come through the door with you, so a lower-level team that has been prepared carefully beats a higher-level one that has not. Nothing that happens on the mat touches your progression.' },
        ],
    },
    {
        id: 'colosseum', title: 'Marowak’s Colosseum',
        summary: `How to play the army run: one Pokémon in, ${COLOSSEUM.bouts} bouts, and the team you build to beat the Final.`,
        sources: [
            'docs/design/64-colosseum.md',
            'src/app/shared/config/balance.config.ts',
            'src/app/shared/config/input-bindings.config.ts',
            'src/app/features/colosseum/lib/colosseum-army-run.ts',
            'src/app/features/colosseum/lib/colosseum-army.ts',
            'src/app/features/colosseum/lib/colosseum-army-receipt.ts',
            'src/app/features/colosseum/lib/colosseum-opponents.ts',
            'src/app/features/colosseum/lib/colosseum-kit.ts',
            'src/app/features/colosseum/lib/colosseum-consumables.ts',
            'src/app/features/colosseum/lib/colosseum-hop-in.ts',
            'src/app/features/colosseum/lib/colosseum-sim.ts',
            'src/app/features/colosseum/ui/colosseum-hud.component.ts',
            'src/app/features/colosseum/ui/placement/colosseum-placement.component.ts',
        ],
        topics: [
            { title: 'The run', paragraphs: [
                'The Colosseum is the arena on the Guild Grounds. Hitmonchan keeps the gate and Marowak hosts, so the dojo has to be open to you first.',
                `Entry costs ${commas(COLOSSEUM.entryFee)} Poké from the money you are carrying (never from the bank). Marowak offers you ${COLOSSEUM.starterOffers} Pokémon, each with a different main type where the pool allows, and you pick one to start; the screen shows each one’s types, level and moves, and the first opponent beside them. Then you fight a card of ${COLOSSEUM.bouts} bouts, the last of them the Final. After every bout one more Pokémon joins you, so your army grows from 1 to ${COLOSSEUM.teamCap}.`,
                `You have ${COLOSSEUM.hearts} hearts. A lost bout costs one; a draw costs none. The run ends when the last heart goes, or after the Final, which is played once whatever your hearts.`,
                `Every bout you win adds a prize to the run’s purse, and winning the Final pays a bonus on top. On the screen before any bout you may cash out and walk away with the purse. Leaving the arena between bouts does not end a run: it waits for you.`,
                'The starter offers, the card and every later offer are drawn from the run’s own seed, and a bout is sealed when it starts, so reloading shows the same Pokémon and replays the same bout rather than undoing it.',
            ], difference: 'Your own team stays at home. The army is the run’s alone: it levels with the card rather than by experience, never evolves (except through a Link Cable), and nothing in it ever joins your roster.',
            ...(COLOSSEUM.playerOpen ? {} : { note: 'The arena has not opened to players yet: its gate stays shut while its looks and numbers are finished. The entry fee and the prizes on this page are still being tuned.' }) },
            { title: 'The card', paragraphs: [
                'Every bout is matched head for head: the opponent fields as many Pokémon as your army may. Your whole army fights at the bout’s level, and the opponent at a level set against it: a little below yours in the opener, above it later on. Your army is Red, on the left.',
                `You see one opponent at a time, on the screen before its bout, and no species is ever on both sides of a bout. The bout plays itself out: a side wins when the other has nobody standing. A bout still going after ${COLOSSEUM_TURN_LIMIT} turns goes to the side with the larger share of its HP left, and is a draw only if those are level.`,
            ], table: COLOSSEUM_CARD_TABLE },
            { title: 'Building your army', paragraphs: [
                'After every bout, the Final aside, you take one more Pokémon. The pick is not optional, and the screen shows your army and the next opponent beside the offers.',
                `After a win, you may take one of the species you just beat (unless the card fields it again later), or one of ${COLOSSEUM.recruitOffers} offers. After a loss or a draw, one of the ${COLOSSEUM.recruitOffers} offers. A foe that fought in a shiny coat joins in it, and a Mega Evolution joins as its plain form.`,
                `The offers grow with the card: small Pokémon at first, middle-sized ones from ${colosseumBoutName(COLOSSEUM.recruitTierFrom.mid).toLowerCase()}, and the giants from ${colosseumBoutName(COLOSSEUM.recruitTierFrom.giants).toLowerCase()}. You never get a second of a species, and there is no legendary on offer.`,
                'Every fighter starts each bout at full HP with no conditions, the ones that fainted included. Moves are set for each species and bout: you do not choose them.',
            ] },
            { title: 'Placing your army', paragraphs: [
                `On the screen before a bout, To the sand takes you to the placement menu. Your fighters may stand in the lit area: your front line and the ${COLOSSEUM.formationDepth - 1} lines behind it, with ${COLOSSEUM.frontGap} tiles between the two front lines. Start the bout seals where they stand.`,
                'Move fighters puts a cursor on the sand. Keyboard: the arrow keys move it, Enter picks a fighter up or puts it down, and Escape returns to the menu. Pad: the d-pad, A and B do the same. Pointer or touch: click or tap a fighter, then the tile to move it to. Reset to default puts everyone back.',
                'Placement is yours to play with: a ranged side kept out of reach and a sturdy one up front can turn a close bout.',
            ] },
            { title: 'Watching a bout, and taking control', paragraphs: [
                `A bout plays at 1×, 2× or 3× (3× to begin with); the speed buttons sit on the scoreboard. ${colosseumBinding(INPUT_ACTIONS.COLOSSEUM_PAUSE)}, the Pause button, or Escape with nothing else open pauses it, and the log, the kit and control still work while it waits. ${colosseumBinding(INPUT_ACTIONS.COLOSSEUM_KIT)} opens your kit and ${colosseumBinding(INPUT_ACTIONS.COLOSSEUM_LOG)} the battle log; ${colosseumBinding(INPUT_ACTIONS.COLOSSEUM_VIEW_3D)} switches to the 3D view where the device can draw it. The top bar’s How to play button opens this page.`,
                `The hop-in bell: in some bouts (see the card above) a bell rings between turn ${COLOSSEUM.hopInBellTurns[0]} and turn ${COLOSSEUM.hopInBellTurns[1]}, and from then on you may take control of one of your fighters. You get ${COLOSSEUM.hopInPerRun} hop-ins a run, and one is spent the first time you take control in a bout. ${colosseumBinding(INPUT_ACTIONS.COLOSSEUM_CONTROL)} or the Take control button asks for it at the next turn.`,
                `The bout then waits on each of that fighter’s turns for your order. Pick a fighter from the numbered cards (the same numbers stand over them on the sand), then a move, then a foe: in range it strikes, out of range it steps toward it. Or aim the move: hold ${listOr(FACE_IN_PLACE_KEYS)} (pad: Y) and press a direction to turn, and use it facing that way. Wait, Switch fighter and Hand back are always there; B, Escape or ${colosseumBinding(INPUT_ACTIONS.COLOSSEUM_CONTROL)} again hands the fighter back to the AI.`,
                'Every order is saved before its turn plays, so a reload replays it rather than letting you try again.',
            ] },
            { title: 'Kit pieces', paragraphs: [
                `Your kit holds ${COLOSSEUM.kitSlots} pieces, and every piece works on your whole army in every bout of the run. A full kit swaps a piece out for a new one.`,
                `Spoils: after every bout you win, the Final aside, you may take one of ${COLOSSEUM.spoilsPieces} kit pieces or a pouch of seeds or orbs, free, or pass. A Spoils piece comes up ${rarityWeights(COLOSSEUM.pieceRarityWeights)} of the time.`,
                `Kecleon’s stall opens before ${colosseumBoutList(COLOSSEUM.armyStallBefore)}, with ${COLOSSEUM.stallPieces} pieces and ${COLOSSEUM.stallTokens} stacks of seeds and orbs, paid from the purse: ${commas(COLOSSEUM.stallPrices.common)} P common, ${commas(COLOSSEUM.stallPrices.uncommon)} P uncommon, ${commas(COLOSSEUM.stallPrices.rare)} P rare. Legendary pieces come only from the Spoils.`,
                `However many pieces stack up, one stat’s total from the kit stops at +${COLOSSEUM.kitStatCapPct}%, and healing at ${COLOSSEUM.kitRegenCapPct}% a turn.`,
            ], table: COLOSSEUM_KIT_TABLE,
            note: `Call for Backup and the Rescue Team add fighters only up to ${COLOSSEUM.teamCap} a side, so a full army gains nothing from them.` },
            { title: 'Seeds and orbs', paragraphs: [
                `The pouch holds ${COLOSSEUM.pouchSlots} stacks, each of one kind; another of a kind you hold adds to its stack, and a new kind in a full pouch replaces a stack. They come from the Spoils (a pouch of ${COLOSSEUM.pouchCount}) and the stall, never from your bag, and they are gone when the run ends.`,
                `Use one at the bell (Use an item at the bell, in the placement menu) or between turns: ${colosseumBinding(INPUT_ACTIONS.COLOSSEUM_ITEM)} or the top bar’s Items button asks for the item panel at the next turn, and pressing it again before then calls it off. Pick a seed or orb, then where it goes: a seed is aimed at one fighter, an orb by the fighter its square centers on, and each card says how many the square would reach.`,
                `At most ${COLOSSEUM.itemsPerBout} a bout, and one a turn. A use is saved before its turn plays. The opponent uses none.`,
            ], table: COLOSSEUM_TOKEN_TABLE },
            { title: 'Prizes, the Final bet and the daily limit', paragraphs: [
                `Prizes for bouts 1 to ${FINAL_BOUT}: ${listAnd(COLOSSEUM.prizes.slice(0, FINAL_BOUT).map(p => `${commas(p)} P`))}, and ${commas(COLOSSEUM.finalPrize)} P for winning the Final. They climb, so the later bouts are worth the most. The ${commas(COLOSSEUM.entryFee)} P fee is spent either way, so ${COLOSSEUM_BREAK_EVEN === null ? 'only the Final’s prize puts a run ahead' : `a run is ahead only once it has won ${COLOSSEUM_BREAK_EVEN === 1 ? 'a bout' : `${COLOSSEUM_BREAK_EVEN} bouts`}`}.`,
                'The Final bet is the one bet in the arena. On the Final’s placement menu, with something in the purse, you may stake the whole purse, double or nothing. Win, and the purse pays twice over plus the Final’s prize; lose, and the purse is gone whatever your hearts; a draw gives it back. Once the Final starts, the bet cannot be taken back.',
                `So the most one run can pay is ${commas(COLOSSEUM_RUN_CEILING)} P: every bout won and the bet taken and won.`,
                `Marowak lets you win ${commas(COLOSSEUM.dailyNetWinCap)} Poké a game day, net of entry fees. Once you reach it the gate closes until the next game day; a run already going still finishes.`,
            ], table: COLOSSEUM_END_TABLE },
        ],
    },
    {
        id: 'pastimes', title: 'The Play Yard & other pastimes',
        summary: 'Games that pay tickets rather than experience. Nothing here can set your progress back.',
        sources: [
            'src/app/shared/lib/minigames/yard-games.ts',
            'src/app/shared/lib/minigames/casino.ts',
            'src/app/features/town/services/casino.service.ts',
            'src/app/shared/lib/minigames/rock-paper-scissors.ts',
            'src/app/features/town/config/yard-prizes.ts',
            'src/app/features/town/services/yard-prize.service.ts',
            'src/app/features/multiplayer/services/table-session.service.ts',
            'src/app/features/rhythm/scenes/club.scene.ts',
        ],
        topics: [
            { title: 'Tables in the Play Yard', bullets: [
                'Three games are built: chess, Gummi Drop and Concentration. Each is a table you sit at, against another player or against an NPC with a personality of its own.',
                'A table runs the same way whether the opponent is a person or an NPC: the game itself is a deterministic set of rules, and the moves are what travel.',
                `Wins pay tickets, draws pay fewer, and there is a daily ceiling — ${BALANCE.yardTicketsPerWin} per win up to ${BALANCE.yardTicketCapPerDay} a day. Tickets buy prizes at the yard rather than anything that affects a dungeon.`,
                'Munchlax keeps a prize wall on the second tab of the yard table: tables for your home and Quick Chat phrases, each taken off the wall once. A table arrives in your bag, or your storeroom, to place with the home editor; if both are full it is owed to you and offered again. A phrase is on your Quick Chat menu straight away. The titles on the wall are not on sale yet.',
                'A table placed at home can be played: choose Play at it and the yard’s table lobby opens on that game — against the townsfolk, or with whoever is standing in your house, visitors included. Furniture never has stats.',
            ] },
            { title: 'Other things to do', bullets: [
                'Munchlax plays rock-paper-scissors. One scored game a day; practice as much as you like. His bias for the day is fixed and identical for everybody, so his tell is honest.',
                'The casino runs a coin toss and a hand of blackjack against the house, and a dig you may take once a day.',
                'Bellossom keeps the Stadium on the Guild Grounds — a rave with a rhythm game in it. Dance alone, or open a lobby and dance the same song in time with whoever joins; everyone on the floor sees everyone else move, in whatever they happen to be wearing. On a phone there is a Leave control, and the pad\'s START does the same.',
                `Sparring at the dojo caps the level and nothing else. Money staked on a spar is held in a pool for ${Math.round(BALANCE.casino.sparPoolLifetimeMs / 60000)} minutes and settled when the bout ends.`,
            ] },
        ],
    },
    {
        id: 'cafe', title: 'Spinda’s Café',
        summary: 'A cooking game on the Guild Grounds: run Spinda’s kitchen for a ten-day run, on your own or with your party.',
        sources: [
            'docs/design/45-restaurant.md',
            'src/app/shared/config/balance.config.ts',
            'src/app/features/restaurant/lib/kitchen/kitchen-machine.ts',
            'src/app/features/restaurant/lib/kitchen/kitchen-work.ts',
            'src/app/features/restaurant/lib/kitchen/kitchen-run.ts',
            'src/app/features/restaurant/scenes/restaurant.scene.ts',
            'src/app/features/restaurant/services/restaurant-session.service.ts',
        ],
        topics: [
            { title: 'The kitchen', paragraphs: [
                `The café’s double door on the Guild Grounds leads into one kitchen, drawn in 2D like the rest of the town. Cook on your own or with up to ${CAFE.maxChefs} chefs from your party; anyone else in the party can watch.`,
                `A run is ${CAFE.run.days} days. A day is lost once ${lostLimit(1)} customers have walked out when you cook alone, one more for each extra chef (${lostLimit(CAFE.maxChefs)} with ${CAFE.maxChefs}). With relaxed patience nobody walks out, so no day is lost.`,
                'There is one café. An experimental 3D door stood beside the main one for a while; it was taken out in October 2026, and the timings on this page are tuned for the 2D kitchen.',
            ] },
            { title: 'Timing', bullets: [
                `Chopping is counted in strokes, one every ${CAFE.strokeSeconds} seconds. Holding the work button chops at exactly that rate. Strokes in a steady rhythm, each gap within ${cafeGrooveMs()} ms of the one before, count as ${CAFE.grooveQuarters / 4} strokes.`,
                `A finished pot waits ${CAFE.potDoneWindowSeconds} seconds on the stove before it burns, and a pan ${CAFE.panDoneWindowSeconds}. The warning starts when ${Math.round((1 - CAFE.doneWarnFraction) * 100)}% of that time is left.`,
                `At normal patience, customers wait ${CAFE.patience.queue} seconds in the queue, ${CAFE.patience.order} to order and ${CAFE.patience.food} for their food, plus ${CAFE.patience.foodPerTier} for each step up in the dish they ordered.`,
            ] },
            { title: 'Assists', paragraphs: [
                `The lobby sets three assists for the whole kitchen: customer patience (${cafeAssistList(CAFE.assist.patience, 'relaxed, where nobody walks out')}), kitchen speed (${cafeAssistList(CAFE.assist.speed)}) and burn grace (${cafeAssistList(CAFE.assist.burn, 'off')}). The star thresholds rise with the assists, so a three-star record means the same under any setting.`,
            ] },
            { title: 'Playing together', paragraphs: [
                'Every chef sees the same kitchen. The host keeps the clock and every player applies the same moves in the same order. If the host leaves, the next player carries on with the same run.',
                `A chef who drops out is held for ${CAFE.leaveGraceMs / 1000} seconds. After that, whatever they were carrying is put down on a counter.`,
            ] },
        ],
    },
    {
        id: 'trading-rescues', title: 'Trading & the Trade Post',
        summary: 'Hand items to a friend in your party, or buy and sell through Pelipper’s Post — two different things with two different rules.',
        sources: [
            'src/app/shared/lib/items/item-trade.ts',
            'src/app/features/multiplayer/lib/trade/trade-machine.ts',
            'src/app/features/multiplayer/services/trade-session.service.ts',
            'src/app/features/multiplayer/services/trade-ledger.service.ts',
            'src/app/features/multiplayer/services/activity-busy.ts',
            'src/app/features/town/services/market.service.ts',
            'src/app/features/dungeon/services/rescue.service.ts',
            'src/app/shared/config/item-registry.ts',
        ],
        topics: [
            { title: 'Trading with someone in your party', paragraphs: [
                `Anyone in your party can trade with you, wherever the two of you are standing. Open Play Together — Chimecho in the square, or Play Together… in the chat panel — and press Trade beside their name. They are asked whether they want to look, and a request nobody answers closes itself after ${BALANCE.trade.askTimeoutMs / 1000} seconds.`,
                `You each put items from your own bag on one table, up to ${BALANCE.trade.maxRows} different items each, and press Ready. Changing either side clears both Readys, so nothing can be swapped at the last moment. A gift is fine too: only one of you has to put anything down.`,
                `What can change hands: ${listAnd(TRADE_YES)}. What cannot: ${TRADE_NEVER.join(', ')}, Poké, Pokémon, and any copy a Sticky Trap has glued shut.`,
                'You cannot start a trade in the middle of something else: in a dungeon, during a spar, at a Play Yard table, on a café shift or in a cutscene. The button tells you why.',
                `Once you are both Ready the items move exactly once, never twice and never zero times. If one of you drops or reloads part-way, the hand-over finishes the next time you are both in a party, or the items go back to the bag they came from. Play Together lists any hand-over still waiting, and after ${BALANCE.trade.reclaimAfterDays} days you may take your side back — at the risk that your partner had already received it.`,
            ], note: 'A trade is settled between your two games, not by a server. Players in Zosma who are not in a party cannot trade at all: invite them into one first.' },
            { title: 'Pelipper’s Trade Post', paragraphs: [
                'The Post at the Landing has five tabs: Market, Sell, Vault, Imports and Parcels. It handles listings, purchases, parcels to a named player, Kecleon’s import stock and withdrawals from your Vault. It needs you to be signed in and online; without that it shows a read-only page, which is not proof that a trade can complete.',
                'Only goods in your Vault trade here — starters, partners, raid prizes and what you bought at the Post. Nothing in your bag, storage or roster can be listed, and there is no deposit button that turns them into Vault goods.',
                'Withdrawing moves a good out of the Vault into your save for good: an item to your bag (or storage when the bag is full), a Pokémon to the Register, Poké to Persian’s bank. Nothing goes back the other way.',
                `How many listings you may keep open at once is a rank perk, from ${stallSlotsForTier(RANK_TIERS[0].tier)} stalls at ${RANK_TIERS[0].name} to ${stallSlotsForTier(RANK_TIERS[RANK_TIERS.length - 1].tier)} at ${RANK_TIERS[RANK_TIERS.length - 1].name}. Crafting materials, tools, crafted-only furniture, Mega stones and evolution items are never on the Post at all.`,
            ], difference: 'The Post and a party trade follow different rules on purpose. The Post deals with every player in the world, so it only handles goods the server itself made and holds: your save lives on your own machine, and anything in it could in principle be edited. A party trade is between friends playing together, so it lets bag items change hands.' },
        ],
    },
    {
        id: 'gaps', title: 'Remaining gaps & differences',
        summary: 'Unfinished mechanics, built features awaiting authored content, and deliberate differences from the original games.',
        sources: [
            'docs/design/30-pmd-feature-gaps.md',
            'src/app/features/dungeon/lib/turn-system/move-support.ts',
            'src/app/shared/lib/pokemon-data/pmd-ability-effects.ts',
            'src/app/features/dungeon/lib/turn-system/iq-skills.ts',
            'src/app/features/dungeon/lib/turn-system/status-engine.ts',
            'src/app/shared/config/type-particle-fallback.ts',
        ],
        topics: [
            { title: 'In a dungeon', bullets: [
                `${MOVE_SUPPORT.total - MOVE_SUPPORT.implemented} moves are withheld rather than performed. They are listed by reason in the moves section.`,
                `${UNMODELLED_STATUSES.length} status conditions from the original games have no equivalent state here.`,
                `${ABILITY_COUNTS.declined} abilities do nothing on purpose — three want a Pokémon’s live typing or ability to change what a hit is worth, one wants to spawn a Pokémon mid-attack, and three are described as useless by the original game itself. The abilities section names each and why.${ABILITY_COUNTS.inert > 0 ? ` A further ${ABILITY_COUNTS.inert} are described and simply not built yet.` : ''}`,
                IQ_COUNTS.inert === 0
                    ? `Every IQ skill does something, but ${IQ_COUNTS.adapted} work as the closest version this game can build rather than the original rule. The IQ section says how each one works here.`
                    : `${IQ_COUNTS.inert} IQ skills unlock without an effect.`,
                'No item or skill reveals an unmet trap on the minimap. Traps you have already found are marked, and stay marked for the floor; the trap-spotting glasses of the original games are not in this one, and the X-Ray pair shows items and Pokémon only.',
                'The Mystery Part and Secret Slab that the original games hide behind their own sealed doors are not in the game — a sealed chamber here holds a deposit box instead.',
                'Darkness is built but not switched on anywhere. Dark floors, the Luminous Orb lifting them and the map only remembering what you saw all work; no dungeon is set dark yet, so in practice every floor is lit.',
                `Move linking arranges adjacent slots only, the way the original games draw it, and caps a chain at ${BALANCE.maxLinkedMoves} moves rather than a full moveset. Each link made in a dungeon spends a Link Box, an item the original games have too.`,
                'Some moves use a stand-in effect chosen by their type when their own effect art is unavailable. This is a visual approximation rather than the original move animation.',
                'The dungeon log is written in English, Spanish and Japanese, but the names inside every line — a Pokémon, a move, an item, a trap — stay English whatever the sentence around them is in, and so does a line added since the last translation pass until it is translated.',
            ] },
            { title: 'Around the game', bullets: [
                `Dungeon unlocking is a web now — ${REGIONS.length} regions, ${THREADS.length} lateral routes, and gates on the same declarative predicate the town places use. What has not moved with it is difficulty: a dungeon's level and its floor count are still computed from its number in the list, so a region's tier band is a label rather than a promise, and the back half is still long.`,
                'The story anchors above Act 1 are declared and inert. Where a door is meant to open because of an Act 2 or Act 3 beat, it currently opens on the clears or the rank that beat would have followed; the beat is already written into the table and takes over when the act is.',
                'Boss revisits award their normal consumable drops, except a Reviver Seed: a boss can drop one only the first time it is beaten. The separate gang-token progression system is not built, so no route asks for a token. Keys are different — they open a sealed staircase inside a dungeon, not a door in the travel web.',
                `The weekly raid does not scale to your team's level. Enemies start at level ${RAID_DUNGEON_LEVEL} and grow stronger across its ${RAID_FLOORS} floors; the boss is level ${raidBossLevel()}. It is offered from your first clear, so an under-leveled team can enter a fight that is too hard for it. The difficulty stays fixed when a veteran joins.`,
                ...(RANK_BADGE_GLYPH.length ? [`${RANK_BADGE_GLYPH.length} rank badges have no art yet: ${listAnd(RANK_BADGE_GLYPH)} still show an emoji. Every tier is announced by name wherever its badge is drawn, so a screen reader is not left guessing either way.`] : []),
                'Wonder Mail does not exist as such. Rescue codes do — they are this game\'s own format, and the original games\' passwords cannot be typed into it.',
                ...(UNUSED_TOOLS.length ? [`${UNUSED_TOOLS.length} crafting tools exist as items, but no recipe needs them yet (${listAnd(UNUSED_TOOLS)}).`] : []),
                'Materials come only from a clear\'s haul, the Workshop shelf and the pond. Cutting trees, digging in the garden and breaking furniture down for parts are not in the game.',
            ], note: 'The counts read game registries and the curated support inventories used elsewhere in this guide. The explanations are maintained by hand. A deliberate difference, such as the move-link limit or an omitted original-game item, is not a promise of a future feature.' },
        ],
    },
    {
        id: 'credits', title: 'Credits & asset sources',
        summary: 'PMD Online is an unofficial fan project built on the work of many artists, researchers, and open-source contributors.',
        sources: ['docs/asset-attribution.md', 'public/asset-attribution/spritecollab.json', 'public/asset-attribution/spritecollab-bytes.json', 'public/asset-attribution/audio.json', 'public/asset-attribution/manual.json', 'docs/asset-pipeline.md', 'docs/asset-cdn.md', 'docs/faq/README.md', 'THIRD_PARTY_NOTICES.md', 'package.json', 'src/styles.scss', 'public/fonts/PixelOperator.ttf', 'src/app/features/dungeon/scenes/boss-cutscene.ts'],
        topics: [
            { title: 'Pokémon and the original games', paragraphs: [
                'Pokémon and the original Pokémon Mystery Dungeon characters, designs, art and audio belong to their respective creators and rights holders, including Nintendo, Creatures, GAME FREAK, The Pokémon Company, and Chunsoft / Spike Chunsoft. This fan game is not an official Pokémon release or an endorsement by those companies.',
                'Original-game assets and community-made additions are different kinds of work. A fan repository or an open-source engine does not make every asset original to PMD Online or place all artwork under the engine’s code license.',
            ] },
            { title: 'Sprites and portraits: PMDCollab / SpriteCollab', paragraphs: [
                'The game’s Pokémon sprites and portraits come through SpriteCollab, maintained by the PMDCollab community. The collection includes original Chunsoft material as well as fan-created sprites, portraits, additional emotions, forms and recolors.',
                'Credit belongs to the individual artists for each sprite and portrait. The upstream viewer and credit records identify those contributors; do not attribute the entire collection to one artist. SpriteCollab’s fan contributions have an attribution and noncommercial use policy; consult its own license and asset records for reuse.',
            ], links: [
                { label: 'SpriteCollab asset viewer and artist credits', href: 'https://sprites.pmdcollab.org/' },
                { label: 'SpriteCollab contributor names', href: 'https://github.com/PMDCollab/SpriteCollab/blob/master/credit_names.txt' },
                { label: 'SpriteCollab attribution and license', href: 'https://github.com/PMDCollab/SpriteCollab/blob/master/LICENSE.md' },
                { label: 'Download the captured sprite and portrait artist inventory (JSON)', href: '/asset-attribution/spritecollab.json' },
                { label: 'Download the byte check of the served sprites against both source commits (JSON)', href: '/asset-attribution/spritecollab-bytes.json' },
            ], note: 'The inventory records artists for each CDN-listed variant from two pinned SpriteCollab snapshots. The pipeline notes and CDN provenance stamp disagree about the shipped source commit, so both candidate credit records are retained. A byte check on 2026-10-13 compared all 214,797 served sprite and portrait files with both: every one is identical to its file at one of the two, and Settings → Credits names the artists of the one each variant actually matches. Today’s upstream credits may differ again.' },
            { title: 'World art and effects: PMDO', paragraphs: [
                'The asset pipeline takes dungeon tiles, particles, item images, backgrounds, icons, objects and beam effects from PMDODump’s RawAsset collection. PMD: Origins and its content-generation tools are developed by Audino (audinowho) and contributors.',
                'PMDO’s collection is an upstream source, not a claim that Audino personally drew every asset. It includes material with its own provenance; original PMD art and fan additions must retain their respective credits.',
                'PMD Online converts these sources into Phaser atlases and serves them through assets.tahatime.com on Cloudflare R2. Hosting and conversion do not transfer authorship.',
            ], links: [{ label: 'Audino and contributors — PMD: Origins / PMDODump', href: 'https://github.com/audinowho/PMDODump' }],
            note: 'The source collection does not establish every world-art contributor. The manual inventory records individual attribution gaps for UI images, title art and converted district paintings; “manually managed” does not establish who drew them. The title paintings are Rescue Team DX’s own main-menu artwork, and the town square painting is Red Rescue Team’s Pokémon Square as ripped by Mario’s fan for The Spriters Resource.' },
            { title: 'Audio and manually managed assets', paragraphs: [
                'The downloadable soundtrack inventory preserves artist, composer and encoder credits embedded in the shipped MP3 files, where present. These tags may describe the whole album; they do not prove who composed a particular track. Missing roles remain listed separately.',
                'The manual inventory records the quiz and Stadium music, UI art, title and district paintings and sound effects by CDN path. Original artists, sound designers, rippers and editors still need source records where no individual credit is established. An empty contributor list means unknown, not uncredited public-domain work.',
            ], table: {
                caption: 'Credits embedded in the served audio files (album-level metadata)',
                headings: ['Recording group', 'Credited names', 'Role recorded in the file'],
                rows: [
                    ['Blue Rescue Team', 'Arata Iiyoshi; Atsuhiro Ishizuna', 'Composer / artist'],
                    ['Explorers of Sky', 'Arata Iiyoshi; Hideki Sakamoto; Keisuke Ito; Ken-ichi Saito; Yoshihiro Maeda', 'Composer / artist'],
                    ['Rescue Team DX', 'Keisuke Ito; Arata Iiyoshi; Atsuhiro Ishizuna', 'Composer / artist'],
                    ['Explorers of Sky MP3s', 'Rat +_+', 'Encoder'],
                    ['Quiz theme', 'Arata Iiyoshi; Rat +_+', 'Artist; encoder (Vorbis comments)'],
                ],
            }, links: [
                { label: 'Download soundtrack credits and missing roles (JSON)', href: '/asset-attribution/audio.json' },
                { label: 'Download UI, feature art and sound-effect attribution gaps (JSON)', href: '/asset-attribution/manual.json' },
                { label: 'Captured CDN source versions (JSON)', href: '/asset-attribution/versions.lock.json' },
                { label: 'Captured manifest fingerprints (JSON)', href: '/asset-attribution/evidence.json' },
            ], note: 'This is an inventory of public manifests and runtime references, not a complete bucket listing. It captures tags from 321 of the 322 soundtrack files and jingles in the sound manifest; the Stadium’s song carries none, and is “Stadium Rave A”, an APM Music library cue, by its recording. Battle sound effects are dynamically named and remain a prefix-level inventory gap. The asset owner’s upload and acquisition records are needed to resolve the remaining credits.' },
            { title: 'Generated art', paragraphs: [
                'Some of the game’s art was made for it with AI image generators, and is credited as such rather than passed off as hand-drawn. PixelLab made the furniture collections, the crafting stations, the starter tents, the 3D home turnarounds, the wardrobe accessories, the rank badges and the material, tool, mega stone, evolution item, TM and café dish icons — 419 pieces, many styled from PMDO’s own objects. PixelLab’s terms leave the output with its maker and ask for no credit; it is credited anyway.',
                'Spinda’s Café furniture, kitchen stations and stove came from an image generator recorded only as “imagegen”, and the café’s painted facade was generated by the project’s operator with a tool that was not recorded. No generated 3D model is in the game.',
            ], links: [
                { label: 'PixelLab — AI pixel-art generator', href: 'https://pixellab.ai' },
                { label: 'PixelLab terms of service', href: 'https://pixellab.ai/termsofservice' },
            ], note: 'THIRD_PARTY_NOTICES.md lists every group with its piece count; docs/asset-attribution.md records where each one’s tool is written down.' },
            { title: 'The game font', paragraphs: [
                'The game’s lettering is the “Pokemon Mystery Dungeon” font by cheezonpeaz41, made with FontStruct and licensed under Creative Commons Attribution-ShareAlike 3.0. Its license and readme ship beside it, unmodified.',
                'Characters it does not draw, such as quotation marks, percent signs and accented letters, come from Pixel Operator by Jayvee Enaguas (HarvettFox96), version 2018.10.04-1, dedicated to the public domain under CC0 1.0 Universal. The wiki uses your system font for longer reading.',
            ], links: [
                { label: 'Pokemon Mystery Dungeon font — FontStruct page', href: 'https://fontstruct.com/fontstructions/show/524357' },
                { label: 'CC BY-SA 3.0 license', href: 'https://creativecommons.org/licenses/by-sa/3.0/' },
                { label: 'Pixel Operator — original font release', href: 'https://www.dafont.com/pixel-operator.font' },
            ] },
            { title: 'The Bidoof boss cutscene', paragraphs: [
                'The guardian confrontation you first meet as the Bidoof boss of Tiny Woods — the accusation, the hero refusing to fight, the sudden change of heart and the life savings pressed on you afterwards — follows the beats of a fan video. Our lines are written for this game and live under the story.guardian.* keys, but the scene they are playing belongs to its author.',
            ], links: [{ label: 'Bidoof boss cutscene — dialogue inspired by “Pokemon Mystery Dungeon Bosses in a Nutshell” by PMD Gang', href: 'https://www.youtube.com/watch?v=5u6M-d2MBjM' }] },
            { title: 'Tools, libraries and research', bullets: [
                'Phaser — Richard Davey, Phaser Studio, and contributors; the 2D game engine.',
                'Tiled — Thorbjørn Lindeijer and contributors; the map editor whose JSON maps the game loads.',
                'Angular — the Angular team at Google and contributors; the application and UI framework.',
                'Trystero — Dan Motzenbecker and contributors; peer-to-peer multiplayer connections.',
                'Pokémon Showdown / Smogon contributors — @smogon/calc provides the base damage engine. The @pkmn/data and @pkmn/dex projects provide species, move, ability and type data.',
                'RxDB, RxJS, NgRx, ngx-translate, TypeScript and their contributors — storage, reactive state, translation and application tooling.',
                'Explorers of Sky reference guides on GameFAQs — Stargleam (Recruitment Guide), FatRatKnight / Leeland Eric Kirwan (IQ Skills FAQ, Evolution FAQ), jamescom1 (Move List), OgreGunner / Sean Snyder (Dungeon Pokemon FAQ, Dungeon FAQ, SOS Mail FAQ), ZappedAmpharos (Level Up Stats FAQ), sonictrainer (Wondermail S FAQ), and the learnset compilation built on Altissimo’s datamined movepools. Our data generators read numbers and tables from them; the guides themselves are not copied into the game, and our runtime rules can differ from them.',
                'EpicYoshiMaster — dungeon-mystery, the Explorers of Sky floor generator our dungeon layouts are built on (GPL-3.0), itself built on the pmdsky-debug and SkyTemple reverse-engineering projects and End45’s map generation notes.',
            ], links: [
                { label: 'Phaser', href: 'https://github.com/phaserjs/phaser' },
                { label: 'Tiled', href: 'https://github.com/mapeditor/tiled' },
                { label: 'Angular', href: 'https://github.com/angular/angular' },
                { label: 'Trystero', href: 'https://github.com/dmotz/trystero' },
                { label: 'Smogon damage calculator', href: 'https://github.com/smogon/damage-calc' },
                { label: 'Pokémon data libraries', href: 'https://github.com/pkmn/ps' },
                { label: 'dungeon-mystery', href: 'https://github.com/EpicYoshiMaster/dungeon-mystery' },
                { label: 'Explorers of Sky guides on GameFAQs', href: 'https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs' },
            ] },
        ],
    },
];

/** Exported for the spec: the curated lists it fences against the registries. */
export const WIKI_CURATED = {
    trapEffects: TRAP_EFFECTS,
    abilityHandledElsewhere: ABILITY_HANDLED_ELSEWHERE,
    townFeatureNames: TOWN_FEATURE_NAMES,
    iqSkillsInert: IQ_SKILLS_INERT,
    iqSkillsAlreadyCovered: IQ_SKILLS_ALREADY_COVERED,
    iqSkillsAdapted: IQ_SKILLS_ADAPTED,
    unmodelledStatuses: UNMODELLED_STATUSES,
    blockedReasonOrder: BLOCKED_REASON_ORDER,
};
