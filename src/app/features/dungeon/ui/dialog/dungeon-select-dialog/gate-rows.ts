import type { DungeonDef } from '../../../../../shared/config/dungeon-registry';
import {
    DUNGEON_REGISTRY,
    bossLevel,
    dungeonBossLevel,
    dungeonLevel,
    dungeonEnemyLevel,
    enemyLevelForFloor,
    getDungeonById,
    rankBand,
} from '../../../../../shared/config/dungeon-registry';
import type { RegionDef, ThreadDef } from '../../../../../shared/config/regions/regions.config';
import { placementFor, threadsInRegion } from '../../../../../shared/config/regions/regions.config';
import type { LockReason } from '../../../../story/lib/progression/unlock';
import type { StoryDescentDef } from '../../../../story/config/story-descents.config';
import { storyDescentDungeon, storyDescentLevel } from '../../../../story/config/story-descents.config';
import { lockReasonLabel } from '../../../../story/lib/progression/lock-reason-label';
import { PIT_BOSS_INTERVAL, PIT_ENTRY_LEVEL, PIT_ID, pitName } from '../../../../../shared/config/pit-config';
import { RAID_FLOORS, RAID_ID, raidBossLevel, raidEnemyLevel } from '../../../../../shared/config/raid-config';
import { SEEDED_DAILY_ID, SEEDED_WEEKLY_ID } from '../../../lib/seeded-run';

/**
 * The dungeon gate's ROW BUILDERS, extracted from the retired
 * `DungeonSelectDialogComponent` (doc 69 §11 G1, retired with G9) and now
 * read by Set Out Exploring (`set-out-rows.ts`): what is in a region, why a
 * door is shut, what a level range says. Each builder takes its reads as a
 * `GateRowContext`; `set-out-rows.spec.ts`, `gate-detail.spec.ts` and the
 * gate's component spec hold the behaviour.
 */

/** Translate a key; the one seam the builders reach i18n through. */
export type GateTranslate = (key: string, params?: Record<string, string | number>) => string;

/** Everything a row needs to know about the save, as plain reads. */
export interface GateRowContext {
    readonly t: GateTranslate;
    isUnlocked(dungeonId: string): boolean;
    isCleared(dungeonId: string): boolean;
    isRegionArrived(regionId: string): boolean;
    whyDungeonLocked(dungeonId: string): LockReason | null;
    whyRegionLocked(regionId: string): LockReason | null;
    whyThreadLocked(threadId: string): LockReason | null;
    /** Accepted missions targeting this dungeon (doc 08 §1 markers). */
    missionCount(dungeonId: string): number;
    /** A group's collapse state: the player's override, else `open`. */
    isExpanded(groupId: string, open: boolean): boolean;
    /**
     * The story descent a run of this dungeon would be right now (doc 68
     * §3.9), or null for the full depth. The row then states the descent's
     * levels, not the registry's (R59: Apple Woods read "Lv. 89" while the
     * story's run of it is Lv. 48). Optional: a caller with no story.
     */
    storyDescent?(dungeonId: string): StoryDescentDef | null;
}

export interface DungeonRow {
    kind: 'dungeon';
    /** `def.id`; the list tracks every row by this, specials included. */
    id: string;
    def: DungeonDef;
    unlocked: boolean;
    cleared: boolean;
    recommendedLevel: number;
    band: string;
    /** Accepted missions targeting this dungeon (doc 08 §1 markers). */
    missionCount: number;
    /** Enemy level on the first regular floor (the ramp's entry point). */
    levelMin: number;
    /** Enemy level on the last regular floor. */
    levelMax: number;
    /** The boss's level, above the whole floor ramp. */
    bossLv: number;
    /**
     * Why this door is shut, in words (doc 21 §4.3: a locked entry exposes
     * its state as TEXT, never as a dimmed colour). Empty when open.
     */
    lockLabel: string;
    /** One step in for a lateral route's dungeons, so the grouping reads. */
    indent: 0 | 1;
}

