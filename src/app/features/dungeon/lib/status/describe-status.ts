import { BALANCE } from '../../../../shared/config/balance.config';
import { boostLimit, countedBoost, type PermanentBoosts } from '../../../../shared/lib/permanent-boosts/boost-limits';
import { validNickname } from '../../../../shared/lib/team/pokemon-nickname';
import { getItemDef } from '../../../../shared/config/item-registry';
import type { MinimapReveal } from '../../../../shared/config/item-registry';
import { describeExclusiveEffectOnly } from '../../../../shared/config/exclusive-items/exclusive-effect-text';
import { exclusiveBagEntries, type EggItemBinding } from '../../../../shared/lib/items/egg-item-binding';
import type { SlotRow } from '../../../../shared/lib/items/item-stacking';
import { exclusiveGrants, exclusiveItemsHelping } from '../exclusive/exclusive-bag-hook';
import { applyExclusiveGrant } from '../exclusive/exclusive-grant';
import { statLabel } from '../../../../shared/lib/log-line/stat-label';
import { STATUS_META, statusNameLine } from '../turn-system/status-engine';
import { createRosterStats } from '../turn-system/entity-stats-factory';
import { abilityDisablingHeldItem } from '../turn-system/ability-engine';
import {
    BRICK_TOUGH_MAX_HP,
    STAT_TRADE_DOWN,
    STAT_TRADE_UP,
    TIME_TRIPPER_SPEED_LEVELS,
} from '../turn-system/iq-skills';
import { FLAT_REGEN, stormHealingEffect, type NaturalRegenRule } from '../turn-system/natural-regen';
import { chipImmune } from '../turn-system/weather-chip';
import { weatherChipImmune } from '../turn-system/weather-rules';
import { liveTypes } from '../turn-system/live-types';
import { statsSpeciesOf } from '../turn-system/species-strength';
import type { DungeonEntity, EntityStatus } from '../turn-system/entity-types';
import { logLine } from '../../../../shared/lib/log-line/log-line';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import type { FusionNote } from '../../../../shared/lib/pokemon-data';
import {
    DEFAULT_PMD_STAT_STAGES,
    baseStatTotal,
    entryFormeSpecies,
    getPMDAbilityDesc,
    hasIqSkill,
    lastIqSkillsOn,
    stageToMultiplier,
    statStageMultiplier,
    unlockedIqSkills,
} from '../../../../shared/lib/pokemon-data';

/**
 * The Status panel's whole model (doc 30 §3.1 — the numbers behind the
 * arrows).
 *
 * The HUD draws ONE up arrow and ONE down arrow for a leader whose stats have
 * moved (`badges/status-badge-icons.ts` aggregates them deliberately, because
 * four badges in a row read as a smear). That is a signal, not an answer: it
 * says "something is up" and never which stat, by how much, or what else is
 * currently doing something to you. This module is the answer — every stage,
 * the action-speed rule in words, and one row per active modifier WITH the
 * number it contributes.
 *
 * Pure and Angular-free, for `item-target.ts`'s reason: the dungeon HUD, the
 * dungeon Tab menu and the town Tab menu all show the same panel, and a
 * second derivation of "what is Burn costing me" is a second place for it to
 * be wrong. Every string is a `LogLine` — a key plus params, resolved at
 * RENDER time — so a language switch re-translates an open panel.
 *
 * ## Where each number comes from, and why none of them live here
 *
 * Nothing in this file invents a magnitude. Stage multipliers come from
 * `statStageMultiplier` (the tables the damage calc and the hit roll
 * index), DoT and
 * weather chip from `BALANCE`, held bonuses from the item registry's own
 * `held` block, the IQ trades from the constants `applyIqStatSkills` applies,
 * and an ability's text from `getPMDAbilityDesc`. If a row here is wrong, the
 * engine is wrong with it — which is the only way a panel like this stays
 * true a year from now.
 *
 * ## What the caller supplies is what the panel shows
 *
 * There is no `scope: 'town' | 'dungeon'` flag, because every dungeon-only
 * row is keyed off a dungeon-only FACT. A town leader is built from species +
 * level and carries no `statStages`, no `travelSpeed` and no `statuses`, so
 * the stage table, the speed rule and the status rows are all absent for it
 * without anybody having to ask where the panel is being shown. Weather is
 * the same: `null` is "no weather row", not "not in a dungeon".
 *
 * Species, move, item, ability and status NAMES stay English here, as
 * params — the documented registry-param rule (CLAUDE.md, "Content rules").
 * The sentences around them are keyed.
 */

