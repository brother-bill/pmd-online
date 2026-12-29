import { PACK_ROOM_ACTIONS, PACK_ROOM_DECOR_ACTS, PACK_ROOM_HOMES, PACK_ROOM_KINDS } from './features/home/view-3d/rooms/pack-room';
import { ROOM_CONTROLS } from './features/home/ui/rooms/room-controls/room-controls.component';
import { PACK_ROOM_EXTRA_NAMES } from './features/home/view-3d/rooms/pack-room-extras';
import { HOME_KINDS, HOME_SIDES, HOME_WAYS } from './features/home/view-3d/rooms/home-plan';
import { WARES_DEPARTMENTS } from './features/home/view-3d/rooms/wares-departments';
import { TUTORIAL_REWARD } from './features/story/config/tutorial.config';
import { MEW_QUESTIONS } from './features/dungeon/scenes/mew-encounter';
import { GUARDIAN_TEMPLATE_SLOTS, guardianVoiceLines } from './features/dungeon/config/guardian-voices.config';
import { NIB_NICKNAME_CHOICE } from './features/town/scenes/hub-world/act3-square-cutscenes';
import './features/story/lib/campaigns';
import { storyCampaigns } from './features/story/lib/campaign-registry';
import { isBeatBuilt } from './features/story/lib/campaign';
import { ledgerSceneSlug } from './features/story/lib/scene-ledger';
import type { TradeFurnitureStop } from './features/multiplayer/lib/trade-protocol';
import type { PlayerStoryPlayOutcome } from './features/story/services/scene-ledger.service';
import { GROUNDS_TOUR_STOPS } from './features/town/scenes/district/guild-tour-cutscene';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { appSourceFiles, appSourceText } from '../testing/app-sources';
import {
    FRIEND_ERROR_CODES,
    MARKET_ERROR_CODES,
    WARES_SEASON_IDS,
    WARES_WEEKDAYS,
    BUG_REPORT_KINDS,
    parseTranslationState,
    reconcileState,
    serializePack,
    serializeState,
} from '@singularity/pmd-contracts';
import type { BugReportDiagnostics, TranslationPack } from '@singularity/pmd-contracts';
import { SEEDED_WEEKLY_SCHEDULE } from '@singularity/pmd-contracts';
import type { BugReportPreviewField } from './features/settings/services/bug-report/bug-report.service';
import { QUIZ_CONFIG } from './features/story/scenes/personality-quiz/game-config';
import { QUIZ_LENGTHS } from './features/story/scenes/personality-quiz/quiz-sitting';
import { STORY_MARKS, parseStoryMarkup, storyMarkupCounts, storyMarkupProblems } from './features/story/ui/dialog/story-text-dialog/story-markup';
import { KITCHEN_KEYS } from './features/restaurant/scenes/input/kitchen-bindings';
import type { StationTag } from './features/restaurant/scenes/stations/station-tags';
import { COACH_STEPS } from './features/restaurant/scenes/tutorial/tutorial-coach';
import type { RosterOrigin } from './core/services/database/database.service';
import type { LastRunOutcome } from './features/dungeon/services/dungeon-run.service';
import type { ExitDirection } from './core/scenes/district-kit/district-exit-signs';
import type { MapCursorThing } from './features/dungeon/ui/hud/minimap-cursor';
import type { IceRoute } from './features/multiplayer/lib/connection-diagnostics';
import type { FriendsOutcomeCode } from './features/multiplayer/services/friends.service';
import type { DeedRefusal } from './features/home/services/home-deeds.service';
import type { GardenToolRefusal } from './features/home/services/garden.service';
import { GARDEN_REFUSALS } from './features/home/lib/garden-verbs';
import { PLANTING_TIMELAPSE_FRAME_IDS } from './features/home/lib/planting-timelapse';
import {
    RESIDENT_LINES,
    RESIDENT_MOODS,
    type ResidentRefusal,
} from './features/home/services/home-residents.service';
import type { SparBlockReason } from './features/multiplayer/services/dojo-session.service';
import type { HudStage } from './features/restaurant/ui/hud/restaurant-hud.model';
import { BOARD_NOTICES } from './features/town/config/board-notices';
import { CAMP_CHATTER_LINES, CAMP_TALK_LINES } from './shared/lib/camp-housing/camps.config';
import type { FriendAreasMode } from './core/dialogs/friend-areas.dialog';
import { CRAFT_STATIONS, PACK_PIECE_RECIPES } from './shared/config/craft-recipes.config';
import { CRAFT_CATEGORIES } from './shared/lib/craft-resolver/craft-catalog';
import { BALANCE } from './shared/config/balance.config';
import { KITCHEN_INGREDIENTS, RECIPES } from './shared/config/cafe/recipes.config';
import { ITEM_REGISTRY } from './shared/config/item-registry';
import { DAILY_VISITOR_PERSONAS, VISITOR_LINE_SUFFIXES } from './shared/config/town/daily-visitor';
import { DOJO_BELTS, DOJO_BOUTS, DOJO_PRIZES, DOJO_RULESETS } from './shared/config/dojo/dojo.config';
import { AFFIX_ORDER } from './features/colosseum/ui/colosseum-hud.model';
import { LOG_KINDS, LOG_TAGS } from './features/colosseum/ui/colosseum-log.model';
import type { HopReach } from './features/colosseum/lib/colosseum-hop-in';
import type { PlacementMenuItem } from './features/colosseum/ui/placement/colosseum-placement.component';
import type { ArmyRefusal } from './features/colosseum/lib/colosseum-army-receipt';
import type { ArmyEndReason, BoutOutcome } from './features/colosseum/lib/colosseum-army-run';
import type { DailyOutcome } from './features/colosseum/lib/colosseum-daily';
import { RENOWN_FLAG_COLORS } from './features/colosseum/lib/colosseum-renown';
import type { ColosseumSide, KitRarity } from './features/colosseum/lib/colosseum-types';
import { KIT_EVENT_EFFECTS, KIT_TEMPLATES, KIT_TYPE_ITEMS } from './features/colosseum/lib/colosseum-kit';
import { CONSUMABLE_IDS } from './features/colosseum/lib/colosseum-consumables';
import { DUNGEON_REGISTRY } from './shared/config/dungeon-registry';
import { EMOTE_REGISTRY } from './shared/config/emotes/emote-registry';
import { FLOWER_COLOURS, FLOWER_SPECIES } from './shared/config/flower-genetics';
import { FURNITURE_LAYERS, FURNITURE_REGISTRY } from './shared/config/furniture-registry';
import { HOME_TIERS } from './shared/config/home.config';
import { HUB_CAST, HUB_CHATTER, chatterLineKeys } from './shared/config/town/hub-chatter';
import { QUICK_CHAT_GROUPS } from './features/multiplayer/config/quick-chat.config';
import { DAY_MODIFIER_KINDS, DAYS } from './features/restaurant/config/restaurant/days.config';
import { DONENESS_STAGE_WORDS } from './features/restaurant/config/restaurant/doneness-look';
import {
    CAFE_COSMETICS,
    CAFE_COSMETIC_SLOTS,
    MILESTONES,
    QUEST_POOL,
} from './features/restaurant/config/restaurant-quests.config';
import { RHYTHM_LANES, type RhythmGrade } from './features/rhythm/config/rhythm.config';
import type { MoveDetails, PMDMoveRange, PMDMoveTarget } from './shared/lib/pokemon-data';
import { RPS_LINE_SUFFIXES, RPS_OPPONENTS } from './shared/config/town/rps-opponents';
import { STORY_QUESTS } from './features/story/config/story-quests';
import { STARTER_HOME_THEMES } from './shared/config/home/starter-home.config';
import type { BazaarServiceKind } from './features/dungeon/config/secret-bazaar.config';
import type { SwatchSection } from './shared/config/swatch-registry';
import { FRIEND_AREA_SLUGS } from './shared/lib/camp-housing/camps.config';
import { TOWN_FEATURES } from './shared/config/town/town-features';
import { PERSONA_LINE_SUFFIXES, YARD_PERSONAS } from './shared/config/yard-personas';
import { ALLY_TACTICS } from './features/dungeon/lib/turn-system/ally-tactics';
import { BERRY_GUARDS } from './shared/lib/berry-guards/berry-guards';
import type { StatusType } from './shared/types/status';
import type { LeaderSwitchRefusal } from './features/dungeon/lib/turn-system/leader-switch';
import { HOME_VISIBILITIES } from './shared/lib/home-snapshot/home-snapshot';
import { EXTERIOR_ID, type PlacementReason } from './shared/lib/home-layout/placement';
import type { StationKind } from './features/restaurant/lib/kitchen/kitchen-grid';
import { UPGRADE_IDS } from './features/restaurant/lib/kitchen/kitchen-run';
import type { RhythmJudgement } from './features/rhythm/lib/rhythm-scoring';
import type { DojoHazards, DojoItems, DojoMode } from './features/multiplayer/lib/dojo-ruleset';
import { ROSTER_SORTS } from './shared/lib/roster/roster-query';
import type { LoadingStatus } from './core/services/scene/scene-loading.service';
import type { StatusWeather } from './features/dungeon/lib/status/describe-status';
import { GRAPHICS_MODES } from './shared/lib/graphics/graphics-settings';
import { TOWN_TRAVEL_STOPS } from './features/town/config/town-travel';
import { LANTERN_WORD_GROUPS, LANTERN_WORD_IDS } from '@singularity/pmd-contracts';
import { LANTERN_OWNERS, LANTERN_TOWN_WORDS } from './features/story/config/lantern-townsfolk.config';

