import { DANGER_RANGE_TILES } from '../multiplayer/lib/floor-state';
import type { TypeName } from '@pkmn/data';
import {
    REGISTRATION_CONFIG, BOARD_REWARD_TUNING, DAILY_JOBS_MAX, MARKET_CONFIG, MIN_BOARD_TARGET_FLOOR, RAID_FLOORS, RAID_SCHEDULE, RESCUE_SHORTCUTS, WARES_CONFIG, WORLD_CAPACITY_DEFAULT,
    RESCUE_THANKS_POKE_CAP, TREASURE_HUNT_BOX_ID, WORLD_RECENT_CHAT_MAX, WORLD_RECENT_CHAT_MAX_AGE_MS, boardMaxTargetFloor, isVaultEligible, parcelPokeFeeFor, rescueShortcutChance, rollBoardReward, stallSlotsForTier, type BoardDifficulty,
} from '@singularity/pmd-contracts';
import { bagLimitFor } from '../../shared/config/bag-limits.config';
import { BALANCE, BOARD } from '../../shared/config/balance.config';
import { MAX_PARTY_SLOT } from '../../core/services/save/party-slots';
import {
    CRAFT_STATIONS, CRAFT_TABLE_UPGRADES, craftLevelOf, upgradeLevelOf, offeredCraftRecipes, type CraftRecipeDef, type CraftStationId,
} from '../../shared/config/craft-recipes.config';
import { DUNGEON_REGISTRY, MAX_DUNGEON_FLOORS, dungeonLevel } from '../../shared/config/dungeon-registry';
import { FLOWER_SPECIES_DEFS, type FlowerStage } from '../../shared/config/flower-genetics';
import { CROPS } from '../../shared/config/crops.config';
import { stageFraction } from '../../shared/lib/garden/garden-growth';
import { scrollRecipesFor } from '../../shared/lib/material-haul/material-haul';
import { getFurniturePiece } from '../../shared/config/furniture-registry';
import { EVOLUTION_STALL_DUNGEONS } from '../../shared/config/shops/evolution-stall.config';
import { HOME_TIERS } from '../../shared/config/home.config';
import { CAMPS } from '../../shared/config/terrain-registry';
import type { ItemCategoryId, ItemDef, MinimapReveal } from '../../shared/config/item-registry';
import { GUMMI_DUNGEON_BELLY, ITEM_REGISTRY, gummiDungeonBelly, REVEAL_WORDS, WATERING_CAN_ID, describeItem, getItemDef, isHeldBackItem, isLookalike, lookalikeLooksLike } from '../../shared/config/item-registry';
import { RANK_TIERS, RP_AWARDS, type RankTier } from '../../shared/config/rank.config';
import { firstClearRp } from '../../shared/lib/rank/rank-engine';
import { PIT_BOSS_INTERVAL, PIT_ENTRY_LEVEL, PIT_NAME } from '../../shared/config/pit-config';
import { RESCUE_CODE_LENGTH } from '../dungeon/lib/rescue-code/rescue-code';
import { RESCUE_REWARD_ITEMS, rescueRewardRp } from '../dungeon/lib/rescue-reward/rescue-reward';
import { SHARE_CODE_LENGTH } from '../../shared/lib/net/share-code';
import { STORY_QUESTS, getStoryQuest } from '../story/config/story-quests';
import { JIRACHI_WEEK_LENGTH } from '../story/lib/jirachi-week';
import { TRAP_DEFS, TrapType, trapDisplayName, type TrapBand } from '../../shared/config/trap-table';
import { enemySpringsTrap, trapUseLimit } from '../../shared/config/trap-rules';
import { TOWN_FEATURES, type TownFeatureId } from '../../shared/config/town/town-features';
import { STATUS_META, wonderTileCureLists } from '../dungeon/lib/turn-system/status-engine';
import { isMoveImplemented } from '../dungeon/lib/turn-system/move-support';
import { RECRUIT_KNOCKOUTS, bossRecruitChance, recruitLevelBand, type RecruitKnockout } from '../dungeon/lib/progression/recruitment';
import { PMD_RECRUIT_DATA } from '../dungeon/lib/progression/pmd-recruit-data.generated';
import { evolutionTargets } from '../dungeon/lib/progression/evolution';
import { FAST_FRIEND_RECRUIT_BONUS } from '../dungeon/lib/turn-system/iq-skills';
import { NATURAL_REGEN } from '../dungeon/lib/turn-system/natural-regen';
import { bellyDrainScale, linkedChainBellyCost } from '../dungeon/lib/turn-system/max-belly';
import { buildsMonsterHouses } from '../dungeon/lib/dungeon-generator/floor-generation-profile';
import { PMD_ABILITY_EFFECTS } from '../../shared/lib/pokemon-data/pmd-ability-effects';
import type { PMDAbilityEffect } from '../../shared/lib/pokemon-data/pmd-ability-effects';
import { ownStat } from '../../shared/lib/permanent-boosts/boost-limits';
import { FUSIONS } from '../../shared/lib/pokemon-data/fusions';
import { HELD_FORMES, type HeldFormeRow } from '../../shared/lib/pokemon-data/held-formes';
import { bossMegaFormes, megaFormes, primalFormes } from '../../shared/lib/pokemon-data/pmd-mega';
import { lastIqSkillsOn, listedIqSkills } from '../../shared/lib/pokemon-data/pmd-iq';
import { MAX_IQ } from '../../shared/lib/pokemon-data/pmd-gummi';
import { MAX_LEVEL, MAX_MOVES } from '../../shared/types/pokemon';
import { mainSeriesExp } from '../../shared/lib/xp-engine/xp-engine';
import { pmdGenerations } from '../../shared/lib/pokemon-data/pmd-generations';
import { MOVE_RANGE_TILES } from '../../shared/lib/pokemon-data/move-range-tiles';
import { eosAbilities } from '../../shared/lib/pokemon-data/pmd-species-adapter';
import { PMD_MOVE_OVERRIDES, PMD_VARIABLE_DAMAGE } from '../../shared/lib/pokemon-data/pmd-move-overrides';
import { calcPMDTypeEffectiveness } from '../../shared/lib/pokemon-data/pmd-type-effectiveness';
import { COLOSSEUM_CONSUMABLES, CONSUMABLE_IDS } from '../colosseum/lib/colosseum-consumables';
import { OFFERED_KIT_TEMPLATES } from '../colosseum/lib/colosseum-kit';
import { FINAL_BOUT, opponentLevelFor } from '../colosseum/lib/colosseum-opponents';
import { KIT_RARITIES, type ConsumableId, type KitRarity } from '../colosseum/lib/colosseum-types';
import { TRADE_CATEGORY_RULES } from '../../shared/lib/items/item-trade';
import { itemSources } from '../../shared/lib/items/treasure-rates';
import { JUICE_BERRY_IDS, berryJuiceIq } from '../restaurant/lib/berry-juice/berry-juice';
import { lostLimit } from '../restaurant/lib/kitchen/kitchen-run';
import { dishStations, dishVessels, groupIngredients } from '../restaurant/lib/kitchen/kitchen-recipes';
import {
    RECIPES, dishSteps, ingredientName, isCookedStep, isTimedDish, type DishDef, type IngredientStep,
} from '../../shared/config/cafe/recipes.config';
import {
    FISH_TIERS, FISHING_JUNK, FISHING_PRIZES, FISHING_RODS, fishingPrizesOffered, tierWeightFor,
    type FishingJunkEntry, type FishingPrizeKind, type FishingRodId, type FishTier,
} from '../../shared/config/fishing/fishing.config';
import { reelParamsFor, reelZoneSize } from '../fishing/lib/reel-sim';
import { defenseStageMultiplier, offenseStageMultiplier, stageToMultiplier } from '../../shared/lib/pokemon-data/pmd-types';
import { TYPE_LABEL_KEYS } from '../../shared/config/type-labels.config';
import { EOS_RECOIL_MAX_HP_SHARE } from '../../shared/lib/pokemon-data/move-rules/recoil-drain';
import { EOS_STAT_STAGES } from '../../shared/lib/pokemon-data/move-rules/stat-stages';
import { BIDE_RELEASE_MULTIPLIER, REACTIVE_STATE_RULES } from '../../shared/lib/pokemon-data/move-rules/counter';
import { REGULAR_ATTACK_MOVE } from '../dungeon/lib/turn-system/regular-attack-move';
import { CALCULATOR_SECTION_ID } from './damage-calculator/calculator-link';
import { boardDepthLines } from './lib/board-depth';
import { bossMoveLines, dojoRuleLines, pitRuleLines } from './lib/own-rules';
import { FLOOR_GENERATION_SECTION_ID } from './lib/floor-generation';
import { IQ_GROUP_TABLE, IQ_GROUP_TEXT, IQ_SKILLS_TOPIC_ID } from './lib/iq-groups';
import { evolutionLine } from './lib/evolution-line';
import { blockedReason, MOVE_TYPES } from './lib/move-facts';
import { evolvesElsewhere, regionalForm, regionalFormNames } from './lib/regional-forms';
import { regionalSpringRows, registerTakesRegionalForms } from './lib/regional-springs';
import { evolutionShort } from './lib/spawn-words';
import { chanceText, commas, countOf, listAnd, listOr, oneIn, percent, sentenceCase, turnSpan, wikiSection } from './lib/wiki-words';
import {
    BOX_DIFFERENCE, EVOLUTION_SECTION, EVOLUTION_SECTION_ID, TRADE_VS_POST_TOPICS, TREASURE_BOX_FOE_TEXT, TREASURE_BOX_TEXT, TREASURE_SECTION,
    TREASURE_SECTION_ID,
} from './wiki-treasure.content';
import { EXCLUSIVE_SECTION, EXCLUSIVE_SECTION_ID } from './wiki-exclusive.content';
import { FRIEND_AREAS_SECTION, FRIEND_AREAS_SECTION_ID } from './wiki-friend-areas.content';
import { FLOOR_LOOT_SECTION, FLOOR_LOOT_SECTION_ID } from './wiki-floor-loot.content';
import { EGG_BOARD_CHANCE, EGG_HATCH_SLACK_MINUTES } from '@singularity/pmd-contracts';
import { EOS_EXCLUSIVE_ITEMS } from '../../shared/config/exclusive-items/eos-exclusive-items.generated';
import { exclusiveItemId } from '../../shared/config/exclusive-items/exclusive-item-id';
import { EXCLUSIVE_EFFECT_KINDS_WIRED } from '../../shared/config/exclusive-items/exclusive-items.tracking';
import { SHOPS_SECTION, SHOPS_SECTION_ID, TM_TUTOR_PRICE_WORDS } from './wiki-shops.content';
import { tmShortfall } from '../town/lib/tm-tutor';
import type { WikiKeyedLinks, WikiLink, WikiSection, WikiTable, WikiTopic } from './wiki.models';

// Most tables below are built from the registries the game runs on, so they
// change when the game does. The few things written by hand are named
// constants, and `wiki.content.spec.ts` holds each one to its registry.

const TYPES: readonly TypeName[] = [
    'Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison',
    'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy',
];
const gen = pmdGenerations.get(9);

/** A link to another section of this page. */
const section = wikiSection;

/**
 * The public page listing every move and ability the game does not yet play
 * the way Mystery Dungeon does (`scripts/site-pages/pages/open-moves/`,
 * #7235), generated from the audits at build time. Absolute on the game's
 * origin, because a `WikiLink` is a `/wiki#id` section or an https page; the
 * static `/wiki/moves/` and `/wiki/abilities/` pages render it too, and the
 * site check resolves it there.
 */
export const OPEN_MOVES_URL = 'https://pmd-online.com/wiki/open-moves/';
const OPEN_MOVES_LINK: WikiLink = { label: 'Moves and abilities still open', href: OPEN_MOVES_URL };

/**
 * The public page of each move type (`scripts/site-pages/pages/moves/`),
 * where every move's power, accuracy, PP and range are (doc 101 §8, ticket
 * 2). Absolute for the reason `OPEN_MOVES_URL` is.
 */
export const MOVE_TYPE_LINKS: WikiKeyedLinks = {
    title: { key: 'story.wiki.moveTypes.title' },
    links: MOVE_TYPES.map(type => ({
        label: { key: TYPE_LABEL_KEYS[type] },
        href: `https://pmd-online.com/wiki/moves/${type.toLowerCase()}/`,
    })),
};

// ─── Battle ───

/** Built with the same chart converter combat uses; unlisted pairings are ×1. */
export const TYPE_CHART: WikiTable = {
    caption: 'Type matchups: move type against one defending type (anything not listed is ×1)',
    headings: ['Move type', '×1.4', '×0.7', '×0.5*'],
    rows: TYPES.map(attack => [
        attack,
        ...[1.4, 0.7, 0.5].map(multiplier => TYPES.filter(defend =>
            calcPMDTypeEffectiveness(attack, [defend], gen) === multiplier,
        ).join(', ') || 'None'),
    ]),
};

/** A stage multiplier as the table prints it: two decimals at most. */
const stageFactor = (factor: number): string => `×${Math.round(factor * 100) / 100}`;

export const STAT_STAGES: WikiTable = {
    caption: 'Stat stages',
    headings: ['Stage', 'Attack, Sp. Atk', 'Defense, Sp. Def', 'Accuracy, evasion'],
    rows: Array.from({ length: 21 }, (_, stage) => [
        stage > 10 ? `+${stage - 10}` : String(stage - 10),
        stageFactor(offenseStageMultiplier(stage)),
        stageFactor(defenseStageMultiplier(stage)),
        stageFactor(stageToMultiplier(stage)),
    ]),
};

/**
 * The worked damage example. Written down here, and recomputed from the
 * calculator and `calculatePMDDamage` by `wiki.content.spec.ts`, so a change
 * to the damage code turns the spec red instead of leaving the page wrong.
 */
export const DAMAGE_EXAMPLE = {
    attacker: 'Pikachu',
    defender: 'Squirtle',
    move: 'Thunder Shock',
    level: 10,
    /** The base calculator's range: STAB and the main-series ×2 already in it. */
    baseRange: [14, 18],
    mainlineFactor: 2,
    pmdFactor: 1.4,
    /** `calculatePMDDamage(...).damage`. */
    range: [9, 12],
    critRange: [14, 18],
    /** Special Attack at PMD stage 12 (+2): ×1.3 on the offensive stage table, applied after the type swap. */
    boostedStage: 12,
    boostedRange: [12, 16],
} as const;

const EXAMPLE_MID = (DAMAGE_EXAMPLE.baseRange[0] + DAMAGE_EXAMPLE.baseRange[1]) / 2;
export const EXAMPLE_ADJUSTED = EXAMPLE_MID * DAMAGE_EXAMPLE.pmdFactor / DAMAGE_EXAMPLE.mainlineFactor;
export const EXAMPLE_BOOSTED = EXAMPLE_ADJUSTED * offenseStageMultiplier(DAMAGE_EXAMPLE.boostedStage);
const round2 = (n: number): string => String(Math.round(n * 100) / 100);
/** A share of max HP as a fraction of one: `[1, 8]` reads 1/8. */
const oneOver = ([part, whole]: readonly [number, number]): string => `1/${round2(whole / part)}`;

/**
 * The numbers the regular attack borrows (`REGULAR_ATTACK_MOVE`, cast
 * typeless): its power, category and whether it makes contact, which is
 * what lets a contact ability such as Fluffy halve it (doc 01, row 5).
 */
const REGULAR_ATTACK_STATS = pmdGenerations.get(9).moves.get(REGULAR_ATTACK_MOVE)!;
export const REGULAR_ATTACK_WORDS =
    `It hits with ${REGULAR_ATTACK_MOVE}’s numbers: power ${REGULAR_ATTACK_STATS.basePower}, ${REGULAR_ATTACK_STATS.category.toLowerCase()}` +
    `${REGULAR_ATTACK_STATS.flags.contact ? ', and it makes contact' : ''}. So whatever weakens a contact or physical move weakens it too: Wooloo’s Fluffy halves it.`;

/** The low end of the main-series damage range, as a share of its top. */
const MAINLINE_RANGE_LOW = 0.85;

/**
 * What taking the middle of the 85-100% range costs on a small hit (doc 01,
 * row 10): a Tiny Woods regular attack, recomputed from the calculator by
 * `wiki.content.spec.ts`. The 85% end is rounded down before the middle is
 * taken, so the middle sits further under the top than on paper.
 */
export const MIDDLE_EXAMPLE = {
    attacker: 'Charmander',
    attackerLevel: 5,
    defender: 'Fomantis',
    defenderLevel: 1,
    /** The calculator's range for `REGULAR_ATTACK_MOVE`. */
    range: [5, 7],
} as const;
const MIDDLE_EXAMPLE_MID = (MIDDLE_EXAMPLE.range[0] + MIDDLE_EXAMPLE.range[1]) / 2;
/** The middle's distance under the top, on paper and in the example. */
export const MIDDLE_COST_ON_PAPER = (1 - MAINLINE_RANGE_LOW) / 2;
export const MIDDLE_COST_EXAMPLE = 1 - MIDDLE_EXAMPLE_MID / MIDDLE_EXAMPLE.range[1];
export const MIDDLE_COST_WORDS =
    `The middle is ${percent(MIDDLE_COST_ON_PAPER)} under the top of the range on paper. On a small hit it is further under, because the calculator rounds the ${percent(MAINLINE_RANGE_LOW)} end down first: ` +
    `a level-${MIDDLE_EXAMPLE.attackerLevel} ${MIDDLE_EXAMPLE.attacker}’s regular attack on a level-${MIDDLE_EXAMPLE.defenderLevel} ${MIDDLE_EXAMPLE.defender} in Tiny Woods is ${MIDDLE_EXAMPLE.range[0]}–${MIDDLE_EXAMPLE.range[1]} there, ` +
    `so the middle is ${round2(MIDDLE_EXAMPLE_MID)}, about ${Math.round(MIDDLE_COST_EXAMPLE * 100)}% under the ${MIDDLE_EXAMPLE.range[1]}.`;

// ─── Moves ───

/** `blockedReason`'s buckets, in the order the table lists them. */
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
    wholeWords: true,
    caption: 'Moves the game never teaches or uses, and why',
    headings: ['Reason', 'How many', 'Moves'],
    rows: BLOCKED_REASON_ORDER
        .filter(reason => MOVE_SUPPORT.blocked.has(reason))
        .map(reason => {
            const names = [...(MOVE_SUPPORT.blocked.get(reason) ?? [])].sort();
            return [reason, String(names.length), names.join(', ')];
        }),
};

// ─── Move ranks ───

/**
 * The five ranks (doc 87 §3, MR-6), every cell read from `BALANCE.moveRanks`,
 * so a retuned number changes the page with it.
 */
export const MOVE_RANK_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Move ranks: the points each rank needs, and what it adds in total',
    headings: ['Rank', 'Points to reach it', 'Power', 'Accuracy (some moves)', 'Max PP'],
    rows: BALANCE.moveRanks.thresholds.map((points, i) => {
        const { powerPercent, accuracyBonus, ppBonus } = BALANCE.moveRanks;
        return [
            String(i + 1),
            String(points),
            powerPercent[i] > 0 ? `+${powerPercent[i]}%` : 'Base',
            accuracyBonus[i] > 0 ? `+${accuracyBonus[i]}` : 'Base',
            ppBonus[i] > 0 ? `+${ppBonus[i]}` : 'Base',
        ];
    }),
};

const MOVE_RANK_CAP = BALANCE.moveRanks.thresholds[BALANCE.moveRanks.thresholds.length - 1];

// ─── Status conditions ───

export const STATUS_TABLE: WikiTable = {
    caption: 'Status conditions',
    headings: ['Condition', 'Kind', 'How long it lasts', 'Types it cannot touch', 'On a boss'],
    rows: Object.values(STATUS_META).map(meta => [
        meta.label,
        meta.beneficial
            ? 'A guard on yourself'
            : meta.ownPrice
                ? 'Your own move’s doing'
            : meta.major
                ? 'Major (one at a time)'
                : 'Minor (stacks)',
        meta.duration === null
            ? meta.ownPrice ? 'Until the floor ends' : 'Until cured, or the floor ends'
            : meta.endsAtOwnTurn
                ? `Until its next turn, ${meta.duration[1]} turns at most`
            : meta.duration[0] === meta.duration[1]
                ? `${meta.duration[0]} turn${meta.duration[0] === 1 ? '' : 's'}`
                : `${meta.duration[0]}–${meta.duration[1]} turns`,
        meta.immuneTypes.length > 0 ? `${meta.immuneTypes.join(', ')} types` : 'None',
        meta.bossBlocked
            ? meta.bossFullDuration
                ? 'Resisted as a rule, full length if it lands'
                : 'Never lands'
            : meta.bossFullDuration
                ? 'Full length'
            : meta.bossMaxTurns !== undefined
                ? `Halved, at most ${meta.bossMaxTurns} turn${meta.bossMaxTurns === 1 ? '' : 's'}`
                : 'Halved',
    ]),
};

/**
 * Explorers of Sky conditions this game does not have. The spec fails when
 * one of these turns up as a real `STATUS_META` label.
 */
export const UNMODELLED_STATUSES: readonly string[] = ['Cross-Eyed', 'Transformed'];

// ─── Traps ───

/** "It works twice, then it is spent." for a trap with a use limit, else nothing. */
function trapUsesNote(type: TrapType): string {
    const uses = trapUseLimit(type);
    if (uses === undefined) return '';
    return ` It works ${uses === 1 ? 'once' : uses === 2 ? 'twice' : `${uses} times`}, then it is spent and disappears.`;
}

/** The traps a wild Pokémon walks over without setting off (`enemySpringsTrap`). */
const PLAYER_ONLY_TRAPS: readonly TrapType[] = TRAP_DEFS.filter(
    def => def.kind === 'trap' && !enemySpringsTrap(def.type),
).map(def => def.type);

/** Every trap (not the Wonder Tile), the set `PLAYER_ONLY_TRAPS` is read against. */
const ALL_TRAPS = TRAP_DEFS.filter(def => def.kind === 'trap');

/** Wild Pokémon spring no trap at all (shipped, `BALANCE.trapEnemiesSpring`). */
const NO_WILD_TRAPS = PLAYER_ONLY_TRAPS.length === ALL_TRAPS.length;

/**
 * " Wild Pokémon do not set it off." for a trap only the player's side
 * springs, when that is the exception. When no trap catches a wild Pokémon
 * the general rule says so once and no row repeats it.
 */
function wildNote(type: TrapType): string {
    return !NO_WILD_TRAPS && PLAYER_ONLY_TRAPS.includes(type) ? ' Wild Pokémon do not set it off.' : '';
}

/** "Enemies spring traps too, except …" as the trap rules have it today. */
const ENEMY_TRAP_RULE = NO_WILD_TRAPS
    ? 'Wild Pokémon walk over traps without setting them off. Only your team springs a trap.'
    : PLAYER_ONLY_TRAPS.length === 0
      ? 'Enemies spring traps too.'
      : `Enemies spring traps too, except the ${listAnd(PLAYER_ONLY_TRAPS.map(type => trapDisplayName(type)))}: only your team sets ${PLAYER_ONLY_TRAPS.length === 1 ? 'that one' : 'those'} off.`;

/**
 * The regular attack's share of a wild Pokémon's move draw when it can use
 * `usable` moves (`EnemyAI.eosMoveDraw`): each move weighs
 * `BALANCE.enemyMoveAiWeight`, the regular attack
 * `BALANCE.enemyRegularAttackWeights[usable]`, in one draw.
 */
function regularAttackShare(usable: number): number {
    const row = BALANCE.enemyRegularAttackWeights;
    const regular = row[Math.min(usable, row.length - 1)]!;
    return regular / (regular + usable * BALANCE.enemyMoveAiWeight);
}

/**
 * The wiki's words for the two wild-enemy tables in `BALANCE`, so the page
 * quotes the numbers the engine reads (docs/audit/wild-move-variance.md §8).
 */

/** "a, b and c" */
function list(parts: readonly string[]): string {
    return parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * `enemyDamageScalarByLevel` in words: "×0.9 up to level 15, ×1.2 up to
 * level 35, ×1.5 up to level 50 and ×1.4 from level 51, by the attacker's
 * level".
 */
export const ENEMY_DAMAGE_SCALAR_WORDS: string = (() => {
    const rows = BALANCE.enemyDamageScalarByLevel;
    const parts = rows.map((row, i) =>
        Number.isFinite(row.maxLevel)
            ? `×${row.scalar} up to level ${row.maxLevel}`
            : i > 0
              ? `×${row.scalar} from level ${rows[i - 1]!.maxLevel + 1}`
              : `×${row.scalar} at every level`,
    );
    return `${list(parts)}, by the attacker’s level`;
})();

/**
 * `burnDamageScalar` in words, as Explorers of Sky's fraction and to two
 * places: "Burn multiplies every hit a burned Pokémon lands, physical or
 * special, by 204/256 (about ×0.8), rounded down, at least 1, unless it has
 * Guts." (`burnWeakens`, doc 01 row 16).
 */
export const BURN_WORDS: string =
    `Burn multiplies every hit a burned Pokémon lands, physical or special, by ${Math.round(BALANCE.burnDamageScalar * 256)}/256 ` +
    `(about ×${round2(BALANCE.burnDamageScalar)}), rounded down, at least 1, unless it has Guts.`;

/**
 * `enemyMoveBpCapByDL` in words: "nothing above 40 power up to dungeon
 * level 10, 60 up to 25 and 80 up to 50". The uncapped rows say nothing.
 */
export const ENEMY_BP_CAP_WORDS: string = (() => {
    const capped = BALANCE.enemyMoveBpCapByDL.filter(row => Number.isFinite(row.bpCap));
    return `nothing above ${list(capped.map((row, i) => (i === 0 ? `${row.bpCap} power up to dungeon level ${row.maxDL}` : `${row.bpCap} up to ${row.maxDL}`)))}`;
})();

/** A full moveset, the case the draw's shares are quoted for, and how the page says it. */
const FULL_MOVESET = 4;
const FULL_MOVESET_WORDS = 'four moves';

/**
 * How a wild Pokémon gets its moves and picks one each turn
 * (docs/audit/wild-move-variance.md §7): its moveset is `rollEosMoveset`
 * over its level-up moves (`wild-moveset.ts`, `enemy-spawner.ts`), its turn
 * `EnemyAI.eosMoveDraw`. A boss keeps its own kit and the tuned picker.
 */
export const WILD_MOVE_TEXT: readonly string[] = [
    'A wild Pokémon always knows the last move it learned by leveling up. Its other moves are drawn at random from the ones it learned before, so two of one species on the same floor can know different moves.',
    `Each turn it draws between the moves it can use and its regular attack. The fewer moves it can use, the likelier the regular attack: with ${FULL_MOVESET_WORDS}, each move comes up ${percent((1 - regularAttackShare(FULL_MOVESET)) / FULL_MOVESET)} of the time and the regular attack ${percent(regularAttackShare(FULL_MOVESET))}; with one move, the regular attack comes up ${percent(regularAttackShare(1))} of the time.`,
    'If the drawn move cannot reach you, it uses its regular attack when it stands beside you, and takes a step when it does not.',
    `Early enemies never use very strong moves: ${ENEMY_BP_CAP_WORDS}.`,
    'Bosses keep their own moves and their own way of choosing them.',
];

/** What the wild move draw does differently from Explorers of Sky. */
export const WILD_MOVE_DIFFERENCE =
    'Every move has the same weight in the draw. Explorers of Sky gives each move a weight of its own, and those weights are not known yet. Keeping very strong moves out of early dungeons is this game’s own rule.';

/** The traps that are spent after a number of uses (`trapUseLimit`). */
const LIMITED_TRAPS: readonly TrapType[] = TRAP_DEFS.filter(
    def => trapUseLimit(def.type) !== undefined,
).map(def => def.type);

/** "A sprung trap stays armed …", with the traps that do not as the exception. */
const TRAP_REARM_RULE =
    'A sprung trap stays armed and works again on the next step.' +
    (LIMITED_TRAPS.length === 0
        ? ''
        : ` The ${listAnd(LIMITED_TRAPS.map(type => trapDisplayName(type)))} ${LIMITED_TRAPS.length === 1 ? 'is the exception: it is' : 'are the exceptions: they are'} spent after a set number of uses.`);

/** What each trap does. The spec requires one entry per `TRAP_DEFS` row. */
const TRAP_EFFECTS: Record<TrapType, string> = {
    [TrapType.Warp]: 'Sends the stepper to a random spot on the floor.',
    [TrapType.Spin]: 'Leaves the stepper confused and facing the wrong way.',
    [TrapType.Poison]: 'Poisons the stepper.',
    [TrapType.Trip]: 'Knocks one item loose: a bag item if the leader trips, otherwise the held item.',
    [TrapType.Mud]: `Lowers one of the stepper’s stats by ${BALANCE.trapMudStages} stage.`,
    [TrapType.Grimy]: `Turns up to ${BALANCE.grimyTrapMaxItems} food items in the bag grimy (never a seed, berry or drink). Grimy food has a ${percent(BALANCE.grimyStatusChance)} chance to leave the eater poisoned, asleep or muzzled.`,
    [TrapType.Summon]: `Calls ${BALANCE.trapSummonMin}–${BALANCE.trapSummonMax} enemies around the stepper.${trapUsesNote(TrapType.Summon)}${wildNote(TrapType.Summon)}`,
    [TrapType.Pitfall]: 'Drops the stepper to the next floor, alone.',
    [TrapType.Gust]: 'Blows the stepper back.',
    [TrapType.Slumber]: 'Puts the stepper to sleep.',
    [TrapType.Slow]: 'Lowers the stepper’s travel speed.',
    [TrapType.Seal]: 'Seals the stepper’s moves for a while. The regular attack still works.',
    [TrapType.SelfDestruct]: `Hits the stepper and the tiles around it for ${percent(BALANCE.trapSelfDestructHpFraction)} of each victim’s max HP (at least ${BALANCE.trapBlastMinDamage}).`,
    [TrapType.Explosion]: `A ${BALANCE.trapExplosionRadius}-tile blast for ${percent(BALANCE.trapExplosionHpFraction)} of each victim’s max HP (at least ${BALANCE.trapBlastMinDamage}).`,
    [TrapType.PpZero]: 'Empties the PP of one of the stepper’s moves.',
    [TrapType.Chestnut]: `A flat ${BALANCE.trapChestnutDamage} damage.`,
    [TrapType.Pokemon]: `Turns up to ${BALANCE.trapPokemonMaxSpawns} items on the floor into enemies.${wildNote(TrapType.Pokemon)}`,
    [TrapType.Random]: 'Fires another trap’s effect at random.',
    [TrapType.Sticky]: 'Glues one bag pile, or the stepper’s held item, shut. A Cleanse Orb frees it, and so does leaving the dungeon.',
    [TrapType.Trigger]: `Springs the floor’s Monster House if it has one. If not, one enemy appears beside the stepper.${wildNote(TrapType.Trigger)}`,
    [TrapType.Grudge]: BALANCE.grudgeTrapRelativeToStepper
        ? 'Every Pokémon opposing the stepper bears a grudge: knocking one out empties the PP of the move that did it.'
        : 'Every enemy on the floor bears a grudge: knocking one out empties the PP of the move that did it. The regular attack has no PP, so it is safe.',
    [TrapType.WonderTile]: 'Not a trap. An always-visible tile that clears stat changes and some conditions. Time Tripper’s speed stays.',
};

const BAND_NAMES: Readonly<Record<TrapBand, string>> = { early: 'early', mid: 'middle', late: 'late' };

const WONDER_TILE = wonderTileCureLists();

export const WONDER_TILE_TABLE: WikiTable = {
    caption: 'What a Wonder Tile clears',
    headings: ['Outcome', 'Conditions'],
    rows: [
        ['Cured', WONDER_TILE.cured.map(type => STATUS_META[type].label).join(', ')],
        ['Left on you', WONDER_TILE.kept.map(type => STATUS_META[type].label).join(', ')],
    ],
};

export const TRAP_COUNTS = {
    traps: TRAP_DEFS.filter(def => def.kind === 'trap').length,
    tiles: TRAP_DEFS.filter(def => def.kind === 'tile').length,
};

export const TRAP_TABLE_WIKI: WikiTable = {
    caption: 'Traps and tiles',
    headings: ['Name', 'Hidden?', 'Floaters avoid it?', 'Found in', 'What it does'],
    rows: TRAP_DEFS.map(def => {
        const bands = (['early', 'mid', 'late'] as const).filter(band => def.weight[band] > 0).map(band => BAND_NAMES[band]);
        return [
            trapDisplayName(def.type),
            def.kind === 'tile' ? 'No' : 'Yes',
            def.ground ? 'Yes' : 'No',
            bands.length > 0 ? `${sentenceCase(listAnd(bands))} dungeons` : 'Nowhere yet',
            TRAP_EFFECTS[def.type],
        ];
    }),
};

// ─── Abilities ───

/**
 * Abilities whose battle mechanic is `none` but which work elsewhere. The spec
 * fails if one gains a real mechanic.
 */
const ABILITY_HANDLED_ELSEWHERE: Record<string, string> = {
    Levitate: 'Works as movement: the holder crosses water, lava and chasms and floats over ground traps. Ground moves do it no damage, unless Gravity is on the floor.',
};

function abilityState(name: string, kind: string): string {
    if (ABILITY_HANDLED_ELSEWHERE[name]) return 'Works, outside battle';
    switch (kind) {
        case 'none': return 'No effect yet';
        case 'declined': return 'Does nothing, on purpose';
        case 'smogonDamage': return 'Works, in the damage calculator';
        default: return 'Works';
    }
}

function abilityDetail(effect: PMDAbilityEffect): string {
    if (ABILITY_HANDLED_ELSEWHERE[effect.name]) return ABILITY_HANDLED_ELSEWHERE[effect.name];
    if (effect.mechanic.kind === 'declined') return `${effect.description} Not modeled: ${effect.mechanic.reason}`;
    return effect.description;
}

/** The abilities only a Primal has (doc 109): left out while nobody can become one. */
const PRIMAL_ABILITIES: ReadonlySet<string> = new Set(primalFormes().map(primal => primal.ability));

/** Every ability the pages describe. Power Construct waits for its switch (doc 114). */
const WIKI_ABILITIES: readonly PMDAbilityEffect[] = Object.values(PMD_ABILITY_EFFECTS)
    .filter(effect => BALANCE.formeItems.dropsEnabled || !PRIMAL_ABILITIES.has(effect.name))
    .filter(effect => BALANCE.zygardeComplete.enabled || effect.name !== 'Power Construct');

export const ABILITY_TABLE: WikiTable = {
    caption: 'Abilities',
    headings: ['Ability', 'State', 'Effect'],
    rows: WIKI_ABILITIES
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(effect => [effect.name, abilityState(effect.name, effect.mechanic.kind), abilityDetail(effect)]),
};

/**
 * Who has each ability as the game reads it: BOTH of a Pokémon's abilities
 * (`eosAbilities`, as `createEntityStats` takes them: Explorers of Sky gives
 * a Pokémon both at once, and the pair is slots 0 and 1 of today's dex for
 * every species, never a hidden ability), over every species in the dex,
 * and every Mega forme (`megaFormes`, whose one ability a Mega Evolved
 * leader takes), with the Primals, Mega Zygarde and the fusions once they
 * can be had.
 * Names in dex order.
 */
function abilityHolders(): Map<string, string[]> {
    const holders: { ability: string; name: string; num: number }[] = [];
    for (const species of gen.species) {
        if (species.forme || species.num <= 0) continue;
        for (const ability of eosAbilities(species.name)) {
            holders.push({ ability, name: species.name, num: species.num });
        }
    }
    const fromBosses = [
        ...(BALANCE.formeItems.dropsEnabled ? primalFormes() : []),
        ...(BALANCE.zygardeMega.dropsEnabled ? bossMegaFormes() : []),
    ];
    for (const mega of [...megaFormes(), ...fromBosses]) {
        holders.push({ ability: mega.ability, name: mega.displayName, num: gen.species.get(mega.baseSpecies)?.num ?? 0 });
    }
    for (const { base, forme, displayName } of BALANCE.fusions.dropsEnabled ? FUSIONS : []) {
        const dex = gen.species.get(forme);
        holders.push({ ability: dex?.abilities[0] ?? '', name: displayName, num: gen.species.get(base)?.num ?? 0 });
    }
    holders.sort((a, b) => a.num - b.num || a.name.localeCompare(b.name));
    const out = new Map<string, string[]>();
    for (const { ability, name } of holders) out.set(ability, [...(out.get(ability) ?? []), name]);
    return out;
}

const ABILITY_HOLDERS = abilityHolders();

/** Every ability Explorers of Sky has: generation 4's. */
const gens4Abilities: ReadonlySet<string> = new Set([...pmdGenerations.get(4).abilities].map(a => a.name));

/**
 * Abilities a Pokémon has that the table above does not describe (#5647):
 * they are not implemented yet, and the page says so by name rather than
 * leaving them out. The game shows the main-series summary for one (the
 * team screen's fallback), so the page prints that one too.
 */
export const ABILITY_UNBUILT: WikiTable = {
    caption: 'Abilities not implemented yet',
    headings: ['Ability', 'Pokémon with it', 'Main-series effect'],
    rows: [...ABILITY_HOLDERS.keys()]
        .filter(name => !PMD_ABILITY_EFFECTS[name])
        .sort((a, b) => a.localeCompare(b))
        .map(name => [name, ABILITY_HOLDERS.get(name)!.join(', '), gen.abilities.get(name)?.shortDesc ?? '']),
};

/**
 * The unbuilt abilities Explorers of Sky has (generation 4's), which the
 * page names apart: those are the gap from the game this one follows.
 */
export const ABILITY_UNBUILT_EOS: readonly string[] = ABILITY_UNBUILT.rows
    .map(row => row[0])
    .filter(name => gens4Abilities.has(name));

export const ABILITY_COUNTS = {
    total: WIKI_ABILITIES.length,
    /** A Pokémon has it, and the table does not describe it. */
    unbuilt: ABILITY_UNBUILT.rows.length,
    /** Described and not built yet. */
    inert: Object.values(PMD_ABILITY_EFFECTS).filter(
        e => e.mechanic.kind === 'none' && !ABILITY_HANDLED_ELSEWHERE[e.name],
    ).length,
    /** Not modeled on purpose, each with its reason in the table. */
    declined: Object.values(PMD_ABILITY_EFFECTS).filter(e => e.mechanic.kind === 'declined').length,
};

/** Reads like English whether the inert count is zero or not. */
export function abilityGapSentence(): string {
    const declined = `${ABILITY_COUNTS.declined} do nothing on purpose, and the table says why`;
    return ABILITY_COUNTS.inert === 0
        ? `Every one of them does something, except that ${declined}.`
        : `${ABILITY_COUNTS.inert} are not built yet, and ${declined}.`;
}

export const ABILITY_DECLINED: WikiTable = {
    caption: 'Abilities that do nothing on purpose',
    headings: ['Ability', 'Why'],
    rows: Object.values(PMD_ABILITY_EFFECTS)
        .filter(e => e.mechanic.kind === 'declined')
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(e => [e.name, e.mechanic.kind === 'declined' ? e.mechanic.reason : '']),
};

// ─── IQ skills ───

/** IQ skills that unlock and do nothing. Empty today; the counts read it. */
const IQ_SKILLS_INERT: Record<string, string> = {};

/**
 * Skills that work as this game's closest version of the Explorers of Sky
 * rule. The table prints this text instead of the plain effect line
 * (`IQ_SKILL_EFFECTS`), saying what was adapted.
 */
const IQ_SKILLS_ADAPTED: Record<string, string> = {
    Escapist: 'At a quarter HP or less, it backs away from every foe it can see. A cornered Pokémon still fights.',
    Collector: 'A foe it knocks out sometimes leaves a Nifty, Heavy or Dainty Box (a 4% chance).',
    'Item Master': 'An ally uses its held item when it needs to: a healing berry at half HP, a cure for its condition, a Leppa Berry for an empty move. A held Reviver Seed revives it on the spot. Does nothing for the leader.',
    'Item Catcher': 'It catches anything thrown at it into the bag, seeds and thorns included, when the throw reaches it first.',
    'Nature Gifter': 'When the leader eats a berry or seed that heals, cures or restores PP, every ally on the floor who needs it gets the same effect. The guard of a cure berry reaches every ally.',
};

/**
 * Skills whose change shows on the Status panel and nowhere else yet. None
 * since 2026-12-07: damage reads each body's actual stats, so Aggressor and
 * Defender, which scale them, count in every hit
 * (`damage-calculator.engine.spec.ts` holds it to a real strike).
 */
const IQ_SKILLS_STAT_ONLY: Record<string, string> = {};

/** Skills that change nothing because the ally AI already behaves that way. */
const IQ_SKILLS_ALREADY_COVERED: Record<string, string> = {
    'Course Checker': 'Allies already never fire a move that cannot reach.',
    'Exclusive Move-User': 'Allies already prefer a real move to the regular attack.',
    'Status Checker': 'Allies already skip a status move on a target that has that condition.',
};

function iqState(name: string): string {
    if (IQ_SKILLS_INERT[name]) return 'Does nothing yet';
    if (IQ_SKILLS_STAT_ONLY[name]) return 'Shown, not in damage yet';
    if (IQ_SKILLS_ALREADY_COVERED[name]) return 'Works (allies already do this)';
    if (IQ_SKILLS_ADAPTED[name]) return 'Works, adapted';
    return 'Works';
}

const LISTED_IQ_SKILLS = listedIqSkills();

export const IQ_TABLE: WikiTable = {
    caption: 'IQ skills',
    headings: ['Skill', 'IQ needed', 'IQ groups', 'State', 'Effect'],
    rows: LISTED_IQ_SKILLS.map(skill => [
        skill.name,
        String(skill.iqvReq),
        skill.groups.length === 10 ? 'All' : skill.groups.split('').join(', '),
        iqState(skill.name),
        IQ_SKILLS_INERT[skill.name] ?? IQ_SKILLS_STAT_ONLY[skill.name] ?? IQ_SKILLS_ALREADY_COVERED[skill.name]
            ?? IQ_SKILLS_ADAPTED[skill.name] ?? skill.effect,
    ]),
};

export const IQ_COUNTS = {
    total: LISTED_IQ_SKILLS.length,
    inert: Object.keys(IQ_SKILLS_INERT).length,
    statOnly: Object.keys(IQ_SKILLS_STAT_ONLY).length,
    alreadyCovered: Object.keys(IQ_SKILLS_ALREADY_COVERED).length,
    adapted: Object.keys(IQ_SKILLS_ADAPTED).length,
};

/** What the last IQ skills mean by a stronger species (doc 112; nothing is on the page while their switch is off). */
export function strongerSpeciesParagraphs(enabled: boolean = lastIqSkillsOn()): readonly string[] {
    return enabled ? [
        'Giant Toppler, Sly Dodger, Big-Hit Softener, Berry Booster and Nimble Stepper are this game’s own skills. For them, a stronger species is one whose base stats add up to more. Level, vitamins and items do not count, and a Mega counts as the Mega. Look a Pokémon up under “Where Pokémon live” to see its number. In the game, its Status page shows it. For Nimble Stepper, near is within five tiles. Its extra step comes first: if the Pokémon does anything else, that is its turn.',
    ] : [];
}

/** Reads like English whether the inert count is zero or not. */
export function iqGapSentence(): string {
    const statOnly = Object.keys(IQ_SKILLS_STAT_ONLY);
    const shown = statOnly.length > 0
        ? ` ${listAnd(statOnly)} change only what the Status panel shows so far: damage does not use them yet.`
        : '';
    return IQ_COUNTS.inert === 0
        ? `There are ${IQ_COUNTS.total} skills, and every one of them does something.${shown}`
        : `There are ${IQ_COUNTS.total} skills. ${IQ_COUNTS.inert} of them do nothing yet.${shown}`;
}

// ─── Recruiting: what changes the chance ───

const recruitPoints = (fraction: number): string => `+${Math.round(fraction * 1000) / 10} points`;
const FRIEND_BOW_BONUS = getItemDef('friend_bow')?.held?.recruitBonus ?? 0;
const FAST_FRIEND = LISTED_IQ_SKILLS.find(skill => skill.name === 'Fast Friend');
const speciesNameOf = (id: string): string => gen.species.get(id)?.name ?? id;

/** The species that always join, and the ones whose flat rate no bonus moves (`PMD_RECRUIT_DATA`). */
export const RECRUIT_ALWAYS: readonly string[] = Object.entries(PMD_RECRUIT_DATA)
    .filter(([, data]) => data.fixed).map(([id]) => speciesNameOf(id)).sort();
export const RECRUIT_FLAT = Object.entries(PMD_RECRUIT_DATA)
    .filter(([, data]) => !data.fixed && !data.boostable)
    .map(([id, data]) => ({ species: speciesNameOf(id), rate: data.baseRate }))
    .sort((a, b) => a.species.localeCompare(b.species));

/** How each knockout in `RECRUIT_KNOCKOUTS` is named on the page. */
const RECRUIT_KNOCKOUT_WORDS: Record<RecruitKnockout, string> = {
    'leader-move': 'a move',
    'leader-thrown-item': 'a thrown item',
    'leader-regular-attacks-only': 'regular attacks alone',
    partner: 'your partner',
    status: 'a status such as poison',
    trap: 'a trap',
};

/**
 * The Recruiting topic's rule line, written from `RECRUIT_KNOCKOUTS`, the
 * table `recruit-knockouts.spec.ts` plays through the engine.
 */
export const RECRUIT_KNOCKOUT_LINE =
    `Your leader’s knockout can recruit, whatever landed it: ${listOr(RECRUIT_KNOCKOUTS.filter(row => row.recruits).map(row => RECRUIT_KNOCKOUT_WORDS[row.blow]))}. ` +
    `A Pokémon that falls to ${listOr(RECRUIT_KNOCKOUTS.filter(row => !row.recruits).map(row => RECRUIT_KNOCKOUT_WORDS[row.blow]))} never asks to join. ` +
    'Explorers of Sky has no regular-attack rule for recruiting either: there too, regular attacks alone change only the experience a foe pays.';

/** Where the Recruiting line's Explorers of Sky rule is written down. */
export const RECRUIT_EOS_SOURCE = { label: 'Recruitment in Explorers of Sky (Bulbapedia)', href: 'https://bulbapedia.bulbagarden.net/wiki/Recruitment' };

/** Everything that moves a wild Pokémon's recruit chance, and whose counts (`wildRecruitChance`, `leaderRecruitMods`). */
export const RECRUIT_FACTOR_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'What changes the chance a wild Pokémon joins',
    headings: ['What', 'Adds to the chance', 'Whose counts'],
    rows: [
        ['Its species', 'Its own base rate, below zero for many evolved Pokémon', 'The Pokémon you knocked out'],
        ['Leader level', `${recruitPoints(recruitLevelBand(1))} to ${recruitPoints(recruitLevelBand(100))}, in the bands below`, 'Your leader’s level only'],
        ['Team rank', `${recruitPoints(RANK_TIERS[0].recruitBonus)} to ${recruitPoints(Math.max(...RANK_TIERS.map(tier => tier.recruitBonus)))}`, 'Your team’s rank'],
        [getItemDef('friend_bow')?.name ?? 'Friend Bow', recruitPoints(FRIEND_BOW_BONUS), 'Only when your leader holds it'],
        ['Fast Friend', recruitPoints(FAST_FRIEND_RECRUIT_BONUS),
            `Your leader’s own IQ skill: IQ groups ${FAST_FRIEND ? listAnd(FAST_FRIEND.groups.split('')) : ''}, from IQ ${FAST_FRIEND?.iqvReq ?? ''}`],
        ['IQ and Gummis', 'Nothing on their own', 'They raise IQ, which counts only once it brings Fast Friend'],
        ['A shiny coat', 'Nothing', 'A shiny joins as often as any other'],
    ],
};

// ─── Ability stacking ───

/**
 * Pokémon whose second damage ability the damage formula never reads: the
 * formula holds one main-series ability for the attacker and one for the
 * Pokémon hit (`calcAbilityOf`, per side), and these hold two that act on
 * the SAME side, so the first one wins there (one the ability table
 * describes before one it does not). Azumarill's Thick Fat and Huge Power
 * both count: neither is the formula's to hold, and nor are Download and
 * Heatproof, so Porygon-Z and Bronzong keep both of theirs too. Named here because the page
 * must not load the damage code; `wiki.content.spec.ts` recomputes it from
 * `calcAbilityOf` over every Pokémon.
 */
export const DAMAGE_ABILITY_UNREAD: readonly { ability: string; first: string; species: readonly string[] }[] = [
    // Empty since #6486: Porygon-Z's Download (behind Adaptability) and
    // Bronzor's and Bronzong's Heatproof (behind Levitate) are applied by
    // hand in the damage code now, beside the one the formula holds.
];

const unreadSentence = (row: (typeof DAMAGE_ABILITY_UNREAD)[number]): string =>
    `${listAnd([...row.species])} (${row.ability}, read after ${row.first})`;

// ─── Regional forms ───

/**
 * The dungeons each regional form spawns in, by dungeon id in quest order:
 * the page's "Where it lives" column. Written here because the spawn tables
 * load on demand (#4924) and this page's text is built when it is imported;
 * `wiki.content.spec.ts` holds it to the live index (`liveSpawnIndex`'s
 * `foundIn`) for every regional form, so a spawn row that names one fails
 * there until it is added here. A form not listed lives in no dungeon.
 */
export const REGIONAL_FORM_DUNGEONS: Readonly<Record<string, readonly string[]>> = {
    // Wave 1, the Alolan forms (#6340, owner 2026-12-10).
    'Vulpix-Alola': ['mt-faraway'],
    'Sandshrew-Alola': ['aegis-cave-ice'],
    'Diglett-Alola': ['aegis-cave-steel'],
    'Rattata-Alola': ['foggy-forest'],
    'Raticate-Alola': ['foggy-forest'],
    'Meowth-Alola': ['the-nightmare'],
    'Persian-Alola': ['the-nightmare'],
    'Marowak-Alola': ['dark-crater'],
    'Dugtrio-Alola': ['mt-steel-depths'],
    'Geodude-Alola': ['amp-plains'],
    'Graveler-Alola': ['amp-plains'],
    'Golem-Alola': ['far-amp-plains'],
    'Sandslash-Alola': ['vast-ice-mountain'],
    'Ninetales-Alola': ['vast-ice-mountain'],
    'Raichu-Alola': ['electric-maze'],
    'Exeggutor-Alola': ['joyous-tower'],
    'Grimer-Alola': ['poison-maze'],
    'Muk-Alola': ['murky-cave'],
    // Wave 2, the Galarian, Hisuian and Paldean forms (doc 109, owner 2026-12-29).
    'Darumaka-Galar': ['mt-faraway'],
    'Zigzagoon-Galar': ['purity-forest'],
    'Wooper-Paldea': ['aegis-cave-rock'],
    'Meowth-Galar': ['aegis-cave-steel'],
    'Farfetch’d-Galar': ['northern-range'],
    'Slowpoke-Galar': ['stormy-sea'],
    'Growlithe-Hisui': ['magma-cavern'],
    'Yamask-Galar': ['quicksand-cave'],
    'Ponyta-Galar': ['crystal-crossing'],
    'Zorua-Hisui': ['concealed-ruins'],
    'Sneasel-Hisui': ['sky-peak-summit'],
    'Linoone-Galar': ['final-maze'],
    'Voltorb-Hisui': ['lush-prairie'],
    'Qwilfish-Hisui': ['craggy-coast'],
    'Corsola-Galar': ['dark-wasteland'],
    'Zoroark-Hisui': ['deep-sealed-ruin'],
    'Tauros-Paldea-Blaze': ['steam-cave'],
    'Electrode-Hisui': ['grass-maze'],
    'Tauros-Paldea-Aqua': ['water-maze'],
    'Tauros-Paldea-Combat': ['sky-peak-7th-pass'],
    'Slowking-Galar': ['moonlit-courtyard'],
    'Rapidash-Galar': ['hidden-highland'],
    'Slowbro-Galar': ['chasm-cave'],
    'Stunfisk-Galar': ['deep-boulder-quarry'],
    'Darmanitan-Galar': ['snow-path'],
    'Arcanine-Hisui': ['golden-chamber'],
};

const dungeonName = (id: string): string => DUNGEON_REGISTRY.find(def => def.id === id)?.displayName ?? id;

/**
 * The first dungeon, in story order, whose floors can hold a Monster House
 * (`buildsMonsterHouses`: the floor profiles' own chances), so the line below
 * says where they start from the same numbers the generator reads. Not every
 * later dungeon has them: some have none in Explorers of Sky, so none here.
 */
const FIRST_MONSTER_HOUSE_DUNGEON = [...DUNGEON_REGISTRY]
    .sort((a, b) => a.index - b.index)
    .find(def => buildsMonsterHouses(def));

/** What a Monster House is, where they start, and how to spot one (Discord 2026-12-11). */
const MONSTER_HOUSE_LINE =
    `Monster Houses${FIRST_MONSTER_HOUSE_DUNGEON ? `, in many dungeons from ${FIRST_MONSTER_HOUSE_DUNGEON.displayName} on` : ''}: ` +
    'one room strewn with items, the bait, with traps among them where the floor lays traps. ' +
    'Step in and its Pokémon drop in from above, and they are there before you act again. ' +
    'A floor with a Kecleon shop never has one.';

/** Every regional form, with where it lives and how it evolves here (`evolutionShort` over the Spring's edges). */
const REGIONAL_FORMS = regionalFormNames().map(name => {
    const family = evolutionLine(name);
    const dungeons = REGIONAL_FORM_DUNGEONS[name] ?? [];
    return {
        name,
        form: regionalForm(name)!,
        types: gen.species.get(name)?.types ?? [],
        dungeons: dungeons.map(dungeonName),
        /**
         * Nothing but the Minecraft server brings one: no dungeon, and no Spring
         * evolves into it (its region's Spring from a usual form, or any Spring
         * from a form of its region, as Vulpix-Alola into Ninetales-Alola).
         */
        travelOnly: dungeons.length === 0 && !(family?.steps.some(step => step.to === name) ?? false),
        evolution: evolutionShort({ name, family, evolvesElsewhere: evolvesElsewhere(name, family) }),
        evolvesHere: family?.steps.filter(step => step.from === name) ?? [],
    };
});

export const REGIONAL_FORM_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Every regional form',
    headings: ['Form', 'In the Pokédex', 'Type', 'Where it lives', 'Evolution here'],
    rows: REGIONAL_FORMS.map(row => [
        row.form.label,
        `${row.name}, No. ${gen.species.get(row.name)?.num ?? ''}`,
        row.types.join('/'),
        row.dungeons.length > 0 ? listAnd(row.dungeons) : 'Travels here from Minecraft',
        row.evolution.length > 0 ? row.evolution.join('. ') : 'Does not evolve',
    ]),
};

/** How many regional forms live in a dungeon. */
export const REGIONAL_WILD_COUNT = REGIONAL_FORMS.filter(row => row.dungeons.length > 0).length;
/** The regional forms only the Minecraft server brings, by name. */
export const REGIONAL_TRAVEL_ONLY = REGIONAL_FORMS.filter(row => row.travelOnly).map(row => row.name);

/** The town Spring's edges into a regional form, each from a form of the same region: `Vulpix-Alola into Ninetales-Alola`. */
const TOWN_SPRING_REGIONAL = [...gen.species].flatMap(species => evolutionTargets(species.name)
    .filter(target => regionalForm(target.toSpecies))
    .map(target => `${species.name} into ${target.toSpecies}`));

/** Where the regional forms live, in a sentence: how many have a dungeon, and that the rest travel from Minecraft. */
export const REGIONAL_HOMES_LINE = [
    REGIONAL_WILD_COUNT === 0 ? 'No dungeon has a regional form yet.'
    : REGIONAL_WILD_COUNT === 1 ? 'One regional form lives in a dungeon, named in the table.'
    : `${REGIONAL_WILD_COUNT} regional forms live in a dungeon, named in the table.`,
    'Every regional form also travels here from the Minecraft server, where one caught in its form keeps it, and its own types.',
    REGIONAL_TRAVEL_ONLY.length > 0
        ? `${REGIONAL_TRAVEL_ONLY.length} of them come only that way; each of the others also lives in a dungeon or is evolved into at a Luminous Spring.`
        : 'Every one of them can also be met in a dungeon or evolved into at a Luminous Spring.',
].join(' ');

/** The forms the Spring evolves, as sentences: `Linoone-Galar into Obstagoon at level 35`. */
export const REGIONAL_EVOLVING = REGIONAL_FORMS.flatMap(row =>
    row.evolvesHere.map(step => `${step.from} into ${step.to} ${step.condition}`));
/** The forms whose own regional evolution no Spring offers (none since the regional Springs), by name. */
export const REGIONAL_STUCK = REGIONAL_FORMS.filter(row => row.evolution.some(line => line.endsWith('not here yet')))
    .map(row => row.name);

/** Each region's Spring and what it evolves, a sentence a Spring: `Alolan forms at Saltlight, in The Sealed Coast: …`. */
export const REGIONAL_SPRING_LINES = regionalSpringRows().map(row =>
    `${row.adjective} forms evolve at the Luminous Spring at ${row.place}, in ${row.region}: ${listAnd(row.evolutions)}.`);

/** The Guild Register does not record every regional evolution, so a registered Pokémon cannot take one (false since #6996; a guard). */
export const REGIONAL_REGISTER_PENDING = !registerTakesRegionalForms();


/** The leader-level recruit bonus, grouped from `recruitLevelBand` itself. */
export const RECRUIT_LEVEL_TABLE: WikiTable = {
    caption: 'Leader level bonus to the recruit chance',
    headings: ['Leader level', 'Added chance'],
    rows: ((): string[][] => {
        const rows: { from: number; to: number; bonus: number }[] = [];
        for (let level = 1; level <= 100; level++) {
            const bonus = recruitLevelBand(level);
            const last = rows[rows.length - 1];
            if (last && last.bonus === bonus) last.to = level;
            else rows.push({ from: level, to: level, bonus });
        }
        return rows.map(row => [`${row.from}–${row.to}`, `+${Math.round(row.bonus * 1000) / 10} points`]);
    })(),
};

// ─── Items ───

/** Bulbapedia's Mystery Dungeon page for each group this page links. */
export const EXPLORERS_ITEM_PAGES = {
    seed: { label: 'Seeds in Explorers of Sky (Bulbapedia)', href: 'https://bulbapedia.bulbagarden.net/wiki/Seed' },
    orb: { label: 'Wonder Orbs in Explorers of Sky (Bulbapedia)', href: 'https://bulbapedia.bulbagarden.net/wiki/Wonder_Orb' },
    throwing: { label: 'Throwing items in Explorers of Sky (Bulbapedia)', href: 'https://bulbapedia.bulbagarden.net/wiki/Throwing_item' },
} as const satisfies Record<string, WikiLink>;

type ExplorersGroup = keyof typeof EXPLORERS_ITEM_PAGES;

/**
 * Items checked against their Bulbapedia page and found to work as in
 * Explorers of Sky. The spec pins each one's effect, so a change to one
 * fails until somebody checks it again.
 */
export const EXPLORERS_SAME: Readonly<Record<string, ExplorersGroup>> = {
    sleep_seed: 'seed', joy_seed: 'seed', doom_seed: 'seed', golden_seed: 'seed', warp_seed: 'seed',
    totter_seed: 'seed', heal_seed: 'seed', quick_seed: 'seed',
    escape_orb: 'orb', totter_orb: 'orb', slumber_orb: 'orb', luminous_orb: 'orb',
    all_mach_orb: 'orb', cleanse_orb: 'orb',
};

/**
 * Items checked against Explorers of Sky that work differently here, and how.
 * Its numbers are the ones doc 110 read in the decompiled game.
 */
export const EXPLORERS_DIFFERENT: Readonly<Record<string, string>> = {
    protein: 'Explorers of Sky gives +3.',
    iron: 'Explorers of Sky gives +3.',
    calcium: 'Explorers of Sky gives +3.',
    zinc: 'Explorers of Sky gives +3.',
    life_seed: 'Explorers of Sky gives +3.',
    blinker_seed: `It lasts ${BALANCE.blinkerTurns} turns. In Explorers of Sky it lasts 10.`,
    stun_seed: 'Explorers of Sky petrifies instead.',
    violent_seed: 'Explorers of Sky raises them to the top stage.',
    vile_seed: 'Explorers of Sky drops them to the bottom stage.',
    eyedrop_seed: 'In Explorers of Sky it also reveals hidden traps and invisible Pokémon.',
    warp_orb: 'Explorers of Sky warps one distant Pokémon.',
    foe_hold_orb: 'Explorers of Sky holds every foe on the floor.',
    petrify_orb: `It wears off after ${STATUS_META.petrified.duration?.[1]} turns, or when something hits the foe. In Explorers of Sky only a hit ends it.`,
    invisify_orb: `It lasts ${BALANCE.invisibleTurns} turns. In Explorers of Sky it lasts 20 to 29.`,
    gravelerock: 'Explorers of Sky deals 20.',
    geo_pebble: 'Explorers of Sky deals 10.',
    iron_thorn: 'Explorers of Sky stops it at the first Pokémon it hits.',
    silver_spike: 'Explorers of Sky stops it at the first Pokémon it hits.',
};

/** The Specs' two effects, which `describeItem` has no sentence for. */
function specsLine(item: ItemDef): string | null {
    const reveals = item.held?.revealsOnMap ?? [];
    if (reveals.length > 0) {
        const reach = BALANCE.xrayRevealRadiusTiles === null
            ? 'anywhere on the floor'
            : `within ${BALANCE.xrayRevealRadiusTiles} tiles`;
        // Buried items and traps are their own sentences: nothing else puts
        // a buried item or an unfound trap on the map, so "explored or not"
        // undersells them.
        const open = reveals.filter(kind => kind !== 'buried' && kind !== 'traps');
        const lines: string[] = [];
        if (open.length > 0) {
            const what = listAnd(open.map(kind => REVEAL_WORDS[kind]));
            lines.push(`While the leader holds it, the minimap shows ${what} ${reach}, explored or not.`);
        }
        if (reveals.includes('buried')) {
            lines.push(
                `It also marks ${REVEAL_WORDS.buried} hidden in the walls ${reach} with a hollow triangle, which nothing else shows.`,
            );
        }
        if (reveals.includes('traps')) {
            lines.push(
                `While the leader holds it, the minimap shows every trap ${reach}, found or not, explored or not. On the map only: an unfound trap is still hidden on the floor, and stepping on it still springs it.`,
            );
        }
        return lines.join(' ');
    }
    if (item.held?.dungeonZoom) {
        const { min, max } = BALANCE.dungeonZoom;
        return `While the leader holds it, the dungeon camera zooms between ×${min} and ×${max}.`;
    }
    return null;
}

function itemLine(item: ItemDef): string {
    const parts = [describeItem(item.id)];
    if (EXPLORERS_SAME[item.id]) parts.push('Same as in Explorers of Sky.');
    const different = EXPLORERS_DIFFERENT[item.id];
    if (different) parts.push(different);
    const specs = specsLine(item);
    if (specs) parts.push(specs);
    if (item.evolutionItem) parts.push('Used at the Luminous Spring.');
    // Absent is no, as `isStackable` reads it: a Power Band
    // says so too, not only the rows that spell out `false`.
    if (item.stacksInStorage) parts.push(`Stacks only in storage, up to ${BALANCE.itemStackCap}.`);
    else if (item.stackable !== true) parts.push('Does not stack.');
    // The Post's own rule, not `ItemDef.vaultEligible`.
    if (isVaultEligible(item.id)) parts.push('Tradable at the Trade Post.');
    return parts.join(' ');
}

/** How many of an item one bag slot holds, as a table cell: 1 for an item that does not stack. */
export function bagLimitCell(itemId: string): string {
    return String(bagLimitFor(itemId) ?? 1);
}

/**
 * A table's last column, "Per bag slot" (doc 104 §8), once the limits are on and
 * for a table with an item that stacks. Every reader finds the other columns
 * where they always were.
 */
function withBagLimits(table: WikiTable, itemIds: readonly string[]): WikiTable {
    if (!BALANCE.bagLimits.enabled || itemIds.every(id => bagLimitFor(id) === undefined)) return table;
    return {
        ...table,
        headings: [...table.headings, 'Per bag slot'],
        rows: table.rows.map((row, i) => [...row, bagLimitCell(itemIds[i])]),
    };
}

/** What one slot of the bag holds: the sentence the limits change (doc 104 §8). */
export function bagSlotSentence(): string {
    return BALANCE.bagLimits.enabled
        ? 'A stackable item fills a slot up to its own limit, and the next copy opens a new slot. The item tables show each limit.'
        : `A stackable item fills a slot up to ${BALANCE.itemStackCap}.`;
}

/** The bullet the limits add: what goes into a dungeon, and what comes home (doc 104 §7). */
export function setOutStackBullets(): string[] {
    return BALANCE.bagLimits.enabled
        ? ['Setting out, you take at most one stack of each stackable item. The rest goes to storage, and a message lists it. Items you find can fill more stacks while a slot is free, and all of them stay in your bag when you come home.']
        : [];
}

/** How Kangaskhan counts a stack. The bag's stacks are smaller once its limits are on, so only the opening changes. */
export function storageStackSentence(): string {
    const counts = BALANCE.bagLimits.enabled ? 'In storage' : 'She counts the way the bag does:';
    return `${counts} a stack of up to ${BALANCE.itemStackCap} takes one space`;
}

/** What stacks in storage and nowhere else, by name (`ItemDef.stacksInStorage`). */
export function storageOnlyStackSentence(): string {
    const names = Object.values(ITEM_REGISTRY).filter(item => item.stacksInStorage).map(item => item.name);
    return `${listAnd(names)} stack in storage only: up to ${BALANCE.itemStackCap} of one kind take one space there, and every copy takes a slot in the bag.`;
}

export function itemTable(caption: string, match: (item: ItemDef) => boolean): WikiTable {
    // A retired item is sold and found nowhere, so no page lists it.
    // A lookalike is in `LOOKALIKE_TABLE` instead: in a category table
    // its row would say what its disguise says.
    const items = Object.values(ITEM_REGISTRY)
        .filter(item => !item.retired && !isLookalike(item) && match(item))
        .sort((a, b) => a.name.localeCompare(b.name));
    return withBagLimits({
        caption,
        headings: ['Item', 'What it does'],
        rows: items.map(item => [item.name, itemLine(item)]),
    }, items.map(item => item.id));
}

/**
 * How Mega Evolution works, as the code does it (player report 2026-12-03:
 * this page said a stone's holder "enters dungeons already Mega Evolved",
 * and a player whose leader held its stone looked for that and never found
 * the menu row). The rule is `megaEligibility` / `resolveMega`; the row is
 * the dungeon menu's `canMega`; the transform is `megaEvolveLeader`; the
 * stone coming off is `endMegaIfStoneGone`; the floor hint is
 * `megaFloorHint`. `wiki.content.spec.ts` holds the row's name to en.json.
 */
export const MEGA_EVOLUTION_ROW = 'Mega Evolve';
export const MEGA_EVOLUTION_TEXT: readonly string[] = [
    `There are ${Object.values(ITEM_REGISTRY).filter(i => i.megaStone).length} Mega stones. Each works for its own species only, never for a Pokémon that has not evolved into it yet: a Sceptilite does nothing for a Treecko or a Grovyle until it is a Sceptile.`,
    `Only your leader can Mega Evolve. Give the leader its stone, then in a dungeon open the dungeon menu (Esc, START or Ⓧ) and choose ${MEGA_EVOLUTION_ROW}. The row is there only while the leader can Mega Evolve. It costs the turn, and the leader stays Mega for the rest of the expedition, floor after floor: its stats, types and ability become the Mega’s, and so does its sprite where there is Mega art (otherwise it keeps its own).`,
    'Rayquaza needs no stone. A Rayquaza leader that knows Dragon Ascent can Mega Evolve the same way.',
    'Once Mega, that Pokémon stays Mega for the rest of the expedition, even when it stops leading. Switch leaders and it fights on as a Mega partner, and the new leader can Mega Evolve too if it holds its own stone, so the whole team can be Mega at once.',
    'Take the stone off any Mega, leader or partner, or give it another item, and its Mega form ends at once. A new or resumed expedition starts everyone in their base form.',
    'When a floor starts and your leader could Mega Evolve but has not, the dungeon log says so, once each expedition. A leader holding a stone meant for another species is told which species it is for.',
    'A partner holding its own stone that has never led is not Mega: it has to lead and Mega Evolve first.',
    'In a co-op party every player leads their own Pokémon, so each can Mega Evolve, and the others see it happen.',
];

/**
 * The items that give a Pokémon another form (doc 109), once a boss drops them
 * (`BALANCE.formeItems.dropsEnabled`, off: nothing here is on the page). The
 * rows are `HELD_FORMES`, the odds `BALANCE.formeItems`.
 */
export const PRIMAL_REVERSION_ROW = 'Primal Reversion';
const { dropChance: FORME_DROP_CHANCE, certainByWin: FORME_CERTAIN_WIN } = BALANCE.formeItems;
/** Where a topic that names such an item sends the reader for what a collapse does to it. */
const FORME_ITEM_LOST = 'A team that falls can lose it (see “Ending a run” under Dungeons & town).';
export const formeItemText = (takesHeld: boolean = BALANCE.collapseTakesHeldItems): readonly string[] => [
    `Kyogre and Groudon each have an orb of their own, and it works like a Mega Stone. Give it to your leader, then in a dungeon open the dungeon menu (Esc, START or Ⓧ) and choose ${PRIMAL_REVERSION_ROW}. It costs the turn, and the Pokémon stays Primal for the rest of the expedition, also as a partner after you switch leaders. Take the orb off and it ends at once.`,
    'Primal Groudon is Ground- and Fire-type. While it is on the floor and the sun shines, damaging Water-type moves fail, and with Primal Kyogre there damaging Fire-type moves fail in the rain. That goes for both sides, so mind who you bring along.',
    'The Adamant Crystal, the Lustrous Globe and the Griseous Core work by themselves. Dialga, Palkia or Giratina is in its Origin Forme for as long as it holds its own item, as leader or partner, and two types of its moves are 20% stronger. It needs no turn and no menu, and it ends when the item leaves its hands.',
    `Each of these items comes from its own Pokémon’s boss and nowhere else. Not on your first clear: every win after it has a ${percent(FORME_DROP_CHANCE)} chance, and win number ${FORME_CERTAIN_WIN} without the item always gives it. You get one, and another only if it is gone.`,
    'In a party everyone shares the roll: when the item drops, each player who has cleared the dungeon before and does not have it gets one. The count to the certain win is each player’s own.',
    takesHeld
        ? `Foes cannot steal it or knock it off. ${FORME_ITEM_LOST} It cannot be sold, traded or listed on the market.`
        : 'Foes cannot steal it or knock it off, and it is not lost when the team falls. It cannot be sold, traded or listed on the market.',
];
export const FORME_ITEM_TEXT: readonly string[] = formeItemText();
/** Ogerpon's masks (doc 109 §11), a paragraph of their own once her boss drops them (`BALANCE.ogerponMasks`). */
export const OGERPON_MASK_TEXT = `Ogerpon has three masks, and each works the same way, by itself: with the Wellspring Mask it is Grass- and Water-type with Water Absorb, with the Hearthflame Mask Grass- and Fire-type with Mold Breaker, and with the Cornerstone Mask Grass- and Rock-type with Sturdy. Ivy Cudgel takes the mask’s type, and all of Ogerpon’s moves are 20% stronger while it wears one. Its regular attack is not. Its boss gives one mask at a time, always one you do not have, and the count to the certain win starts again after each.`;
function formeItemTable(rows: readonly HeldFormeRow[]): WikiTable {
    return {
        caption: 'Items that change a Pokémon’s form',
        headings: ['Item', 'Pokémon', 'Its form', 'Moves 20% stronger', 'Boss of'],
        rows: rows.map(row => {
            const dungeon = DUNGEON_REGISTRY.find(def => def.boss.species === row.species);
            return [
                row.itemName,
                row.species,
                row.mask ? row.itemName : `${row.from ? 'Mega' : row.how === 'action' ? 'Primal' : 'Origin'} ${row.species}`,
                row.boosts === 'all' ? 'All' : (row.boosts?.join(', ') ?? ''),
                dungeon?.displayName ?? '',
            ];
        }),
    };
}
/** `masks` and `mega`: Ogerpon's three (doc 109 §11) and the Zygardite's row (doc 114), each with a switch of its own. */
export function formeItemTopics(
    enabled: boolean = BALANCE.formeItems.dropsEnabled,
    masks: boolean = BALANCE.ogerponMasks.dropsEnabled,
    mega: boolean = BALANCE.zygardeMega.dropsEnabled,
): readonly WikiTopic[] {
    return enabled
        ? [{
            title: 'Items that change a Pokémon’s form',
            paragraphs: masks ? [...formeItemText(), OGERPON_MASK_TEXT] : formeItemText(),
            table: formeItemTable(HELD_FORMES.filter(row => (masks || !row.mask) && (mega || !row.from))),
            difference: 'In the main series Primal Reversion happens by itself as the battle starts. Here the leader chooses it, and it lasts the rest of the expedition. An Origin Forme works as it does there.',
        }]
        : [];
}

/**
 * Complete Zygarde (doc 114 §3), once Power Construct is on
 * (`BALANCE.zygardeComplete.enabled`; off, nothing here is on the page), and
 * Mega Zygarde once its boss drops the stone (`BALANCE.zygardeMega`).
 */
export function zygardeTopics(
    enabled: boolean = BALANCE.zygardeComplete.enabled,
    mega: boolean = BALANCE.zygardeMega.dropsEnabled,
): readonly WikiTopic[] {
    const hpAt100 = (species: string) => ownStat(species, 'maxHp', 100) ?? 0;
    return enabled
        ? [{
            title: 'Complete Zygarde',
            paragraphs: [
                `Every Zygarde has the ability Power Construct beside its Aura Break, the 50% and the 10% Forme alike. When one on your team ends its turn with ${percent(BALANCE.abilities.powerConstructHpFraction)} of its HP or less, it changes into its Complete Forme by itself, as leader or partner. It costs no turn and needs no item.`,
                `Complete Forme has far more HP: ${hpAt100('Zygarde-Complete')} at level 100, where the 50% Forme has ${hpAt100('Zygarde')} and the 10% Forme ${hpAt100('Zygarde-10%')}. Its HP stays at the same share of the maximum, so the change does not heal it. No Pokémon has more than ${BALANCE.boostLimits.maxHp} HP, so a Zygarde with very many Life Seeds gains less.`,
                'It stays Complete until the floor ends, however much it heals. On the next floor it is in its own form again, or Complete at once if it still has half its HP or less. A Reviver Seed brings it back in the form it fainted in.',
                'A wild Zygarde and the one in Southern Cavern do not change.',
            ],
            difference: 'In the main series it keeps the damage it has taken, so the change gives it HP, and it lasts for the battle. Here it keeps its share of HP, and it lasts for the floor.',
        }, ...(mega ? [megaZygardeTopic()] : [])]
        : [];
}

function megaZygardeTopic(): WikiTopic {
    const spAtk = (species: string) => ownStat(species, 'spAtk', 100) ?? 0;
    return {
        title: 'Mega Zygarde',
        paragraphs: [
            `A Zygarde can Mega Evolve only from its Complete Forme. Give your leader the Zygardite, let it turn Complete, then open the dungeon menu (Esc, START or Ⓧ) and choose ${MEGA_EVOLUTION_ROW}. The row is there only while it is Complete. It works for the 50% and the 10% Forme alike and costs the turn. Its HP does not change.`,
            `Mega Zygarde has ${spAtk('Zygarde-Mega')} Sp. Atk at level 100, where its Complete Forme has ${spAtk('Zygarde-Complete')}, but less Attack and Defense, and its ability is Aura Break. It stays Mega for the rest of the expedition, also as a partner after you switch leaders. Take the Zygardite off and it goes back to its own form at once, with the same share of its HP.`,
            `The Zygardite comes from Zygarde’s own boss in ${DUNGEON_REGISTRY.find(def => def.boss.species === 'Zygarde')?.displayName ?? ''} and nowhere else. Not on your first clear: every win after it has a ${percent(FORME_DROP_CHANCE)} chance, and win number ${FORME_CERTAIN_WIN} without it always gives it. You get one, and another only if it is gone. ${BALANCE.collapseTakesHeldItems ? `Foes cannot take it, and it cannot be sold or traded. ${FORME_ITEM_LOST}` : 'Foes cannot take it, it is not lost when the team falls, and it cannot be sold or traded.'}`,
        ],
    };
}

/**
 * Fusions (doc 113), once a boss drops the tools
 * (`BALANCE.fusions.dropsEnabled`; off, nothing here is on the page). The
 * rows are `FUSIONS`, the odds `BALANCE.formeItems`, the rules `FusionService`'s.
 */
export function fusionTopics(enabled: boolean = BALANCE.fusions.dropsEnabled): readonly WikiTopic[] {
    if (!enabled) return [];
    const bases = [...new Set(FUSIONS.map(row => row.base))];
    const pairs = bases.map(base => `${base} with ${listOr(FUSIONS.filter(row => row.base === base).map(row => row.partner))}`);
    const swaps = FUSIONS.map(({ displayName, moves }) =>
        `for ${displayName}, ${listAnd(Object.entries(moves).map(([plain, read]) => `${plain} becomes ${read}`))}`);
    return [{
        title: 'Fusing two Pokémon',
        paragraphs: [
            `Two Pokémon on your team can become one: ${listAnd(pairs)}. In town, open the item in your bag or in Kangaskhan’s storage, choose Use, pick ${listOr(bases)}, then pick its partner. The partner has to be resting in the box, not in your party. It is free, and the item is never used up.`,
            'The fused Pokémon has the stats, types and ability of its new form, in town and in dungeons. Its maximum HP does not change. Its level, EXP, vitamins, IQ, nickname, shiny color and held item stay as they were.',
            `Its signature moves change too, in the same slots: ${swaps.join('; ')}. They change back when you separate the two.`,
            'The partner stays in the box with everything it has. While the two are fused, it cannot join your party, and neither of them can leave your team.',
            'To separate them, use the same item on the fused Pokémon, or choose Separate on its page at Chansey’s desk, which needs no item. Neither fusing nor separating works in a dungeon, or while one of the two is out on a saved run.',
            'In a Daily Descent, and in a Dojo spar against another player, they fight apart: your fused Pokémon goes in as its plain self.',
            `Each item comes from one boss and nowhere else. Not on your first clear: every win after it has a ${percent(FORME_DROP_CHANCE)} chance, and win number ${FORME_CERTAIN_WIN} without the item always gives it. You get one of each, and another only if it is gone. In a party everyone shares the roll, and the count to the certain win is each player’s own.`,
            BALANCE.collapseTakesHeldItems
                ? `Foes cannot take it, and it cannot be thrown, put down or held. ${FORME_ITEM_LOST} The two it fused are then two again. It cannot be sold, traded or listed on the market.`
                : 'Foes cannot take it, it cannot be thrown, put down or held, and it is not lost when the team falls. It cannot be sold, traded or listed on the market.',
        ],
        table: {
            caption: 'Fusions',
            headings: ['Item', 'Pokémon', 'Partner', 'Its form', 'Types', 'Ability', 'Boss of'],
            rows: FUSIONS.map(row => {
                const dex = gen.species.get(row.forme);
                return [
                    getItemDef(row.itemId)?.name ?? row.itemId,
                    row.base,
                    row.partner,
                    row.displayName,
                    (dex?.types ?? []).join(' and '),
                    dex?.abilities[0] ?? '',
                    DUNGEON_REGISTRY.find(def => def.boss.species === row.boss)?.displayName ?? '',
                ];
            }),
        },
        difference: 'In the main series Necrozma learns its new move beside the ones it knows. Here the move takes the place of Photon Geyser for as long as the two are fused.',
    }];
}

/**
 * The Mirror Ribbon (doc 111), once it can be found
 * (`BALANCE.genderItem.dropsEnabled`; off, nothing here is on the page). The
 * rules are `GenderItemService`'s.
 */
export const GENDER_ITEM_TEXT: readonly string[] = [
    'A Mirror Ribbon changes a Pokémon’s gender to the other one its species can have. In town, open it in your bag or in Kangaskhan’s storage, choose Use, and pick the Pokémon. The game asks you first, and the ribbon is used up. Level, moves, nickname and everything else stay as they are, and another ribbon changes it back.',
    'It works on any Pokémon on your team whose species can be both male and female, your hero and your partner included. It does nothing for a species with no gender, or one that is always male or always female, and then it is not used up. The list says which is which.',
    'Some evolutions depend on gender, so it can open one: only a female Combee becomes a Vespiquen, and only a male Kirlia becomes a Gallade.',
    'A Pokémon registered with the Guild can only change while you are signed in and online, and not while its registration is still waiting. A Pokémon that is out on a saved run, or that has been in Minecraft or came from Twitch, cannot change.',
];
export function genderItemTopics(enabled: boolean = BALANCE.genderItem.dropsEnabled): readonly WikiTopic[] {
    if (!enabled) return [];
    const { stallBasePrice, tier2BoxBands } = BALANCE.evolutionItems;
    const stalls = Object.entries(EVOLUTION_STALL_DUNGEONS).filter(([, band]) => band === 'special')
        .map(([id]) => DUNGEON_REGISTRY.find(def => def.id === id)?.displayName ?? id);
    const boxes = Object.entries(tier2BoxBands).filter(([, bands]) => bands.includes('special'))
        .map(([id]) => getItemDef(id)?.name ?? id);
    return [{
        title: 'The Mirror Ribbon',
        paragraphs: [
            ...GENDER_ITEM_TEXT,
            `It is found where the rarer evolution items are: Kecleon’s evolution stalls in ${listAnd(stalls)}, from ${commas(stallBasePrice.special)} Poké and more the deeper you are, and in a ${boxes.join(' or a ')} once Xatu opens it. No shop in town sells it.`,
        ],
        difference: 'No Mystery Dungeon or main series game has an item like this. There a Pokémon keeps its gender for life.',
        links: [section(EVOLUTION_SECTION_ID, 'Evolution items: what each evolves, and where to find it')],
    }];
}

export const FOOD_TABLE = itemTable('Food, berries and drinks',
    i => i.category === 'food' || i.category === 'berry' || i.category === 'drink');
export const SEED_ORB_TABLE = itemTable('Seeds and orbs', i => i.category === 'seed' || i.category === 'orb');
export const HELD_TABLE = itemTable('Held items',
    i => i.category === 'held' && !i.megaStone && !i.evolutionItem && !i.formeFor && !i.genderItem);
export const STONE_TABLE = itemTable('Mega stones and evolution items', i => !!i.megaStone || !!i.evolutionItem);
export const THROWABLE_TM_TABLE = itemTable('Throwing items and TMs', i => i.category === 'throwable' || i.category === 'tm');
export const KEY_BOX_TABLE = itemTable('Keys, boxes and the Link Box', i => i.category === 'key' || i.category === 'box');
export const MATERIAL_TABLE = itemTable('Crafting materials', i => i.category === 'material');
export const TOOL_TABLE = itemTable('Tools', i => i.category === 'tool' && !i.formeFor);

/**
 * Which egg items a hatchling hands over now (doc 91 §6, doc 88 §8 EX-1a):
 * those with a registry row reach the bag at the hatch, the rest wait for
 * theirs, and none does anything until the engine reads its effect from
 * the bag (`EXCLUSIVE_EFFECT_KINDS_WIRED`). Read off the registry, so the
 * page moves with each ticket that adds rows or wires a kind.
 */
const EGG_ITEMS_IN_GAME: string = (() => {
    const rows = EOS_EXCLUSIVE_ITEMS.filter(row => row.group === 'egg');
    const inGame = rows.filter(row => getItemDef(exclusiveItemId(row.name)) !== undefined);
    const idle = inGame.filter(row => !EXCLUSIVE_EFFECT_KINDS_WIRED.has(row.effect.kind));
    const lines: string[] = [];
    if (inGame.length === 0) {
        lines.push('These items are not in the game yet, so a hatchling’s item waits and reaches your bag once they are.');
    } else {
        lines.push(`The ${listAnd(inGame.map(row => row.name))} reach your bag when their Pokémon hatches.`);
        if (inGame.length < rows.length) lines.push('The others are not in the game yet, so a hatchling’s item waits and reaches your bag once it is.');
        if (idle.length > 0) lines.push(`What ${idle.length === inGame.length ? 'they do' : `the ${listAnd(idle.map(row => row.name))} do`} is not in the game yet either: until it is, they only wait in the bag.`);
    }
    return lines.join(' ');
})();

/** Every lookalike tile odd a floor can have, in percent: the measured figures and the assumed one. */
const LOOKALIKE_PERCENTS: readonly number[] = [
    BALANCE.floorLoot.lookalikes.assumedTileOdds,
    ...Object.values(BALANCE.floorLoot.lookalikes.measuredTileOdds).flatMap(odds => Object.values(odds)),
];

/**
 * Where one lookalike is found, in words, read off `itemSources`: the
 * floors of its Explorers of Sky dungeons' namesakes (`LOOKALIKE_LOOT`), or
 * for the Y-Ray Specs the dungeon stalls from their level.
 */
export function lookalikeWhereFound(itemId: string): string {
    const sources = itemSources(itemId);
    const places: string[] = [];
    if (sources.floorDungeons.length > 0) places.push(`On the floors of ${listAnd(sources.floorDungeons.map(dungeonName))}`);
    if (sources.stallFromLevel !== null) {
        places.push(`Sold at Kecleon’s dungeon stalls from dungeon level ${sources.stallFromLevel}, never in town`);
    }
    return places.length > 0 ? `${places.join('. ')}.` : 'Nowhere yet.';
}

/**
 * The lookalikes (doc 06 §3.12, #6643), each with the item it looks like,
 * what it really does and where it is found. This table is the only place
 * the truth is told: in the game a lookalike shows its counterpart's Info
 * text with "...?" after it, as in Explorers of Sky, which has no way to
 * identify one.
 */
export function lookalikeTable(): WikiTable {
    const items = Object.values(ITEM_REGISTRY)
        .filter(item => isLookalike(item) && !item.retired)
        .sort((a, b) => a.name.localeCompare(b.name));
    return withBagLimits({
        caption: 'Lookalike items',
        headings: ['Item', 'Looks like', 'What it really does', 'Where found', 'Sells for'],
        rows: items.map(item => [
            item.name,
            lookalikeLooksLike(item) ?? '',
            item.lookalike!.truth,
            lookalikeWhereFound(item.id),
            `${commas(item.sellPrice)} Poké`,
        ]),
    }, items.map(item => item.id));
}
export const LOOKALIKE_TABLE: WikiTable = lookalikeTable();

/** What the Specs paragraph says each reveal family shows. */
const SPECS_SHOW: Readonly<Record<MinimapReveal, string>> = {
    items: 'items',
    foes: 'Pokémon',
    buried: 'items buried in the walls',
    traps: 'every trap, found or not',
};

/** The Specs, found by the flags the engine reads, never by id. */
export const XRAY_ITEMS: readonly ItemDef[] = Object.values(ITEM_REGISTRY)
    .filter(item => (item.held?.revealsOnMap?.length ?? 0) > 0);
/** The abilities that show things on the map as the Specs do (Frisk), found by their mechanic. */
export const MAP_ABILITIES: readonly { name: string; families: readonly MinimapReveal[] }[] = Object.values(PMD_ABILITY_EFFECTS)
    .flatMap(({ name, mechanic }) => (mechanic.kind === 'revealsOnMap' ? [{ name, families: mechanic.families }] : []));
export const ZOOM_ITEMS: readonly ItemDef[] = Object.values(ITEM_REGISTRY)
    .filter(item => item.held?.dungeonZoom === true);

export const ITEM_COUNTS = {
    total: Object.values(ITEM_REGISTRY).filter(i => !isHeldBackItem(i)).length,
    furniture: Object.values(ITEM_REGISTRY).filter(i => i.category === 'furniture').length,
    stones: Object.values(ITEM_REGISTRY).filter(i => i.megaStone).length,
};

/**
 * How the leader's slow-downs and speed-ups move the Belly's drain, from the
 * engine's own step table (`bellyDrainScale`, #6317): the rate with one, two
 * and three slow-downs, and with Gluttony alone.
 */
export const BELLY_DRAIN_STEPS_LINE = `Energy Saver, a held Stamina Band and a hearty café meal on the leader each slow it by one step: ×${bellyDrainScale(-1)} for one, ×${bellyDrainScale(-2)} for two, ×${bellyDrainScale(-3)} for all three. A Gluttony leader speeds it one step (×${bellyDrainScale(1)} alone), so Gluttony and one slow-down cancel out.`;

/** The Belly a leader's linked chain costs at each length this game allows (`BALANCE.maxLinkedMoves`). */
export const LINKED_CHAIN_BELLY_WORDS = listAnd(
    Array.from({ length: Math.max(0, BALANCE.maxLinkedMoves - 1) }, (_, i) => i + 2).map(
        moves => `${linkedChainBellyCost(moves)} for ${moves} moves`,
    ),
);

/** "500 at the Campsite, … 2,000 at the Yard": home storage by house tier. */
/**
 * Items called Gummi that are food, not IQ: anything named Gummi that is not
 * `iq-gain` (none since the Rainbow Gummi became one). Never a lookalike: the
 * Wander Gummi is no food either, and it has its own row in `LOOKALIKE_TABLE`.
 */
export const BELLY_GUMMIS: readonly ItemDef[] = Object.values(ITEM_REGISTRY)
    .filter(item => item.name.endsWith('Gummi') && item.effect.kind !== 'iq-gain' && !isLookalike(item));

/** The Belly the Rainbow Gummi restores eaten in a dungeon, from its registry row. */
function rainbowGummiBelly(): number {
    const effect = getItemDef('rainbow_gummi')?.effect;
    return effect?.kind === 'iq-gain' ? gummiDungeonBelly(effect) : 0;
}

/** The fixed IQ a special Gummi gives (`iq-gain` with `flat`), from its registry row. */
function flatIq(id: string): number {
    const effect = getItemDef(id)?.effect;
    return effect?.kind === 'iq-gain' ? effect.flat ?? 0 : 0;
}

const HOME_STORAGE_BY_TIER = HOME_TIERS.map(
    tier => `${commas(BALANCE.homeStorageStacksByTier[tier.tier])} at the ${sentenceCase(tier.id)}`,
).join(', ');

// ─── Team rank ───

export const RANK_BADGE_ART = RANK_TIERS.filter(tier => tier.badge.image).map(tier => tier.name);
export const RANK_BADGE_GLYPH = RANK_TIERS.filter(tier => !tier.badge.image).map(tier => tier.name);

/** The item the side quest a rank opens pays (`RankTier.opensQuest`), by name; none for a rank that opens no quest. */
function rankQuestItem(tier: RankTier): string | undefined {
    const item = tier.opensQuest ? getStoryQuest(tier.opensQuest)?.reward.item : undefined;
    return item && (getItemDef(item)?.name ?? item);
}

export const RANK_TABLE: WikiTable = {
    caption: 'The rank ladder: what each rank opens',
    headings: ['Rank', 'Rank points', 'Bag slots', 'Kangaskhan storage (spaces)', 'Recruit bonus', 'Trade Post stalls', 'Reward'],
    rows: RANK_TIERS.map(tier => {
        const rewards: string[] = [];
        if (tier.rewardMoney > 0) rewards.push(`${commas(tier.rewardMoney)} Poké`);
        for (const item of tier.rewardItems) {
            const name = getItemDef(item.itemId)?.name ?? item.itemId;
            rewards.push(item.qty > 1 ? `${name} ×${item.qty}` : name);
        }
        const questItem = rankQuestItem(tier);
        if (questItem) rewards.push(`a side quest that gives a ${questItem}`);
        if (tier.unlocksPhrases?.length) rewards.push(`${tier.unlocksPhrases.length} Quick Chat phrases`);
        return [
            tier.name,
            commas(tier.rpNeeded),
            String(tier.bagSlots),
            commas(tier.storageCap),
            tier.recruitBonus > 0 ? `+${percent(tier.recruitBonus)}` : 'None',
            String(stallSlotsForTier(tier.tier)),
            rewards.length > 0 ? rewards.join(', ') : 'The badge',
        ];
    }),
};

/** The difficulty stars a board notice can carry, low to high. */
const BOARD_STARS = Object.keys(BOARD_REWARD_TUNING.base).map(Number).sort((a, b) => a - b) as BoardDifficulty[];

/** The random change a notice's pay takes, its lowest and highest step. */
const JITTER_LOW = Math.min(...BOARD_REWARD_TUNING.jitterSteps);
const JITTER_HIGH = Math.max(...BOARD_REWARD_TUNING.jitterSteps);

/**
 * The RP a board notice of `star` can pay, low to high: `rollBoardReward`
 * itself, asked for every floor a notice of that star can point at (the
 * longest of its dungeons, `boardMaxTargetFloor`) and every jitter step (one draw
 * picks the step, so a stream that always answers the step's middle reaches it).
 */
export function boardRpRange(star: BoardDifficulty): readonly [number, number] {
    const steps = BOARD_REWARD_TUNING.jitterSteps;
    const paid: number[] = [];
    for (let floor = MIN_BOARD_TARGET_FLOOR; floor <= boardMaxTargetFloor(star); floor++) {
        steps.forEach((_, step) => paid.push(rollBoardReward(() => (step + 0.5) / steps.length, star, floor).rp));
    }
    return [Math.min(...paid), Math.max(...paid)];
}

/** Low and high of a list of point awards. */
const rpSpan = (points: readonly number[]): readonly [number, number] => [Math.min(...points), Math.max(...points)];

/** What a side quest pays, lowest to highest (each quest's own reward row). */
export const SIDE_QUEST_RP = rpSpan(STORY_QUESTS.map(quest => quest.reward.rp));

/** What a first clear pays, over every dungeon on the quest (`firstClearRp` at its dungeon level). */
export const FIRST_CLEAR_RP = rpSpan(DUNGEON_REGISTRY.map(def => firstClearRp(dungeonLevel(def.index))));

/**
 * What a player rescue pays, B1F to the deepest regular floor of the
 * longest dungeon (`rescueRewardRp`): a boss-floor collapse waits on that
 * floor too.
 */
export const RESCUE_RP = [rescueRewardRp(1), rescueRewardRp(MAX_DUNGEON_FLOORS)] as const;

/** The rescue's depth rule in words, read from `rescueRewardRp` and the board's floor bonus. */
export const RESCUE_RP_RULE = `${RP_AWARDS.playerRescue} on the first floor, plus ${percent(BOARD_REWARD_TUNING.floorDepthBonus)} for each floor below it that the fallen team waits on, rounded to whole points: ${rescueRewardRp(10)} on B10F, ${rescueRewardRp(MAX_DUNGEON_FLOORS)} on B${MAX_DUNGEON_FLOORS}F`;

/** "10–19", or "30" when both ends meet. */
const rpText = ([low, high]: readonly [number, number]): string => (low === high ? String(low) : `${low}–${high}`);

/** Where rank points come from, every number read from the code that pays it. */
export const RP_SOURCE_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Where rank points come from',
    headings: ['Source', 'Rank points', 'What sets it'],
    rows: [
        ...BOARD_STARS.map(star => [
            `A bulletin board job, ${star} star${star > 1 ? 's' : ''}`,
            rpText(boardRpRange(star)),
            star === BOARD_STARS[0]
                ? `${BOARD_REWARD_TUNING.base[star].rp}, plus ${percent(BOARD_REWARD_TUNING.floorDepthBonus)} for each floor below the first, then a random change from ${percent(-JITTER_LOW)} less to ${percent(JITTER_HIGH)} more. Every kind of job pays the same at the same stars and floor.`
                : `${BOARD_REWARD_TUNING.base[star].rp}, with the same floor bonus and random change.`,
        ]),
        [`A side quest (${STORY_QUESTS.length} of them)`, rpText(SIDE_QUEST_RP), 'Each quest pays its own fixed amount, more for the later ones.'],
        ['Rescuing another player', rpText(RESCUE_RP), `${RESCUE_RP_RULE}. The same for an SOS from the board and for a rescue code, at any stars.`],
        ['Clearing a dungeon for the first time', rpText(FIRST_CLEAR_RP),
            `${RP_AWARDS.firstClearBase}, plus 1 for every ${RP_AWARDS.firstClearDlDivisor} dungeon levels. Clearing it again pays nothing.`],
        ['Stealing from a Kecleon shop', `Minus up to ${BALANCE.kecleonTheftRpPenaltyCap}`,
            `${BALANCE.kecleonTheftRpPenaltyPer100} for every 100 Poké of loot, rounded up. Never below zero.`],
    ],
};

// ─── Rescues ───

const itemName = (id: string): string => getItemDef(id)?.name ?? id;

/** How long an SOS stays on the board, in hours (the board's own mirror of the server's expiry). */
export const SOS_HOURS = BALANCE.rescueJobLifetimeMs / 3_600_000;

/** The rescuer's item, as the ladder pays it: each rung once, earliest dungeons first. */
export const RESCUE_ITEM_TEXT = `${listAnd([...new Set(RESCUE_REWARD_ITEMS)].map(itemName))}, better the further into the game the dungeon is. In the earliest dungeons the Reviver Seed comes one rescue in ${BALANCE.reviverSeedSupply.rescueSeedOneIn}, and a ${itemName(BALANCE.reviverSeedSupply.rescueStandInItem)} otherwise.`;

/**
 * What collapsing costs once no rescue comes: `collapseMoneyLossPct` and
 * `collapseItemLossPct`. `takesHeld`: held items too
 * (`BALANCE.collapseTakesHeldItems`). The whole of that rule is under "Ending
 * a run" (`heldItemLossBullets`), and everything else here points there.
 */
export const collapseCostText = (takesHeld: boolean = BALANCE.collapseTakesHeldItems): string => `${BALANCE.collapseMoneyLossPct >= 1 ? 'all the Poké you carried when it fell' : `${percent(BALANCE.collapseMoneyLossPct)} of the Poké you carried when it fell`} and ${percent(BALANCE.collapseItemLossPct)} of every stack in the bag, rounded against you${takesHeld ? ', and maybe what it was holding (see “Ending a run” under Dungeons & town)' : ''}. What is left of the bag goes to storage`;
export const COLLAPSE_COST_TEXT = collapseCostText();

/** The one place that says what a collapse does to held items; nothing while it takes none. */
export function heldItemLossBullets(enabled: boolean = BALANCE.collapseTakesHeldItems): readonly string[] {
    if (!enabled) return [];
    return [
        `The same collapse can take what your own Pokémon hold. Each held item has a ${percent(BALANCE.collapseItemLossPct)} chance of being lost, and each is drawn once and by itself, for your leader and for partners that fainted on the way too. The results name every held item that was lost. It happens in the Pit and in a raid as well, but not in a story run, a Daily or Weekly run or the dojo, and not when you clear a dungeon, walk out or are blown out of a raid by the wind.`,
        'An item that changes a Pokémon’s form can be lost as well, and a single one in the bag always is. Its Pokémon is then in its ordinary form again. You never lose a Pokémon: two that were fused are two again, each with everything it had.',
        'While your team waits for a rescue nothing is lost, and what it holds stays with it. If you withdraw the SOS or nobody comes, the same chance applies then.',
    ];
}

/** An SOS on the board, from the collapse to the revived team (`maybePostRescue`, the bulletin board, `resolveRescueStatus`). */
export const SOS_STEPS = {
    caption: 'An SOS on the board, from the collapse to the rescue',
    steps: [
        { label: 'The team collapses', detail: 'Your leader faints in a dungeon on the quest and the run stops. There is no SOS from the Pit, a raid or the dojo.' },
        { label: 'Post an SOS', detail: 'Signed in, you can post an SOS to the bulletin board instead of going home: for anyone, or for your friends only. You may offer one item from your bag or storage as thanks.' },
        { label: 'A rescuer takes it', detail: 'Another player takes your SOS from the board. Only a player who has opened that dungeon sees it.' },
        { label: 'Into the same dungeon', detail: 'They play your run again from its seed, so the floors are the ones you saw.' },
        { label: 'They reach your team', detail: 'Your team waits on the floor where it fell, or the last floor before the boss if it fell there.' },
        { label: 'Your team is revived', detail: 'The game tells you in town, and your team carries on from that floor, every member at full HP and PP.' },
    ],
} as const;

/** What an SOS costs and pays on each side, every number read from the code that pays it. */
export const RESCUE_SIDES_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'An SOS: what each side gets and loses',
    headings: ['When', 'The fallen team', 'The rescuer'],
    rows: [
        ['While the SOS is up',
            'The bag and the Poké you carried stay with your team, and nothing is lost yet. An item you offered is set aside and cannot be used.',
            'Must set out soon after taking the SOS, or it goes back on the board. Once they set out, the claim lasts some hours. Giving it up puts it back for someone else, and they cannot take that SOS again.'],
        ['When the rescue lands',
            'Your team carries on from the floor where it fell, rested, with its bag and the Poké it went down with. Poké you earned meanwhile goes to the Persian Bank when you resume.',
            `Rank points by how deep your team fell (${RESCUE_RP_RULE}), the item you offered, and one item more: ${RESCUE_ITEM_TEXT} No Poké.`],
        ['After the rescue',
            `You may send a thank-you as well: one item, or up to ${commas(RESCUE_THANKS_POKE_CAP)} Poké.`,
            'Is paid when back in the square, and finds the thank-you there the next time.'],
        ['If nobody comes',
            `After ${SOS_HOURS} hours the SOS expires. Your team is carried home and loses ${COLLAPSE_COST_TEXT}. An offered item comes back to storage whole.`,
            'Nothing.'],
        ['If you withdraw the SOS',
            'The same as when nobody comes.',
            'The rescue is called off.'],
    ],
};

/** A rescue code, start to finish (`rescue-code.service.ts`): no board, no account, no connection. */
export const RESCUE_CODE_STEPS = {
    caption: 'A rescue by code, from the collapse to the all-clear',
    steps: [
        { label: 'The team collapses', detail: 'Signed out, or when the board cannot take your SOS, the game gives you a rescue code instead. A board SOS shows its code too.' },
        { label: 'Share the code', detail: `${RESCUE_CODE_LENGTH} letters and digits, sent any way you like.` },
        { label: 'A friend types it in', detail: 'The game builds the same dungeon from it. A typo is caught and refused, and so is a code for a dungeon your friend has not opened.' },
        { label: 'They reach your team', detail: 'On the same floor as a board rescue.' },
        { label: 'The all-clear code', detail: 'Your friend gets a code back and sends it to you.' },
        { label: 'Type the all-clear in', detail: 'Your team carries on from the floor where it fell, rested, as after a board rescue.' },
    ],
} as const;

/**
 * The shortcuts on long rescues (doc 105 §10), every number from the rule's
 * own table. None while they are off.
 */
export function rescueShortcutBullets(enabled: boolean = BALANCE.rescueShortcuts.enabled): readonly string[] {
    if (!enabled) return [];
    const { firstRankTier, lastRankTier, baseChancePercent, chancePercentPerTier, floorsPerRoll, minSkip, maxSkip } = RESCUE_SHORTCUTS;
    const { clearsToOpen, clearsPerTier } = BALANCE.rescueShortcuts;
    const rank = RANK_TIERS.find(({ tier }) => tier === firstRankTier)?.name;
    const most = Math.round(rescueShortcutChance(lastRankTier) * 100);
    return [
        `On a rescue deeper than B${floorsPerRoll}F, in a dungeon you have cleared, a team sometimes finds a shortcut at the stairs. It skips ${minSkip} to ${maxSkip} floors. You always walk at least half of the way.`,
        `You find shortcuts from ${rank} rank up, or at any rank in a dungeon you have cleared ${clearsToOpen} times. There is one chance for every ${floorsPerRoll} floors above the rescue, and each is ${baseChancePercent}% to start with. Every rank above ${rank} adds ${chancePercentPerTier} points, and so do every ${clearsPerTier} clears of that dungeon after the first ${clearsToOpen}, up to ${most}%.`,
        'In a party, everybody must have cleared the dungeon, and the rank and clears of the player who set out count. A dungeon you cleared before the game began to count starts at 1 clear.',
    ];
}

/** The file behind `rescueShortcutBullets`: the reader sees a section's sources, so it waits for the switch too. */
export function rescueShortcutSources(enabled: boolean = BALANCE.rescueShortcuts.enabled): readonly string[] {
    return enabled ? ['src/app/features/dungeon/lib/rescue-shortcut/rescue-shortcut.ts'] : [];
}

// ─── Town features ───

/** Names for the story beats the town gates read; anything else stays vague. */
const BEAT_NAMES: Record<string, string> = {
    'square.charter': 'recovering the guild’s Charter',
    'act1.guild-induction': 'joining the guild',
    'act1.first-graypatch': 'finding the first graypatch on Mt. Thunder',
};

function gateText(gate: {
    kind: string;
    of?: readonly unknown[];
    beat?: string;
    dungeonId?: string;
    tier?: number;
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
        case 'region': return 'traveling to a new region';
        case 'token': return `${gate.count} gang tokens`;
        case 'key': return 'a key item';
        case 'all': return (gate.of ?? []).map(g => gateText(g as { kind: string })).join(' and ');
        case 'any': return (gate.of ?? []).map(g => gateText(g as { kind: string })).join(' or ');
        default: return gate.kind;
    }
}

/** Names for the town-feature ids. The spec fails on an id with no name. */
const TOWN_FEATURE_NAMES: Record<string, string> = {
    chat: 'Talking to other players',
    pond: 'Whiscash Pond',
    yard: 'The Play Yard',
    dojo: 'The dojo',
    plot: 'Your own plot',
    post: 'The Trade Post',
    restaurant: "Spinda's Café",
    oldwell: 'The Old Well',
};

/** How a town feature opens, in words: its unlock, or its slow path (`TOWN_FEATURES`). */
export function townFeatureOpens(id: TownFeatureId): string {
    const feature = TOWN_FEATURES.find(f => f.id === id);
    if (!feature) return 'a story moment';
    const usual = gateText(feature.unlock);
    const slow = gateText(feature.slowPath);
    return usual === slow ? usual : `${usual}, or ${slow}`;
}

export const TOWN_FEATURE_TABLE: WikiTable = {
    caption: 'Places to unlock in town',
    headings: ['Place', 'How to unlock it'],
    rows: TOWN_FEATURES.map(feature => [
        TOWN_FEATURE_NAMES[feature.id] ?? feature.id,
        sentenceCase(townFeatureOpens(feature.id)),
    ]),
};

// ─── Player trade ───

const CATEGORY_PHRASE: Readonly<Record<ItemCategoryId, string>> = {
    food: 'food',
    berry: 'berries',
    seed: 'seeds',
    orb: 'orbs',
    drink: 'drinks',
    tm: 'TMs',
    throwable: 'throwing items',
    held: 'held items (Mega stones and evolution items too)',
    furniture: 'furniture',
    material: 'crafting materials',
    tool: 'tools',
    key: 'Keys and Link Boxes',
    box: 'deposit boxes and Treasure Boxes',
    egg: 'Eggs',
    exclusive: 'exclusive items',
};

export const TRADE_YES = (Object.keys(TRADE_CATEGORY_RULES) as ItemCategoryId[])
    .filter(category => TRADE_CATEGORY_RULES[category] === 'yes')
    .map(category => CATEGORY_PHRASE[category]);
export const TRADE_NEVER = (Object.keys(TRADE_CATEGORY_RULES) as ItemCategoryId[])
    .filter(category => TRADE_CATEGORY_RULES[category] !== 'yes')
    .map(category => CATEGORY_PHRASE[category]);

// ─── Crafting ───

/** The stations as en.json names them; the spec checks it. */
export const CRAFT_STATION_NAMES: Readonly<Record<CraftStationId, string>> = {
    table: 'Woodwork',
    anvil: 'Metal',
    spinning: 'Yarn',
    loom: 'Weaving',
    sewing: 'Sewing',
    potter: 'Clay and glass',
};

/**
 * How each material Electivire's TM page asks for is made, read off
 * `CRAFT_RECIPES` through the page's own shortfall walk (an empty purse is
 * short of everything), so a crafted input such as the Nails' Iron Ingot is
 * named too. Raw finds (Wood, Iron Ore) have no recipe and end the walk.
 */
const TM_MATERIAL_SOURCES = tmShortfall(Object.values(BALANCE.tmSupply.tutorCost), new Map());
export const TM_MATERIAL_ROUTE: readonly string[] = TM_MATERIAL_SOURCES.map(source =>
    `${itemName(source.itemId)} from ${listAnd(source.inputs.map(input => itemName(input.itemId)))}`);
/** The materials whose recipe a scroll teaches first. */
export const TM_SCROLL_MATERIALS: readonly string[] = TM_MATERIAL_SOURCES
    .filter(source => source.learn === 'scroll')
    .map(source => itemName(source.itemId));

/** The "Relearning and linking moves" paragraph on the TM page, or none while the page is off. */
export const TM_TUTOR_PARAGRAPHS: readonly string[] = BALANCE.tmSupply.tutorEnabled
    ? [`Electivire’s TM page teaches any move a TM teaches, if the Pokémon can learn it, with no disc. He takes crafted materials, never Poké, by the disc’s tier: ${TM_TUTOR_PRICE_WORDS}. They are made at the Crafting Table: ${listAnd(TM_MATERIAL_ROUTE)}. ${TM_SCROLL_MATERIALS.length ? `A recipe scroll teaches the ${listAnd(TM_SCROLL_MATERIALS)} recipes first. ` : ''}When you are short, the page names what is missing and where it is made.`]
    : [];

/** The Pit's rest floors (doc 97): the range the gate says too, never which floor. None while they are off. */
export const PIT_REST_BULLETS: readonly string[] = BALANCE.pitRest.enabled
    ? [`Every ${BALANCE.pitRest.minGapFloors} to ${BALANCE.pitRest.maxGapFloors} floors the Pit has a rest floor: one small room with no wild Pokémon, items, traps, weather or wind. Which floor it is changes from run to run. The wild Pokémon it would have held wait on the next floor, which has ${BALANCE.pitRest.foesAfterRest} times as many as usual.`]
    : [];

/** The relearner in the Pit's own topic: his price and his limit, short. `PIT_TUTOR_PARAGRAPHS` says the rest. */
export const PIT_KEEPER_BULLETS: readonly string[] = BALANCE.pitRest.enabled
    ? [`Electivire waits on each rest floor. He teaches a Pokémon a level-up move it could already know at the level it has reached in there, for ${commas(BALANCE.pitRest.relearnCost)} Poké from what you carry. Each player can buy ${countOf(BALANCE.pitRest.movesPerRun, 'move')} a run, and it lasts for that run only.`]
    : [];

/**
 * The Pit's restock, and what a resumed run leaves in town (doc 104 §6): how
 * often, never which floor. None while the bag limits are off.
 */
export function pitRestockBullets(): string[] {
    if (!BALANCE.bagLimits.enabled) return [];
    const every = BALANCE.pitRest.restockEveryFloors;
    return [
        ...(BALANCE.pitRest.enabled
            ? [`Past floor ${every} there is one restock in every ${every} floors. On one of the rest floors there, Kangaskhan stands beside Electivire and lets each player fill each item back up to one stack from their own storage, the most a new run sets out with, and put in as much as storage holds. A bag that has found more than a stack keeps it all, and only gets no more. What you store frees bag slots for what you take. You pick everything first and confirm once.`]
            : []),
        'If you rest and leave a Pit run, it keeps the bag it had. A resumed Pit run does not bring in what is in your town bag.',
    ];
}

/**
 * The Pit's mini bosses (doc 103 §2), opening on the panel's own line. None
 * while they are off, or while no new run is in the order of the day, whose
 * runs alone have them (`DungeonRunService.miniBosses`).
 */
export function pitMiniBossBullets(mini: typeof BALANCE.pitMiniBoss = BALANCE.pitMiniBoss): readonly string[] {
    if (!mini.enabled || !BALANCE.pitOrder.enabled) return [];
    return [
        `Every ${mini.intervalFloors} floors a mini boss guards the stairs, on a floor of its own, except on every ${PIT_BOSS_INTERVAL}th floor, where a trial’s shiny legendary waits. The floor is one arena with the look and the weather of the dungeon you have just come through, with no other wild Pokémon and nothing lying on it.`,
        `The mini boss is one of the strongest wild Pokémon of the floors just above, never a legendary, up to ${mini.levelBonus} levels over what the depth gives and with more HP, and more again for each partner or teammate in the run.`,
        `The stairs are shut until the mini boss is beaten. Then each player on the floor gets ${commas(mini.poke)} Poké and ${mini.items === 1 ? 'an item' : `${mini.items} items`}. The Poké goes with what you found in the run, and a collapse loses it the same way. An item with no room in the bag waits in town. Once beaten, the mini boss stays gone and pays nothing more, after a reload too.`,
        'Sometimes a beaten mini boss asks to join you. If you say yes, it goes to storage.',
        'A rest floor is never on a mini boss’s floor. The wild Pokémon that wait after a rest floor skip a mini boss’s floor and stand on the one below it.',
    ];
}

/** What the registered kinds say of a mini boss, which counts as a boss (doc 103 §2.3). Nothing while there are none. */
export function pitMiniBossSealWords(): string {
    return pitMiniBossBullets().length > 0 ? ' (but a mini boss that joins you counts as a boss, and can be registered)' : '';
}

/** The Pit's order of the day (doc 106 §7), or none while its dungeons come in the main quest's order. */
export function pitOrderBullets(enabled: boolean = BALANCE.pitOrder.enabled): readonly string[] {
    return enabled
        ? ['Every day the Pit has a new order of dungeons, the same for everybody. A run keeps the order of the day it began on. The floor sets how strong the Pokémon are: a Dragonite near the top is a mild one, and a Magikarp far down is tougher than usual.']
        : [];
}

/**
 * The level a shiny of the Pit joins at (`pitShinyJoinLevel`), in words. It
 * reads the main quest's order on every run, so in the order of the day it is
 * no longer the level of the dungeon the player sees.
 */
export function pitShinyLevelWords(enabled: boolean = BALANCE.pitOrder.enabled): string {
    return enabled ? 'at a low level that goes up as you go deeper' : 'at the level of the dungeon that floor copies';
}

/** The move picker on the Pit's panel (doc 97 §4). The rest floors' switch does not touch it. */
export const PIT_PICKER_BULLETS: readonly string[] = [
    `Before you enter, Choose Pit moves on the Pit’s panel lets you pick up to ${MAX_MOVES} moves for each team member, for free, from what its species can know by level ${PIT_ENTRY_LEVEL}. A species that knows ${MAX_MOVES} moves or fewer by then has nothing to choose. With no pick, a Pokémon keeps its own moves if it could know them all by then, and otherwise goes in with the moves of that level.`,
    'Your picks are remembered on your device. In a party, each player picks for their own Pokémon, and your pick also counts when you follow a teammate in. A Pit run already under way keeps the moves it has.',
];

/** The Pit's relearner, or none while the rest floors are off. */
export const PIT_TUTOR_PARAGRAPHS: readonly string[] = BALANCE.pitRest.enabled
    ? [`On a rest floor of the ${PIT_NAME}, Electivire also teaches a level-up move back in the middle of a run, for ${commas(BALANCE.pitRest.relearnCost)} Poké from what you carry. He sells status moves, and attacks of power ${BALANCE.pitRest.maxMovePower} or less with all their hits added up. Each player can buy ${BALANCE.pitRest.movesPerRun} in one run. The move lasts for that run only: your Pokémon at home does not learn it.`]
    : [];

/** The wardrobe pieces a recipe makes, as en.json names them (`story.wardrobe.*`); the spec checks every one. */
export const CRAFT_WEARABLE_NAMES: Readonly<Record<string, string>> = {
    'bloom-crown': 'Bloom crown',
    'knit-beanie': 'Knit bobble hat',
    'feather-headband': 'Feather headband',
    'shell-necklace': 'Shell necklace',
    'cloth-scarf': 'Woven scarf',
    'scarf-red': 'Red scarf',
    'scarf-striped': 'Striped scarf',
    beanie: 'Beanie',
    'flower-lei': 'Flower lei',
    'neck-bandana': 'Neck bandana',
    'bandana-head': 'Head bandana',
    'leaf-hat': 'Leaf hat',
    'pith-helmet': 'Pith helmet',
    'feather-pin': 'Feather pin',
    'flower-crown': 'Flower crown',
    'bell-collar': 'Bell collar',
    'clover-pin': 'Clover pin',
    goggles: 'Goggles',
    'round-glasses': 'Round glasses',
    'pecha-scarf-look': 'Pecha Scarf look',
    'defense-scarf-look': 'Defense Scarf look',
    'power-band-look': 'Power Band look',
    'special-band-look': 'Special Band look',
    'zinc-band-look': 'Zinc Band look',
    'xray-specs-look': 'X-Ray Specs look',
    'insomniscope-look': 'Insomniscope look',
    'guild-badge': 'Guild badge',
    'explorer-hat': 'Explorer hat',
    'ribbon-bow': 'Ribbon bow',
};

/** Every recipe there is for a player. */
const RECIPES_OFFERED = offeredCraftRecipes();

const recipeOutputName = (recipe: CraftRecipeDef): string =>
    recipe.output.kind === 'accessory'
        ? CRAFT_WEARABLE_NAMES[recipe.output.id] ?? recipe.output.id
        : recipe.output.name ?? getItemDef(recipe.output.id)?.name ?? recipe.output.id;

export const STARTER_RECIPES: readonly string[] = RECIPES_OFFERED
    .filter(recipe => recipe.learn === 'starter')
    .map(recipeOutputName);

/** "Level 2 takes 8 Wood, 4 Iron Ore and 6 Clay." */
const upgradeSentence = (upgrade: (typeof CRAFT_TABLE_UPGRADES)[number]): string =>
    `Level ${upgradeLevelOf(upgrade)} takes ${listAnd(upgrade.inputs.map(input => `${input.qty} ${getItemDef(input.itemId)?.name ?? input.itemId}`))}.`;

/** What the story's recipes make, in the order the recipe table lists them (doc 53 §15). */
export const STORY_RECIPES: readonly string[] = RECIPES_OFFERED
    .filter(recipe => recipe.learn === 'story')
    .map(recipeOutputName);

/** What teaches a recipe besides a scroll, where anything does. */
const TAUGHT_RECIPES = STORY_RECIPES.length
    ? `The story teaches you these as it goes on: ${listAnd(STORY_RECIPES)}. No scroll teaches them. `
    : '';

export const CRAFT_STATION_TABLE: WikiTable = {
    caption: 'What the Crafting Table makes',
    headings: ['Kind of work', 'Table level', 'Recipes', 'Known from the start'],
    rows: CRAFT_STATIONS.map(station => {
        const recipes = RECIPES_OFFERED.filter(recipe => recipe.station === station);
        return [
            CRAFT_STATION_NAMES[station],
            [...new Set(recipes.map(craftLevelOf))].sort().join(' or '),
            String(recipes.length),
            String(recipes.filter(recipe => recipe.learn === 'starter').length),
        ];
    }),
};

/** Tools no recipe asks for yet. The Watering Can is the garden's. */
export const UNUSED_TOOLS: readonly string[] = Object.values(ITEM_REGISTRY)
    .filter(item => item.category === 'tool' && item.id !== WATERING_CAN_ID && !item.formeFor)
    .filter(item => !RECIPES_OFFERED.some(recipe => recipe.tools?.includes(item.id)))
    .map(item => item.name)
    .sort((a, b) => a.localeCompare(b));

const materialNames = (ids: readonly string[]): string =>
    ids.map(id => getItemDef(id)?.name ?? id).join(', ') || '—';

export const HAUL_TABLE: WikiTable = {
    caption: 'Materials a clear brings home, by kind of place. A dungeon of several kinds draws from each.',
    headings: ['Kind of place', 'Common', 'Less common', 'Rare'],
    rows: Object.entries(BALANCE.crafting.haul.table).map(([tag, bands]) => [
        sentenceCase(tag),
        materialNames(bands.common),
        materialNames(bands.uncommon),
        materialNames(bands.rare),
    ]),
};

/**
 * A scroll recipe as the table names it: what it makes, and when two
 * recipes make the same thing (String from wool, String from plant fiber),
 * what this one is made from.
 */
export function scrollRecipeName(recipe: CraftRecipeDef): string {
    const name = recipeOutputName(recipe);
    const twins = RECIPES_OFFERED.filter(other => recipeOutputName(other) === name);
    return twins.length < 2
        ? name
        : `${name} (from ${recipe.inputs.map(input => getItemDef(input.itemId)?.name ?? input.itemId).join(' and ')})`;
}

/**
 * Every dungeon whose clears can teach a recipe, with each recipe its scrolls
 * can teach (Discord, 2026-12: "which recipes can drop in which dungeon
 * specifically"). Read from the pick itself (`scrollRecipesFor`, what
 * `haulFor` draws from with nothing known yet), so the table cannot list a
 * recipe the dungeon never teaches. It lists what CAN drop, never the odds of
 * one. The Pit is no registry dungeon and pays no haul, so it has no row; nor
 * does a dungeon that could teach nothing.
 */
export const RECIPE_SCROLL_TABLE: WikiTable = {
    caption: `The recipes each dungeon’s clears can teach. A clear that teaches one picks it at random from those you do not know yet.`,
    headings: ['Dungeon', 'Kind of place', 'Recipes', 'Which recipes'],
    rows: DUNGEON_REGISTRY
        .map(def => ({ def, recipes: scrollRecipesFor(def.themeTags).map(scrollRecipeName) }))
        .filter(({ recipes }) => recipes.length > 0)
        .map(({ def, recipes }) => [
            dungeonName(def.id),
            def.themeTags.map(sentenceCase).join(', '),
            String(recipes.length),
            [...recipes].sort((a, b) => a.localeCompare(b)).join(', '),
        ]),
    wholeWords: true,
};

// ─── Marowak's Colosseum ───

const COLOSSEUM = BALANCE.colosseum;

const colosseumBoutName = (bout: number): string => (bout === FINAL_BOUT ? 'The Final' : `Bout ${bout + 1}`);

/** The turn limit of an army bout: no bout fields more than `teamCap` a side. */
export const COLOSSEUM_TURN_LIMIT = COLOSSEUM.teamCap * 2 >= COLOSSEUM.turnLimitLargeFromBodies
    ? COLOSSEUM.turnLimitLarge
    : COLOSSEUM.turnLimit;

const COLOSSEUM_BOUTS = Array.from({ length: COLOSSEUM.bouts }, (_, bout) => bout);

const COLOSSEUM_PURSE_MAX = COLOSSEUM.prizes.slice(0, FINAL_BOUT).reduce((sum, prize) => sum + prize, 0);

/** Bouts won in a row before the purse beats the entry fee, or null. */
export const COLOSSEUM_BREAK_EVEN = ((): number | null => {
    let purse = 0;
    for (let bout = 0; bout < FINAL_BOUT; bout++) {
        purse += COLOSSEUM.prizes[bout] ?? 0;
        if (purse > COLOSSEUM.entryFee) return bout + 1;
    }
    return null;
})();

/** Which sizes of your own Pokémon fit at which pick (`ownSizeLimit`; bouts are 0-based there, 1-based here). */
export const COLOSSEUM_OWN_SIZES = ((): string => {
    const { mid, giants } = COLOSSEUM.recruitTierFrom;
    const midBouts = Array.from({ length: giants - mid }, (_, i) => String(mid + i + 1));
    return `under ${COLOSSEUM.ownSizeBelow.small} as your starter, under ${COLOSSEUM.ownSizeBelow.mid} before `
        + `${midBouts.length === 1 ? 'bout' : 'bouts'} ${listAnd(midBouts)}, and any size from bout ${giants + 1}`;
})();

/** The most a run can pay (`runCeiling`). */
export const COLOSSEUM_RUN_CEILING = COLOSSEUM_PURSE_MAX * COLOSSEUM.finalBetMultiple + COLOSSEUM.finalPrize;

export const COLOSSEUM_CARD_TABLE: WikiTable = {
    caption: 'The card. Your army fights at its bout’s level; the opponent averages the level shown.',
    headings: ['Bout', 'Your army', 'Opponent', 'Your level', 'Opponent level', 'Pit (tiles)', 'A win pays'],
    rows: COLOSSEUM_BOUTS.map(bout => {
        const [w, h] = COLOSSEUM.pits[bout]!;
        return [
            colosseumBoutName(bout),
            String(Math.min(COLOSSEUM.teamCap, COLOSSEUM.armyCap[bout]!)),
            String(Math.min(COLOSSEUM.teamCap, COLOSSEUM.opponentCap[bout]!)),
            String(COLOSSEUM.armyLevel[bout]),
            `about ${opponentLevelFor(bout)}`,
            `${w} × ${h}`,
            bout === FINAL_BOUT
                ? `${commas(COLOSSEUM.finalPrize)} P bonus`
                : `${commas(COLOSSEUM.prizes[bout] ?? 0)} P to the purse`,
        ];
    }),
};

export const COLOSSEUM_END_TABLE: WikiTable = {
    caption: 'How a run ends. The entry fee comes back only on a card Marowak calls off.',
    headings: ['End', 'When', 'Pays'],
    rows: [
        ['Champion', 'You win the Final.', `The purse plus ${commas(COLOSSEUM.finalPrize)} P. With the bet: the purse ${COLOSSEUM.finalBetMultiple === 2 ? 'twice over' : `${COLOSSEUM.finalBetMultiple} times over`}, plus ${commas(COLOSSEUM.finalPrize)} P.`],
        ['Cash out', 'You choose it before a bout.', 'The purse.'],
        ['Final drawn', 'The Final ends level.', 'The purse (a bet is handed back).'],
        ['Final lost, with the bet', 'You lose the Final after staking the purse.', 'Nothing.'],
        ['Final lost', 'You lose the Final without the bet, with a heart left.', 'The purse.'],
        ['Out of hearts', 'You lose your last heart.', `${percent(COLOSSEUM.bustKeepShare)} of the purse, rounded down.`],
        ['Called off', 'An update changed the card during your run.', 'The purse and the entry fee.'],
    ],
};

/** The four looks Renown opens, in the order they open. */
export const COLOSSEUM_RENOWN_TABLE: WikiTable = {
    caption: 'What Renown opens. Each look is yours for good.',
    headings: ['Renown', 'Look', 'What it is'],
    rows: [
        [String(COLOSSEUM.renownSteps.flags), 'Flag colors', 'Pick the color of the flags around your arena.'],
        [String(COLOSSEUM.renownSteps.medal), 'Arena Medal', 'A necklace piece for your Pokémon. Put it on in the Wardrobe.'],
        [String(COLOSSEUM.renownSteps.fans), 'Your starter’s fans', 'A block of your starter’s species in the front seats of your arena. Turn them on or off.'],
        [String(COLOSSEUM.renownSteps.laurel), 'Champion’s Laurel', 'A hat for your Pokémon. Put it on in the Wardrobe.'],
    ],
};

function kitRolls(rolls: Readonly<Partial<Record<KitRarity, readonly [number, number]>>>, sign = '+'): string {
    return (['common', 'uncommon', 'rare'] as const)
        .filter(rarity => rolls[rarity])
        .map(rarity => `${sign}${rolls[rarity]![0]}–${rolls[rarity]![1]}% (${rarity})`)
        .join(', ');
}

const KIT_ROLLS = COLOSSEUM.pieceRolls;

/** Each offered kit piece's name and effect. The spec holds ids to `OFFERED_KIT_TEMPLATES` and names to en.json. */
export const COLOSSEUM_KIT_PIECES: Readonly<Record<string, { name: string; effect: string }>> = {
    muscleBand: { name: 'Muscle Band', effect: `Attack ${kitRolls(KIT_ROLLS.stat)}.` },
    wiseGlasses: { name: 'Wise Glasses', effect: `Sp. Atk ${kitRolls(KIT_ROLLS.stat)}.` },
    defenseScarf: { name: 'Defense Scarf', effect: `Defense ${kitRolls(KIT_ROLLS.stat)}.` },
    zincBand: { name: 'Zinc Band', effect: `Sp. Def ${kitRolls(KIT_ROLLS.stat)}.` },
    oranCharm: { name: 'Oran Charm', effect: `Max HP ${kitRolls(KIT_ROLLS.hp)}.` },
    leftovers: { name: 'Leftovers', effect: `Each fighter heals a share of its max HP every turn: ${kitRolls(KIT_ROLLS.regen, '')}.` },
    typeBoost: { name: 'Type items (Charcoal, Mystic Water and the rest)', effect: `Fighters of the item’s type: Attack and Sp. Atk ${kitRolls(KIT_ROLLS.type)}.` },
    rallyFlag: { name: 'Rally Flag', effect: `Attack and Sp. Atk for each fighter past the first ${COLOSSEUM.swarmFrom}: ${kitRolls(KIT_ROLLS.swarm)}.` },
    choiceBand: { name: 'Choice Band', effect: `Attack +${COLOSSEUM.choicePct}%, but each fighter repeats its first move.` },
    choiceSpecs: { name: 'Choice Specs', effect: `Sp. Atk +${COLOSSEUM.choicePct}%, but each fighter repeats its first move.` },
    focusSash: { name: 'Focus Sash', effect: 'Each fighter survives its first knockout blow with 1 HP.' },
    lumBerry: { name: 'Lum Berry', effect: 'Your side cannot be put to sleep, poisoned, burned, paralyzed, frozen or confused.' },
    quickClaw: { name: 'Quick Claw', effect: 'Your side acts before every fighter as fast as it.' },
    tm: { name: 'TM (a move)', effect: `Each fighter swaps its weakest move for one of ${COLOSSEUM.tutorMoves.length} strong attacks (${listAnd(COLOSSEUM.tutorMoves)}).` },
    reviverSeed: { name: 'Reviver Seed', effect: `The first ${percent(COLOSSEUM.reviveShare)} of your side to faint (at least one) get up once with ${COLOSSEUM.reviveHpPct}% HP.` },
    callForBackup: { name: 'Call for Backup', effect: `${COLOSSEUM.reinforceRare} more fighter joins at the bell: a copy of your strongest (highest level, then highest base stats). A side holds at most ${COLOSSEUM.teamCap}, so a full side gets none.` },
    linkCable: { name: 'Link Cable', effect: 'Every fighter that can evolve fights evolved.' },
    teraShard: { name: 'Tera Shard', effect: 'Your side turns the one type that best resists the other side’s moves.' },
    heatRock: { name: 'Heat Rock', effect: 'The bout is fought in harsh sunlight, for both sides.' },
    dampRock: { name: 'Damp Rock', effect: 'The bout is fought in the rain, for both sides.' },
    sacredAsh: { name: 'Sacred Ash', effect: `Every fighter gets up once after fainting, with ${COLOSSEUM.sacredAshHpPct}% HP.` },
    rescueTeam: { name: 'Rescue Team', effect: `${COLOSSEUM.reinforceLegendary} more fighters join at the bell: copies of your strongest (highest level, then highest base stats). A side holds at most ${COLOSSEUM.teamCap}, so only as many join as there is room for.` },
    soulDew: { name: 'Soul Dew', effect: `Attack, Sp. Atk, Defense and Sp. Def +${COLOSSEUM.soulDewPct}% each.` },
    wishingStar: { name: 'Wishing Star', effect: 'The Quick Claw, the Lum Berry and the Focus Sash in one.' },
};

const RARITY_NAMES: Readonly<Record<KitRarity, string>> = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', legendary: 'Legendary' };

export const COLOSSEUM_KIT_TABLE: WikiTable = {
    caption: 'Kit pieces. A plain piece rolls its number when offered. Every piece works on your whole army.',
    headings: ['Piece', 'Rarity', 'What it does'],
    rows: OFFERED_KIT_TEMPLATES.map(template => {
        const piece = COLOSSEUM_KIT_PIECES[template.id];
        const rarities = template.rarities.map(r => RARITY_NAMES[r]);
        return [
            piece?.name ?? template.id,
            rarities.length > 1 ? `${rarities[0]} to ${rarities[rarities.length - 1]!.toLowerCase()}` : rarities[0] ?? '—',
            piece?.effect ?? '—',
        ];
    }),
};

const COLOSSEUM_TOKEN_EFFECTS: Readonly<Record<ConsumableId, string>> = {
    blast_seed: `${COLOSSEUM.blastSeedPct}% of the target’s max HP as damage.`,
    sleep_seed: 'Puts it to sleep. A hit may wake it.',
    stun_seed: 'Paralyzes it.',
    heal_seed: `Cures its conditions and heals ${COLOSSEUM.healSeedPct}% of its max HP.`,
    violent_seed: `Attack and Sp. Atk up ${COLOSSEUM.violentSeedStages} stages for the bout.`,
    reviver_seed: `If it faints this bout, it gets up once with ${COLOSSEUM.reviverSeedHpPct}% HP.`,
    slumber_orb: 'Puts them to sleep.',
    petrify_orb: 'Petrifies them until each is hit.',
    totter_orb: 'Confuses them.',
    all_protect_orb: `Protects them from every attack for ${COLOSSEUM.allProtectTurns === 1 ? 'that turn' : `${COLOSSEUM.allProtectTurns} turns`}.`,
};

const ORB_SIZE = COLOSSEUM.orbRadius * 2 + 1;

export const COLOSSEUM_TOKEN_TABLE: WikiTable = {
    caption: 'Seeds and orbs in the Colosseum. They belong to the run, not your bag.',
    headings: ['Token', 'Aimed at', 'Effect', 'A stall stack'],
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

/** The weekly raid's rotation, in order, from the schedule api-time and the game share. */
const RAID_ROTATION_TABLE: WikiTable = {
    caption: 'The raid rotation, one legendary a week, then round again',
    headings: ['Week', 'Legendary', 'Looks like'],
    rows: RAID_SCHEDULE.map((raid, i) => [
        String(i + 1),
        raid.boss,
        DUNGEON_REGISTRY.find(d => d.id === raid.sourceDungeonId)?.displayName ?? raid.sourceDungeonId,
    ]),
};

// ─── Growing flowers ───

const GROWTH = BALANCE.gardenGrowth;
const GARDEN = BALANCE.gardenV2;

/** Hours as the page says them: whole, or to one decimal (a third of 21 is 7, of 20 is 6.7). */
export const hoursText = (hours: number): string => String(Math.round(hours * 10) / 10);

/** A stage in words, as a player sees it on the plot. */
export const FLOWER_STAGE_WORDS: Readonly<Record<FlowerStage, string>> = {
    seed: 'dirt mound', sprout: 'sprout', bud: 'bud', bloom: 'bloom', wilted: 'wilt',
};

/** Hours after planting each rung starts for a flower on the default growing time (`stageFraction`). */
export const FLOWER_STAGE_HOURS: Readonly<Record<'seed' | 'sprout' | 'bud' | 'bloom', number>> = {
    seed: stageFraction('seed') * GROWTH.growHours,
    sprout: stageFraction('sprout') * GROWTH.growHours,
    bud: stageFraction('bud') * GROWTH.growHours,
    bloom: stageFraction('bloom') * GROWTH.growHours,
};

/** How long a picked bloom takes to open again: the rest of the way from the rung a pick drops it to. */
export const PICK_REGROW_HOURS = (stageFraction('bloom') - stageFraction(GARDEN.pickRegrowStage)) * GROWTH.growHours;

/** Species whose own `growHours` is longer than the default. None today; the page names any that appear. */
export const SLOW_FLOWER_SPECIES: readonly { id: string; hours: number }[] = Object.values(FLOWER_SPECIES_DEFS)
    .filter(def => def.growHours !== undefined && def.growHours > GROWTH.growHours)
    .map(def => ({ id: def.id, hours: def.growHours! }));

export const FLOWER_GROW_TIME_SENTENCE = SLOW_FLOWER_SPECIES.length === 0
    ? `Every species takes the same ${hoursText(GROWTH.growHours)} hours from seed to bloom.`
    : `Most species take ${hoursText(GROWTH.growHours)} hours from seed to bloom. ${sentenceCase(listAnd(
        SLOW_FLOWER_SPECIES.map(s => `${s.id} takes ${hoursText(s.hours)}`)))}, and its stages come at the same thirds of that time.`;

export const FLOWER_STAGE_TABLE: WikiTable = {
    caption: `A flower’s stages, on the ${hoursText(GROWTH.growHours)}-hour clock with no watering`,
    headings: ['Stage', 'Starts', 'What you see'],
    rows: [
        ['Dirt mound', 'At planting', 'A little mound of dirt where the seed went in.'],
        ['Sprout', `${hoursText(FLOWER_STAGE_HOURS.sprout)} hours`, 'A green sprout out of the mound.'],
        ['Bud', `${hoursText(FLOWER_STAGE_HOURS.bud)} hours`, 'A stem with a closed bud.'],
        ['Bloom', `${hoursText(FLOWER_STAGE_HOURS.bloom)} hours`, 'Open and in full color. It can be picked, and it can breed.'],
        ['Wilt', `${BALANCE.flowerWiltDays} dry days in bloom`, 'Pale and drooping. Water brings it back.'],
    ],
};

// ─── Battle calculations ───

/** The order a hit is worked out in (the folded list under it has every number). */
export const DAMAGE_STEPS = {
    caption: 'How one hit is worked out, first step to last',
    steps: [
        { label: 'Hit or miss', detail: 'Accuracy is checked first. A miss does nothing.' },
        { label: 'Critical hit?', detail: `A ${percent(BALANCE.critRate)} chance (${percent(BALANCE.highCritRate)} for Slash and the other high-ratio moves), for ×1.5.` },
        { label: 'Main-series damage', detail: 'The generation-9 calculator gives a range; the game takes its middle.' },
        { label: 'Mystery Dungeon type', detail: 'The main-series type factor is swapped for the PMD one.' },
        { label: 'Abilities, weather, items', detail: 'Boosts and cuts on top.' },
        { label: 'A random roll', detail: '16 rolls from 87.5% to 112.5%, at least 1.' },
        { label: 'Who is hitting whom', detail: 'Enemies, bosses, burns, Reflect and Light Screen.' },
    ],
} as const;

/** The PMD type factors, by result. */
export const TYPE_FACTOR_TABLE: WikiTable = {
    caption: 'What type does to a hit',
    headings: ['Result', 'Factor', 'With Erratic Player'],
    rows: [
        ['Super effective', '×1.4', '×1.7'],
        ['Neutral', '×1', '×1'],
        ['Not very effective', '×0.7', '×0.5'],
        ['Every main-series immunity', '×0.5', '×0.25'],
        ['Two weaknesses', '×1.96', '—'],
        ['A weakness and a resistance', '×0.98', '×1'],
    ],
};

/** The worked example's numbers (the prose under it shows the arithmetic). */
export const DAMAGE_EXAMPLE_TABLE: WikiTable = {
    caption: `${DAMAGE_EXAMPLE.attacker}’s ${DAMAGE_EXAMPLE.move} on ${DAMAGE_EXAMPLE.defender}, both level ${DAMAGE_EXAMPLE.level}`,
    headings: ['Case', 'Damage'],
    rows: [
        ['A normal hit', `${DAMAGE_EXAMPLE.range[0]}–${DAMAGE_EXAMPLE.range[1]}`],
        ['A critical hit', `${DAMAGE_EXAMPLE.critRange[0]}–${DAMAGE_EXAMPLE.critRange[1]}`],
        [`Sp. Atk two stages up`, `${DAMAGE_EXAMPLE.boostedRange[0]}–${DAMAGE_EXAMPLE.boostedRange[1]}`],
    ],
};

/** Boss HP and rage, from `BALANCE`. */
export const BOSS_TABLE: WikiTable = {
    caption: 'Boss HP',
    headings: ['Boss', 'HP', 'Each extra teammate', 'Notes'],
    rows: [
        ['Story boss', `×${BALANCE.bossHpMultiplier}`, `+${BALANCE.bossHpPerExtraMember}`, ''],
        ['Raid boss', `×${BALANCE.raidBossHpMultiplier}`, `+${BALANCE.raidBossHpPerExtraMember}`, `Hits ×${BALANCE.raidBossEnrageDamage} harder below ${percent(BALANCE.raidBossEnrageAtHpFraction)} HP.`],
    ],
};

// ─── Your team ───

/** How many times a level 70 leader's experience a level 25 teammate gets for a level 70 foe, to a half (`BALANCE.expFormula`). */
const LOW_LEVEL_SHARE = Math.round(2 * mainSeriesExp(1, 70, 25) / mainSeriesExp(1, 70, 70)) / 2;

/** What one knockout gives (`xp-engine.ts`, `move-learn.ts`). */
export const EXPERIENCE_STEPS = {
    caption: 'From a knockout to a new move',
    steps: [
        { label: 'A knockout', detail: `The foe is worth more the stronger its species and the higher its level. It pays ${percent(BALANCE.regularOnlyExpScale)} of that when only regular attacks ever hurt it.` },
        { label: 'The whole team', detail: 'Every member is paid in full, the partner too, each for its own level.' },
        { label: 'A level-up', detail: 'When the experience reaches the next level.' },
        { label: 'A new move?', detail: 'A level can teach one. With four known, you choose one to forget.' },
    ],
} as const;

// ─── Playing together ───

/** Who sees what in Zosma. */
export const ZOSMA_TABLE: WikiTable = {
    caption: 'Zosma: who sees what',
    headings: ['What', 'Who'],
    rows: [
        ['Players in one world', `Up to ${WORLD_CAPACITY_DEFAULT}`],
        ['Your Pokémon, outfit and rank', 'Everyone, under a made-up name'],
        ['Your team name', 'Only your party'],
    ],
};

// ─── Home ───

/** Each home tier: Persian’s loan for it, and the home storage and rooms it gives (`HOME_TIERS`, `BALANCE`). */
export const HOME_TIER_TABLE: WikiTable = {
    caption: 'Home tiers',
    headings: ['Tier', 'Persian’s loan', 'Home storage', 'Rooms'],
    rows: HOME_TIERS.map(tier => [
        tier.tier === 0 ? `${sentenceCase(tier.id)} (the tent)` : sentenceCase(tier.id),
        tier.loanPoke > 0 ? `${commas(tier.loanPoke)} Poké` : 'Free',
        `${commas(BALANCE.homeStorageStacksByTier[tier.tier])} stacks`,
        String(BALANCE.packHomeRoomsByTier[tier.tier]),
    ]),
};

// ─── Inside a floor ───

/** The numbers every floor runs on, from `BALANCE`. */
export const FLOOR_NUMBERS_TABLE: WikiTable = {
    caption: 'The numbers every floor runs on',
    headings: ['What', 'How much', 'Notes'],
    rows: [
        ['Sight in a room', `${BALANCE.roomSight} tiles around you`, 'Enemies see as far.'],
        ['Sight in a corridor', `${BALANCE.corridorSight} tiles around you`, 'Enemies see as far.'],
        ['Turns on a floor', commas(BALANCE.floorTurnLimit), `Three warnings, then a wind sweeps the team out of the dungeon. The Pit gives ${commas(BALANCE.pitFloorTurnLimit)}. Boss floors and dojo mats have no limit.`],
        ['A new enemy', `Every ${BALANCE.reinforcementIntervalTurns} turns`, 'Up to a limit.'],
        [
            'Natural healing',
            `1 HP every ${BALANCE.naturalRegenEveryTurns} turns, or 1/${Math.round(1 / BALANCE.naturalRegenShare)} of max HP a turn, whichever is more`,
            'The whole team. An empty Belly or a damaging condition stops it.',
        ],
    ],
};

/** Who crosses which tile (`terrain-traversal.ts`). */
export const TERRAIN_TABLE: WikiTable = {
    caption: 'Who can cross what',
    headings: ['Tile', 'Who crosses it'],
    rows: [
        ['Water', 'Water types, flyers and Ghosts. Stepping onto water washes off a burn, even for a flyer.'],
        ['Lava', 'Fire types, flyers and Ghosts. Lava burns anyone else.'],
        ['Chasm', 'Flyers and Ghosts.'],
        ['Wall', 'Ghosts walk through walls.'],
    ],
};

/** What a storm does to natural healing (`BALANCE.stormHealing`). */
const STORM_HEALING_LINE = `${NATURAL_REGEN.storm === 'none'
    ? 'Whoever it hurts does not heal naturally'
    : `Whoever it hurts heals only 1 HP every ${BALANCE.naturalRegenEveryTurns} turns, a little more than it loses`}. Everyone else heals as usual.`;

/** What each weather does on a floor. */
export const WEATHER_TABLE: WikiTable = {
    caption: 'What the weather does',
    wholeWords: true,
    headings: ['Weather', 'Effect'],
    rows: [
        ['Sandstorm', `Chips ${BALANCE.damagingWeatherDamage} HP off everyone every ${BALANCE.damagingWeatherTickEvery} turns, except Rock, Ground and Steel types. ${STORM_HEALING_LINE}`],
        ['Hail', `Chips ${BALANCE.damagingWeatherDamage} HP off everyone every ${BALANCE.damagingWeatherTickEvery} turns, except Ice types. ${STORM_HEALING_LINE}`],
        ['Sun', 'Boosts Fire.'],
        ['Rain', 'Boosts Water.'],
        ['Fog', 'Halves Electric damage and how far enemies see.'],
        ['Cloudy', 'Weakens every move that is not Normal.'],
    ],
};

/** Who keeps a stall in the Secret Bazaar behind a hidden staircase. */
export const SECRET_BAZAAR_TABLE: WikiTable = {
    caption: 'The Secret Bazaar',
    headings: ['Who', 'What they do'],
    rows: [
        ['Kirlia', 'Heals the team.'],
        ['Mime Jr.', 'Fills your Belly.'],
        ['Shedinja', 'Takes you out of the dungeon.'],
        ['Ursaring', 'Sells a few wares, and each one only once.'],
        ['Swalot', 'Buys or swaps items.'],
    ],
};

/**
 * The page. Add a section here; the nav and rendering need no change. Keep
 * ids stable, because `/wiki#id` links and the Journal open them.
 */
// ─── Spinda's Café ───

const CAFE = BALANCE.restaurant;
const CAFE_ASSIST = CAFE.assist;

/** Each dish's name as en.json words it (`story.restaurant.dish.*`); the spec checks every one. */
export const CAFE_DISH_NAMES: Readonly<Record<string, string>> = {
    steak: 'Steak',
    hotcakes: 'Hotcakes',
    apple_slices: 'Apple Slices',
    oran_stew: 'Oran Stew',
    sitrus_sizzle: 'Sitrus Sizzle',
    dream_juice: 'Dream Juice',
    gummi_salad: 'Gummi Salad',
    cheri_chili: 'Cheri Chili',
    blaze_fritter: 'Blaze Fritter',
    aspear_sorbet: 'Aspear Sorbet',
    leppa_smoothie: 'Leppa Smoothie',
    lum_soup: 'Lum Cure-All Soup',
    wonder_parfait: 'Wonder Parfait',
};

/** A timed dish's doneness bands as en.json words them (`story.restaurant.doneness.*`), lowercased for a sentence. */
export const CAFE_DONENESS_NAMES: Readonly<Record<string, string>> = {
    rare: 'rare',
    medium: 'medium',
    well: 'well done',
    fluffy: 'fluffy',
    golden: 'golden',
    crispy: 'crispy',
};

/** The kitchen's stations as en.json names them (`story.restaurant.station.*`), lowercased. */
export const CAFE_STATION_NAMES: Readonly<Record<'board' | 'stove' | 'press', string>> = {
    board: 'chopping board',
    stove: 'stove',
    press: 'juice press',
};

const dishName = (id: string): string => CAFE_DISH_NAMES[id] ?? id;

/** `Oran Berry ×2 and chopped Apple`: a vessel's contents, repeats counted. */
function ingredientList(steps: readonly IngredientStep[]): string {
    return listAnd(groupIngredients(steps).map(({ step, count }) => {
        const words = `${step.via.includes('chop') ? 'chopped ' : ''}${ingredientName(step.item)}`;
        return count > 1 ? `${words} ×${count}` : words;
    }));
}

/** A timed dish's bands as a cook meets them: `rare at 6 s, medium at 12 s, well done at 18 s, burnt at 26 s`. */
function donenessWords(dish: DishDef): string {
    const row = CAFE.doneness[dish.id];
    if (!row || !dish.doneness) return '';
    const bands = dish.doneness.map((band, i) => `${CAFE_DONENESS_NAMES[band] ?? band} at ${row.bandSeconds[i]} s`);
    return `${bands.join(', ')}, burnt at ${row.burnSeconds} s`;
}

/** How a dish is made, one clause per component, in the recipe's order. */
function dishMethod(dish: DishDef): string {
    const clauses = dish.components.map(component => {
        if (!isCookedStep(component)) {
            return component.via.includes('chop')
                ? `chop ${ingredientName(component.item)}`
                : `${ingredientName(component.item)} from its crate`;
        }
        if (isTimedDish(dish)) return `cook ${ingredientList(component.of)} on a stove: ${donenessWords(dish)}`;
        const contents = ingredientList(component.of);
        switch (component.vessel) {
            case 'pot': return `boil ${contents} in a pot`;
            case 'pan': return `fry ${contents} in a pan`;
            case 'press': return `press ${contents} into a bottle`;
        }
    });
    return sentenceCase(clauses.join('; '));
}

/** The stations a dish needs, with the stove's pot or pan. */
function dishStationWords(dish: DishDef): string {
    const vessels = dishVessels(dish);
    return sentenceCase(dishStations(dish).map(kind => {
        const station = CAFE_STATION_NAMES[kind as keyof typeof CAFE_STATION_NAMES] ?? kind;
        return kind === 'stove' && vessels.length > 0 ? `${station} with a ${vessels.join(' and a ')}` : station;
    }).join(', '));
}

/**
 * Every dish the café cooks (`RECIPES`), by the café level that opens it.
 * Stations are `dishStations`, steps `dishSteps` (one per ingredient fetched,
 * process and vessel), and the doneness times `BALANCE.restaurant.doneness`.
 */
export const CAFE_DISH_TABLE: WikiTable = {
    caption: 'Dishes, by the café level that opens them. Pay is before the combo, the tip and the daily special.',
    headings: ['Dish', 'Café level', 'Stations', 'How it is made', 'Steps', 'Pay'],
    rows: [...RECIPES].sort((a, b) => a.tier - b.tier).map(dish => [
        dishName(dish.id),
        String(dish.tier),
        dishStationWords(dish),
        dishMethod(dish),
        String(dishSteps(dish)),
        `${dish.basePay} P`,
    ]),
};

/** `×1.5`. */
const times = (n: number): string => `×${n}`;

/**
 * The lobby's three assists (`BALANCE.restaurant.assist`), one row per
 * choice. The setting and choice labels are the lobby's own; the spec holds
 * them to en.json.
 */
export const CAFE_ASSIST_TABLE: WikiTable = {
    caption: 'Lobby settings. One choice of each holds for the whole kitchen, and none of them lowers pay.',
    headings: ['Setting', 'Choice', 'What it does', 'Star goals'],
    rows: [
        ...CAFE_ASSIST.patience.map((mult, i) => [
            'Customer patience',
            mult === 0 ? 'Relaxed' : times(mult),
            mult === 0 ? 'Nobody walks out' : mult === 1 ? 'Customers wait as long as usual' : `Customers wait ${mult} times as long`,
            mult === 0 ? 'Count dishes served instead of takings' : times(CAFE_ASSIST.patienceStarLift[i]),
        ]),
        ...CAFE_ASSIST.speed.map((mult, i) => [
            'Kitchen speed',
            times(mult),
            mult === 1 ? 'The kitchen runs at full speed' : `Everything in the kitchen runs at ${percent(mult)} speed`,
            times(CAFE_ASSIST.speedStarLift[i]),
        ]),
        ...CAFE_ASSIST.burn.map((mult, i) => [
            'Burn grace',
            mult === 0 ? 'Off' : times(mult),
            mult === 0 ? 'Nothing burns' : mult === 1 ? 'A finished dish burns on time' : `A finished dish takes ${mult} times as long to burn`,
            times(CAFE_ASSIST.burnStarLift[i]),
        ]),
    ],
};

/** The share of a full team's star goals a team of `chefs` must reach (`starsFor`). */
export const cafeStarTeamShare = (chefs: number): number => CAFE.starTeamBase + (CAFE.starTeamPer * chefs) / CAFE.maxChefs;

/** The timed dishes (`isTimedDish`), by name. */
const CAFE_TIMED_DISHES = RECIPES.filter(dish => isTimedDish(dish)).map(dish => dishName(dish.id));

/** A share of a dish's pay: `half`, `nothing`, or a percentage. */
const payShare = (share: number): string => (share === 0 ? 'nothing' : share === 0.5 ? 'half' : percent(share));

// ─── Fishing ───

/** The rods as en.json names them (`story.fishing.rod.*.name`); the spec checks it. */
export const FISHING_ROD_NAMES: Readonly<Record<FishingRodId, string>> = {
    old: 'Old Rod',
    good: 'Good Rod',
    super: 'Super Rod',
};

/** The bite tiers as en.json words them (`story.fishing.ui.tier.*`), lowercased for a sentence. */
export const FISH_TIER_NAMES: Readonly<Record<FishTier, string>> = {
    common: 'common',
    uncommon: 'uncommon',
    rare: 'rare',
    veryRare: 'very rare',
};

/** How each rod opens, in words, from the numbers `rodUnlocked` reads; the spec holds each to it. */
export const FISHING_ROD_UNLOCKS: Readonly<Record<FishingRodId, string>> = {
    old: 'Comes with the pond',
    good: `Reach ${RANK_TIERS.find(t => t.tier === BALANCE.fishGoodRodRankTier)?.name ?? BALANCE.fishGoodRodRankTier} rank, or land ${BALANCE.fishGoodRodCatches} Pokémon`,
    super: `Find all ${BALANCE.fishLinesTotal} of Whiscash’s lost lines and land ${BALANCE.fishSuperRodCatches} Pokémon`,
};

/** The catch band's height against a fish of `tier` (no species nudge), as the reel plays it. */
export const fishingBand = (rod: FishingRodId, tier: FishTier): number =>
    reelZoneSize(reelParamsFor({ tier, seed: 0, rod }));

const fishShinyOdds = (rod: FishingRodId): string =>
    oneIn(rod === 'super' ? BALANCE.fishShinyChanceSuperRod : BALANCE.fishShinyChance);

export const FISHING_ROD_TABLE: WikiTable = {
    caption: 'Rods. The catch band is its share of the water, against a common fish and a very rare one.',
    headings: ['Rod', 'How you get it', 'Catch band', 'Shiny odds'],
    rows: FISHING_RODS.map(rod => [
        FISHING_ROD_NAMES[rod.id],
        FISHING_ROD_UNLOCKS[rod.id],
        `${percent(fishingBand(rod.id, 'common'))} to ${percent(fishingBand(rod.id, 'veryRare'))}`,
        fishShinyOdds(rod.id),
    ]),
};

/** What a bite is, by rod, once every tier has a species open (`rollBite`: the junk gate, then the tier roll). */
export function fishingBiteChance(rod: FishingRodId, tier: FishTier | 'junk'): number {
    if (tier === 'junk') return BALANCE.fishJunkChance;
    const total = FISH_TIERS.reduce((sum, t) => sum + tierWeightFor(rod, t), 0);
    return (1 - BALANCE.fishJunkChance) * tierWeightFor(rod, tier) / total;
}

export const FISHING_BITE_TABLE: WikiTable = {
    caption: 'What bites, by rod, once every kind of Pokémon is open to you',
    headings: ['Bite', ...FISHING_RODS.map(rod => FISHING_ROD_NAMES[rod.id])],
    rows: (['junk', ...FISH_TIERS] as const).map(tier => [
        tier === 'junk' ? 'Junk' : `${sentenceCase(FISH_TIER_NAMES[tier])} Pokémon`,
        ...FISHING_RODS.map(rod => chanceText(fishingBiteChance(rod.id, tier))),
    ]),
};

/** A junk row's group: each money pull alone, every other kind as one. */
const junkGroup = (junk: FishingJunkEntry): string => (junk.kind === 'money' ? junk.id : junk.kind);

/** The junk groups' names; the four the pond's catch card has are its en.json words (`story.fishing.ui.catch.*`). */
export const FISHING_JUNK_NAMES: Readonly<Record<string, string>> = {
    pearl: 'Pearl',
    'big-pearl': 'Big pearl',
    berry: 'A Berry',
    furniture: 'Sunken flotsam',
    lines: 'A lost line',
    material: 'Workbench flotsam',
};

function junkPrize(entries: readonly FishingJunkEntry[]): string {
    const [first] = entries;
    const items = listOr((first.itemIds ?? []).map(id => getItemDef(id)?.name ?? id));
    switch (first.kind) {
        case 'money': return `${commas(first.money ?? 0)} Poké on the spot`;
        case 'berry': return `${items}, into your bag`;
        case 'material': return `${items} ×${first.qty ?? 1}, into your bag`;
        case 'furniture': {
            const pieces = listOr(entries.map(junk => getFurniturePiece(junk.furnitureId ?? '')?.label ?? junk.id));
            return `${pieces} for your home. One you already own trades for ${commas(BALANCE.fishPearlMoney)} Poké.`;
        }
        case 'lines': return `One of Whiscash’s ${BALANCE.fishLinesTotal} lost lines. Once all are found, ${commas(BALANCE.fishPearlMoney)} Poké instead.`;
    }
}

const JUNK_WEIGHT = FISHING_JUNK.reduce((sum, junk) => sum + junk.weight, 0);
const JUNK_GROUPS = [...new Set(FISHING_JUNK.map(junkGroup))]
    .map(group => FISHING_JUNK.filter(junk => junkGroup(junk) === group));

/** The junk table (`FISHING_JUNK`), each row's chance out of every bite. */
export const FISHING_JUNK_TABLE: WikiTable = {
    caption: 'Junk, and its chance out of every bite',
    headings: ['Junk', 'Chance', 'What you get'],
    rows: JUNK_GROUPS.map(entries => [
        FISHING_JUNK_NAMES[junkGroup(entries[0])] ?? junkGroup(entries[0]),
        chanceText(BALANCE.fishJunkChance * entries.reduce((sum, junk) => sum + junk.weight, 0) / JUNK_WEIGHT),
        junkPrize(entries),
    ]),
};

/** The prize wall's own rows as en.json names them (`story.fishing.prize.*`); the emotes are counted, not named. */
export const FISHING_PRIZE_NAMES: Readonly<Record<string, string>> = {
    'skin-reed': 'Reed-wrapped rod skin',
    'skin-gilded': 'Gilded rod skin',
    aquarium: 'Aquarium',
    'pond-pack-telescope': 'Orange telescope',
};

const PRIZE_USE: Readonly<Record<FishingPrizeKind, string>> = {
    'rod-skin': 'A new look for your rod',
    furniture: 'A piece to place at home',
    ware: 'A piece to place at home',
    emote: 'Emotes for your emote wheel',
};

const POND_EMOTE_COSTS = FISHING_PRIZES.filter(prize => prize.kind === 'emote').map(prize => prize.costTickets);

/** What pond tickets buy (`FISHING_PRIZES`). */
export const FISHING_PRIZE_TABLE: WikiTable = {
    caption: 'What pond tickets buy',
    headings: ['Prize', 'Tickets', 'What it is'],
    rows: [
        ...fishingPrizesOffered().filter(prize => prize.kind !== 'emote').map(prize => [
            FISHING_PRIZE_NAMES[prize.id] ?? prize.id,
            String(prize.costTickets),
            PRIZE_USE[prize.kind],
        ]),
        ...(POND_EMOTE_COSTS.length > 0
            ? [[
                `${POND_EMOTE_COSTS.length} pond emotes`,
                `${Math.min(...POND_EMOTE_COSTS)} to ${Math.max(...POND_EMOTE_COSTS)} each`,
                PRIZE_USE.emote,
            ]]
            : []),
    ],
};

// ─── Shiny Pokémon ───

/** `1 in 1,024`: a chance said the way players count shiny odds. */
export { oneIn };

/**
 * A legendary's shiny odds as a clause: "the same 1 in 1,024" while they are
 * the wild rate (owner 2026-12-19, epic #85), the bare odds when they part.
 */
const LEGENDARY_SHINY_ODDS = BALANCE.legendaryShinyChance === BALANCE.shinySpawnChance
    ? `the same ${oneIn(BALANCE.legendaryShinyChance)}`
    : oneIn(BALANCE.legendaryShinyChance);

/** The Colosseum's per-bout shiny shares, first bout to the Final. */
const COLOSSEUM_SHINY = { first: COLOSSEUM.shinyChance[0] ?? 0, final: COLOSSEUM.shinyChance[FINAL_BOUT] ?? 0 };

/** Every roll in the game that can make a Pokémon shiny, each read from BALANCE. */
export const SHINY_TABLE: WikiTable = {
    caption: 'Where a shiny Pokémon can appear',
    headings: ['Where', 'Odds', 'Can you keep it?'],
    rows: [
        ['A wild Pokémon on a dungeon floor', oneIn(BALANCE.shinySpawnChance),
            `Yes. Knock it out with your leader and it always asks to join, and it stays shiny. In the Pit, only a shiny one asks: it goes to your storage, ${pitShinyLevelWords()}.`],
        ['A dungeon’s boss', oneIn(BALANCE.shinyBossChance),
            'Yes. A shiny boss you beat always asks to join, and it stays shiny, even if you already have that boss. In a party, a teammate who already has it is not asked. In a group boss, only the shiny ones ask.'],
        ['A legendary or mythical Pokémon in a dungeon, wild or as its boss', oneIn(BALANCE.legendaryShinyChance),
            'Yes, the same way as any other wild Pokémon or boss. For a shiny legendary you can count on, win the weekly raid or a trial of the Pit.'],
        ['The weekly raid’s legendary', 'Always',
            'Yes. Everyone who cleared the raid takes one home, once per week each.'],
        [`A trial of the ${PIT_NAME} (every ${PIT_BOSS_INTERVAL} floors)`, 'Always',
            'Yes. Beat it and it goes to your storage.'],
        ['A Pokémon caught at Whiscash Pond', oneIn(BALANCE.fishShinyChance),
            'Yes. A catch goes to your storage.'],
        ['Whiscash Pond with the Super Rod, or the day’s contest species', oneIn(BALANCE.fishShinyChanceSuperRod),
            'Yes. A catch goes to your storage.'],
        ['A fighter in Marowak’s Colosseum', `${percent(COLOSSEUM_SHINY.first)} of fighters in the first bout, up to ${percent(COLOSSEUM_SHINY.final)} in the Final`,
            'No. Colosseum fighters never join your team.'],
    ],
};

export const REGISTER_SECTION_ID = 'register';

/** How a Pokémon comes to carry the seal (`RegistryService`, `RecruitRegisterPaneComponent`, `pmd/registry`). */
export const REGISTER_STEPS = {
    caption: 'How a Pokémon comes to carry the guild seal',
    steps: [
        { label: 'Sign in', detail: 'Only a signed-in player’s Pokémon are filed.' },
        { label: 'A Pokémon joins you', detail: 'From the personality quiz, a raid win, an expedition, a staff gift, or a trip from brobot or Minecraft.' },
        { label: 'Most are filed as they join', detail: 'The server writes a starter, a partner, a raid prize, a gift or a traveler into the Guild Register by itself: species, coat and where it came from. Offline, a starter, partner or raid prize is filed when you are back.' },
        { label: 'You choose the ones that join you', detail: 'After a run a list shows the wild Pokémon and bosses that joined you, and what you won on every 100th floor of the Pit. Tick the ones to register and press Register. Close it whenever you like: whoever you leave out waits at Chansey’s desk, on the To register tab.' },
        { label: 'The seal', detail: 'Its card and its row at Chansey’s desk say Registered from then on.' },
        { label: 'The register follows your save', detail: 'Each time your save reaches the server, its copy takes your Pokémon’s level, moves and held item, which is what a spar checks.' },
    ],
} as const;

/** What the guild seal changes (dojo `unattested`, `minecraftSendBlock`, the Post's vault rows). */
export const SEAL_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Registered or not',
    headings: ['What', 'Registered', 'Unregistered'],
    rows: [
        ['Dungeons, the Pit, home and everything you play alone', 'Yes', 'Yes'],
        ['A party with friends', 'Yes', 'Yes'],
        ['Sparring another player in the dojo', 'Yes, as your leader', 'No'],
        ['Traveling to the Minecraft server', 'Yes, from storage, holding nothing, and never your starter or partner', 'No'],
    ],
};

/** What an account changes, feature by feature (`PmdAuthService.isSignedIn` at each door). */
export const ACCOUNT_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'What needs an account',
    headings: ['What', 'Without an account', 'Signed in'],
    rows: [
        ['A party with friends, by code', 'Yes', 'Yes, and the relay helps it connect'],
        ['Trading items in your party', 'Yes', 'Yes'],
        ['A rescue code', 'Yes', 'Yes'],
        ['Zosma, the public town', 'No', 'Yes'],
        ['Friends and invites from Zosma', 'No', 'Yes'],
        ['An SOS on the board', 'No', 'Yes'],
        ['Registered Pokémon', 'No', 'Yes'],
        ['Sparring another player in the dojo', 'No', 'Yes, with a registered leader'],
        ['Pelipper’s Trade Post', 'Look only', 'Yes'],
        ['A copy of your save on the server', 'No, it is only on this device', 'Yes'],
    ],
};

/** The parcel the fee row works through, in Poké. */
const PARCEL_FEE_EXAMPLE = 1_000;

/** The Trade Post's rules, each read from `MARKET_CONFIG` (the server's own numbers). */
export const POST_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Trade Post rules',
    headings: ['Rule', 'What it is'],
    rows: [
        ['Listing fee', `${percent(MARKET_CONFIG.listingFeeRate)} of the asking price, from your Post wallet when you list. It is not refunded.`],
        ['Sale tax', `${percent(MARKET_CONFIG.saleTaxRate)} of the price, taken from what the buyer pays you`],
        ['How long a listing lasts', `${MARKET_CONFIG.listingExpiryDays} days. Unsold, it goes back to your Vault.`],
        // The floor is the Import stall's buyback (both are `refSell × 0.5`) and the
        // ceiling a multiple of its asking price; the spec holds both ratios.
        ['Item prices', `From what the Import stall pays for it up to ${MARKET_CONFIG.maxPriceFactor / MARKET_CONFIG.importMarkup} times what the stall asks for it, never above ${commas(MARKET_CONFIG.maxPrice)} Poké`],
        ['Pokémon prices', `1 to ${commas(MARKET_CONFIG.maxPrice)} Poké`],
        ['New listings', `${MARKET_CONFIG.listingsPerDay} a day, up to ${MARKET_CONFIG.maxListingQty} of one item each`],
        ['Parcels', `Sent to a friend or any Player ID: ${MARKET_CONFIG.parcelsPerDay} a day, ${MARKET_CONFIG.pendingParcelsPerPlayer} waiting at once, back to you after ${MARKET_CONFIG.parcelExpiryDays} days unaccepted`],
        ['Parcel fee', `${percent(MARKET_CONFIG.parcelPokeFeeRate)} of the Poké you send, rounded down and taken out of what arrives: a friend sent ${commas(PARCEL_FEE_EXAMPLE)} Poké gets ${commas(PARCEL_FEE_EXAMPLE - parcelPokeFeeFor(PARCEL_FEE_EXAMPLE))}. Items and Pokémon travel free, so a swap of goods costs nothing.`],
        ['Import stall limit', `The stall sells you at most ${MARKET_CONFIG.importUnitsPerItemPerDay} of any one item each game day, whatever your rank`],
    ],
};

/** The home, room by room. */
const HOME_TOPICS: readonly WikiTopic[] = [
    { title: 'Furniture', paragraphs: [
        'Buy furniture in Sudowoodo Wares, the shop on your camp beside the west road. Everything standing in the shop is for sale. New rooms come in every day, and every room comes back.',
        'In the showrooms you can look at every furnished room there is. Track a piece, or a whole room, and the shop marks it when it is for sale.',
        'At home, choose a piece and drag it, or drag its arrows and its ring. Pieces can stand on each other. Nothing is kept until you save.',
    ] },
    { title: 'Rooms', paragraphs: [
        'Build rooms next to each other on the floor plan, and give each its own size, walls and floor. A wall between two rooms can hold a doorway or a wide arch, or be left open.',
        `Persian’s loans pay for each bigger tier: ${[BALANCE.homeLoanTier1, BALANCE.homeLoanTier2, BALANCE.homeLoanTier3, BALANCE.homeLoanTier4].map(commas).join(', ')} Poké. Each tier adds rooms and home storage.`,
    ], table: HOME_TIER_TABLE },
    { title: 'Your design rooms', paragraphs: [
        'Two rooms are only for trying things out. Every piece the shop has is free to use there, and only you can see them.',
    ] },
    { title: 'Furniture sets', paragraphs: [
        'Every furnished room at Sudowoodo Wares is a set. Put enough different pieces of one in the same room at home to finish it, and the room takes on its mood. Sets are only for looks. Your home’s list shows how far along you are.',
    ] },
    { title: '3D', paragraphs: [
        'Your camp and your home are in 3D. On a slow device, Settings → Video has a simple camp instead. It runs faster but cannot be decorated. Nothing you placed is lost, and you can switch back to 3D there at any time. A device that cannot draw 3D shows the simple camp by itself.',
    ] },
];

export const WIKI_SECTIONS: readonly WikiSection[] = [
    {
        id: 'features', title: 'What the game has to offer',
        summary: 'Everything you can do in PMD Online, one line each.',
        sources: ['src/app/shell/game-scenes.ts', 'src/app/shared/config/town/town-features.ts'],
        topics: [
            { title: 'Dungeons', links: [
                section('exploring', 'Dungeons and the world map: pick a dungeon, clear its floors, beat the boss.'),
                section('floors', 'Generated floors with shops, Monster Houses, hidden stairs and weather.'),
                section(FLOOR_GENERATION_SECTION_ID, 'How floors are generated at each dungeon level: size, traps, Pokémon, items and lakes.'),
                section(FLOOR_LOOT_SECTION_ID, 'Each dungeon’s loot pool: every item its floors can lay, and the chance of each.'),
                section('battle', 'Grid battles with the Mystery Dungeon type chart and damage math.'),
                section('moves', `${commas(MOVE_SUPPORT.implemented)} moves, each with its own reach on the grid.`),
                section('items', 'Food, seeds, orbs, held items and Mega stones.'),
                section(TREASURE_SECTION_ID, 'Keys, sealed chambers and deposit boxes, with the odds of each find.'),
                section(EXCLUSIVE_SECTION_ID, 'Exclusive items: bag items that help one type or one line of Pokémon.'),
                section('traps', 'Traps, and the Wonder Tile.'),
            ] },
            { title: 'Story and team', links: [
                section('exploring', 'A story told in acts, with region towns to visit between dungeons.'),
                section('party', `A leader and up to ${MAX_PARTY_SLOT} more, with levels, evolution and linked moves.`),
                section(EVOLUTION_SECTION_ID, 'Evolution at the Luminous Spring, Eevee’s eight paths, and where evolution items come from.'),
                section('recruitment', 'Recruiting the Pokémon you beat, and IQ skills from Gummis.'),
                section('where-pokemon-live', 'Where each Pokémon lives: search by name, pick a dungeon, or browse the Pokédex.'),
                section('shiny', 'Shiny Pokémon: the odds, and every way to get one.'),
                section('rank', 'Team rank, daily jobs on the bulletin board and rescue codes.'),
            ] },
            { title: 'With other players', links: [
                section('multiplayer', 'Co-op parties, rescues and Zosma, the public town.'),
                section('trading-rescues', 'Trading with your party, and Pelipper’s Trade Post: what each can carry.'),
                section(REGISTER_SECTION_ID, 'The Guild Register: registered Pokémon, what the seal is for, and registered goods.'),
            ] },
            { title: 'Town and home', links: [
                section(SHOPS_SECTION_ID, 'Money and shops: who sells what, and whether carried Poké, the bank, the Post or tickets pay.'),
                section('home', 'A home to build, decorate, sleep in and show friends.'),
                section(FRIEND_AREAS_SECTION_ID, 'Friend Areas: the homes your recruits need before they can join the party.'),
                section('crafting', 'Crafting stations, recipes and materials from dungeons.'),
                section('flowers', 'Flowers that grow on the server’s clock, and breeding for new colors.'),
                section('fishing', 'Fishing at Whiscash Pond.'),
                section('cafe', 'Spinda’s Café: a cooking game, alone or with your party.'),
            ] },
            { title: 'Challenges and pastimes', links: [
                section('exploring', 'The Pit, an endless descent, and the weekly raid.'),
                section('events', 'Events: the weekly raid and Jirachi’s Week, and when each one ends.'),
                section('dojo', 'The dojo’s belt ladder and friendly spars.'),
                section('colosseum', 'Marowak’s Colosseum: build an army over a card of bouts.'),
                section('pastimes', 'The Play Yard’s tables, the casino and Munchlax’s rock-paper-scissors.'),
                section('multiplayer', 'The Stadium’s rhythm game, alone or dancing with friends.'),
            ] },
        ],
    },
    {
        id: 'exploring', title: 'Dungeons & town',
        summary: 'Take a team into dungeons, then come back to a town that opens up as you go.',
        inShort: [
            'Pick a dungeon, explore its floors one turn at a time, and take the stairs down. The last floor holds a boss.',
            `If your leader faints on a solo run, you lose the Poké you carried${BALANCE.collapseTakesHeldItems ? ', part of the bag and maybe items your team holds' : ' and part of the bag'}. Banked money and storage are safe.`,
        ],
        sources: [
            'src/app/shared/config/dungeon-registry.ts',
            'src/app/shared/config/town/town-features.ts',
            'src/app/features/dungeon/lib/progression/first-clear-cap.ts',
        ],
        topics: [
            { title: 'An expedition', bullets: [
                'Pick a dungeon on the world map, explore its floors, collect items and Poké, and find the stairs. The last floor holds a boss.',
                'Walking, attacking, using a move or an item each take a turn. Where you stand and which way you face matter.',
                'Watch your HP, Belly and PP. The regular attack costs no PP.',
            ], figure: { kind: 'capture', media: 'dungeon-stairs',
                caption: 'Tiny Woods, first floor: the leader walks to the stairs and steps on them, and the second floor begins.' } },
            { title: 'Ending a run', bullets: [
                'Beat the boss to finish the run. An Escape Orb also takes you home with everything you carry.',
                'Rest (save & leave) in the dungeon menu parks the run on the expedition board, to resume later on the same floor. Its items are new when you come back, so the floor you leave from keeps nothing you gained on it: what you picked up, bought or stole there stays behind, and Poké spent there is not refunded. Take the stairs first to keep it. The prompt lists what would stay behind.',
                `If your leader faints on a solo run, the team collapses: you lose the Poké you carried and about ${percent(BALANCE.collapseItemLossPct)} of the bag. Money banked with Persian and storage are safe. A friend can rescue you instead.`,
                ...heldItemLossBullets(),
            ] },
            { title: 'The story and the map', paragraphs: [
                'The story is told in acts. Each act opens new regions on the world map, and each region opens several dungeons at once, so you usually have a choice.',
            ], more: { paragraphs: [
                'Dungeons get longer and harder as the story goes on.',
                'Some dungeons open on story events or on other clears instead. Every region also opens through team rank, so you are never stuck.',
                'The band beside a dungeon on the map (Normal, Bronze, Silver and so on) is a label. It is not your team rank.',
            ] } },
            { title: 'The first-clear level cap', paragraphs: [
                'The first time you enter some later dungeons, a Pokémon above the recommended level goes in at that level. Clear the dungeon and the cap is gone for good.',
            ], more: { paragraphs: [
                'A capped Pokémon keeps every move, and its experience still counts toward its real level.',
                'In a party, if anyone has not cleared the dungeon, everyone goes in capped. The gate shows the cap before you enter. The Pit, the raid and the dojo are never capped.',
            ] } },
            { title: 'The Pit, the raid and the board', bullets: [
                'The Pit is an endless descent. Everyone enters at a fixed level and levels inside, but levels do not carry out. The bag does. The run is saved on every floor like any other, so a reload brings it back with your bag and the levels you reached in it.',
                ...pitOrderBullets(),
                ...PIT_PICKER_BULLETS,
                ...PIT_REST_BULLETS,
                ...PIT_KEEPER_BULLETS,
                ...pitRestockBullets(),
                ...pitMiniBossBullets(),
                `In the Pit only, a wild Pokémon that faints has a ${percent(BALANCE.pitFaintPerishSongChance)} chance to sing Perish Song as it goes down. Your whole team on the floor hears it, with no miss chance, and faints after ${BALANCE.perishSongTurns} turns unless it leaves the floor. Protect and Soundproof still keep it out. Bosses never sing it.`,
                `The shiny legendary on every ${REGISTRATION_CONFIG.pitFloorInterval}th floor of the Pit can be registered with the Guild, floor 100, 200, 300 and so on, with no last one. The ones on floor 50, 150 and so on can’t.`,
                'The weekly raid ends in a shiny legendary. Everyone who cleared it may take one home, once per week each.',
                'The bulletin board has new jobs every day, in dungeons your team has reached. Player rescues go up when a team collapses.',
            ], links: [section('party', 'Your team: which moves Electivire sells in the Pit')] },
            { title: 'The Pit’s own rules', keyedBullets: pitRuleLines(),
                links: [section('moves', 'Moves: which ones work differently on a boss')] },
            { title: 'The town', bullets: [
                'Pokémon Square has the shops, storage, the bank, the board and the story. Roads lead to the Guild Grounds, the Landing and your plot.',
                'The Charter records what the town has opened for you. Each place has a usual route and a slower one, so an unfinished story thread never locks you out.',
            ], table: TOWN_FEATURE_TABLE, more: { paragraphs: [
                'Smeargle’s Look Studio is on the Guild Grounds’ stall row, between the move tutor and Voltorb’s dome. Talk to Smeargle across the counter to open your own card in Edit look and change what your leader wears. It is free.',
                'Croagunk’s Swap Shop is at the Guild Grounds’ north-west stall, beside the post office. He trades exclusive items from your bag and storage for a rarer one: a named set for the item it makes, or any five for one that helps a Pokémon on your team. He takes only the items, no Poké.',
            ] } },
        ],
    },
    {
        id: 'events', title: 'Events: the weekly raid & Jirachi’s Week',
        summary: 'The two things on a clock: a raid that changes every week, and a sleepy guest who stays for seven days.',
        sources: [
            'src/app/features/dungeon/config/gate-events.ts',
            'src/app/features/dungeon/services/raid-schedule.service.ts',
            'src/app/shared/config/raid-config.ts',
            'src/app/features/story/lib/jirachi-week.ts',
            'src/app/features/dungeon/ui/dialog/set-out-dialog/detail/event-panel.ts',
        ],
        topics: [
            { title: 'Where to find them', paragraphs: [
                'Set Out Exploring lists both on its Events tab. Select one and the detail says what it is, how long it has left in your own time, and what comes next.',
                'Both run on the game day, which starts at 2:00 AM New York time for everyone. When you are offline the game uses your device’s clock until it can reach the server again.',
            ] },
            { title: 'The weekly raid', bullets: [
                `A raid is a ${RAID_FLOORS}-floor dungeon dressed as another place, with a shiny legendary waiting at the bottom. It opens once you have cleared Tiny Woods.`,
                'A raid week runs from Monday 2:00 AM to the next Monday 2:00 AM, New York time. Every player has the same legendary that week, so a party always faces the same boss. Then the next one in the rotation takes over.',
                'Beat the boss and everyone who cleared the raid takes their own legendary home. Each player can claim once a week. After that you can still go in to help friends claim theirs.',
                'Raid bosses are much tougher than story bosses and do not scale down to your team, so bring a strong team or friends.',
            ], table: RAID_ROTATION_TABLE },
            { title: 'Jirachi’s Week', paragraphs: [
                'Early in Act 2, a song from the sea wakes Jirachi, a tiny Pokémon that grants wishes and sleeps for a thousand years at a time. It picks the crossroads stone in Pokémon Square for its nap, and it only stays awake for a week.',
            ], bullets: [
                `The week is ${JIRACHI_WEEK_LENGTH} short scenes. A new day comes on the next game day, or sooner after a full dungeon clear (reaching the end, or beating its boss) that finishes after the last day played, whichever is first. Any dungeon counts, a repeat or a party clear too, but the Pit does not. Most days play the next time you enter the square. Day 4 is the Lantern Festival at the Landing, an evening on the calendar, so a clear never brings it forward: it always waits for the next game day.`,
                'Days never skip and never run out. One clear brings one day, never two. If you are away for a while, the next day is waiting when you come back, and Jirachi tells you how long you took.',
                `On day ${JIRACHI_WEEK_LENGTH} you walk Jirachi home through Wish Cave, with Jirachi along as a guest who heals the team. That day also waits until you have climbed Sky Tower.`,
                'When the last day is done, Jirachi goes back to sleep and the story moves on. The week cannot be missed, so take your time.',
            ] },
        ],
    },
    {
        id: 'floors', title: 'Inside a floor',
        summary: 'What a floor can hold, how long you may stay, and what is watching you.',
        inShort: [
            'Each floor gives you a fixed number of turns, and more enemies arrive the longer you stay.',
            'Look out for Kecleon shops, Monster Houses and hidden stairs.',
        ],
        sources: [
            'src/app/shared/config/balance.config.ts',
            'src/app/features/dungeon/lib/turn-system/terrain-traversal.ts',
            'src/app/features/dungeon/lib/turn-system/enemy-ai.ts',
            'src/app/features/dungeon/lib/wild-moveset.ts',
            'src/app/features/dungeon/lib/turn-system/enemy-spawner.ts',
        ],
        topics: [
            { title: 'Sight and the clock', bullets: [
                'Enemies see the same way you do. Lingering costs you.',
                `The Belly drops by 1 every ${Math.round(1000 / BALANCE.bellyDrainPerTurnThousandths)} turns you take, as in Explorers of Sky. ${BELLY_DRAIN_STEPS_LINE} Each turn the leader ends inside a wall costs ${BALANCE.inWallBellyPerTurn} more, and the leader's linked chain costs more: ${LINKED_CHAIN_BELLY_WORDS}. ${BALANCE.wallBreakBellyCost > 0 ? `Breaking a wall with Absolute Mover costs ${BALANCE.wallBreakBellyCost} more.` : 'Breaking a wall with Absolute Mover costs nothing extra.'} You are warned when it drops below ${BALANCE.bellyWarningBelow.first} and again below ${BALANCE.bellyWarningBelow.second}: the Belly on the HUD gets a ! (then !!), and a held walk stops so you notice. At zero you lose ${BALANCE.starvationDamagePerTurn} HP every turn, and each step needs its own press. Eat to refill it.`,
            ], table: FLOOR_NUMBERS_TABLE },
            { title: 'What you may find', bullets: [
                'Items and piles of Poké. Piles are worth more deeper down.',
                MONSTER_HOUSE_LINE,
                `Kecleon shops. Pick up an item and you owe for it: pay when you step off the carpet, or put it back. Prices rise with depth, and he buys at about ${percent(BALANCE.dungeonShopSellShare)} of a price. Nothing you do can hurt Kecleon while he minds his shop.`,
                `Walk off without paying and you are a thief. Kecleon attacks at double speed, more Kecleon keep coming in place of the usual wild Pokémon, and Escape Orbs stop working on that floor. The stairs still work. What you stole costs rank points when the run ends.`,
                'Hidden stairs, invisible until you stand next to them. They lead to a secret room full of items, or to the Secret Bazaar. Either way you come out on the next floor.',
                'Sealed stairs, which a Key opens. Behind them is a chamber with items and a deposit box.',
                `Shiny Pokémon: about ${oneIn(BALANCE.shinySpawnChance)} wild Pokémon and ${oneIn(BALANCE.shinyBossChance)} bosses. A legendary rolls ${LEGENDARY_SHINY_ODDS}, wild or as a boss. A recruited shiny stays shiny.`,
            ], figure: { kind: 'capture', media: 'dungeon-shop',
                caption: 'A Kecleon shop on a floor: the wares lie on the carpet, and Kecleon waits by the way out.' },
            more: { table: SECRET_BAZAAR_TABLE },
            links: [
                section(FLOOR_GENERATION_SECTION_ID, 'How many traps, Pokémon and items a floor has at each dungeon level'),
                section(FLOOR_LOOT_SECTION_ID, 'Which items each dungeon’s floors lay, and how often'),
                section('where-pokemon-live', 'Which Pokémon live in each dungeon'),
                section('shiny', 'Shiny Pokémon: every way to get one'),
            ] },
            { title: 'Water, lava and chasms', paragraphs: [
                'Some tiles stop most Pokémon. Lava burns anyone who is not a Fire type, a flyer or a Ghost.',
            ], table: TERRAIN_TABLE },
            { title: 'Weather', paragraphs: [
                `A floor may roll weather from its dungeon’s list. Damaging weather ends after ${BALANCE.damagingWeatherTurns} turns; the rest lasts the floor.`,
            ], table: WEATHER_TABLE,
            difference: 'Fog and Cloudy are Mystery Dungeon weathers. Snow does not raise Ice types’ Defense here.' },
            { title: 'Enemies and allies', bullets: [
                `Enemies path around obstacles and remember where they saw you. ${ENEMY_TRAP_RULE}`,
                ...WILD_MOVE_TEXT,
                'You can give each ally standing orders and hand the lead to an ally mid-floor.',
                'A move that hits an area also hits your partner. The game asks first, once per dungeon run. Tick “Don’t ask again for 24 hours” to skip the question for a day, or turn it off in Settings → Controls.',
                'Allies suffer conditions just as you do, and can faint from them.',
            ], difference: WILD_MOVE_DIFFERENCE },
        ],
    },
    {
        id: FLOOR_GENERATION_SECTION_ID, title: 'How floors are generated',
        summary: 'What the floor generator is set to at each dungeon level: floor size, wild Pokémon, traps, Monster Houses, shops, items, lakes and rivers.',
        inShort: [
            'Deeper dungeons build bigger floors with more items, lakes and rivers.',
            'The table is read from the generator itself, so it always matches the game.',
        ],
        sources: [
            'src/app/features/dungeon/lib/dungeon-generator/floor-generation-profile.ts',
            'src/app/shared/config/balance.config.ts',
            'src/app/shared/lib/floor-generator/dungeon.ts',
            'src/app/features/dungeon/lib/tutorial/tutorial-floor.ts',
            'src/app/features/wiki/lib/floor-generation.ts',
        ],
        topics: [
            { title: 'Settings by dungeon level', finder: 'floor-generation' },
        ],
    },
    FLOOR_LOOT_SECTION,
    {
        id: 'traps', title: 'Traps & tiles',
        summary: `${TRAP_COUNTS.traps} traps, and ${TRAP_COUNTS.tiles === 1 ? 'one tile that helps' : `${TRAP_COUNTS.tiles} tiles that help`}.`,
        sources: ['src/app/shared/config/trap-table.ts', 'src/app/features/dungeon/lib/turn-system/trap-effect-handler.ts'],
        topics: [
            { title: 'How traps work', bullets: [
                'A trap is hidden until something steps on it, a skill reveals it, or a player’s regular attack finds it on the tile in front. A found trap stays marked on the floor and the minimap.',
                'Every player in a party finds the same trap on the same tile, and reloading does not change it.',
                'Deeper dungeons lay nastier traps.',
                'Flying types and Levitate float over ground traps.',
                'Trap Seer reveals a trap instead of springing it, Trap Buster can destroy one, and Trap Avoider keeps allies off them.',
                ENEMY_TRAP_RULE,
                TRAP_REARM_RULE,
            ], table: TRAP_TABLE_WIKI },
            { title: 'The Wonder Tile', paragraphs: [
                'The Wonder Tile is always visible and never used up. It clears every stat change, yours included, and ends any condition with a timer. It leaves your own guards alone, and conditions with no timer, like poison and burn.',
            ], table: WONDER_TILE_TABLE },
        ],
    },
    {
        id: 'battle', title: 'Battle calculations',
        summary: 'How a hit is worked out: the main-series damage calculator first, then the Mystery Dungeon rules on top.',
        inShort: [
            'Type matters less than in the main series: super effective is ×1.4, not very effective ×0.7, and a main-series immunity ×0.5. No type is immune to another; only an ability, an item or a condition stops a damaging move.',
            'The regular attack has no type and costs no PP; a move of your own type gets ×1.5.',
        ],
        sources: [
            'src/app/shared/lib/pokemon-data/pmd-damage.ts',
            'src/app/features/dungeon/lib/turn-system/combat-resolver.ts',
            'src/app/shared/config/balance.config.ts',
        ],
        topics: [
            { title: 'The damage formula, step by step', paragraphs: [
                'Every hit runs through the same steps, in this order. The full list, with every number, is folded below.',
            ], diagram: DAMAGE_STEPS, more: { bullets: [
                'Accuracy is checked first (below). A miss does nothing.',
                'A critical hit is rolled (below).',
                'Refrigerate, Aerilate and Pixilate turn the attacker’s Normal move into an Ice, Flying or Fairy one before anything else, with a fifth more power, and every step after reads the new type. Heavy Metal and Light Metal change the weight Low Kick, Grass Knot, Heavy Slam and Heat Crash read.',
                'The generation-9 damage calculator works out a range from both Pokémon’s own Attack, Defense, Sp. Atk and Sp. Def (vitamins, held stat items, Aggressor and Defender are already in them), levels, stat stages and abilities, the move’s power, the weather (sun, rain, sandstorm or hail) and the critical hit. That range already includes STAB and the main-series type factor.',
                'The game takes the middle of that range and swaps the main-series type factor for the PMD one: it multiplies by the PMD factor and divides by the main-series factor. A main-series immunity, which the chart always halves (Normal on a Ghost, Ghost on a Normal type, Electric on a Ground type, Ground on a Flying type), is worked out as if the hit were neutral, then halved, and the log says “It had little effect”.',
                MIDDLE_COST_WORDS,
                'If the attacker is not on your team, it divides by 340/256 (about ×0.75).',
                'Torrent, Blaze, Overgrow and Swarm double a matching move below 25% HP. Guts doubles a physical move while its holder has a condition. Marvel Scale divides incoming physical damage by 1.5 while its holder has one.',
                `Fog multiplies Electric moves by ${BALANCE.fogElectricScalar}. Cloudy multiplies every move that is not Normal by ${BALANCE.cloudyNonNormalScalar}.`,
                'Intimidate multiplies incoming physical damage by 0.8. Plus and Minus boost special moves while the pair is on the floor.',
                `Stakeout multiplies a hit by ${BALANCE.abilities.stakeoutScalar} on a Pokémon that arrived where it stands this turn.`,
                `Battery and Power Spot multiply a teammate’s hit by ${BALANCE.abilities.batterySpecialScalar} and ${BALANCE.abilities.powerSpotScalar} (Battery special moves only), and Friend Guard a hit on a teammate by ${BALANCE.abilities.friendGuardScalar}, when the holder is within ${BALANCE.abilities.teamAbilityRadius} tiles of that teammate; never the holder’s own. Dark Aura and Fairy Aura multiply a move of their type by ${BALANCE.abilities.typeAuraScalar}, or by ${BALANCE.abilities.auraBreakScalar} with Aura Break in reach, and Beads, Sword, Tablets and Vessel of Ruin make the Special Defense, Defense, Attack or Special Attack a hit reads ×${BALANCE.abilities.ruinStatScalar} on a Pokémon without that ability, in every hit whose user or target is within ${BALANCE.abilities.fieldAuraRadius} tiles of the holder, the holder’s own included. The calculator on this page has no teammates or bystanders, so it shows the auras and Ruins of the two Pokémon in it, and never Battery, Power Spot or Friend Guard.`,
                `Protosynthesis in sun, and Quark Drive on Electric Terrain, make their holder’s highest stat ×${BALANCE.abilities.highestStatScalar}: an Attack or Special Attack multiplies the holder’s hits that strike with it, and a Defense or Special Defense divides the hits it takes on that stat. A Speed that is highest is one movement-speed level instead. The calculator on this page offers no terrain, so it never applies Quark Drive.`,
                `Orichalcum Pulse in sun raises its holder’s Attack by ${BALANCE.abilities.fieldStatScalar === 4 / 3 ? 'a third' : `×${BALANCE.abilities.fieldStatScalar}`}, so its physical hits are that much stronger, and Hadron Engine on Electric Terrain does the same for its Special Attack and special hits. Body Press and Foul Play are not raised. The calculator never applies Hadron Engine either.`,
                'With Delta Stream on the floor, a Flying type takes Electric, Ice and Rock moves as neutral on its Flying type; a second type still counts.',
                'That number is spread into 16 rolls from 87.5% to 112.5%, each rounded down, at least 1. One roll is picked.',
                BURN_WORDS,
                `An enemy hitting your side: ${ENEMY_DAMAGE_SCALAR_WORDS}, and ×${BALANCE.enemyRangedPenalty} more for a ranged move. A story boss uses ×${BALANCE.bossDamageScalar} and a raid boss ×${BALANCE.raidBossDamageScalar}, with no ranged penalty. Rounded, at least ${BALANCE.enemyMinDamage}.`,
                'Reflect halves physical hits and Light Screen special ones. Floor effects such as Mud Sport apply here too. Rounded down, at least 1.',
                'A Ground move does 0 to a Pokémon with Levitate, unless Gravity is on the floor. Last, abilities that absorb a type (Volt Absorb and the rest) cancel the hit.',
            ] }, links: [section(CALCULATOR_SECTION_ID, 'Work out a hit step by step in the damage calculator')] },
            { title: 'A worked example', paragraphs: [
                `A level-${DAMAGE_EXAMPLE.level} ${DAMAGE_EXAMPLE.attacker} uses ${DAMAGE_EXAMPLE.move} on a level-${DAMAGE_EXAMPLE.level} ${DAMAGE_EXAMPLE.defender}: the hit does ${DAMAGE_EXAMPLE.range[0]}–${DAMAGE_EXAMPLE.range[1]}, and a critical hit ${DAMAGE_EXAMPLE.critRange[0]}–${DAMAGE_EXAMPLE.critRange[1]}.`,
            ], table: DAMAGE_EXAMPLE_TABLE, more: { paragraphs: [
                `The calculator gives ${DAMAGE_EXAMPLE.baseRange[0]}–${DAMAGE_EXAMPLE.baseRange[1]}, with STAB (×1.5) and Electric on Water (×${DAMAGE_EXAMPLE.mainlineFactor}) already in it.`,
                `The middle is ${round2(EXAMPLE_MID)}. The PMD factor for Electric on Water is ×${DAMAGE_EXAMPLE.pmdFactor}, so: ${round2(EXAMPLE_MID)} × ${DAMAGE_EXAMPLE.pmdFactor} ÷ ${DAMAGE_EXAMPLE.mainlineFactor} = ${round2(EXAMPLE_ADJUSTED)}.`,
                `The rolls run from ${round2(EXAMPLE_ADJUSTED)} × 0.875 = ${round2(EXAMPLE_ADJUSTED * 0.875)} to ${round2(EXAMPLE_ADJUSTED)} × 1.125 = ${round2(EXAMPLE_ADJUSTED * 1.125)}. Rounded down, the hit does ${DAMAGE_EXAMPLE.range[0]}–${DAMAGE_EXAMPLE.range[1]}.`,
                `A critical hit does ${DAMAGE_EXAMPLE.critRange[0]}–${DAMAGE_EXAMPLE.critRange[1]}. With ${DAMAGE_EXAMPLE.attacker}’s Sp. Atk two stages up, the stage table multiplies ${round2(EXAMPLE_ADJUSTED)} by ${round2(offenseStageMultiplier(DAMAGE_EXAMPLE.boostedStage))} to ${round2(EXAMPLE_BOOSTED)}, and the hit does ${DAMAGE_EXAMPLE.boostedRange[0]}–${DAMAGE_EXAMPLE.boostedRange[1]}.`,
            ] } },
            { title: 'The type chart', paragraphs: [
                'For two defending types, multiply: two weaknesses make ×1.96. The whole chart is below.',
            ], table: TYPE_FACTOR_TABLE, extraTable: TYPE_CHART,
            figure: { kind: 'capture', media: 'dungeon-attack',
                caption: 'Pikachu’s Thunder Shock on a Wingull, which is weak to Electric twice over (Water and Flying), so the hit is ×1.96. This one is a critical hit as well, and the Wingull faints.' },
            difference: 'Type matters much less than in the main series: the wrong type costs you about 30% of your damage, not half or all of it.',
            note: '*No type is immune to another, as in Explorers of Sky. Every main-series immunity is ×0.5, real half damage that says “It had little effect”: a Normal move on a Ghost, a Ghost move on a Normal type, an Electric move on a Ground type. Only an ability, an item or a condition makes a Pokémon immune (Levitate against Ground moves, Volt Absorb, Flash Fire, Wonder Guard). Erratic Player changes only a real swing: a weakness and a resistance together (×0.98, Grass on a Gyarados) count as neutral, ×1. Every other hit does at least 1.',
            links: [section(CALCULATOR_SECTION_ID, 'See a type matchup’s effect in the damage calculator')] },
            { title: 'STAB and the regular attack', paragraphs: [
                'A move that matches one of the attacker’s types gets ×1.5 (×2 with Adaptability).',
                'The regular attack has no type. It gets no STAB, ignores weaknesses and resistances, and hits Ghosts.',
                REGULAR_ATTACK_WORDS,
            ] },
            { title: 'Stat stages', paragraphs: [
                `Attack, Defense, Sp. Atk, Sp. Def, accuracy and evasion stages run from 0 to 20, with 10 neutral, and each multiplies its stat by the table below. Attack and Sp. Atk use Explorers of Sky’s own table: +2 is ${stageFactor(offenseStageMultiplier(12))}, +10 is ${stageFactor(offenseStageMultiplier(20))}, and −10 is ${stageFactor(offenseStageMultiplier(0))}. Defense and Sp. Def use the same table read from the other end, so a −10 Defense lets a hit through at ${stageFactor(1 / defenseStageMultiplier(0))} and +10 Defense halves it.`,
            ], more: { paragraphs: [
                `Damage is multiplied by the attacker’s stage and divided by the defender’s, so the most stages can do to one hit is ${stageFactor(offenseStageMultiplier(20) / defenseStageMultiplier(0))}: a +10 attacker into a −10 defender. A critical hit ignores the attacker’s drops and the defender’s raises.`,
            ] }, table: STAT_STAGES,
            difference: `A move raises or lowers as many stages as in Explorers of Sky, mostly the main series’ count, and each stage is worth less: one Swords Dance is ${stageFactor(offenseStageMultiplier(10 + (EOS_STAT_STAGES['swordsdance']?.boosts?.atk ?? 0)))}, not ×2, and the most Attack can rise is ${stageFactor(offenseStageMultiplier(20))}, not ×4. A move Explorers of Sky never had moves one stage per main-series stage, at most ${BALANCE.nonEosStages.singleStatCap} for a lone stat and ${BALANCE.nonEosStages.multiStatCap} each when it moves several, so Quiver Dance is +${BALANCE.nonEosStages.multiStatCap} to each stat it raises. Shell Smash is the exception: +${BALANCE.nonEosStages.singleStatCap} to each, for its lowered defenses.` },
            { title: 'Accuracy', paragraphs: [
                'Hit chance = move accuracy × your accuracy multiplier ÷ the target’s evasion multiplier. Example: an 80% move at +2 accuracy against neutral evasion is 80% × 1.25 = 100%.',
                'Moves with no accuracy, and the Sure-Hit Attacker IQ skill, never miss. Compound Eyes adds two accuracy stages.',
            ], more: { paragraphs: [
                'Concentrator makes your moves ×1.25 as accurate but you ×1.15 as easy to hit. Quick Dodger makes you ×0.9 as easy to hit, and Clutch Performer ×0.6 at a quarter HP or less.',
            ] } },
            { title: 'Critical hits', paragraphs: [
                `The chance is ${percent(BALANCE.critRate)}, and ${percent(BALANCE.highCritRate)} for a move with a high critical-hit ratio (Slash, Karate Chop, Night Slash, Razor Leaf, Stone Edge and the like). Wicked Blow and Surging Strikes always land one. The Super Luck ability adds ${Math.round(BALANCE.abilities.superLuckCritBonus * 100)} points, the Sharp Shooter IQ skill 15, and Type-Advantage Master 15 more on a super-effective hit. Focus Energy makes it certain. Battle Armor, Shell Armor, Critical Dodger and Lucky Chant block it.`,
                'A critical hit does ×1.5 and ignores the attacker’s lowered stats and the target’s raised ones.',
            ], difference: `A high critical-hit ratio is a flat ${percent(BALANCE.highCritRate)}, as in Explorers of Sky, not the main series’ one stage up (1 in 8 today).` },
            { title: 'Multi-hit and special moves', bullets: [
                'A 2–5 hit move strikes 2 or 3 times 35% of the time each, and 4 or 5 times 15% each. Each strike rolls its own accuracy, critical hit and damage.',
                `Fixed damage ignores the formula: Sonic Boom does ${PMD_VARIABLE_DAMAGE.sonicBoomDamage}, Dragon Rage ${PMD_VARIABLE_DAMAGE.dragonRageDamage}, Seismic Toss and Night Shade your level, and Psywave half to one and a half times your level (this one does take type matchup and STAB). The others read no type at all, so Seismic Toss and Sonic Boom hit a Ghost in full and Night Shade hits a Normal type. Super Fang halves the target’s HP, so it fails on a target with 1 HP left, and Endeavor brings it down to yours.`,
                `Fissure, Guillotine, Horn Drill and Sheer Cold knock out what they hit, but rarely hit: ${PMD_MOVE_OVERRIDES['fissure'].pmdAccuracy}% at your own level, 1% more for each level you stand above the target, ${BALANCE.ohkoAccuracyMax}% at most. They have no effect on a boss or on a higher-level target, nor, as in Explorers of Sky, where the main series has the target immune to the move's type (Fissure on a Flying type, Horn Drill on a Ghost). Sturdy at full HP survives with 1 HP.`,
                `Counter and Payback put a guard on you for ${turnSpan(REACTIVE_STATE_RULES.counter.turns)} turns that sends a physical hit or a regular attack straight back, Mirror Coat the same for a special hit, and Metal Burst half of any hit for ${turnSpan(REACTIVE_STATE_RULES.metalBurst.turns)} turns. Only a foe next to you is hit back, and only by a hit you survive. Shell Trap sets a trap until your next turn: a physical hit or a regular attack from a foe next to you sets it off, and you strike every foe around you with Shell Trap at once. In a party it strikes on your own turn instead.`,
                `Bide, Revenge and Avalanche make you stand still and store the damage you take until your next turn, then hit the foe in front for ${BIDE_RELEASE_MULTIPLIER} times that. Assurance does ×${PMD_VARIABLE_DAMAGE.targetHalfHpScalar} to a target at half HP or less.`,
            ], difference: 'Counter and Mirror Coat are a state you wear, as in Explorers of Sky, not an instant double strike. Payback, Revenge and Avalanche work as in Explorers of Sky too, not as a plain hit. Bide holds for one turn here, not four.' },
            { title: 'Bosses', paragraphs: [
                'Bosses have more HP than their level gives, and more again for each extra teammate.',
            ], table: BOSS_TABLE },
        ],
    },
    {
        id: CALCULATOR_SECTION_ID, title: 'Damage calculator',
        summary: 'Pick two Pokémon and a move to see the damage, the hits to defeat, and each step of how the game works it out.',
        sources: [
            'src/app/features/wiki/damage-calculator/damage-calculator.ts',
            'src/app/features/wiki/damage-calculator/damage-steps.ts',
            'src/app/shared/lib/pokemon-data/pmd-damage.ts',
            'src/app/features/dungeon/lib/turn-system/landed-damage.ts',
        ],
        topics: [
            { title: 'Try a matchup', paragraphs: [
                `It starts where a new player does: a level-${BALANCE.starterLevel} starter against an enemy on the first floor of Tiny Woods. Change the Pokémon, levels, move, ability, held item, stat stages or weather, or swap sides to see how hard the enemy hits back.`,
                'It runs the same damage code as the dungeon, so its numbers are the game’s numbers. Each step shows its own number: the move’s power, Attack against Defense, the level, the same-type bonus, the type matchup and the random spread. Use the link under the result to share a matchup.',
            ], figure: {
                kind: 'damage-calculator',
                caption: 'Damage, hits to defeat and every step, worked out by the game’s own damage code.',
            } },
        ],
    },
    {
        id: 'moves', title: 'Moves: what works and what does not',
        summary: 'The game performs most generation-9 moves. The rest are never taught or used.',
        keyedLinks: MOVE_TYPE_LINKS,
        tool: 'move-list',
        sources: [
            'src/app/features/dungeon/lib/turn-system/move-support.ts',
            'src/app/features/dungeon/lib/turn-system/range-resolver.ts',
            'src/app/shared/lib/pokemon-data/move-rules/ally-heal.ts',
            'src/app/shared/lib/pokemon-data/move-rules/recoil-drain.ts',
            'src/app/shared/lib/pokemon-data/move-range-tiles.ts',
            'src/app/shared/lib/pokemon-data/move-ranks.ts',
        ],
        topics: [
            { title: 'Withheld moves', paragraphs: [
                `Of the ${MOVE_SUPPORT.total} generation-9 moves, the game performs ${MOVE_SUPPORT.implemented}. The other ${MOVE_SUPPORT.total - MOVE_SUPPORT.implemented} are never learned, never used by wild Pokémon and never given to a boss.`,
                `The gap is all status moves: ${MOVE_SUPPORT.statusImplemented} of ${MOVE_SUPPORT.statusTotal} work. Every damaging move works.`,
            ], table: BLOCKED_MOVES, links: [OPEN_MOVES_LINK] },
            { title: 'Range', paragraphs: [
                `Each move has a reach on the grid: the tile in front, the three tiles in front, up to ${MOVE_RANGE_TILES['front-2']} tiles ahead, a fan ${MOVE_RANGE_TILES['front-area']} rows deep, a line of up to ${MOVE_RANGE_TILES['front-10']} tiles, a piercing line of up to ${MOVE_RANGE_TILES['front-10-piercing']} tiles, a line that runs to the wall, the eight tiles around you, everything within ${MOVE_RANGE_TILES['around-2']} tiles, the whole room, yourself, or the whole floor.`,
                'A line stops at the first body in the way, your partner included. An area hits everything in it.',
                'A line used by a Pokémon with the Gap Prober IQ skill passes through its teammates and hits the foe behind them.',
                `A move that reaches ${MOVE_RANGE_TILES['front-2']} tiles ahead and is aimed at a foe, such as Quick Attack, passes through the user’s teammates and hits the foe behind them. A confused user hits the first Pokémon in the way instead. Wild Pokémon follow the same rule.`,
                `Pollen Puff stops at the first Pokémon in its line, friend or foe. A foe takes the hit; a teammate gets back ${percent(BALANCE.pollenPuffAllyHealShare)} of its max HP instead.`,
                'The move cards, the Moves page and a move’s details each show its reach, with the tile count where it has one.',
                'At a wall corner, the regular attack and moves aimed at the tile in front cannot hit diagonally past it, unless the move cuts corners, as Ember does. Two-tile moves such as Quick Attack, lines and thrown items always can. Wild Pokémon and partners aim a two-tile move past a corner only when it cuts corners, as Vine Whip does.',
            ], difference: 'Surf and Earthquake hit the area around you, partner included. Check a move’s reach before using it.' },
            { title: 'Move ranks', paragraphs: [
                `Your team’s moves grow with use. Each time a move deals damage to a foe it earns ${BALANCE.moveRanks.pointsPerDamagingUse} point${BALANCE.moveRanks.pointsPerDamagingUse === 1 ? '' : 's'} toward its rank (not your team rank), however many foes or hits it struck, up to ${BALANCE.moveRanks.maxPointsPerMovePerFloor} points per move on one floor. Enough points take the move up a rank, from Rank 1 to Rank ${BALANCE.moveRanks.thresholds.length}, and points stop at ${MOVE_RANK_CAP}.`,
                'A rank belongs to the move, not to one Pokémon: every Pokémon on your team that knows the move uses it at the team’s rank, and a Pokémon that learns it later gets the rank at once. A rank-up takes effect on the move’s next use.',
                `The bonuses are small on purpose. Power rises a little at each rank. Accuracy rises only for moves whose accuracy is ${BALANCE.moveRanks.accuracyBase.min} to ${BALANCE.moveRanks.accuracyBase.max}, never above ${BALANCE.moveRanks.accuracyCeiling}, so no move becomes a sure hit. Max PP rises by a flat amount.`,
                'Status moves, fixed-damage moves, one-hit KOs, the counter family, Magnitude, Return and Frustration do not rank. The move lists show every other move’s rank and how far it is to the next as a bar, and say “Doesn’t rank” for the rest.',
                'Partners rank the moves they use too. Wild Pokémon, bosses, guests and escorts always use Rank 1, and so does everyone in the dojo or the Colosseum. In a co-op party, each player’s team uses its own ranks.',
            ], table: MOVE_RANK_TABLE },
            { title: 'PP and sealed moves', bullets: [
                'Each move has its own PP. The regular attack is free. With no PP left anywhere, you Struggle.',
                'Partners spend PP the same way, one per move they use. A partner with no PP left in any move Struggles too, unless you switched all its moves off.',
                'Chlorophyll, Swift Swim, Sand Rush and Slush Rush make an attack strike twice in their weather, for the leader and for a partner alike. Both strikes are one use of the move, so they cost one PP, and a move on its last PP still strikes twice.',
                `Parental Bond makes a leader’s damaging move that strikes once strike a second time, at ${percent(BALANCE.abilities.parentalBondSecondStrikeScale)} of the damage, for the same one PP.`,
                'Taunt, Torment, Disable, Heal Block, Encore and the Seal Trap shut moves. The move menu grays a shut move and says why.',
                'Charging moves take a turn to wind up, and recharging moves cost the next turn.',
            ] },
            { title: 'Recoil, weather heals and Growth', bullets: [
                `A recoil move (Take Down, Double-Edge, Brave Bird and the like) costs its user ${oneOver(EOS_RECOIL_MAX_HP_SHARE['bravebird'])} of its own max HP, and Head Smash ${oneOver(EOS_RECOIL_MAX_HP_SHARE['headsmash'])}, however hard it hit. A hit that takes no HP costs nothing, and Rock Head stops recoil.`,
                `Synthesis, Morning Sun and Moonlight heal ${percent(BALANCE.weatherHealShare.clear)} of max HP on a clear floor, ${percent(BALANCE.weatherHealShare.sunny)} in sun and ${percent(BALANCE.weatherHealShare.other)} in any other weather. Morning Sun and Moonlight heal every teammate on the floor.`,
                'Growth raises Attack and Sp. Atk one stage each, and two stages each in sun.',
            ], difference: 'Explorers of Sky heals a fixed number of HP by the weather and its Growth raises Sp. Atk alone. This game follows the later main-series games for these three heals and for Growth.' },
            { title: 'Moves on a boss', keyedBullets: bossMoveLines(),
                links: [section('statuses', 'Status conditions: how long each lasts on a boss')] },
        ],
    },
    {
        id: 'statuses', title: 'Status conditions',
        summary: 'Every condition the game tracks, and how long each lasts.',
        sources: ['src/app/features/dungeon/lib/turn-system/status-engine.ts'],
        topics: [
            { title: 'The rules', bullets: [
                'Sleep, the poisons, burn, paralysis, freeze and petrification are major: only one at a time. Everything else stacks.',
                'A type immune to a condition never gets it, from any source.',
                'Safeguard blocks new major conditions, including the sleep Yawn turns into.',
                'Bosses take halved durations, petrification and holds never land on them, and they resist Perish Song.',
                `Poison takes ${BALANCE.statusDot.poison.damage} HP at the end of your next turn and every ${BALANCE.statusDot.poison.everyTurns} turns after that. Bad poison takes ${BALANCE.statusDot.badPoison.damage} HP the same way, every ${BALANCE.statusDot.badPoison.everyTurns} turns, and never grows. Neither poison lets you heal by walking. Burn takes ${BALANCE.statusDot.burn.damage} HP at the end of your next turn and every ${BALANCE.statusDot.burn.everyTurns} turns after that, and every hit a burned Pokémon lands, physical or special, does about ×${round2(BALANCE.burnDamageScalar)} unless it has Guts.`,
                `A sleeper wakes on a hit about ${percent(BALANCE.wakeOnHitChance)} of the time. Paralysis skips about ${percent(BALANCE.paralysisSkipChance)} of turns. Confusion sends about ${percent(BALANCE.confusionRedirectChance)} of your actions astray.`,
                'Being held by Bind, Wrap, a Spider Web or the like stops walking only. You can still attack and use items.',
                `A speed-up lasts ${BALANCE.travelSpeedBoostTurns} turns and a slow-down ${BALANCE.travelSpeedSlowTurns}.`,
                `Blinker leaves the leader seeing ${BALANCE.blinkerSightTiles} tile around itself, with no map. A foe or partner with Blinker walks straight the way it faces and attacks whatever blocks it, a wall or its own teammate included, then sets off in a new random direction, as in Explorers of Sky. A Blinker Seed thrown at a foe does this to it.`,
                `Dropeye, from a Dropeye Seed, leaves the leader seeing only the hallway’s distance around itself even in a lit room: ${BALANCE.dropeyeSightTiles} tiles on a floor with no darkness, that floor’s own distance on a dark one. Its map still works, and an Eyedrop Seed clears it, as in Explorers of Sky.`,
                'Slip, from a Slip Seed, lets its holder walk on water until the floor ends. Lava and chasms stay closed to it. A Heal Seed or a Lum Berry leaves it, and the other conditions a Pokémon puts on itself, alone.',
                `A Pecha, Cheri, Chesto, Rawst or Aspear Berry also guards its eater against the condition it cures for ${BALANCE.berryGuardTurns} turns, or until the next floor if that comes first. A Lum Berry guards against sleep, poison, burn, paralysis, freezing and confusion for as long. Eating another starts the count again and never adds to it. No cure takes the guard off, but fainting does.`,
            ], table: STATUS_TABLE },
            { title: 'Conditions tied to their source', paragraphs: [
                'Leech Seed drains only while its planter is in the same room, and ends if the planter leaves or faints. A Bind lasts only while the binder stays next to you.',
                `Curse from a Ghost costs it half of the HP it has left, only when the curse lands. The target then loses ${percent(BALANCE.curseMaxHpFraction)} of its max HP every ${BALANCE.curseEveryTurns} turns while it lasts. From anyone else, it raises Attack and Defense and lowers speed.`,
                'Substitute puts a decoy on the floor with its own HP. Foes attack it.',
                `Ingrain roots you in place for ${BALANCE.ingrainTurns} turns and heals ${BALANCE.ingrainHeal} HP every ${BALANCE.ingrainEveryTurns}. Nothing can move you while it lasts.`,
                `Perish Song reaches every foe of the singer on the floor, but each one hears it only ${PMD_MOVE_OVERRIDES['perishsong']?.pmdAccuracy ?? 100}% of the time. A foe that hears it faints after ${BALANCE.perishSongTurns} turns. Bosses resist it as a rule, and a boss that does hear it counts down the same ${BALANCE.perishSongTurns} turns as any other foe, never a shorter count. A foe inside a wall (unless the singer could walk into that wall too), behind Protect or with Soundproof never hears it, and the stairs and a Wonder Tile escape it.`,
            ] },
            { title: 'Not in this game', paragraphs: [
                `${listAnd(UNMODELLED_STATUSES)} from Explorers of Sky are not here. Moves that cause them are withheld.`,
            ] },
        ],
    },
    {
        id: 'abilities', title: 'Abilities',
        summary: "Each ability is described in this game's own words, from what the dungeon engine does with it.",
        sources: ['src/app/shared/lib/pokemon-data/pmd-ability-effects.ts', 'src/app/features/dungeon/lib/turn-system/ability-engine.ts'],
        topics: [
            { title: 'Every ability', paragraphs: [
                'A Pokémon has both of its abilities at once, as in Explorers of Sky: an Eevee is Run Away and Adaptability together, and a Miltank is Thick Fat and Scrappy. Every Pokémon has the first two abilities the main series lists for it today. Hidden abilities never come into it. A Mega Evolved leader has its Mega’s one ability.',
                `${ABILITY_COUNTS.total} abilities have a description written from this game's rules, and the game shows that one. ${abilityGapSentence()}`,
            ], table: ABILITY_TABLE,
            difference: 'Some abilities follow the Mystery Dungeon version. Intimidate cuts incoming physical damage to ×0.8 for as long as you have it. Arena Trap, Shadow Tag and Magnet Pull hold a foe in place for a few turns.',
            links: [OPEN_MOVES_LINK] },
            // Only while some ability is left to build: #6486 built the last
            // ones, and a page saying "0 more abilities" over an empty table
            // tells a player nothing.
            ...(ABILITY_COUNTS.unbuilt === 0 ? [] : [{ title: 'Abilities not implemented yet', paragraphs: [
                `${ABILITY_COUNTS.unbuilt} more abilities belong to a Pokémon and are not implemented yet: they have no dungeon effect of their own. The game shows their main-series summary, given here.`,
                ABILITY_UNBUILT_EOS.length > 0
                    ? `${ABILITY_UNBUILT_EOS.length} of them are in Explorers of Sky too: ${listAnd(ABILITY_UNBUILT_EOS)}. The rest came to the main series after it.`
                    : 'None of them is in Explorers of Sky: every one came to the main series after it.',
                'None of them changes how hard a hit lands either: the damage calculator the game uses reads none of them.',
            ], table: ABILITY_UNBUILT,
            note: 'Not implemented yet, except for what some of them do to damage.' }]),
            { title: 'Abilities that do nothing on purpose', table: ABILITY_DECLINED },
            { title: 'When boosts stack', paragraphs: [
                'Every boost to a hit multiplies the damage, so two boosts both count, and the order they come in does not change the result. Only the last step rounds. Battle calculations lists the steps in order.',
                `Huge Power and Pure Power work as in Explorers of Sky: each physical hit has a ${Math.round(BALANCE.abilities.hugePowerChance * 100)}% chance to land with the Attack it is worked out from half again as high, in either ability slot. Attack stages, a Power Band, the type chart and a critical hit then multiply on top of that, so each one adds to the others.`,
                DAMAGE_ABILITY_UNREAD.length > 0
                    ? 'A Pokémon has both of its abilities at once, and two that change damage both apply, except on the few Pokémon named below.'
                    : 'A Pokémon has both of its abilities at once, and two that change damage both apply, even two on the same side of a hit: a Porygon-Z’s Adaptability and Download, a Bronzong’s Levitate and Heatproof.',
            ], bullets: [
                'Aggressor is an IQ skill, not an ability. Its 20% change is in the stats a hit is worked out from, so it multiplies with Huge Power like any other boost. Defender works the same way in the other direction.',
                ...DAMAGE_ABILITY_UNREAD.length > 0
                    ? [`The damage formula reads one ability from the main series for the attacker and one for the Pokémon hit. A few Pokémon have two that act on the same side, and the second does nothing to damage yet: ${listAnd(DAMAGE_ABILITY_UNREAD.map(unreadSentence))}.`]
                    : [],
            ],
            ...DAMAGE_ABILITY_UNREAD.length > 0
                ? { note: `Not yet: ${listAnd([...new Set(DAMAGE_ABILITY_UNREAD.map(row => row.ability))])} on the Pokémon listed above.` }
                : {},
            links: [section('battle', 'Battle calculations: every step of a hit'), section(CALCULATOR_SECTION_ID, 'Damage calculator')] },
        ],
    },
    {
        id: 'items', title: 'Items & effects',
        summary: 'Food, seeds, orbs, held items and crafting goods. Items that work as in Explorers of Sky say so.',
        inShort: [
            `Carry Oran Berries to heal and a Reviver Seed for when your leader faints. Kecleon in the square sells items.`,
            `The bag holds ${RANK_TIERS[0].bagSlots} to ${RANK_TIERS[RANK_TIERS.length - 1].bagSlots} slots by team rank, and an item that does not fit is offered back in town.`,
        ],
        sources: [
            'src/app/shared/config/item-registry.ts',
            'src/app/features/dungeon/lib/turn-system/item-use-handler.ts',
            'src/app/shared/lib/items/storage-pools.ts',
            'src/app/shared/config/shops/shop.config.ts',
        ],
        topics: [
            { title: 'The first items to carry', bullets: [
                `Oran Berry: ${describeItem('oran_berry')}`,
                `Reviver Seed: ${describeItem('reviver_seed')}`,
                'If the leader faints on a solo run, the run ends, unless a Reviver Seed saves it.',
            ], figure: { kind: 'capture', media: 'dungeon-bag',
                caption: 'The bag on a floor, with Oran Berries and a Reviver Seed. The line under the list says what the chosen item does.' } },
            { title: 'Kecleon’s shop in the square', bullets: [
                'The Kecleon brothers’ counters in Pokémon Square sell a new stock every game day, the same for every player. A higher team rank gets a bigger stock.',
                'The green counter sells food, seeds, orbs and ordinary held items. The purple counter sells TMs. The Mega counter always has every Mega stone.',
                `Every dungeon clear brings the green counter a delivery of ${new Intl.ListFormat('en', { type: 'conjunction' }).format(BALANCE.shopFoodRestock.rows.map(row => `${getItemDef(row.itemKey)?.name ?? row.itemKey} ×${row.qty}`))}, which replaces the one before. Each further delivery on the same game day adds another ${Math.round(BALANCE.shopFoodRestock.priceStep * 100)}% of the list price (×${1 + BALANCE.shopFoodRestock.priceStep}, then ×${1 + 2 * BALANCE.shopFoodRestock.priceStep}, and so on), and prices go back down with the next day’s stock.`,
                'Kecleon also keeps shops on some dungeon floors (see Inside a floor).',
            ], figure: { kind: 'capture', media: 'town-shop',
                caption: 'The green Kecleon’s counter in the square, with the day’s stock and prices.' },
            links: [section('floors', 'Inside a floor: shops on dungeon floors')] },
            { title: 'The bag', bullets: [
                `The bag holds ${RANK_TIERS[0].bagSlots} to ${RANK_TIERS[RANK_TIERS.length - 1].bagSlots} slots, by team rank. It never changes size during a run.`,
                `${bagSlotSentence()} Held items, TMs, tools and furniture never stack.`,
                ...setOutStackBullets(),
                'An item that does not fit is not lost. Town offers it back once.',
            ], more: { bullets: [
                'A Sticky Trap can glue a bag pile or a held item shut. A stuck item cannot be used, traded or removed until a Cleanse Orb frees it. Leaving the dungeon frees everything, whichever way you leave.',
                'Items thrown at a teammate go into the bag, unless they have a thrown effect. Straight throws stop at walls; rocks fly over them.',
            ] } },
            { title: 'Storage limits', bullets: [
                `Kangaskhan keeps ${commas(RANK_TIERS[0].storageCap)} to ${commas(RANK_TIERS[RANK_TIERS.length - 1].storageCap)} spaces of dungeon items, by team rank. ${storageStackSentence()}, and an item that does not stack takes one per copy. The item tables on this page mark each item that does not stack.`,
                storageOnlyStackSentence(),
                `Furniture and tools go to home storage instead, one per stack: ${HOME_STORAGE_BY_TIER} stacks.`,
                `Crafting materials have a shelf of their own, ${commas(BALANCE.materialShelfStacks)} stacks at every rank and home, so wood and stone never crowd out a chair.`,
                `Exclusive items have a shelf of their own too, ${commas(BALANCE.exclusiveShelfSpaces)} spaces at every rank and home, one per copy.`,
                'Loot that arrives when storage is full waits, locked, until you make room.',
            ] },
            { title: 'Food, berries and drinks', paragraphs: [
                `Berries can be thrown at a teammate to help them. Gummis raise IQ (see Recruitment & IQ)${BELLY_GUMMIS.length === 0 ? '' : `, except the ${listAnd(BELLY_GUMMIS.map(item => item.name))}, which only ${BELLY_GUMMIS.length === 1 ? 'fills' : 'fill'} the Belly`}.`,
                `Eating a berry, seed or drink from the bag also fills the team’s Belly by ${BALANCE.eatenItemBelly}, as in Explorers of Sky. A thrown one fills nobody’s.`,
            ], table: FOOD_TABLE },
            { title: 'Seeds and orbs', paragraphs: [
                'Seeds and orbs marked “Same as in Explorers of Sky” work as they do there. Eating or throwing a status seed gives its effect to whoever eats or is hit by it.',
            ], table: SEED_ORB_TABLE, links: [EXPLORERS_ITEM_PAGES.seed, EXPLORERS_ITEM_PAGES.orb] },
            { title: 'Held items', table: HELD_TABLE },
            { title: 'Throwing items and TMs', table: THROWABLE_TM_TABLE, links: [EXPLORERS_ITEM_PAGES.throwing] },
            { title: 'The Specs', paragraphs: [
                `Only the leader’s held item counts. ${XRAY_ITEMS.map(i => `On the minimap, ${i.name} show ${listAnd((i.held?.revealsOnMap ?? []).map(kind => SPECS_SHOW[kind]))}.`).join(' ')} ${listAnd(ZOOM_ITEMS.map(i => i.name))} unlock the dungeon camera zoom.`,
                BALANCE.dungeonZoomRequiresSpecs
                    ? `Without them the dungeon camera stays at ×${BALANCE.dungeonZoom.base}. Town is not affected.`
                    : 'The dungeon camera zooms for everyone right now.',
                ...MAP_ABILITIES.map(({ name, families }) =>
                    `The ability ${name} shows ${listAnd(families.map(kind => SPECS_SHOW[kind]))} too, and it works from any Pokémon on your team, not only the leader. Unlike the X-Ray Specs, it leaves out the ones in a Monster House nobody has set off or in a room cut off from the stairs. See Abilities.`),
            ], difference: 'No item shows the stairs on the map. The zoom glasses are PMD Online’s own.' },
            { title: 'Mega stones and evolution items', paragraphs: MEGA_EVOLUTION_TEXT, table: STONE_TABLE,
            difference: 'There is no Key Stone. Only the leader chooses to Mega Evolve, and it lasts the rest of the expedition rather than one battle.',
            links: [section(EVOLUTION_SECTION_ID, 'Evolution items: what each evolves, and where to find it')] },
            ...formeItemTopics(),
            ...zygardeTopics(),
            ...fusionTopics(),
            ...genderItemTopics(),
            { title: 'Lookalike items', paragraphs: [
                'A lookalike wears the icon of a real item and has a name one letter or so away from it: an Oren Berry beside an Oran Berry. Its Info text is the real item’s, with “...?” after it, and nothing in the game says what it really does. This table does.',
                `A lookalike lies among the other items on the floors of the dungeons named after the Explorers of Sky dungeons that hold it. On those floors each one is about one floor item in ${Math.round(100 / Math.max(...LOOKALIKE_PERCENTS))} to one in ${Math.round(100 / Math.min(...LOOKALIKE_PERCENTS))}: Explorers of Sky’s own odds where they are known, and a guess under its rarest where they are not.`,
                `The Y-Ray Specs lie on no floor. Kecleon sells them at his dungeon stalls from dungeon level ${BALANCE.stallMinDungeonLevel['yray_specs']}, and never in town.`,
            ], table: LOOKALIKE_TABLE,
            links: [
                section(FLOOR_LOOT_SECTION_ID, 'Loot on dungeon floors: which dungeons lay each lookalike'),
                { label: 'Lookalike items in Explorers of Sky (Bulbapedia)', href: 'https://bulbapedia.bulbagarden.net/wiki/Lookalike_item' },
            ] },
            { title: 'Keys, boxes and the Link Box', paragraphs: [
                'A Key opens one sealed staircase. Keys are found on floors, rarely, and Kecleon never sells them.',
                'A Link Box pays for one link between two moves. The green Kecleon sells them.',
                'Carry a box out of the dungeon and Xatu in the square opens it for free. He will not open it if your bag is full. A deposit box holds one item from its tier, from a Max Reviver Seed up to a Mega stone.',
                TREASURE_BOX_TEXT,
                TREASURE_BOX_FOE_TEXT,
            ], table: KEY_BOX_TABLE,
            difference: BOX_DIFFERENCE,
            links: [
                section(TREASURE_SECTION_ID, 'Keys, sealed chambers & deposit boxes: the odds'),
                section(EXCLUSIVE_SECTION_ID, 'Exclusive items: what each one does, and where to get it'),
            ] },
            { title: 'Crafting materials and tools', paragraphs: [
                'A material is crafting stock: wood, string, ore and the like. A tool is kept and never used up. The Watering Can is the tool for watering flowers.',
                'Neither is found on a dungeon floor or listed at the Trade Post. Both go to home storage. A material can be traded to a friend in your party; a tool cannot.',
            ], table: MATERIAL_TABLE, extraTable: TOOL_TABLE,
            difference: 'Materials and tools exist only in PMD Online. See Crafting for what they make.' },
        ],
    },
    SHOPS_SECTION,
    TREASURE_SECTION,
    EXCLUSIVE_SECTION,
    {
        id: 'party', title: 'Your team',
        summary: 'Levels, moves, evolution and who comes with you.',
        inShort: [
            `A dungeon team is your leader and up to ${MAX_PARTY_SLOT} more Pokémon. With other players, each brings only their leader.`,
            `Every Pokémon on the team gets the experience of a knockout, whoever landed it (${percent(BALANCE.regularOnlyExpScale)} of it for a foe only regular attacks ever hurt), and a level-up can teach a move.`,
        ],
        sources: [
            'src/app/shared/lib/xp-engine/xp-engine.ts',
            'src/app/features/dungeon/lib/progression/move-learn.ts',
            'src/app/features/dungeon/lib/progression/evolution.ts',
        ],
        topics: [
            { title: 'Who goes in', paragraphs: [
                `A dungeon team is the leader and up to ${MAX_PARTY_SLOT} more. Arrange it at Chansey’s desk in the square.`,
                'A boss’s HP grows with every teammate it faces, the same for a partner of yours as for another player’s leader.',
                'Playing with other people, each player brings only their leader.',
                'You can hand the lead to a teammate mid-floor. If the leader faints on a solo run, the run ends, unless a Reviver Seed saves it.',
            ] },
            { title: 'Experience and levels', paragraphs: [
                'Every species uses the same level curve.',
                `From dungeon ${BALANCE.openingExpPace.fullThroughIndex + 1} on, a knockout is worth more to a Pokémon below the foe’s level and less to one above it, as in the main games. A foe at level 70 pays a level 25 teammate about ${LOW_LEVEL_SHARE} times what it pays a level 70 leader, so a new recruit catches up quickly beside a strong team.`,
                'A team that wins about three fights a floor reaches each dungeon close to its recommended level. If yours is below it, fighting more on each floor closes the gap.',
                `A foe knocked out by regular attacks alone, yours or your partner's, pays ${percent(BALANCE.regularOnlyExpScale)} of its experience. Anything else that hurt it pays the whole award, even with a regular attack as the last blow: a move that landed (a status move too), Struggle, a thrown item, a trap or a status like poison.`,
            ], diagram: EXPERIENCE_STEPS,
            difference: `Explorers of Sky pays the same for a foe whatever level you are, and gives each species a level curve of its own. The first ${BALANCE.openingExpPace.fullThroughIndex} dungeons here pay as it does: a knockout moves a Pokémon as far through its level as there. After them the main games’ formula takes over, on Explorers of Sky’s base experience for each species. Explorers of Sky also halves the award for a foe no move hit; here the smaller share is only for a foe nothing but regular attacks ever hurt, so a thrown item or a trap keeps the whole award.`,
            figure: { kind: 'capture', media: 'dungeon-level-up',
                caption: 'Right after a knockout: the log names the experience, and the leader grows a level.' } },
            { title: 'Relearning and linking moves', paragraphs: [
                `Electivire on the Guild Grounds teaches forgotten level-up moves back for ${commas(BALANCE.relearnCost)} Poké each, and egg moves for ${commas(BALANCE.eggMoveCost)} Poké each to higher-ranked teams. A Pokémon you hatched from an Egg pays ${commas(BALANCE.eggMoveHatchedCost)} Poké for each egg move.`,
                'The egg moves he teaches are Explorers of Sky’s and the main series’ together, for the whole line: an Eevee and everything it evolves into can learn Double Kick.',
                'Each Pokémon learns its level-up moves from the newest main-series game it appears in, at the levels that game gives. Electivire offers every level-up move on that list at or below the Pokémon’s level, whether or not it ever knew the move.',
                ...TM_TUTOR_PARAGRAPHS,
                ...PIT_TUTOR_PARAGRAPHS,
                `You can link up to ${BALANCE.maxLinkedMoves} moves so they fire in one turn, top to bottom. On the Link Moves page, pick a move, then the move to link it with: if the two are apart, the second moves to sit right under the first. Each link in a dungeon costs a Link Box, so a ${BALANCE.maxLinkedMoves}-move chain costs ${BALANCE.maxLinkedMoves - 1}.`,
            ], more: { paragraphs: [
                `Each linked move pays its own PP, and the whole chain loses ${percent(1 - BALANCE.linkedMoveAccuracyScale)} of its accuracy. In a dungeon the leader's chain also costs Belly on top of the turn's, as in Explorers of Sky: ${LINKED_CHAIN_BELLY_WORDS}. No slow-down makes it cheaper. Breaking a link gives nothing back and costs nothing.`,
            ] }, difference: 'Explorers of Sky teaches its own level-up lists. Here a Pokémon learns the newest main-series list instead, so a Gardevoir learns Moonblast, for example. Moves a Pokémon already knows are kept. Explorers of Sky never teaches an egg move back once it is forgotten, and its relearner is free. Linking costs a Link Box, as in Rescue Team.',
            links: [
                section(SHOPS_SECTION_ID, 'Money & shops: where TMs are sold'),
                section('crafting', 'Crafting: stations and recipe scrolls'),
            ] },
            { title: 'Evolution', paragraphs: [
                'Pokémon evolve at the Luminous Spring in town, never in a dungeon. A level, an IQ threshold, an item or a Luminous Ribbon can be the condition.',
                'A usual form becomes a regional form, like Alolan Raichu, only at the Luminous Spring in that form’s region: Saltlight, Skyreach Steps or Harrowfield. A regional form evolves along its own line at any Spring, so an Alolan Vulpix becomes an Alolan Ninetales in town.',
                'Evolving keeps your moves, experience and party slot.',
                'Some species learn a move on evolving, like Sylveon’s Disarming Voice. The Spring teaches it for free: a Pokémon with four moves already chooses one to forget, or keeps its four.',
            ], difference: 'Nothing needs a trade or friendship: a Link Cable, an item, an IQ or a Luminous Ribbon takes their place.',
            links: [section(EVOLUTION_SECTION_ID, 'Evolution & evolution items: every condition, and Eevee’s evolutions')] },
        ],
    },
    EVOLUTION_SECTION,
    {
        id: 'recruitment', title: 'Recruitment & IQ',
        summary: 'Recruit the Pokémon you beat, and feed Gummis for IQ skills.',
        sources: [
            'src/app/features/dungeon/lib/progression/recruitment.ts',
            'src/app/shared/lib/pokemon-data/pmd-gummi.ts',
            'src/app/shared/lib/pokemon-data/pmd-iq.ts',
            'src/app/shared/lib/pokemon-data/pmd-iq-legendary.ts',
        ],
        topics: [
            { title: 'Recruiting', paragraphs: [
                'When your leader knocks out a wild Pokémon, it may ask to join. A shiny always asks. If you say yes, it joins at once when your team has an open place, and goes to Kangaskhan Storage when it has none. It can join the party only once you own its Friend Area, and until then it waits in storage. Then you can give it a nickname.',
                'In a dungeon, Send home in the Team menu sends one of your own team to Kangaskhan Storage with its level, moves and held item. It cannot come back on that expedition. The leader cannot go: switch to another member first. The Pit, the Daily, the Weekly and the dojo do not offer it.',
                'To stop these questions, open Team in the dungeon menu and switch New recruits off. Shiny Pokémon and bosses still ask. In a party, your switch changes only your own recruits.',
                `Chance = the species’ base rate + the leader level bonus + your rank bonus + held items (the Friend Bow adds ${percent(getItemDef('friend_bow')?.held?.recruitBonus ?? 0)}) + Fast Friend (${percent(FAST_FRIEND_RECRUIT_BONUS)}), from 0 to 100%. Some species start below zero and need bonuses before they can join.`,
                `A beaten boss that is not shiny can join only on a later visit: ${percent(bossRecruitChance())} plus your rank bonus and held items, at most ${percent(bossRecruitChance({ rankBonus: 1 }))}. The leader level bonus and Fast Friend do not count for a boss. A shiny boss always asks.`,
                'Solo, a boss beaten on a later visit can ask to join even if you already have one, regular or shiny, in either order. You do not need to release the one you have.',
                'In a party, a teammate who already has that boss is not asked, and that counts one from the weekly raid or a trial of the Pit. Teammates who do not have it are asked, and the log tells the one who was passed over why.',
                'A boss that fights as a group (Tiny Woods’ Bidoof, Mt. Steel’s Meltan) asks to join only if it is shiny. A shiny one always asks.',
                `With a full roster, ${commas(BALANCE.rosterCap)} Pokémon, a wild Pokémon does not ask to join.`,
            ], table: RECRUIT_LEVEL_TABLE,
            difference: 'Rates come from the Mystery Dungeon tables, not main-series catch rates.',
            links: [section(FRIEND_AREAS_SECTION_ID, 'Friend Areas: why a recruit needs a home, and where to buy one')] },
            { title: 'What raises the recruit chance', paragraphs: [
                'Five things set the chance, and they add up: the species, your leader’s level, your team rank, a Friend Bow on your leader and your leader’s Fast Friend skill. Nothing else moves it.',
                `IQ alone does not help. Gummis raise IQ, and IQ counts only once it brings your leader Fast Friend, at IQ ${FAST_FRIEND?.iqvReq ?? ''} for IQ groups ${FAST_FRIEND ? listAnd(FAST_FRIEND.groups.split('')) : ''}. See Gummis and IQ below.`,
            ], bullets: [
                RECRUIT_KNOCKOUT_LINE,
                'Only your leader’s held item counts. A Friend Bow on your partner does nothing for recruiting.',
                `${listAnd([...RECRUIT_ALWAYS])} always join.`,
                ...RECRUIT_FLAT.length > 0 ? [`${listAnd(RECRUIT_FLAT.map(row => row.species))} join at a flat ${listOr([...new Set(RECRUIT_FLAT.map(row => percent(row.rate)))])} that no bonus changes.`] : [],
                `In the ${PIT_NAME}, only a shiny wild Pokémon asks to join. It goes to your storage, ${pitShinyLevelWords()}, or the level you met it at if that is lower.`,
                `No Pokémon asks to join in the dojo or the tutorial, or while your roster holds ${commas(BALANCE.rosterCap)} Pokémon.`,
            ], table: RECRUIT_FACTOR_TABLE, links: [RECRUIT_EOS_SOURCE] },
            { title: 'Gummis and IQ', paragraphs: [
                'IQ belongs to each Pokémon, up to 999. A Gummi of the eater’s type gives +5 IQ. Otherwise it gives +4 if its type is super effective on the eater, +3 neutral, +2 resisted and +1 immune. A dual type takes the better result.',
                `A Wonder Gummi gives +${flatIq('wonder_gummi')} and Nectar +${flatIq('nectar')}. In a dungeon each of them also restores ${GUMMI_DUNGEON_BELLY} Belly.`,
                `A Rainbow Gummi counts as every type, so it gives any Pokémon the +5 of its own type. In a dungeon it restores ${rainbowGummiBelly()} Belly.`,
                'Outside a dungeon, the juice bar at Spinda’s Café blends Gummis into juice for any Pokémon on your team, as many at once as you like. Berries that cure one condition go in too, a few a day (see Spinda’s Café).',
                'A Pokémon’s IQ group decides which skills it can ever learn. The first 492 Pokémon have their Explorers of Sky groups. Arceus and every later legendary or mythical have a group picked for how they fight, the same in a family. Every other later Pokémon takes its group from its Egg Group.',
            ], keyedBullets: [IQ_GROUP_TEXT.list], more: { table: IQ_GROUP_TABLE } },
            { id: IQ_SKILLS_TOPIC_ID, title: 'IQ skills', paragraphs: [
                iqGapSentence(),
                'Every skill a Pokémon learns starts on. You can switch any of them off, and back on, from IQ skills in its menu at Chansey’s desk. A skill switched off stays learned but does nothing in dungeons, which helps with ones that get in the way, like Gap Prober and Item Catcher when you pass items around. The Pokémon keeps the choice, and it holds in a party run too.',
                ...strongerSpeciesParagraphs(),
            ], table: IQ_TABLE },
        ],
    },
    {
        id: 'eggs', title: 'Eggs',
        summary: 'Win an Egg from a job on the board, carry it through dungeons, and hatch it in town.',
        sources: [
            'src/app/features/town/lib/eggs/board-egg.ts',
            'src/app/features/town/lib/eggs/egg-hatch.ts',
            'src/app/features/town/services/egg-hatch.service.ts',
            'src/app/shared/lib/records/egg-records.ts',
        ],
        topics: [
            { title: 'Where Eggs come from', paragraphs: [
                `Some daily jobs on the bulletin board show a “???” reward. About ${percent(EGG_BOARD_CHANCE)} of daily jobs carry an Egg, at any rank. Story jobs and rescues never do. On about ${percent(BOARD.rescueRecruitChance)} of the daily rescue jobs that carry no Egg, the “???” is the Pokémon you bring home instead: once the job is turned in, it asks to join your team.`,
                'The Pokémon inside is chosen from the base forms of the Pokémon on the floor the job is on, never a legendary, a mythical or Kecleon. Everyone who takes that job gets the same Pokémon.',
                'A job on an odd floor gives a male and a job on an even floor gives a female, where the Pokémon can be either.',
            ], difference: 'The same as Explorers of Sky, where Eggs are the reward of jobs listed as “???”. In Explorers of Sky a drink at Spinda’s Café can also lead to an Egg. The Juice Bar here never gives one.' },
            { title: 'One Egg at a time', paragraphs: [
                'You can hold one Egg. A new Egg goes into your bag, or into the Eggs tab of Kangaskhan Storage when your bag is full. While you hold one, an Egg job says “You can carry only one Egg.” and pays no Egg.',
                'Move the Egg between your bag and the Eggs tab at Kangaskhan Storage with Take along and Leave here. It never counts against storage space.',
                'An Egg in your bag is an item like any other when your team faints: it is lost unless you are rescued. The next Egg job gives you a new one.',
            ] },
            { title: 'Hatching', paragraphs: [
                `An Egg hatches once two things are true: it has been carried ${commas(BALANCE.eggs.hatchSteps)} steps through dungeons in your bag, and a daily reset (2:00 AM New York time) has come about a day after it arrived. An Egg that arrives within ${EGG_HATCH_SLACK_MINUTES} minutes after a reset can hatch at the next one; any other Egg waits for the reset after that.`,
                'Only steps you walk count, never a warp or being knocked back, and only while the Egg is in your bag. The day counts wherever the Egg is. The time is the server’s, so changing your device’s clock does nothing.',
                'Eggs hatch in town, never in a dungeon. When yours is ready you get a notice back in town, and the Egg’s row at Kangaskhan Storage gets a Hatch button. With a full roster it waits until you make room.',
            ], difference: 'Explorers of Sky hatches an Egg at Chansey’s Day Care after six to nine days, counted by dungeons left. Here the day and the steps are the owner’s rule.' },
            { title: 'What hatches', paragraphs: [
                `The Pokémon hatches at level ${BALANCE.eggs.hatchLevel} and joins your storage. It knows its level-${BALANCE.eggs.hatchLevel} moves, and each empty move slot gets a different egg move from the list its Egg can hatch with. A Pokémon that already knows four moves gets one egg move in its last slot.`,
                'Signed in, the Guild Register files it as it hatches, and its coat is the Register’s. A guest’s hatchling, or one the Register cannot file, has a wild recruit’s chance of being shiny.',
            ], difference: 'The same as Explorers of Sky: level 1 and egg moves from Explorers of Sky’s own lists. Pokémon newer than Explorers of Sky use the mainline lists, and hatch only if they have an egg move. Electivire also teaches main-series egg moves that no Egg hatches with.' },
            { title: 'Egg items', paragraphs: [
                `${listAnd(EOS_EXCLUSIVE_ITEMS.filter(row => row.group === 'egg').map(row => row.family))} can hatch holding an item made for them, about ${percent(BALANCE.eggs.itemChance)} of the time. A female of a Pokémon that can be male or female never brings one. The item is made to help only the Pokémon it hatched with, and works from the bag. ${EGG_ITEMS_IN_GAME}`,
            ], difference: 'Explorers of Sky gives no number for this chance, so it is set here.' },
        ],
    },
    {
        id: 'where-pokemon-live', title: 'Where Pokémon live',
        summary: 'Search for a Pokémon to see every dungeon it lives in, pick a dungeon to see who lives there, or browse the Pokédex with every Pokémon’s home.',
        sources: [
            'src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts',
            'src/app/features/dungeon/lib/wildlife/wildlife-tiers.ts',
            'src/app/features/dungeon/lib/progression/recruitment.ts',
            'src/app/shared/config/regions/regions.config.ts',
            'src/app/shared/lib/camp-housing/camp-housing.ts',
            'src/app/features/wiki/lib/spawn-index.ts',
        ],
        topics: [
            { title: 'Find a Pokémon', paragraphs: [
                'Type a name in English, Spanish or Japanese, or pick a dungeon. Every list comes from the tables the game spawns from.',
                'How common is the share of the Pokémon on a floor that are this one, averaged over the dungeon’s floors. Common, Uncommon, Rare and Very rare are the words the dungeon gate uses, and they compare it with the most common Pokémon there.',
                'Some Pokémon live only on a band of floors. Recruiting is the base rate before your bonuses; see Recruitment & IQ for the bonuses.',
                'A searched Pokémon also lists its evolution family and where each of them lives, so if one is hard to find you can recruit another and evolve it.',
                'The Pokédex lists every Pokémon one generation at a time, in National Dex order, with every place it lives on its row: each dungeon, and any other way to meet it. A Pokémon with no home of its own says which one it evolves from.',
                'Each Pokédex row and each card also says how that Pokémon evolves: what it evolves from and into, and what each step takes at the Luminous Spring.',
                'Every card and row names the Friend Area that Pokémon lives in and its price at Sudowoodo’s Wares. A recruit can join your party only once you own its Friend Area, so check it before you set out.',
            ], note: 'The dungeon gate hides Rare and Very rare Pokémon until your first clear there. This page shows them all.',
            finder: 'spawn-finder',
            links: [
                section('recruitment', 'Recruitment & IQ: the bonuses'),
                section('evolution', 'Evolution & evolution items'),
                section('friend-areas', 'Friend Areas: where to buy each one'),
                section('shiny', 'Shiny Pokémon'),
            ] },
            { title: 'Regional forms', paragraphs: [
                `The Pokédex lists ${REGIONAL_FORMS.length} regional forms, each under its own number next to the usual form. Search for one the way you would say it, “Galarian Linoone”, or as the Pokédex spells it, Linoone-Galar.`,
                `${REGIONAL_HOMES_LINE} Travel needs you signed in with your Minecraft player linked in Settings, and Pokémon check in at Chansey’s Traveling Pokémon tab.`,
                ...REGIONAL_SPRING_LINES,
                `A regional form takes what its usual form takes: a Pikachu needs a Thunder Stone for Alolan Raichu as for Raichu, and at Saltlight you choose which. ${TOWN_SPRING_REGIONAL.length > 0
                    ? `The Spring in town offers a regional form only to a Pokémon already in a form of that region (${listAnd(TOWN_SPRING_REGIONAL)}), and names the Spring to visit for any other regional form your Pokémon is ready for.`
                    : 'The Spring in town offers only the usual forms, and names the Spring to visit for a regional one your Pokémon is ready for.'}`,
                `${REGIONAL_EVOLVING.length} regional forms evolve further at the Luminous Spring: ${listAnd(REGIONAL_EVOLVING)}.`,
                ...(REGIONAL_STUCK.length > 0 ? [`No Luminous Spring evolves ${listAnd(REGIONAL_STUCK)} into its regional evolution yet.`] : []),
            ], table: REGIONAL_FORM_TABLE,
            ...(REGIONAL_REGISTER_PENDING ? {
                note: 'A Pokémon registered with the Guild Register cannot evolve from a usual form into a regional one, because the register does not record those evolutions. It can still take the usual form, and a regional form it already is still evolves along its own line.',
            } : {}) },
        ],
    },
    {
        id: 'shiny', title: 'Shiny Pokémon',
        summary: 'A shiny Pokémon wears a rare different coat. Here are the odds, where they roll, and how to keep one.',
        sources: [
            'src/app/shared/config/balance.config.ts',
            'src/app/features/dungeon/lib/turn-system/enemy-spawner.ts',
            'src/app/shared/lib/pokemon-data/legendary.ts',
            'src/app/features/dungeon/lib/shiny-sighting.ts',
            'src/app/features/dungeon/lib/floor-contents.ts',
            'src/app/features/dungeon/scenes/boss-floor.ts',
            'src/app/features/fishing/lib/fishing-roll.ts',
            'src/app/core/services/save/save.service.ts',
        ],
        topics: [
            { title: 'Shiny odds', paragraphs: [
                `A wild Pokémon in a dungeon can be shiny: each one that appears on a floor rolls its own ${oneIn(BALANCE.shinySpawnChance)} chance. A dungeon’s boss rolls ${oneIn(BALANCE.shinyBossChance)}. A legendary or mythical Pokémon rolls ${LEGENDARY_SHINY_ODDS}, wild or as a dungeon’s boss. Only a trial of the ${PIT_NAME} and the weekly raid always hold a shiny legendary.`,
                'A shiny only looks different. Its stats and moves are the same as any other of its species. Knock one out with your leader and it always asks to join. In a party, everyone sees the same coat.',
                'A shared seed cannot promise a shiny. Every run rolls its own coats, so two runs from the same expedition code or rescue meet the same Pokémon on the same floors, but not the same shinies.',
                'A run you rest and resume is still the same run, and keeps its shinies. The floor you come back to has the shinies it had when you left, and no new ones. A shiny you already knocked out on it does not come back.',
                'You will know one when you see it. As soon as a wild shiny is on your floor, from the start or later, a chime plays and the log says you hear one, but not who or where it is. The first time your leader can see it, it sparkles, a chime plays and the log says "A shiny … appeared!", once per Pokémon per floor, and it sparkles and chimes again when it joins. On the floor map it is a gold star instead of a red dot.',
            ], table: SHINY_TABLE },
            { title: 'Getting a shiny', bullets: [
                'Recruit a wild shiny: knock it out with your leader and it always asks to join. It stays shiny.',
                'Beat a shiny boss: it always asks to join and stays shiny, even if you already have that boss, regular or shiny. In a party, a teammate who already has it is not asked.',
                'Win the weekly raid. Its legendary is always shiny.',
                `Beat a trial in the ${PIT_NAME}. Every ${PIT_BOSS_INTERVAL} floors a shiny legendary waits, and beating it sends it to your storage.`,
                'Fish at Whiscash Pond. The Super Rod and the day’s contest species double the odds.',
                'A Pokémon that travels here from the Minecraft server keeps its coat.',
            ] },
            { title: 'Keeping a shiny', bullets: [
                'A recruited shiny stays shiny for good.',
                'Evolving keeps the coat: the Luminous Spring changes the species and nothing else.',
                'Colosseum fighters never join, so a shiny one there cannot be kept.',
            ], links: [
                section('where-pokemon-live', 'Where each Pokémon lives'),
                section('events', 'The weekly raid'),
                section('fishing', 'Fishing'),
            ] },
        ],
    },
    {
        id: 'rank', title: 'Team rank & jobs',
        summary: 'Rank gives you bag space, storage, better recruiting and more Trade Post stalls.',
        sources: [
            'src/app/shared/config/rank.config.ts',
            'src/app/shared/lib/rank/rank-engine.ts',
            'src/app/features/story/config/story-quests.ts',
            'src/app/features/dungeon/services/rescue.service.ts',
            'src/app/features/town/lib/missions/board-recruit.ts',
            'src/app/features/town/services/mission-turn-in/board-recruit-offer.service.ts',
            'src/app/features/dungeon/lib/request-leave-offer.ts',
            'src/app/features/dungeon/lib/missions/treasure-hunts.ts',
            'src/app/features/dungeon/lib/missions/outlaw-room.ts',
            'src/app/features/dungeon/lib/rescue-reward/rescue-reward.ts',
            'src/app/features/dungeon/services/rescue-code.service.ts',
            'src/app/features/dungeon/lib/rescue-code/rescue-code.ts',
            ...rescueShortcutSources(),
            'src/app/features/dungeon/lib/floor-contents.ts',
            'src/app/core/services/save/rescue-offer-escrow.service.ts',
        ],
        topics: [
            { title: 'The ladder', paragraphs: [
                `Rank points come from jobs, side quests, rescues and first clears, and the table below says how many each pays. A job pays when you turn it in at the bulletin board; a finished rescue is turned in for you when you are back in the square. The one thing that takes points away is stealing from a Kecleon shop: ${BALANCE.kecleonTheftRpPenaltyPer100} points for every 100 Poké of loot, rounded up, at most ${BALANCE.kecleonTheftRpPenaltyCap}, and never below zero. Rank changes in town, not during a run.`,
                `Each rank opens more: a bigger bag, more room in Kangaskhan’s storage, a better chance that a wild Pokémon asks to join, and more stalls at the Trade Post. Reaching a rank also pays its reward once: drop below it and climb back, and you get ${BALANCE.rankRepeatReward.qty === 1 ? 'one' : BALANCE.rankRepeatReward.qty} ${getItemDef(BALANCE.rankRepeatReward.itemId)?.name ?? 'item'} instead. The ladder table lists all four for every rank.`,
                ...RANK_TIERS.flatMap(tier => {
                    const item = rankQuestItem(tier);
                    return item ? [`Reaching ${tier.name} for the first time also puts a side quest on the bulletin board, and finishing it gives a ${item}. Teams that reached ${tier.name} before this quest was added were given the ${item} then, so they do not see it.`] : [];
                }),
                ...(RANK_BADGE_GLYPH.length ? [`${listAnd(RANK_BADGE_GLYPH)} still show an emoji badge.`] : []),
            ], table: RP_SOURCE_TABLE, extraTable: RANK_TABLE },
            { title: 'The bulletin board', bullets: [
                `A new board comes every day at 2 AM US Eastern, online or not. It shows up to ${DAILY_JOBS_MAX} jobs, all in dungeons your team has reached.`,
                'When you reach a new dungeon, its jobs are added the same day while the board has room. The jobs already on it stay.',
                'A dungeon’s jobs are the same for every player that day, so you and a friend can take the same one.',
                'Jobs: rescue, defeat an outlaw, find an item, deliver an item, or escort someone.',
                `On about ${percent(BOARD.rescueRecruitChance)} of the daily rescue jobs that carry no Egg, the “???” reward is the Pokémon you rescue. The job pays as usual, and once its turn-in is over, the Pokémon asks to join your team, at the level of the floor you found it on. Say yes and it waits at Kangaskhan Storage; say no and it goes home, and that Pokémon does not ask again. With a full roster it tells you it would have liked to join, and does not ask. Other players’ rescues and rescue codes never do this, because those are real teams.`,
                'An escort joins your team on the first floor and walks in beside your leader on every floor, in a party too. Keep it on its feet until the floor it asks for.',
                'Some jobs ask for more, and their notices say so: guard a client, bring out a treasure, or catch an outlaw that is a thief, leads a gang or wears a disguise. They pay the same as any other job at the same stars and floor.',
                'A client to guard walks in with you like any escort. On the floor the job asks for, an attacker is after it: beat the attacker while the client is still on its feet. If the client falls, or you leave that floor first, the job fails for that run, but you keep it and can try again.',
                `A client’s treasure is a ${itemName(TREASURE_HUNT_BOX_ID)} lying on the floor the job asks for. Pick it up and carry it off that floor. The box goes to the client, so you do not keep it. Leave the floor without it, or collapse with no rescue, and the job stays yours to try again. Rest (save & leave) on that floor, and the box is lying there again when you come back. A ${itemName(TREASURE_HUNT_BOX_ID)} of your own does not count.`,
                'A thief runs from you while it sees you, and turns to fight when it is cornered. It never leaves its floor.',
                'An outlaw with a gang waits in a room, and the gang drops in when you step inside, as in a Monster House. Only the outlaw has to fall. This can happen in any dungeon, even on a floor with a Kecleon shop.',
                'An outlaw in disguise looks like one of the floor’s wild Pokémon until a hit hurts it.',
                `You may hold ${BOARD.maxAcceptedMissions} jobs at once, and finish several in one run. At most ${BOARD.maxAcceptedRescues} of them can be other players’ rescues, so one run rescues ${BOARD.maxAcceptedRescues} teams at most. A finished rescue still waiting for the guild to confirm it does not count toward either number.`,
                'When a job is done in the dungeon, you are asked whether to leave. A finished job’s reward is yours either way; a found item still has to get out of the dungeon with you. Leaving brings your bag home, as an Escape Orb does.',
                'A client’s treasure does not have to get out of the dungeon: that job is done once you leave the box’s floor with it. Go on to the next floor and you are asked there whether to leave.',
                'In a party, every player is asked and answers alone: whoever leaves goes home with their run complete, and whoever stays keeps exploring. There is no vote.',
                `There are ${STORY_QUESTS.length} side quests, and they pay more.`,
            ], keyedBullets: boardDepthLines() },
            { title: 'Rescues', paragraphs: [
                'When your team collapses in a dungeon, another player can come and get you. Until somebody does, the run is kept as it was, and the collapse penalty waits.',
            ], diagram: SOS_STEPS, table: RESCUE_SIDES_TABLE, bullets: [
                'While your team waits, you cannot set out on a new expedition, join the weekly raid, follow your party into a dungeon or spar in the dojo. The Pit stays open.',
                'You cannot take jobs or rescues from the board while your team waits, because a run is still out.',
                'The board takes only a few SOS calls from you at once, and a few more in a day. Past that, the SOS goes out as a rescue code.',
                'The item you offered cannot be changed once the SOS is up.',
                'You can send back a rescuer who has not set out yet, or one who set out a good while ago, so that another rescuer can take your SOS. That costs you nothing.',
                'If the guild cannot be reached when a rescuer gets to your team, the rescue still counts. The rescuer’s run goes on as before, and the rescue is confirmed and turned in for them once the guild answers.',
                'Every SOS from the board you are paid for counts on your Guild’s card, rescues from before you joined included, whether or not the team thanks you. A rescue code does not count. If you leave a Guild, your rescues go with you.',
                ...rescueShortcutBullets(),
            ] },
            { title: 'Rescue codes', paragraphs: [
                'A rescue code works with no account, no board and no connection. Anyone with the game can answer it.',
                'A code rescue pays the rescuer the same rank points and item as a board one, but carries no offered item and no thank-you. A code SOS does not expire: it waits until you give up on it, and then the collapse penalty applies.',
                'If the same team is also on the board, whoever reaches you first brings you home.',
                'The same screen shares an expedition: a code that starts a friend’s run in a dungeon on the floors yours will have, with the same Pokémon on them and the same kinds of loot in the same places: a pile of Poké, a treasure, or an everyday item. What each item turns out to be, buried and boxed ones included, and which Pokémon are shiny are rolled fresh for every run, so a code never promises an item or a shiny.',
                'In a dungeon, Share seed in the menu gives the run you are on as one line to paste: the dungeon, the seed, its expedition code and the game version.',
            ], diagram: RESCUE_CODE_STEPS, difference: 'Rescue codes are this game’s own format. Wonder Mail from the original games does not work.' },
        ],
    },
    {
        id: 'multiplayer', title: 'Playing together',
        summary: 'You play solo until you team up: a party for friends, or Zosma, the shared town, to meet anyone.',
        inShort: [
            `Talk to Chimecho in the square to start a party of up to ${BALANCE.partyMaxPlayers} or join a friend’s with its code.`,
            'Sign in and press Join to walk Zosma, the shared town, with anyone else who joined it.',
        ],
        sources: [
            'src/app/features/multiplayer/services/party-session.service.ts',
            'src/app/features/multiplayer/services/floor-sync.service.ts',
            'src/app/features/multiplayer/lib/world-room.ts',
            'src/app/features/multiplayer/lib/emote/idle-emotes.ts',
            'src/app/shared/lib/population/population.ts',
        ],
        topics: [
            { title: 'Solo, party or Zosma', bullets: [
                'Solo is how every game starts. Your town is yours alone: no other player walks in it.',
                'A party is private. Only friends you share its code with, or invite, can join it, and you all see each other in town and in dungeons.',
                `Zosma is the one shared town. Anyone signed in can join it from Chimecho, up to ${WORLD_CAPACITY_DEFAULT} at a time, and its row says how many are in it: "In Zosma: 23 of ${WORLD_CAPACITY_DEFAULT}". When it is full, the next world opens beside it.`,
            ], note: '"Playing now", on the title and in the square, counts everyone with the game open, solo players too. You see only the players in your party or in Zosma with you.' },
            { title: 'Starting a party', paragraphs: [
                `Talk to Chimecho in the square to open Play Together. Start a party and share its code, or type in a friend’s. A party holds up to ${BALANCE.partyMaxPlayers} players.`,
                `A party code is ${SHARE_CODE_LENGTH} letters and digits. It never uses 0, O, 1 or I, and capitals, spaces and dashes do not matter when you type it.`,
                `Reload the page and the game rejoins your party for ${Math.round(BALANCE.partyRejoinTtlMs / 60000)} minutes, with a way to cancel. In a dungeon you go back into the run as it was saved when you reached your floor: your bag, your team and, in the Pit, the levels you reached. If the whole party reloaded, one of you resumes it from Expeditions in progress, on the bulletin board, and everyone else follows back into their own saved run.`,
            ], more: { paragraphs: [
                'Whoever opens the dungeon gate picks from their own list of dungeons, and the whole party goes in together, whatever each player has cleared. Each player brings only their leader.',
            ] }, figure: { kind: 'capture', media: 'play-together',
                caption: 'Play Together, at Chimecho in the square: start a party, or join one with a friend’s code.' } },
            { title: 'Do I need an account?', table: ACCOUNT_TABLE,
                paragraphs: [
                    'You can play a party without signing in. Signing in also lets the game route a party through its relay when a network blocks a direct link, such as a school network or mobile data. A guest who cannot reach a friend is asked to sign in and try again.',
                    // `SyncService`: the run's exit push, `markDirty({ soon })` at the shop and storage, the hide flush, the window, and the conflict prompt's `unsentOnDevice`.
                    'Signed in, your save goes to the server when a run ends, shortly after you buy, sell or move items at a shop or in storage, when you switch away from the game outside a dungeon, and every few minutes in between. A save the server did not answer is sent again. When the server holds a different save from this device, you are asked which one to keep, never replaced in silence, and the question says when this device has progress the server never received.',
                ] },
            { title: 'A shared dungeon', bullets: [
                'Every player builds the same floor from the same seed. One player hosts the floor, marked with a crown, and settles every hit on an enemy so all screens agree.',
                `Everyone near a fight gets the full reward for it: anyone within ${DANGER_RANGE_TILES} tiles of the foe while it stood, and anyone who helped from farther away by lowering its stats, giving it a status, or healing or boosting a teammate fighting it.`,
                'Items are first come, first served. Losing a race costs nothing.',
                'If the host leaves, another player takes over.',
            ] },
            { title: 'Co-op turns', paragraphs: [
                `A round waits only for players within ${DANGER_RANGE_TILES} tiles of an enemy, players an enemy attacked from farther away this round or last, and players who have already acted. Everyone else walks freely. Enemies act once per round, however many players act in it.`,
                `Each waited-on player has a ${BALANCE.coopTurnTimeoutMs / 1000}-second clock. When it runs out, the round goes on without them. The clock only runs with at least two players on the floor.`,
                'Cutscene readers are exempt from the clock.',
            ] },
            { title: 'When a teammate goes down', paragraphs: [
                'Falling in a party does not end your run. You stay on the floor, and the party is told.',
                'A teammate revives you with a Reviver Seed from their own bag: walk onto you, pick you from the seed’s list, or throw it at you. You come back with half HP, half PP and a full Belly.',
                'If nobody does, reaching the next floor brings you back at 1 HP.',
                'If a teammate escapes with an Escape Orb while you are down, they carry you out with them. If nobody on your team is left standing in the dungeon, your team is sent back as if you had all fainted.',
            ], note: 'Your own Reviver Seed cannot help once you are down. Carry seeds for your friends.' },
            { title: 'Zosma, the public town', paragraphs: [
                'Sign in, open Play Together and press Join. The square, the districts, the Stadium and the café fill with other players. Leave takes you out without touching your party.',
                'Quick Chat and emotes reach everyone in the same place. Team Talk, the free typing, stays in your party.',
                'Dungeons, spars, trades and home visits still happen in your party.',
            ], table: ZOSMA_TABLE,
            figure: { kind: 'capture', media: 'square-players',
                caption: 'Other players’ Pokémon in Pokémon Square, each under its name, and a Quick Chat line over the leader.' },
            more: { paragraphs: [
                `Press Invite on a player’s roster row to ask them into your party. An invite lapses after ${BALANCE.partyInviteTimeoutMs / 1000} seconds. Mute & hide hides a stranger and turns down their invites.`,
            ] } },
            ...(BALANCE.worldCafe
                ? [{ title: 'Eating at Zosma’s café', paragraphs: [
                    `In Zosma, one player runs Spinda’s Café and anyone may order. Every dish is ${BALANCE.cafeMeal.price} Poké.`,
                    `A meal makes your Belly bigger on your next expedition, started within ${BALANCE.cafeMeal.validGameDays} game days, and gives a small boost for its first ${BALANCE.cafeMeal.floors} floors. You carry one meal at a time.`,
                    `Cooks earn ${BALANCE.cafeMeal.wage} Poké a dish served, up to ${BALANCE.cafeMeal.wageDailyCap} a game day.`,
                ] }]
                : []),
            { title: 'The Stadium', paragraphs: [
                'The Stadium on the Guild Grounds is a rhythm game. Dance alone, or open a lobby and play the same song in time with whoever joins. Everyone on the floor sees everyone else dance, in their own outfits.',
            ] },
            { title: 'Talking', bullets: [
                'Quick Chat is a fixed set of phrases. Team rank unlocks more.',
                'Team Talk is free typing within your party.',
                'Emotes are bought in town and played from a wheel.',
                `Two happen by themselves in town, bought or not: run in circles for ${BALANCE.idleEmotes.spinCircleMs / 1000} seconds and you stop and spin, and after ${BALANCE.idleEmotes.afkNapMs / 60_000} minutes without a key, click or tap your Pokémon naps, if it has a sleeping pose.`,
                'While chat is open, press another player’s line for what you can do about them: View profile, Add friend, Mute or Report. Nothing happens until you pick one.',
                `In Zosma, walking into a place shows its last ${WORLD_RECENT_CHAT_MAX} lines from the past ${WORLD_RECENT_CHAT_MAX_AGE_MS / 60_000} minutes, so joining or reconnecting picks the conversation up.`,
            ] },
        ],
    },
    {
        id: 'home', title: 'Home & decorating',
        summary: 'Build, decorate and sleep in your own place, and invite friends over.',
        inShort: [
            'Your base is a camp on your plot, beside the west road. Persian’s loans grow it from a tent into a bigger house.',
            'Build it room by room, and furnish it from Sudowoodo Wares.',
        ],
        sources: [
            'src/app/features/home/ui/dialog/pack-room-dialog/pack-room-dialog.component.ts',
            'src/app/shared/config/home.config.ts',
            'src/app/features/home/view-3d/rooms/pack-sets.ts',
        ],
        topics: [
            { title: 'Your base', paragraphs: [
                `Your base stands on a base camp: one of ${CAMPS.length} grounds you choose for it. Change of Ground at Sudowoodo’s moves it.`,
                'A base camp is not a Friend Area. Friend Areas are the homes your recruits live in, and you buy them one by one.',
                'Visitors see your home but cannot change it.',
            ], links: [section(FRIEND_AREAS_SECTION_ID, 'Friend Areas: where your recruits live, and what each costs')], figure: { kind: 'capture', media: 'base-camp',
                caption: 'A base on its camp in 2D, with the house and the yard around it.' } },
            ...HOME_TOPICS,
            { title: 'Sleeping', paragraphs: [
                `Sleep in a bed at home once a game day to be well rested. Your next expedition, started that day or the next, has a Belly ${BALANCE.home.restedMaxBellyBonus} bigger.`,
                'The Pit, the raid, the dojo and spars do not use it up.',
            ] },
            { title: 'The Reviver Seed Bed', paragraphs: [
                `Craft a Reviver Seed Bed and plant it in the yard. It ripens ${hoursText(CROPS.reviver.growHours ?? BALANCE.gardenGrowth.growHours)} hours of server time after planting, and each game day’s watering (rain counts) takes ${hoursText(BALANCE.gardenGrowth.wateredBoostHours)} hours off. Harvest it for ${BALANCE.homeCrops.reviverYield} Reviver Seed. A dry bed never dies.`,
                `Your plot gives ${BALANCE.homeCrops.harvestsPerGameDay === 1 ? 'one harvest' : `${BALANCE.homeCrops.harvestsPerGameDay} harvests`} a game day.`,
            ] },
            { title: 'Home storage', paragraphs: [
                'The At home tab opens home storage, where materials and tools are kept. Your furniture waits in your home’s own list.',
            ] },
        ],
    },
    FRIEND_AREAS_SECTION,
    {
        id: 'crafting', title: 'Crafting',
        summary: 'Bring home materials, learn recipes, and make tools, furniture and clothes.',
        sources: [
            'src/app/shared/config/craft-recipes.config.ts',
            'src/app/core/services/craft-bench/crafting.service.ts',
            'src/app/shared/lib/material-haul/material-haul.ts',
        ],
        topics: [
            { title: 'The Crafting Table', paragraphs: [
                'Place a Crafting Table in your house or yard, walk up and choose Craft. If you have one and it is not out, your house has a Set up Crafting Table button. The Crafting window has a tab for each kind of work.',
                `A new table is level 1. Upgrade it in the Crafting window: ${CRAFT_TABLE_UPGRADES.map(upgradeSentence).join(' ')} The level is yours, so every table you use has it. Players who owned an Anvil, Spinning Wheel or Loom start at level 2, and owners of a Sewing Machine or Potter’s Wheel at level 3.`,
                `Sudowoodo’s Workshop shelf sells the Crafting Table, the Hammer, Saw and Tongs, and wood, plant fiber and leather in bundles of ${BALANCE.crafting.workshopBundle}.`,
                'Crafting is instant and never fails. Materials come from your bag, then home storage. Tools are needed but never spent. Clothes go to your wardrobe.',
                'At a friend’s home you can craft with your own materials, at your own table level.',
            ], table: CRAFT_STATION_TABLE },
            { title: 'Recipes', paragraphs: [
                `There are ${RECIPES_OFFERED.length} recipes. You know ${STARTER_RECIPES.length} from the start: ${listAnd(STARTER_RECIPES)}. Recipe scrolls teach most of the rest.`,
                `${TAUGHT_RECIPES}You never lose a recipe.`,
                `The Workshop shelf sells ${WARES_CONFIG.scrollsPerDay} scrolls a day at ${BALANCE.crafting.scrollPrice} Poké each, the same for every player.`,
            ] },
            { title: 'Materials', paragraphs: [
                'Every clear brings home materials from what that place is made of: wood from a forest, ore from a cave, sand from a desert. The Pit gives none.',
                'In a party, everyone gets the same haul.',
                'You can also buy materials on the Workshop shelf or fish them out of Whiscash Pond.',
            ], table: HAUL_TABLE },
            { title: 'Recipe scrolls from dungeons', paragraphs: [
                `Every clear has a ${percent(BALANCE.crafting.haul.scrollChance)} chance to teach you a recipe you do not know yet. The Pit teaches none.`,
                'Which recipes a dungeon can teach depends on the kinds of place it is, the same kinds as its materials: a recipe turns up where the raw materials it is made from are found. A plank is made from wood, so a recipe that needs planks can come from a forest.',
                'The table below lists every recipe each dungeon can teach, not the odds of each. A clear that teaches one picks it at random from that dungeon’s recipes you do not know yet, so the fewer you have left there, the likelier each one is. Once you know them all, its clears teach nothing more.',
                'You know the materials and crafting tools other recipes need from the start, so scrolls never spend a turn on those.',
                'In a party, a clear that teaches a recipe teaches one to everyone who still has one to learn there, each picked from the recipes they do not know.',
            ], more: { table: RECIPE_SCROLL_TABLE } },
        ],
    },
    {
        id: 'flowers', title: 'Growing flowers',
        summary: 'Plant seeds, water them, and breed new colors. Flowers grow on the game server’s clock, even while you are away.',
        sources: [
            'src/app/shared/lib/garden/garden-growth.ts',
            'src/app/shared/lib/garden/garden.ts',
            'src/app/shared/config/flower-genetics.ts',
            'src/app/shared/lib/garden/garden-tools.ts',
            'src/app/shared/lib/garden/garden-tend.ts',
            'src/app/features/home/lib/planting-timelapse.ts',
        ],
        topics: [
            { title: 'How a flower grows', paragraphs: [
                `Plant a seed and it starts as a little dirt mound. It grows on its own from there: a sprout ${hoursText(FLOWER_STAGE_HOURS.sprout)} hours after planting, a bud at ${hoursText(FLOWER_STAGE_HOURS.bud)} hours and in bloom at ${hoursText(FLOWER_STAGE_HOURS.bloom)} hours.`,
                FLOWER_GROW_TIME_SENTENCE,
                'Growth runs on the game server’s clock, never your device’s. It carries on while you are away, and changing the time on your device does not speed it up.',
                'The garden catches up on missed days when you visit, and ends up where daily visits would have left it.',
            ], note: 'Offline, or before the game has heard the server’s time, nothing grows and watering does not speed anything up. A seed planted then starts its clock once the server’s time is known.',
            figure: {
                kind: 'planting-timelapse',
                caption: 'A flower bed from dirt mound to bloom, then watered. The hours under each picture come from the same rules the garden runs on.',
                journalAction: 'Open the planting guide',
            },
            table: FLOWER_STAGE_TABLE },
            { title: 'Watering', paragraphs: [
                `Carry a Watering Can, walk up to a flower and water it once a game day. Each day’s watering takes ${hoursText(GROWTH.wateredBoostHours)} hours off its growing time, so a flower watered every day blooms sooner.`,
                `Rain waters the whole garden for free, on about ${percent(BALANCE.plotRainChance)} of days.`,
                `A Grass-type resident waters ${GARDEN.helpers.grassWatersEach === 1 ? 'one thirsty flower' : `${GARDEN.helpers.grassWatersEach} thirsty flowers`} at night, driest first. Up to ${GARDEN.helpers.grassMax} of them help. Their water counts the same as yours.`,
                'A flower drinks once a game day however it was watered. Water can open a bud, but it never grows a flower past bloom. A bloom still wants its water: it breeds only when watered, and a dry one wilts.',
                'The game day turns at 2 AM US Eastern for everyone.',
            ] },
            { title: 'Compost', paragraphs: [
                `Compost takes ${hoursText(GARDEN.compostBoostHours)} hours off a seed, sprout or bud’s growing time. Each flower takes one a day.`,
                'Compost does not water, and a bloom or a wilted flower gets nothing from it. Offline it does not help either.',
            ] },
            { title: 'How a watered flower looks', paragraphs: [
                'A flower that has had its drink today shows it until the day turns. A bloom wears a sparkle, and a seed, sprout or bud a smaller damp mark, so the two are easy to tell apart. The time-lapse above draws it as dark soil and a sparkle.',
                'Sprouts, buds and blooms sway a little in the breeze. A dirt mound and a wilted flower hold still.',
                'With Reduce motion on, in the game’s settings or your device’s, no flower sways, and the time-lapse shows its five pictures side by side in a still row instead of playing them.',
            ] },
            { title: 'Looking after a flower', paragraphs: [
                'Walk up to a flower and press the button. If there is more to do than water, you choose from a list.',
                'Its look tells you its stage: a dirt mound, a sprout, a bud, a bloom in full color, or a pale, drooping wilt.',
                `Pick a bloom to keep it. Blooms are crafting materials, sorted by color. The stem stays: the plant goes back to a ${FLOWER_STAGE_WORDS[GARDEN.pickRegrowStage]} and opens again about ${hoursText(PICK_REGROW_HOURS)} hours later, sooner if you water it.`,
                'A Shovel digs a flower up whole, genes and all, so you can plant it somewhere else. Without one, the decoration editor will not move a flower.',
                'With a Shovel, a seed can go into a seed bag instead. The bag keeps its genes until you plant it. The Team Log lists your seed bags.',
            ], note: 'There is no card yet that says exactly how far along a flower is or when its next stage comes. For now its look is the guide.' },
            { title: 'Wilting and weeds', paragraphs: [
                `A bloom left dry for ${BALANCE.flowerWiltDays} days wilts. Water it to bring it back. Dry days count from the day it opened at the earliest.`,
                `A bloom left dry for ${BALANCE.flowerDeathDays} days dies and turns to weeds.`,
                `A flower dry for ${GARDEN.weeds.neglectDays} days can sprout weeds on a free tile beside it: a ${percent(GARDEN.weeds.chance)} chance a night, and at most ${GARDEN.weeds.perRoomPerDay === 1 ? 'one new patch' : `${GARDEN.weeds.perRoomPerDay} new patches`} a room a night. Weeds take up space but do not spread.`,
                `Pull weeds for ${GARDEN.weeds.fiberYield} Plant Fiber. About ${percent(GARDEN.weeds.luckyCloverChance)} of patches hide a four-leaf clover, and you can see which ones before you pull.`,
            ] },
            { title: 'Breeding and color', paragraphs: [
                `Breeding happens when the game day turns, at 2 AM US Eastern. Two watered blooms of the same species that touch, diagonals included, can breed if an empty tile is nearby. Each try has a ${percent(BALANCE.flowerBreedChance)} chance.`,
                'Only blooms that have been open since that day began can breed, so a flower that opens during the day first breeds a night later.',
                `A watered bloom with no partner can copy itself instead, with a ${percent(BALANCE.flowerCloneChance)} chance. A room gets at most ${BALANCE.flowerSpreadLimit} new seedlings a day, and only where there is room for them.`,
                'Color comes from hidden genes. Two flowers of the same color can carry different genes.',
                `A gold rose comes only from two black roses. When they breed, ${percent(GARDEN.specialCrossChance)} of their seeds are gold.`,
                'Reloading does not reroll a breeding attempt.',
            ], table: {
                caption: 'Flowers',
                headings: ['Species', 'Colors', 'Hybrid'],
                rows: Object.values(FLOWER_SPECIES_DEFS).filter(def => !def.retired).map(def => [def.id, def.colours.join(', '), def.hybrids.join(', ') || 'None']),
            } },
            { title: 'Watering cans', paragraphs: [
                'The plain can waters one flower. A Copper can also waters the flowers around it and helps breeding a little.',
                'A Gold can helps breeding more, and it is the only way to start a radiant flower.',
            ] },
            { title: 'Friends, residents and seasons', paragraphs: [
                'A friend visiting your camp can water your flowers with their own can. Care from friends helps those flowers breed that night.',
                'Bug-type residents help flowers breed. Combee leave honey beside a garden in bloom.',
                'The season changes every week, on Monday when the raid does, and it is the same for everyone. Spring, summer, fall and winter each last a week, so all four pass in four weeks.',
                'Spring helps breeding and winter slows it. Summer brings more weeds and winter none. Fall hides more clovers.',
                `No mix of help pushes a breeding chance past ${percent(GARDEN.breedChanceCap)}.`,
            ] },
            { title: 'Radiant flowers', paragraphs: [
                'Radiant is a sparkle, not a color. A flower with the hybrid genes, watered with the Gold can, can give a radiant seed when it breeds or copies itself.',
                'A radiant flower that copies itself stays radiant. A cross never passes it on.',
                'The first radiant bloom of each species pays Play Yard tickets once, and the Garden Ledger marks it.',
            ] },
            { title: 'Rewards', paragraphs: [
                `The Garden Ledger records each first bloom. A hybrid’s first bloom pays ${BALANCE.flowerHybridTickets} Play Yard tickets. Every color of a species unlocks its Wild variant at Wares.`,
            ] },
        ],
    },
    {
        id: 'fishing', title: 'Fishing',
        summary: 'Fish at Whiscash Pond on the Landing for Pokémon, junk, pond tickets, prizes and your catch log.',
        sources: [
            'src/app/shared/config/fishing/fishing.config.ts',
            'src/app/features/fishing/lib/fishing-roll.ts',
            'src/app/features/fishing/services/fishing.service.ts',
            'src/app/features/fishing/services/catch-landing.service.ts',
            'src/app/features/fishing/lib/reel-sim.ts',
            'src/app/shared/lib/fishing-records/fishing-records.ts',
        ],
        topics: [
            { title: 'Casting', paragraphs: [
                `Whiscash Pond is on the Landing. It opens after ${townFeatureOpens('pond')}.`,
                'Cast and wait for a bite. A bite stays on the hook until you strike, so there is no rush.',
                'Then reel the fish in with the same button. Hold it to lift the catch band and let go to let it sink. Keep the fish inside the band until the meter fills. If the meter empties, the fish gets away.',
                'Rarer fish fight harder. A better rod makes the band wider.',
                `A bite is a Pokémon or junk. One bite in ${Math.round(1 / BALANCE.fishJunkChance)} is junk.`,
            ], note: 'The pond needs 3D. Without it, the pond says so.' },
            { title: 'Rods', paragraphs: [
                'You always fish with your best rod. Rods & Prizes at the pond lists the rest and what opens each.',
                'A better rod widens the catch band and changes what bites. The Old Rod never hooks a very rare Pokémon.',
                `Shiny odds are ${oneIn(BALANCE.fishShinyChance)}, or ${oneIn(BALANCE.fishShinyChanceSuperRod)} with the Super Rod.`,
            ], table: FISHING_ROD_TABLE, extraTable: FISHING_BITE_TABLE },
            { title: 'What bites', paragraphs: [
                'At first only Pokémon at the start of their evolution line bite, along with a few weak ones that never evolve. An evolved Pokémon bites once your team has cleared a dungeon as deep as the first one it lives in.',
                'A kind of Pokémon with nothing open to you yet never bites, and its share goes to the others.',
                `Every catch arrives at level ${BALANCE.fishCatchLevel}, or at your leader’s level if that is lower, and goes to your storage.`,
                `When your storage is full, at ${commas(BALANCE.rosterStorageCap)} Pokémon, a catch is let go.`,
                'Legendary and mythical Pokémon never bite.',
            ] },
            { title: 'Tickets and the daily contest', paragraphs: [
                `Each Pokémon you land pays ${BALANCE.fishTicketsPerCatch} pond ticket${BALANCE.fishTicketsPerCatch === 1 ? '' : 's'}, up to ${BALANCE.fishTicketCapPerDay} a game day. Junk pays none.`,
                'Each game day one Pokémon is the contest catch, the same for every player. It is picked from the common and uncommon Pokémon that bite from the pond’s first day, so anyone can land it.',
                `The first one you land that day pays ${BALANCE.fishContestBonus} more tickets, on top of the daily limit. Every contest catch has the Super Rod’s shiny odds, whatever rod you use.`,
                'Spend tickets under Rods & Prizes.',
            ], table: FISHING_PRIZE_TABLE },
            { title: 'Junk', paragraphs: [
                'Junk is never wasted. Pearls turn into Poké at once, a lost line is kept in your log, and everything else goes in your bag, or to storage when the bag is full.',
                'The lost lines are Whiscash’s. Finding them all is part of earning the Super Rod.',
            ], table: FISHING_JUNK_TABLE },
            { title: 'The catch log', paragraphs: [
                'The Log at the pond lists every Pokémon that can bite, in Pokédex order. One you have not caught yet shows only its number.',
                'For each one you have caught it keeps how many, the size of your biggest, and a mark if one was shiny. It also counts your catches and the lost lines you have found.',
                `A catch’s size is ${percent(BALANCE.fishSizeVarianceMin)} to ${percent(BALANCE.fishSizeVarianceMax)} of its species’ usual size, so a record is worth chasing.`,
            ] },
        ],
    },
    {
        id: 'dojo', title: 'The dojo',
        summary: 'Practice bouts against set teams, and friendly spars.',
        sources: ['src/app/shared/config/dojo/dojo.config.ts', 'src/app/features/multiplayer/services/dojo-session.service.ts'],
        topics: [
            { title: 'The belt ladder', paragraphs: [
                'Each solo bout gives a belt on its first win and opens the next. Each ruleset has its own arena and level cap. Repeat wins pay tickets.',
                'Spars are bouts against other players. Enemy damage tuning does not apply.',
            ], difference: 'A bout or a spar can cap your level. Your moves, held item and IQ skills come with you. Nothing on the mat touches your progress.' },
            { title: 'The mat’s own rules', keyedBullets: dojoRuleLines() },
        ],
    },
    {
        id: 'colosseum', title: 'Marowak’s Colosseum',
        summary: `The army run: one Pokémon in, ${COLOSSEUM.bouts} bouts, and the army you build to win the Final.`,
        sources: [
            'src/app/features/colosseum/lib/colosseum-army-run.ts',
            'src/app/features/colosseum/lib/colosseum-daily.ts',
            'src/app/features/colosseum/lib/colosseum-daily-board.ts',
            'src/app/features/colosseum/lib/colosseum-kit.ts',
            'src/app/features/colosseum/lib/colosseum-opponents.ts',
            'src/app/features/colosseum/lib/colosseum-own.ts',
            'src/app/features/colosseum/lib/colosseum-renown.ts',
        ],
        topics: [
            // What How to play opens on (doc 64, finding 11): at most 90 words, held by the spec.
            { title: 'In short', bullets: [
                `Pay ${commas(COLOSSEUM.entryFee)} Poké and pick one of ${COLOSSEUM.starterOffers} starters.`,
                `Fight ${COLOSSEUM.bouts} bouts. The last one is the Final.`,
                'After each bout before the Final, take one more Pokémon.',
                `You have ${COLOSSEUM.hearts} hearts. A loss costs one, and the run ends when they are gone.`,
                `Each win adds to your purse. Between bouts, cash out to keep it, or go on for the Final’s ${commas(COLOSSEUM.finalPrize)} P prize.`,
                `Your army fights by itself. To order a fighter yourself, press Take control, from turn ${COLOSSEUM.hopInBellTurns[1]} of any bout.`,
            ] },
            { title: 'The run', paragraphs: [
                'The Colosseum is on the Guild Grounds. The dojo must be open to you first.',
                `Entry costs ${commas(COLOSSEUM.entryFee)} Poké from the money you carry. Pick one of ${COLOSSEUM.starterOffers} starters, then fight a card of ${COLOSSEUM.bouts} bouts, the last one the Final. After each bout one more Pokémon joins, so your army grows from 1 to ${COLOSSEUM.teamCap}.`,
                `You have ${COLOSSEUM.hearts} hearts. A loss costs one; a draw costs none. The Final is played whatever your hearts.`,
                'Each win adds a prize to the purse. Before any bout you may cash out, once the purse holds something. Leaving between bouts keeps the run open, and reloading replays the same bout.',
            ], difference: 'The army belongs to the run, levels with the card, and never joins your roster. Of your own team, only a copy of one Pokémon can fight in it.',
            ...(COLOSSEUM.playerOpen ? {} : { note: 'The arena is not open to players yet, and its numbers may change.' }) },
            { title: 'The card', paragraphs: [
                'Each bout is matched head for head. You see one opponent at a time, and no species is on both sides.',
                `A bout plays itself. After ${COLOSSEUM_TURN_LIMIT} turns, the side with more of its HP left wins.`,
            ], table: COLOSSEUM_CARD_TABLE },
            { title: 'Building your army', paragraphs: [
                `After a win, take one of the species you beat or one of ${COLOSSEUM.recruitOffers} offers. After a loss or draw, take an offer. Bigger Pokémon are offered later in the card. There are no legendaries and no repeats.`,
                'Every fighter starts each bout at full HP. The moves of Marowak’s Pokémon are set for you.',
                `Once a run, you may bring one of your own Pokémon as your pick, starter or later: press Bring your own. Its base stat total sets when it fits: ${COLOSSEUM_OWN_SIZES}. Legendary and Mythical Pokémon cannot come, nor can a species already in your army or on the card.`,
                'It fights with its own moves, at your army’s level. Its held item stays home. It is a copy, so your Pokémon gains nothing and loses nothing.',
            ] },
            { title: 'Placing your army', paragraphs: [
                `Before a bout, place your fighters on your side of the pit, up to ${COLOSSEUM.formationDepth} lines deep. Keep ranged fighters back and sturdy ones in front.`,
            ] },
            { title: 'Taking control', paragraphs: [
                'A bout plays at 1×, 2× or 3× and can be paused.',
                'You may take control of one of your fighters in every bout, from turn 1. Pick a move and a target each turn, switch to another fighter, or hand it back.',
            ] },
            { title: 'Kit pieces', paragraphs: [
                `Your kit holds ${COLOSSEUM.kitSlots} pieces, and each works on your whole army every bout.`,
                `After each win before the Final, take one of ${COLOSSEUM.spoilsPieces} pieces or a pouch of seeds or orbs, or pass. Spoils rarities: ${rarityWeights(COLOSSEUM.pieceRarityWeights)}.`,
                `Kecleon’s stall sells pieces from the purse: ${commas(COLOSSEUM.stallPrices.common)} P common, ${commas(COLOSSEUM.stallPrices.uncommon)} P uncommon, ${commas(COLOSSEUM.stallPrices.rare)} P rare.`,
                `A stat’s kit bonus stops at +${COLOSSEUM.kitStatCapPct}%, and healing at ${COLOSSEUM.kitRegenCapPct}% a turn.`,
            ], table: COLOSSEUM_KIT_TABLE },
            { title: 'Seeds and orbs', paragraphs: [
                `The pouch holds ${COLOSSEUM.pouchSlots} stacks. They come from the Spoils and the stall, never your bag, and end with the run.`,
                `Use at most ${COLOSSEUM.itemsPerBout} a bout and one a turn. The opponent uses none.`,
            ], table: COLOSSEUM_TOKEN_TABLE },
            { title: 'Prizes and the Final bet', paragraphs: [
                `The fee is spent either way, so ${COLOSSEUM_BREAK_EVEN === null ? 'only the Final’s prize puts a run ahead' : `a run is ahead once it has won ${COLOSSEUM_BREAK_EVEN === 1 ? 'a bout' : `${COLOSSEUM_BREAK_EVEN} bouts`}`}.`,
                'Before the Final you may stake the whole purse, double or nothing. A draw gives it back.',
                `The most one run can pay is ${commas(COLOSSEUM_RUN_CEILING)} P.`,
                `You may win ${commas(COLOSSEUM.dailyNetWinCap)} Poké a game day, net of fees. Then the gate closes until the next day.`,
            ], table: COLOSSEUM_END_TABLE },
            ...(COLOSSEUM.renownOpen ? [{ title: 'Renown', paragraphs: [
                `Every bout you win earns Renown: ${COLOSSEUM.renownPerBout.slice(0, FINAL_BOUT).map((points, bout) => `${points} for bout ${bout + 1}`).join(', ')}, and ${COLOSSEUM.renownPerBout[FINAL_BOUT]} for the Final. The Daily Card earns it too.`,
                'Renown only goes up. You never spend it, and losing a bout or cashing out takes none away.',
                'It opens four looks, each by itself when you reach its number. They are only for show: Renown never makes your army stronger and never pays Poké.',
                'The Renown button on the arena’s start panel shows what you have, and is where you choose your flags and your fans.',
            ], table: COLOSSEUM_RENOWN_TABLE }] : []),
            { title: 'The Daily Card', paragraphs: [
                'Marowak posts one Daily Card a game day, the same for every player. The opponents, the starters, the offers and the way each bout rolls are all shared, so the same choices give the same result.',
                `You get one attempt a day. The rest is as in a normal run: ${commas(COLOSSEUM.entryFee)} Poké to enter, the same prizes, cash out and Final bet. What you win counts toward the same ${commas(COLOSSEUM.dailyNetWinCap)} Poké daily limit, and once you reach the limit the Daily Card is closed too.`,
                'You cannot bring your own Pokémon to the Daily Card, because everyone picks from the same offers.',
                'Only one run can be open at a time. Finish it or cash it out before you start the Daily Card, or a normal run after it.',
                'The new card comes at 2:00 AM New York time. A Daily Card still open then can be finished, and counts for the day it started.',
                'Your save keeps your latest Daily Card and your best one: how each bout went, how the run ended and the Poké it paid. The best is the one with the most bouts won, then the most Poké.',
                'You can copy your result as one line to share. It includes a short card code. A game update during the day can change the card, so compare results only when the date and the code both match.',
                'Signed in, you and your friends are ranked on the same card: the most bouts won first, then the most Poké. Open it with Friends ranking on the arena’s start panel. Only your friends see your result, and you see only theirs. It shows today and yesterday.',
                'The game sends your result by itself. The first result of the day counts, whichever save slot or device it came from. It counts if it is sent before the next game day ends.',
                'Your place in the ranking pays nothing. Until you finish today’s card you see which friends have played, but not how they did.',
                'If an update changes the card during your run, Marowak calls it off. You get the purse, the fee and your attempt back, and can play the new card until the day turns.',
            ] },
        ],
    },
    {
        id: 'pastimes', title: 'The Play Yard & other pastimes',
        summary: 'Games that pay tickets. Nothing here can set your progress back.',
        sources: ['src/app/shared/lib/minigames/yard-games.ts', 'src/app/features/town/config/yard-prizes.ts'],
        topics: [
            { title: 'The Play Yard', bullets: [
                'Play chess, Gummi Drop or Concentration against another player or a townsperson.',
                `Wins pay ${BALANCE.yardTicketsPerWin} tickets, up to ${BALANCE.yardTicketCapPerDay} a day.`,
                'Munchlax’s prize wall trades tickets for home tables and Quick Chat phrases. A table placed at home can be played there too.',
            ] },
            { title: 'Other games', bullets: [
                'Munchlax plays rock-paper-scissors: one scored game a day.',
                'The casino has a coin toss, blackjack and a daily dig.',
                `Money staked on a spar is held for ${Math.round(BALANCE.casino.sparPoolLifetimeMs / 60000)} minutes and paid out when the bout ends.`,
            ] },
        ],
    },
    {
        id: 'cafe', title: 'Spinda’s Café',
        summary: `A cooking game on the Guild Grounds: run Spinda’s kitchen for ${CAFE.run.days} days, alone or with your party.`,
        sources: [
            'src/app/shared/config/cafe/recipes.config.ts',
            'src/app/features/restaurant/lib/kitchen/kitchen-recipes.ts',
            'src/app/features/restaurant/lib/kitchen/kitchen-machine.ts',
            'src/app/features/restaurant/lib/kitchen/kitchen-run.ts',
            'src/app/features/restaurant/scenes/restaurant.scene.ts',
            'src/app/features/restaurant/ui/dialog/juice-bar/juice-bar.model.ts',
            'src/app/features/restaurant/lib/berry-juice/berry-juice.ts',
            'src/app/features/dungeon/lib/gummi-feed.ts',
        ],
        topics: [
            { title: 'Starting a shift', paragraphs: [
                `Spinda’s Café stands on the Guild Grounds, with Spinda at the door. It opens after ${townFeatureOpens('restaurant')}.`,
                `Walking in shows the café’s card. New run starts a run of ${CAFE.run.days} days on your own. Continue picks a saved run up at its next day. Cook together seats you at the chef’s table.`,
                `The first time, New run is Help Spinda out instead: a ${CAFE.tutorial.seconds}-second solo shift cooking ${listAnd(CAFE.tutorial.menu.map(dishName))}${CAFE_ASSIST.patience[CAFE.tutorial.patienceAssist] === 0 ? ', where nobody walks out' : ''}.`,
                'Recipes, on the café’s card and on the pause menu of a day you cook alone, shows how every dish is made. The dishes on your menu come first.',
                `At the chef’s table one player picks a layout, a menu of ${BALANCE.restaurantLobby.menuMin} to ${BALANCE.restaurantLobby.menuMax} dishes, where the customers come from, and the settings. Each chef readies or vetoes the picks. Up to ${CAFE.maxChefs} chefs from your party cook; anyone else in the party can watch.`,
            ] },
            { title: 'The kitchen', paragraphs: [
                `A day is lost once ${lostLimit(1)} customers walk out, one more for each extra chef. A customer walking out also breaks the combo.`,
                `At ×1 patience a group waits ${CAFE.patience.queue} seconds in line, ${CAFE.patience.order} to order and ${CAFE.patience.food} for its food, ${CAFE.patience.foodPerTier} more for each café level the dish needs.`,
                `Chop in a steady rhythm for extra strokes. A finished pot burns after ${CAFE.potDoneWindowSeconds} seconds, a pan after ${CAFE.panDoneWindowSeconds}.`,
                'Every plated dish needs a clean plate. Bus the table after the meal and wash the plate at the sink. A pressed drink comes in a bottle and needs no plate.',
                `Between days, the run’s till buys upgrades that last the rest of the run, and the menu grows by one dish, up to ${CAFE.run.menuMax}.`,
                `If a chef drops out, they are held for ${CAFE.leaveGraceMs / 1000} seconds. Then what they carried is put down.`,
            ], difference: 'The café, its dishes and its kitchen exist only in PMD Online.' },
            { title: 'Dishes', paragraphs: [
                `${listAnd(CAFE_TIMED_DISHES)} ${CAFE_TIMED_DISHES.length === 1 ? 'is' : 'are'} timed: one ingredient straight onto a stove, and what it becomes depends only on how long it stays there. The ticket names the doneness the customer wants.`,
                `Served one band off, a timed dish pays ${payShare(CAFE.donenessPayByMiss[1])}. Two bands off, it pays ${payShare(CAFE.donenessPayByMiss[2])}.`,
                `Each game day has a special. It pays ×${CAFE.specialPayMult} and is ordered ${CAFE.specialOrderWeight} times as often as any other dish.`,
            ], table: CAFE_DISH_TABLE },
            { title: 'Stars and pay', paragraphs: [
                `A served dish pays its price times the combo, plus a tip of up to ${percent(CAFE.tipFraction)} of that. The longer the group waited, the smaller the tip.`,
                `Each dish served as ordered raises the combo by ×${CAFE.comboStepTenths / 10}, from ×${CAFE.comboStartTenths / 10} up to ×${CAFE.comboMaxTenths / 10}. A timed dish one band off holds it.`,
                `A day’s takings earn up to 3 stars against goals the layout sets. A team’s goals grow with its size: alone they are ${percent(cafeStarTeamShare(1))} of a full kitchen’s. The settings lift them, so three stars mean the same on any setting. With relaxed patience the goals count dishes served instead.`,
                `A day with no stars is lost. A three-star day gives you one ${listOr(CAFE.starGrantPool.map(id => getItemDef(id)?.name ?? id))}.`,
                `Every star counts toward the café’s level. Levels ${listAnd(CAFE.levelStars.slice(1).map((_, i) => String(i + 1)))} need ${listAnd(CAFE.levelStars.slice(1).map(String))} stars in all, and each opens new dishes, layouts or upgrades.`,
                `Each day of a run pays its whole share into the Poké you carry when the day closes, win or lose. Surviving all ${CAFE.run.days} days adds a bonus that brings the run to ×${CAFE.run.completeMult} of everything its days paid.`,
                `Cooking together splits the takings between the chefs, with a party bonus: ${CAFE.partyBonus.slice(1).map((bonus, i) => `×${bonus} for ${i + 2} chefs`).join(', ')}.`,
                `Pay is full until your café earnings reach ${commas(CAFE.run.fullPayPokePerDay)} Poké in a game day, and half above. A run you leave early has nothing more to pay, because its days are paid already.`,
            ] },
            { title: 'Lobby settings', paragraphs: [
                'The settings help a kitchen that wants more time. They change the star goals, never the pay.',
            ], table: CAFE_ASSIST_TABLE },
            { title: 'The juice bar', paragraphs: [
                'The café’s card has a Juice Bar row. Spinda blends a Gummi, a vitamin, a Life Seed, a Joy Seed or a Golden Seed from your bag or storage into juice for any Pokémon on your team. It does just what eating it in a dungeon does, and stays with that Pokémon.',
                `Gummis, vitamins and the Life Seed go by the handful: pick how many, or All. A Gummi raises IQ by what it would give that Pokémon in a dungeon (see Recruitment & IQ), and a handful stops at IQ ${MAX_IQ}, using only the Gummis eaten. A vitamin stops when Attack or Sp. Atk would pass ${BALANCE.boostLimits.attack} at Lv. ${MAX_LEVEL}, or Defense or Sp. Def ${BALANCE.boostLimits.defense}, and a Life Seed when max HP would pass ${BALANCE.boostLimits.maxHp}, so a weaker Pokémon takes more of them. The Status screen says how many it has had and the most it takes. A Joy or Golden Seed is one at a time, and a Pokémon at Lv. ${MAX_LEVEL} cannot have one.`,
                `Berry juice takes ${listAnd(JUICE_BERRY_IDS.map(id => getItemDef(id)?.name ?? id))}, mixed as you like. Every ${BALANCE.berryJuice.berriesPerIq} berries raise IQ by 1, whatever the Pokémon’s type. You choose how many of each go in. You can blend ${BALANCE.berryJuice.berriesPerDay} berries a game day (+${berryJuiceIq(BALANCE.berryJuice.berriesPerDay)} IQ), and the window says how many are left today. Fewer than ${BALANCE.berryJuice.berriesPerIq} do nothing and are not used. Berries stuck in your bag, locked in storage or held by a Pokémon can’t go in.`,
            ] },
        ],
    },
    {
        id: 'trading-rescues', title: 'Trading & the Trade Post',
        summary: 'Hand items to a friend in your party, or buy and sell at Pelipper’s Post.',
        sources: [
            'src/app/shared/lib/items/item-trade.ts',
            'src/app/features/town/services/market.service.ts',
            'src/app/shared/lib/items/treasure-rates.ts',
        ],
        topics: [
            { title: 'Trading in your party', paragraphs: [
                `Open Play Together and press Trade beside a party member. Each of you puts up to ${BALANCE.trade.maxRows} different items from your bag on the table and presses Ready. Any change clears both Readys.`,
                `You can trade ${listAnd(TRADE_YES)}. You cannot trade ${listAnd(TRADE_NEVER)}, Poké, Pokémon or a stuck item.`,
                'You cannot trade during a dungeon, a spar, a table game, a café shift or a cutscene.',
                `The items move exactly once. If one of you drops out, the trade finishes next time you are both in a party. After ${BALANCE.trade.reclaimAfterDays} days you may take your side back.`,
            ], note: 'Players in Zosma must join one party to trade.' },
            { title: 'Pelipper’s Trade Post', paragraphs: [
                'The Post, in the Pelipper Post Office on the Guild Grounds, sells, buys and sends parcels between players. Two Pelipper keep it: the postmaster opens it on the Market, the sorter on your Vault. It needs you to be signed in and online.',
                'Only goods in your Post Vault trade here: what the server put there for you, what you bought at the Post, and what a parcel brought. Your bag, your storage and your team never go in, registered Pokémon included. Withdrawing moves a good into your save for good.',
                `Your open listings are limited by rank, from ${stallSlotsForTier(RANK_TIERS[0].tier)} to ${stallSlotsForTier(RANK_TIERS[RANK_TIERS.length - 1].tier)}.`,
            ], table: POST_TABLE, difference: 'The Post handles only goods the server itself holds, because it deals with every player in the world. Party trades are between friends, so bag items may change hands.' },
            ...TRADE_VS_POST_TOPICS,
            { title: 'The Post wallet and Persian’s bank', paragraphs: [
                'Poké at the Post sits in your Post wallet. It pays for what you buy there, and your sales pay into it. It is not the Poké you carry, and not the Poké in the bank.',
                'Nothing goes into the wallet from your own Poké. It fills only from sales, from selling to the Import stall, and from what the server pays you: see How goods get into your Vault.',
                'Withdrawing Poké from the wallet sends it to your account at Persian’s bank, and it cannot go back.',
                'Persian’s bank, in Pokémon Square, holds the Poké you deposit. It pays no interest. Banked Poké is safe when your team is defeated in a dungeon, while the Poké you carry is lost.',
            ] },
        ],
    },
    {
        id: REGISTER_SECTION_ID, title: 'The Guild Register',
        summary: 'Chansey’s register of the Pokémon the server has seen join you. Registered ones carry the guild seal, and only they spar other players or travel to Minecraft.',
        inShort: [
            'Signed in, your starter, your partner, a weekly raid prize and a gift from the game are registered. So are Pokémon that travel here, and the wild Pokémon, bosses and Pit prizes you choose after a run or at Chansey’s desk.',
            'A registered Pokémon plays like any other. The seal is for spars with other players and for Minecraft travel.',
        ],
        sources: [
            'src/app/core/services/registry/registry.service.ts',
            'src/app/shared/config/registry.config.ts',
            'src/app/features/dungeon/scenes/dungeon.scene.ts',
            'src/app/core/services/grant/gift.service.ts',
            'src/app/features/dungeon/ui/dialog/team-management-dialog/team-management-dialog.component.ts',
            'src/app/features/dungeon/ui/dialog/recruit-register-dialog/recruit-register-pane.component.ts',
            'src/app/core/services/transfer/minecraft-transfer.service.ts',
            'src/app/features/multiplayer/services/dojo-session.service.ts',
        ],
        topics: [
            { title: 'What the seal means', paragraphs: [
                'A registered Pokémon is one the server made for you or filed as it joined you, so other players can trust where it came from. Its card and its row at Chansey’s desk carry the guild seal and the word Registered. Every other Pokémon says Unregistered. It is still yours, and it plays the same.',
                'Chansey’s desk can show only the registered Pokémon or only the unregistered ones, and sort the registered first.',
                'In the dojo only your leader’s seal is checked. If your leader has leveled up, learned a move or evolved since your save last reached the server, Chansey asks to see it again: let your save sync, then spar.',
            ], table: SEAL_TABLE },
            { title: 'How a Pokémon gets registered', paragraphs: [
                `Seven kinds of Pokémon are registered. Everything else stays unregistered: a Pokémon from any other floor of the Pit${pitMiniBossSealWords()}, a catch at Whiscash Pond, and any recruit you did not register in time. The wild Pokémon, bosses and Pit prizes you choose share ${REGISTRATION_CONFIG.registersPerDay} places a day.`,
            ], bullets: [
                'Your starter and your partner from the personality quiz.',
                'A legendary you win in the weekly raid.',
                'The wild recruits of your expeditions that you choose. A shiny one too, if the game reached the Guild when the run began. In a party, that is the host’s game.',
                `The bosses that join you and that you choose, up to ${REGISTRATION_CONFIG.ordinaryBossesPerDay} a day. A shiny boss does not count toward those, and needs the Guild at the start of the run as any shiny does.`,
                `The shiny you win on every ${REGISTRATION_CONFIG.pitFloorInterval}th floor of the Pit, if you choose it: floor 100, 200, 300 and so on, with no last one. The run needs the Guild at its start.`,
                'A Pokémon the game’s staff gives you, once you accept it from the mailbox in the square.',
                'A Pokémon that travels here from brobot, the Twitch bot, or from the Minecraft server.',
            ] },
            { title: 'How to register, step by step', paragraphs: [
                `There is no form and no fee. A Pokémon that joined you can be registered for ${REGISTRATION_CONFIG.receiptWindowMs / 86_400_000} days, on the list after a run or at Chansey’s desk. The list shows the last day of each.`,
            ], diagram: REGISTER_STEPS },
            { title: 'Accounts and being offline', paragraphs: [
                'Only a signed-in player’s Pokémon are registered. A guest’s Pokémon play the same, unregistered. Sign in later and your starter and partner are filed then; a recruit that joined a guest stays unregistered.',
                'Offline, your starter, your partner or a raid prize joins your team at once, and its registration waits until you are back.',
                'A wild recruit that joins while you are offline can be registered too: it is on the list once you are back online. A run that began without a connection says so, and a shiny from it cannot be registered.',
                'The list shows the Pokémon of the save you are playing. One that joined on another device stays on Chansey’s list, and can be registered there once that save has it.',
            ] },
            { title: 'Evolving, setting free and the roster cap', bullets: [
                'Leveling up and evolving keep the seal. Nothing ever has to be registered again.',
                'Setting a registered Pokémon free ends its registration for good. It can never be registered again. Your starter, your partner and your leader cannot be set free.',
                'To clear out duplicates at Chansey’s desk, press Select, Show duplicates, then Select all duplicates. One of each always stays, and favorites, your party, starters, partners, raid prizes and gifts are left unmarked.',
                `Chansey thanks you for spare duplicates with Gummis. Every ${BALANCE.duplicateThanks.pointsPerGummi} spares you set free together give 1, and a spare shiny counts as ${BALANCE.duplicateThanks.shinyPoints}. You can get ${BALANCE.duplicateThanks.gummisPerDay} a day, of the type most of the spares have, and what is left over does not carry to the next time. One copy has to stay with you. Starters, partners, raid prizes, gifts, and Pokémon from the Trade Post, Minecraft or Twitch do not count.`,
                `You can keep up to ${commas(BALANCE.rosterCap)} Pokémon. With a full roster a wild Pokémon will not ask to join, and a raid or Pit prize waits until you make room.`,
            ] },
            { title: 'Registered goods', paragraphs: [
                'Items in your bag and storage are never registered. The registered goods are the items, Pokémon and Poké in your Post Vault at Pelipper’s Trade Post: the server made them and holds them, which is why only they can be sold there.',
                'Withdrawing a good moves it into your save, and it never goes back into the Vault.',
                'The seal on a Pokémon on your team or in storage does not let you sell it: Pokémon sell at the Post only from the Vault.',
            ], links: [
                section('trading-rescues', 'Trading & the Trade Post'),
                section('multiplayer', 'Playing together: what needs an account'),
            ] },
        ],
    },
    {
        id: 'gaps', title: 'Remaining gaps & differences',
        summary: 'What is missing or not finished yet.',
        sources: ['src/app/features/dungeon/lib/turn-system/move-support.ts', 'src/app/features/dungeon/lib/turn-system/status-engine.ts'],
        topics: [
            { title: 'Not built yet', bullets: [
                `${MOVE_SUPPORT.total - MOVE_SUPPORT.implemented} moves are withheld. See Moves.`,
                `${listAnd(UNMODELLED_STATUSES)} are not in the game.`,
                ...(ABILITY_COUNTS.inert > 0 ? [`${ABILITY_COUNTS.inert} abilities have no effect yet.`] : []),
                ...(ABILITY_COUNTS.unbuilt > 0 ? [`${ABILITY_COUNTS.unbuilt} abilities that Pokémon have are not implemented yet, beyond what some of them do to damage. See Abilities.`] : []),
                ...(IQ_COUNTS.inert > 0 ? [`${IQ_COUNTS.inert} IQ skills have no effect yet.`] : []),
                ...(IQ_COUNTS.statOnly > 0 ? [`${listAnd(Object.keys(IQ_SKILLS_STAT_ONLY))} change what the Status panel shows, but not damage.`] : []),
                ...DAMAGE_ABILITY_UNREAD.length > 0
                    ? [`A few Pokémon hold two abilities that change damage on the same side of a hit, and only the first counts: ${listAnd(DAMAGE_ABILITY_UNREAD.map(unreadSentence))}. See Abilities.`]
                    : [],
                ...(REGIONAL_STUCK.length > 0 ? [`No Luminous Spring evolves ${listAnd(REGIONAL_STUCK)} into its regional evolution yet. See Where Pokémon live.`] : []),
                ...(REGIONAL_REGISTER_PENDING ? ['A registered Pokémon cannot evolve from a usual form into a regional one. See Where Pokémon live.'] : []),
                'Dark floors work, but no dungeon is dark yet.',
                'The weekly raid does not scale to your team, so a weak team can enter a fight too hard for it.',
                'A boss drops a Reviver Seed only the first time you beat it.',
                ...(RANK_BADGE_GLYPH.length ? [`${listAnd(RANK_BADGE_GLYPH)} have no badge art yet.`] : []),
                ...(UNUSED_TOOLS.length ? [`No recipe uses ${listAnd(UNUSED_TOOLS)} yet.`] : []),
                'Names in the dungeon log (Pokémon, moves, items) stay in English.',
            ] },
        ],
    },
    {
        id: 'credits', title: 'Credits & asset sources',
        summary: 'PMD Online is an unofficial fan project built on the work of many artists, researchers and open-source contributors.',
        sources: ['docs/asset-attribution.md', 'THIRD_PARTY_NOTICES.md', 'public/asset-attribution/spritecollab.json', 'public/asset-attribution/audio.json', 'public/asset-attribution/manual.json'],
        topics: [
            { title: 'Pokémon and the original games', paragraphs: [
                'Pokémon and the original Pokémon Mystery Dungeon characters, designs, art and audio belong to their rights holders, including Nintendo, Creatures, GAME FREAK, The Pokémon Company and Chunsoft / Spike Chunsoft. This fan game is not an official Pokémon release or endorsed by those companies.',
            ] },
            { title: 'Sprites and portraits: PMDCollab / SpriteCollab', paragraphs: [
                'The Pokémon sprites and portraits come from SpriteCollab, maintained by the PMDCollab community. It holds original Chunsoft material and fan-made sprites, portraits, emotions, forms and recolors.',
                'Credit belongs to each sprite’s and portrait’s artist. Settings → Credits names the artists of each one the game shows. SpriteCollab’s license covers reuse.',
            ], links: [
                { label: 'SpriteCollab asset viewer and artist credits', href: 'https://sprites.pmdcollab.org/' },
                { label: 'SpriteCollab contributor names', href: 'https://github.com/PMDCollab/SpriteCollab/blob/master/credit_names.txt' },
                { label: 'SpriteCollab attribution and license', href: 'https://github.com/PMDCollab/SpriteCollab/blob/master/LICENSE.md' },
                { label: 'Sprite and portrait artist inventory (JSON)', href: '/asset-attribution/spritecollab.json' },
                { label: 'Byte check of the served sprites against the source (JSON)', href: '/asset-attribution/spritecollab-bytes.json' },
            ] },
            { title: 'World art and effects: PMDO', paragraphs: [
                'Dungeon tiles, particles, item images, backgrounds, icons, objects and beam effects come from PMDODump’s RawAsset collection. PMD: Origins and its tools are by Audino (audinowho) and contributors. The collection has its own provenance, and original PMD art and fan additions keep their own credits.',
                'The title paintings are Rescue Team DX’s main-menu artwork. The town square painting is Red Rescue Team’s Pokémon Square, ripped by Mario’s fan for The Spriters Resource.',
            ], links: [{ label: 'Audino and contributors: PMD: Origins / PMDODump', href: 'https://github.com/audinowho/PMDODump' }] },
            { title: 'Audio', paragraphs: [
                'The soundtrack inventory keeps the artist, composer and encoder credits embedded in the shipped files. Those tags may describe a whole album, not one track. The Stadium’s song is “Stadium Rave A”, an APM Music library cue.',
            ], table: {
                caption: 'Credits embedded in the audio files',
                headings: ['Recording group', 'Credited names', 'Role in the file'],
                rows: [
                    ['Blue Rescue Team', 'Arata Iiyoshi; Atsuhiro Ishizuna', 'Composer / artist'],
                    ['Explorers of Sky', 'Arata Iiyoshi; Hideki Sakamoto; Keisuke Ito; Ken-ichi Saito; Yoshihiro Maeda', 'Composer / artist'],
                    ['Rescue Team DX', 'Keisuke Ito; Arata Iiyoshi; Atsuhiro Ishizuna', 'Composer / artist'],
                    ['Explorers of Sky MP3s', 'Rat +_+', 'Encoder'],
                    ['Quiz theme', 'Arata Iiyoshi; Rat +_+', 'Artist; encoder'],
                ],
            }, links: [
                { label: 'Soundtrack credits and missing roles (JSON)', href: '/asset-attribution/audio.json' },
                { label: 'UI, feature art and sound-effect attribution gaps (JSON)', href: '/asset-attribution/manual.json' },
                { label: 'CDN source versions (JSON)', href: '/asset-attribution/versions.lock.json' },
                { label: 'Manifest fingerprints (JSON)', href: '/asset-attribution/evidence.json' },
            ], note: 'Some credits are still unknown, including battle sound effects. An empty contributor list means unknown, not uncredited.' },
            { title: 'Generated art', paragraphs: [
                'Some art was made with AI image generators and is credited as such. PixelLab made the furniture collections, crafting stations, starter tents, 3D home turnarounds, wardrobe accessories, rank badges and the material, tool, Mega stone, evolution item, TM and café dish icons, many styled from PMDO’s objects.',
                'Spinda’s Café furniture, kitchen stations and stove came from an image generator recorded only as “imagegen”. The café’s painted facade was generated with a tool that was not recorded. No generated 3D model is in the game.',
            ], links: [
                { label: 'PixelLab, AI pixel-art generator', href: 'https://pixellab.ai' },
                { label: 'PixelLab terms of service', href: 'https://pixellab.ai/termsofservice' },
            ] },
            { title: 'The game font', paragraphs: [
                'The lettering is the “Pokemon Mystery Dungeon” font by cheezonpeaz41, made with FontStruct, under Creative Commons Attribution-ShareAlike 3.0.',
                'Characters it lacks come from Pixel Operator by Jayvee Enaguas (HarvettFox96), dedicated to the public domain under CC0 1.0. The wiki uses your system font.',
            ], links: [
                { label: 'Pokemon Mystery Dungeon font on FontStruct', href: 'https://fontstruct.com/fontstructions/show/524357' },
                { label: 'CC BY-SA 3.0 license', href: 'https://creativecommons.org/licenses/by-sa/3.0/' },
                { label: 'Pixel Operator', href: 'https://www.dafont.com/pixel-operator.font' },
            ] },
            { title: 'The Bidoof boss cutscene', paragraphs: [
                'The Bidoof boss scene in Tiny Woods follows the beats of a fan video. Our lines are written for this game, but the scene belongs to its author.',
            ], links: [{ label: '“Pokemon Mystery Dungeon Bosses in a Nutshell” by PMD Gang', href: 'https://www.youtube.com/watch?v=5u6M-d2MBjM' }] },
            { title: 'Tools, libraries and research', bullets: [
                'Phaser, by Richard Davey, Phaser Studio and contributors: the 2D game engine.',
                'Tiled, by Thorbjørn Lindeijer and contributors: the map editor.',
                'Angular, by the Angular team at Google and contributors: the app framework.',
                'Trystero, by Dan Motzenbecker and contributors: peer-to-peer connections.',
                'Pokémon Showdown / Smogon contributors: @smogon/calc is the base damage calculator, and @pkmn/data and @pkmn/dex provide species, move, ability, type and learnset data.',
                'RxDB, RxJS, NgRx, ngx-translate, TypeScript and their contributors.',
                'Explorers of Sky guides on GameFAQs by Stargleam, FatRatKnight / Leeland Eric Kirwan, jamescom1, OgreGunner / Sean Snyder, ZappedAmpharos and sonictrainer. Our data generators read numbers from some of them, and our design notes cite the rest; the guides are not copied into the game.',
                'EpicYoshiMaster’s dungeon-mystery, the Explorers of Sky floor generator our layouts are built on (GPL-3.0), itself built on pmdsky-debug, SkyTemple and End45’s notes.',
                'Bulbapedia, for the item comparisons on this page.',
                'PokéAPI and its contributors, for the Spanish and Japanese Pokémon names the Where Pokémon live search reads.',
            ], links: [
                { label: 'Phaser', href: 'https://github.com/phaserjs/phaser' },
                { label: 'Tiled', href: 'https://github.com/mapeditor/tiled' },
                { label: 'Angular', href: 'https://github.com/angular/angular' },
                { label: 'Trystero', href: 'https://github.com/dmotz/trystero' },
                { label: 'Smogon damage calculator', href: 'https://github.com/smogon/damage-calc' },
                { label: 'Pokémon data libraries', href: 'https://github.com/pkmn/ps' },
                { label: 'dungeon-mystery', href: 'https://github.com/EpicYoshiMaster/dungeon-mystery' },
                { label: 'Explorers of Sky guides on GameFAQs', href: 'https://gamefaqs.gamespot.com/ds/955859-pokemon-mystery-dungeon-explorers-of-sky/faqs' },
                { label: 'PokéAPI', href: 'https://github.com/PokeAPI/pokeapi' },
            ] },
        ],
    },
];

/** For the spec: the hand-written lists it holds to the registries. */
export const WIKI_CURATED = {
    trapEffects: TRAP_EFFECTS,
    abilityHandledElsewhere: ABILITY_HANDLED_ELSEWHERE,
    townFeatureNames: TOWN_FEATURE_NAMES,
    iqSkillsInert: IQ_SKILLS_INERT,
    iqSkillsStatOnly: IQ_SKILLS_STAT_ONLY,
    iqSkillsAlreadyCovered: IQ_SKILLS_ALREADY_COVERED,
    iqSkillsAdapted: IQ_SKILLS_ADAPTED,
    unmodelledStatuses: UNMODELLED_STATUSES,
    blockedReasonOrder: BLOCKED_REASON_ORDER,
};