/** The six stats that have a 0–20 stage table. `speed` is a travel LEVEL. */
export type StageStat = 'atk' | 'def' | 'spAtk' | 'spDef' | 'accuracy' | 'evasion';

/**
 * Stage rows in the order the panel lists them: the two offensive stats, the
 * two defensive ones, then the two that decide whether a hit lands at all.
 */
export const STAGE_STATS: readonly StageStat[] = [
    'atk',
    'def',
    'spAtk',
    'spDef',
    'accuracy',
    'evasion',
];

/** The plain combat stats the panel prints above the stages. */
export type BaseStat = 'atk' | 'def' | 'spAtk' | 'spDef' | 'speed';

export const BASE_STATS: readonly BaseStat[] = ['atk', 'def', 'spAtk', 'spDef', 'speed'];

export interface BaseStatRow {
    stat: BaseStat;
    label: LogLine;
    value: number;
    /**
     * How much of `value` the subject's saved vitamins put there (Protein,
     * Iron, Calcium, Zinc, the speed one), 0 for none. Already IN `value`:
     * this is the mark beside it, never a second number to add.
     */
    vitaminBoost: number;
    /** The most vitamins can give this species in this stat; 0 when none can, or the boosts are not known. */
    vitaminMost: number;
}

/** The stats a vitamin (or a Life Seed) can raise for good, doc 06 §4. */
export type VitaminStat = BaseStat | 'maxHp';

export interface StatStageRow {
    stat: StageStat;
    label: LogLine;
    /**
     * Stages away from neutral on the PMD scale the engine actually stores
     * (`statStages` is 0–20, neutral 10), so `stage` and `multiplier` are the
     * same row of the same table and can never disagree.
     *
     * NOT the arrows' scale: `persistentStatArrows` divides by
     * `BALANCE.pmdStagesPerMainlineStage` to compare a stage against a travel
     * level, which is right for picking ONE arrow colour and wrong for a
     * panel whose whole job is the exact number.
     */
    stage: number;
    /** The raw 0–20 value, for anything that wants the engine's own number. */
    raw: number;
    /**
     * What this stage multiplies the stat by, rounded to 2dp for display —
     * the PMD table is 256-based, so the exact values run to five decimals
     * (72/256 = 0.28125) and no panel wants to print that.
     */
    multiplier: number;
    /** True when the stat is home. The panel greys these rather than hiding them. */
    neutral: boolean;
}

/** PMD travel levels, as the turn engine reads them. */
export type SpeedLevelName = 'half' | 'normal' | 'double' | 'triple' | 'quad';

export interface ActionSpeedRow {
    /** 0.5 / 1 / 2 / 3 / 4 — `EntityStats.travelSpeed`. */
    level: number;
    name: SpeedLevelName;
    /** The rule in words: "acts every other turn", "acts twice per turn". */
    rule: LogLine;
}

/** Which family a modifier came from — the panel groups its rows by this. */
export type ModifierSource = 'item' | 'status' | 'weather' | 'ability' | 'iq';

export interface StatusModifierRow {
    source: ModifierSource;
    /** Stable within a report: `track` key, and what the specs assert on. */
    id: string;
    /**
     * What it is called (an item, a status, a weather, an ability, a skill).
     * A registry name (item, ability, IQ skill) is a plain string, English by
     * design for now; a status or a weather is its pack key, resolved by the
     * panel in the player's language.
     */
    name: string | LogLine;
    /** What it contributes, with the number wherever there is one. */
    effect: LogLine;
    /** Turns left, when the modifier is on a clock. `-1` never appears here. */
    turns?: number;
}

export interface StatusReport {
    speciesName: string;
    /** What the panel calls it: the player's nickname for it, else `speciesName`. */
    name: string;
    level: number;
    hp: number;
    maxHp: number;
    /** What Life Seeds added to `maxHp` (already in it), 0 for none. */
    maxHpVitaminBoost: number;
    /** The most max HP Life Seeds can give this species; 0 when the boosts are not known. */
    maxHpVitaminMost: number;
    /** Always present — the stats this Pokémon fights with right now. */
    baseStats: BaseStatRow[];
    /**
     * Its species' base stats added up, what the last IQ skills call a
     * stronger species by (doc 112 §1); null while they are switched off.
     */
    speciesTotal: number | null;
    /** Empty when the subject carries no stage table (a town leader). */
    stages: StatStageRow[];
    /** Any stage away from neutral — the panel's "why the arrow is there". */
    stagesChanged: boolean;
    /** Null when the subject carries no travel speed (a town leader). */
    speed: ActionSpeedRow | null;
    modifiers: StatusModifierRow[];
    /** The exclusive items in the bag that help this Pokémon; empty when none does. */
    bagItems: StatusBagItemRow[];
    /**
     * Every IQ skill this Pokémon has unlocked, read-only, in the IQ table's
     * order; `null` when the subject has no IQ group to read them from.
     * The modifiers above keep only the skills that move a number; this is
     * the whole list (owner 2026-12-06: a Pokémon's skills were visible only
     * at Chansey's desk, where they are changed).
     */
    iqSkills: StatusIqSkillRow[] | null;
}

