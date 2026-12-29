import { dungeonName, type DungeonDef } from '../../../../../shared/config/dungeon-registry';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import type { StoryQuestDef } from '../../../../story/config/story-quests';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { PIT_BOSS_INTERVAL, PIT_ENTRY_LEVEL, PIT_ID, PIT_SEGMENT_FLOORS, pitName } from '../../../../../shared/config/pit-config';
import { RAID_FLOORS, RAID_ID } from '../../../../../shared/config/raid-config';
import { apiConfigured } from '../../../../../shared/lib/http/online-features';
import { REGISTRATION_CONFIG, SEEDED_RUN_FLOORS_BY_MODE } from '@singularity/pmd-contracts';
import { SEEDED_DAILY_ID, SEEDED_WEEKLY_ID } from '../../../lib/seeded-run';
import type { SeededOmenLines } from '../../../lib/seeded-omen';
import {
    bossMatchup,
    firstClearCapPreview,
    partyFirstClearCapPreview,
    raidRecommendedLevel,
    type PartyFirstClearCapPreview,
} from './dungeon-entry-info';
import { RAID_LEVELS, type DungeonRow, type GateTranslate } from './gate-rows';
import { revealedStoryDepth, revealsFloorCount } from '../../../lib/floor-reveal';
import { bossAlwaysShiny, bossForme } from '../../../lib/boss/boss-variant';
import type { PitOrderInfo } from './pit-order-info';

/**
 * The gate's INFO builders: what a chosen entry says before anything is
 * entered (player feedback 2026-09-24). Extracted from the retired
 * `DungeonSelectDialogComponent` (doc 69 §11 G1/G2, G9); Set Out
 * Exploring's detail pane states these facts and rules.
 */

/** What an info pane is open on. */
export type EntryTarget =
    | { kind: 'dungeon'; row: DungeonRow }
    | { kind: 'pit' }
    | { kind: 'raid' }
    | { kind: 'daily' }
    | { kind: 'weekly' };

/** One line of the info pane's fact list. */
export interface EntryFact {
    /** The fact's id (`dungeon_select.info.label.<key>`), so a pane can pick its own. */
    key: string;
    label: string;
    value: string;
}

/** The info pane, resolved: every string translated, every number derived. */
export interface EntryInfo {
    kind: EntryTarget['kind'];
    /** What the dialog closes with on Enter (a def, or the Pit/Raid sentinel). */
    result: DungeonDef;
    title: string;
    band: string;
    /** Null for the Pit: everyone enters at the same level, so none is recommended. */
    recommended: number | null;
    /**
     * The first-clear cap (doc 02 §3.1) the party WILL enter under: null once
     * cleared, for the Pit/Raid, and online when only a teammate's record
     * could bring it (the note says so instead: no member reads "capped").
     */
    levelCap: number | null;
    /**
     * The cap the party MAY enter under (online, the viewer has cleared it):
     * the new gate's level-cap tile states it as a possibility. Null when no
     * cap can apply at all.
     */
    possibleCap: number | null;
    /** Online only: why the party is, or may be, capped (doc 55 §4.7). */
    partyCapNote: string | null;
    facts: EntryFact[];
    rules: string[];
    storyQuests: StoryQuestDef[];
}

/** Someone who will enter: you, or a connected player. */
export interface GateEntrant {
    id: string;
    species: string;
    level: number;
    name: string;
    slot: string;
}

/** What the info builders read beyond the row. */
export interface GateInfoContext {
    readonly t: GateTranslate;
    /** An online expedition: the entrants are the players, not the roster. */
    readonly onlineParty: boolean;
    readonly party: readonly PmdRosterEntry[];
    readonly onlineEntrants: readonly GateEntrant[];
    readonly raidClaimed: boolean;
    readonly raidBoss: string;
    readonly raidName: string;
    /**
     * The seeded runs' info (doc 87 §4.4, SR-3): the week's preset team by
     * name, and its members' level. Optional: the old callers have none.
     */
    readonly seeded?: SeededInfoContext;
    /** The Pit's order of the day (doc 106 §7). Absent or null, its dungeons come in the main quest's order. */
    readonly pitOrder?: PitOrderInfo | null;
    storyQuestsFor(dungeonId: string): StoryQuestDef[];
    /**
     * The story descent a run of this dungeon would be right now, in floors
     * (Keeper included), or null when it walks the full depth (doc 69 D16:
     * `storyDescentFor` + the director's `bossBeatAt`). Optional: the old
     * callers have no story.
     */
    storyDescentFloors?(dungeonId: string): number | null;
    /** Would a run of this dungeon meet wild Pokémon clearly weaker than their species (doc 01, "The main quest's line")? */
    wildsTonedDown?(dungeonId: string): boolean;
}