/**
 * Every i18n key the app names has an English row.
 *
 * Owner playtest 2026-09-27 saw raw keys on screen. That time the pack was
 * stale, not short (`build-stamped-translate-loader.ts` is the fix), but a
 * key with no row renders exactly the same way, and until this spec nothing
 * in the unit suite could tell the two apart. `validate:story-keys` covers
 * the `story.*`, `dungeon.log.*` and `transfer.*` literals — but it is a
 * script nobody's CI runs, it reads no other namespace, and it enumerates
 * the template-built families by hand without noticing when a new one
 * appears. This spec is the CI half:
 *
 *  - **Literals.** Every quoted string in `src/app` shaped like a key in one
 *    of en.json's namespaces must resolve to a string. A `keyBase:` value
 *    must resolve to a subtree instead (its lines are checked below).
 *  - **Template families.** Every template literal that BUILDS a key
 *    (`story.restaurant.station.tag.${tag}`) must be listed in `FAMILIES`
 *    with the values its holes take, and every one of those keys must have a
 *    row. The values come from the app's own registries where it has one,
 *    and otherwise from a hand list that `members<Union>()` holds to the
 *    union at type-check time — so a member added to the union without its
 *    line fails `tsc -p tsconfig.spec.json`, and a new template fails here.
 *  - **keyBase families.** The personas, opponents, visitors, town cast,
 *    chatter, notices and town features whose lines hang off a `keyBase`.
 *
 * English only, on purpose: es/ja fall back to English through ngx-translate's
 * default language, so a key missing there is untranslated rather than raw.
 * (Specs that want a key in all three packs — `log-i18n`, the party rail,
 * the story quest lines at the bottom of this file — say so themselves.)
 *
 * Found on the day it was written: the Guild Register's origin line read
 * `story.register.origin.pond` for every fished recruit (and `.vault` for a
 * Trade Post withdrawal), and the café records board named every trophy by
 * its id because it asked for `story.restaurant.reward.<id>.name`, a row
 * that never existed.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const ROOT = nodeProcess?.cwd() ?? '';
const APP = join(ROOT, 'src/app');

interface Tree {
    [key: string]: Tree | string;
}
const readPack = (lang: string) =>
    JSON.parse(readFileSync(join(ROOT, `public/i18n/${lang}.json`), 'utf8')) as Tree;
const EN = readPack('en');

function resolve(key: string, pack: Tree = EN): unknown {
    let node: unknown = pack;
    for (const part of key.split('.')) {
        if (typeof node !== 'object' || node === null) return undefined;
        node = (node as Tree)[part];
    }
    return node;
}

// ─── the scan ──────────────────────────────────────────────────────────────

/** What ships: every `.ts` and `.html` under src/app except specs and test doubles. */
function sourceFiles(dir: string): string[] {
    return appSourceFiles(dir, { extensions: ['.ts', '.html'] }).filter(path => !/\.(spec|testing|fixture)\.ts$/.test(path));
}

/**
 * The file with its comment lines blanked (line numbers kept). Comments quote
 * keys in backticks as house style — `dungeon.scene.ts`, a family written as
 * `story.grant.from.${source}` to explain why it is NOT built that way — and
 * none of them reach a player.
 */
function code(path: string): string {
    return appSourceText(path)
        .split('\n')
        .map(line => (/^\s*(\*|\/\*|\/\/|<!--)/.test(line) ? '' : line))
        .join('\n');
}

interface Site {
    readonly key: string;
    readonly at: string;
}

/** en.json's namespaces — the first segment of every key the app can name. */
const NAMESPACES = Object.keys(EN).filter(ns => typeof EN[ns] === 'object');
const NS = NAMESPACES.join('|');
/** A whole key in quotes: `'story.x.y'`, `"title.game"`, or a backtick with no hole. */
const LITERAL = new RegExp(`(['"\`])((?:${NS})\\.[A-Za-z0-9_.-]+)\\1`, 'g');
/** A backtick literal that starts like a key; the ones with a `${…}` build one. */
const TEMPLATE = new RegExp(`\`((?:${NS})\\.(?:[^\`\\\\$]|\\\\.|\\$(?!\\{)|\\$\\{[^}\`]*\\})*)\``, 'g');

const literals: Site[] = [];
const keyBases: Site[] = [];
const templates: Site[] = [];
const files = sourceFiles(APP);
for (const path of files) {
    const text = code(path);
    const where = (index: number) =>
        `${relative(ROOT, path)}:${text.slice(0, index).split('\n').length}`;
    for (const match of text.matchAll(LITERAL)) {
        const site = { key: match[2], at: where(match.index) };
        const before = text.slice(Math.max(0, match.index - 24), match.index);
        (/keyBase:\s*$/.test(before) ? keyBases : literals).push(site);
    }
    for (const match of text.matchAll(TEMPLATE)) {
        if (!match[1].includes('${')) continue;
        templates.push({ key: match[1].replace(/\$\{[^}]*\}/g, '*'), at: where(match.index) });
    }
}

/**
 * Keys the app reads as a SUBTREE on purpose, and why — a literal that
 * resolves to an object anywhere else is a key that lost its leaf.
 */
const SUBTREE_READS: Readonly<Record<string, string>> = {
    'personality_quiz.questions': 'the quiz reads its question ids out of this subtree',
    // The scene editor names its keys off this prefix (`K` in editor-outline.ts
    // and the editor dialog); editor-choices.spec.ts walks every key it builds,
    // in all three packs.
    'story.playerStories.editor': 'the scene editor builds its keys from this prefix (doc 90 §4.6)',
    'story.playerStories.templates': 'the template shelf builds its keys from this prefix; templates.spec.ts resolves every one (doc 90 §5)',
    'story.playerStories.import': 'the story importer builds its keys from this prefix; pack-file.spec.ts resolves every one in all three packs (doc 90 §7)',
};

// ─── the families ──────────────────────────────────────────────────────────

type Values = readonly (string | number)[];

/**
 * A hand list of a union's members, held to the union by the type-checker:
 * leave one out and `tsc -p tsconfig.spec.json` names it.
 */
function members<U extends string | number>() {
    return <const L extends readonly U[]>(
        list: L &
            ([Exclude<U, L[number]>] extends [never]
                ? unknown
                : { missingFromList: Exclude<U, L[number]> }),
    ): Values => list;
}

const FRIENDS_OUTCOMES = members<FriendsOutcomeCode>()([
    ...FRIEND_ERROR_CODES,
    'success', 'signed-out', 'offline', 'invalid-response', 'unavailable',
]);

/** Every value of every hole, in order. */
interface Enumerated {
    readonly holes: readonly Values[];
}
/**
 * A component's own `t()` that prefixes whatever it is handed
 * (`story.casino.${key}`): the family is the literal arguments that
 * component passes, read with `call` from the files that build it.
 */