/** An exclusive item that helps the subject from the bag. */
export interface StatusBagItem {
    itemId: string;
    /** It is in another player's bag: in a party, everyone's items help everyone. */
    lent?: true;
}

export interface StatusBagItemRow extends StatusBagItem {
    /** What it adds to the numbers above, a line a stat; empty for any other effect. */
    stats: LogLine[];
    /** Any other effect in words, item text and so English (#5348); null for a stat item. */
    effect: string | null;
}

/** One unlocked IQ skill: its registry name and its effect line, both data. */
export interface StatusIqSkillRow {
    name: string;
    effect: string;
    /**
     * False when the player switched it off for this Pokémon (owner
     * 2026-12-10): still learned and still listed, but it does nothing in a
     * dungeon until it is switched back on.
     */
    on: boolean;
}

/** The stat fields a report reads. `EntityStats` satisfies it as-is. */
export interface StatusSubjectStats {
    hp: number;
    maxHp: number;
    atk: number;
    def: number;
    spAtk: number;
    spDef: number;
    speed: number;
    level: number;
    iq?: number;
    iqGroup?: string;
    /** Switched-off IQ skills (`EntityStats.iqSkillsOff`); absent = all on. */
    iqSkillsOff?: readonly string[];
    ability?: string;
    secondAbility?: string;
    types?: readonly string[];
    travelSpeed?: number;
    /** `EntityStats.permanentBoosts`: what a live body has been given for good. */
    permanentBoosts?: PermanentBoosts;
    statStages?: Readonly<Partial<Record<StageStat, number>>> | null;
}

/**
 * Who the panel is about. `DungeonEntity` satisfies this structurally, and so
 * does the town's `{ speciesName, stats, heldItem }` triple — which is the
 * point: one function, one set of rows, two callers that cannot drift.
 */
export interface StatusSubject {
    speciesName: string;
    /** The player's own name for it (`PmdRosterEntry.nickname` / `DungeonEntity.nickname`). */
    nickname?: string;
    /** The forme it stands in, when not its own, and its Mega's (`statsSpeciesOf`). */
    formeSpecies?: string;
    megaForme?: string;
    stats: StatusSubjectStats;
    statuses?: readonly EntityStatus[] | null;
    heldItem?: string | null;
    heldItemSticky?: boolean;
    /**
     * The saved vitamin boosts, when the caller knows them (a roster member:
     * `PmdRosterEntry.statBoosts`). The stats above already include them;
     * this only says which part of each number came from a vitamin, so the
     * panel can mark it. Absent, the body's own record is read
     * (`permanentBoosts`); with neither there are no marks, which is never
     * "no vitamins".
     */
    statBoosts?: Readonly<Partial<Record<VitaminStat, number>>> | null;
    /** The bag's exclusive items that help it, already in `stats` (`rosterStatusSubject`). */
    bagItems?: readonly StatusBagItem[];
}

/** Weather tokens as the store spells them (`WeatherType`), or null for Clear. */
export type StatusWeather =
    | 'sunny'
    | 'rain'
    | 'sandstorm'
    | 'hail'
    | 'snow'
    | 'cloudy'
    | 'fog';

// ─── stat stages ───

/** Round a PMD 256-based multiplier to something a panel can print. */
function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

function stageRows(stats: StatusSubjectStats): StatStageRow[] {
    const table = stats.statStages;
    if (!table) return [];
    const rows: StatStageRow[] = [];
    for (const stat of STAGE_STATS) {
        const raw = table[stat];
        if (typeof raw !== 'number') continue;
        const neutralRaw = DEFAULT_PMD_STAT_STAGES[stat];
        rows.push({
            stat,
            label: statLabel(stat),
            stage: raw - neutralRaw,
            raw,
            multiplier: round2(statStageMultiplier(stat, raw)),
            neutral: raw === neutralRaw,
        });
    }
    return rows;
}

// ─── action speed ───