/**
 * A region (doc 21 §2.2) or a lateral route (§2.3), as a row of the same
 * list its dungeons are in. A BUTTON that folds the group: see the old
 * dialog's note on why it is not a passive header (doc 29 §3.2).
 */
export interface GroupRow {
    kind: 'region' | 'route';
    /** `region:<id>` / `route:<id>`: the list's track key. */
    id: string;
    groupId: string;
    /** `.index` column: the disclosure triangle, where a dungeon states its number. */
    glyph: string;
    label: string;
    blurb: string;
    band: string;
    /** Tier band for a region, "n of m open" for a route. */
    level: string;
    open: boolean;
    expanded: boolean;
}

/**
 * The pit and the weekly raid, as rows of the list (job 607), and the two
 * seeded runs beside them (doc 87 §4.4, SR-3): the Daily Descent and the
 * Weekly Trial.
 */
export interface SpecialRow {
    kind: 'pit' | 'raid' | 'daily' | 'weekly';
    /** `PIT_ID` / `RAID_ID` / `SEEDED_DAILY_ID` / `SEEDED_WEEKLY_ID`: the sentinel the hub routes on, and the track key. */
    id: string;
    /** `.index` column: ∞ / ✨ / ☀ / ★, where a dungeon states its number. */
    glyph: string;
    label: string;
    blurb: string;
    band: string;
    /** '' for the pit, which is endless and has no ramp to state. */
    level: string;
    /** The header caption's half of this row ("Pit open"). */
    status: string;
    /** A seeded run whose floors changed since its day or week began (doc 87 §12): an icon beside the row says so. */
    newFloors?: true;
}

/** Every row of the gate's cursor list, in list order. */
export type GateRow = SpecialRow | GroupRow | DungeonRow;

/**
 * A seeded run's row, as the gate words it (`seeded-gate.ts`): where today's
 * attempt or this week's best stands, and how long the run stays.
 */
export interface SeededGateEntry {
    /** "Today's attempt: open", "In progress: B12F", "Played: B47F · 38:12". */
    readonly status: string;
    /** "5 h 12 min left". */
    readonly timeLeft: string;
    /** Whether its floors changed since the day or week began (doc 87 §12). The time left is the same either way. */
    readonly newFloors?: boolean;
    /** The weekly's preset team by name ("Kanto Starters"); absent for the daily. */
    readonly preset?: string;
    /** The week's omen by name ("Trawl", doc 95 §1.4); absent for the daily and a week with none. */
    readonly omen?: string;
    /** Where the week's one rewarded attempt stands (doc 87 §10.3): "Rewarded attempt ready". Absent for the daily, and with nothing to say. */
    readonly reward?: string;
}

/** What the special rows need beyond the context: which are open, and the week's raid. */
export interface GateSpecials {
    readonly pit: boolean;
    /** Null while the raid is shut. */
    readonly raid: { readonly name: string; readonly claimed: boolean } | null;
    /** The seeded runs (doc 87 §4.4), open with the Pit and the raid; null or absent while shut. */
    readonly seeded?: { readonly daily: SeededGateEntry; readonly weekly: SeededGateEntry } | null;
}

/**
 * The raid's level wall, straight from raid-config: never literals, so the
 * label tracks whatever the balance ticket decides.
 */
export const RAID_LEVELS = {
    min: raidEnemyLevel(1),
    max: raidEnemyLevel(RAID_FLOORS),
    boss: raidBossLevel(),
} as const;

/** The pit and the raid open once the first dungeon proves the loop. */
export const SPECIALS_OPEN_AFTER = 'tiny-woods';

/** A `LockReason` as a sentence: the helper the world map shares (doc 41 §8). */
export function gateReasonLabel(t: GateTranslate, reason: LockReason | null): string {
    return lockReasonLabel(reason, (key, params) => t(key, params));
}