interface Scoped {
    readonly scoped: RegExp;
}
/** Values nothing can enumerate, and what the code does about a miss. */
interface Open {
    readonly open: string;
}
type Family = Enumerated | Scoped | Open;

const one = (...values: Values[]): Enumerated => ({ holes: values });
const scopedT: Scoped = { scoped: /\bt\(\s*'([^']+)'/g };

const HOME_LOAN_TIERS = HOME_TIERS.filter(def => def.loanPoke > 0).map(def => def.tier);
const STATUS_WEATHERS = members<StatusWeather>()([
    'sunny', 'rain', 'sandstorm', 'hail', 'snow', 'cloudy', 'fog',
]);
const STATUS_TYPES = members<StatusType>()([
    'sleep', 'poison', 'badPoison', 'burn', 'paralysis', 'freeze', 'confusion',
    'yawn', 'cringe', 'recharging', 'petrified', 'immobilized', 'protect',
    'reflect', 'lightScreen', 'safeguard', 'mist', 'leechSeed', 'curse', 'taunt',
    'encore', 'infatuation', 'ingrain', 'perishSong', 'torment', 'disable',
    'napping', 'nightmare', 'blinker', 'terrified', 'muzzled', 'exposed',
    'invisible', 'magnetRise', 'whiffer', 'sleepless', 'embargo',
    'counter', 'mirrorCoat', 'metalBurst', 'shellTrap', 'vitalThrow', 'enraged',
    'enduring', 'focusEnergy', 'aquaRing', 'wish', 'sureShot', 'setDamage', 'luckyChant', 'followMe',
    'paused', 'healBlock', 'gastroAcid', 'destinyBond', 'wideGuard', 'quickGuard',
    'craftyShield', 'matBlock', 'dropeye', 'slip', 'charged', 'throatChop', 'wideOpen', 'grounded',
    'soaked', 'magicPowdered', 'forestCursed', 'trickOrTreated', 'discharged', 'roosting',
    'poisonGuard', 'paralysisGuard', 'sleepGuard', 'burnGuard', 'freezeGuard', 'lumGuard',
]);
const STATION_TAGS = members<StationTag | HudStage>()([
    'crate', 'board', 'pan', 'pot', 'stove', 'press', 'sink', 'rack', 'bin',
    'pass', 'hatch', 'bell', 'plate', 'table',
]);

/** Act 4's story bosses with an off-story pair (keeper-scenes.act4.ts `wildRevisit`). */
const ACT4_WILD_KEEPERS = ['calyrex', 'enamorus', 'okidogi', 'munkidori', 'fezandipiti', 'ogerpon', 'terapagos', 'pecharunt'];

/**
 * Every template-built key in src/app, by pattern (each `${…}` hole a `*`).
 * A pattern the scan finds that is not here fails the spec: add it, with
 * where its values come from.
 */
