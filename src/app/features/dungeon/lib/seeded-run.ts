import {
    SEEDED_GENERATOR_PINS,
    SEEDED_RUN_MAX_FLOORS,
    seededSegmentAt,
    type SeededGeneratorPin,
    type SeededRunMode,
    type SeededKitItem,
    type SeededModifierId,
    type SeededPresetMember,
    type SeededRun,
    type SeededWeek,
} from '@singularity/pmd-contracts';
import type { PmdPitPartyMember, PmdRosterEntry } from '../../../core/services/database/database.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById, type DungeonDef } from '../../../shared/config/dungeon-registry';
import type { LogLine } from '../../../shared/lib/log-line/log-line';
import { pitCopyOf } from './progression/run-copy';
import { normalizeMoveLinks } from './progression/move-links';

/**
 * The seeded run mode (doc 87 §4.1 and §4.3, ticket SR-2): the Daily Descent
 * and the Weekly Trial, as `DungeonRunService.startSeededRun` plays them.
 * The day's or week's definition is pmd-contracts' (`seededRunFor`,
 * `seededWeekFor`); this file is what the app adds to it:
 *
 * - **The generator pin's refusal** (`seededRunRefusal`): a run names the
 *   floor generator it is played on, and a build on another one says so
 *   instead of laying other floors under the run's name: an older build
 *   reloads for the update, a newer one is told the day its floors start
 *   (`seededGeneratorFit`). The rescue code's refusal (`rescue-code.ts`'s
 *   `generator`), reworded for a day and a week.
 * - **The skin of each floor** (`seededSegmentDef`): the registry dungeon a
 *   floor's 5-floor segment wears, as the Pit's `pitSegmentDef`.
 * - **The team** (`seededCopyOf`, `seededPresetEntry`): the daily's own team
 *   as copies at one synced level, the weekly's preset members as entries
 *   that exist for the run alone. Neither is ever written back.
 * - **The kit** (`seededKit`): the bag stays in town, and the run starts
 *   from a fixed one.
 *
 * Nothing about a seeded run persists (the Pit's rule, doc 87 §4.1): no
 * recruits, no levels, no first clear, no money and no items carried out.
 * Those gates live where the writes are (`dungeon.scene.ts`, the wallet,
 * the run grant), each reading `DungeonRunService.isSeeded`.
 */

/**
 * The id a seeded run goes by as a mode: its floor profile
 * (`DungeonRunService.floorProfileId`, no `floorPropertyOverrides` row, so
 * the base curve at the run's own DL) and its name in the party room's
 * bookkeeping. A seeded run never parks, so no saved run carries it.
 */
export const SEEDED_RUN_ID = 'seeded-run';

/**
 * The daily's starting kit (doc 87 §4.1: "a fixed starting kit"): the same
 * base every weekly preset starts from (pmd-contracts' `BASE_KIT` in
 * `seeded-gen.ts`, which it does not export), so the two runs open with
 * the same pocket and the weekly's two themed stacks are its only extra.
 * Written out here rather than derived: a change to the weekly's base is a
 * contracts edit, and the daily should not move with it unseen.
 */
export const SEEDED_DAILY_KIT: readonly SeededKitItem[] = [
    { itemId: 'oran_berry', qty: 3 },
    { itemId: 'reviver_seed', qty: 1 },
    { itemId: 'big_apple', qty: 2 },
];

/** The kit a run starts with: the week's preset bag, or the daily's. */
export function seededKit(run: SeededRun): readonly SeededKitItem[] {
    return isSeededWeek(run) ? run.preset.bag : SEEDED_DAILY_KIT;
}

/** Is `run` a Weekly Trial (it carries the week's preset)? */
export function isSeededWeek(run: SeededRun): run is SeededWeek {
    return run.mode === 'weekly' && 'preset' in run;
}

/**
 * The week's omen `run` is played under (doc 95 §1.3, RM-2): the Weekly
 * Trial's `modifier`, as pmd-contracts' `seededWeekFor` deals it, or null
 * for the Daily Descent, a week before the first omen week, or no run.
 *
 * This is the ONE read of `run.modifier`. `DungeonRunService.seededModifier`
 * hands it to the scene and the scene to `TurnEngine.setSeededModifier`, so
 * each omen's effect is a guarded branch where that effect already runs
 * (doc 95 §3.3, §4.3), never a second read of the run.
 */
export function seededModifier(run: SeededRun | null | undefined): SeededModifierId | null {
    if (!run || !isSeededWeek(run)) return null;
    // A week built before the omen existed (an old fixture, a hand-built
    // run) carries no field at all: no omen, never `undefined`.
    return run.modifier ?? null;
}