/** `Lv. min–max · Boss Lv. boss`, always derived from config functions. */
export function levelRangeLabel(t: GateTranslate, min: number, max: number, boss: number): string {
    return t('dungeon_select.level_range', { min, max, boss });
}

export function dungeonRow(ctx: GateRowContext, def: DungeonDef, indent: 0 | 1): DungeonRow {
    const descent = ctx.storyDescent?.(def.id) ?? null;
    const dl = descent ? storyDescentLevel(descent) : dungeonLevel(def.index);
    // The floors the levels ramp over: the descent's own, as the run's are (`DungeonRunService.totalFloors`).
    const floors = descent ? storyDescentDungeon(def, descent).floors : def.floors;
    const unlocked = ctx.isUnlocked(def.id);
    return {
        kind: 'dungeon',
        id: def.id,
        def,
        unlocked,
        cleared: ctx.isCleared(def.id),
        recommendedLevel: dl,
        band: rankBand(def.index),
        missionCount: ctx.missionCount(def.id),
        // The floors' levels as the run spawns them, the opening ease included.
        levelMin: descent ? enemyLevelForFloor(dl, 1, floors) : dungeonEnemyLevel(def, 1),
        levelMax: descent ? enemyLevelForFloor(dl, floors, floors) : dungeonEnemyLevel(def, floors),
        bossLv: descent ? bossLevel(dl) : dungeonBossLevel(def),
        lockLabel: unlocked ? '' : gateReasonLabel(ctx.t, ctx.whyDungeonLocked(def.id)),
        indent,
    };
}

/**
 * The pit and the raid, as the list's first rows once they unlock, then the
 * Daily Descent and the Weekly Trial (SR-3). Order is fixed (pit, raid,
 * daily, weekly), so "the top of the gate" survives the week's raid
 * changing.
 */
export function specialRows(ctx: Pick<GateRowContext, 't'>, specials: GateSpecials): SpecialRow[] {
    const { t } = ctx;
    const out: SpecialRow[] = [];
    if (specials.pit) {
        out.push({
            kind: 'pit',
            id: PIT_ID,
            glyph: '∞',
            label: pitName(key => t(key)),
            blurb: t('dungeon_select.pit_blurb', { level: PIT_ENTRY_LEVEL, interval: PIT_BOSS_INTERVAL }),
            band: t('dungeon_select.pit_band'),
            level: '',
            status: t('dungeon_select.status_pit'),
        });
    }
    if (specials.raid) {
        const claimed = specials.raid.claimed;
        out.push({
            kind: 'raid',
            id: RAID_ID,
            glyph: '✨',
            label: specials.raid.name,
            blurb: t(claimed ? 'dungeon_select.raid_blurb_claimed' : 'dungeon_select.raid_blurb_unclaimed', {
                floors: RAID_FLOORS,
            }),
            band: t(claimed ? 'dungeon_select.raid_band_claimed' : 'dungeon_select.raid_band'),
            level: levelRangeLabel(t, RAID_LEVELS.min, RAID_LEVELS.max, RAID_LEVELS.boss),
            status: t(claimed ? 'dungeon_select.status_raid_claimed' : 'dungeon_select.status_raid'),
        });
    }
    if (specials.seeded) {
        const { daily, weekly } = specials.seeded;
        out.push({
            kind: 'daily',
            id: SEEDED_DAILY_ID,
            glyph: '☀',
            label: t('dungeon.seeded.name.daily'),
            blurb: t('set_out.seeded.daily_blurb', { status: daily.status, left: daily.timeLeft }),
            band: t('set_out.seeded.band'),
            level: '',
            status: daily.status,
            ...(daily.newFloors ? { newFloors: true as const } : {}),
        });
        out.push({
            kind: 'weekly',
            id: SEEDED_WEEKLY_ID,
            glyph: '★',
            label: t('dungeon.seeded.name.weekly'),
            // The week's omen rides beside the preset, by name (doc 95 §1.4).
            // The reward's stand goes first: the row is one line, cut at its end.
            blurb: t(weekly.reward ? 'set_out.seeded.weekly_blurb_reward' : 'set_out.seeded.weekly_blurb', {
                ...(weekly.reward ? { reward: weekly.reward } : {}),
                preset: weekly.omen
                    ? t('dungeon.seeded.modifier.with_preset', { preset: weekly.preset ?? '', omen: weekly.omen })
                    : (weekly.preset ?? ''),
                status: weekly.status,
                left: weekly.timeLeft,
            }),
            band: t('set_out.seeded.band'),
            level: '',
            status: weekly.status,
            ...(weekly.newFloors ? { newFloors: true as const } : {}),
        });
    }
    return out;
}