/**
 * One key per travel level rather than a pluralised sentence: "every other
 * turn" and "twice per turn" are different sentences in English and in
 * Spanish and in Japanese, and a `{{count}}` would force all three languages
 * through one shape none of them wants.
 *
 * The wording above 1 says each extra action can be anything, an attack
 * included, because that is what the engine does since #5790 (Explorers of
 * Sky's rule, owner 2026-12-06): `TurnEngine.runSpeedSubRound` gives a FULL
 * action per sub-round. It said "movement only" while the sub-rounds were;
 * a panel that promised otherwise would be lying about the one number a
 * player would plan around.
 */
const SPEED_RULE_KEY: Record<SpeedLevelName, string> = {
    half: 'story.status.speed.half',
    normal: 'story.status.speed.normal',
    double: 'story.status.speed.double',
    triple: 'story.status.speed.triple',
    quad: 'story.status.speed.quad',
};

export function speedLevelName(level: number): SpeedLevelName {
    if (level < 1) return 'half';
    if (level >= 4) return 'quad';
    if (level >= 3) return 'triple';
    if (level >= 2) return 'double';
    return 'normal';
}

function speedRow(stats: StatusSubjectStats): ActionSpeedRow | null {
    const level = stats.travelSpeed;
    if (typeof level !== 'number') return null;
    const name = speedLevelName(level);
    return { level, name, rule: logLine(SPEED_RULE_KEY[name]) };
}

// ─── held item ───

/** What the X-Ray Specs' families are called. Static keys: the validator scans them. */
const REVEAL_KEY: Record<MinimapReveal, string> = {
    items: 'story.status.reveal.items',
    foes: 'story.status.reveal.foes',
    buried: 'story.status.reveal.buried',
    traps: 'story.status.reveal.traps',
};

function heldItemRows(subject: StatusSubject): StatusModifierRow[] {
    const def = getItemDef(subject.heldItem ?? '');
    if (!def) return [];
    const rows: StatusModifierRow[] = [];
    const row = (id: string, effect: LogLine): StatusModifierRow => ({
        source: 'item',
        id: `item.${id}`,
        name: def.name,
        effect,
    });
    // Klutz (`held-item-gate.ts`): the item is held and does nothing, and
    // the panel says why rather than listing powers it does not have.
    const klutz = abilityDisablingHeldItem(subject.stats);
    if (klutz) {
        rows.push(row('klutz', logLine('story.status.item.klutz', { ability: klutz })));
        if (subject.heldItemSticky) rows.push(row('sticky', logLine('story.status.item.sticky')));
        return rows;
    }
    const held = def.held;

    for (const stat of ['atk', 'def', 'spAtk', 'spDef'] as const) {
        const amount = held?.[stat];
        if (amount) {
            rows.push(
                row(stat, logLine('story.status.item.stat', { stat: statLabel(stat), amount })),
            );
        }
    }
    // One row per blocked status rather than a joined list: a comma-separated
    // string cannot be translated, and two rows is what the item actually is.
    for (const type of held?.immuneStatuses ?? []) {
        rows.push(
            row(
                `immune.${type}`,
                logLine('story.status.item.immune', { status: statusNameLine(type) }),
            ),
        );
    }
    if (held?.recruitBonus) {
        rows.push(
            row(
                'recruit',
                logLine('story.status.item.recruit', {
                    percent: round2(held.recruitBonus * 100),
                }),
            ),
        );
    }
    // A RATE, not an amount: at 1 the line says "EXP equal to the damage",
    // because "+1 XP" read as one EXP a hit (#chat 2026-12-04).
    if (held?.xpFromDamage) {
        rows.push(
            row(
                'xp',
                held.xpFromDamage === 1
                    ? logLine('story.status.item.xp')
                    : logLine('story.status.item.xp-times', { amount: held.xpFromDamage }),
            ),
        );
    }
    for (const family of held?.revealsOnMap ?? []) {
        rows.push(
            row(
                `reveal.${family}`,
                logLine('story.status.item.reveal', { what: logLine(REVEAL_KEY[family]) }),
            ),
        );
    }
    if (held?.dungeonZoom) rows.push(row('zoom', logLine('story.status.item.zoom')));
    if (held?.thrownPierce) rows.push(row('pierce', logLine('story.status.item.pierce')));
    if (held?.thrownDamagePerLevel) {
        rows.push(row('throw-power', logLine('story.status.item.throw-power', {
            percent: round2(held.thrownDamagePerLevel * 100),
            level: BALANCE.pierceBandThrowFromLevel,
        })));
    }
    if (held?.critBonus) {
        rows.push(row('crit', logLine('story.status.item.crit', { percent: round2(held.critBonus * 100) })));
    }
    if (held?.weatherProof) rows.push(row('weather', logLine('story.status.item.weather')));
    // Everything the bag can be made to hold is holdable, and most of it does
    // nothing there. Say so rather than leaving an item off the panel that
    // the player can see on the sprite.
    if (rows.length === 0) rows.push(row('none', logLine('story.status.item.none')));
    if (subject.heldItemSticky) rows.push(row('sticky', logLine('story.status.item.sticky')));
    return rows;
}