const FAMILIES: Readonly<Record<string, Family>> = {
    // The cure berries' guards: laid, and worn off (`berryGuard`, status-engine.ts).
    'dungeon.log.status.*.applied': one(Object.keys(BERRY_GUARDS)),
    'dungeon.log.status.*.expired': one(Object.keys(BERRY_GUARDS)),
    // Dev tools → Furnished rooms: each room's kind, and the joined homes.
    'packRooms.name.*': one([...new Set([...PACK_ROOM_KINDS, ...PACK_ROOM_HOMES, ...HOME_KINDS, 'hall'])]),
    // …the packs on show, and the nature pack's scenes.
    'packRooms.controls.*': one(Object.entries(ROOM_CONTROLS).flatMap(([device, rows]) => rows.flatMap(row => [`${device}.${row}.does`, `${device}.${row}.press`]))),
    'packRooms.extra.*': one(PACK_ROOM_EXTRA_NAMES),
    // …and what a press would do to the thing in front.
    'packRooms.use.*': one(PACK_ROOM_ACTIONS),
    'packRooms.yard.move.*': one([
        'title', 'info', 'pick.house', 'pick.shop', 'name.house', 'name.shop', 'ways.label', 'ways.left', 'ways.right', 'ways.up', 'ways.down',
        'down', 'home', 'cancel', 'fits', 'trouble.outside', 'trouble.blocked', 'trouble.near', 'trouble.way', 'trouble.pieces', 'keys',
    ]),
    'packRooms.yard.beds.*': one([
        'title', 'info', 'guide', 'list', 'none', 'seeds', 'owned', 'away', 'plant', 'down', 'turn', 'putAway', 'cancel', 'fits',
        'giveUp.title', 'giveUp.body', 'giveUp.keep',
    ]),
    'packRooms.yard.beds.trouble.*': one(['out-of-bounds', 'slots-full', 'not-your-ground']),
    'packRooms.converted.*': one(['title', 'body', 'became', 'refunded', 'ok', 'paid.money', 'paid.yard', 'paid.fishing']),
    'packRooms.tap.*': one(PACK_ROOM_ACTIONS),
    'packRooms.pad.*': one(PACK_ROOM_ACTIONS),
    'packRooms.leave.*': one(['title', 'body', 'save', 'discard', 'stay']),
    'packRooms.wares.whole.*': one(['open', 'stands', 'each', 'none', 'amount', 'total', 'left', 'full', 'tooMany', 'bought', 'failed']),
    'packRooms.wares.*': one([
        'title', 'trackRoom', 'trackedRooms', 'looksInfo', 'todayInfo', 'roomsInfo', 'roomsOnly', 'elsewhere', 'forSale', 'next', 'keys', 'choose', 'row', 'exit', 'shut', 'retry', 'broken', 'counterComing', 'counterFailed', 'goIn', 'ready', 'plainInfo',
        'alikeBack', 'noneTracked', 'shelf.today', 'shelf.rooms', 'shelf.tracked', 'shelf.workshop', 'shelf.emotes', 'shelf.outfits', 'shelf.ground', 'shelf.more', 'menu.quick',
    ]),
    'packRooms.wares.menu.*': one(['walkIn', 'walkInHint', 'quick', 'quickHint', 'workshop', 'workshopHint', 'leave']),
    'packRooms.home.*': one([
        'label', 'hint', 'roomIs', 'kindInfo', 'size', 'sizeInfo', 'wallsInfo', 'slide', 'wide', 'deep', 'meters', 'walls', 'floor', 'kind', 'toRoom', 'remove', 'kept', 'has', 'slideBack', 'slideOn', 'move', 'out', 'in', 'windows', 'looks', 'everywhere',
        ...['less', 'more'].flatMap(way => [`${way}.wide`, `${way}.deep`]), ...['add', 'side'].flatMap(what => HOME_SIDES.map(side => `${what}.${side}`)),
        ...new Set([...HOME_WAYS.outside, ...HOME_WAYS.between].map(kind => `way.${kind}`)), ...['wall', 'floor', 'window'].map(what => `nth.${what}`), 'short.between', 'short.outside',
    ]),
    'packRooms.menu.act.*': one(['open', 'close', 'turn', 'sit', 'lie', 'rise', 'seated', 'face', 'talk', 'lightOn', 'lightOff']),
    'packRooms.home.nth.*': one(['wall', 'floor']),
    'story.trade.furniture.*': one(['wall', 'floor']),
    'story.trade.furniture.stop.*': one(members<TradeFurnitureStop>()(['unknown', 'full'])),
    'packRooms.aisles.*': one(WARES_DEPARTMENTS),
    'packRooms.decor.act.*': one(PACK_ROOM_DECOR_ACTS),
    // The lantern wall (doc 92, `lib/lantern-wall.ts`): the closed vocabulary's
    // words, every one listed in pmd-contracts (retired ones still read), the
    // townsfolk's own words and owners (`lantern-townsfolk.config.ts`), and the
    // picker's six headings.
    'story.lanterns.word.*': one(LANTERN_WORD_IDS),
    'story.lanterns.town.*': one(LANTERN_TOWN_WORDS),
    'story.lanterns.owner.*': one(LANTERN_OWNERS),
    'story.lanterns.group.*': one(LANTERN_WORD_GROUPS),
    // Story quest titles (`StoryQuestDef.titleKey`): one per quest.
    'story.quest-title.*': one(STORY_QUESTS.map(quest => quest.id)),
    // Nib's nickname (doc 70 A3-4a, `nibNameKey`): the choice's options.
    'story.act3.nib.name.*': one(NIB_NICKNAME_CHOICE.options),
    // The scene ledger's titles (R86, `ledgerTitleKey`): one per built beat
    // of every registered campaign, the beat id's dots turned to dashes.
    'story.ledger.scene.*': one(
        storyCampaigns().flatMap(campaign => campaign.beats.filter(isBeatBuilt).map(beat => ledgerSceneSlug(beat.id))),
    ),
    // Act 4's Keeper scenes (keeper-scenes.act4.ts): `story.act4.<keeper>.first`
    // is a subtree ROOT its lines hang off; every line under it is a Keeper
    // line, checked against en.json by keeperSceneKeys in
    // boss-encounters.config.spec.ts and story-script-catalog.spec.ts.
    'story.act4.*.first': { open: 'subtree roots; their lines are checked by keeperSceneKeys (boss-encounters.config.spec.ts)' },
    // `revisitOf()`'s short revisit, one per Keeper it is built for.
    'story.act4.*.revisit.intro.1': one(['okidogi', 'munkidori', 'fezandipiti', 'ogerpon', 'terapagos']),
    'story.act4.*.revisit.challenge.1': one(['okidogi', 'munkidori', 'fezandipiti', 'ogerpon', 'terapagos']),
    'story.act4.*.revisit.outro.1': one(['okidogi', 'munkidori', 'fezandipiti', 'ogerpon', 'terapagos']),
    // The off-story ("wild") meetings of every story Keeper (#3355): subtree
    // roots in Acts 2 and 3 (`wild()`), and Act 4's `wildScene()` root plus
    // `wildRevisit()`'s short revisit. Lines checked by keeperSceneKeys.
    'story.keeper.*.wild': { open: 'subtree roots; their lines are checked by keeperSceneKeys (boss-encounters.config.spec.ts)' },
    'story.act4.*.wild.first': { open: 'subtree roots; their lines are checked by keeperSceneKeys (boss-encounters.config.spec.ts)' },
    'story.act4.*.wild.revisit.intro.1': one(ACT4_WILD_KEEPERS),
    'story.act4.*.wild.revisit.challenge.1': one(ACT4_WILD_KEEPERS),
    'story.act4.*.wild.revisit.outro.1': one(ACT4_WILD_KEEPERS),
    // The guardian template (`guardianLineKey`, boss-cutscene.ts): every line
    // of it, and each boss's own lines (`guardian-voices.config.ts`, #5072 R55)
    // as `<dungeonId>.<slot>`, one hole so only the slots a voice lists count.
    'story.guardian.*': one(GUARDIAN_TEMPLATE_SLOTS),
    'story.guardian.voice.*': one(guardianVoiceLines()),
    // The town menu's Travel page (`town-travel.ts`): each stop's name and line.
    'story.hub_menu.travel_stop.*.name': one(TOWN_TRAVEL_STOPS.map(stop => stop.id)),
    'story.hub_menu.travel_stop.*.detail': one(TOWN_TRAVEL_STOPS.map(stop => stop.id)),
    // A1-4's town tour (`groundsStopLine`, R84): each Guild Grounds place, open or still to come.
    'story.act1.guild.tour.grounds.*.*': one(GROUNDS_TOUR_STOPS.map(stop => stop.place), ['open', 'soon']),
    'story.act1.mew.questions.*': one(MEW_QUESTIONS.flatMap(q =>
        ['prompt', ...q.optionKeys].map(option => `${q.id}.${option}`))),
    // ── combat log + status panel ──
    // `statLabel()`'s slug table (private to stat-label.ts): its VALUES.
    'dungeon.log.stat.name.*': one(['atk', 'def', 'spAtk', 'spDef', 'speed', 'maxHp', 'accuracy', 'evasion']),
    // dungeon.scene's WEATHER_FLAVOR_KEYS — the floor weathers, which are the panel's.
    'dungeon.log.weather.flavor.*': one(STATUS_WEATHERS),
    'story.status.weather.*': one(STATUS_WEATHERS),
    // Settings → Video's quality rows and the camp's step-down notice: every `GraphicsMode`.
    'story.settings.video.preset.*.name': one(GRAPHICS_MODES),
    'story.settings.video.preset.*.desc': one(GRAPHICS_MODES),
    // "Report a bug" (issue-report-dialog.component.ts): the kind picker's
    // three cards, the preview's row labels (every row it shows: the kind
    // and the words are the picker and the box, so they have no label), and
    // the device row's form factor.
    'story.issueReport.kind.*': one(BUG_REPORT_KINDS),
    'story.issueReport.preview.*': one(members<Exclude<BugReportPreviewField, 'kind' | 'text'>>()([
        'account', 'build', 'screen', 'run', 'sync', 'errors', 'device', 'connection',
    ])),
    'story.issueReport.formFactor.*': one(members<BugReportDiagnostics['device']['formFactor']>()(['desktop', 'phone', 'tablet'])),
    // The Connection row's worst route (`worstRoute`, multiplayer/lib/issue-report.ts).
    'story.issueReport.route.*': one(members<IceRoute | 'none'>()(['direct-lan', 'direct-nat', 'relayed', 'unknown', 'none'])),
    'story.status.state.*': one(STATUS_TYPES),
    // status-name.ts's statusNameKey: the HUD chip's name.
    'dungeon.status.name.*': one(STATUS_TYPES),
    // dungeon-registry.ts's dungeonNameKey: every registry dungeon's name.
    'dungeon.name.*': one(DUNGEON_REGISTRY.map(dungeon => dungeon.id)),
    // The leader panel's weather chip (leader-panel/leader-panel-text.ts).
    'dungeon.hud.weather.*': one(STATUS_WEATHERS),
    // What the minimap's walk-to cursor is over, said aloud (dungeon-minimap.component.ts).
    'dungeon.hud.map.thing.*': one(members<MapCursorThing>()([
        'leader', 'foe', 'shinyFoe', 'ally', 'downed', 'stairs', 'hiddenStairs', 'item', 'buried', 'trap', 'wall',
        'water', 'lava', 'chasm', 'floor', 'unexplored',
    ])),
    // A way out's compass word for screen readers (district-exit-signs.ts `exitDirectionKey`).
    'story.district.exit.direction.*': one(members<ExitDirection>()(['left', 'right', 'up', 'down'])),
    // The loading curtain's status line (scene-loading-curtain.component.ts).
    'story.loading.status.*': one(members<LoadingStatus>()(['loading', 'slow', 'offline', 'stalled', 'stopped'])),
    'story.party.tactics.*.label': one(ALLY_TACTICS),
    'story.party.tactics.*.hint': one(ALLY_TACTICS),
    'story.party.switch.refuse.*': one(
        members<LeaderSwitchRefusal>()([
            'no-run', 'not-your-turn', 'unknown-ally', 'ally-down', 'foe-adjacent', 'locked',
        ]),
    ),
    'story.dungeon.lastLog.outcome.*': one(
        members<LastRunOutcome>()(['defeat', 'clear', 'escape', 'left']),
    ),
    // The move-details panel (move-details.component.ts): a move's range,
    // who it hits and its category, each from its union.
    'story.moveDetails.range.*': one(
        members<PMDMoveRange>()([
            'front-1', 'front-1-wide', 'front-2', 'front-area', 'front-10',
            'front-10-piercing', 'front-endlessly', 'around-1', 'around-2', 'room', 'floor', 'self',
        ]),
    ),
    'story.moveDetails.target.*': one(
        members<PMDMoveTarget>()(['enemy', 'ally', 'party', 'allies-only', 'all', 'self']),
    ),
    'story.moveDetails.category.*': one(
        members<MoveDetails['category']>()(['Physical', 'Special', 'Status']),
    ),

    // ── the front door ──
    'natures.*': one(Object.keys(QUIZ_CONFIG.nature_to_pokemon)),
    'personality_quiz.questions.*': { open: SUBTREE_READS['personality_quiz.questions'] },
    // The length choice before the first question (quiz-sitting.ts).
    'personality_quiz.modes.*': one(QUIZ_LENGTHS),
    'personality_quiz.modes.*_line': one(QUIZ_LENGTHS),
    'species.*': {
        open: '`speciesName()` shows the species as written when the pack has no row — the pack translates the names it has',
    },
    'dungeon_select.info.label.*': { scoped: /\bfact\(\s*'([^']+)'/g },
    // The bell vignette's own choice list (vignette-bell-cutscene.ts).
    'story.act1.bell.reply.*': one(['ask', 'wait', 'sit-closer']),

    // ── story quests ──
    // story-quests.ts's StoryQuestLineKey: a TYPE, so nothing is built from
    // it. Every line is a literal there, checked in all three packs below.
    'story.quest.*.*.*': { open: '`story quest lines` below' },

    // ── town ──
    'story.bazaar.*.*': one(
        members<BazaarServiceKind>()(['heal', 'belly', 'escape', 'wares', 'trade']),
        ['title', 'lede'],
    ),
    'story.casino.*': scopedT,
    'story.wardrobe.*': scopedT,
    'story.chat.keyboard.*': scopedT,
    'story.chat.groups.*': one(QUICK_CHAT_GROUPS.map(group => group.id)),
    'story.quickchat.*': one(
        QUICK_CHAT_GROUPS.flatMap(group => group.phrases.map(phrase => `${group.id}.${phrase.id}`)),
    ),
    'story.emote.*': one(EMOTE_REGISTRY.map(emote => emote.id)),
    'story.market.refusal.*': one(MARKET_ERROR_CODES),
    // Sudowoodo Wares' day (wares-day.ts, #4598): the server's weekday set,
    // and every season the contract knows, listed or not in WARES_SEASONS
    // yet, so a season added there already has its line and its name.
    'story.shop.wares.weekday.*': one(WARES_WEEKDAYS),
    'story.shop.wares.season.*': one(WARES_SEASON_IDS),
    'story.shop.wares.season_name.*': one(WARES_SEASON_IDS),
    'story.friends.outcome.*': one(FRIENDS_OUTCOMES),
    'story.rhythm.grade.*': one(members<RhythmGrade>()(['s', 'a', 'b', 'c', 'd'])),
    'story.rhythm.lane.*': one(RHYTHM_LANES),
    'story.rhythm.ui.judge.*': one(members<RhythmJudgement>()(['perfect', 'great', 'good', 'miss'])),

    // ── dojo ──
    'story.dojo.belt.*': one(DOJO_BELTS),
    'story.dojo.bout.*.name': one(DOJO_BOUTS.map(bout => bout.id)),
    'story.dojo.ruleset.*': one(Object.values(DOJO_RULESETS).map(ruleset => ruleset.id)),
    // dojo-dialog's private DojoTab.
    'story.dojo.tab.*': one(['mazes', 'spar', 'belts', 'prizes']),
    'story.dojo.prizes.about.*': one(DOJO_PRIZES.map(prize => prize.id)),

    // ── Colosseum (doc 64) ──
    'story.colosseum.affix.*': one(AFFIX_ORDER),
    'story.colosseum.affixDetail.*': one(AFFIX_ORDER),
    'story.colosseum.log.*': one(LOG_KINDS),
    'story.colosseum.log.tag.*': one(LOG_TAGS),
    'story.colosseum.hop.reach.*': one(members<HopReach>()(['hit', 'step', 'blocked'])),
    'story.colosseum.hop.reachShort.*': one(members<HopReach>()(['hit', 'step', 'blocked'])),
    'story.colosseum.side.*': one(members<ColosseumSide>()(['red', 'blue'])),
    'story.colosseum.place.*': one(members<PlacementMenuItem>()(['start', 'move', 'reset', 'back'])),
    'story.colosseum.rarity.*': one(members<KitRarity>()(['common', 'uncommon', 'rare', 'legendary'])),
    'story.colosseum.piece.*.name': one(KIT_TEMPLATES.filter(t => t.id !== 'typeBoost').map(t => t.id)),
    'story.colosseum.piece.*.text': one(KIT_TEMPLATES.map(t => t.id)),
    'story.colosseum.piece.typeBoost.items.*': one(Object.values(KIT_TYPE_ITEMS)),
    'story.colosseum.consumable.*.name': one(CONSUMABLE_IDS),
    'story.colosseum.consumable.*.text': one(CONSUMABLE_IDS),
    'story.colosseum.kitEvent.*': one(KIT_EVENT_EFFECTS),
    'story.colosseum.result.*': one(members<BoutOutcome>()(['win', 'lose', 'draw'])),
    'story.colosseum.result.heading.*': one(members<BoutOutcome>()(['win', 'lose', 'draw'])),
    'story.colosseum.end.*': one(
        members<ArmyEndReason>()(['champion', 'cashOut', 'finalDrawn', 'betLost', 'finalLost', 'hearts', 'calledOff']),
    ),
    'story.colosseum.daily.letter.*': one(members<DailyOutcome>()(['W', 'L', 'D'])),
    'story.colosseum.daily.outcome.*': one(members<DailyOutcome>()(['W', 'L', 'D'])),
    // A called-off Daily Card is given back, never recorded (`readAttempt`).
    'story.colosseum.daily.end.*': one(
        members<Exclude<ArmyEndReason, 'calledOff'>>()(['champion', 'cashOut', 'finalDrawn', 'betLost', 'finalLost', 'hearts']),
    ),
    'story.colosseum.renown.color.*': one(RENOWN_FLAG_COLORS),
    'story.colosseum.refusal.*': one(
        members<ArmyRefusal | 'corrupt'>()([
            'liveRun', 'gateClosed', 'dailySpent', 'fee', 'card', 'stale', 'phase', 'pick', 'seed', 'formation', 'bet', 'piece', 'price',
            'mismatch', 'item', 'cap', 'corrupt',
        ]),
    ),
    'story.dojo.lobby.blocked-*': one(
        members<SparBlockReason>()([
            'betting-host', 'no-party', 'seats', 'seats-over', 'opener', 'not-ready', 'tickets',
            'unattested', 'unsynced', 'seal-unavailable',
        ]),
    ),
    'story.dojo.rules.mode-*': one(members<DojoMode>()(['1v1', '2v2', 'ffa'])),
    'story.dojo.rules.items-*': one(members<DojoItems>()(['none', 'kit', 'bag'])),
    'story.dojo.rules.hazards-*': one(members<DojoHazards>()(['none', 'traps', 'terrain', 'both'])),

    // ── Guild Register ──
    'story.register.hint.*': one(['team', 'register']),
    'story.register.filter.seal_*': one(['any', 'registered', 'unregistered']),
    'story.register.origin.*': one(
        members<RosterOrigin>()([
            'quiz', 'partner', 'wild', 'boss', 'raid', 'brobot', 'unfiled', 'vault', 'pond', 'gift',
            'minecraft', 'egg',
        ]),
    ),
    'story.register.sort.*': one(ROSTER_SORTS),
    // Only the two anchors reach the notice (the `find` above the template).
    'story.register.free.refused_*': one(['hero', 'partner', 'leader']),

    // ── crafting ──
    'story.crafting.station.*': one(CRAFT_STATIONS),
    'story.crafting.piece.*': one(PACK_PIECE_RECIPES.map(({ id }) => id)),
    'story.crafting.upgrade.opens.*': one(['2', '3']),
    // The crafting dialog's filter, its undiscovered rows and its source lines (doc 53 §15).
    'story.crafting.category.*': one(['all', ...CRAFT_CATEGORIES]),
    'story.crafting.kind.*': one(CRAFT_CATEGORIES),
    'story.crafting.biome.*': one(Object.keys(BALANCE.crafting.haul.table)),

    // ── item names (`itemNameLine`, item-name.ts) ──
    // Every item with a row of its own: a TM, a swatch and a piece of furniture
    // are named another way.
    'item_names.id.*': one(
        Object.values(ITEM_REGISTRY)
            .filter(item => !['tm', 'furniture'].includes(item.category))
            .map(item => item.id),
    ),
    'item_names.kitchen.*': one(Object.keys(KITCHEN_INGREDIENTS)),

    // ── home ──
    'story.home.furniture.*': one(Object.keys(FURNITURE_REGISTRY)),
    'story.home.layer.*': one(FURNITURE_LAYERS),
    'story.home.editor.section.*': one(members<SwatchSection>()(['wall', 'floor'])),
    // home-editor's private Pane.
    'story.home.editor.tab.*': one(['palette', 'sets', 'swatches']),
    'story.home.editor.blocked.*': one(
        members<PlacementReason>()([
            'unknown-piece', 'out-of-bounds', 'occupied', 'wall-only-on-wall',
            'not-a-wall-cell', 'needs-surface', 'surface-full', 'outdoors-only',
            'indoors-only', 'yard-only', 'bad-rotation', 'slots-full', 'blocks-door',
            'not-your-ground',
        ]),
    ),
    // A refused garden verb (v2, `gardenRefusalKey`): every refusal that is
    // not a placement reason (those say `story.home.editor.blocked.*`).
    'story.home.garden.refused.*': one(
        members<Exclude<GardenToolRefusal, PlacementReason>>()(GARDEN_REFUSALS),
    ),
    // Room ids are positional (`index === 0 ? 'main' : 'ext'`) plus the yard.
    'story.home.room.*': one(['main', 'ext', EXTERIOR_ID]),
    // An inner door's prompt names the room it leads to (`innerDoorOf`): the main room or the back room.
    'story.home.room.go.*': one(['main', 'ext']),
    // house-registry's starter tents, one per starter line.
    'story.home.house.tent_*.name': one(STARTER_HOME_THEMES),
    // ...and its hero houses (#2474), one per starter line too.
    'story.home.house.hero_*.name': one(STARTER_HOME_THEMES),
    // `friendAreaNameKey` builds a Friend Area's name key from its slug (doc
    // 65). The key sits under `home.terrain` because these were base grounds
    // from 2026-10-15 to 2026-11-05; the seven base camps' keys are literal.
    'story.home.terrain.*.name': one(FRIEND_AREA_SLUGS),
    'story.home.garden.species.*': one(FLOWER_SPECIES),
    'story.home.garden.colour.*': one(FLOWER_COLOURS),
    // The planting guide's time-lapse (`PlantingTimelapseComponent`): one caption and one description a frame.
    'story.home.garden.guide.frame.*.caption': one(PLANTING_TIMELAPSE_FRAME_IDS),
    'story.home.garden.guide.frame.*.description': one(PLANTING_TIMELAPSE_FRAME_IDS),
    'story.home.visit.visibility.*': one(HOME_VISIBILITIES),
    'story.home.visit.visibility.set.*': one(HOME_VISIBILITIES),
    'story.home.residents.refused.*': one(
        members<ResidentRefusal>()([
            'in-party', 'is-partner', 'house-full', 'already-resident', 'not-found',
        ]),
    ),
    'story.home.resident.*.*': one(
        RESIDENT_MOODS,
        Array.from({ length: RESIDENT_LINES }, (_, i) => i + 1),
    ),
    // ── Friend Areas as base camps (doc 65) ──
    'story.camp.talk.*': one(Array.from({ length: CAMP_TALK_LINES }, (_, i) => i + 1)),
    'story.camp.chatter.*': one(Array.from({ length: CAMP_CHATTER_LINES }, (_, i) => i + 1)),
    'story.camp.list.title.*': one(members<FriendAreasMode>()(['shop', 'visit'])),
    'story.camp.list.intro.*': one(members<FriendAreasMode>()(['shop', 'visit'])),
    'story.home.deed.refused.*': one(
        members<DeedRefusal>()(['no-next-tier', 'gate-locked', 'not-enough-banked']),
    ),
    // Persian sells the tiers with a loan; the campsite is his gift.
    'story.home.deed.benefit*': one(HOME_LOAN_TIERS),
    'story.home.persian.tier*.buy': one(HOME_LOAN_TIERS),
    'story.home.persian.tier*.hint': one(HOME_LOAN_TIERS),

    // ── café ──
    'story.restaurant.station.*': one(
        members<StationKind>()([
            'crate', 'board', 'press', 'table', 'mop', 'stove', 'sink', 'rack', 'bin',
            'pass', 'hatch', 'bell', 'counter', 'radio',
        ]),
    ),
    'story.restaurant.station.tag.*': one(STATION_TAGS),
    // How one of the player's stories played, when it went wrong (the scene
    // ledger's Your stories tab, `storyResultKey`; doc 90 §3).
    'story.ledger.stories.result.*': one(members<Exclude<PlayerStoryPlayOutcome, 'played'>>()(['missing', 'unreadable', 'solo', 'nobody', 'alone', 'unavailable'])),
    'story.restaurant.tutorial.coach.*': one(COACH_STEPS),
    'story.restaurant.prompt.*': one(promptWords()),
    'story.restaurant.prompt.key.*': one(
        Object.values(KITCHEN_KEYS)
            .filter(name => name.length > 1)
            .map(name => name.toLowerCase()),
    ),
    'story.restaurant.upgrade.*.name': one(UPGRADE_IDS),
    'story.restaurant.upgrade.*.desc': one(UPGRADE_IDS),
    'story.restaurant.day.*.title': one(DAYS.map(day => day.day)),
    'story.restaurant.day.*.rule': one(DAYS.map(day => day.day)),
    'story.restaurant.daycard.orders*': one([1, 2, 3, 4]),
    // A timed dish's three doneness bands (`DishDef.doneness`): the ticket, the prompt, the coach mark;
    // and the gauge chip's words either side of them (`DonenessLook.rawWord` / `burntWord`).
    'story.restaurant.doneness.*': one([...RECIPES.flatMap(dish => dish.doneness ?? []), ...DONENESS_STAGE_WORDS]),
    'story.restaurant.coach.*': one(DAY_MODIFIER_KINDS),
    'story.restaurant.quest.*': one(QUEST_POOL.map(quest => quest.id)),
    'story.restaurant.reward.*': one(MILESTONES.map(milestone => milestone.id)),
    'story.restaurant.reward.accessory.*': one(MILESTONES.flatMap(milestone => milestone.accessories)),
    'story.restaurant.cosmetic.*': one(CAFE_COSMETICS.map(cosmetic => cosmetic.id)),
    'story.restaurant.cosmetic.slot.*': one(CAFE_COSMETIC_SLOTS),
    'story.restaurant.a11y.vessel.*': one(['pot', 'pan', 'food']),
    'story.restaurant.hud.held.*': one(['pot', 'pan', 'plate', 'bottle', 'mix', 'mop']),
    'story.restaurant.hud.step.*': one(['chopped', 'raw']),
    'story.restaurant.hud.watching.**': one(['spectator', 'parked'], ['', 'Next']),
    // A Weekly Trial preset's name (doc 87 §4.4, `seededPresetName`): one per scheduled preset.
    'dungeon.seeded.preset.*': one(SEEDED_WEEKLY_SCHEDULE.map(preset => preset.id)),
};