/** The peer slice the entrant list reads. */
export interface GatePeer {
    peerId: string;
    species: string;
    level?: number;
    name: string;
}

/** You + every connected player (allies sit out of multiplayer runs). */
export function gateEntrants(
    t: GateTranslate,
    party: readonly PmdRosterEntry[],
    peers: readonly GatePeer[],
): GateEntrant[] {
    const leader = party.find(m => m.partySlot === 0);
    const you: GateEntrant = {
        id: 'self',
        species: leader?.species ?? t('dungeon_select.info.your_leader'),
        level: leader?.level ?? 1,
        name: '',
        slot: t('dungeon_select.info.slot_you'),
    };
    return [
        you,
        ...peers.map(p => ({
            id: p.peerId,
            species: p.species,
            level: p.level ?? 1,
            name: p.name,
            slot: t('dungeon_select.info.slot_online'),
        })),
    ];
}

type FactOf = (key: string, value: string) => EntryFact;

/**
 * The fact builder, bound to a translator. Every call site names its key
 * as a quoted literal (`fact('floors', …)`): `i18n-keys.spec.ts` reads those
 * calls in THIS file to know which `dungeon_select.info.label.*` rows exist.
 */
function factOf(t: GateTranslate): FactOf {
    return (key, value) => ({ key, label: t(`dungeon_select.info.label.${key}`), value });
}

/** Boss type and weaknesses: only for a boss the player may already name. */
function matchupFacts(fact: FactOf, species: string): EntryFact[] {
    const matchup = bossMatchup(species);
    if (!matchup) return [];
    const facts = [fact('boss_type', matchup.types.join(' / '))];
    if (matchup.weakTo.length > 0) facts.push(fact('weak_to', matchup.weakTo.join(', ')));
    return facts;
}

/**
 * The boss's variant, when it is not the plain default (owner 2026-11-04):
 * its named forme ("Normal type" for Arceus, "Altered Forme" for Giratina)
 * and its coat when the coat is certain before the run ("✨ Shiny" for the
 * raid). Read from `boss-variant.ts`, the same lookup the boss floor spawns
 * from, so the gate cannot name a variant the arena does not field. A story
 * boss's shiny is a roll at the floor, so its coat is never stated here.
 */
function variantFacts(t: GateTranslate, fact: FactOf, species: string, shiny: boolean): EntryFact[] {
    const forme = bossForme(species);
    const parts: string[] = [];
    if (forme?.kind === 'type') parts.push(t('dungeon_select.info.value.boss_variant_type', { type: forme.type }));
    if (forme?.kind === 'forme') parts.push(t('dungeon_select.info.value.boss_variant_forme', { forme: forme.forme }));
    if (shiny) parts.push(t('dungeon_select.info.value.boss_variant_shiny'));
    if (parts.length === 0) return [];
    const value = parts.reduce((a, b) => t('dungeon_select.info.value.boss_variant_join', { a, b }));
    return [fact('boss_variant', value)];
}

/**
 * What the first-clear cap does here: to your party, or online to every
 * entrant (partners stay home, and any entrant's first clear caps everyone,
 * you included: `partyFirstClearCapPreview`).
 */
export function firstClearPreview(ctx: GateInfoContext, row: DungeonRow): PartyFirstClearCapPreview | null {
    if (ctx.onlineParty) return partyFirstClearCapPreview(row.def, row.cleared, ctx.onlineEntrants);
    const solo = firstClearCapPreview(row.def, row.cleared, ctx.party);
    return solo && { ...solo, certain: true };
}

/**
 * The pane's first-clear lines (doc 02 §3.1): the cap, who it touches, the
 * terms, in the conditional when only a teammate's first clear could bring it.
 */
function firstClearRules(t: GateTranslate, cap: PartyFirstClearCapPreview): string[] {
    const names = cap.affected
        .map(member =>
            t('dungeon_select.info.first_clear.member', { species: member.species, level: member.ownLevel }),
        )
        .join(', ');
    const affects =
        cap.affected.length === 0
            ? t('dungeon_select.info.first_clear.affects_none')
            : cap.certain
              ? t('dungeon_select.info.first_clear.affects', { level: cap.level, names })
              : t('dungeon_select.info.first_clear.affects_party', { level: cap.level, names });
    return [
        cap.certain
            ? t('dungeon_select.info.first_clear.rule', { level: cap.level })
            : t('dungeon_select.info.first_clear.rule_party', { level: cap.level }),
        affects,
        t('dungeon_select.info.first_clear.terms', { min: BALANCE.firstClearCapMinRecommendedLevel }),
    ];
}