// ─── the bag's exclusive items ───

/** One row an item, saying what it does: a stat as the held item's rows say it, the rest as the bag does. */
function bagItemRow(item: StatusBagItem): StatusBagItemRow[] {
    const facts = getItemDef(item.itemId)?.exclusive;
    if (!facts) return [];
    const { effect } = facts;
    const line = (stat: string, amount: number | undefined) =>
        amount ? [logLine('story.status.item.stat', { stat: statLabel(stat), amount })] : [];
    const stats =
        effect.kind === 'statBoost'
            ? (['atk', 'def', 'spAtk', 'spDef'] as const).flatMap(stat => line(stat, effect[stat]))
            : effect.kind === 'maxHpBoost'
              ? line('maxHp', effect.amount)
              : [];
    return [{ ...item, stats, effect: stats.length > 0 ? null : describeExclusiveEffectOnly(facts) }];
}

// ─── statuses ───

/**
 * The params each status's line interpolates, drawn from the same knobs the
 * engine ticks with. A status with no entry takes no params — its sentence is
 * a rule, not a number ("Cannot act until it thaws").
 *
 * `status.data.moveName` is the one param that comes off the status itself:
 * Encore and Disable are meaningless without the move they name, which is the
 * same reason `STATUS_META.applyMsg` takes it.
 */
function statusParams(status: EntityStatus): Record<string, string | number> {
    switch (status.type) {
        case 'poison':
        case 'badPoison':
            // The sentence carries the rest of the EoS rule in words: the
            // first beat on the next turn (`firstTurn: 1`), and no natural
            // regen while it holds (`applyNaturalRegen`).
            return {
                damage: BALANCE.statusDot[status.type].damage,
                turns: BALANCE.statusDot[status.type].everyTurns,
            };
        case 'burn':
            // The first beat on the next turn (`firstTurn: 1`), as the
            // poisons'. The cut is 204/256 in EoS, printed to two places
            // ("about x0.8"), the way a stage multiplier is.
            return {
                damage: BALANCE.statusDot.burn.damage,
                turns: BALANCE.statusDot.burn.everyTurns,
                scalar: round2(BALANCE.burnDamageScalar),
            };
        case 'paralysis':
            return { percent: Math.round(BALANCE.paralysisSkipChance * 100) };
        case 'confusion':
            return { percent: Math.round(BALANCE.confusionRedirectChance * 100) };
        case 'infatuation':
            return { percent: Math.round(BALANCE.infatuationSkipChance * 100) };
        case 'reflect':
        case 'lightScreen':
            return { scalar: BALANCE.screenDamageScalar };
        case 'leechSeed':
            return { damage: BALANCE.leechSeedDamage, turns: BALANCE.leechSeedEveryTurns };
        case 'curse':
            return { percent: Math.round(BALANCE.curseMaxHpFraction * 1000) / 10, turns: BALANCE.curseEveryTurns };
        case 'nightmare':
            return { damage: BALANCE.nightmareDamage, turns: BALANCE.nightmareEveryTurns };
        case 'ingrain':
            return { heal: BALANCE.ingrainHeal, turns: BALANCE.ingrainEveryTurns };
        case 'aquaRing':
            return { heal: BALANCE.aquaRingHeal, turns: BALANCE.aquaRingEveryTurns };
        case 'wish':
            return { percent: Math.round(BALANCE.wishRegenFraction * 1000) / 10 };
        case 'setDamage':
            return { damage: BALANCE.setDamageAmount };
        case 'blinker':
            return { tiles: BALANCE.blinkerSightTiles };
        case 'charged':
            // Wind Power and Electromorphosis's charge (#6486, part 21).
            return { scalar: BALANCE.abilities.chargedPowerScalar };
        case 'wideOpen':
            // Glaive Rush's drawback (doc 83 §3.11).
            return { scalar: BALANCE.wideOpenDamageScalar };
        case 'dropeye':
            // The box on a floor with no darkness; a dark floor's own box is
            // the sentence's "or a dark floor's own distance".
            return { tiles: BALANCE.dropeyeSightTiles };
        case 'whiffer':
            // The share of an ordinary roll that still lands, off the same
            // stage table the accuracy check reads — so the sentence moves
            // with the row in STATUS_META, never with a copy of its number.
            return {
                percent: Math.round(
                    stageToMultiplier(
                        Math.max(0, 10 + (STATUS_META.whiffer.accuracyStages ?? 0)),
                    ) * 100,
                ),
            };
        case 'encore':
        case 'disable':
            return { move: status.data?.moveName ?? '' };
        default:
            return {};
    }
}

