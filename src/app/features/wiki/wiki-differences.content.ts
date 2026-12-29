/**
 * The wiki's list of where this game differs from the original Mystery
 * Dungeon games, for players (owner, 2026-12-29). The full list, with the
 * reason and the decision behind each rule, is
 * `docs/design/110-differences-from-the-originals.md`: a rule that changes
 * there changes here too, when a player would notice it.
 *
 * Explorers of Sky is the original compared with. Its numbers are
 * `EXPLORERS_OF_SKY`, each read in the decompiled game; ours are read from
 * the code that uses them, so neither side is typed into a sentence. The
 * lines are keys of `story.wiki.differences.*`, drawn in the player's
 * language. Only a rule read on both sides belongs on this page.
 */
import { MAX_PARTY_SLOT } from '../../core/services/save/party-slots';
import { BALANCE } from '../../shared/config/balance.config';
import { ITEM_REGISTRY, type ItemEffect } from '../../shared/config/item-registry';
import { RANK_TIERS } from '../../shared/config/rank.config';
import { STATUS_META } from '../dungeon/lib/turn-system/status-engine';
import { wikiSection } from './lib/wiki-words';
import type { WikiSection, WikiText } from './wiki.models';

export const DIFFERENCES_SECTION_ID = 'differences';

/**
 * Explorers of Sky's own numbers, read on 2026-12-29 in its decompiled code
 * (pret/pmd-sky at 0952645, North American version). The names are
 * pmdsky-debug's, and doc 110 gives the file of each.
 */
export const EXPLORERS_OF_SKY = {
    /** `MAX_TEAM_MEMBERS`. */
    teamSize: 4,
    /** `FRIEND_BOW_FAST_FRIEND_BOOST`, 50 in a thousand. */
    friendBowPoints: 5,
    /** `GUMMI_STAT_BOOST_CHANCE`. */
    gummiStatPercent: 25,
    /** `PROTEIN_STAT_BOOST` and the three like it. */
    vitamin: 3,
    /** `LIFE_SEED_HP_BOOST`. */
    lifeSeed: 3,
    /** `LEECH_SEED_HP_DRAIN`, `LEECH_SEED_DAMAGE_COOLDOWN` and the low end of `LEECH_SEED_TURN_RANGE`. */
    leechSeed: { hp: 10, everyTurns: 2, turns: 10 },
    /** The low end of Mist's and the high end of Safeguard's `..._TURN_RANGE`; the two screens lie between. */
    screenTurns: { min: 10, max: 19 },
    /** `CONSTRICTION_DAMAGE` and `WRAP_DAMAGE`, each every 2 turns. */
    squeeze: { bind: 5, wrap: 6, everyTurns: 2 },
    /** The clear-weather row of `SYNTHESIS_HP_RESTORATION_TABLE`, the same in the other two. */
    weatherHealClear: 50,
    /** `BAD_WEATHER_DAMAGE`, each time `weather_damage_counter` comes round. */
    badWeather: { hp: 3, everyTurns: 10 },
    /** `GetRegenSpeed`'s 100, doubled: the turns from nothing to full HP. */
    fullHealTurns: 200,
    /** `BAG_CAPACITY_TABLE`, first and last. */
    bag: { first: 16, last: 48 },
    /** `SITRUS_BERRY_HP_RESTORATION`. */
    sitrusBerry: 100,
    /** `GRAVELEROCK_DAMAGE` and `GEO_PEBBLE_DAMAGE`. */
    rocks: { gravelerock: 20, geoPebble: 10 },
    /** `DEFEAT_ITEM_LOSS_CHANCE`; the Poké carried is halved beside it (`MainGame`). */
    defeat: { itemPercent: 50, moneyPercent: 50 },
    /** `SPAWN_COOLDOWN`. */
    spawnTurns: 36,
} as const;

/** One item's effect, held to the kind the sentence is about. */
function effectOf<K extends ItemEffect['kind']>(id: string, kind: K): Extract<ItemEffect, { kind: K }> {
    const { effect } = ITEM_REGISTRY[id];
    if (effect.kind !== kind) throw new Error(`${id} is no longer a ${kind} item: re-read its line in wiki-differences.content.ts`);
    return effect as Extract<ItemEffect, { kind: K }>;
}

const line = (key: string, params: WikiText['params'] = {}): WikiText => ({ key, params });
const sky = EXPLORERS_OF_SKY;
const ordinary = RANK_TIERS[0];
const topRank = RANK_TIERS[RANK_TIERS.length - 1];
/** Turns from 1 to the most a paralysis lasts. */
const [paralysisMin, paralysisMax] = STATUS_META.paralysis.duration!;
const [, petrifiedMax] = STATUS_META.petrified.duration!;