/**
 * The café prompt's one-word qualifiers. `StationPrompt.word` is a plain
 * string written as literals across prompt-model.ts, so read them there —
 * every quoted word a `word:` can take, not the ones it is compared with
 * (`vessel.kind === 'pan' ? 'fry' : 'boil'`) — with a floor so a reformat
 * that empties the read fails loudly instead of checking nothing.
 */
function promptWords(): string[] {
    const source = code(join(APP, 'features/restaurant/scenes/stations/prompts/prompt-model.ts'));
    const words = new Set<string>();
    for (const [, expr] of source.matchAll(/\bword: ([^,}\n]+)/g)) {
        const values = expr.replace(/[!=]==\s*'[^']*'/g, '');
        for (const [, word] of values.matchAll(/'([A-Za-z]+)'/g)) words.add(word);
    }
    if (words.size < 15) throw new Error(`prompt-model.ts yielded ${words.size} prompt words — the reader is stale`);
    return [...words];
}

function expand(pattern: string, holes: readonly Values[]): string[] {
    const parts = pattern.split('*');
    if (parts.length - 1 !== holes.length) {
        throw new Error(`${pattern}: ${parts.length - 1} hole(s), ${holes.length} value list(s)`);
    }
    let keys = [parts[0]];
    holes.forEach((values, i) => {
        keys = keys.flatMap(key => values.map(value => `${key}${value}${parts[i + 1]}`));
    });
    return keys;
}