function statusRows(subject: StatusSubject): StatusModifierRow[] {
    return (subject.statuses ?? []).map(status => ({
        source: 'status' as const,
        id: `status.${status.type}`,
        name: statusNameLine(status.type),
        effect: logLine(`story.status.state.${status.type}`, statusParams(status)),
        // -1 is "until cured / floor end" (EntityStatus.turnsLeft) — a clock
        // with no number on it, so the row shows no clock at all.
        ...(status.turnsLeft >= 0 ? { turns: status.turnsLeft } : {}),
    }));
}

// ─── weather ───

/**
 * The weather's params, same rule as the statuses: every number comes off
 * BALANCE, and a weather whose effect is "Fire is stronger" takes none.
 * The chip weathers name the type line they spare inside their own sentence.
 */
function weatherParams(weather: StatusWeather): Record<string, string | number> {
    switch (weather) {
        case 'sandstorm':
        case 'hail':
        case 'snow':
            return {
                damage: BALANCE.damagingWeatherDamage,
                turns: BALANCE.damagingWeatherTickEvery,
            };
        case 'cloudy':
            return { scalar: BALANCE.cloudyNonNormalScalar };
        case 'fog':
            return { scalar: BALANCE.fogElectricScalar };
        default:
            return {};
    }
}

function weatherRows(
    subject: StatusSubject,
    weather: StatusWeather | null | undefined,
    regen: NaturalRegenRule,
): StatusModifierRow[] {
    if (!weather) return [];
    const rows: StatusModifierRow[] = [
        {
            source: 'weather',
            id: `weather.${weather}`,
            name: { key: `dungeon.hud.weather.${weather}` },
            effect: logLine(`story.status.weather.${weather}`, weatherParams(weather)),
        },
    ];
    // The chip weathers spare some type lines outright (weather-rules.ts), and
    // "does this one hurt ME" is the whole question a player opens the panel
    // with. Only said for a weather that has a chip to be spared from.
    if (
        (weather === 'sandstorm' || weather === 'hail' || weather === 'snow') &&
        weatherChipImmune(liveTypes(subject), weather)
    ) {
        rows.push({
            source: 'weather',
            id: `weather.${weather}.immune`,
            name: { key: `dungeon.hud.weather.${weather}` },
            effect: logLine('story.status.weather.immune'),
        });
    }
    // What the storm does to the healing of whoever it hurts. The engine's own
    // question, so an Overcoat or a Weather Band gets no such row.
    const healing = chipImmune(subject as DungeonEntity, weather) ? null : stormHealingEffect(regen, subject.stats.maxHp);
    if (healing) {
        rows.push({
            source: 'weather',
            id: `weather.${weather}.healing`,
            name: { key: `dungeon.hud.weather.${weather}` },
            effect: logLine(healing === 'none' ? 'story.status.weather.noHealing' : 'story.status.weather.slowHealing'),
        });
    }
    return rows;
}

// ─── ability and IQ ───

/** One row per ability: a Pokémon has both of its species' (Explorers of Sky). */
function abilityRows(subject: StatusSubject): StatusModifierRow[] {
    const { ability, secondAbility } = subject.stats;
    return [ability, secondAbility !== ability ? secondAbility : undefined]
        .filter((name): name is string => !!name)
        .map(name => {
            const desc = getPMDAbilityDesc(name);
            return {
                source: 'ability' as const,
                id: `ability.${name}`,
                name,
                effect: desc
                    ? logLine('story.status.ability.desc', { desc })
                    : logLine('story.status.ability.unknown'),
            };
        });
}

/**
 * The IQ skills that move a NUMBER on this Pokémon's stat line, and only
 * those. The other ~55 are combat and exploration hooks with no standing
 * contribution to print — the wiki is where the full list lives, and a panel
 * that listed fifty skills would bury the six that changed the stats above
 * it.
 *
 * Each row's magnitude is the constant `applyIqStatSkills` applied, imported
 * rather than retyped.
 */