/**
 * The registry dungeon skinning floor `floor` of `run`: its segment's
 * (`seededSegmentAt`). Past the last floor the last segment's, so a stray
 * read never comes back empty. Undefined only when the segment names a
 * dungeon this build's registry lacks, which `seededRunRefusal` refuses
 * before the run starts.
 */
export function seededSegmentDef(run: SeededRun, floor: number): DungeonDef | undefined {
    const clamped = Math.min(run.floors, Math.max(1, Math.floor(floor)));
    const id = seededSegmentAt(run, clamped);
    return id === null ? undefined : getDungeonById(id);
}

/**
 * The floor of the depth ramp that floor `floor` of `run` plays at (#6962).
 *
 * A seeded run climbs the Pit's ramp (`pitEnemyLevel`, `pitDungeonLevel`),
 * cut at the longest run's last floor (`SEEDED_RUN_MAX_FLOORS`, the
 * weekly's 99). A shorter run is stretched over the same ramp, first floor
 * to first floor and last to last, so the 50-floor daily's floor 50 gets
 * the enemy level, boss level and DL (and with it the loot band, the shop's
 * wares, the chamber's box and the map's size) that the weekly's floor 99
 * gets. The weekly's floors map to themselves.
 *
 * What a floor wears and who lives there is its segment's registry dungeon
 * (`seededSegmentDef`), already cut by the run's own length, so it is not
 * read through this.
 */
export function seededRampFloor(run: Pick<SeededRun, 'floors'>, floor: number): number {
    const last = Math.max(1, Math.floor(run.floors));
    const at = Math.min(last, Math.max(1, Math.floor(floor)));
    if (last === 1 || last === SEEDED_RUN_MAX_FLOORS) return at;
    return 1 + Math.round(((at - 1) * (SEEDED_RUN_MAX_FLOORS - 1)) / (last - 1));
}

/** i18n keys of the refusals (`seededRunRefusal`), en/es/ja in `public/i18n`. */
export const SEEDED_REFUSAL_KEYS = {
    /** An older build than the run: reload for the update. */
    dailyGenerator: 'dungeon.seeded.refuse.daily-generator',
    weeklyGenerator: 'dungeon.seeded.refuse.weekly-generator',
    /** A newer build than the run: the run is on the previous floors, and this build's start on a named day. */
    dailyGeneratorNewer: 'dungeon.seeded.refuse.daily-generator-newer',
    weeklyGeneratorNewer: 'dungeon.seeded.refuse.weekly-generator-newer',
    /** A newer build than the run whose generator no pin row names yet: no day to name. */
    generatorNewerUndated: 'dungeon.seeded.refuse.newer-undated',
    unknownDungeon: 'dungeon.seeded.refuse.unknown-dungeon',
} as const;

/**
 * How this build's generator stands to a run's (doc 87 §4.3, #7345):
 *
 * - `plays`: the same generator, so the build lays the run's floors.
 * - `older`: the build is behind the run. A reload fetches the deploy that
 *   carries the run's generator.
 * - `newer`: the build is ahead of the run, which a deploy ahead of its pin
 *   makes (a bump plays from a later game day). A reload changes nothing;
 *   the run stays on the previous floors to its end, and `from` is the key
 *   date of the first run this build can play (`seededFirstDateOn`), or
 *   null when no pin row names its generator.
 */
export type SeededGeneratorFit =
    | { readonly kind: 'plays' }
    | { readonly kind: 'older'; readonly build: number; readonly run: number }
    | { readonly kind: 'newer'; readonly build: number; readonly run: number; readonly from: string | null };

/**
 * The fit of a build on generator `generatorVersion` to `run`
 * (`SeededGeneratorFit`). The version and the pin table are parameters so a
 * spec states both rather than leaning on today's.
 */
export function seededGeneratorFit(
    run: Pick<SeededRun, 'mode' | 'generatorVersion'>,
    generatorVersion: number,
    pins: readonly SeededGeneratorPin[] = SEEDED_GENERATOR_PINS,
): SeededGeneratorFit {
    if (run.generatorVersion === generatorVersion) return { kind: 'plays' };
    if (generatorVersion < run.generatorVersion) return { kind: 'older', build: generatorVersion, run: run.generatorVersion };
    return {
        kind: 'newer',
        build: generatorVersion,
        run: run.generatorVersion,
        from: seededFirstDateOn(run.mode, generatorVersion, pins),
    };
}

/**
 * The date (`YYYY-MM-DD`) of the first `mode` run played on generator
 * `version`, or null when no pin row names it:
 *
 * - **The daily:** the first pin row's `fromDay` for that version.
 * - **The weekly:** the first Monday on or after it, since a week plays the
 *   generator pinned for its Monday (pmd-contracts' `seededWeekFor`). Null
 *   if a later row takes that Monday first.
 */
