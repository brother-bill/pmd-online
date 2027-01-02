import { useBagLimits } from '../../../testing/bag-limits-switch';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { calculate, Move, Pokemon } from '@smogon/calc/dist/adaptable.js';
import {
    REGISTRATION_CONFIG, BOARD_DEEP_FLOORS_FROM_DAY, BOARD_REWARD_TUNING, MIN_BOARD_TARGET_FLOOR, RESCUE_THANKS_POKE_CAP, TREASURE_HUNT_BOX_ID, WORLD_CAPACITY_DEFAULT, boardDifficultyFor, generateDailyBoard, isVaultEligible, rescueShortcutMaxSkipped,
    stallSlotsForTier, type BoardDifficulty, type MissionVariant, type RescueJob,
} from '@singularity/pmd-contracts';
import {
    ABILITY_COUNTS, ABILITY_DECLINED, ABILITY_TABLE, ABILITY_UNBUILT, ABILITY_UNBUILT_EOS, abilityGapSentence, STAT_STAGES,
    BELLY_GUMMIS, BLOCKED_MOVES, COLOSSEUM_BREAK_EVEN, COLOSSEUM_CARD_TABLE, COLOSSEUM_KIT_PIECES, COLOSSEUM_OWN_SIZES, COLOSSEUM_RENOWN_TABLE,
    COLOSSEUM_RUN_CEILING, COLOSSEUM_TOKEN_TABLE, COLOSSEUM_TURN_LIMIT, CRAFT_STATION_NAMES, CRAFT_STATION_TABLE, CRAFT_WEARABLE_NAMES,
    DAMAGE_EXAMPLE, EXAMPLE_ADJUSTED, MIDDLE_COST_EXAMPLE, MIDDLE_COST_ON_PAPER, MIDDLE_COST_WORDS, MIDDLE_EXAMPLE, REGULAR_ATTACK_WORDS, EXAMPLE_BOOSTED, EXPLORERS_DIFFERENT, EXPLORERS_ITEM_PAGES, EXPLORERS_SAME,
    FLOWER_GROW_TIME_SENTENCE, FLOWER_STAGE_HOURS, FLOWER_STAGE_TABLE, PICK_REGROW_HOURS, SLOW_FLOWER_SPECIES,
    bagSlotSentence, itemTable, lookalikeTable, setOutStackBullets, storageStackSentence,
    FOOD_TABLE, formeItemTopics, fusionTopics, genderItemTopics, zygardeTopics, PRIMAL_REVERSION_ROW, HAUL_TABLE, HELD_TABLE,
    IQ_COUNTS, IQ_TABLE, KEY_BOX_TABLE, LOOKALIKE_TABLE, iqGapSentence, strongerSpeciesParagraphs, MEGA_EVOLUTION_ROW, MEGA_EVOLUTION_TEXT,
    MATERIAL_TABLE, MOVE_RANK_TABLE, MOVE_TYPE_LINKS, MOVE_SUPPORT, OPEN_MOVES_URL, RANK_BADGE_ART, RANK_BADGE_GLYPH, RANK_TABLE, RECRUIT_LEVEL_TABLE, SEED_ORB_TABLE,
    RECIPE_SCROLL_TABLE, scrollRecipeName, SHINY_TABLE, STARTER_RECIPES, STORY_RECIPES, STATUS_TABLE, STONE_TABLE, THROWABLE_TM_TABLE, TOOL_TABLE, TOWN_FEATURE_TABLE, TRADE_NEVER,
    TRADE_YES, TRAP_TABLE_WIKI, TYPE_CHART, TYPE_FACTOR_TABLE, UNUSED_TOOLS, WIKI_CURATED, WIKI_SECTIONS, WONDER_TILE_TABLE,
    WILD_MOVE_DIFFERENCE, WILD_MOVE_TEXT, MAP_ABILITIES, XRAY_ITEMS, ZOOM_ITEMS, oneIn, ENEMY_BP_CAP_WORDS, ENEMY_DAMAGE_SCALAR_WORDS, BURN_WORDS,
    ACCOUNT_TABLE, DAMAGE_ABILITY_UNREAD, POST_TABLE, RECRUIT_ALWAYS, RECRUIT_EOS_SOURCE, RECRUIT_FACTOR_TABLE, RECRUIT_FLAT, RECRUIT_KNOCKOUT_LINE,
    REGIONAL_EVOLVING, REGIONAL_FORM_DUNGEONS, REGIONAL_FORM_TABLE, REGIONAL_HOMES_LINE, REGIONAL_REGISTER_PENDING, REGIONAL_STUCK, REGIONAL_TRAVEL_ONLY,
    REGIONAL_WILD_COUNT, REGISTER_SECTION_ID, SEAL_TABLE,
    FIRST_CLEAR_RP, RP_SOURCE_TABLE, SIDE_QUEST_RP, boardRpRange,
    COLLAPSE_COST_TEXT, collapseCostText, formeItemText, heldItemLossBullets, REGISTER_STEPS, RESCUE_CODE_STEPS, RESCUE_ITEM_TEXT, RESCUE_SIDES_TABLE, SOS_HOURS, SOS_STEPS,
    CAFE_ASSIST_TABLE, CAFE_DISH_NAMES, CAFE_DISH_TABLE, CAFE_DONENESS_NAMES, CAFE_STATION_NAMES, cafeStarTeamShare,
    FISH_TIER_NAMES, FISHING_BITE_TABLE, FISHING_JUNK_NAMES, FISHING_JUNK_TABLE, FISHING_PRIZE_NAMES, FISHING_PRIZE_TABLE,
    FISHING_ROD_NAMES, FISHING_ROD_TABLE, FISHING_ROD_UNLOCKS, fishingBand, fishingBiteChance, townFeatureOpens,
    PIT_KEEPER_BULLETS, pitRestockBullets, PIT_PICKER_BULLETS, PIT_REST_BULLETS, PIT_TUTOR_PARAGRAPHS, pitMiniBossBullets, pitMiniBossSealWords, pitOrderBullets, pitShinyLevelWords,
    rescueShortcutBullets, rescueShortcutSources,
} from './wiki.content';
import { RECIPES, dishIngredients, dishSteps, ingredientName, isTimedDish } from '../../shared/config/cafe/recipes.config';
import { dishStations, dishVessels } from '../restaurant/lib/kitchen/kitchen-recipes';
import { budgetedShare, lostLimit } from '../restaurant/lib/kitchen/kitchen-run';
import {
    FISH_TIERS, FISHING_JUNK, FISHING_PRIZES, FISHING_RODS, contestSpeciesForDayKey, rodUnlocked,
} from '../../shared/config/fishing/fishing.config';
import { FISHING_POOLS } from '../fishing/config/fishing-pools.generated';
import { ReelSim, reelParamsFor } from '../fishing/lib/reel-sim';
import { fishingEmotes } from '../../shared/config/emotes/emote-registry';
import { getFurniturePiece } from '../../shared/config/furniture-registry';
import type { WikiSection, WikiTable, WikiTopic } from './wiki.models';
import { enInstant, enText } from '../../../testing/en-pack';
import { resolveWikiText } from './lib/floor-generation';
import { CRAFT_RECIPES, CRAFT_STATIONS } from '../../shared/config/craft-recipes.config';
import { bagLimitFor } from '../../shared/config/bag-limits.config';
import { TRADE_CATEGORY_RULES } from '../../shared/lib/items/item-trade';
import { calcAbilityActsOn, calcAbilityOf, calculatePMDDamage, isCalcAbility } from '../../shared/lib/pokemon-data/pmd-damage';
import { MARKET_CONFIG, parcelPokeFeeFor } from '@singularity/pmd-contracts';
import { SHARE_CODE_LENGTH, generateShareCode, normalizeShareCode } from '../../shared/lib/net/share-code';
import { PMD_RECRUIT_DATA } from '../dungeon/lib/progression/pmd-recruit-data.generated';
import { wildRecruitChance } from '../dungeon/lib/progression/recruitment';
import { evolutionTargets } from '../dungeon/lib/progression/evolution';
import { regionalForm, regionalFormNames } from './lib/regional-forms';
import { listAnd } from './lib/wiki-words';
import { liveSpawnIndex } from './spawn-finder/spawn-finder-data';
import { DUNGEON_SPAWN_TABLES } from '../dungeon/config/dungeon-spawn-tables.generated';
import { pmdGenerations } from '../../shared/lib/pokemon-data/pmd-generations';
import { eosAbilities } from '../../shared/lib/pokemon-data/pmd-species-adapter';
import { DEFAULT_PMD_STAT_STAGES, type PMDDamageContext } from '../../shared/lib/pokemon-data/pmd-types';
import { EVOLUTION_STALL_DUNGEONS } from '../../shared/config/shops/evolution-stall.config';
import { createEntityStats } from '../dungeon/lib/turn-system/entity-stats-factory';
import { FUSIONS, fusionLinks } from '../../shared/lib/pokemon-data/fusions';
import { HELD_FORMES } from '../../shared/lib/pokemon-data/held-formes';
import { megaFormes } from '../../shared/lib/pokemon-data/pmd-mega';
import { calcPMDTypeEffectiveness } from '../../shared/lib/pokemon-data/pmd-type-effectiveness';
import { BALANCE, getEnemyBpCap, isMoveBpAllowedForEnemy } from '../../shared/config/balance.config';
import { rollEosMoveset } from '../../shared/lib/pokemon-data/pmd-learnset';
import { REGULAR_ATTACK_MOVE } from '../dungeon/lib/turn-system/regular-attack-move';
import { percent } from './lib/wiki-words';
import { mulberry32 } from '@singularity/pmd-contracts';
import {
    GUMMI_DUNGEON_BELLY, ITEM_REGISTRY, canZoomDungeon, describeItem, getItemDef, minimapRevealsFor,
} from '../../shared/config/item-registry';
import { bossDropItem, firstClearRp } from '../../shared/lib/rank/rank-engine';
import { RANK_TIERS, RP_AWARDS } from '../../shared/config/rank.config';
import { DUNGEON_REGISTRY, MAX_DUNGEON_FLOORS, dungeonLevel } from '../../shared/config/dungeon-registry';
import { haulFor } from '../../shared/lib/material-haul/material-haul';
import { wardrobeKey } from '../../shared/config/accessories.config';
import {
    PIT_BOSS_INTERVAL,
    PIT_ENTRY_LEVEL,
    PIT_NAME,
    isPitMiniBossFloor,
    pitEnemyLevel,
    pitMiniBossLevel,
} from '../../shared/config/pit-config';
import { MAX_MOVES } from '../../shared/types/pokemon';
import type { PmdRosterEntry } from '../../core/services/database/database.service';
import { hasPitMoveChoice } from '../dungeon/ui/dialog/pit-moves-dialog/pit-move-sheet';
import { pickedPitMoves, pitCopyOf } from '../dungeon/lib/progression/run-copy';
import { STORY_QUESTS } from '../story/config/story-quests';
import { RESCUE_REWARD_ITEMS, RESCUE_REWARD_RP, rescueJobToMission, rescueRewardItem, rescueRewardRp } from '../dungeon/services/rescue.service';
import { RESCUE_CODE_LENGTH } from '../dungeon/lib/rescue-code/rescue-code';
import { applyCollapseItemLoss } from '../dungeon/scenes/expedition-settlement';
import { minecraftSendBlock } from '../../core/services/transfer/minecraft-transfer.service';
import { isStackable } from '../../shared/lib/items/item-stacking';
import { stacksOnlyInStorage } from '../../shared/lib/items/storage-pools';
import { TOWN_FEATURES } from '../../shared/config/town/town-features';
import { TRAP_DEFS, TrapType } from '../../shared/config/trap-table';
import { PMD_ABILITY_EFFECTS } from '../../shared/lib/pokemon-data/pmd-ability-effects';
import { LAST_IQ_SKILL_ROWS, listedIqSkills } from '../../shared/lib/pokemon-data/pmd-iq';
import { STATUS_META } from '../dungeon/lib/turn-system/status-engine';
import { isMoveImplemented } from '../dungeon/lib/turn-system/move-support';
import { bossRecruitChance, recruitLevelBand } from '../dungeon/lib/progression/recruitment';
import { FAST_FRIEND_RECRUIT_BONUS } from '../dungeon/lib/turn-system/iq-skills';
import { calculateMatchup, defaultInputs } from './damage-calculator/damage-calculator';
import { CONSUMABLE_IDS } from '../colosseum/lib/colosseum-consumables';
import { OFFERED_KIT_TEMPLATES } from '../colosseum/lib/colosseum-kit';
import { hopInBell } from '../colosseum/lib/colosseum-hop-in';
import { FINAL_BOUT, ladderRowFor } from '../colosseum/lib/colosseum-opponents';
import { prizeFor, runCeiling } from '../colosseum/lib/colosseum-army-run';
import { ownSizeLimit } from '../colosseum/lib/colosseum-own';
import { RENOWN_LOOKS, renownGain, renownStep } from '../colosseum/lib/colosseum-renown';
import { RENOWN_LOOK_KEYS } from '../colosseum/ui/colosseum-hud.model';
import { colosseumTurnLimit } from '../colosseum/lib/colosseum-sim';
import { EVENTS_WIKI_SECTION } from '../dungeon/ui/dialog/set-out-dialog/detail/event-panel';
import { PLANTING_GUIDE_WIKI_SECTION } from '../home/ui/dialog/planting-guide-dialog/planting-guide-dialog.component';
import { PLANTING_GUIDE_FURNITURE, plantingTimelapseFrames } from '../home/lib/planting-timelapse';
import { FLOWER_SPECIES_DEFS } from '../../shared/config/flower-genetics';
import { CROPS } from '../../shared/config/crops.config';
import { HOUR_MS, growMsFor, thresholdMs } from '../../shared/lib/garden/garden-growth';

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const cwd = (): string => nodeProcess?.cwd() ?? '';

const section = (id: string): WikiSection => WIKI_SECTIONS.find(s => s.id === id)!;
/** A topic's sentences, the folded ones (`more`) and a diagram's steps included. */
const topicProse = (topic: WikiTopic): string[] => [
    ...(topic.paragraphs ?? []), ...(topic.bullets ?? []), topic.note ?? '', topic.difference ?? '',
    ...(topic.more?.paragraphs ?? []), ...(topic.more?.bullets ?? []),
    ...(topic.diagram?.steps ?? []).flatMap(step => [step.label, step.detail ?? '']),
];
const prose = (id: string): string => [...(section(id).inShort ?? []), ...section(id).topics.flatMap(topicProse)].join(' ');
const allProse = (): string => WIKI_SECTIONS.map(s => `${s.summary} ${prose(s.id)}`).join(' ');
const tablesOf = (s: WikiSection): WikiTable[] =>
    s.topics.flatMap(topic => [topic.table, topic.extraTable, topic.more?.table]).filter((t): t is WikiTable => !!t);

/** Every string the page renders, tables and links included. */
function everyString(): string[] {
    return WIKI_SECTIONS.flatMap(s => [
        s.title, s.summary, ...(s.inShort ?? []), ...s.sources,
        ...s.topics.flatMap(topic => [
            topic.title, ...topicProse(topic),
            ...(topic.links ?? []).map(link => link.label),
            ...(topic.figure ? [topic.figure.caption, topic.figure.journalAction ?? ''] : []),
            topic.diagram?.caption ?? '',
            ...[topic.table, topic.extraTable, topic.more?.table].flatMap(t => t ? [t.caption, ...t.headings, ...t.rows.flat()] : []),
        ]),
    ]);
}

/** A repository path: a slash-separated name ending in a file extension the repo uses. */
const PATH_LIKE = /(?:[\w.-]+\/)+[\w.-]+\.(?:ts|md|json|html|scss|ttf|mjs)\b|\b[A-Z_]+\.md\b/g;