const IQ_STAT_SKILLS: readonly { skill: string; key: string; params?: Record<string, number> }[] = [
    {
        skill: 'Brick Tough',
        key: 'story.status.iq.brick-tough',
        params: { amount: BRICK_TOUGH_MAX_HP },
    },
    {
        skill: 'Aggressor',
        key: 'story.status.iq.aggressor',
        params: { up: STAT_TRADE_UP, down: STAT_TRADE_DOWN },
    },
    {
        skill: 'Defender',
        key: 'story.status.iq.defender',
        params: { up: STAT_TRADE_UP, down: STAT_TRADE_DOWN },
    },
    {
        skill: 'Time Tripper',
        key: 'story.status.iq.time-tripper',
        params: { levels: TIME_TRIPPER_SPEED_LEVELS },
    },
    { skill: 'All-Terrain Hiker', key: 'story.status.iq.all-terrain-hiker' },
    { skill: 'Absolute Mover', key: 'story.status.iq.absolute-mover' },
];

function iqRows(subject: StatusSubject): StatusModifierRow[] {
    const { iq, iqGroup, iqSkillsOff } = subject.stats;
    if (iq == null || iq <= 0) return [];
    const rows: StatusModifierRow[] = [
        {
            source: 'iq',
            id: 'iq.points',
            name: String(iq),
            effect: iqGroup
                ? logLine('story.status.iq.points', { iq, group: iqGroup })
                : logLine('story.status.iq.points-ungrouped', { iq }),
        },
    ];
    if (!iqGroup) return rows;
    for (const entry of IQ_STAT_SKILLS) {
        // A switched-off stat skill moves no number, so it is no modifier.
        if (!hasIqSkill(iq, iqGroup, entry.skill, iqSkillsOff)) continue;
        rows.push({
            source: 'iq',
            id: `iq.${entry.skill}`,
            name: entry.skill,
            effect: logLine(entry.key, entry.params),
        });
    }
    return rows;
}

/**
 * The whole unlocked list, for the sheet's IQ skills section. Names and
 * effect lines are registry data (`IQ_SKILL_EFFECTS`), English by design
 * for now (#5348), the same rule as an item or ability name here.
 */
function iqSkillRows(stats: StatusSubjectStats): StatusIqSkillRow[] | null {
    if (!stats.iqGroup) return null;
    return unlockedIqSkills(stats.iq ?? 0, stats.iqGroup).map(skill => ({
        name: skill.name,
        effect: skill.effect,
        on: !stats.iqSkillsOff?.includes(skill.name),
    }));
}

// ─── vitamins ───

/** The boosts the subject is known to have; undefined when nobody said. */
function knownBoosts(subject: StatusSubject): Readonly<PermanentBoosts> | undefined {
    return subject.statBoosts ?? subject.stats.permanentBoosts;
}

/** How much of a boost counts (`countedBoost`); anything that is no boost is no mark. */
function vitaminBoost(subject: StatusSubject, stat: VitaminStat): number {
    return countedBoost(subject.speciesName, stat, knownBoosts(subject)?.[stat]);
}

function vitaminMost(subject: StatusSubject, stat: VitaminStat): number {
    return knownBoosts(subject) ? boostLimit(subject.speciesName, stat) : 0;
}

// ─── the report ───

/**
 * Everything the Status panel shows about one Pokémon, in one pure call.
 *
 * `weather` is the floor's (`DungeonTurnStore.currentWeather()`); pass `null`
 * in town, where there is none. `regen` is how the run heals the team
 * (`DungeonRunService.naturalRegenRule`), for what a storm does to it.
 * `bagItems` is a floor's list (`floorBagItems`); a roster subject carries its own.
 */