export function seededFirstDateOn(
    mode: SeededRunMode,
    version: number,
    pins: readonly SeededGeneratorPin[] = SEEDED_GENERATOR_PINS,
): string | null {
    const pin = pins.find(row => row.version === version);
    if (!pin) return null;
    if (mode === 'daily') return pin.fromDay;
    const monday = mondayOnOrAfter(pin.fromDay);
    return monday !== null && pinnedVersionOn(monday, pins) === version ? monday : null;
}

/** The Monday on or after day key `dayKey`, or null for a key that is no date. */
function mondayOnOrAfter(dayKey: string): string | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
    if (!match) return null;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (Number.isNaN(date.getTime())) return null;
    // getUTCDay: Sunday 0, Monday 1. Days to add to reach Monday: 0 to 6.
    date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7));
    return date.toISOString().slice(0, 10);
}

/** `seededGeneratorVersionFor` over the table `pins` (`YYYY-MM-DD` keys order as strings). */
function pinnedVersionOn(dayKey: string, pins: readonly SeededGeneratorPin[]): number | null {
    let version: number | null = pins[0]?.version ?? null;
    for (const pin of pins) if (pin.fromDay <= dayKey) version = pin.version;
    return version;
}

/**
 * The line for a build whose generator does not fit `run`
 * (`seededGeneratorFit`), or null when it plays it. An older build is told
 * to reload; a newer one is told the run stays on the previous floors and
 * which day its own floors start, and never to reload (#7345).
 */
export function seededGeneratorRefusal(
    run: Pick<SeededRun, 'mode' | 'generatorVersion'>,
    generatorVersion: number,
    pins: readonly SeededGeneratorPin[] = SEEDED_GENERATOR_PINS,
): LogLine | null {
    const fit = seededGeneratorFit(run, generatorVersion, pins);
    if (fit.kind === 'plays') return null;
    const weekly = run.mode === 'weekly';
    if (fit.kind === 'older') {
        return {
            key: weekly ? SEEDED_REFUSAL_KEYS.weeklyGenerator : SEEDED_REFUSAL_KEYS.dailyGenerator,
            params: { build: fit.build, run: fit.run },
        };
    }
    if (fit.from === null) return { key: SEEDED_REFUSAL_KEYS.generatorNewerUndated, params: { build: fit.build, run: fit.run } };
    return {
        key: weekly ? SEEDED_REFUSAL_KEYS.weeklyGeneratorNewer : SEEDED_REFUSAL_KEYS.dailyGeneratorNewer,
        params: { build: fit.build, run: fit.run, date: fit.from },
    };
}

/** The i18n key of the server's generator refusal when the build is not ahead of the run. */
export const SEEDED_SERVER_GENERATOR_KEY = 'story.hub.seeded.server_generator';

/**
 * The line for api-time's `seeded.generator-mismatch` (doc 87 §5.2), worded
 * by the same direction rule as the local refusal: the reply names no
 * version, so the build's generator is compared with `clientRun`'s, the
 * run this device's pin table gives the client key. A build ahead of it
 * gets the newer line with its date (`seededGeneratorRefusal`); otherwise
 * (behind it, level with it, or no run for the key) "reload for the update".
 */
export function seededServerGeneratorLine(
    clientRun: Pick<SeededRun, 'mode' | 'generatorVersion'> | null,
    generatorVersion: number,
    pins: readonly SeededGeneratorPin[] = SEEDED_GENERATOR_PINS,
): LogLine {
    if (clientRun && generatorVersion > clientRun.generatorVersion) {
        const newer = seededGeneratorRefusal(clientRun, generatorVersion, pins);
        if (newer) return newer;
    }
    return { key: SEEDED_SERVER_GENERATOR_KEY };
}

/**
 * Why this build cannot play `run`, or null when it can (doc 87 §4.3).
 *
 * - **Another generator** (`seededGeneratorRefusal`). The same seed on
 *   another `GENERATOR_VERSION` builds other floors, so a client whose
 *   generator is not the run's says so rather than playing other floors
 *   under the day's name. Which way it says so depends on the direction:
 *   a build OLDER than the run is told to reload for the update; a build
 *   NEWER than the run (a deploy that bumped the generator, playing a day
 *   still pinned to the old one: 2026-12-19 to 12-23 for the daily, #7345)
 *   is told the run stays on the previous floors and the day this build's
 *   floors start, since a reload would only load it again.
 * - **A segment this registry lacks.** The run's segments name registry
 *   dungeons by id; a build that does not know one cannot lay its floors.
 *   pmd-contracts' mirror and the registry move together, so this is a
 *   guard, not a case anyone should meet.
 */