export function regionRow(ctx: GateRowContext, def: RegionDef, open: boolean, expanded: boolean): GroupRow {
    const { t } = ctx;
    const ids = DUNGEON_REGISTRY.filter(d => placementFor(d.id)?.regionId === def.id);
    const openCount = ids.filter(d => ctx.isUnlocked(d.id)).length;
    return {
        kind: 'region',
        id: `region:${def.id}`,
        groupId: def.id,
        glyph: expanded ? '▾' : '▸',
        label: t(`${def.keyBase}.name`),
        // A shut region shows its traveller rumour, so there is something
        // to want; an open one says how much of it is still ahead.
        blurb: open
            ? t('dungeon_select.group_open', { open: openCount, total: ids.length })
            : t(`${def.keyBase}.rumour`),
        band: t(open ? 'dungeon_select.region_band' : 'dungeon_select.region_band_shut'),
        level: open
            ? t('dungeon_select.tier_range', { min: def.tierRange[0], max: def.tierRange[1] })
            : gateReasonLabel(t, ctx.whyRegionLocked(def.id)),
        open,
        expanded,
    };
}

export function routeRow(ctx: GateRowContext, def: ThreadDef, open: boolean, expanded: boolean): GroupRow {
    const { t } = ctx;
    const openCount = def.dungeonIds.filter(id => ctx.isUnlocked(id)).length;
    return {
        kind: 'route',
        id: `route:${def.id}`,
        groupId: def.id,
        glyph: expanded ? '▾' : '▸',
        label: t(`${def.keyBase}.name`),
        blurb: t(`${def.keyBase}.blurb`),
        band: t(open ? 'dungeon_select.route_band' : 'dungeon_select.route_band_shut'),
        level: open
            ? t('dungeon_select.group_open', { open: openCount, total: def.dungeonIds.length })
            : gateReasonLabel(t, ctx.whyThreadLocked(def.id)),
        open,
        expanded,
    };
}

/**
 * A region's rows under its header: its spine dungeons, then each of its
 * lateral routes with that route's dungeons under it. The one builder for
 * the flat gate, the map's scoped panel and the new gate's Free Exploration
 * tab, so none of them can disagree about what is in a region.
 */
export function regionContents(ctx: GateRowContext, region: RegionDef): GateRow[] {
    const out: GateRow[] = [];
    for (const def of DUNGEON_REGISTRY) {
        const placement = placementFor(def.id);
        if (placement?.regionId !== region.id || placement.threadId) continue;
        out.push(dungeonRow(ctx, def, 0));
    }
    for (const thread of threadsInRegion(region.id)) {
        const routeOpen = thread.dungeonIds.some(id => ctx.isUnlocked(id));
        const routeExpanded = ctx.isExpanded(thread.id, routeOpen);
        out.push(routeRow(ctx, thread, routeOpen, routeExpanded));
        if (!routeExpanded) continue;
        for (const id of thread.dungeonIds) {
            const def = getDungeonById(id);
            if (def) out.push(dungeonRow(ctx, def, 1));
        }
    }
    return out;
}