/** The keys a family stands for, each with where it came from. */
function familyKeys(pattern: string, family: Family): Site[] {
    if ('holes' in family) {
        return expand(pattern, family.holes).map(key => ({ key, at: pattern }));
    }
    if ('scoped' in family) {
        const prefix = pattern.slice(0, -1);
        const builders = new Set(templates.filter(t => t.key === pattern).map(t => t.at.split(':')[0]));
        return [...builders].flatMap(file =>
            [...code(join(ROOT, file)).matchAll(family.scoped)].map(match => ({
                key: prefix + match[1],
                at: file,
            })),
        );
    }
    return [];
}

// ─── keyBase families ──────────────────────────────────────────────────────

/**
 * The lines that hang off a config `keyBase` — built as `${keyBase}.greet`,
 * which neither scan above can see. Suffix lists are the configs' own where
 * they export one. (`dungeon_select.region.*` / `.route.*` bases are
 * `regions-i18n.spec.ts`'s, in all three packs.)
 */
function keyBaseLines(): Site[] {
    const lines = (from: string, bases: readonly string[], suffixes: readonly string[]) =>
        bases.flatMap(base => suffixes.map(suffix => ({ key: `${base}.${suffix}`, at: from })));
    return [
        ...lines('yard-personas.ts', YARD_PERSONAS.map(p => p.keyBase), PERSONA_LINE_SUFFIXES),
        ...lines('rps-opponents.ts', RPS_OPPONENTS.map(o => o.keyBase), RPS_LINE_SUFFIXES),
        ...lines('daily-visitor.ts', DAILY_VISITOR_PERSONAS.map(v => v.keyBase), VISITOR_LINE_SUFFIXES),
        ...lines('hub-chatter.ts', HUB_CAST.map(c => c.keyBase), ['name']),
        ...HUB_CHATTER.flatMap(def => chatterLineKeys(def).map(key => ({ key, at: 'hub-chatter.ts' }))),
        ...lines('board-notices.ts', BOARD_NOTICES.map(n => n.keyBase), ['notice']),
        ...BOARD_NOTICES.flatMap(n => (n.action ? [{ key: n.action.labelKey, at: 'board-notices.ts' }] : [])),
        // A feature with a station of its own also says it is shut, and soon.
        ...TOWN_FEATURES.flatMap(def =>
            lines(
                'town-features.ts',
                [def.keyBase],
                def.station === def.id
                    ? ['name', 'hint', 'open', 'notice', 'closed', 'soon']
                    : ['name', 'hint', 'open', 'notice'],
            ),
        ),
    ];
}