export function seededRunRefusal(
    run: SeededRun,
    generatorVersion: number,
    pins: readonly SeededGeneratorPin[] = SEEDED_GENERATOR_PINS,
): LogLine | null {
    const generator = seededGeneratorRefusal(run, generatorVersion, pins);
    if (generator) return generator;
    const missing = run.segments.find(segment => !getDungeonById(segment.dungeonId));
    if (missing) return { key: SEEDED_REFUSAL_KEYS.unknownDungeon, params: { dungeon: missing.dungeonId } };
    return null;
}

/**
 * The daily's copy of one of the player's own team (doc 87 §4.1: "any team
 * of your own, entered at a synced level"): the Pit's copy (`pitCopyOf`) at
 * `BALANCE.seededRunEntryLevel`, so every player's team starts at one level
 * with that level's learnset, and with no held item, because a seeded run's
 * items stay in town with the bag. Permanent stat boosts (vitamins, a Life
 * Seed) stay home too, on a resumed attempt as on a fresh one, so one species
 * at one IQ has one set of stats (owner 2026-12-29). IQ still counts. Its roster id is the member's own (the
 * scene's faint and escort bookkeeping keys on it), and nothing writes it
 * back.
 */
export async function seededCopyOf(
    entry: PmdRosterEntry,
    defaultMoveset: (species: string, level: number) => Promise<string[]>,
    /**
     * The copy as a resumed attempt's checkpoint left it (SR-3): its level,
     * moves, links and the item it holds from the kit. Absent on a fresh
     * attempt.
     */
    parked?: PmdPitPartyMember,
): Promise<PmdRosterEntry> {
    const copy = await pitCopyOf(entry, parked, defaultMoveset, BALANCE.seededRunEntryLevel);
    return { ...copy, statBoosts: undefined, heldItem: parked?.heldItem ?? null, heldItemSticky: false };
}

/** The roster id a weekly preset member goes by in the run: never a real roster row's. */
export function seededPresetId(slot: number): string {
    return `seeded-preset-${slot}`;
}

/**
 * A Weekly Trial preset member as the run's roster entry (doc 87 §4.1: the
 * week's preset team, authored like a dojo bout). Leader first: `slot` 0 is
 * the leader, 1 and 2 the partners (`partySlot`). Its id is no real roster
 * row's (`seededPresetId`), so even a write that slipped past the gates
 * would find nothing to change. Everything the preset does not say is a
 * new Pokémon's: no XP, no IQ, no vitamins, no links.
 */
export function seededPresetEntry(
    member: SeededPresetMember,
    slot: number,
    /** The member as a resumed attempt's checkpoint left it (SR-3); absent on a fresh one. */
    parked?: PmdPitPartyMember,
): PmdRosterEntry {
    const moves = parked ? [...parked.moves] : [...member.moves];
    return {
        id: seededPresetId(slot),
        species: member.species,
        dexNo: member.dexNo,
        level: parked?.level ?? member.level,
        xp: parked?.xp ?? 0,
        moves,
        ...(parked?.moveLinks ? { moveLinks: normalizeMoveLinks(moves, parked.moveLinks) } : {}),
        heldItem: parked ? (parked.heldItem ?? null) : member.heldItem,
        heldItemSticky: false,
        partySlot: slot,
        isBossRecruit: false,
        recruitedAt: '1970-01-01T00:00:00.000Z',
    };
}

/**
 * The gate's ids for the two runs (SR-3): what Set Out Exploring closes
 * with, as the Pit's `PIT_ID` and the raid's `RAID_ID` are, and the track
 * keys of their rows. Never a registry dungeon's id.
 */
export const SEEDED_DAILY_ID = 'seeded-daily';
export const SEEDED_WEEKLY_ID = 'seeded-weekly';
/**
 * The Weekly Trial entered as the week's one rewarded attempt (doc 87
 * §10.3): what the gate closes with once the player has said so and
 * confirmed. No row has it; `SEEDED_WEEKLY_ID` is a practice attempt, or the
 * attempt in play.
 */
export const SEEDED_WEEKLY_REWARDED_ID = 'seeded-weekly-rewarded';

/** The gate id of `mode`'s run. */
export function seededGateId(mode: SeededRunMode): string {
    return mode === 'daily' ? SEEDED_DAILY_ID : SEEDED_WEEKLY_ID;
}

/** The mode a gate id names, or null for any other id. */
export function seededModeOfGateId(id: string | undefined | null): SeededRunMode | null {
    if (id === SEEDED_DAILY_ID) return 'daily';
    return id === SEEDED_WEEKLY_ID || id === SEEDED_WEEKLY_REWARDED_ID ? 'weekly' : null;
}
