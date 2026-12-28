import { COIN_FLIP_PRIZES } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { BURIED_LOOT_TABLE } from '../../../../shared/config/buried-loot.config';
import { CAMP_PICKUPS } from '../../../../shared/config/camp/camp-pickups.config';
import { CROPS } from '../../../../shared/config/crops.config';
import { DOJO_BOUTS, DOJO_PRIZES } from '../../../../shared/config/dojo/dojo.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../../../shared/config/dungeon-registry';
import { EOS_EXCLUSIVE_ITEMS } from '../../../../shared/config/exclusive-items/eos-exclusive-items.generated';
import { builtChamberPlacements } from '../../../../shared/config/exclusive-items/exclusive-chamber-placements';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { FISHING_JUNK, FISHING_PRIZES } from '../../../../shared/config/fishing/fishing.config';
import {
    FLOWER_COLOURS,
    HONEY_ITEM_ID,
    LUCKY_CLOVER_ITEM_ID,
    WEED_FIBER_ITEM_ID,
    bloomItemId,
} from '../../../../shared/config/flower-genetics';
import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { EGG_ITEM_ID, ITEM_REGISTRY, POKE_MONEY_ITEM_ID } from '../../../../shared/config/item-registry';
import { RANK_TIERS } from '../../../../shared/config/rank.config';
import { SWATCH_REGISTRY } from '../../../../shared/config/swatch-registry';
import { TREASURE_BOX } from '../../../../shared/config/treasure-box.config';
import { evolutionItemsInBand } from '../../../../shared/lib/items/evolution-bands';
import { TREASURE_BOX_ORDINARY_ITEMS, TREASURE_BOX_PRIZES } from '../../../../shared/lib/items/treasure-box';
import { BOSS_DROP_POOLS, firstClearItem } from '../../../../shared/lib/rank/rank-engine';
import { MEW_GIFT } from '../../../dungeon/scenes/mew-encounter';
import { MILESTONES, QUEST_POOL } from '../../../restaurant/config/restaurant-quests.config';
import { CLUB_BAR } from '../../../rhythm/config/rhythm.config';
import { STORY_QUESTS } from '../../../story/config/story-quests';
import { TUTORIAL_FLOOR, TUTORIAL_REWARD } from '../../../story/config/tutorial.config';
import { YARD_PRIZES } from '../../../town/config/yard-prizes';
import { offeredSwaps } from '../../../town/lib/swap-shop/swap-shop';
import type { ManifestSourceKind } from './manifest-entry';

/**
 * The prize walls, milestones and rewards: every table that hands a thing
 * over for a deed rather than selling it (doc 43 §2.2's `prize`, `fishing`
 * and `reward` sources). The shops, floors, boxes, recipes and the board are
 * `item-manifest.ts`'s own; this file is the long tail, one block per table,
 * each read off the table the grant code reads.
 */

/** One grant: the manifest key it gives, and the source to list there. */
export interface GrantTableSource {
    readonly key: string;
    readonly kind: ManifestSourceKind;
    readonly via: string;
}

/** A registry id's manifest key (furniture, swatch or plain item). */
export function itemKey(id: string): string {
    if (FURNITURE_REGISTRY[id]) return `furniture:${id}`;
    if (SWATCH_REGISTRY[id]) return `swatch:${id}`;
    return `item:${id}`;
}

/** A dungeon's English name (dev-tools copy), or its id for one the registry lacks. */
export function dungeonName(id: string): string {
    return DUNGEON_REGISTRY.find(dungeon => dungeon.id === id)?.displayName ?? id;
}

/** The Play Yard's prize wall (`YARD_PRIZES`): furniture for tickets. Phrases are Quick Chat, not things. */
function yardPrizes(): GrantTableSource[] {
    return YARD_PRIZES.flatMap(prize =>
        prize.furnitureId
            ? [{ key: itemKey(prize.furnitureId), kind: 'prize' as const, via: `Play Yard prize wall, ${prize.cost} tickets` }]
            : [],
    );
}