// ─── the assertions ────────────────────────────────────────────────────────

const report = (sites: readonly Site[]) => sites.map(site => `${site.key}  (${site.at})`);

describe('every i18n key the app names has an English row', () => {
    it('scanned the app (the scanner is not reading an empty tree)', () => {
        expect(files.length).toBeGreaterThan(500);
        expect(NAMESPACES).toEqual(expect.arrayContaining(['story', 'dungeon', 'title', 'species']));
        expect(literals.length).toBeGreaterThan(2000);
        expect(templates.length).toBeGreaterThan(80);
        expect(keyBases.length).toBeGreaterThan(80);
    });

    it('every literal key resolves to a string', () => {
        const missing = literals.filter(
            site => typeof resolve(site.key) !== 'string' && !(site.key in SUBTREE_READS),
        );
        expect(report(missing)).toEqual([]);
    });

    it('every keyBase names a subtree', () => {
        const missing = keyBases.filter(site => {
            const node = resolve(site.key);
            return typeof node !== 'object' || node === null;
        });
        expect(report(missing)).toEqual([]);
    });

    it('every template-built key belongs to a family listed here', () => {
        const unlisted = templates.filter(site => !(site.key in FAMILIES));
        expect(report(unlisted)).toEqual([]);
    });

    it('every family listed here is still built somewhere', () => {
        const built = new Set(templates.map(site => site.key));
        expect(Object.keys(FAMILIES).filter(pattern => !built.has(pattern))).toEqual([]);
    });

    it('every member of every family resolves to a string', () => {
        const keys = Object.entries(FAMILIES).flatMap(([pattern, family]) => familyKeys(pattern, family));
        expect(keys.length).toBeGreaterThan(600);
        expect(report(keys.filter(site => typeof resolve(site.key) !== 'string'))).toEqual([]);
    });

    it('every scoped family found the calls it prefixes', () => {
        const empty = Object.entries(FAMILIES)
            .filter(([pattern, family]) => 'scoped' in family && familyKeys(pattern, family).length === 0)
            .map(([pattern]) => pattern);
        expect(empty).toEqual([]);
    });

    it('an open family at least has its subtree', () => {
        const bare = Object.entries(FAMILIES)
            .filter(([, family]) => 'open' in family)
            .map(([pattern]) => pattern.slice(0, pattern.indexOf('*') - 1))
            .filter(prefix => {
                const node = resolve(prefix);
                return typeof node !== 'object' || node === null || Object.keys(node).length === 0;
            });
        expect(bare).toEqual([]);
    });

    it('every line a keyBase family reads resolves to a string', () => {
        const lines = keyBaseLines();
        expect(lines.length).toBeGreaterThan(200);
        expect(report(lines.filter(site => typeof resolve(site.key) !== 'string'))).toEqual([]);
    });
});

/**
 * Story quest dialogue (`story-quests.ts`) in all three packs. The literal
 * scan above already sees each key in English; this is the part it cannot
 * say: that a quest's lines are named after the quest and numbered 1..n, so
 * a copied block cannot play another quest's text, that es and ja carry
 * every line (these are whole scenes, not labels a fallback can paper over),
 * and that no `story.quest` row outlives the quest that read it.
 */
describe('story quest lines', () => {
    const PARTS = ['intro', 'outro'] as const;
    const PACKS = { en: EN, es: readPack('es'), ja: readPack('ja') };

    it('are named story.quest.<id>.<part>.<n>, numbered from 1', () => {
        const misnamed = STORY_QUESTS.flatMap(quest =>
            PARTS.flatMap(part =>
                quest[part]
                    .filter((key, i) => key !== `story.quest.${quest.id}.${part}.${i + 1}`)
                    .map(key => `${quest.id}.${part}: ${key}`),
            ),
        );
        expect(misnamed).toEqual([]);
    });

    it('every line has a row in en, es and ja', () => {
        const missing = Object.entries(PACKS).flatMap(([lang, pack]) =>
            STORY_QUESTS.flatMap(quest => [...quest.intro, ...quest.outro])
                .filter(key => typeof resolve(key, pack) !== 'string')
                .map(key => `${lang}: ${key}`),
        );
        expect(missing).toEqual([]);
    });

    it('every story.quest row belongs to a quest line', () => {
        const read = new Set<string>(STORY_QUESTS.flatMap(quest => [...quest.intro, ...quest.outro]));
        const orphans = Object.entries(PACKS).flatMap(([lang, pack]) => {
            const quests = resolve('story.quest', pack) as Record<string, Record<string, Tree>>;
            return Object.entries(quests).flatMap(([id, parts]) =>
                Object.entries(parts).flatMap(([part, lines]) =>
                    Object.keys(lines)
                        .map(n => `story.quest.${id}.${part}.${n}`)
                        .filter(key => !read.has(key))
                        .map(key => `${lang}: ${key}`),
                ),
            );
        });
        expect(orphans).toEqual([]);
    });
});

// StoryScript builds option labels from the party-choice prompt at runtime.
describe('Mt. Blaze quarrel option labels', () => {
    it.each(['en', 'es', 'ja'])('has both side labels in %s', lang => {
        const pack = readPack(lang);
        for (const key of ['story.act1.moltres.side-opt.moltres', 'story.act1.moltres.side-opt.zapdos']) {
            expect(resolve(key, pack)).toEqual(expect.any(String));
        }
    });
});

// Friend notices include canonical server refusals and local session/transport outcomes.
describe('Friends outcome notices', () => {
    it.each(['en', 'es', 'ja'])('has every outcome translated in %s', lang => {
        const pack = readPack(lang);
        for (const code of FRIENDS_OUTCOMES) {
            const line = resolve(`story.friends.outcome.${code}`, pack);
            expect(line, `${lang}: ${code}`).toEqual(expect.any(String));
            expect((line as string).trim(), `${lang}: ${code}`).not.toBe('');
        }
    });
});