/** Online: why the party is, or may be, capped. Solo has nothing to add. */
function partyCapNote(ctx: GateInfoContext, cap: PartyFirstClearCapPreview | null): string | null {
    if (!cap || !ctx.onlineParty) return null;
    return cap.certain
        ? ctx.t('dungeon_select.info.first_clear.party_self', { level: cap.level })
        : ctx.t('dungeon_select.info.first_clear.party_any', { level: cap.level });
}

/**
 * The Floors tile. A story descent says both lengths (doc 69 D16), the full
 * depth only once cleared (`floor-reveal.ts`), like the plain value.
 */
function floorsValue(ctx: GateInfoContext, row: DungeonRow): string {
    const { t } = ctx;
    const story = ctx.storyDescentFloors?.(row.def.id) ?? null;
    if (story !== null) {
        const depth = revealedStoryDepth(story, row.def.floors + 1, row.cleared);
        return depth.total === null
            ? t('dungeon_select.info.value.floors_story_hidden', { story: depth.story })
            : t('dungeon_select.info.value.floors_story', { story: depth.story, total: depth.total });
    }
    return revealsFloorCount(row.cleared)
        ? t('dungeon_select.info.value.floors', { floors: row.def.floors })
        : t('dungeon_select.info.value.floors_hidden');
}

export function dungeonEntryInfo(ctx: GateInfoContext, row: DungeonRow): EntryInfo {
    const { t } = ctx;
    const fact = factOf(t);
    // The row's level, which is a story descent's own while one applies (R59).
    const recommended = row.recommendedLevel;
    const cap = firstClearPreview(ctx, row);
    const boss = row.def.boss;
    const bossValue = !row.cleared
        ? t('dungeon_select.info.value.boss_hidden', { level: row.bossLv })
        : (boss.count ?? 1) > 1
          ? t('dungeon_select.info.value.boss_swarm', {
                species: boss.species,
                count: boss.count ?? 1,
                level: row.bossLv,
            })
          : t('dungeon_select.info.value.boss', { species: boss.species, level: row.bossLv });
    return {
        kind: 'dungeon',
        result: row.def,
        title: dungeonName(t, row.def),
        band: t('dungeon_select.info.band', { band: row.band }),
        recommended,
        levelCap: cap?.certain ? cap.level : null,
        possibleCap: cap ? cap.level : null,
        partyCapNote: partyCapNote(ctx, cap),
        facts: [
            fact('recommended', t('dungeon_select.info.value.recommended', { level: recommended })),
            fact('enemies', t('dungeon_select.info.value.enemies', { min: row.levelMin, max: row.levelMax })),
            // The depth is a first-clear reveal too (owner 2026-11-03,
            // `floor-reveal.ts`): the HUD pill hides its total by the same rule.
            fact('floors', floorsValue(ctx, row)),
            fact('boss', bossValue),
            // The boss is a silhouette until the first clear (doc 08 §1),
            // and its types and forme would name it, so they wait too. A
            // swarm is common Pokémon, never a forme worth a tile.
            ...(row.cleared && (boss.count ?? 1) <= 1 ? variantFacts(t, fact, boss.species, false) : []),
            ...(row.cleared ? matchupFacts(fact, boss.species) : []),
        ],
        rules: [
            ...(cap ? firstClearRules(t, cap) : []),
            ...(ctx.wildsTonedDown?.(row.def.id) ? [t('dungeon_select.info.dungeon_rule.toned_down')] : []),
        ],
        storyQuests: ctx.storyQuestsFor(row.def.id),
    };
}

/** Which dungeons the Pit wears, and in the order of the day how strong they are and who guards today (doc 106 §7). */
function pitOrderRules(t: GateTranslate, order: PitOrderInfo | null | undefined): string[] {
    if (!order) return [t('dungeon_select.info.pit_rule.segments', { floors: PIT_SEGMENT_FLOORS })];
    const [first, second] = order.guardians;
    return [
        t('dungeon_select.info.pit_rule.segments_daily', { floors: PIT_SEGMENT_FLOORS }),
        t('dungeon_select.info.pit_rule.strength'),
        t('dungeon_select.info.pit_rule.guardians', {
            first: first.species,
            firstFloor: first.floor,
            second: second.species,
            secondFloor: second.floor,
        }),
        ...(order.parkedDay === null ? [] : [t('dungeon_select.info.pit_rule.parked_day', { date: order.parkedDay })]),
    ];
}