/** Whiscash Pond: the prize counter's furniture and what the line brings up. Its emotes are the emote registry's. */
function pond(): GrantTableSource[] {
    const out: GrantTableSource[] = [];
    for (const prize of FISHING_PRIZES) {
        if (prize.furnitureId) {
            out.push({
                key: itemKey(prize.furnitureId),
                kind: 'fishing',
                via: `Whiscash Pond prize counter, ${prize.costTickets} tickets`,
            });
        }
    }
    for (const junk of FISHING_JUNK) {
        if (junk.furnitureId) out.push({ key: itemKey(junk.furnitureId), kind: 'fishing', via: 'fished up at Whiscash Pond' });
        for (const id of junk.itemIds ?? []) out.push({ key: itemKey(id), kind: 'fishing', via: 'fished up at Whiscash Pond' });
    }
    return out;
}

/**
 * Spinda's Café: the once-ever milestones' furniture and the day quests'
 * item rewards. A milestone's `accessories` are only what the records board
 * shows: the hats are granted by `earnedBy` (`hatMilestonesReached`), which
 * `item-manifest.ts` reads off the accessory rows.
 */
function cafe(): GrantTableSource[] {
    const out: GrantTableSource[] = [];
    for (const milestone of MILESTONES) {
        for (const { itemId } of milestone.furniture) {
            out.push({ key: itemKey(itemId), kind: 'prize', via: `café milestone ${milestone.id}` });
        }
    }
    for (const quest of QUEST_POOL) {
        const reward = quest.reward;
        if (reward.kind === 'item' || reward.kind === 'furniture') {
            out.push({ key: itemKey(reward.itemId), kind: 'reward', via: `café day quest ${quest.id}` });
        }
    }
    return out;
}

/**
 * The café's three-star day: one of `starGrantPool`, and its gummi quest's
 * gummi (a `<type>_gummi`, so every type's gummi).
 */
function cafeStars(): GrantTableSource[] {
    const out: GrantTableSource[] = BALANCE.restaurant.starGrantPool.map(id => ({
        key: itemKey(id),
        kind: 'reward' as const,
        via: 'café three-star day',
    }));
    if (QUEST_POOL.some(quest => quest.reward.kind === 'gummi')) {
        for (const item of Object.values(ITEM_REGISTRY)) {
            if (item.id.endsWith('_gummi') && item.id !== 'wonder_gummi') {
                out.push({ key: itemKey(item.id), kind: 'reward', via: 'café day quest serve_type (the day type\'s gummi)' });
            }
        }
    }
    return out;
}

/** The Dream Bar at the club sells its one drink. */
function dreamBar(): GrantTableSource[] {
    return [{ key: itemKey(CLUB_BAR.itemId), kind: 'shop', via: `Dream Bar at the club, ${CLUB_BAR.price} Poké` }];
}

/** Rank-up gifts (`RANK_TIERS[].rewardItems`). */
function rankUps(): GrantTableSource[] {
    return RANK_TIERS.flatMap(tier =>
        tier.rewardItems.map(({ itemId }) => ({ key: itemKey(itemId), kind: 'reward' as const, via: `rank-up to ${tier.name}` })),
    );
}

/** A dungeon's first clear (`firstClearItem`, a ladder by unlock order and level) and its boss's drop. */
function dungeonClears(): GrantTableSource[] {
    const out: GrantTableSource[] = [];
    const firsts = new Set<string>();
    for (const dungeon of DUNGEON_REGISTRY) firsts.add(firstClearItem(dungeonLevel(dungeon.index), dungeon.index).itemId);
    for (const id of firsts) out.push({ key: itemKey(id), kind: 'reward', via: 'first clear of a dungeon' });
    for (const tier of BOSS_DROP_POOLS) {
        const band = Number.isFinite(tier.maxDl) ? `below dungeon level ${tier.maxDl}` : 'deepest dungeons';
        for (const { itemId } of tier.pool) out.push({ key: itemKey(itemId), kind: 'loot', via: `boss drop (${band})` });
    }
    out.push({ key: itemKey(MEW_GIFT.itemId), kind: 'reward', via: "Mew's gift on the first meeting" });
    return out;
}

/** The material haul a clear brings home (`BALANCE.crafting.haul.table`, by theme tag). */
function materialHaul(): GrantTableSource[] {
    const out: GrantTableSource[] = [];
    for (const row of Object.values(BALANCE.crafting.haul.table)) {
        for (const ids of Object.values(row)) {
            for (const id of ids) out.push({ key: itemKey(id), kind: 'loot', via: 'material haul after a dungeon clear' });
        }
    }
    return out;
}