describe('tutorial skip warning', () => {
    it.each(['en', 'es', 'ja'])('names all waived rewards and keeps recovery notices translated in %s', lang => {
        const pack = readPack(lang);
        for (const key of ['label', 'menu', 'title', 'warning', 'confirm', 'cancel', 'busy', 'recoveryFailed', 'padHint', 'keyHint']) {
            expect(resolve(`story.tutorial.skip.${key}`, pack)).toEqual(expect.any(String));
        }
        const warning = resolve('story.tutorial.skip.warning', pack) as string;
        const values = { money: TUTORIAL_REWARD.money, rp: TUTORIAL_REWARD.rp,
            wood: TUTORIAL_REWARD.materials.find(row => row.itemId === 'wood')!.qty,
            twigs: TUTORIAL_REWARD.materials.find(row => row.itemId === 'twigs')!.qty,
            plantFiber: TUTORIAL_REWARD.materials.find(row => row.itemId === 'plant_fiber')!.qty };
        for (const key of Object.keys(values)) expect(warning).toContain(`{{${key}}}`);
        expect(warning.replace(/{{(\w+)}}/g, (_match, key: keyof typeof values) => String(values[key]))).not.toContain('{{');
        expect(resolve('story.tutorial.skip.cancel', pack)).not.toBe(resolve('story.tutorial.skip.confirm', pack));
    });

    // A reload mid-tutorial restarts it at the plea (owner 2026-12-04): the
    // notice names the reward finishing pays, with the warning's numbers.
    it.each(['en', 'es', 'ja'])('has the restart notice with the reward it names in %s', lang => {
        const notice = resolve('story.tutorial.restart.notice', readPack(lang)) as string;
        expect(notice).toEqual(expect.any(String));
        for (const key of ['money', 'rp']) expect(notice).toContain(`{{${key}}}`);
        expect(notice.replace(/{{(money|rp)}}/g, '')).not.toContain('{{');
    });
});

/**
 * No em dashes in any translation (owner rule, 2026-11-03: "we need to remove
 * all em dashes from all translations. Use ellipsis if needed."). An
 * interruption or trailing-off is an ellipsis (`…`, or `……` in ja); an aside
 * or explanation is a comma, colon or full stop. U+2015 (`―`, ja's
 * horizontal bar, used as the same dash) is held to the same rule. En dashes
 * (U+2013) in numeric ranges are fine.
 */
describe('no em dashes in translations', () => {
    const DASH = /[—―]/;
    function dashed(node: Tree | string, path: string, out: string[]): string[] {
        if (typeof node === 'string') {
            if (DASH.test(node)) out.push(`${path}: ${node}`);
        } else {
            for (const [key, child] of Object.entries(node)) dashed(child, path ? `${path}.${key}` : key, out);
        }
        return out;
    }

    it.each(['en', 'es', 'ja'])('%s.json has no U+2014 or U+2015 (owner rule 2026-11-03)', lang => {
        expect(
            dashed(readPack(lang), '', []),
            `${lang}: owner rule 2026-11-03, no em dashes in translations; use an ellipsis, comma, colon or full stop`,
        ).toEqual([]);
    });
});

/**
 * The story box's inline markup (#5072 R32, `story-markup.ts`): the unit
 * suite's half of the check `validate-story-keys.ts` runs. Every string of
 * every pack, because the box can be handed a line from any namespace and a
 * broken tag is a bracket on a player's screen: its tags balance and never
 * nest, and a translation marks what its English marks, so a key term
 * highlighted in en is highlighted in es and ja too.
 */
describe('story box markup in the packs', () => {
    const LOCALES = ['en', 'es', 'ja'] as const;
    function flatten(node: Tree, path: string, out: Map<string, string>): Map<string, string> {
        for (const [key, child] of Object.entries(node)) {
            const at = path ? `${path}.${key}` : key;
            if (typeof child === 'string') out.set(at, child);
            else flatten(child, at, out);
        }
        return out;
    }
    const FLAT = Object.fromEntries(LOCALES.map(lang => [lang, flatten(lang === 'en' ? EN : readPack(lang), '', new Map())]));

    it.each(LOCALES)('every %s.json line balances its tags and never nests them', lang => {
        const broken = [...FLAT[lang]].flatMap(([key, text]) => storyMarkupProblems(text).map(problem => `${key}: ${problem}`));
        expect(broken).toEqual([]);
    });

    it.each(['es', 'ja'] as const)('every %s.json line marks what its English marks', lang => {
        const differ = [...FLAT['en']].flatMap(([key, en]) => {
            const other = FLAT[lang].get(key);
            if (other === undefined) return [];
            const [want, got] = [storyMarkupCounts(en), storyMarkupCounts(other)];
            return STORY_MARKS.every(mark => want[mark] === got[mark]) ? [] : [`${key}: en ${JSON.stringify(want)}, ${lang} ${JSON.stringify(got)}`];
        });
        expect(differ).toEqual([]);
    });

    /**
     * Owner 2026-11-29: "Bolding/coloring out the Buyer in plot dialogue
     * lines might help us remember the mishaps". Every story line that names
     * the buyer names it inside a [buyer] mark, in every pack that has the
     * line (the word is the pack's own: buyer, comprador, 買い手).
     */
    it.each([
        ['en', /\bbuyer/i],
        ['es', /comprador/i],
        ['ja', /買い手/],
    ] as const)('every story line in %s.json names the buyer inside a [buyer] mark', (lang, word) => {
        const bare = [...FLAT[lang]]
            .filter(([key]) => key.startsWith('story.'))
            .filter(([, text]) => parseStoryMarkup(text).some(run => run.mark !== 'buyer' && word.test(run.text)))
            .map(([key, text]) => `${key}: ${text}`);
        expect(bare).toEqual([]);
        expect([...FLAT[lang].values()].some(text => storyMarkupCounts(text).buyer > 0), 'some line carries the mark').toBe(true);
    });

    it('reads lines that carry marks (the scan is not reading nothing)', () => {
        expect([...FLAT['en'].values()].filter(text => storyMarkupCounts(text).key > 0).length).toBeGreaterThan(0);
    });
});

/**
 * The translation-state manifest (`i18n/translation-state.json`, a sibling
 * of `public/` so it is never shipped) and the packs it describes, held to
 * the rules of `translation-state` in `@singularity/pmd-contracts`: the
 * unit-suite half of `pnpm run i18n:state -- --check`, which
 * `validate:content` also runs. Two things, both byte for byte:
 *
 *  - The manifest is reconciled with the packs. Reconciling it again moves
 *    nothing (no key added to or removed from en without its record, no es
 *    or ja string added or dropped without its slot following) and writes
 *    the text that is on disk. Editing `en.json` never fails this: an
 *    edited English line leaves its translations STALE, which `--report`
 *    counts and nothing fails on. Adding a translation does, until
 *    `pnpm run i18n:state` records it.
 *  - Each pack is exactly `serializePack` of itself (four-space JSON, a
 *    trailing newline, integer-like keys first within an object, which is
 *    where `JSON.parse` puts them anyway). The api-time submit path writes
 *    packs in that form and refuses one that is not, so a pack that
 *    round-trips here is one a server-side edit will not reorder.
 *
 * Both fixes are the one command: `pnpm run i18n:state`.
 */
describe('translation-state manifest', () => {
    const LOCALES = ['en', 'es', 'ja'];
    const packText = (lang: string) => readFileSync(join(ROOT, `public/i18n/${lang}.json`), 'utf8');
    const STATE_PATH = join(ROOT, 'i18n/translation-state.json');

    it('is reconciled with the packs (pnpm run i18n:state)', async () => {
        const text = readFileSync(STATE_PATH, 'utf8');
        const state = parseTranslationState(text);
        expect(state.locales).toEqual(['es', 'ja']);
        const packs = Object.fromEntries(
            LOCALES.map(lang => [lang, JSON.parse(packText(lang)) as TranslationPack]),
        );
        const reconciled = await reconcileState(packs, state);
        expect(reconciled.changes).toEqual([]);
        expect(serializeState(reconciled.state) === text).toBe(true);
        expect(Object.keys(reconciled.state.keys).length).toBeGreaterThan(5000);
    });

    it.each(LOCALES)('%s.json round-trips byte for byte through serializePack', lang => {
        const text = packText(lang);
        expect(serializePack(JSON.parse(text) as TranslationPack) === text).toBe(true);
    });
});