export function pitEntryInfo(ctx: Pick<GateInfoContext, 't' | 'pitOrder'>): EntryInfo {
    const { t } = ctx;
    const fact = factOf(t);
    return {
        kind: 'pit',
        result: { id: PIT_ID } as unknown as DungeonDef,
        title: pitName(key => t(key)),
        band: t('dungeon_select.pit_band'),
        recommended: null,
        levelCap: null,
        possibleCap: null,
        partyCapNote: null,
        facts: [
            fact('floors', t('dungeon_select.info.value.floors_endless')),
            fact('entry_level', t('dungeon_select.info.value.pit_level', { level: PIT_ENTRY_LEVEL })),
            fact('boss', t('dungeon_select.info.value.pit_boss', { interval: PIT_BOSS_INTERVAL })),
        ],
        rules: [
            t('dungeon_select.info.pit_rule.copies', { level: PIT_ENTRY_LEVEL }),
            t('dungeon_select.info.pit_rule.moves', { level: PIT_ENTRY_LEVEL }),
            t('dungeon_select.info.pit_rule.picked'),
            ...pitOrderRules(t, ctx.pitOrder),
            // The range, never the floor (doc 97 §1)
            ...(BALANCE.pitRest.enabled
                ? [t('dungeon_select.info.pit_rule.rest', {
                      min: BALANCE.pitRest.minGapFloors,
                      max: BALANCE.pitRest.maxGapFloors,
                      cost: BALANCE.pitRest.relearnCost,
                      moves: BALANCE.pitRest.movesPerRun,
                  })]
                : []),
            // Doc 104 §6: how often, never which floor, and what a resume leaves in town
            ...(BALANCE.bagLimits.enabled
                ? [
                      ...(BALANCE.pitRest.enabled
                          ? [t('dungeon_select.info.pit_rule.restock', { floors: BALANCE.pitRest.restockEveryFloors })]
                          : []),
                      t('dungeon_select.info.pit_rule.resume'),
                  ]
                : []),
            // Only a run in the order of the day has them (`DungeonRunService.miniBosses`)
            ...(BALANCE.pitMiniBoss.enabled && ctx.pitOrder
                ? [t('dungeon_select.info.pit_rule.mini_boss', {
                      interval: BALANCE.pitMiniBoss.intervalFloors,
                      poke: BALANCE.pitMiniBoss.poke,
                  })]
                : []),
            // Said before setting out (doc 103 §1), where there is a register to file them
            ...(apiConfigured()
                ? [t('dungeon_select.info.pit_rule.registered', { interval: REGISTRATION_CONFIG.pitFloorInterval })]
                : []),
            t('dungeon_select.info.pit_rule.items'),
        ],
        storyQuests: [],
    };
}

export function raidEntryInfo(ctx: GateInfoContext): EntryInfo {
    const { t } = ctx;
    const fact = factOf(t);
    const boss = ctx.raidBoss;
    const recommended = raidRecommendedLevel();
    const claimed = ctx.raidClaimed;
    return {
        kind: 'raid',
        result: { id: RAID_ID } as unknown as DungeonDef,
        title: ctx.raidName,
        band: t(claimed ? 'dungeon_select.raid_band_claimed' : 'dungeon_select.raid_band'),
        recommended,
        levelCap: null,
        possibleCap: null,
        partyCapNote: null,
        facts: [
            fact('recommended', t('dungeon_select.info.value.recommended', { level: recommended })),
            fact('enemies', t('dungeon_select.info.value.enemies', { min: RAID_LEVELS.min, max: RAID_LEVELS.max })),
            fact('floors', t('dungeon_select.info.value.floors', { floors: RAID_FLOORS })),
            fact('boss', t('dungeon_select.info.value.boss', { species: boss, level: RAID_LEVELS.boss })),
            // A raid names its legendary up front, forme and coat: it is the headline.
            ...variantFacts(t, fact, boss, bossAlwaysShiny({ isPit: false, isRaid: true })),
            ...matchupFacts(fact, boss),
        ],
        rules: [
            t(claimed ? 'dungeon_select.info.raid_rule.claimed' : 'dungeon_select.info.raid_rule.claim_each', { boss }),
            t('dungeon_select.info.raid_rule.hp'),
            t('dungeon_select.info.raid_rule.enrage', {
                percent: Math.round(BALANCE.raidBossEnrageAtHpFraction * 100),
            }),
        ],
        storyQuests: [],
    };
}