describe('player wiki structure', () => {
    it('keeps every section addressable, every topic filled and every table square', () => {
        const ids = WIKI_SECTIONS.map(s => s.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const s of WIKI_SECTIONS) {
            expect(s.id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
            expect(s.summary.length, s.id).toBeGreaterThan(0);
            expect(s.topics.length, s.id).toBeGreaterThan(0);
            expect(s.sources.length, s.id).toBeGreaterThan(0);
            for (const topic of s.topics) {
                const hasBody = !!(topic.paragraphs?.length || topic.bullets?.length || topic.table
                    || topic.extraTable || topic.keyedBullets?.length || topic.links?.length || topic.note || topic.difference || topic.finder);
                expect(hasBody, `${s.id} / ${topic.title}`).toBe(true);
                for (const table of [topic.table, topic.extraTable]) {
                    if (!table) continue;
                    expect(table.rows.length, table.caption).toBeGreaterThan(0);
                    for (const row of table.rows) {
                        expect(row.length, table.caption).toBe(table.headings.length);
                        for (const cell of row) expect(typeof cell, table.caption).toBe('string');
                    }
                }
            }
        }
    });

    it('keeps the ids other code links to, and drops the questions and controls sections', () => {
        const ids = WIKI_SECTIONS.map(s => s.id);
        // The Journal, the Colosseum HUD, the dungeon, the gate's event panel and the page chrome open these.
        for (const id of ['battle', 'recruitment', 'multiplayer', 'colosseum', 'gaps', 'credits', 'flowers', EVENTS_WIKI_SECTION]) {
            expect(ids, id).toContain(id);
        }
        expect(ids).not.toContain('questions');
        expect(ids).not.toContain('controls');
        // The Journal swaps this topic's text for its translation by title.
        expect(section('multiplayer').topics.map(t => t.title)).toContain('Co-op turns');
    });

    it('points every link at a real section, a shipped file or an https page', () => {
        const ids = new Set(WIKI_SECTIONS.map(s => s.id));
        for (const s of WIKI_SECTIONS) {
            for (const topic of s.topics) {
                const hrefs = (topic.links ?? []).map(link => link.href);
                // The page tracks a topic's links by href.
                expect(new Set(hrefs).size, `${s.id} / ${topic.title}`).toBe(hrefs.length);
                for (const href of hrefs) {
                    if (href.startsWith('/wiki#')) expect(ids.has(href.slice('/wiki#'.length)), href).toBe(true);
                    else if (href.startsWith('/asset-attribution/')) expect(existsSync(join(cwd(), 'public', href)), href).toBe(true);
                    else expect(new URL(href).protocol, href).toBe('https:');
                }
            }
        }
    });

    it('names only files that exist: section sources live under src/app', () => {
        for (const s of WIKI_SECTIONS) {
            for (const source of s.sources) {
                expect(existsSync(join(cwd(), source)), source).toBe(true);
                // Credits cites the attribution records; every other section cites game code.
                if (s.id !== 'credits') expect(source, s.id).toMatch(/^src\/app\//);
            }
        }
        const paths = new Set(everyString().flatMap(text => text.match(PATH_LIKE) ?? []));
        for (const path of paths) {
            expect(existsSync(join(cwd(), path)) || existsSync(join(cwd(), 'src/app', path)), path).toBe(true);
        }
    });

    it('keeps the README to files that exist in this folder', () => {
        const dir = join(cwd(), 'src/app/features/wiki');
        const readme = readFileSync(join(dir, 'README.md'), 'utf-8');
        const quoted = [...readme.matchAll(/`([\w./-]+)`/g)].map(match => match[1])
            .filter(token => /\.(?:ts|html|scss|md)$/.test(token) || token.endsWith('/'));
        expect(quoted.length).toBeGreaterThan(3);
        for (const token of quoted) {
            const found = existsSync(join(dir, token)) || existsSync(join(cwd(), 'src/app', token));
            expect(found, token).toBe(true);
        }
    });
});

describe('what the game has to offer', () => {
    it('opens the page, one line per feature, each linking to its section', () => {
        expect(WIKI_SECTIONS[0].id).toBe('features');
        const linked = new Set(section('features').topics.flatMap(t => (t.links ?? []).map(l => l.href.slice('/wiki#'.length))));
        for (const id of [
            'exploring', 'floors', 'battle', 'moves', 'items', 'traps', 'party', 'recruitment', 'rank',
            'multiplayer', 'trading-rescues', 'home', 'crafting', 'flowers', 'fishing', 'cafe',
            'dojo', 'colosseum', 'pastimes', 'evolution', 'treasure', 'exclusive-items',
        ]) {
            expect(linked.has(id), id).toBe(true);
        }
        for (const topic of section('features').topics) {
            for (const link of topic.links ?? []) expect(link.label.length, link.href).toBeLessThan(110);
        }
    });

    it('carries no controls and no per-dungeon scaling numbers', () => {
        const text = allProse();
        expect(text).not.toMatch(/Page Up|Default controls|Arrow keys|Hold Q|\(pad: /);
        expect(text).not.toMatch(/dungeon #\d|regular floors|level-\d+ copy|Bare 15/);
        for (const s of WIKI_SECTIONS) {
            for (const table of tablesOf(s)) expect(table.caption).not.toMatch(/dungeon registry|main quest/i);
        }
    });
});

describe('battle calculations', () => {
    it('recomputes the worked example from the calculator and the engine', () => {
        const gen = pmdGenerations.get(9);
        const { attacker, defender, move, level } = DAMAGE_EXAMPLE;
        const base = () => calculate(gen,
            new Pokemon(gen, attacker, { level }), new Pokemon(gen, defender, { level }),
            new Move(gen, move), undefined as never).range();
        expect(base()).toEqual([...DAMAGE_EXAMPLE.baseRange]);
        const moveType = gen.moves.get(move)!.type;
        const defending = [...gen.species.get(defender)!.types];
        expect(calcPMDTypeEffectiveness(moveType, defending, gen)).toBe(DAMAGE_EXAMPLE.pmdFactor);
        expect(defending.reduce((f, t) => f * (gen.types.get(moveType)!.effectiveness[t] ?? 1), 1))
            .toBe(DAMAGE_EXAMPLE.mainlineFactor);

        const ctx = { attackerLevel: level, defenderLevel: level };
        const plain = calculatePMDDamage(attacker, defender, move, ctx);
        expect(plain.damage).toEqual([...DAMAGE_EXAMPLE.range]);
        expect(plain.isSTAB).toBe(true);
        // The prose's arithmetic is the engine's: midpoint × PMD ÷ mainline, then 87.5%–112.5%.
        expect(Math.floor(EXAMPLE_ADJUSTED * 0.875)).toBe(DAMAGE_EXAMPLE.range[0]);
        expect(Math.floor(EXAMPLE_ADJUSTED * 1.125)).toBe(DAMAGE_EXAMPLE.range[1]);
        expect(calculatePMDDamage(attacker, defender, move, { ...ctx, isCritical: true }).damage)
            .toEqual([...DAMAGE_EXAMPLE.critRange]);
        const boosted = calculatePMDDamage(attacker, defender, move, {
            ...ctx, attackerStatStages: { ...DEFAULT_PMD_STAT_STAGES, spAtk: DAMAGE_EXAMPLE.boostedStage },
        });
        expect(boosted.damage).toEqual([...DAMAGE_EXAMPLE.boostedRange]);
        expect(Math.floor(EXAMPLE_BOOSTED * 0.875)).toBe(DAMAGE_EXAMPLE.boostedRange[0]);
        expect(Math.floor(EXAMPLE_BOOSTED * 1.125)).toBe(DAMAGE_EXAMPLE.boostedRange[1]);
        const example = section('battle').topics.find(t => t.title === 'A worked example')!;
        expect(example.paragraphs!.join(' ')).toContain(`${DAMAGE_EXAMPLE.range[0]}–${DAMAGE_EXAMPLE.range[1]}`);
    });

    it('documents PMD factors, and that no type is immune to another', () => {
        expect(TYPE_CHART.rows).toHaveLength(18);
        expect(TYPE_CHART.headings).toEqual(['Move type', '×1.4', '×0.7', '×0.5*']);
        const electric = TYPE_CHART.rows.find(row => row[0] === 'Electric')!;
        expect(electric[1]).toContain('Water');
        // Every main-series immunity is ×0.5 (owner 2026-12-10), Ghost into
        // Normal and Electric into Ground included.
        expect(electric[3]).toContain('Ground');
        expect(TYPE_CHART.rows.find(row => row[0] === 'Ground')![3]).toContain('Flying');
        expect(TYPE_CHART.rows.find(row => row[0] === 'Normal')![3]).toContain('Ghost');
        expect(TYPE_CHART.rows.find(row => row[0] === 'Fighting')![3]).toContain('Ghost');
        expect(TYPE_CHART.rows.find(row => row[0] === 'Ghost')![3]).toContain('Normal');
        // If these change in combat, the type-chart note needs review: every
        // former immunity is real half damage.
        expect(calculatePMDDamage('Pikachu', 'Sandshrew', 'Thunder Shock').typeEffectiveness).toBe(0.5);
        expect(calculatePMDDamage('Sandshrew', 'Pidgey', 'Earthquake').damage[0]).toBeGreaterThan(1);
        expect(TYPE_FACTOR_TABLE.rows).toContainEqual(['A weakness and a resistance', '×0.98', '×1']);
    });

    it('says the regular attack hits with its borrowed move’s numbers, contact included (doc 01, row 5)', () => {
        const gen = pmdGenerations.get(9);
        const borrowed = gen.moves.get(REGULAR_ATTACK_MOVE)!;
        expect(REGULAR_ATTACK_MOVE).toBe('Tackle');
        expect([borrowed.basePower, borrowed.category, Boolean(borrowed.flags.contact)]).toEqual([40, 'Physical', true]);
        expect(REGULAR_ATTACK_WORDS).toContain('Tackle’s numbers: power 40, physical, and it makes contact');
        const topic = section('battle').topics.find(t => t.title === 'STAB and the regular attack')!;
        expect(topic.paragraphs).toContain(REGULAR_ATTACK_WORDS);
        // The Fluffy example is real: Wooloo (Fluffy) takes about half of what a
        // Lv 1 foe of its build would without it.
        const wooloo = new Pokemon(gen, 'Wooloo', { level: 1 });
        const withoutFluffy = new Pokemon(gen, 'Wooloo', { level: 1, ability: 'Run Away' as never });
        const hit = (defender: Pokemon) => calculate(gen, new Pokemon(gen, 'Charmander', { level: 5 }), defender,
            new Move(gen, REGULAR_ATTACK_MOVE), undefined as never).range()[1];
        expect(wooloo.ability).toBe('Fluffy');
        expect(hit(wooloo)).toBeLessThanOrEqual(Math.ceil(hit(withoutFluffy) / 2));
    });

    it('says what taking the middle of 85-100% costs, from a real Tiny Woods hit (doc 01, row 10)', () => {
        const gen = pmdGenerations.get(9);
        const { attacker, attackerLevel, defender, defenderLevel, range } = MIDDLE_EXAMPLE;
        expect(DUNGEON_SPAWN_TABLES['tiny-woods'].some(row => row.species === defender)).toBe(true);
        expect(calculate(gen,
            new Pokemon(gen, attacker, { level: attackerLevel }), new Pokemon(gen, defender, { level: defenderLevel }),
            new Move(gen, REGULAR_ATTACK_MOVE), undefined as never).range()).toEqual([...range]);
        expect(MIDDLE_COST_ON_PAPER).toBeCloseTo(0.075, 10);
        expect(Math.round(MIDDLE_COST_EXAMPLE * 100)).toBe(14);
        expect(MIDDLE_COST_WORDS).toContain('7.5% under the top');
        expect(MIDDLE_COST_WORDS).toContain('Fomantis in Tiny Woods is 5–7 there, so the middle is 6, about 14% under the 7');
        const steps = section('battle').topics.find(t => t.title === 'The damage formula, step by step')!;
        expect(steps.more?.bullets).toContain(MIDDLE_COST_WORDS);
    });

    it('quotes the tuning numbers the engine uses', () => {
        const text = prose('battle');
        expect(text).toContain(ENEMY_DAMAGE_SCALAR_WORDS);
        // Every row of the engine's table, its scalar AND its level bound, is
        // on the page: a retune that the wiki's words do not follow fails here.
        const rows = BALANCE.enemyDamageScalarByLevel;
        rows.forEach((row, i) =>
            expect(ENEMY_DAMAGE_SCALAR_WORDS).toContain(
                Number.isFinite(row.maxLevel)
                    ? `×${row.scalar} up to level ${row.maxLevel}`
                    : `×${row.scalar} from level ${rows[i - 1]!.maxLevel + 1}`,
            ),
        );
        expect(text).toContain(BURN_WORDS);
        expect(BURN_WORDS).toContain(`${Math.round(BALANCE.burnDamageScalar * 256)}/256`);
        expect(BURN_WORDS).toContain('physical or special');
        expect(BURN_WORDS).toContain('unless it has Guts');
        expect(text).toContain(`The chance is ${Math.round(BALANCE.critRate * 1000) / 10}%`);
        expect(text).toContain(`The Super Luck ability adds ${Math.round(BALANCE.abilities.superLuckCritBonus * 100)} points`);
        expect(STAT_STAGES.rows).toHaveLength(21);
        // Stage, Attack and Sp. Atk (EoS's offensive table), Defense and
        // Sp. Def (its mirror), accuracy and evasion (the hit-chance table).
        expect(STAT_STAGES.rows[10]).toEqual(['0', '×1', '×1', '×1']);
        expect(STAT_STAGES.rows[12]).toEqual(['+2', '×1.3', '×1.43', '×1.25']);
        expect(STAT_STAGES.rows[20]).toEqual(['+10', '×1.85', '×2', '×2.25']);
        expect(STAT_STAGES.rows[0]).toEqual(['-10', '×0.5', '×0.54', '×0.25']);
        expect(text).toContain('the most stages can do to one hit is ×3.41');
        // The damage auras (#6486, part 20), each number off BALANCE.
        const tuning = BALANCE.abilities;
        expect(text).toContain(`Battery and Power Spot multiply a teammate’s hit by ${tuning.batterySpecialScalar} and ${tuning.powerSpotScalar}`);
        expect(text).toContain(`Friend Guard a hit on a teammate by ${tuning.friendGuardScalar}`);
        expect(text).toContain(`by ${tuning.typeAuraScalar}, or by ${tuning.auraBreakScalar} with Aura Break in reach`);
        expect(text).toContain(`×${tuning.ruinStatScalar} on a Pokémon without that ability`);
        expect(text).toContain(`within ${tuning.fieldAuraRadius} tiles of the holder`);
    });
});

/** The abilities that change a stat when hit (#6486, part 8). */
const HIT_STAT_ABILITIES = [
    'Weak Armor', 'Stamina', 'Wind Rider', 'Rattled', 'Thermal Exchange', 'Water Compaction',
    'Cotton Down', 'Gooey', 'Justified', 'Steam Engine', 'Anger Shell', 'Berserk',
];

/** The afflictions the holder spreads (#6486, part 11). */
const AFFLICTING_ABILITIES = ['Poison Touch', 'Toxic Chain', 'Poison Puppeteer', 'Corrosion', 'Cursed Body', 'Toxic Debris'];

/** The answers to a stat change (#6486, part 12). */
const STAT_ANSWER_ABILITIES = ['Defiant', 'Competitive', 'Opportunist', 'Full Metal Body', 'Guard Dog'];

/** Finding and taking items (#6486, part 13). */
const ITEM_ABILITIES = ['Honey Gather', 'Ball Fetch', 'Magician', 'Pickpocket'];

/** Move type, weight and an extra hit (#6486, part 14). */
const TYPE_WEIGHT_ABILITIES = ['Refrigerate', 'Aerilate', 'Pixilate', 'Parental Bond', 'Heavy Metal', 'Light Metal', 'Stakeout'];

/** The highest stat, in sun or on Electric Terrain (#6486, part 15). */
const HIGHEST_STAT_ABILITIES = ['Protosynthesis', 'Quark Drive'];

/** Damage auras and the damage-only rows (#6486, part 20). */
const DAMAGE_AURA_ABILITIES = [
    'Battery', 'Power Spot', 'Friend Guard', 'Dark Aura', 'Fairy Aura', 'Aura Break', 'Beads of Ruin', 'Sword of Ruin',
    'Tablets of Ruin', 'Vessel of Ruin', 'Prism Armor', 'Shadow Shield', 'Teravolt', 'Turboblaze',
];

/** Terrain and weather setters (#6486, part 16). */
const FIELD_SETTER_ABILITIES = [
    'Sand Spit', 'Seed Sower', 'Electric Surge', 'Grassy Surge', 'Misty Surge', 'Psychic Surge',
    'Hadron Engine', 'Orichalcum Pulse', 'Delta Stream',
];

/** Charge, copying and partners (#6486, part 21); RKS System is a declined row. */
const CHARGE_DANCE_ABILITIES = ['Wind Power', 'Electromorphosis', 'Dancer', 'Commander', 'RKS System'];

/** Formes that change mid-floor (#6486, part 18). */
const FORME_ABILITIES = ['Schooling', 'Shields Down', 'Hunger Switch', 'Zero to Hero', 'Stance Change', 'Tera Shift'];

/** One-hit shields and disguises (#6486, part 19). */
const SHIELD_ABILITIES = ['Illusion', 'Disguise', 'Ice Face', 'Gulp Missile'];

/** Ability swaps (#6486, part 17). */
const SWAP_ABILITIES = ['Mummy', 'Lingering Aroma', 'Wandering Spirit', 'Receiver', 'Trace'];

/** The travel-speed and floor-entry abilities (#6486, part 10). */
const FLOOR_ENTRY_ABILITIES = ['Quick Feet', 'Slow Start', 'Supersweet Syrup', 'Intrepid Sword', 'Dauntless Shield'];

/** The abilities that answer a faint (#6486, part 9). */
const KNOCKOUT_ABILITIES = [
    'Moxie', 'Beast Boost', 'Chilling Neigh', 'Grim Neigh', 'Soul-Heart', 'Supreme Overlord', 'Innards Out',
];

describe('player wiki derived tables', () => {
    it('describes exactly the traps the trap table can lay', () => {
        expect(Object.keys(WIKI_CURATED.trapEffects).sort()).toEqual(TRAP_DEFS.map(def => def.type).sort());
        expect(TRAP_TABLE_WIKI.rows).toHaveLength(TRAP_DEFS.length);
        for (const row of TRAP_TABLE_WIKI.rows) expect(row[3], row[0]).not.toMatch(/\d/);
    });

    it('partitions every status across the Wonder Tile rule', () => {
        const cured = WONDER_TILE_TABLE.rows[0][1].split(', ').filter(Boolean);
        const kept = WONDER_TILE_TABLE.rows[1][1].split(', ').filter(Boolean);
        expect([...cured, ...kept].sort()).toEqual(Object.values(STATUS_META).map(meta => meta.label).sort());
    });

    it('lists every status the engine models, and none it does not', () => {
        expect(STATUS_TABLE.rows).toHaveLength(Object.keys(STATUS_META).length);
        // Wide Open (Glaive Rush) lasts until its holder's next turn, the
        // clock only bounding it, and a boss keeps the whole bound.
        expect(STATUS_TABLE.rows.find(row => row[0] === 'Wide Open')?.slice(2)).toEqual([
            `Until its next turn, ${BALANCE.wideOpenTurns} turns at most`, 'None', 'Full length',
        ]);
        const labels = new Set(Object.values(STATUS_META).map(meta => meta.label));
        for (const missing of WIKI_CURATED.unmodelledStatuses) {
            expect(labels.has(missing), `${missing} now exists: update the wiki`).toBe(false);
        }
    });

    it('splits moves with the engine’s own check and explains every withheld one', () => {
        expect(MOVE_SUPPORT.total).toBeGreaterThan(800);
        for (const reason of MOVE_SUPPORT.blocked.keys()) expect(WIKI_CURATED.blockedReasonOrder).toContain(reason);
        const listed = BLOCKED_MOVES.rows.flatMap(row => row[2].split(', '));
        expect(listed).toHaveLength(MOVE_SUPPORT.total - MOVE_SUPPORT.implemented);
        expect(new Set(listed).size).toBe(listed.length);
        for (const name of listed) expect(isMoveImplemented(name), name).toBe(false);
        for (const row of BLOCKED_MOVES.rows) expect(Number(row[1]), row[0]).toBe(row[2].split(', ').length);
    });

    it('keeps every word whole in the Moves section\'s tables, so a heading never breaks letter by letter', () => {
        const tables = section('moves').topics.flatMap(topic => topic.table ?? []);
        expect(tables).toEqual([BLOCKED_MOVES, MOVE_RANK_TABLE]);
        for (const table of tables) expect(table.wholeWords, table.caption).toBe(true);
    });

    it('links the withheld moves and every ability to the public page of what is still open (#7235)', () => {
        const topic = (id: string, title: string) => section(id).topics.find(t => t.title === title)!;
        for (const [id, title] of [['moves', 'Withheld moves'], ['abilities', 'Every ability']]) {
            expect(topic(id, title).links, `${id} / ${title}`).toContainEqual({ label: 'Moves and abilities still open', href: OPEN_MOVES_URL });
        }
        expect(OPEN_MOVES_URL).toBe('https://pmd-online.com/wiki/open-moves/');
    });

    it('links the Moves section, and no other, to the public page of each of the 18 types (doc 101 §8, ticket 2)', () => {
        expect(WIKI_SECTIONS.filter(s => s.keyedLinks).map(s => s.id)).toEqual(['moves']);
        expect(section('moves').keyedLinks).toBe(MOVE_TYPE_LINKS);
        expect(resolveWikiText(MOVE_TYPE_LINKS.title, enInstant)).toBe('Moves by type');
        // English names the page as its address does.
        expect(MOVE_TYPE_LINKS.links.map(link => link.href)).toEqual(MOVE_TYPE_LINKS.links.map(link =>
            `https://pmd-online.com/wiki/moves/${resolveWikiText(link.label, enInstant).toLowerCase()}/`));
        expect(new Set(MOVE_TYPE_LINKS.links.map(link => link.href)).size).toBe(18);
    });

    it('gives the move ranks table one row per rank, every cell read from BALANCE.moveRanks (doc 87 §7)', () => {
        const { thresholds, powerPercent, accuracyBonus, ppBonus } = BALANCE.moveRanks;
        expect(MOVE_RANK_TABLE.rows).toEqual(
            thresholds.map((points, i) => [
                String(i + 1),
                String(points),
                powerPercent[i] ? `+${powerPercent[i]}%` : 'Base',
                accuracyBonus[i] ? `+${accuracyBonus[i]}` : 'Base',
                ppBonus[i] ? `+${ppBonus[i]}` : 'Base',
            ]),
        );
        // The doc's approved table, rank 5's row (doc 87 §3).
        expect(MOVE_RANK_TABLE.rows.at(-1)).toEqual(['5', '250', '+10%', '+4', '+2']);
        const topic = WIKI_SECTIONS.find(section => section.id === 'moves')!.topics.find(t => t.title === 'Move ranks')!;
        expect(topic.table).toBe(MOVE_RANK_TABLE);
        const text = topic.paragraphs!.join(' ');
        expect(text).toContain(`never above ${BALANCE.moveRanks.accuracyCeiling}`);
        expect(text).toContain(`up to ${BALANCE.moveRanks.maxPointsPerMovePerFloor} points per move on one floor`);
        expect(text).toContain('Doesn’t rank');
    });

    it('marks an ability handled elsewhere only while its battle mechanic is none', () => {
        // The two only a Primal has wait for its orb to drop (doc 109).
        const waiting = [
            ...(BALANCE.formeItems.dropsEnabled ? [] : ['Desolate Land', 'Primordial Sea']),
            // And Zygarde's for its switch (doc 114).
            ...(BALANCE.zygardeComplete.enabled ? [] : ['Power Construct']),
        ];
        expect(ABILITY_TABLE.rows.map(row => row[0])).toEqual(
            Object.keys(PMD_ABILITY_EFFECTS).filter(name => !waiting.includes(name)).sort((a, b) => a.localeCompare(b)));
        for (const name of Object.keys(WIKI_CURATED.abilityHandledElsewhere)) {
            expect(PMD_ABILITY_EFFECTS[name]?.mechanic.kind, name).toBe('none');
        }
        const inert = Object.values(PMD_ABILITY_EFFECTS).filter(
            e => e.mechanic.kind === 'none' && !WIKI_CURATED.abilityHandledElsewhere[e.name]);
        expect(ABILITY_COUNTS.inert).toBe(inert.length);
        expect(ABILITY_TABLE.rows.filter(row => row[1] === 'No effect yet')).toHaveLength(inert.length);
        const sentence = abilityGapSentence();
        expect(sentence).not.toMatch(/\b0 /);
        expect(sentence).toContain(String(ABILITY_COUNTS.declined));
    });

    it('says Static, Poison Point, Flame Body, Rough Skin and Iron Barbs answer a physical hit only (owner 2026-12-21, #7240)', () => {
        for (const name of ['Static', 'Poison Point', 'Flame Body', 'Rough Skin', 'Iron Barbs']) {
            const row = ABILITY_TABLE.rows.find(r => r[0] === name);
            expect(row, name).toBeDefined();
            expect(row![2], name).toMatch(/\bphysical hit\b/);
            expect(row![2], name).toContain('A special move never sets it off');
        }
    });

    it('lists every ability a Pokémon or a Mega has that the table does not describe, with who has it', () => {
        const dex = pmdGenerations.get(9);
        const held = new Set<string>();
        // Both of a Pokémon's abilities: it has them at once (Explorers of Sky).
        for (const species of dex.species) {
            if (!species.forme && species.num > 0) for (const name of eosAbilities(species.name)) held.add(name);
        }
        for (const mega of megaFormes()) held.add(mega.ability);
        const missing = [...held].filter(name => !PMD_ABILITY_EFFECTS[name]).sort((a, b) => a.localeCompare(b));
        expect(ABILITY_UNBUILT.rows.map(row => row[0])).toEqual(missing);
        expect(ABILITY_COUNTS.unbuilt).toBe(missing.length);
        // 31 after #6486 parts 18 and 21; parts 16, 17, 19 and 20 built the
        // rest, so the list is empty and the page has no table to show.
        expect(missing).toEqual([]);
        expect(section('abilities').topics.map(t => t.title)).not.toContain('Abilities not implemented yet');
        for (const [name, holders, effect] of ABILITY_UNBUILT.rows) {
            expect(holders, name).not.toBe('');
            // The words the game itself falls back to for this ability.
            expect(effect, name).toBe(dex.abilities.get(name)!.shortDesc);
            expect(effect.length, name).toBeGreaterThan(10);
        }
        const row = (name: string) => ABILITY_UNBUILT.rows.find(r => r[0] === name)!;
        // Holders in dex order. (A Mega went by the name the game gives it,
        // Mega Rayquaza, until Delta Stream was built; no Mega's ability is
        // left on the list.)
        // Missing from the page before: a player meets these in dungeons.
        // (Illusion and Mummy, the two most common, are built since: #6486 parts 19 and 17.)
        // Built since (#6486), so off the list: each was the most common in its turn.
        for (const name of ['Leaf Guard', 'Infiltrator', 'Healer']) expect(row(name), name).toBeUndefined();
        // And the team abilities built with Healer: a veil, Telepathy, Victory Star, Hospitality.
        for (const name of ['Flower Veil', 'Sweet Veil', 'Aroma Veil', 'Telepathy', 'Victory Star', 'Hospitality']) {
            expect(row(name), name).toBeUndefined();
        }
        // And the held-item and berry abilities, Klutz first (#6486, part 4).
        for (const name of ['Klutz', 'Unnerve', 'Cheek Pouch', 'Ripen', 'Cud Chew']) {
            expect(row(name), name).toBeUndefined();
        }
        // And the priority abilities, Prankster first (#6486, part 5), with
        // the three whose damage half alone worked before.
        for (const name of ['Prankster', 'Triage', 'Stall', 'Mycelium Might', 'Armor Tail', 'Dazzling', 'Queenly Majesty']) {
            expect(row(name), name).toBeUndefined();
        }
        // And the abilities that act as their holder leaves the fight (#6486, part 7).
        for (const name of ['Regenerator', 'Emergency Exit', 'Wimp Out']) expect(row(name), name).toBeUndefined();
        // And the stat changes when hit (#6486, part 8), Weak Armor and Rattled first.
        for (const name of HIT_STAT_ABILITIES) expect(row(name), name).toBeUndefined();
        // And the knockout abilities (#6486, part 9), Moxie first: the most
        // common ability left that did nothing, which this page listed here.
        for (const name of KNOCKOUT_ABILITIES) expect(row(name), name).toBeUndefined();
        // And the travel-speed and floor-entry abilities (#6486, part 10),
        // Quick Feet first: the most common ability left that did nothing.
        for (const name of FLOOR_ENTRY_ABILITIES) expect(row(name), name).toBeUndefined();
        // And the afflictions the holder spreads (#6486, part 11), Poison
        // Touch first: the most common ability left that did nothing.
        for (const name of AFFLICTING_ABILITIES) expect(row(name), name).toBeUndefined();
        // And the answers to a stat change (#6486, part 12), Defiant first:
        // the most common ability left that did nothing.
        for (const name of STAT_ANSWER_ABILITIES) expect(row(name), name).toBeUndefined();
        // And finding and taking items (#6486, part 13), Honey Gather first:
        // the most common ability left that did nothing, and the last one
        // Explorers of Sky has.
        for (const name of ITEM_ABILITIES) expect(row(name), name).toBeUndefined();
        // And move type, weight and an extra hit (#6486, part 14): Refrigerate,
        // Aerilate, Pixilate and Parental Bond, whose damage half alone
        // worked (Mega Pinsir's and Mega Kangaskhan's rows were here), and
        // Duraludon's two, which it had nothing else of.
        for (const name of TYPE_WEIGHT_ABILITIES) expect(row(name), name).toBeUndefined();
        // And the highest stat, in sun or on Electric Terrain (#6486, part
        // 15): Protosynthesis, the most common ability left that did nothing
        // (Great Tusk, Scream Tail and Brute Bonnet led its row here), and
        // Quark Drive, which the Iron Pokémon had nothing else of.
        for (const name of HIGHEST_STAT_ABILITIES) expect(row(name), name).toBeUndefined();
        // And the damage auras (#6486, part 20): Battery, Power Spot and
        // Friend Guard did nothing, and Charjabug's and Stonjourner's had
        // nothing else; the auras, the Ruins, Prism Armor and Shadow Shield
        // had only their damage half, the legendaries' one ability each.
        for (const name of DAMAGE_AURA_ABILITIES) expect(row(name), name).toBeUndefined();
        // And the terrain and weather setters (#6486, part 16): Sand Spit,
        // the most common ability left that did nothing, the four Surges,
        // Hadron Engine and Delta Stream (Mega Rayquaza's row was here), and
        // Seed Sower and Orichalcum Pulse, whose damage half alone worked.
        for (const name of FIELD_SETTER_ABILITIES) expect(row(name), name).toBeUndefined();
        // And the formes that change mid-floor (#6486, part 18): Wishiwashi,
        // Minior, Morpeko, Palafin, Aegislash and Terapagos had nothing else.
        for (const name of FORME_ABILITIES) expect(row(name), name).toBeUndefined();
        // And the ability swaps (#6486, part 17): Yamask, Cofagrigus,
        // Passimian and Runerigus had nothing else, and Trace was declined.
        for (const name of SWAP_ABILITIES) expect(row(name), name).toBeUndefined();
        // And charge, copying and partners (#6486, part 21): Oricorio had
        // nothing else, and Silvally's RKS System is declined with a reason.
        for (const name of CHARGE_DANCE_ABILITIES) expect(row(name), name).toBeUndefined();
        // And the one-hit shields and disguises (#6486, part 19): Illusion,
        // the most common ability left that did nothing (Zorua and Zoroark
        // were the first row here), and the three of Mimikyu, Eiscue and
        // Cramorant, which had nothing else.
        for (const name of SHIELD_ABILITIES) expect(row(name), name).toBeUndefined();
        // Nothing left to list, so the gaps page says nothing of abilities.
        expect(prose('gaps')).not.toContain('abilities that Pokémon have are not implemented yet');
        // A second ability counts too: the page used to read only the first,
        // which is how it left out a Deerling's Sap Sipper, a Sandile's Moxie,
        // a Granbull's Quick Feet, behind its Intimidate, a Seismitoad's
        // Poison Touch, behind its Swift Swim, a Gothita's Competitive,
        // behind its Frisk, and a Duraludon's Heavy Metal, behind its Light
        // Metal. All are built since, and no Pokémon is left whose second
        // ability is unbuilt (#6486, part 14), so `missing` above, built from
        // both slots, is what holds the rule.
    });

    it('names the Explorers of Sky abilities that are not implemented yet, plainly', () => {
        const eos = new Set<string>([...pmdGenerations.get(4).abilities].map(a => a.name));
        const unbuiltEos = ABILITY_UNBUILT.rows.map(row => row[0]).filter(name => eos.has(name));
        expect(ABILITY_UNBUILT_EOS).toEqual(unbuiltEos);
        // Honey Gather was the last (#6486, part 13), and the page says so
        // rather than listing nobody.
        expect(unbuiltEos).toEqual([]);
        // Since #6486 built the last of them (part 19), no ability is left
        // to list, and the page drops the topic rather than print an empty
        // table under "0 more abilities".
        const text = prose('abilities');
        expect(text).not.toContain('not implemented yet');
        expect(text).not.toContain('0 of them are in Explorers of Sky');
        // Every Explorers of Sky ability a Pokémon has is either in the table
        // or named here as not implemented: none is left out.
        const held = new Set<string>();
        for (const species of pmdGenerations.get(9).species) {
            if (!species.forme && species.num > 0) for (const name of eosAbilities(species.name)) held.add(name);
        }
        for (const name of eos) {
            if (!held.has(name)) continue;
            expect(!!PMD_ABILITY_EFFECTS[name] || unbuiltEos.includes(name), name).toBe(true);
        }
    });

    it('keeps Shadow Shield, the example the page once gave of an unbuilt ability, true to its row (#6486, part 20)', () => {
        const hit = (attacker: string, defender: string, move: string, context: Partial<PMDDamageContext>) =>
            calculatePMDDamage(attacker, defender, move, { attackerLevel: 50, defenderLevel: 50, ...context }).damage[1];
        // A row of its own now: the damage roll's, as its line says.
        expect(PMD_ABILITY_EFFECTS['Shadow Shield']?.mechanic.kind).toBe('smogonDamage');
        expect(PMD_ABILITY_EFFECTS['Shadow Shield']?.description).toContain('While its HP is full, a hit on it deals half its damage');
        const full = { defenderHpFraction: 1 };
        expect(hit('Rattata', 'Lunala', 'Tackle', { ...full, defenderAbility: 'Shadow Shield' }))
            .toBeLessThan(hit('Rattata', 'Lunala', 'Tackle', { ...full, defenderAbility: 'Telepathy' }));
        // Off the unbuilt list, and no longer named as one of them.
        expect(ABILITY_UNBUILT.rows.find(row => row[0] === 'Shadow Shield')).toBeUndefined();
        expect(prose('abilities')).not.toContain('Shadow Shield');
        // Since #6486 part 16 built Seed Sower and Orichalcum Pulse, no
        // unbuilt ability has a damage half left (the audit's "Damage half
        // only" count is 0, `scripts/audit-ability-coverage.spec.ts`), and
        // since part 19 no unbuilt ability is left at all, so the topic that
        // said so is gone with its empty table.
        expect(prose('abilities')).not.toContain('None of them changes how hard a hit lands either');
    });

    it('prints a reason for every ability that does nothing on purpose', () => {
        const declined = Object.values(PMD_ABILITY_EFFECTS).filter(e => e.mechanic.kind === 'declined');
        expect(ABILITY_DECLINED.rows).toHaveLength(declined.length);
        for (const [name, reason] of ABILITY_DECLINED.rows) expect(reason.length, name).toBeGreaterThan(30);
        expect(ABILITY_TABLE.rows.filter(row => row[1] === 'Does nothing, on purpose')).toHaveLength(declined.length);
    });

    it('names only real IQ skills on the curated lists, each on one list', () => {
        expect(IQ_TABLE.rows).toHaveLength(listedIqSkills().length);
        const known = new Set(listedIqSkills().map(skill => skill.name));
        const lists = [WIKI_CURATED.iqSkillsInert, WIKI_CURATED.iqSkillsAlreadyCovered, WIKI_CURATED.iqSkillsAdapted,
            WIKI_CURATED.iqSkillsStatOnly].map(list => Object.keys(list));
        const all = lists.flat();
        for (const name of all) expect(known.has(name), name).toBe(true);
        expect(new Set(all).size).toBe(all.length);
        expect(IQ_COUNTS.inert).toBe(lists[0].length);
        for (const name of lists[2]) {
            expect(IQ_TABLE.rows.find(r => r[0] === name)![4]).toBe(WIKI_CURATED.iqSkillsAdapted[name]);
        }
        const sentence = iqGapSentence();
        expect(sentence).toContain(String(IQ_COUNTS.total));
        expect(sentence).not.toMatch(/\b0 of them/);
    });

    it('names a last IQ skill (doc 112) only while their switch is on', () => {
        const named = LAST_IQ_SKILL_ROWS.filter(({ name }) => JSON.stringify(WIKI_SECTIONS).includes(name));
        expect(named).toHaveLength(BALANCE.lastIqSkills.enabled ? LAST_IQ_SKILL_ROWS.length : 0);
        expect(strongerSpeciesParagraphs(false)).toEqual([]);
        for (const { name } of LAST_IQ_SKILL_ROWS) expect(strongerSpeciesParagraphs(true).join()).toContain(name);
    });

    it('groups the recruit level bonus from recruitLevelBand itself', () => {
        let covered = 0;
        for (const [range, bonus] of RECRUIT_LEVEL_TABLE.rows) {
            const [from, to] = range.split('–').map(Number);
            covered += to - from + 1;
            for (let level = from; level <= to; level++) {
                expect(`+${Math.round(recruitLevelBand(level) * 1000) / 10} points`, String(level)).toBe(bonus);
            }
        }
        expect(covered).toBe(100);
    });

    it('builds the item catalogue from the registry and covers everything but furniture, retired items, the Egg and exclusive items', () => {
        // The lookalikes have a table of their own (doc 06 §3.12), and are in
        // no category table: there their row would tell their disguise.
        const catalogue = [FOOD_TABLE, SEED_ORB_TABLE, HELD_TABLE, STONE_TABLE, THROWABLE_TM_TABLE,
            KEY_BOX_TABLE, MATERIAL_TABLE, TOOL_TABLE, LOOKALIKE_TABLE];
        const listed = catalogue.flatMap(table => table.rows.map(row => row[0]));
        const names = new Set(Object.values(ITEM_REGISTRY).map(item => item.name));
        for (const name of listed) expect(names.has(name), name).toBe(true);
        expect(new Set(listed).size).toBe(listed.length);
        expect(listed).toHaveLength(
            // The Egg gets its own Eggs entry with the hatch (doc 91 §9, EG-6),
            // not a row in an item table. Exclusive items have a section of their
            // own, `exclusive-items` (`wiki-exclusive.content.ts`), which
            // lists them by type and by line of Pokémon. The items that give
            // a form have theirs too, once they drop (`formeItemTopics`), and
            // so has the Mirror Ribbon (`genderItemTopics`).
            Object.values(ITEM_REGISTRY).filter(i => !['furniture', 'egg', 'exclusive'].includes(i.category) && !i.retired && !i.formeFor && !i.genderItem).length,
        );
        // Heat Wave's disc was the first retired item, and is sold again.
        expect(listed).toContain('TM Heat Wave');
        for (const table of catalogue) for (const row of table.rows) expect(row[1].length, row[0]).toBeGreaterThan(5);
        expect(KEY_BOX_TABLE.rows.map(row => row[0])).toContain('Link Box');
        expect(TOOL_TABLE.rows.map(row => row[0])).toContain('Watering Can');
        // The Plain Seed is a real seed, not a lookalike.
        expect(SEED_ORB_TABLE.rows.map(row => row[0])).toContain('Plain Seed');
    });

    it('tells each lookalike’s truth in one table, and in no category table (doc 06 §3.12)', () => {
        const lookalikes = Object.values(ITEM_REGISTRY).filter(item => item.lookalike);
        expect(LOOKALIKE_TABLE.headings).toEqual(['Item', 'Looks like', 'What it really does', 'Where found', 'Sells for', 'Per bag slot']);
        expect(LOOKALIKE_TABLE.rows.map(row => row[0])).toEqual(lookalikes.map(item => item.name).sort((a, b) => a.localeCompare(b)));
        for (const item of lookalikes) {
            const row = LOOKALIKE_TABLE.rows.find(r => r[0] === item.name)!;
            expect(row[2], item.id).toBe(item.lookalike!.truth);
            expect(row[3], item.id).not.toBe('Nowhere yet.');
            expect(row[4], item.id).toBe(`${item.sellPrice} Poké`);
        }
        // Where found (#6643): each lookalike's namesake floors, by name, in
        // registry order, and the Y-Ray Specs' deep stalls.
        const found = (name: string) => LOOKALIKE_TABLE.rows.find(r => r[0] === name)![3];
        expect(found('Gaggle Specs')).toBe('On the floors of Sky Peak Summit, Sky Peak Pass and Sky Peak 7th Pass.');
        expect(found('Via Seed')).toBe('On the floors of World Abyss, Steam Cave and Mt. Travail.');
        expect(found('Y-Ray Specs')).toBe('Sold at Kecleon’s dungeon stalls from dungeon level 70, never in town.');
        expect(LOOKALIKE_TABLE.rows.find(r => r[0] === 'Oren Berry')![1]).toBe('Oran Berry');
        expect(LOOKALIKE_TABLE.rows.find(r => r[0] === 'Gaggle Specs')![1]).toBe('Goggle Specs');
        const categoryRows = [FOOD_TABLE, SEED_ORB_TABLE, HELD_TABLE, STONE_TABLE, THROWABLE_TM_TABLE,
            KEY_BOX_TABLE, MATERIAL_TABLE, TOOL_TABLE].flatMap(table => table.rows.map(row => row[0]));
        for (const item of lookalikes) expect(categoryRows, item.id).not.toContain(item.name);
        const topic = section('items').topics.find(t => t.title === 'Lookalike items')!;
        expect(topic.table).toBe(LOOKALIKE_TABLE);
    });

    it('says "Tradable at the Trade Post" only of what the Post will list', () => {
        const rows = [HELD_TABLE, STONE_TABLE, FOOD_TABLE, SEED_ORB_TABLE, THROWABLE_TM_TABLE, KEY_BOX_TABLE]
            .flatMap(table => table.rows);
        // No table lists an exclusive item, and Chansey's Lucky Charm shares the
        // garden charm's name (`exclusiveItemId`), so they are not looked up.
        const byName = new Map(Object.values(ITEM_REGISTRY).filter(item => item.category !== 'exclusive').map(item => [item.name, item.id]));
        for (const [name, line] of rows) {
            expect(line.includes('Tradable at the Trade Post'), name).toBe(isVaultEligible(byName.get(name)!));
        }
    });

    it('says "Does not stack" of exactly the items the bag and storage count one per copy, and of a vitamin where it stacks', () => {
        const rows = [FOOD_TABLE, SEED_ORB_TABLE, HELD_TABLE, STONE_TABLE, THROWABLE_TM_TABLE,
            KEY_BOX_TABLE, MATERIAL_TABLE, TOOL_TABLE].flatMap(table => table.rows);
        // No table lists an exclusive item, and Chansey's Lucky Charm shares the
        // garden charm's name (`exclusiveItemId`), so they are not looked up.
        const byName = new Map(Object.values(ITEM_REGISTRY).filter(item => item.category !== 'exclusive').map(item => [item.name, item.id]));
        for (const [name, line] of rows) {
            const id = byName.get(name)!;
            expect(line.includes('Does not stack.'), name).toBe(!isStackable(id) && !stacksOnlyInStorage(id));
            expect(line.includes('Stacks only in storage, up to 99.'), name).toBe(stacksOnlyInStorage(id));
        }
        const lineOf = (name: string) => rows.find(([n]) => n === name)![1];
        expect(lineOf('Power Band')).toContain('Does not stack.');
        expect(lineOf('Iron')).toContain('Stacks only in storage, up to 99.');
        expect(lineOf('Apple')).not.toContain('Does not stack.');
    });

    describe('with bag limits on (doc 104 §8)', () => {
        useBagLimits(true);

        it('the item tables show how many one slot holds, 1 for what does not stack', () => {
            const table = itemTable('Seeds and orbs', i => i.category === 'seed' || i.category === 'orb');
            expect(table.headings).toEqual(['Item', 'What it does', 'Per bag slot']);
            const limits = new Map(table.rows.map(row => [row[0], row[2]]));
            expect([limits.get('Reviver Seed'), limits.get('Escape Orb'), limits.get('Cleanse Orb')]).toEqual(['10', '3', '1']);
            expect(table).toEqual(SEED_ORB_TABLE);
            expect(itemTable('Held items', i => i.category === 'held').headings).toEqual(['Item', 'What it does']);
        });

        it("a lookalike's limit is its original's", () => {
            const { headings, rows } = lookalikeTable();
            const limit = headings.indexOf('Per bag slot');
            expect(rows.find(row => row[0] === 'Reviser Seed')![limit]).toBe('10');
            expect(rows.find(row => row[0] === 'Oren Berry')![limit]).toBe(String(bagLimitFor('oran_berry')));
            expect(rows.find(row => row[0] === 'Gaggle Specs')![limit]).toBe('1');
        });

        it("says how often the Pit restocks, never which floor, and that a resumed run leaves the town bag (doc 104 §6)", () => {
            const [restock, resume] = pitRestockBullets();
            const every = String(BALANCE.pitRest.restockEveryFloors);
            expect(restock).toContain(`one restock in every ${every} floors`);
            expect(restock.match(/\d+/g)).toEqual([every, every]);
            expect(restock).toContain('fill each item back up to one stack from their own storage');
            expect(resume).toContain('does not bring in what is in your town bag');
        });

        it('says a slot fills to the item\'s own limit, and no longer to 99', () => {
            expect(bagSlotSentence()).toBe('A stackable item fills a slot up to its own limit, and the next copy opens a new slot. The item tables show each limit.');
        });

        it('says one stack of each item goes in, and that all of it stays in the bag coming home', () => {
            expect(setOutStackBullets()).toEqual([
                'Setting out, you take at most one stack of each stackable item. The rest goes to storage, and a message lists it. Items you find can fill more stacks while a slot is free, and all of them stay in your bag when you come home.',
            ]);
        });

        it('no longer says storage counts the way the bag does', () => {
            expect(storageStackSentence()).toBe('In storage a stack of up to 99 takes one space');
        });
    });

    describe('with bag limits off (doc 104 §8)', () => {
        useBagLimits(false);

        it('says a slot takes 99 and shows no limits', () => {
            expect(bagSlotSentence()).toBe(`A stackable item fills a slot up to ${BALANCE.itemStackCap}.`);
            expect(setOutStackBullets()).toEqual([]);
            expect(storageStackSentence()).toBe('She counts the way the bag does: a stack of up to 99 takes one space');
            expect(itemTable('Seeds and orbs', i => i.category === 'seed' || i.category === 'orb').headings).toEqual(['Item', 'What it does']);
            expect(pitRestockBullets()).toEqual([]);
        });
    });

    it('finds the Specs by the flags the engine gates on, not by id', () => {
        expect(XRAY_ITEMS.length).toBeGreaterThan(0);
        expect(ZOOM_ITEMS.length).toBeGreaterThan(0);
        for (const item of XRAY_ITEMS) {
            for (const kind of minimapRevealsFor(item.id) as readonly string[]) expect(['items', 'foes', 'buried', 'traps']).toContain(kind);
        }
        for (const item of ZOOM_ITEMS) expect(canZoomDungeon(item.id), item.name).toBe(true);
        expect(canZoomDungeon(null)).toBe(!BALANCE.dungeonZoomRequiresSpecs);
    });

    it('says the Goggle Specs show every trap on the map only, in the held table', () => {
        const goggles = XRAY_ITEMS.filter(i => minimapRevealsFor(i.id).includes('traps'));
        expect(goggles.map(i => i.id)).toEqual(['goggle_specs']);
        const row = HELD_TABLE.rows.find(([name]) => name === 'Goggle Specs');
        expect(row?.[1]).toContain('the minimap shows every trap');
        expect(row?.[1]).toContain('an unfound trap is still hidden on the floor');
    });

    it('says beside the Specs that Frisk shows items, and lists it as working', () => {
        expect(MAP_ABILITIES).toEqual([{ name: 'Frisk', families: ['items'] }]);
        expect(prose('items')).toContain('The ability Frisk shows items too, and it works from any Pokémon on your team');
        expect(ABILITY_TABLE.rows.find(row => row[0] === 'Frisk')?.[1]).toBe('Works');
        expect(ABILITY_DECLINED.rows.map(row => row[0])).not.toContain('Frisk');
    });

    it('says the X-Ray Specs mark buried items in the held table', () => {
        for (const item of XRAY_ITEMS.filter(i => minimapRevealsFor(i.id).includes('buried'))) {
            const row = HELD_TABLE.rows.find(([name]) => name === item.name);
            expect(row?.[1], item.name).toContain('buried items hidden in the walls');
        }
    });

    it('keeps the town-feature table to the place and how to unlock it', () => {
        expect(TOWN_FEATURE_TABLE.caption).toBe('Places to unlock in town');
        expect(TOWN_FEATURE_TABLE.headings).toEqual(['Place', 'How to unlock it']);
        expect(TOWN_FEATURE_TABLE.rows).toHaveLength(TOWN_FEATURES.length);
        for (const feature of TOWN_FEATURES) expect(WIKI_CURATED.townFeatureNames[feature.id], feature.id).toBeTruthy();
        for (const [place, how] of TOWN_FEATURE_TABLE.rows) {
            expect(how, place).not.toMatch(/^(beat|cleared|rank|region|token|key|all|any)$/);
        }
    });

    it('reproduces the rank ladder, the Trade Post’s stall rule and the badges', () => {
        expect(RANK_TABLE.rows.map(row => row[0])).toEqual(RANK_TIERS.map(tier => tier.name));
        expect(RANK_TABLE.rows[0][2]).toBe(String(RANK_TIERS[0].bagSlots));
        const reward = RANK_TABLE.headings.indexOf('Reward');
        expect(RANK_TABLE.rows.find(row => row[0] === 'Gold')?.[reward]).toBe('2,000 Poké, a side quest that gives a Friend Bow, 2 Quick Chat phrases');
        const stalls = RANK_TABLE.headings.indexOf('Trade Post stalls');
        expect(RANK_TABLE.rows.map(row => row[stalls])).toEqual(RANK_TIERS.map(tier => String(stallSlotsForTier(tier.tier))));
        expect([...RANK_BADGE_ART, ...RANK_BADGE_GLYPH].sort()).toEqual(RANK_TIERS.map(tier => tier.name).sort());
        for (const name of RANK_BADGE_GLYPH) expect(prose('rank')).toContain(name);
    });

    it('states both storage limits', () => {
        const text = section('items').topics.find(t => t.title === 'Storage limits')!.bullets!.join(' ');
        expect(text).toContain('Kangaskhan keeps 200 to 1,000 spaces of dungeon items, by team rank.');
        expect(RANK_TABLE.rows.map(row => row[RANK_TABLE.headings.indexOf('Kangaskhan storage (spaces)')]))
            .toEqual(['200', '250', '300', '350', '400', '500', '600', '700', '850', '1,000']);
        expect(text).toContain(`a stack of up to ${BALANCE.itemStackCap} takes one space`);
        expect(text).toContain('an item that does not stack takes one per copy');
        expect(text).toContain('Protein, Iron, Calcium and Zinc stack in storage only: up to 99 of one kind take one space there, and every copy takes a slot in the bag.');
        expect(text).toMatch(/one per stack/);
        expect(BALANCE.homeStorageStacksByTier).toEqual([500, 500, 1000, 2000, 2000]);
        expect(text).toContain('500 at the Campsite, 500 at the Cabin, 1,000 at the House, 2,000 at the Extension, 2,000 at the Yard stacks');
    });

    it('lists trade categories from the trade table, every category once', () => {
        expect(TRADE_YES.length + TRADE_NEVER.length).toBe(Object.keys(TRADE_CATEGORY_RULES).length);
        expect(TRADE_YES).toContain('crafting materials');
        expect(TRADE_NEVER).toContain('tools');
        expect(prose('trading-rescues')).toContain(`up to ${BALANCE.trade.maxRows} different items`);
    });

    it('builds the crafting tables from the recipe registry', () => {
        expect(CRAFT_STATION_TABLE.rows).toHaveLength(CRAFT_STATIONS.length);
        expect(CRAFT_STATION_TABLE.rows.reduce((sum, row) => sum + Number(row[2]), 0)).toBe(CRAFT_RECIPES.length);
        for (const station of CRAFT_STATIONS) {
            expect(CRAFT_STATION_NAMES[station]).toBe(enText(`story.crafting.station.${station}`).replace("'", '’'));
        }
        for (const name of [...STARTER_RECIPES, ...UNUSED_TOOLS]) expect(name).not.toMatch(/_/);
        for (const row of HAUL_TABLE.rows) for (const cell of row) expect(cell, row[0]).not.toMatch(/_/);
        expect(HAUL_TABLE.rows).toHaveLength(Object.keys(BALANCE.crafting.haul.table).length);
    });

    it('names every recipe the story teaches, and only those', () => {
        const text = prose('crafting');
        const names = (learn: string) => CRAFT_RECIPES.filter(recipe => recipe.learn === learn)
            .map(recipe => recipe.output.kind === 'accessory'
                ? CRAFT_WEARABLE_NAMES[recipe.output.id]
                : getItemDef(recipe.output.id)!.name);
        expect(STORY_RECIPES).toEqual(names('story'));
        expect(text).toContain(`The story teaches you these as it goes on: ${listAnd(STORY_RECIPES)}.`);
    });

    describe('recipe scrolls by dungeon', () => {
        const scrollRecipes = CRAFT_RECIPES.filter(recipe => recipe.learn === 'scroll');
        const outputName = (recipe: (typeof CRAFT_RECIPES)[number]): string => recipe.output.kind === 'accessory'
            ? CRAFT_WEARABLE_NAMES[recipe.output.id]
            : getItemDef(recipe.output.id)!.name;
        const nameOf = scrollRecipeName;
        const rowOf = (name: string) => RECIPE_SCROLL_TABLE.rows.find(row => row[0] === name);
        const listed = (row: readonly string[] | undefined): string[] => (row?.[3] ? row[3].split(', ') : []);

        it('names every wardrobe recipe as the wardrobe does, and every scroll recipe once', () => {
            for (const recipe of CRAFT_RECIPES.filter(r => r.output.kind === 'accessory')) {
                expect(CRAFT_WEARABLE_NAMES[recipe.output.id], recipe.id).toBe(enText(wardrobeKey(recipe.output.id)));
            }
            const names = scrollRecipes.map(nameOf);
            for (const recipe of scrollRecipes) expect(nameOf(recipe), recipe.id).toContain(outputName(recipe));
            // Two recipes make String: each says what it is made from.
            expect(names).toContain('String (from Plant Fiber)');
            // One name a recipe, or a cell could not say which of two it means; no name may hold the list's comma.
            expect(new Set(names).size).toBe(names.length);
            for (const name of names) expect(name, name).not.toMatch(/,|_/);
        });

        it('lists, for every dungeon, exactly the recipes the haul filter can teach there', () => {
            for (const def of DUNGEON_REGISTRY) {
                const expected = scrollRecipes
                    .filter(recipe => recipe.themeTags?.some(tag => def.themeTags.includes(tag)))
                    .map(nameOf);
                const row = rowOf(def.displayName);
                if (expected.length === 0) {
                    expect(row, def.id).toBeUndefined();
                    continue;
                }
                expect(new Set(listed(row)), def.id).toEqual(new Set(expected));
                expect(listed(row), def.id).toHaveLength(expected.length);
                expect(row?.[2], def.id).toBe(String(expected.length));
            }
            expect(RECIPE_SCROLL_TABLE.rows.length).toBeGreaterThan(0);
            expect(rowOf(PIT_NAME)).toBeUndefined();
        });

        it('holds every scroll a real clear rolls to its dungeon’s row', () => {
            for (const def of DUNGEON_REGISTRY) {
                const names = new Set(listed(rowOf(def.displayName)));
                for (let seed = 0; seed < 300; seed++) {
                    const scroll = haulFor(def.themeTags, 5, seed, def.id, new Set()).scroll;
                    if (scroll) expect(names.has(nameOf(CRAFT_RECIPES.find(r => r.id === scroll)!)), `${def.id}: ${scroll}`).toBe(true);
                }
            }
        });

        it('says the table lists what can drop, not the odds, and keeps the chance from BALANCE', () => {
            const text = prose('crafting');
            expect(text).toContain(`${percent(BALANCE.crafting.haul.scrollChance)} chance to teach you a recipe you do not know yet`);
            expect(text).toContain('not the odds of each');
            expect(text).toContain('The Pit teaches none');
        });

    });
});

/**
 * The Info sentence every seed (berry, drink) eaten from the bag adds: EoS's
 * "Fullness: +5" (#5509; Mystery Dungeon Wiki's Explorers of Sky item pages,
 * e.g. `Explorers_of_Sky:Sleep_Seed`), which made these seeds MORE like
 * Explorers of Sky, not less.
 */
const ATE_BELLY = ` Used in a dungeon, it also restores ${BALANCE.eatenItemBelly} belly.`;

/**
 * Items said to work as in Explorers of Sky. Each was checked against its
 * Bulbapedia page; the text below is what the game said then. If an effect
 * changes, re-check it there before updating this list.
 */
const CHECKED_AGAINST_EXPLORERS: Readonly<Record<string, string>> = {
    sleep_seed: `Inflicts sleep on the target.${ATE_BELLY} Thrown: applies its effect to whoever it hits; flies straight and stops at walls (range 10).`,
    joy_seed: `Raises the eater's level by 1.${ATE_BELLY}`,
    doom_seed: `Lowers the eater's level by 1.${ATE_BELLY} Thrown: applies its effect to whoever it hits; flies straight and stops at walls (range 10).`,
    golden_seed: `Raises the eater's level by 5.${ATE_BELLY}`,
    warp_seed: `Warps the user to a random spot on the floor.${ATE_BELLY} Thrown: applies its effect to whoever it hits; flies straight and stops at walls (range 10).`,
    totter_seed: `Inflicts confusion on the target.${ATE_BELLY} Thrown: applies its effect to whoever it hits; flies straight and stops at walls (range 10).`,
    heal_seed: `Cures every status condition.${ATE_BELLY} Thrown: applies its effect to whoever it hits; flies straight and stops at walls (range 10).`,
    // Timed since 2026-10-06 (`travel-speed.ts`), as Explorers of Sky times
    // every item speed-up; the text said "the rest of the floor" until the
    // item effects audit (2026-12-03).
    quick_seed: `Gives the eater double travel speed for ${BALANCE.travelSpeedBoostTurns} turns.${ATE_BELLY}`,
    escape_orb: 'Whisks the team out of the dungeon, ending the expedition safely.',
    totter_orb: 'Confuses every foe in the room.',
    slumber_orb: 'Puts every foe in the room to sleep — until something wakes them.',
    luminous_orb: 'Reveals the whole floor layout.',
    all_mach_orb: `Gives the whole team double travel speed for ${BALANCE.travelSpeedBoostTurns} turns.`,
    cleanse_orb: 'Frees every sticky item in the bag and on the team.',
};

describe('items compared with Explorers of Sky', () => {
    it('claims "same" only for items checked, whose effect has not moved since', () => {
        expect(Object.keys(EXPLORERS_SAME).sort()).toEqual(Object.keys(CHECKED_AGAINST_EXPLORERS).sort());
        for (const [id, text] of Object.entries(CHECKED_AGAINST_EXPLORERS)) {
            expect(describeItem(id), `${id} changed: re-check it against Bulbapedia`).toBe(text);
        }
    });

    it('marks every compared item in its row, and never both ways', () => {
        const rows = new Map([FOOD_TABLE, SEED_ORB_TABLE, THROWABLE_TM_TABLE].flatMap(t => t.rows).map(r => [r[0], r[1]]));
        for (const id of Object.keys(EXPLORERS_DIFFERENT)) expect(EXPLORERS_SAME[id], id).toBeUndefined();
        for (const id of [...Object.keys(EXPLORERS_SAME), ...Object.keys(EXPLORERS_DIFFERENT)]) {
            const item = ITEM_REGISTRY[id];
            expect(item, id).toBeDefined();
            const line = rows.get(item.name)!;
            expect(line.includes('Same as in Explorers of Sky.'), id).toBe(!!EXPLORERS_SAME[id]);
            if (EXPLORERS_DIFFERENT[id]) expect(line, id).toContain(EXPLORERS_DIFFERENT[id]);
        }
    });

    it('says how the six items doc 110 found different work, each by its own number', () => {
        const rows = new Map([SEED_ORB_TABLE, THROWABLE_TM_TABLE].flatMap(t => t.rows).map(r => [r[0], r[1]]));
        for (const [name, here, sky] of [
            ['Life Seed', `max HP by ${BALANCE.lifeSeedMaxHp}`, 'gives +3'],
            ['Blinker Seed', `lasts ${BALANCE.blinkerTurns} turns`, 'lasts 10'],
            ['Petrify Orb', 'after 10 turns', 'only a hit ends it'],
            ['Invisify Orb', `lasts ${BALANCE.invisibleTurns} turns`, '20 to 29'],
            ['Gravelerock', 'deals 10 damage', 'Explorers of Sky deals 20'],
            ['Geo Pebble', 'deals 6 damage', 'Explorers of Sky deals 10'],
        ]) {
            expect(rows.get(name), name).toContain(here);
            expect(rows.get(name), name).toContain(sky);
        }
    });

    it('prices recoil by the user’s own max HP, and says an item does show unfound traps', () => {
        const recoil = section('moves').topics.find(t => t.title === 'Recoil, weather heals and Growth')!.bullets![0];
        expect(recoil).toContain('costs its user 1/8 of its own max HP, and Head Smash 1/4');
        expect(prose('gaps')).not.toContain('unfound traps');
        expect(prose('statuses')).toContain('costs it half of the HP it has left');
    });

    it('links each compared group once, to Bulbapedia', () => {
        const groups = new Set(Object.values(EXPLORERS_SAME));
        const links = section('items').topics.flatMap(t => t.links ?? []);
        for (const group of groups) {
            const page = EXPLORERS_ITEM_PAGES[group];
            expect(new URL(page.href).host).toBe('bulbapedia.bulbagarden.net');
            expect(links.filter(link => link.href === page.href), group).toHaveLength(1);
        }
    });
});

describe('player wiki claims', () => {
    it('says nothing that has stopped being true', () => {
        const text = allProse();
        expect(text).not.toMatch(/there is no game server in the middle/);
        expect(text).not.toMatch(/local calendar day|one day ahead of the calendar/);
        expect(text).not.toMatch(/one stall at Normal|twelve at Guildmaster/);
        expect(text).not.toMatch(/parties stack in multiplayer/);
        expect(text).not.toMatch(/Rivalry.*nowhere to put it/);
        // Meta commentary and dates of changes are not for players.
        expect(text).not.toMatch(/\b20\d\d-\d\d-\d\d\b|used to|no longer|until 20\d\d/i);
    });

    it('tells the player what a link costs', () => {
        const text = prose('party');
        expect(text).toContain('Link Box');
        expect(text).toMatch(/up to 4 moves/);
        expect(text).toMatch(/4-move chain costs 3/);
        // Any two moves link: the page brings them together (Discord feedback 2026-12-04).
        expect(text).toMatch(/the second moves to sit right under the first/);
        expect(text).not.toMatch(/neighboring moves/);
        expect(text).toMatch(/Breaking a link gives nothing back and costs nothing/);
    });

    it('keeps the boss-drop gap honest', () => {
        for (const level of [5, 40, 90]) expect(bossDropItem(level, 0, false).qty).toBeGreaterThan(0);
        expect(prose('gaps')).toContain('A boss drops a Reviver Seed only the first time you beat it');
    });

    it('says plainly that the game is solo until you team up, and what "playing now" counts (owner 2026-12-02)', () => {
        const topic = section('multiplayer').topics.find(t => t.title === 'Solo, party or Zosma')!;
        const text = [...(topic.bullets ?? []), topic.note ?? ''].join(' ');
        expect(section('multiplayer').topics[0]).toBe(topic);
        expect(text).toMatch(/Solo is how every game starts/);
        expect(text).toMatch(/party is private/);
        expect(text).toContain(`In Zosma: 23 of ${WORLD_CAPACITY_DEFAULT}`);
        expect(text).toMatch(/"Playing now".*counts everyone with the game open/);
    });

    it('describes Zosma, and keeps Team Talk in the party', () => {
        const text = prose('multiplayer');
        expect(text).toMatch(/Team Talk.*stays in your party/);
        expect(text).toMatch(/Mute & hide/);
        expect(text).toContain(String(BALANCE.partyMaxPlayers));
        expect(section('multiplayer').topics.map(t => t.title)).toContain('Zosma, the public town');
    });

    it('documents danger-scoped co-op rounds and the per-player clock', () => {
        const rules = section('multiplayer').topics.find(topic => topic.title === 'Co-op turns')!.paragraphs!.join(' ');
        expect(rules).toContain('within 5 tiles');
        expect(rules).toContain(`${BALANCE.coopTurnTimeoutMs / 1000}-second clock`);
        expect(rules).toContain('Cutscene readers are exempt');
        expect(rules).toContain('at least two players');
    });
});

/**
 * The lines the #5448 audits found stale ("code right, text stale"), each held
 * to the engine number or behavior its audit pinned: `damage-claims.spec.ts`,
 * `item-effects-claims.spec.ts`, `odds-claims.spec.ts` and
 * `economy-claims.spec.ts`.
 */
describe('player wiki lines the #5448 audits corrected', () => {
    it('says no type is immune, and only an ability stops a hit, as the dungeon and the calculator deal it (damage-claims)', () => {
        const text = prose('battle');
        expect(text).not.toMatch(/every hit does at least 1|usually does only that 1|does no damage at all/);
        const chart = section('battle').topics.find(t => t.title === 'The type chart')!;
        expect(chart.note).toContain('No type is immune to another');
        expect(chart.note).toContain('a Ghost move on a Normal type, an Electric move on a Ground type');
        expect(chart.note).toContain('Levitate against Ground moves');
        expect(chart.note).toContain('real half damage');
        const lick = calculateMatchup({
            ...defaultInputs(),
            attacker: { species: 'Gastly', level: 50, ability: 'Levitate', item: '', stage: 0 },
            defender: { species: 'Rattata', level: 50, ability: 'Run Away', item: '', stage: 0 },
            move: 'Lick',
        });
        expect(lick.noDamage).toBeNull();
        expect(lick.range[0]).toBeGreaterThan(0);
        const quake = calculateMatchup({
            ...defaultInputs(),
            attacker: { species: 'Sandshrew', level: 50, ability: 'Sand Veil', item: '', stage: 0 },
            defender: { species: 'Gastly', level: 50, ability: 'Levitate', item: '', stage: 0 },
            move: 'Earthquake',
        });
        expect(quake.noDamage).toBe('no-effect');
        expect(quake.range).toEqual([0, 0]);
        // A main-series immunity (×0.5) is real half damage (#5647).
        const halved = calculatePMDDamage('Rattata', 'Gastly', 'Tackle', { attackerLevel: 50 });
        expect(halved.typeEffectiveness).toBe(0.5);
        expect(halved.damage[0]).toBeGreaterThan(1);
    });

    it('gives Grimy Food all three outcomes at BALANCE.grimyStatusChance (item-effects-claims: poison, sleep or muzzled)', () => {
        const line = WIKI_CURATED.trapEffects[TrapType.Grimy];
        expect(line).toContain(`${Math.round(BALANCE.grimyStatusChance * 1000) / 10}% chance`);
        expect(line).toContain('poisoned, asleep or muzzled');
        // The same three words as the item's Info text, which item-effects-claims holds to the pool.
        expect(describeItem('grimy_food')).toContain('poisoned, asleep or muzzled');
        expect(line).not.toMatch(/poison or sleep/);
    });

    it('reads the Gummi belly and IQ from the registry; every Gummi raises IQ, the Rainbow Gummi too (Discord 2026-12-08)', () => {
        // The Wander Gummi is named Gummi and raises no IQ, but it is a
        // lookalike (doc 06 §3.12), not food: it is in its own table.
        expect(BELLY_GUMMIS).toEqual([]);
        expect(ITEM_REGISTRY['wander_gummi'].effect.kind).not.toBe('iq-gain');
        const food = section('items').topics.find(t => t.title === 'Food, berries and drinks')!.paragraphs!.join(' ');
        expect(food).toContain('Gummis raise IQ (see Recruitment & IQ).');
        expect(food).not.toContain('Rainbow Gummi');
        const iq = section('recruitment').topics.find(t => t.title === 'Gummis and IQ')!.paragraphs!.join(' ');
        expect(iq).toContain(`restores ${GUMMI_DUNGEON_BELLY} Belly`);
        const flat = (id: string) => { const e = getItemDef(id)!.effect; return e.kind === 'iq-gain' ? e.flat : undefined; };
        expect(iq).toContain(`A Wonder Gummi gives +${flat('wonder_gummi')} and Nectar +${flat('nectar')}`);
        expect(iq).toContain('A Rainbow Gummi counts as every type, so it gives any Pokémon the +5 of its own type. In a dungeon it restores 30 Belly.');
    });

    it('quotes the engine’s Fast Friend bonus and the boss roll’s own terms (odds-claims: no level band or Fast Friend on a boss)', () => {
        const recruiting = section('recruitment').topics.find(t => t.title === 'Recruiting')!.paragraphs!.join(' ');
        expect(recruiting).toContain(`Fast Friend (${Math.round(FAST_FRIEND_RECRUIT_BONUS * 100)}%)`);
        expect(recruiting).not.toMatch(/the same bonuses/);
        expect(recruiting).toContain(`${Math.round(bossRecruitChance() * 100)}% plus your rank bonus and held items`);
        expect(recruiting).toContain(`at most ${Math.round(bossRecruitChance({ rankBonus: 1, itemBonus: 1, iqBonus: 1 }) * 100)}%`);
        expect(recruiting).toContain('The leader level bonus and Fast Friend do not count for a boss');
    });

    it('states the boss revisit rule (owner 2026-12-20, #7036): solo repeats ask, a party member who has it is not asked', () => {
        const recruiting = section('recruitment').topics.find(t => t.title === 'Recruiting')!.paragraphs!.join(' ');
        expect(recruiting).toContain('even if you already have one, regular or shiny, in either order');
        expect(recruiting).toContain('You do not need to release the one you have');
        expect(recruiting).toContain('In a party, a teammate who already has that boss is not asked');
        expect(recruiting).toContain('one from the weekly raid or a trial of the Pit');
        expect(recruiting).toContain('the log tells the one who was passed over why');
        expect(recruiting).toContain('A beaten boss that is not shiny can join only on a later visit');
        expect(recruiting).toContain('A boss that fights as a group (Tiny Woods’ Bidoof, Mt. Steel’s Meltan) asks to join only if it is shiny. A shiny one always asks.');
        expect(recruiting).not.toMatch(/swarm boss/i);
        const bossRow = SHINY_TABLE.rows[1][2];
        expect(bossRow).not.toContain('One of each boss species');
        expect(bossRow).toContain('always asks to join');
        expect(bossRow).toContain('even if you already have that boss');
        expect(bossRow).toContain('In a party, a teammate who already has it is not asked');
        expect(bossRow).toContain('In a group boss, only the shiny ones ask.');
        expect(bossRow).not.toMatch(/swarm boss/i);
        // A shiny boss asks on the first clear too (owner 2026-12-23)
        expect(recruiting).toContain('A shiny boss always asks');
        expect(bossRow).toContain('Yes. A shiny boss you beat always asks to join');
        expect(bossRow).not.toMatch(/on a later visit|Never on the first clear/);
        expect(prose('shiny')).not.toContain('A boss beaten on its first clear never joins');
        const getting = section('shiny').topics.find(t => t.title === 'Getting a shiny')!.bullets!.join(' ');
        expect(getting).not.toContain('unless you already have that boss');
        expect(getting).toContain('even if you already have that boss, regular or shiny');
        expect(getting).toContain('Beat a shiny boss: it always asks to join');
    });

    it('says rank points can go down for theft, by BALANCE’s numbers (economy-claims: "rank points CAN go down")', () => {
        const text = prose('rank');
        expect(text).not.toMatch(/only go up/);
        expect(text).toContain(`${BALANCE.kecleonTheftRpPenaltyPer100} points for every 100 Poké of loot, rounded up, at most ${BALANCE.kecleonTheftRpPenaltyCap}, and never below zero`);
    });
});

/**
 * Wild Pokémon moves (#6025 phase 2, docs/audit/wild-move-variance.md §7):
 * a moveset rolled as Explorers of Sky's `GetMonsterMoves`, and a turn that
 * is one draw over the moves and the regular attack (`EnemyAI.eosMoveDraw`).
 */
describe('wild Pokémon moves (#6025)', () => {
    const topic = (): WikiTopic => section('floors').topics.find(t => t.title === 'Enemies and allies')!;
    const text = (): string => topicProse(topic()).join(' ');
    /** The regular attack's share of the draw with `n` usable moves, from BALANCE. */
    const regularShare = (n: number): number => {
        const row = BALANCE.enemyRegularAttackWeights;
        const regular = row[Math.min(n, row.length - 1)]!;
        return regular / (regular + n * BALANCE.enemyMoveAiWeight);
    };

    it('carries the moveset, the draw, the reach rule and the bosses, beside the trap and early-move rules', () => {
        expect(topic().bullets).toEqual(expect.arrayContaining([...WILD_MOVE_TEXT]));
        expect(topic().difference).toBe(WILD_MOVE_DIFFERENCE);
        const words = text();
        expect(words).toMatch(/always knows the last move it learned by leveling up/);
        expect(words).toMatch(/two of one species on the same floor can know different moves/);
        expect(words).toMatch(/draws between the moves it can use and its regular attack/);
        expect(words).toMatch(/The fewer moves it can use, the likelier the regular attack/);
        expect(words).toMatch(/cannot reach you, it uses its regular attack when it stands beside you, and takes a step/);
        expect(words).toContain(`Early enemies never use very strong moves: ${ENEMY_BP_CAP_WORDS}.`);
        expect(words).toMatch(/Bosses keep their own moves/);
        expect(topic().bullets!.some(line => line.includes('traps'))).toBe(true);
        for (const source of ['enemy-ai.ts', 'wild-moveset.ts', 'enemy-spawner.ts']) {
            expect(section('floors').sources.some(path => path.endsWith(`/${source}`))).toBe(true);
        }
    });

    it('names no move-choice rule the AI lacks', () => {
        // A wild Pokémon neither scores its moves nor prefers the strongest or
        // the best-typed one: every usable move weighs the same in one draw.
        const words = text();
        expect(words).not.toMatch(/scor|strongest|best move|super.?effective|type match|first move|in (slot )?order|prefer/i);
        expect(typeof BALANCE.enemyMoveAiWeight).toBe('number');
        expect(WILD_MOVE_DIFFERENCE).toMatch(/Every move has the same weight in the draw/);
        expect(WILD_MOVE_DIFFERENCE).toMatch(/this game’s own rule/);
    });

    it('quotes the draw’s shares from BALANCE, and nothing else', () => {
        const eachMove = (1 - regularShare(4)) / 4;
        const quoted = [percent(eachMove), percent(regularShare(4)), percent(regularShare(1))];
        expect(text()).toContain(`with four moves, each move comes up ${quoted[0]} of the time and the regular attack ${quoted[1]}; with one move, the regular attack comes up ${quoted[2]} of the time`);
        expect(text().match(/\d+(?:\.\d+)?%/g)).toEqual(quoted);
        // "The fewer moves it can use, the likelier the regular attack."
        const shares = [0, 1, 2, 3, 4].map(regularShare);
        expect(shares[0]).toBe(1);
        for (let n = 1; n < shares.length; n++) expect(shares[n]!).toBeLessThan(shares[n - 1]!);
    });

    it('keeps the last level-up move and draws the rest, as rollEosMoveset does', () => {
        const learnset = ['Tackle', 'Growl', 'Ember', 'Smokescreen', 'Scratch', 'Leer', 'Bite', 'Flamethrower']
            .map((move, i) => [i * 5 + 1, move] as const);
        const sets = new Set<string>();
        for (let seed = 1; seed <= 40; seed++) {
            const moves = rollEosMoveset(learnset, 50, mulberry32(seed));
            expect(moves).toHaveLength(4);
            expect(moves).toContain('Flamethrower');
            sets.add([...moves].sort().join('/'));
        }
        expect(sets.size).toBeGreaterThan(1);
    });

    it('quotes the base-power cap and the enemy damage rows from BALANCE', () => {
        expect(ENEMY_BP_CAP_WORDS).toBe('nothing above 40 power up to dungeon level 10, 60 up to 25 and 80 up to 50');
        expect(ENEMY_DAMAGE_SCALAR_WORDS).toBe('×0.9 up to level 15, ×1.2 up to level 35, ×1.5 up to level 50 and ×1.4 from level 51, by the attacker’s level');
    });

    it('keeps very strong moves from early enemies (enemyMoveBpCapByDL)', () => {
        const early = getEnemyBpCap(1);
        expect(Number.isFinite(early)).toBe(true);
        expect(isMoveBpAllowedForEnemy(early + 1, 1, false)).toBe(false);
        expect(isMoveBpAllowedForEnemy(early + 1, 100, false)).toBe(true);
    });
});

/** The flowers page (#4607): every number from `BALANCE` or the species rows, never typed. */
describe('Growing flowers', () => {
    const G = BALANCE.gardenGrowth;
    const V2 = BALANCE.gardenV2;
    const text = (): string => prose('flowers');
    const topic = (title: string) => section('flowers').topics.find(t => t.title === title)!;
    const words = (title: string): string => [...(topic(title).paragraphs ?? []), topic(title).note ?? ''].join(' ');
    const h = (hours: number): string => String(Math.round(hours * 10) / 10);

    it('keeps the id the planting guide opens', () => {
        expect(PLANTING_GUIDE_WIKI_SECTION).toBe('flowers');
        expect(WIKI_SECTIONS.map(s => s.id)).toContain(PLANTING_GUIDE_WIKI_SECTION);
        const line = section('features').topics.flatMap(t => t.links ?? []).find(l => l.href === '/wiki#flowers')!;
        expect(line.label).toMatch(/server’s clock/);
    });

    it('starts a planted seed as a mound and times each stage off BALANCE.gardenGrowth', () => {
        expect(FLOWER_STAGE_HOURS).toEqual({
            seed: 0, sprout: G.stageAt.sprout * G.growHours, bud: G.stageAt.bud * G.growHours, bloom: G.stageAt.bloom * G.growHours,
        });
        const grows = words('How a flower grows');
        expect(grows).toContain('starts as a little dirt mound');
        expect(grows).toContain(`a sprout ${h(G.stageAt.sprout * G.growHours)} hours after planting`);
        expect(grows).toContain(`a bud at ${h(G.stageAt.bud * G.growHours)} hours`);
        expect(grows).toContain(`in bloom at ${h(G.growHours)} hours`);
        // The page's stages are the time-lapse's: one rule, drawn and written.
        const frames = plantingTimelapseFrames(PLANTING_GUIDE_FURNITURE);
        expect(growMsFor(PLANTING_GUIDE_FURNITURE)).toBe(G.growHours * HOUR_MS);
        for (const stage of ['seed', 'sprout', 'bud', 'bloom'] as const) {
            expect(frames.find(f => f.id === stage)!.hours, stage).toBe(Number(h(FLOWER_STAGE_HOURS[stage])));
            expect(thresholdMs(stage, G.growHours * HOUR_MS) / HOUR_MS, stage).toBeCloseTo(FLOWER_STAGE_HOURS[stage], 6);
        }
        expect(FLOWER_STAGE_TABLE.rows.map(row => row[1])).toEqual([
            'At planting', `${h(FLOWER_STAGE_HOURS.sprout)} hours`, `${h(FLOWER_STAGE_HOURS.bud)} hours`,
            `${h(G.growHours)} hours`, `${BALANCE.flowerWiltDays} dry days in bloom`,
        ]);
    });

    it('names every species that takes longer than the default, from the species rows', () => {
        const slow = Object.values(FLOWER_SPECIES_DEFS)
            .filter(def => (def.growHours ?? G.growHours) > G.growHours)
            .map(def => ({ id: def.id, hours: def.growHours }));
        expect(SLOW_FLOWER_SPECIES).toEqual(slow);
        expect(words('How a flower grows')).toContain(FLOWER_GROW_TIME_SENTENCE);
        if (slow.length === 0) {
            expect(FLOWER_GROW_TIME_SENTENCE).toBe(`Every species takes the same ${h(G.growHours)} hours from seed to bloom.`);
        } else {
            for (const s of slow) expect(FLOWER_GROW_TIME_SENTENCE).toContain(`${s.id} takes ${h(s.hours!)}`);
        }
    });

    it('grows on the server clock only, and says offline waits', () => {
        const grows = words('How a flower grows');
        expect(grows).toMatch(/game server’s clock, never your device’s/);
        expect(topic('How a flower grows').note).toMatch(/^Offline, .*nothing grows/);
    });

    it('quotes the watering boost, once a game day, with rain and Grass-type residents', () => {
        const water = words('Watering');
        expect(water).toContain(`once a game day. Each day’s watering takes ${h(G.wateredBoostHours)} hours off`);
        expect(water).toContain(`about ${Math.round(BALANCE.plotRainChance * 1000) / 10}% of days`);
        expect(V2.helpers.grassWatersEach).toBe(1);
        expect(water).toContain(`Up to ${V2.helpers.grassMax} of them help`);
        expect(water).toContain('2 AM US Eastern');
    });

    it('quotes Compost’s boost and its once-a-day rule', () => {
        expect(words('Compost')).toContain(`Compost takes ${h(V2.compostBoostHours)} hours off a seed, sprout or bud`);
        expect(words('Compost')).toContain('Each flower takes one a day');
    });

    it('sends a picked plant back to the rung BALANCE names, with the hours left from there', () => {
        expect(V2.pickRegrowStage).toBe('bud');
        expect(PICK_REGROW_HOURS).toBeCloseTo((G.stageAt.bloom - G.stageAt.bud) * G.growHours, 6);
        expect(words('Looking after a flower'))
            .toContain(`goes back to a bud and opens again about ${h(PICK_REGROW_HOURS)} hours later`);
    });

    it('describes the watered look and what reduced motion shows', () => {
        const look = words('How a watered flower looks');
        expect(look).toMatch(/bloom wears a sparkle/);
        expect(look).toMatch(/dark soil and a sparkle/);
        expect(look).toMatch(/Reduce motion.*still row/);
    });

    it('holds wilt, death and weeds to BALANCE', () => {
        const wilt = words('Wilting and weeds');
        expect(wilt).toContain(`dry for ${BALANCE.flowerWiltDays} days wilts`);
        expect(wilt).toContain(`dry for ${BALANCE.flowerDeathDays} days dies and turns to weeds`);
        expect(wilt).toContain(`A flower dry for ${V2.weeds.neglectDays} days can sprout weeds`);
        expect(wilt).toContain(`a ${Math.round(V2.weeds.chance * 1000) / 10}% chance a night`);
        expect(wilt).toContain(`${V2.weeds.fiberYield} Plant Fiber`);
        expect(wilt).toContain(`About ${Math.round(V2.weeds.luckyCloverChance * 1000) / 10}% of patches`);
    });

    it('still breeds at the 2 AM ET day roll, with its chances from BALANCE', () => {
        const breed = words('Breeding and color');
        expect(breed).toContain('when the game day turns, at 2 AM US Eastern');
        expect(breed).toContain(`${Math.round(BALANCE.flowerBreedChance * 1000) / 10}% chance`);
        expect(breed).toContain(`with a ${Math.round(BALANCE.flowerCloneChance * 1000) / 10}% chance`);
        expect(breed).toContain(`at most ${BALANCE.flowerSpreadLimit} new seedlings a day`);
        expect(words('Friends, residents and seasons')).toContain(`past ${Math.round(V2.breedChanceCap * 1000) / 10}%`);
    });

    it('carries the time-lapse figure, and no word of the old one-step-a-day rule', () => {
        const figures = section('flowers').topics.flatMap(t => t.figure ? [t.figure] : []);
        expect(figures).toEqual([expect.objectContaining({ kind: 'planting-timelapse', journalAction: 'Open the planting guide' })]);
        expect(text()).not.toMatch(/one step a day|grows one step/);
    });

    it('times the Reviver Seed Bed off its crop row', () => {
        expect(prose('home')).toContain(`It ripens ${h(CROPS.reviver.growHours ?? G.growHours)} hours of server time after planting`);
        expect(prose('home')).not.toMatch(/Water it each game day \(rain counts\) and it ripens/);
    });
});

/** The Colosseum manual: numbers from `BALANCE.colosseum` and the run core. */
describe('Marowak’s Colosseum manual', () => {
    const C = BALANCE.colosseum;

    it('has the topics the HUD’s How to play button points at', () => {
        const titles = section('colosseum').topics.map(t => t.title).join(' | ');
        for (const word of ['run', 'card', 'army', 'Placing', 'control', 'Kit', 'Seeds and orbs', 'Prizes']) {
            expect(titles).toContain(word);
        }
    });

    it('opens on a summary of at most 90 words, its numbers from BALANCE (doc 64, finding 11)', () => {
        const topic = section('colosseum').topics[0]!;
        expect(topic.title).toBe('In short');
        // Bullets only: a table, a note or a figure would push the rest of the page down.
        expect(Object.keys(topic).sort()).toEqual(['bullets', 'title']);
        const text = topic.bullets!.join(' ');
        expect(`${topic.title} ${text}`.split(/\s+/).length).toBeLessThanOrEqual(90);
        expect(text).toContain(`Pay ${C.entryFee.toLocaleString('en')} Poké and pick one of ${C.starterOffers} starters`);
        expect(text).toContain(`Fight ${C.bouts} bouts`);
        expect(text).toContain('take one more Pokémon');
        expect(text).toContain(`You have ${C.hearts} hearts`);
        expect(text).toContain('cash out to keep it');
        expect(text).toContain(`the Final’s ${C.finalPrize.toLocaleString('en')} P prize`);
        // "Any bout" holds only while control is not rationed; the button is named as the HUD names it.
        expect(text).toContain(`press Take control, from turn ${C.hopInBellTurns[1]} of any bout`);
        expect(C.hopInPerRun).toBeGreaterThanOrEqual(C.bouts);
        expect(enText('story.colosseum.control.take')).toMatch(/^Take control\b/);
    });

    it('names the run’s numbers from BALANCE', () => {
        const text = prose('colosseum');
        expect(text).toContain(`Entry costs ${C.entryFee.toLocaleString('en')} Poké`);
        expect(text).toContain(`card of ${C.bouts} bouts`);
        expect(text).toContain(`You have ${C.hearts} hearts`);
        expect(text).toContain(`from 1 to ${C.teamCap}`);
        expect(text).toContain(`${C.dailyNetWinCap.toLocaleString('en')} Poké a game day`);
        expect(text).toContain(`${COLOSSEUM_RUN_CEILING.toLocaleString('en')} P`);
        expect(text).toContain(`${C.itemsPerBout} a bout`);
        expect(text).toContain('take control of one of your fighters in every bout, from turn 1');
        expect(text).not.toMatch(/hop-in|bell rings/i);
        expect(text).toContain(`Your kit holds ${C.kitSlots} pieces`);
        expect(text).not.toMatch(/\bodds\b|multiplier/i);
    });

    it('says when one of your own can come, and what it brings, as the rules have it (doc 64 §15)', () => {
        expect(C.ownPokemonOpen).toBe(true);
        expect(C.ownPerRun).toBe(1);
        const topic = section('colosseum').topics.find(t => t.title === 'Building your army');
        const text = topic?.paragraphs?.join(' ') ?? '';
        expect(text).toContain('Once a run, you may bring one of your own Pokémon');
        expect(text).toContain(`press ${enText('story.colosseum.own.title')}`);
        expect(text).toContain(COLOSSEUM_OWN_SIZES);
        // The sentence, against the rule asked at each pick: bout 0 is the starter's.
        const limits = Array.from({ length: C.bouts }, (_, bout) => ownSizeLimit(bout));
        expect(limits).toEqual([C.ownSizeBelow.small, C.ownSizeBelow.mid, C.ownSizeBelow.mid, null, null, null]);
        expect(COLOSSEUM_OWN_SIZES).toBe(
            `under ${C.ownSizeBelow.small} as your starter, under ${C.ownSizeBelow.mid} before bouts 2 and 3, and any size from bout 4`,
        );
        expect(text).toContain('Legendary and Mythical Pokémon cannot come');
        expect(text).toContain('its own moves, at your army’s level');
        expect(text).toContain('held item stays home');
        expect(text).toContain('gains nothing and loses nothing');
        expect(text).toContain('The moves of Marowak’s Pokémon are set for you');
        expect(prose('colosseum')).not.toMatch(/own team stays home|Moves are set for you/);
        const daily = section('colosseum').topics.find(t => t.title === 'The Daily Card');
        expect(daily?.paragraphs?.join(' ')).toContain('You cannot bring your own Pokémon to the Daily Card');
    });

    it('explains the Daily Card on the normal money rule (doc 64 §16)', () => {
        const topic = section('colosseum').topics.find(t => t.title === 'The Daily Card');
        const text = topic?.paragraphs?.join(' ') ?? '';
        expect(text).toContain('the same for every player');
        expect(text).toContain('one attempt a day');
        expect(text).toContain(`${C.entryFee.toLocaleString('en')} Poké to enter`);
        expect(text).toContain(`${C.dailyNetWinCap.toLocaleString('en')} Poké daily limit`);
        expect(text).toContain('2:00 AM New York time');
        expect(text).toContain('your attempt back');
        expect(section('colosseum').sources).toContain('src/app/features/colosseum/lib/colosseum-daily.ts');
    });

    it('says who sees the friends ranking, which result counts, and that rank pays nothing (doc 64 §16.7)', () => {
        const text = section('colosseum').topics.find(t => t.title === 'The Daily Card')?.paragraphs?.join(' ') ?? '';
        expect(text).toContain(`Open it with ${enText('story.colosseum.daily.board.title')}`);
        expect(text).toContain('Only your friends see your result');
        expect(text).toContain('The first result of the day counts');
        expect(text).toContain('Your place in the ranking pays nothing');
        expect(section('colosseum').sources).toContain('src/app/features/colosseum/lib/colosseum-daily-board.ts');
    });

    it('says what earns Renown, that it is kept, and what it opens, as the rules have it (doc 64 §17)', () => {
        expect(C.renownOpen).toBe(true);
        const topic = section('colosseum').topics.find(t => t.title === enText('story.colosseum.renown.title'));
        const text = topic?.paragraphs?.join(' ') ?? '';
        for (let bout = 0; bout < FINAL_BOUT; bout++) {
            expect(text).toContain(`${renownGain({ bout, outcome: 'win' })} for bout ${bout + 1}`);
        }
        expect(text).toContain(`${renownGain({ bout: FINAL_BOUT, outcome: 'win' })} for the Final`);
        expect(text).toContain('You never spend it, and losing a bout or cashing out takes none away');
        expect(text).toContain('never makes your army stronger and never pays Poké');
        expect(topic?.table).toBe(COLOSSEUM_RENOWN_TABLE);
        // Each look at its step, by the name the game gives it.
        expect(COLOSSEUM_RENOWN_TABLE.rows.map(row => row.slice(0, 2))).toEqual(
            RENOWN_LOOKS.map(look => [String(renownStep(look)), enText(RENOWN_LOOK_KEYS[look]).replace("'", '’')]),
        );
        expect(section('colosseum').sources).toContain('src/app/features/colosseum/lib/colosseum-renown.ts');
    });

    it('agrees with the run core on the ceiling, the break-even and the turn limit', () => {
        expect(COLOSSEUM_RUN_CEILING).toBe(runCeiling());
        expect(COLOSSEUM_TURN_LIMIT).toBe(colosseumTurnLimit(C.teamCap * 2));
        let purse = 0;
        let won: number | null = null;
        for (let bout = 0; bout < FINAL_BOUT && won === null; bout++) {
            purse += prizeFor(bout);
            if (purse > C.entryFee) won = bout + 1;
        }
        expect(COLOSSEUM_BREAK_EVEN).toBe(won);
    });

    it('lays the card out bout by bout, and control opens on turn 1 of each, as the manual says', () => {
        expect(COLOSSEUM_CARD_TABLE.rows).toHaveLength(C.bouts);
        expect(COLOSSEUM_CARD_TABLE.rows[FINAL_BOUT]![0]).toBe('The Final');
        const seeds = Array.from({ length: 40 }, (_, i) => i * 7919 + 1);
        COLOSSEUM_CARD_TABLE.rows.forEach((row, bout) => {
            expect(seeds.every(seed => hopInBell(seed, ladderRowFor(bout)) === 1)).toBe(true);
            expect(row).toHaveLength(COLOSSEUM_CARD_TABLE.headings.length);
            expect(row[5]).toBe(`${C.pits[bout]![0]} × ${C.pits[bout]![1]}`);
        });
    });

    it('describes every kit piece the run offers, by the name the game gives it', () => {
        expect(Object.keys(COLOSSEUM_KIT_PIECES).sort()).toEqual(OFFERED_KIT_TEMPLATES.map(t => t.id).sort());
        for (const [id, piece] of Object.entries(COLOSSEUM_KIT_PIECES)) {
            if (id === 'typeBoost' || id === 'tm') continue;
            expect(piece.name, id).toBe(enText(`story.colosseum.piece.${id}.name`).replace("'", '’'));
        }
    });

    it('lists every seed and orb the run can hold', () => {
        expect(COLOSSEUM_TOKEN_TABLE.rows.map(row => row[0])).toEqual(
            CONSUMABLE_IDS.map(id => enText(`story.colosseum.consumable.${id}.name`)),
        );
    });
});

describe('Shiny Pokémon (owner 2026-12-02)', () => {
    it('reads every shiny roll from BALANCE', () => {
        const odds = SHINY_TABLE.rows.map(row => row[1]);
        expect(odds).toEqual([
            oneIn(BALANCE.shinySpawnChance),
            oneIn(BALANCE.shinyBossChance),
            oneIn(BALANCE.legendaryShinyChance),
            'Always',
            'Always',
            oneIn(BALANCE.fishShinyChance),
            oneIn(BALANCE.fishShinyChanceSuperRod),
            expect.stringContaining(`${Math.round(BALANCE.colosseum.shinyChance[0]! * 1000) / 10}%`),
        ]);
        expect(oneIn(1 / 256)).toBe('1 in 256');
        expect(oneIn(1 / 1024)).toBe('1 in 1,024');
        const colosseum = SHINY_TABLE.rows.at(-1)![1];
        expect(colosseum).toContain(`${Math.round(BALANCE.colosseum.shinyChance[BALANCE.colosseum.bouts - 1]! * 1000) / 10}%`);
    });

    it('is a section of its own that a search for "shiny" finds, linked from the dungeon finds and the feature list', () => {
        const shiny = WIKI_SECTIONS.find(section => section.id === 'shiny')!;
        expect(shiny.title).toBe('Shiny Pokémon');
        expect(shiny.topics.some(topic => topic.table === SHINY_TABLE)).toBe(true);
        const links = WIKI_SECTIONS.flatMap(section => section.topics.flatMap(topic => topic.links ?? []));
        expect(links.filter(link => link.href === '/wiki#shiny').length).toBeGreaterThanOrEqual(2);
        expect(links.filter(link => link.href === '/wiki#where-pokemon-live').length).toBeGreaterThanOrEqual(2);
        const finder = WIKI_SECTIONS.find(section => section.id === 'where-pokemon-live')!;
        expect(finder.topics.filter(topic => topic.finder === 'spawn-finder')).toHaveLength(1);
    });
});

describe('wiki: Mega Evolution (player report 2026-12-03)', () => {
    const stoneRows = STONE_TABLE.rows.filter(([name]) =>
        Object.values(ITEM_REGISTRY).some(item => item.megaStone && item.name === name));

    it('names the dungeon menu row by the label the game gives it', () => {
        expect(MEGA_EVOLUTION_ROW).toBe(enText('dungeon.hud.buffer.kind.mega'));
        expect(MEGA_EVOLUTION_TEXT.join(' ')).toContain(`choose ${MEGA_EVOLUTION_ROW}`);
    });

    it('says what the code does: the leader, its own species, the turn, the rest of the run, Dragon Ascent', () => {
        const text = MEGA_EVOLUTION_TEXT.join(' ');
        expect(text).toContain('Only your leader can Mega Evolve');
        expect(text).toContain('own species only');
        expect(text).toContain('costs the turn');
        expect(text).toContain('rest of the expedition');
        expect(text).toContain('Dragon Ascent');
    });

    it('says a Mega stays on its member through a leader switch, and the stone coming off a partner ends it (owner 2026-12-20)', () => {
        const text = MEGA_EVOLUTION_TEXT.join(' ');
        expect(text).toContain('Switch leaders and it fights on as a Mega partner');
        expect(text).toContain('the whole team can be Mega at once');
        expect(text).toContain('Take the stone off any Mega, leader or partner');
        expect(text).toContain('has never led is not Mega');
        expect(text).not.toContain('the old leader goes back to its base form');
    });

    it('no longer claims a held stone makes its holder enter dungeons Mega Evolved', () => {
        expect(stoneRows.length).toBeGreaterThanOrEqual(40);
        for (const [name, line] of stoneRows) {
            expect(line, name).not.toMatch(/enters dungeons already Mega Evolved/);
            expect(line, name).toContain('leader holding it can Mega Evolve');
        }
        const sceptilite = stoneRows.find(([name]) => name === 'Sceptilite');
        expect(sceptilite?.[1]).toContain('Sceptile’s Mega Stone');
    });
});

describe('wiki: the items that change a form (doc 109)', () => {
    const page = (masks = true, mega = true) => formeItemTopics(true, masks, mega)[0];

    it('is on the page only while a boss drops them', () => {
        expect(formeItemTopics(false)).toEqual([]);
        const items = WIKI_SECTIONS.flatMap(section => section.topics).map(topic => topic.title);
        expect(items.includes(page().title)).toBe(BALANCE.formeItems.dropsEnabled);
    });

    it('names the menu row as the game does, the odds of BALANCE, and every item with its boss', () => {
        const text = page().paragraphs!.join(' ');
        expect(PRIMAL_REVERSION_ROW).toBe(enText('dungeon.hud.buffer.kind.primal'));
        expect(text).toContain(`choose ${PRIMAL_REVERSION_ROW}`);
        expect(text).toContain('a 10% chance, and win number 10');
        expect(page().table!.rows.map(row => [row[0], row[1], row[4]])).toEqual(HELD_FORMES.map(row => [
            row.itemName, row.species, DUNGEON_REGISTRY.find(def => def.boss.species === row.species)!.displayName,
        ]));
    });

    it('says nothing of Ogerpon’s masks until her boss drops them (doc 109 §11)', () => {
        const words = (topic: ReturnType<typeof page>) => JSON.stringify([topic.paragraphs, topic.table]);
        expect(words(page(false))).not.toMatch(/Ogerpon|Mask/);
        expect(page(false).table!.rows).toHaveLength(HELD_FORMES.filter(row => !row.mask).length);
        for (const row of HELD_FORMES.filter(held => held.mask)) {
            const dex = pmdGenerations.get(9).species.get(row.forme)!;
            expect(page().paragraphs!.at(-1)).toContain(`${dex.types.join('- and ')}-type with ${dex.abilities[0]}`);
            expect(page().table!.rows).toContainEqual([row.itemName, 'Ogerpon', row.itemName, 'All', 'Uproar Forest']);
        }
        const live = JSON.stringify(WIKI_SECTIONS.flatMap(section => section.topics));
        expect(live.includes('Wellspring Mask')).toBe(BALANCE.ogerponMasks.dropsEnabled);
    });
});

describe('wiki: Mega Zygarde (doc 114 §3.4)', () => {
    it('is on no page until its boss drops the stone', () => {
        expect(zygardeTopics(true, false).map(topic => topic.title)).toEqual(['Complete Zygarde']);
        expect(JSON.stringify(formeItemTopics(true, true, false))).not.toMatch(/Zygard/);
        const live = JSON.stringify(WIKI_SECTIONS.flatMap(section => section.topics));
        expect(live.includes('Zygardite')).toBe(BALANCE.zygardeMega.dropsEnabled);
    });

    it('on, says the rule with the game’s numbers and lists the stone with its boss', () => {
        const page = zygardeTopics(true, true)[1];
        const text = page.paragraphs!.join(' ');
        expect(page.title).toBe('Mega Zygarde');
        expect(text).toContain('only from its Complete Forme');
        expect(text).toContain(`${createEntityStats('Zygarde-Mega', 100).spAtk} Sp. Atk at level 100, where its Complete Forme has ${createEntityStats('Zygarde-Complete', 100).spAtk}`);
        expect(text).toContain('a 10% chance, and win number 10');
        expect(formeItemTopics(true, true, true)[0].table!.rows).toContainEqual(['Zygardite', 'Zygarde', 'Mega Zygarde', '', 'Southern Cavern']);
    });
});

describe('wiki: fusions (doc 113)', () => {
    it('are on no page until a boss drops the tools', () => {
        expect(fusionTopics(false)).toEqual([]);
        const live = JSON.stringify(WIKI_SECTIONS.flatMap(section => section.topics));
        for (const word of ['Fusing two Pokémon', 'DNA Splicers', 'N-Solarizer', 'N-Lunarizer', 'Dusk Mane', 'White Kyurem']) {
            expect(live.includes(word), word).toBe(BALANCE.fusions.dropsEnabled);
        }
    });

    it('on, say the rule with the game’s numbers, every move that changes, and each item with its boss', () => {
        const [page] = fusionTopics(true);
        const text = page.paragraphs!.join(' ');
        expect(text).toContain('Kyurem with Zekrom or Reshiram and Necrozma with Solgaleo or Lunala');
        expect(text).toContain('a 10% chance, and win number 10');
        for (const { moves } of FUSIONS) {
            for (const [plain, read] of Object.entries(moves)) expect(text).toContain(`${plain} becomes ${read}`);
        }
        expect(page.table!.rows).toEqual([
            ['DNA Splicers', 'Kyurem', 'Zekrom', 'Black Kyurem', 'Dragon and Ice', 'Teravolt', 'Vast Ice Mountain'],
            ['DNA Splicers', 'Kyurem', 'Reshiram', 'White Kyurem', 'Dragon and Ice', 'Turboblaze', 'Vast Ice Mountain'],
            ['N-Solarizer', 'Necrozma', 'Solgaleo', 'Dusk Mane Necrozma', 'Psychic and Steel', 'Prism Armor', 'Solar Cave'],
            ['N-Lunarizer', 'Necrozma', 'Lunala', 'Dawn Wings Necrozma', 'Psychic and Ghost', 'Prism Armor', 'Moonlit Courtyard'],
        ]);
    });
});

describe('wiki: Complete Zygarde (doc 114)', () => {
    it('is on the page only while Power Construct is on, and says its numbers', () => {
        expect(zygardeTopics(false)).toEqual([]);
        const [page] = zygardeTopics(true);
        const topics = WIKI_SECTIONS.flatMap(section => section.topics).map(topic => topic.title);
        expect(topics.includes(page.title)).toBe(BALANCE.zygardeComplete.enabled);
        const text = page.paragraphs!.join(' ');
        expect(text).toContain('with 50% of its HP or less');
        expect(text).toContain('557 at level 100, where the 50% Forme has 341');
        expect(text).toContain('No Pokémon has more than 999 HP');
    });
});

describe('wiki: the Mirror Ribbon (doc 111)', () => {
    it('is on the page only while it can be found', () => {
        expect(genderItemTopics(false)).toEqual([]);
        const [page] = genderItemTopics(true);
        const topics = WIKI_SECTIONS.flatMap(section => section.topics).map(topic => topic.title);
        expect(topics.includes(page.title)).toBe(BALANCE.genderItem.dropsEnabled);
        const tables = [HELD_TABLE, STONE_TABLE].flatMap(table => table.rows.map(row => row[0]));
        expect(tables).not.toContain('Mirror Ribbon');
    });

    it('says where it is found from the tables the game reads', () => {
        const text = genderItemTopics(true)[0].paragraphs!.join(' ');
        const stalls = Object.entries(EVOLUTION_STALL_DUNGEONS).filter(([, band]) => band === 'special');
        expect(stalls.length).toBeGreaterThan(0);
        for (const [id] of stalls) expect(text).toContain(DUNGEON_REGISTRY.find(def => def.id === id)!.displayName);
        expect(text).toContain('from 1,000 Poké');
        expect(text).toContain('in a Shiny Box or a Deluxe Box');
    });
});

describe('the wiki gaps players hit in #chat (dec7 pass, owner 2026-12-06)', () => {
    it('recomputes the Pokémon whose second damage ability the formula never reads', () => {
        const unread = new Map<string, string[]>();
        for (const species of pmdGenerations.get(9).species) {
            if (species.forme || species.num <= 0) continue;
            const abilities = eosAbilities(species.name);
            // One ability per side of a hit: a second one is unread only
            // where it acts on the side the first was chosen for.
            for (const side of ['attacker', 'defender'] as const) {
                const first = calcAbilityOf(abilities, side);
                for (const name of abilities) {
                    if (name === first || !isCalcAbility(name) || !calcAbilityActsOn(name, side)) continue;
                    if (PMD_ABILITY_EFFECTS[name]?.mechanic.kind !== 'smogonDamage') continue;
                    const key = `${name} after ${first}`;
                    const names = unread.get(key) ?? [];
                    if (!names.includes(species.name)) unread.set(key, [...names, species.name]);
                }
            }
        }
        const sorted = (rows: [string, readonly string[]][]) => Object.fromEntries(rows.map(([key, names]) => [key, [...names].sort()]));
        expect(sorted(DAMAGE_ABILITY_UNREAD.map(row => [`${row.ability} after ${row.first}`, row.species])))
            .toEqual(sorted([...unread]));
        expect(prose('abilities')).toContain('Aggressor is an IQ skill, not an ability');
        expect(IQ_TABLE.rows.find(row => row[0] === 'Aggressor')?.[3]).toBe('Works');
    });

    it('adds exactly the recruit bonuses the table lists, and nothing for IQ', () => {
        const data = { ...PMD_RECRUIT_DATA['zubat'] };
        const base = wildRecruitChance('zubat', 245, 1, PMD_RECRUIT_DATA, {}, {});
        expect(base).toBeCloseTo(Math.max(0, data.baseRate));
        const bow = getItemDef('friend_bow')!.held!.recruitBonus!;
        const all = wildRecruitChance('zubat', 245, 100, PMD_RECRUIT_DATA, {}, {
            rankBonus: RANK_TIERS.at(-1)!.recruitBonus, itemBonus: bow, iqBonus: FAST_FRIEND_RECRUIT_BONUS,
        });
        expect(all).toBeCloseTo(data.baseRate + recruitLevelBand(100) + RANK_TIERS.at(-1)!.recruitBonus + bow + FAST_FRIEND_RECRUIT_BONUS);
        // The Friend Bow is the one held item with a recruit bonus.
        expect(Object.values(ITEM_REGISTRY).filter(item => item.held?.recruitBonus).map(item => item.id)).toEqual(['friend_bow']);
        expect(RECRUIT_FACTOR_TABLE.rows.find(row => row[0] === 'Fast Friend')?.[2]).toContain('IQ groups B and H, from IQ 550');
        expect(RECRUIT_ALWAYS.length).toBeGreaterThan(0);
        expect(RECRUIT_FLAT.every(row => row.rate === 0.5)).toBe(true);
        expect(prose('recruitment')).toContain('IQ alone does not help');
    });

    it('writes which knockouts recruit from RECRUIT_KNOCKOUTS, the table recruit-knockouts.spec.ts plays through the engine', () => {
        const topic = section('recruitment').topics.find(t => t.title === 'What raises the recruit chance')!;
        expect(topic.bullets).toContain(RECRUIT_KNOCKOUT_LINE);
        expect(RECRUIT_KNOCKOUT_LINE).toBe(
            'Your leader’s knockout can recruit, whatever landed it: a move, a thrown item or regular attacks alone. ' +
            'A Pokémon that falls to your partner, a status such as poison or a trap never asks to join. ' +
            'Explorers of Sky has no regular-attack rule for recruiting either: there too, regular attacks alone change only the experience a foe pays.',
        );
        expect(topic.links).toContain(RECRUIT_EOS_SOURCE);
    });

    it('states the Trade Post price band as the Import stall’s own prices', () => {
        expect(MARKET_CONFIG.minPriceFactor).toBe(MARKET_CONFIG.importBuyback);
        expect(POST_TABLE.rows.find(row => row[0] === 'Item prices')?.[1]).toContain('From what the Import stall pays for it up to 2 times what the stall asks');
        expect(prose('trading-rescues')).not.toMatch(/starters, partners, raid prizes/);
        expect(prose('trading-rescues')).toContain('Persian’s bank');
    });

    it('says the Import stall’s limit on one item and the fee on Poké in a parcel, from the server’s numbers', () => {
        const rule = (name: string) => POST_TABLE.rows.find(row => row[0] === name)?.[1];
        expect(rule('Import stall limit')).toContain(`at most ${MARKET_CONFIG.importUnitsPerItemPerDay} of any one item each game day`);
        expect(rule('Parcel fee')).toContain(`${MARKET_CONFIG.parcelPokeFeeRate * 100}% of the Poké you send`);
        expect(rule('Parcel fee')).toContain(`a friend sent 1,000 Poké gets ${1000 - parcelPokeFeeFor(1000)}.`);
        expect(rule('Parcel fee')).toContain('a swap of goods costs nothing');
    });

    it('says what a party code is, and what needs an account', () => {
        expect(SHARE_CODE_LENGTH).toBe(6);
        for (const ch of ['0', 'O', '1', 'I']) expect(normalizeShareCode(`ABCDE${ch}`)).toBeNull();
        expect(normalizeShareCode('ab-cd ef')).toBe('ABCDEF');
        let r = 0;
        expect(generateShareCode(() => (r = (r + 0.37) % 1))).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
        expect(ACCOUNT_TABLE.rows.find(row => row[0] === 'Zosma, the public town')?.[1]).toBe('No');
        expect(section('multiplayer').topics.map(t => t.title)).toContain('Do I need an account?');
    });

    it('lists every regional form, and says only its own region’s Spring evolves into one', () => {
        expect(REGIONAL_FORM_TABLE.rows).toHaveLength(regionalFormNames().length);
        expect(regionalForm('Linoone-Galar')?.label).toBe('Galarian Linoone');
        const evolutionColumn = REGIONAL_FORM_TABLE.headings.indexOf('Evolution here');
        expect(REGIONAL_FORM_TABLE.rows.find(row => row[0] === 'Galarian Linoone')?.[evolutionColumn]).toBe(
            'From Zigzagoon-Galar at level 20. Into Obstagoon at level 35');
        expect(REGIONAL_EVOLVING).toContain('Linoone-Galar into Obstagoon at level 35');
        // Owner 2026-12-10 (#6340): a regional form's own line is open at every Spring.
        expect(REGIONAL_EVOLVING).toContain('Vulpix-Alola into Ninetales-Alola with a Luminous Ribbon');
        expect(REGIONAL_EVOLVING).toContain('Zigzagoon-Galar into Linoone-Galar at level 20');
        expect(REGIONAL_TRAVEL_ONLY).not.toContain('Ninetales-Alola');
        // Wave 1 (#6340): Vulpix-Alola lives in Mt. Faraway now, so Minecraft is no longer its only way in.
        expect(REGIONAL_TRAVEL_ONLY).not.toContain('Vulpix-Alola');
        // Discord 2026-12-10 (epic #84): every regional form has a Spring, so none is stuck.
        expect(REGIONAL_STUCK).toEqual([]);
        // The town's Spring still makes a Cubone the usual Marowak.
        expect(evolutionTargets('Cubone').map(t => t.toSpecies)).toEqual(['Marowak']);
        // The town's Spring reaches a regional form only from a form of the same region.
        for (const species of pmdGenerations.get(9).species) {
            for (const target of evolutionTargets(species.name)) {
                const into = regionalForm(target.toSpecies);
                if (into) expect(regionalForm(species.name)?.region, `${species.name} → ${target.toSpecies}`).toBe(into.region);
            }
        }
    });

    describe('where each regional form lives (owner: the wiki stays up to date with the spawn tables)', () => {
        const index = liveSpawnIndex(DUNGEON_SPAWN_TABLES);
        const rows = regionalFormNames().map(name => index.speciesByName.get(name)!);
        const homeColumn = REGIONAL_FORM_TABLE.headings.indexOf('Where it lives');

        it('copies every form’s dungeons from the live index, in quest order', () => {
            // A spawn row naming a regional form fails here until REGIONAL_FORM_DUNGEONS lists it.
            const live = Object.fromEntries(rows.filter(row => row.foundIn.length > 0)
                .map(row => [row.name, row.foundIn.map(place => place.dungeonId)]));
            expect(REGIONAL_FORM_DUNGEONS).toEqual(live);
        });

        it('names the dungeons in the table, else says the form travels here from Minecraft', () => {
            expect(homeColumn).toBeGreaterThan(0);
            REGIONAL_FORM_TABLE.rows.forEach((tableRow, i) => {
                const row = rows[i];
                expect(tableRow[1], row.name).toContain(row.name);
                expect(tableRow[homeColumn], row.name).toBe(row.foundIn.length > 0
                    ? listAnd(row.foundIn.map(place => index.dungeonById.get(place.dungeonId)!.name))
                    : 'Travels here from Minecraft');
            });
        });

        it('names Mt. Faraway as Alolan Vulpix’s home (owner, #6340 wave 1)', () => {
            const vulpix = REGIONAL_FORM_TABLE.rows.find(row => row[0] === 'Alolan Vulpix');
            expect(vulpix?.[homeColumn]).toBe('Mt. Faraway');
        });

        it('counts the forms in a dungeon and the forms only Minecraft brings, as the index does', () => {
            expect(REGIONAL_WILD_COUNT).toBe(rows.filter(row => row.foundIn.length > 0).length);
            expect(REGIONAL_TRAVEL_ONLY).toEqual(rows
                .filter(row => row.other.some(source => source.kind === 'travel' && source.only))
                .map(row => row.name));
            const text = prose('where-pokemon-live');
            expect(text).toContain(REGIONAL_HOMES_LINE);
            expect(REGIONAL_HOMES_LINE).toContain(REGIONAL_WILD_COUNT === 0
                ? 'No dungeon has a regional form yet.'
                : `${REGIONAL_WILD_COUNT === 1 ? 'One regional form lives' : `${REGIONAL_WILD_COUNT} regional forms live`} in a dungeon`);
            if (REGIONAL_TRAVEL_ONLY.length > 0) {
                expect(REGIONAL_HOMES_LINE).toContain(`${REGIONAL_TRAVEL_ONLY.length} of them come only that way`);
            }
            // The old claim is gone: a regional form may live in a dungeon now.
            expect(text).not.toContain('No dungeon, boss, raid, fishing spot or partner choice has one');
            expect(text).toContain(`${REGIONAL_EVOLVING.length} regional forms evolve further at the Luminous Spring`);
            expect(text.includes('into its regional evolution yet')).toBe(REGIONAL_STUCK.length > 0);
        });
    });

    it('drops the registered-Pokémon note once the Guild Register takes regional forms (#6996)', () => {
        expect(REGIONAL_REGISTER_PENDING).toBe(false);
        const topic = section('where-pokemon-live').topics.find(t => t.title === 'Regional forms');
        expect(topic?.note).toBeUndefined();
        expect(allProse()).not.toContain('cannot evolve from a usual form into a regional one');
    });

    it('gives the Guild Register its own section, linked from the contents', () => {
        expect(section(REGISTER_SECTION_ID).title).toBe('The Guild Register');
        expect(SEAL_TABLE.rows.find(row => row[0] === 'Traveling to the Minecraft server')?.slice(1))
            .toEqual(['Yes, from storage, holding nothing, and never your starter or partner', 'No']);
        const links = section('features').topics.flatMap(topic => topic.links ?? []).map(link => link.href);
        expect(links).toContain(`/wiki#${REGISTER_SECTION_ID}`);
    });
});

describe('rank points by source (#6139 audit)', () => {
    const row = (source: string): readonly string[] => RP_SOURCE_TABLE.rows.find(r => r[0].startsWith(source))!;
    const span = (low: number, high: number): string => (low === high ? String(low) : `${low}–${high}`);

    it('gives each board star the range its own roll reaches, by the payout formula', () => {
        const T = BOARD_REWARD_TUNING;
        const stars = [1, 2, 3, 4, 5] as const;
        expect(Object.keys(T.base).map(Number)).toEqual([...stars]);
        for (const star of stars) {
            const base = T.base[star].rp;
            // The shallowest floor at the lowest step, and at the highest the
            // last floor of the longest dungeon with that many stars: never the
            // mission schema's cap (99), which only a player rescue reaches.
            const deepest = Math.max(...DUNGEON_REGISTRY.filter(def => boardDifficultyFor(def.index) === star).map(def => def.floors));
            // Multiplied in the payout's own order: 2★ on B24F is an exact half before rounding.
            const pay = (floor: number, step: number): number => Math.round(base * ((1 + (floor - 1) * T.floorDepthBonus) * (1 + step)));
            const low = pay(MIN_BOARD_TARGET_FLOOR, Math.min(...T.jitterSteps));
            const high = pay(deepest, Math.max(...T.jitterSteps));
            expect(boardRpRange(star), `${star}★`).toEqual([low, high]);
            expect(row(`A bulletin board job, ${star} star`)[1]).toBe(span(low, high));
        }
        // Today's numbers, so a retune or a longer dungeon is read again here.
        expect(boardRpRange(1)).toEqual([10, 26]);
        expect(boardRpRange(5)).toEqual([143, 2370]);
        expect(row('A bulletin board job, 1 star')[2]).toContain('plus 12% for each floor below the first');
        expect(row('A bulletin board job, 1 star')[2]).toContain('from 15% less to 25% more');
    });

    it('says what each special job on the board asks for', () => {
        const words: Record<MissionVariant, string> = {
            'bodyguard': 'A client to guard',
            'treasure-hunt': `A client’s treasure is a ${getItemDef(TREASURE_HUNT_BOX_ID)!.name}`,
            'thief': 'A thief runs',
            'monster-house': 'An outlaw with a gang',
            'impostor': 'An outlaw in disguise',
        };
        const bullets = section('rank').topics.find(t => t.title === 'The bulletin board')!.bullets!;
        for (const [variant, start] of Object.entries(words)) {
            expect(bullets.filter(line => String(line).startsWith(start)), variant).toHaveLength(1);
        }
    });

    it('says how deep a daily job goes and what depth pays, by the numbers the board rolls', () => {
        const board = section('rank').topics.find(t => t.title === 'The bulletin board')!;
        const [reach, unlock, pay] = board.keyedBullets!.map(line => resolveWikiText(line, enInstant));
        expect(board.keyedBullets).toHaveLength(3);
        expect(reach).toContain('from B2F down to the last one before the boss. About 67% of them');
        expect(unlock).toContain(`The deepest go down to B${MAX_DUNGEON_FLOORS}F.`);
        expect(pay).toContain('adds 12% of the job’s base pay');
        expect(pay).toContain('a 5-star job pays 2220 Poké and 222 points on B5F, and 18960 Poké and 1896 points on B98F.');
    });

    it('holds every notice on a quarter of real boards inside its star’s range, whatever its kind', () => {
        const kinds = new Set<string>();
        for (let day = 0; day < 90; day++) {
            const date = new Date(Date.parse(BOARD_DEEP_FLOORS_FROM_DAY) + day * 86_400_000).toISOString().slice(0, 10);
            for (const notice of generateDailyBoard(date)) {
                const [low, high] = boardRpRange(notice.difficulty as BoardDifficulty);
                expect(notice.reward.rp, notice.id).toBeGreaterThanOrEqual(low);
                expect(notice.reward.rp, notice.id).toBeLessThanOrEqual(high);
                kinds.add(notice.type);
            }
        }
        expect(kinds.size).toBe(5);
    });

    it('reads side quests, rescues, first clears and theft from the code that pays them', () => {
        const quests = STORY_QUESTS.map(q => q.reward.rp);
        expect(SIDE_QUEST_RP).toEqual([Math.min(...quests), Math.max(...quests)]);
        expect(SIDE_QUEST_RP).toEqual([20, 150]);
        expect(row('A side quest')).toEqual([`A side quest (${STORY_QUESTS.length} of them)`, '20–150', expect.any(String)]);
        expect(RESCUE_REWARD_RP).toBe(RP_AWARDS.playerRescue);
        expect(row('Rescuing another player')[1]).toBe(`30–${rescueRewardRp(MAX_DUNGEON_FLOORS)}`);
        expect(row('Rescuing another player')[1]).toBe('30–379');
        expect(row('Rescuing another player')[2]).toBe(
            `30 on the first floor, plus ${Math.round(BOARD_REWARD_TUNING.floorDepthBonus * 100)}% for each floor below it that the fallen team waits on, rounded to whole points: ${rescueRewardRp(10)} on B10F, 379 on B98F. The same for an SOS from the board and for a rescue code, at any stars.`);
        const clears = DUNGEON_REGISTRY.map(def => firstClearRp(dungeonLevel(def.index)));
        expect(FIRST_CLEAR_RP).toEqual([Math.min(...clears), Math.max(...clears)]);
        expect(row('Clearing a dungeon')[1]).toBe(span(...FIRST_CLEAR_RP));
        expect(row('Clearing a dungeon')[2]).toBe(`${RP_AWARDS.firstClearBase}, plus 1 for every ${RP_AWARDS.firstClearDlDivisor} dungeon levels. Clearing it again pays nothing.`);
        expect(row('Stealing')[1]).toBe(`Minus up to ${BALANCE.kecleonTheftRpPenaltyCap}`);
    });

    it('puts the sources and the ladder in “The ladder”, and the ladder says what each rank opens', () => {
        const ladder = section('rank').topics.find(t => t.title === 'The ladder')!;
        expect(ladder.table).toBe(RP_SOURCE_TABLE);
        expect(ladder.extraTable).toBe(RANK_TABLE);
        expect(RANK_TABLE.headings).toEqual(expect.arrayContaining(['Bag slots', 'Recruit bonus', 'Trade Post stalls']));
        expect(RANK_TABLE.headings.some(h => h.startsWith('Kangaskhan storage'))).toBe(true);
    });
});

describe('rescues spelled out (#6139 audit)', () => {
    const rescues = (): WikiTopic => section('rank').topics.find(t => t.title === 'Rescues')!;
    const codes = (): WikiTopic => section('rank').topics.find(t => t.title === 'Rescue codes')!;
    const sides = (when: string): readonly string[] => RESCUE_SIDES_TABLE.rows.find(row => row[0] === when)!;

    it('draws the SOS as a diagram, collapse to revived, and the code path after it', () => {
        expect(rescues().diagram).toBe(SOS_STEPS);
        expect(SOS_STEPS.steps.map(step => step.label)).toEqual([
            'The team collapses', 'Post an SOS', 'A rescuer takes it', 'Into the same dungeon', 'They reach your team', 'Your team is revived',
        ]);
        expect(SOS_STEPS.steps[1].detail).toMatch(/^Signed in/);
        const order = section('rank').topics.map(t => t.title);
        expect(order.indexOf('Rescue codes')).toBe(order.indexOf('Rescues') + 1);
        expect(codes().diagram).toBe(RESCUE_CODE_STEPS);
        expect(RESCUE_CODE_STEPS.steps[1].detail).toContain(`${RESCUE_CODE_LENGTH} letters and digits`);
        expect(RESCUE_CODE_LENGTH).toBe(20);
        expect(codes().difference).toMatch(/Wonder Mail/);
    });

    it('pays the rescuer what a board rescue and a code rescue really pay', () => {
        const job = { id: 7, dungeonId: 'tiny-woods', dungeonIndex: 1, floor: 3, seed: 's', teamName: 'T', leaderSpecies: 'Pikachu', status: 'claimed', createdAt: '' } as RescueJob;
        const mission = rescueJobToMission(job);
        expect(mission.reward.money).toBe(0);
        expect(mission.reward.rp).toBe(rescueRewardRp(3));
        expect(sides('When the rescue lands')[2]).toMatch(/^Rank points by how deep your team fell \(30 on the first floor, plus 12% for each floor/);
        expect(sides('When the rescue lands')[2]).toContain('No Poké.');
        // Each rung of the ladder, once, earliest first.
        expect([...new Set(RESCUE_REWARD_ITEMS)].map(id => getItemDef(id)!.name)).toEqual(['Reviver Seed', 'Max Elixir', 'Protein', 'Joy Seed']);
        expect(RESCUE_ITEM_TEXT).toMatch(/^Reviver Seed, Max Elixir, Protein and Joy Seed, better the further/);
        expect(BALANCE.reviverSeedSupply.rescueSeedOneIn).toBe(3);
        expect(RESCUE_ITEM_TEXT).toContain('the Reviver Seed comes one rescue in 3, and a Max Elixir otherwise');
        const firstRung = Array.from({ length: 300 }, (_, i) => rescueRewardItem(1, `player-rescue-${i}`));
        expect(new Set(firstRung)).toEqual(new Set(['reviver_seed', BALANCE.reviverSeedSupply.rescueStandInItem]));
        expect(rescueRewardItem(5, 'x')).toBe('joy_seed');
    });

    it('holds the fallen team’s side to the board’s expiry, the thank-you cap and the collapse cut', () => {
        expect(SOS_HOURS).toBe(48);
        expect(sides('If nobody comes')[1]).toContain('After 48 hours the SOS expires.');
        expect(RESCUE_THANKS_POKE_CAP).toBe(1_000);
        expect(sides('After the rescue')[1]).toContain('up to 1,000 Poké');
        expect(BALANCE.collapseMoneyLossPct).toBe(1);
        expect(BALANCE.collapseItemLossPct).toBe(0.5);
        expect(COLLAPSE_COST_TEXT).toBe('all the Poké you carried when it fell and 50% of every stack in the bag, rounded against you. What is left of the bag goes to storage');
        // "Rounded against you": a stack of 3 keeps 1.
        expect(applyCollapseItemLoss([{ itemId: 'oran_berry', qty: 3, stickyQty: 0 }]).inventory[0].qty).toBe(1);
    });

    describe('held items a collapse takes (owner, 2027-01-02)', () => {
        it('are told in one place, and nowhere while the switch is off', () => {
            expect(heldItemLossBullets(false)).toEqual([]);
            expect(BALANCE.collapseTakesHeldItems).toBe(false);
            expect(JSON.stringify(WIKI_SECTIONS)).not.toContain('Ending a run” under');
            const [rule, forms, rescue] = heldItemLossBullets(true);
            expect(rule).toContain('Each held item has a 50% chance of being lost');
            expect(forms).toContain('You never lose a Pokémon');
            expect(rescue).toContain('While your team waits for a rescue nothing is lost');
        });

        it('are pointed to from there, by the topic\'s own title', () => {
            expect(WIKI_SECTIONS.find(({ id }) => id === 'exploring')).toMatchObject({ title: 'Dungeons & town', topics: expect.arrayContaining([expect.objectContaining({ title: 'Ending a run' })]) });
            const WHERE = 'see “Ending a run” under Dungeons & town';
            expect(collapseCostText(true)).toBe(`all the Poké you carried when it fell and 50% of every stack in the bag, rounded against you, and maybe what it was holding (${WHERE}). What is left of the bag goes to storage`);
            expect(formeItemText(true).at(-1)).toBe(`Foes cannot steal it or knock it off. A team that falls can lose it (${WHERE}). It cannot be sold, traded or listed on the market.`);
            expect(formeItemText(false).at(-1)).toContain('it is not lost when the team falls');
        });
    });

    it('says who finds a shortcut, where and how far, only while they are on (doc 105 §10)', () => {
        expect(rescueShortcutBullets(false)).toEqual([]);
        expect(rescueShortcutSources(false)).toEqual([]);
        const lines = rescueShortcutBullets(true);
        expect(lines).toEqual([
            'On a rescue deeper than B20F, in a dungeon you have cleared, a team sometimes finds a shortcut at the stairs. It skips 10 to 20 floors. You always walk at least half of the way.',
            'You find shortcuts from Diamond rank up, or at any rank in a dungeon you have cleared 10 times. There is one chance for every 20 floors above the rescue, and each is 25% to start with. Every rank above Diamond adds 5 points, and so do every 5 clears of that dungeon after the first 10, up to 50%.',
            'In a party, everybody must have cleared the dungeon, and the rank and clears of the player who set out count. A dungeon you cleared before the game began to count starts at 1 clear.',
        ]);
        // The words the table's numbers stand for, held to the rule itself.
        expect([20, 21].map(rescueShortcutMaxSkipped)).toEqual([0, 10]);
        for (let floor = 1; floor <= 99; floor++) expect(rescueShortcutMaxSkipped(floor), `B${floor}F`).toBeLessThan(floor / 2);
        const [source] = rescueShortcutSources(true);
        expect(existsSync(join(cwd(), source)), source).toBe(true);

        const { enabled } = BALANCE.rescueShortcuts;
        for (const line of lines) expect(rescues().bullets?.includes(line), line).toBe(enabled);
        expect(section('rank').sources.includes(source)).toBe(enabled);
        expect(JSON.stringify(WIKI_SECTIONS).includes('finds a shortcut')).toBe(enabled);
    });

    it("gives the Pit's rest floors their range and the relearner there his limits, while they are on (doc 97)", () => {
        const { minGapFloors, maxGapFloors, foesAfterRest, relearnCost, movesPerRun, maxMovePower, enabled } = BALANCE.pitRest;
        expect(PIT_REST_BULLETS).toHaveLength(enabled ? 1 : 0);
        expect(PIT_TUTOR_PARAGRAPHS).toHaveLength(enabled ? 1 : 0);
        const [rest = ''] = PIT_REST_BULLETS;
        const [tutor = ''] = PIT_TUTOR_PARAGRAPHS;
        expect(rest).toContain(`Every ${minGapFloors} to ${maxGapFloors} floors`);
        expect(rest).toContain(`${foesAfterRest} times as many`);
        expect(tutor).toContain(`${relearnCost} Poké`);
        expect(tutor).toContain(`power ${maxMovePower} or less`);
        expect(tutor).toContain(`can buy ${movesPerRun} in one run`);
        expect(tutor).toContain('for that run only');
        const pages = JSON.stringify(WIKI_SECTIONS);
        for (const line of [rest, tutor]) expect(pages).toContain(line);
    });

    const pitTopic = () => section('exploring').topics.find(t => t.title === 'The Pit, the raid and the board')!;

    it("names the relearner in the Pit's own topic, with his price, his limit and how long a move lasts (doc 97 §3)", () => {
        const { relearnCost, movesPerRun, enabled } = BALANCE.pitRest;
        expect(PIT_KEEPER_BULLETS).toHaveLength(enabled ? 1 : 0);
        for (const line of [...PIT_REST_BULLETS, ...PIT_KEEPER_BULLETS]) expect(pitTopic().bullets).toContain(line);
        if (!enabled) return;
        const [keeper] = PIT_KEEPER_BULLETS;
        expect(keeper).toContain(`for ${relearnCost.toLocaleString('en')} Poké from what you carry`);
        expect(keeper).toContain(`can buy ${movesPerRun} ${movesPerRun === 1 ? 'move' : 'moves'} a run`);
        expect(keeper).toContain('for that run only');
        // Which moves he sells is said once, with the other relearning.
        expect((pitTopic().links ?? []).map(l => l.href)).toContain('/wiki#party');
        expect(section('party').topics.flatMap(t => t.paragraphs ?? [])).toContain(PIT_TUTOR_PARAGRAPHS[0]);
    });

    it('tells who guards the stairs every ten floors of the Pit, only while they are switched on (doc 103 §2)', () => {
        const rule = BALANCE.pitMiniBoss;
        expect(pitMiniBossBullets({ ...rule, enabled: false })).toEqual([]);
        const lines = pitMiniBossBullets({ ...rule, enabled: true });
        const [where, who, shut, joins, rest] = lines;
        // The panel's first sentence, word for word, then the trials it leaves out.
        const [panel, pays] = enText('dungeon_select.info.pit_rule.mini_boss')
            .replace('{{interval}}', String(rule.intervalFloors)).replace('{{poke}}', String(rule.poke)).split('. ');
        expect(where.startsWith(`${panel}, except on every 50th floor`)).toBe(true);
        expect(isPitMiniBossFloor(PIT_BOSS_INTERVAL, { ...rule, enabled: true })).toBe(false);
        expect(who).toContain(`up to ${pitMiniBossLevel(10) - pitEnemyLevel(10)} levels over what the depth gives`);
        expect(shut).toContain('shut until the mini boss is beaten');
        // Both name what one pays: "an item" is one draw (`BALANCE.pitMiniBoss.items`)
        expect(rule.items).toBe(1);
        for (const text of [pays, shut]) expect(text).toContain(`${rule.poke} Poké and an item`);
        expect(joins).toContain('asks to join');
        expect(rest).toContain('skip a mini boss’s floor');
        const inTopic = (pitTopic().bullets ?? []).filter(line => lines.includes(line));
        expect(inTopic).toEqual(lines);
        expect(section(REGISTER_SECTION_ID).topics.flatMap(t => t.paragraphs ?? []).join()).toContain(`any other floor of the Pit${pitMiniBossSealWords()}, a catch`);
        expect(pitMiniBossSealWords()).toContain('counts as a boss');
        // A run has them in the order of the day alone
        const orderSwitch: { enabled: boolean } = BALANCE.pitOrder;
        const shipped = orderSwitch.enabled;
        try {
            orderSwitch.enabled = false;
            expect(pitMiniBossBullets({ ...rule, enabled: true })).toEqual([]);
            expect(pitMiniBossSealWords()).toBe('');
        } finally {
            orderSwitch.enabled = shipped;
        }
    });

    it('tells of the order of the day and a shiny’s level in it only while it is switched on (doc 106 §7)', () => {
        const { enabled } = BALANCE.pitOrder;
        expect(pitOrderBullets(false)).toEqual([]);
        const [order, ...more] = pitOrderBullets(true);
        expect(more).toEqual([]);
        expect(order).toMatch(/^Every day the Pit has a new order of dungeons, the same for everybody\. .* keeps the order of the day it began on\./);
        expect(pitTopic().bullets?.includes(order)).toBe(enabled);

        expect(pitShinyLevelWords(false)).toBe('at the level of the dungeon that floor copies');
        expect(pitShinyLevelWords(true)).toBe('at a low level that goes up as you go deeper');
        const wiki = JSON.stringify(WIKI_SECTIONS);
        expect(wiki.split(pitShinyLevelWords(enabled))).toHaveLength(3);
        expect(wiki).not.toContain(pitShinyLevelWords(!enabled));
    });

    it("prints the Pit's faint song chance as the 0.1% it is, never a rounded 0%", () => {
        const song = pitTopic().bullets?.filter(line => line.includes('sing Perish Song as it goes down')) ?? [];
        expect(song).toHaveLength(1);
        expect(song[0]).toContain('has a 0.1% chance to sing');
        expect([0.001, 0.0025, 0.004, 0.0004, 0, 0.01, 0.034, 0.125, 1].map(percent))
            .toEqual(['0.1%', '0.25%', '0.4%', '0.04%', '0%', '1%', '3.4%', '12.5%', '100%']);
    });

    it('explains the move picker at the gate by its button, its limits and whose pick it is (doc 97 §4)', async () => {
        for (const line of PIT_PICKER_BULLETS) expect(pitTopic().bullets).toContain(line);
        const [picker, kept] = PIT_PICKER_BULLETS;
        expect(picker).toContain(enText('set_out.pit_moves.open'));
        expect(picker).toContain(`up to ${MAX_MOVES} moves for each team member, for free`);
        expect(picker).toContain(`can know by level ${PIT_ENTRY_LEVEL}`);
        expect(picker).toContain(`knows ${MAX_MOVES} moves or fewer by then has nothing to choose`);
        const sheet = (count: number) => ({ learnable: Array.from({ length: count }, (_, i) => `Move ${i}`), usual: [], pick: null });
        expect([MAX_MOVES, MAX_MOVES + 1].map(count => hasPitMoveChoice(sheet(count)))).toEqual([false, true]);
        expect(kept).toContain('each player picks for their own Pokémon');

        // The rule the run enters by: the pick, else its own moves when it could know them all, else the level's.
        const learnable = ['Growl', 'Tackle', 'Leer', 'Ember', 'Scratch'];
        const copyMoves = async (moves: string[], pick: string[] | null) =>
            (await pitCopyOf(
                { id: 'mine', species: 'Charmander', level: 40, moves } as PmdRosterEntry, undefined,
                async () => ['Scratch', 'Growl'], PIT_ENTRY_LEVEL, async () => learnable, () => pick,
            )).moves;
        expect(await copyMoves(['Flamethrower'], ['Ember', 'Leer'])).toEqual(['Ember', 'Leer']);
        expect(await copyMoves(['Ember', 'Tackle'], null)).toEqual(['Ember', 'Tackle']);
        expect(await copyMoves(['Flamethrower', 'Tackle'], null)).toEqual(['Scratch', 'Growl']);
        expect(pickedPitMoves(learnable.slice(0, MAX_MOVES), learnable)).toHaveLength(MAX_MOVES);
        expect(pickedPitMoves(learnable, learnable)).toBeNull();
    });

    it('says what a waiting team cannot do, and that the Pit stays open', () => {
        const text = topicProse(rescues()).join(' ');
        expect(text).toContain('you cannot set out on a new expedition, join the weekly raid, follow your party into a dungeon or spar in the dojo');
        expect(text).toContain('The Pit stays open.');
        expect(text).toContain('cannot take jobs or rescues from the board');
        expect(text).toContain('cannot be changed once the SOS is up');
    });
});

describe('the Guild Register, step by step (#6139 audit)', () => {
    const register = (): WikiSection => section(REGISTER_SECTION_ID);

    it('adds the steps as a diagram after the seven ways in', () => {
        const titles = register().topics.map(t => t.title);
        expect(titles.indexOf('How to register, step by step')).toBe(titles.indexOf('How a Pokémon gets registered') + 1);
        const steps = register().topics.find(t => t.title === 'How to register, step by step')!;
        expect(steps.diagram).toBe(REGISTER_STEPS);
        expect(REGISTER_STEPS.steps[0].label).toBe('Sign in');
        expect(REGISTER_STEPS.steps.map(step => step.label)).toContain('You choose the ones that join you');
        const ways = register().topics.find(t => t.title === 'How a Pokémon gets registered')!;
        expect(ways.paragraphs![0]).toMatch(/^Seven kinds/);
        expect(ways.bullets).toHaveLength(7);
    });

    it('never says the seal sells a Pokémon at the Post, and names the Minecraft rules', () => {
        expect(register().inShort![1]).not.toMatch(/Trade Post/);
        expect(SEAL_TABLE.rows.some(row => /Trade Post/.test(row[0]))).toBe(false);
        const anchors = { heroRosterId: 'hero', partnerRosterId: 'partner' };
        const base = { id: 'x', registered: true, partySlot: -1, heldItem: null } as unknown as Parameters<typeof minecraftSendBlock>[0];
        expect(minecraftSendBlock(base, anchors, fusionLinks([]))).toBeNull();
        expect(minecraftSendBlock({ ...base, id: 'hero' }, anchors, fusionLinks([]))).toBe('anchor');
        expect(minecraftSendBlock({ ...base, partySlot: 0 }, anchors, fusionLinks([]))).toBe('in-party');
        expect(minecraftSendBlock({ ...base, heldItem: 'oran_berry' }, anchors, fusionLinks([]))).toBe('holding');
    });

    it('keeps a day\'s places and the last day to register from the registration config', () => {
        expect(prose(REGISTER_SECTION_ID)).toContain(`you choose share ${REGISTRATION_CONFIG.registersPerDay} places a day`);
        expect(prose(REGISTER_SECTION_ID)).toContain(`that you choose, up to ${REGISTRATION_CONFIG.ordinaryBossesPerDay} a day`);
        expect(prose(REGISTER_SECTION_ID)).toContain(`every ${REGISTRATION_CONFIG.pitFloorInterval}th floor of the Pit`);
        expect(prose(REGISTER_SECTION_ID)).toContain(`can be registered for ${REGISTRATION_CONFIG.receiptWindowMs / 86_400_000} days`);
        expect(prose(REGISTER_SECTION_ID)).toContain('a recruit that joined a guest stays unregistered');
    });
});

describe('Spinda’s Café', () => {
    const R = BALANCE.restaurant;
    const text = (): string => `${section('cafe').summary} ${prose('cafe')}`;

    it('names every dish, doneness band and station as the game does', () => {
        expect(Object.keys(CAFE_DISH_NAMES).sort()).toEqual(RECIPES.map(dish => dish.id).sort());
        for (const dish of RECIPES) expect(CAFE_DISH_NAMES[dish.id], dish.id).toBe(enText(dish.nameKey));
        for (const band of RECIPES.flatMap(dish => dish.doneness ?? [])) {
            expect(CAFE_DONENESS_NAMES[band], band).toBe(enText(`story.restaurant.doneness.${band}`).toLowerCase());
        }
        for (const [kind, name] of Object.entries(CAFE_STATION_NAMES)) {
            expect(name, kind).toBe(enText(`story.restaurant.station.${kind}`).toLowerCase());
        }
    });

    it('builds the dish table from the recipes: level, stations, steps, doneness and pay', () => {
        expect(CAFE_DISH_TABLE.rows).toHaveLength(RECIPES.length);
        for (const dish of RECIPES) {
            const row = CAFE_DISH_TABLE.rows.find(([name]) => name === CAFE_DISH_NAMES[dish.id])!;
            expect(row, dish.id).toBeDefined();
            const [, level, stations, method, steps, pay] = row;
            expect(level, dish.id).toBe(String(dish.tier));
            for (const kind of dishStations(dish)) {
                expect(stations.toLowerCase(), dish.id).toContain(CAFE_STATION_NAMES[kind as keyof typeof CAFE_STATION_NAMES]);
            }
            for (const vessel of dishVessels(dish)) expect(stations, dish.id).toContain(`a ${vessel}`);
            for (const step of dishIngredients(dish)) expect(method, dish.id).toContain(ingredientName(step.item));
            expect(method.toLowerCase().includes('chop'), dish.id).toBe(dishIngredients(dish).some(step => step.via.includes('chop')));
            if (isTimedDish(dish)) {
                const times = R.doneness[dish.id];
                for (const [i, band] of dish.doneness.entries()) {
                    expect(method, dish.id).toContain(`${CAFE_DONENESS_NAMES[band]} at ${times.bandSeconds[i]} s`);
                }
                expect(method, dish.id).toContain(`burnt at ${times.burnSeconds} s`);
            }
            expect(steps, dish.id).toBe(String(dishSteps(dish)));
            expect(pay, dish.id).toBe(`${dish.basePay} P`);
            for (const cell of row) expect(cell, dish.id).not.toMatch(/_/);
        }
        // Sorted by the café level that opens each dish.
        const levels = CAFE_DISH_TABLE.rows.map(row => Number(row[1]));
        expect(levels).toEqual([...levels].sort((a, b) => a - b));
    });

    it('lists every lobby setting with the lobby’s own labels and the star lift', () => {
        const A = R.assist;
        expect(CAFE_ASSIST_TABLE.rows).toHaveLength(A.patience.length + A.speed.length + A.burn.length);
        const settings = [
            { key: 'patience', mults: A.patience, lifts: A.patienceStarLift },
            { key: 'speed', mults: A.speed, lifts: A.speedStarLift },
            { key: 'burn', mults: A.burn, lifts: A.burnStarLift },
        ] as const;
        for (const { key, mults, lifts } of settings) {
            const rows = CAFE_ASSIST_TABLE.rows.filter(row => row[0] === enText(`story.restaurant.lobby.assist.${key}`));
            expect(rows, key).toHaveLength(mults.length);
            mults.forEach((mult, i) => {
                expect(rows[i][1], `${key} ${i}`).toBe(enText(`story.restaurant.lobby.assist.${key}${i}`));
                // Relaxed patience switches the stars to dishes served (`starsFor`); every other choice lifts them.
                if (key === 'patience' && mult === 0) expect(rows[i][3]).toMatch(/dishes served/);
                else expect(rows[i][3], `${key} ${i}`).toBe(`×${lifts[i]}`);
            });
        }
        expect(CAFE_ASSIST_TABLE.rows.find(row => row[1] === 'Off')?.[2]).toBe('Nothing burns');
    });

    it('says how to start a shift, from the door, the card and the chef’s table', () => {
        const prose = text();
        expect(prose).toContain(`It opens after ${townFeatureOpens('restaurant')}.`);
        expect(prose).toContain(`New run starts a run of ${R.run.days} days on your own.`);
        expect(prose).toContain(`a ${R.tutorial.seconds}-second solo shift cooking ${R.tutorial.menu.map(id => CAFE_DISH_NAMES[id]).join(' and ')}`);
        // The first shift is relaxed: nobody walks out.
        expect(R.assist.patience[R.tutorial.patienceAssist]).toBe(0);
        expect(prose).toContain('where nobody walks out');
        expect(prose).toContain(`a menu of ${BALANCE.restaurantLobby.menuMin} to ${BALANCE.restaurantLobby.menuMax} dishes`);
        expect(prose).toContain(`Up to ${R.maxChefs} chefs`);
    });

    it('quotes the kitchen’s numbers from BALANCE', () => {
        const prose = text();
        expect(lostLimit(2)).toBe(lostLimit(1) + 1);
        expect(prose).toContain(`A day is lost once ${lostLimit(1)} customers walk out, one more for each extra chef.`);
        expect(prose).toContain(`waits ${R.patience.queue} seconds in line, ${R.patience.order} to order and ${R.patience.food} for its food, ${R.patience.foodPerTier} more`);
        expect(prose).toContain(`A finished pot burns after ${R.potDoneWindowSeconds} seconds, a pan after ${R.panDoneWindowSeconds}.`);
        expect(prose).toContain(`up to ${R.run.menuMax}.`);
        expect(prose).toContain(`held for ${R.leaveGraceMs / 1000} seconds`);
        expect(prose).toContain(`It pays ×${R.specialPayMult} and is ordered ${R.specialOrderWeight} times as often`);
        // A timed dish a band off pays half and holds the combo; two off pays nothing.
        expect(R.donenessPayByMiss.slice(0, 3)).toEqual([1, 0.5, 0]);
        expect(prose).toContain('a timed dish pays half. Two bands off, it pays nothing.');
        for (const dish of RECIPES.filter(d => isTimedDish(d))) expect(prose).toContain(CAFE_DISH_NAMES[dish.id]);
    });

    it('quotes stars and pay from BALANCE and the run’s own functions', () => {
        const prose = text();
        expect(prose).toContain(`a tip of up to ${Math.round(R.tipFraction * 100)}% of that`);
        expect(prose).toContain(`raises the combo by ×${R.comboStepTenths / 10}, from ×${R.comboStartTenths / 10} up to ×${R.comboMaxTenths / 10}`);
        expect(cafeStarTeamShare(R.maxChefs)).toBe(1);
        expect(prose).toContain(`alone they are ${Math.round(cafeStarTeamShare(1) * 1000) / 10}% of a full kitchen’s`);
        for (const id of R.starGrantPool) expect(prose).toContain(getItemDef(id)!.name);
        expect(prose).toContain(`need ${R.levelStars.slice(1).slice(0, -1).join(', ')} and ${R.levelStars[R.levelStars.length - 1]} stars in all`);
        expect(prose).toContain(`Surviving all ${R.run.days} days adds a bonus that brings the run to ×${R.run.completeMult}`);
        // The party split, read back through `budgetedShare`.
        for (let chefs = 2; chefs <= R.maxChefs; chefs++) {
            expect(budgetedShare(1200, chefs, 0)).toBe(Math.round((1200 / chefs) * R.partyBonus[chefs - 1]));
            expect(prose).toContain(`×${R.partyBonus[chefs - 1]} for ${chefs} chefs`);
        }
        expect(prose).toContain(`reach ${R.run.fullPayPokePerDay.toLocaleString('en')} Poké in a game day, and half above`);
        expect(R.softCapPayMult).toBe(0.5);
        expect(prose).toContain('A run you leave early has nothing more to pay');
    });
});

describe('Fishing at Whiscash Pond', () => {
    const text = (): string => `${section('fishing').summary} ${prose('fishing')}`;

    it('calls the pond by the game’s own name everywhere', () => {
        expect(enText('story.fishing.ui.title')).toBe('Whiscash Pond');
        expect(section('fishing').summary).toContain('Whiscash Pond');
        expect(TOWN_FEATURE_TABLE.rows.find(([place]) => place === 'Whiscash Pond')).toBeDefined();
        const features = section('features').topics.flatMap(topic => topic.links ?? []).find(link => link.href === '/wiki#fishing');
        expect(features?.label).toContain('Whiscash Pond');
        expect(allProse()).not.toMatch(/Landing pond/);
        expect(text()).toContain(`It opens after ${townFeatureOpens('pond')}.`);
    });

    it('says a catch is let go when storage is full (doc 93 §5.3)', () => {
        const bites = section('fishing').topics.find(topic => topic.title === 'What bites')?.paragraphs?.join(' ');
        expect(bites).toContain(
            `When your storage is full, at ${BALANCE.rosterStorageCap} Pokémon, a catch is let go.`,
        );
    });

    it('names rods, tiers, junk and prizes as the game does', () => {
        for (const rod of FISHING_RODS) expect(FISHING_ROD_NAMES[rod.id], rod.id).toBe(enText(rod.nameKey));
        for (const tier of FISH_TIERS) expect(FISH_TIER_NAMES[tier], tier).toBe(enText(`story.fishing.ui.tier.${tier}`).toLowerCase());
        expect(FISHING_JUNK_NAMES['pearl']).toBe(enText('story.fishing.ui.catch.pearl'));
        expect(FISHING_JUNK_NAMES['big-pearl']).toBe(enText('story.fishing.ui.catch.bigPearl'));
        expect(FISHING_JUNK_NAMES['furniture']).toBe(enText('story.fishing.ui.catch.furniture'));
        expect(FISHING_JUNK_NAMES['lines']).toBe(enText('story.fishing.ui.catch.lines'));
        for (const prize of FISHING_PRIZES.filter(p => p.kind !== 'emote')) {
            expect(FISHING_PRIZE_NAMES[prize.id], prize.id).toBe(enText(prize.nameKey));
        }
    });

    it('says how each rod opens, held to the rod gate', () => {
        const ctx = { pondUnlocked: true, rankTier: 1, totalCatches: 0, hasLinesBeat: false };
        expect(rodUnlocked('old', ctx)).toBe(true);
        expect(rodUnlocked('good', ctx)).toBe(false);
        expect(rodUnlocked('good', { ...ctx, rankTier: BALANCE.fishGoodRodRankTier })).toBe(true);
        expect(rodUnlocked('good', { ...ctx, rankTier: BALANCE.fishGoodRodRankTier - 1, totalCatches: BALANCE.fishGoodRodCatches - 1 })).toBe(false);
        expect(rodUnlocked('good', { ...ctx, totalCatches: BALANCE.fishGoodRodCatches })).toBe(true);
        const rank = RANK_TIERS.find(t => t.tier === BALANCE.fishGoodRodRankTier)!.name;
        expect(FISHING_ROD_UNLOCKS.good).toBe(`Reach ${rank} rank, or land ${BALANCE.fishGoodRodCatches} Pokémon`);
        expect(rodUnlocked('super', { ...ctx, totalCatches: BALANCE.fishSuperRodCatches })).toBe(false);
        expect(rodUnlocked('super', { ...ctx, hasLinesBeat: true, totalCatches: BALANCE.fishSuperRodCatches - 1 })).toBe(false);
        expect(rodUnlocked('super', { ...ctx, hasLinesBeat: true, totalCatches: BALANCE.fishSuperRodCatches })).toBe(true);
        expect(FISHING_ROD_UNLOCKS.super).toBe(`Find all ${BALANCE.fishLinesTotal} of Whiscash’s lost lines and land ${BALANCE.fishSuperRodCatches} Pokémon`);
    });

    it('prints each rod’s band as the reel plays it, and its shiny odds', () => {
        expect(FISHING_ROD_TABLE.rows).toHaveLength(FISHING_RODS.length);
        const pct = (n: number): string => `${Math.round(n * 1000) / 10}%`;
        for (const [i, rod] of FISHING_RODS.entries()) {
            const row = FISHING_ROD_TABLE.rows[i];
            const band = (tier: 'common' | 'veryRare'): number => new ReelSim(reelParamsFor({ tier, seed: 7, rod: rod.id })).zoneSize;
            expect(row[0]).toBe(FISHING_ROD_NAMES[rod.id]);
            expect(row[2], rod.id).toBe(`${pct(band('common'))} to ${pct(band('veryRare'))}`);
            expect(row[3], rod.id).toBe(oneIn(rod.id === 'super' ? BALANCE.fishShinyChanceSuperRod : BALANCE.fishShinyChance));
        }
        // A better rod widens the band.
        expect(fishingBand('good', 'common')).toBeGreaterThan(fishingBand('old', 'common'));
        expect(fishingBand('super', 'common')).toBeGreaterThan(fishingBand('good', 'common'));
        const prose = text();
        expect(prose).toContain(`Shiny odds are ${oneIn(BALANCE.fishShinyChance)}, or ${oneIn(BALANCE.fishShinyChanceSuperRod)} with the Super Rod.`);
    });

    it('works the bite odds out of the tier weights the roll uses', () => {
        for (const rod of FISHING_RODS) {
            const weights = FISH_TIERS.map(tier => BALANCE.fishTierWeights[tier] * BALANCE.fishRodTierMult[rod.id][tier]);
            const total = weights.reduce((a, b) => a + b, 0);
            FISH_TIERS.forEach((tier, i) => {
                expect(fishingBiteChance(rod.id, tier)).toBeCloseTo((1 - BALANCE.fishJunkChance) * weights[i] / total, 12);
            });
            const sum = (['junk', ...FISH_TIERS] as const).reduce((a, tier) => a + fishingBiteChance(rod.id, tier), 0);
            expect(sum).toBeCloseTo(1, 12);
        }
        expect(FISHING_BITE_TABLE.rows).toHaveLength(FISH_TIERS.length + 1);
        // The prose says the Old Rod never hooks a very rare Pokémon.
        expect(BALANCE.fishRodTierMult.old.veryRare).toBe(0);
        expect(FISHING_BITE_TABLE.rows.find(row => row[0] === 'Very rare Pokémon')?.[1]).toBe('Never');
        expect(Number.isInteger(1 / BALANCE.fishJunkChance)).toBe(true);
        expect(text()).toContain(`One bite in ${1 / BALANCE.fishJunkChance} is junk.`);
    });

    it('builds the junk table from the junk table, each chance out of every bite', () => {
        const total = FISHING_JUNK.reduce((sum, junk) => sum + junk.weight, 0);
        const cell = (name: string): readonly string[] => FISHING_JUNK_TABLE.rows.find(row => row[0] === name)!;
        expect(FISHING_JUNK_TABLE.rows).toHaveLength(new Set(FISHING_JUNK.map(j => (j.kind === 'money' ? j.id : j.kind))).size);
        const pearl = FISHING_JUNK.find(j => j.id === 'pearl')!;
        expect(cell('Pearl')[1]).toBe(`${Math.round(BALANCE.fishJunkChance * pearl.weight / total * 1000) / 10}%`);
        expect(cell('Pearl')[2]).toContain(`${BALANCE.fishPearlMoney} Poké`);
        expect(cell('Big pearl')[2]).toContain(`${BALANCE.fishBigPearlMoney} Poké`);
        for (const junk of FISHING_JUNK.filter(j => j.kind === 'furniture')) {
            expect(cell('Sunken flotsam')[2]).toContain(getFurniturePiece(junk.furnitureId!)!.label);
        }
        const furniture = FISHING_JUNK.filter(j => j.kind === 'furniture').reduce((sum, j) => sum + j.weight, 0);
        expect(cell('Sunken flotsam')[1]).toBe(`${Math.round(BALANCE.fishJunkChance * furniture / total * 1000) / 10}%`);
        expect(cell('A lost line')[2]).toContain(`${BALANCE.fishLinesTotal} lost lines`);
        const material = FISHING_JUNK.find(j => j.kind === 'material')!;
        for (const id of material.itemIds!) expect(cell('Workbench flotsam')[2]).toContain(getItemDef(id)!.name);
        expect(cell('Workbench flotsam')[2]).toContain(`×${material.qty}`);
        for (const id of FISHING_JUNK.find(j => j.kind === 'berry')!.itemIds!) expect(cell('A Berry')[2]).toContain(getItemDef(id)!.name);
    });

    it('lists the prize wall and quotes tickets, the contest and the log from BALANCE', () => {
        for (const prize of FISHING_PRIZES.filter(p => p.kind !== 'emote')) {
            expect(FISHING_PRIZE_TABLE.rows.find(row => row[0] === FISHING_PRIZE_NAMES[prize.id])?.[1], prize.id).toBe(String(prize.costTickets));
        }
        const emotes = fishingEmotes().map(def => def.costTickets);
        expect(FISHING_PRIZE_TABLE.rows.at(-1)).toEqual([
            `${emotes.length} pond emotes`, `${Math.min(...emotes)} to ${Math.max(...emotes)} each`, 'Emotes for your emote wheel',
        ]);
        const prose = text();
        expect(prose).toContain(`pays ${BALANCE.fishTicketsPerCatch} pond ticket, up to ${BALANCE.fishTicketCapPerDay} a game day`);
        expect(prose).toContain(`pays ${BALANCE.fishContestBonus} more tickets`);
        expect(prose).toContain(`arrives at level ${BALANCE.fishCatchLevel}`);
        expect(prose).toContain(`${Math.round(BALANCE.fishSizeVarianceMin * 100)}% to ${Math.round(BALANCE.fishSizeVarianceMax * 100)}% of its species’ usual size`);
        // The contest catch is a common or uncommon species open from the first day.
        for (let day = 1; day <= 20; day++) {
            const pick = contestSpeciesForDayKey(`2026-12-${String(day).padStart(2, '0')}`, FISHING_POOLS)!;
            expect([...FISHING_POOLS.common, ...FISHING_POOLS.uncommon]).toContain(pick);
            expect(pick.opensAtLevel).toBe(0);
        }
    });
});

describe('the guide once the old furniture is converted', () => {
    afterEach(() => vi.resetModules());

    it('describes the new home, and the recipes of the new pieces with the rest', async () => {
        vi.resetModules();
        const switches = await import('../../shared/config/pack-assets');
        switches.usePacks();
        switches.convertFurniture();
        const wiki = await import('./wiki.content');
        const text = (id: string): string => JSON.stringify(wiki.WIKI_SECTIONS.find(section => section.id === id));

        expect(text('home')).toContain('Every furnished room at Sudowoodo Wares is a set.');
        expect(text('home')).not.toMatch(/Sets tab|A tent cannot be decorated|same in 2D/);
        expect(wiki.CRAFT_STATION_TABLE.rows.reduce((sum, row) => sum + Number(row[2]), 0)).toBeGreaterThan(CRAFT_RECIPES.length);
        expect(wiki.STORY_RECIPES).toEqual(['Guild badge']);
        expect(text('crafting')).not.toMatch(/goes on: \.|teaches these/);
        expect(JSON.stringify(wiki.RECIPE_SCROLL_TABLE.rows)).not.toContain('Statue');
    }, 30_000);
});