/** The Marowak Dojo's first-clear prizes (`DOJO_BOUTS[].firstClearItem`). */
function dojo(): GrantTableSource[] {
    return DOJO_BOUTS.flatMap(bout =>
        bout.firstClearItem
            ? [{ key: itemKey(bout.firstClearItem.itemId), kind: 'prize' as const, via: `Marowak Dojo, first win of ${bout.id}` }]
            : [],
    );
}

/** The dojo's prizes for tickets (`DOJO_PRIZES`): a piece of furniture, or one for the wardrobe. */
function dojoPrizes(): GrantTableSource[] {
    return DOJO_PRIZES.map(prize => ({
        key: prize.kind === 'furniture' ? itemKey(prize.furnitureId) : `accessory:${prize.accessoryId}`,
        kind: 'prize' as const,
        via: `Marowak Dojo prize wall, ${prize.cost} tickets`,
    }));
}

/** Digging up a buried item on a dungeon floor (`BURIED_LOOT_TABLE`; its Poké rows are money). */
function buried(): GrantTableSource[] {
    return BURIED_LOOT_TABLE.flatMap(row =>
        row.itemId === POKE_MONEY_ITEM_ID ? [] : [{ key: itemKey(row.itemId), kind: 'loot' as const, via: 'buried on a dungeon floor' }],
    );
}

/** The daily coin flip's prize (pmd-contracts' `COIN_FLIP_PRIZES`). */
function coinFlip(): GrantTableSource[] {
    return COIN_FLIP_PRIZES.map(prize => ({ key: itemKey(prize.itemId), kind: 'prize' as const, via: 'daily coin flip win' }));
}

/** Sentry duty's score bands (`BALANCE.sentryDutyRewards`). */
function sentryDuty(): GrantTableSource[] {
    return BALANCE.sentryDutyRewards.map(row => ({
        key: itemKey(row.itemId),
        kind: 'reward' as const,
        via: `sentry duty, score ${row.minScore}+`,
    }));
}

/** Story quests: each one's reward item and the keepsake it hands over. */
function storyQuests(): GrantTableSource[] {
    const out: GrantTableSource[] = [];
    for (const quest of STORY_QUESTS) {
        if (quest.reward.item) out.push({ key: itemKey(quest.reward.item), kind: 'reward', via: `story quest ${quest.id}` });
        if (quest.handsOver) out.push({ key: itemKey(quest.handsOver), kind: 'reward', via: `story quest ${quest.id} (a keepsake)` });
    }
    return out;
}

/** The tutorial floor's items and the rescue's thank-you materials. */
function tutorial(): GrantTableSource[] {
    return [
        ...TUTORIAL_FLOOR.items.map(id => ({ key: itemKey(id), kind: 'loot' as const, via: 'the tutorial floor' })),
        ...TUTORIAL_REWARD.materials.map(({ itemId }) => ({ key: itemKey(itemId), kind: 'reward' as const, via: 'the tutorial rescue' })),
    ];
}

/** The garden: crop beds' harvest, picked blooms, pulled weeds and a Combee's honey. */
function garden(): GrantTableSource[] {
    const out: GrantTableSource[] = Object.values(CROPS).map(crop => ({
        key: itemKey(crop.itemId),
        kind: 'derived' as const,
        via: `harvested from a ${crop.bedId}`,
    }));
    for (const colour of FLOWER_COLOURS) {
        const id = bloomItemId(colour);
        if (ITEM_REGISTRY[id]) out.push({ key: itemKey(id), kind: 'derived', via: 'picked from a blooming flower' });
    }
    out.push({ key: itemKey(WEED_FIBER_ITEM_ID), kind: 'derived', via: 'pulling weeds in the garden' });
    out.push({ key: itemKey(LUCKY_CLOVER_ITEM_ID), kind: 'derived', via: 'pulling a clover weed patch' });
    out.push({ key: itemKey(HONEY_ITEM_ID), kind: 'derived', via: 'a Combee resident beside a full bed' });
    return out;
}

/** What lies on the ground at a base camp (`CAMP_PICKUPS`). */
function campPickups(): GrantTableSource[] {
    return Object.values(CAMP_PICKUPS).flatMap(nodes =>
        (nodes ?? []).map(node => ({ key: itemKey(node.itemId), kind: 'loot' as const, via: 'picked up at a base camp' })),
    );
}