export const DIFFERENCES_SECTION: WikiSection = {
    id: DIFFERENCES_SECTION_ID,
    title: 'Differences from the original games',
    summary: 'The rules that work differently here than in Pokémon Mystery Dungeon: Explorers of Sky, the original this game follows most closely.',
    sources: [
        'src/app/shared/config/balance.config.ts',
        'src/app/shared/config/item-registry.ts',
        'src/app/shared/config/rank.config.ts',
        'src/app/features/dungeon/lib/progression/recruitment.ts',
        'src/app/features/dungeon/lib/turn-system/status-engine.ts',
        'src/app/features/dungeon/lib/turn-system/turn-engine.ts',
        'src/app/features/dungeon/scenes/expedition-settlement.ts',
    ],
    topics: [
        {
            title: 'Your team',
            keyedBullets: [
                line('story.wiki.differences.team.size', { ours: MAX_PARTY_SLOT + 1, sky: sky.teamSize }),
                line('story.wiki.differences.team.reach'),
                line('story.wiki.differences.team.again'),
                line('story.wiki.differences.team.bow', {
                    ours: Math.round((ITEM_REGISTRY['friend_bow'].held?.recruitBonus ?? 0) * 100), sky: sky.friendBowPoints,
                }),
                line('story.wiki.differences.team.species'),
                line('story.wiki.differences.team.mega'),
            ],
            links: [wikiSection('recruitment', 'Recruitment & IQ'), wikiSection('party', 'Your team')],
        },
        {
            title: 'Levels, moves and IQ',
            keyedBullets: [
                line('story.wiki.differences.growth.exp', { dungeon: BALANCE.openingExpPace.fullThroughIndex + 1 }),
                line('story.wiki.differences.growth.learnset'),
                line('story.wiki.differences.growth.ranks'),
                line('story.wiki.differences.growth.gummi', { sky: sky.gummiStatPercent }),
                line('story.wiki.differences.growth.vitamins', {
                    ours: effectOf('protein', 'permanent-stat').amount, sky: sky.vitamin,
                    oursLife: effectOf('life_seed', 'permanent-stat').amount, skyLife: sky.lifeSeed,
                }),
            ],
            links: [wikiSection('moves', 'Moves: what works and what does not'), wikiSection('eggs', 'Eggs, which hatch in a different way too')],
        },
        {
            title: 'Fighting',
            keyedBullets: [
                line('story.wiki.differences.fight.damage'),
                line('story.wiki.differences.fight.oneCondition'),
                line('story.wiki.differences.fight.paralysis', { min: paralysisMin, max: paralysisMax }),
                line('story.wiki.differences.fight.infatuation'),
                line('story.wiki.differences.fight.petrify', { turns: petrifiedMax }),
                line('story.wiki.differences.fight.leechSeed', {
                    hp: BALANCE.leechSeedDamage, turns: BALANCE.leechSeedEveryTurns,
                    skyHp: sky.leechSeed.hp, skyTurns: sky.leechSeed.everyTurns, skyLasts: sky.leechSeed.turns,
                }),
                line('story.wiki.differences.fight.screens', {
                    ours: BALANCE.screenTurns, min: sky.screenTurns.min, max: sky.screenTurns.max,
                }),
                line('story.wiki.differences.fight.squeeze', { bind: sky.squeeze.bind, wrap: sky.squeeze.wrap }),
                line('story.wiki.differences.fight.weather', {
                    hp: BALANCE.damagingWeatherDamage, turns: BALANCE.damagingWeatherTickEvery,
                    skyHp: sky.badWeather.hp, skyTurns: sky.badWeather.everyTurns,
                }),
                line('story.wiki.differences.fight.strength'),
                line('story.wiki.differences.fight.weatherHeals', { sky: sky.weatherHealClear }),
            ],
            links: [wikiSection('battle', 'Battle calculations'), wikiSection('statuses', 'Status conditions')],
        },
        {
            title: 'HP, Belly and the bag',
            keyedBullets: [
                line('story.wiki.differences.bag.heal', { turns: BALANCE.naturalRegenEveryTurns, sky: sky.fullHealTurns }),
                line('story.wiki.differences.bag.healPause'),
                line('story.wiki.differences.bag.belly'),
                line('story.wiki.differences.bag.slots', {
                    first: ordinary.bagSlots, last: topRank.bagSlots, skyFirst: sky.bag.first, skyLast: sky.bag.last,
                }),
                line('story.wiki.differences.bag.stacks'),
                line('story.wiki.differences.bag.sitrus', { ours: effectOf('sitrus_berry', 'heal-hp').amount, sky: sky.sitrusBerry }),
                line('story.wiki.differences.bag.guard', { turns: BALANCE.berryGuardTurns }),
                line('story.wiki.differences.bag.reviver'),
                line('story.wiki.differences.bag.rocks', {
                    big: ITEM_REGISTRY['gravelerock'].throwable?.damage ?? 0, skyBig: sky.rocks.gravelerock,
                    small: ITEM_REGISTRY['geo_pebble'].throwable?.damage ?? 0, skySmall: sky.rocks.geoPebble,
                }),
            ],
            links: [wikiSection('items', 'Items & effects'), wikiSection('exploring', 'Dungeons & town')],
        },
        {
            title: 'Fainting and floors',
            keyedBullets: [
                line('story.wiki.differences.floor.money'),
                line('story.wiki.differences.floor.items', { sky: sky.defeat.itemPercent }),
                line('story.wiki.differences.floor.spawns', { ours: BALANCE.reinforcementIntervalTurns, sky: sky.spawnTurns }),
            ],
            links: [wikiSection('trading-rescues', 'Rescues: how another player brings your team back'), wikiSection('floors', 'Inside a floor')],
        },
        {
            title: 'Only in this game',
            keyedBullets: [
                line('story.wiki.differences.only.party'),
                line('story.wiki.differences.only.places'),
                line('story.wiki.differences.only.codes'),
            ],
            links: [wikiSection('features', 'What the game has to offer')],
        },
    ],
};