/** What the seeded runs' info reads (`GateInfoContext.seeded`). */
export interface SeededInfoContext {
    /** The week's preset by name, or '' when no week resolves. */
    readonly presetName: string;
    /** The preset's members, leader first, as "Bulbasaur Lv 10". */
    readonly presetTeam: readonly { readonly species: string; readonly level: number }[];
    /**
     * The week's omen (doc 95 §1.4, RM-2): its name line, its upside and its
     * downside, each in words. Null or absent for a week with none.
     */
    readonly omen?: SeededOmenLines | null;
}

/**
 * The Daily Descent and the Weekly Trial (doc 87 §4.1, SR-3): 50 and 99
 * floors (`SEEDED_RUN_FLOORS_BY_MODE`, the length every run of the mode
 * has) in the Pit's shape, the team synced or preset, a fixed kit, nothing kept.
 * The facts are the at-a-glance line's two (floors, the level everyone
 * enters at); where the attempt stands and the time left are the event
 * panel's (`seeded-gate.ts`).
 */
export function seededEntryInfo(ctx: Pick<GateInfoContext, 't' | 'seeded'>, mode: 'daily' | 'weekly'): EntryInfo {
    const { t } = ctx;
    const fact = factOf(t);
    const weekly = mode === 'weekly';
    const team = ctx.seeded?.presetTeam ?? [];
    const presetLevel = team[0]?.level ?? null;
    const facts = [
        fact('floors', t('dungeon_select.info.value.seeded_floors', { floors: SEEDED_RUN_FLOORS_BY_MODE[mode] })),
        weekly
            ? fact(
                  'entry_level',
                  presetLevel === null
                      ? t('dungeon_select.info.value.seeded_preset')
                      : t('dungeon_select.info.value.seeded_preset_level', { level: presetLevel }),
              )
            : fact('entry_level', t('dungeon_select.info.value.pit_level', { level: BALANCE.seededRunEntryLevel })),
    ];
    const rules = weekly
        ? [
              t('dungeon_select.info.seeded_rule.preset', {
                  preset: ctx.seeded?.presetName ?? '',
                  team: team.map(member => member.species).join(', '),
              }),
              ...(ctx.seeded?.omen ? [ctx.seeded.omen.week, ctx.seeded.omen.upside, ctx.seeded.omen.downside] : []),
              t('dungeon_select.info.seeded_rule.kit_preset'),
              t('dungeon_select.info.seeded_rule.pinned'),
              t('dungeon_select.info.seeded_rule.unlimited'),
          ]
        : [
              t('dungeon_select.info.seeded_rule.copies', { level: BALANCE.seededRunEntryLevel }),
              t('dungeon_select.info.seeded_rule.kit'),
              t('dungeon_select.info.seeded_rule.rerolled'),
              t('dungeon_select.info.seeded_rule.one_attempt'),
          ];
    rules.push(
        t(weekly ? 'dungeon_select.info.seeded_rule.keeps_nothing_weekly' : 'dungeon_select.info.seeded_rule.keeps_nothing'),
        t('dungeon_select.info.seeded_rule.solo'),
        t('dungeon_select.info.seeded_rule.resume'),
    );
    return {
        kind: mode,
        result: { id: weekly ? SEEDED_WEEKLY_ID : SEEDED_DAILY_ID } as unknown as DungeonDef,
        title: t(weekly ? 'dungeon.seeded.name.weekly' : 'dungeon.seeded.name.daily'),
        band: t('set_out.seeded.band'),
        recommended: null,
        levelCap: null,
        possibleCap: null,
        partyCapNote: null,
        facts,
        rules,
        storyQuests: [],
    };
}

/** The info for any target, the one switch both gates share. */
export function entryInfo(ctx: GateInfoContext, target: EntryTarget): EntryInfo {
    if (target.kind === 'dungeon') return dungeonEntryInfo(ctx, target.row);
    if (target.kind === 'daily' || target.kind === 'weekly') return seededEntryInfo(ctx, target.kind);
    return target.kind === 'pit' ? pitEntryInfo(ctx) : raidEntryInfo(ctx);
}