/** The daily board's "???" rewards: a treasure-band evolution item, or an Egg. */
function boardSurprises(): GrantTableSource[] {
    return [
        ...evolutionItemsInBand('treasure').map(id => ({
            key: itemKey(id),
            kind: 'board' as const,
            via: 'daily board notice "???" reward',
        })),
        { key: itemKey(EGG_ITEM_ID), kind: 'board', via: 'daily board notice "???" reward' },
    ];
}

/**
 * The items a hatched baby may bring (doc 91 §6). Only one with a registry
 * row is handed over; an egg item whose effect kind has no rows yet waits in
 * its hatchling's binding (doc 88 §8, EX-6) and is sourced here the day its
 * row lands.
 */
function eggHatch(): GrantTableSource[] {
    return EOS_EXCLUSIVE_ITEMS.flatMap(row =>
        row.sources.flatMap(source => {
            const id = exclusiveItemId(row.name);
            return source.kind === 'egg' && ITEM_REGISTRY[id]
                ? [{ key: itemKey(id), kind: 'derived' as const, via: `hatched with a ${source.species}` }]
                : [];
        }),
    );
}

/**
 * The Silks and legend items lying in sealed chambers (doc 88 §5.1): exactly
 * the list the dungeon lays (`builtChamberPlacements`), so an item joins
 * when its effect kind is wired.
 */
function chamberItems(): GrantTableSource[] {
    return builtChamberPlacements().map(({ item, dungeonId, floor }) => ({
        key: itemKey(exclusiveItemId(item)),
        kind: 'loot',
        via: `sealed chamber in ${dungeonName(dungeonId)}, B${floor}F`,
    }));
}

/** The type Dusts a top-rank daily notice can pay on top of its reward (`boardDust`, doc 88 §5). */
function boardDusts(): GrantTableSource[] {
    return EXCLUSIVE_ITEMS_TABLE.flatMap(row =>
        row.sources.flatMap(source => {
            const id = exclusiveItemId(row.name);
            return source.kind === 'job-reward' && ITEM_REGISTRY[id]
                ? [{ key: itemKey(id), kind: 'board' as const, via: `can be paid by a ${source.minDifficulty}-star daily notice` }]
                : [];
        }),
    );
}

/**
 * The type Gems and Globes Croagunk swaps for (doc 88 §5, EX-2): exactly the
 * recipes his counter offers (`offeredSwaps`), each naming what it takes.
 *
 * Type items only. The counter swaps for species items too, by name and for
 * any five; listing those is EX-4's (doc 88 §11.6). The 1★ species items they
 * take come out of Treasure Boxes, which `treasureBox` lists.
 */
function swapShop(): GrantTableSource[] {
    return offeredSwaps().flatMap(recipe =>
        recipe.kind === 'named' && recipe.output.group === 'type'
            ? [{
                key: itemKey(recipe.outputId),
                kind: 'shop' as const,
                via: `Croagunk's Swap Shop, for ${recipe.inputs.map(id => ITEM_REGISTRY[id].name).join(' + ')}`,
            }]
            : [],
    );
}

/** The Treasure Box a defeated foe leaves (doc 88 §5), and what Xatu finds in one. */
function treasureBox(): GrantTableSource[] {
    return [
        { key: itemKey(TREASURE_BOX.id), kind: 'loot', via: 'dropped by a defeated foe' },
        ...[...TREASURE_BOX_PRIZES.map(({ itemId }) => itemId), ...TREASURE_BOX_ORDINARY_ITEMS].map(itemId => ({
            key: itemKey(itemId),
            kind: 'loot' as const,
            via: `${TREASURE_BOX.name}, opened by Xatu (dropped by a defeated foe)`,
        })),
    ];
}

/** Every grant table's sources, table by table. */
export function grantTableSources(): GrantTableSource[] {
    return [
        ...yardPrizes(),
        ...pond(),
        ...cafe(),
        ...cafeStars(),
        ...dreamBar(),
        ...rankUps(),
        ...dungeonClears(),
        ...materialHaul(),
        ...dojo(),
        ...dojoPrizes(),
        ...buried(),
        ...coinFlip(),
        ...sentryDuty(),
        ...storyQuests(),
        ...tutorial(),
        ...garden(),
        ...campPickups(),
        ...boardSurprises(),
        ...eggHatch(),
        ...chamberItems(),
        ...boardDusts(),
        ...swapShop(),
        ...treasureBox(),
    ];
}