export function describeStatus(
    subject: StatusSubject,
    weather: StatusWeather | null | undefined = null,
    regen: NaturalRegenRule = FLAT_REGEN,
    bagItems: readonly StatusBagItem[] = subject.bagItems ?? [],
): StatusReport {
    const stats = subject.stats;
    const stages = stageRows(stats);
    return {
        speciesName: subject.speciesName,
        name: validNickname(subject.nickname) ?? subject.speciesName,
        level: stats.level,
        hp: stats.hp,
        maxHp: stats.maxHp,
        maxHpVitaminBoost: vitaminBoost(subject, 'maxHp'),
        maxHpVitaminMost: vitaminMost(subject, 'maxHp'),
        baseStats: BASE_STATS.map(stat => ({
            stat,
            label: statLabel(stat),
            value: stats[stat],
            vitaminBoost: vitaminBoost(subject, stat),
            vitaminMost: vitaminMost(subject, stat),
        })),
        speciesTotal: lastIqSkillsOn() ? baseStatTotal(statsSpeciesOf(subject)) : null,
        stages,
        stagesChanged: stages.some(row => !row.neutral),
        speed: speedRow(stats),
        // Grouped in reading order: what you are wearing, what is wrong with
        // you, what the floor is doing, then the two things that are simply
        // true about this Pokémon.
        modifiers: [
            ...heldItemRows(subject),
            ...statusRows(subject),
            ...weatherRows(subject, weather, regen),
            ...abilityRows(subject),
            ...iqRows(subject),
        ],
        bagItems: bagItems.flatMap(bagItemRow),
        iqSkills: iqSkillRows(stats),
    };
}

// ─── the town subject ───

/** The roster fields the town panel reads. `PmdRosterEntry` satisfies it. */
export interface RosterStatusEntry {
    /** Its roster id, which an egg item is bound to. */
    id?: string;
    species: string;
    nickname?: string;
    dexNo: number;
    level: number;
    iq?: number;
    /** IQ skills switched off for it (schema v15); absent = all on. */
    iqSkillsOff?: readonly string[];
    heldItem?: string | null;
    heldItemSticky?: boolean;
    statBoosts?: Partial<Record<VitaminStat, number>>;
    /** Its moveset: a forme a move switches (Relic Song) is only kept while it knows the move. */
    moves?: readonly string[];
    /** The forme chosen for it in town (schema v14), read through `entryFormeSpecies`. */
    forme?: string;
    /** The partner it is fused with (schema v18), read through `entryFormeSpecies`. */
    fusedWith?: FusionNote;
}

/** The town bag as the Status panel reads it: `SaveService.getBag` and `CarriedEgg.itemBindings`. */
export interface RosterStatusBag {
    rows: readonly SlotRow[];
    bindings: readonly EggItemBinding[];
}

/**
 * A roster member as the Status panel sees it in TOWN — the stats it would
 * walk into a dungeon with, built the way dungeon entry builds them
 * (`dungeon.scene`: species + level, then the vitamins, then the IQ skills, in
 * that order, because the IQ trades are multiplicative and must land last).
 * A Pokémon kept in a forme (a Meloetta in Pirouette) shows that forme's
 * stats, types and ability, the forme it enters in (`entryFormeSpecies`), and
 * so does one its held item puts in a forme (Origin Dialga, doc 109) or one that
 * is fused with another (Black Kyurem, doc 113).
 *
 * `bag` is the town bag: its exclusive items that help this Pokémon are in the
 * numbers and listed, by the dungeon's own bag hook (`exclusiveGrants`), as
 * they will be on the floor. A sticky copy does not count there, nor here.
 *
 * The two floor-state fields are deliberately dropped rather than defaulted:
 * `statStages` and `travelSpeed` describe what happened to you on a FLOOR —
 * the engine resets both on the stairs — so a town panel that showed "every
 * stat neutral, acts once per turn" would be answering a question the player
 * cannot be asking. Absent, `describeStatus` prints no stage table and no
 * speed rule, which is the whole of "no dungeon-only rows".
 */
export function rosterStatusSubject(entry: RosterStatusEntry, bag?: RosterStatusBag): StatusSubject {
    const forme = entryFormeSpecies({ ...entry, moves: entry.moves ?? [] });
    const stats = createRosterStats({ ...entry, xp: 0 }, forme);
    const member = { id: 'member', species: entry.species, rosterId: entry.id ?? null };
    const set = exclusiveBagEntries(
        (bag?.rows ?? []).filter(row => row.qty > (row.stickyQty ?? 0)).map(row => row.itemId),
        bag?.bindings ?? [],
        entry.id ? [entry.id] : [],
    );
    applyExclusiveGrant(stats, exclusiveGrants(set, [member]).get(member.id) ?? {});
    const { statStages: _stages, travelSpeed: _speed, ...roster } = stats;
    return {
        speciesName: entry.species,
        ...(entry.nickname ? { nickname: entry.nickname } : {}),
        ...(forme ? { formeSpecies: forme } : {}),
        stats: roster,
        heldItem: entry.heldItem,
        heldItemSticky: entry.heldItemSticky,
        statBoosts: entry.statBoosts ?? {},
        bagItems: exclusiveItemsHelping(set, member).map(itemId => ({ itemId })),
    };
}
