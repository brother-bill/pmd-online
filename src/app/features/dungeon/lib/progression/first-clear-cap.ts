import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { recommendedLevel, type DungeonDef } from '../../../../shared/config/dungeon-registry';
import { levelSyncRow } from '../dojo/level-sync';
import type { EntityStats } from '../turn-system/entity-types';
import { levelForXp, xpForLevel } from '../../../../shared/lib/xp-engine/xp-engine';

/**
 * The first-clear level cap (doc 02 §3.1, owner 2026-09-28): the first time
 * through a dungeon, every party Pokémon above its recommended level enters
 * AT that level — but never below the level the starter and partner join at
 * (`BALANCE.starterLevel`). Once the dungeon is cleared the cap is gone for
 * good.
 *
 * Only a dungeon recommended for `BALANCE.firstClearCapMinRecommendedLevel`
 * (70) or higher caps at all (owner, 2026-10-06, from player feedback: a cap
 * on every dungeon was too restrictive). Below it there is no cap — solo, in
 * a party with an uncleared member, or for a late joiner — and the gate shows
 * no cap line. That rule lives in `firstClearLevelCap` and nowhere else; the
 * gate's preview, the party exchange, remote-peer sheets and persistence all
 * read the cap from it.
 *
 * It is the dojo's level sync (`dojo/level-sync.ts`) pointed at a real
 * expedition, and it reuses that module's row, so the gate's preview and
 * the party that walks in are the same computation:
 *
 * - The LEVEL is what is capped. Stats are rebuilt for the cap by
 *   `createRosterStats` exactly as for a Pokémon natively at that level
 *   (vitamins and IQ layered back on, as they would be for that Pokémon);
 *   nothing is scaled down from the current numbers.
 * - The MOVESET is the player's own, untouched — including moves learned
 *   above the cap. That is the build the owner wants the choice to test.
 *
 * Where it differs from the dojo is the XP, because this is a real run:
 *
 * - The capped body fights at the cap but carries the Pokémon's REAL total
 *   XP in `stats.xp`, and `stats.levelCap` marks it. XP it earns is added
 *   there, so it accrues to the real Pokémon as it always has. The body
 *   itself does not level while capped (`bankedLevel` is the real level; the
 *   log says when that rises). The moves of those banked levels ARE learned
 *   as the real level crosses them, by XP or by a seed (`learnLevelUpMoves`,
 *   keep-4 prompt and all), because the moveset is the player's own under
 *   the cap. Until 2026-12-07 they waited for the move relearner in town,
 *   which charged for every move a multi-level jump had skipped (Discord
 *   pass dec7).
 * - The yield is read at the REAL total it lands in (`xpYield`'s receiver
 *   XP), as the uncapped Pokémon would earn it: the formula's own level
 *   (doc 01 "EXP") is the real one, since the XP is the real Pokémon's.
 * - Persistence writes the real level back (`bankedLevel`), never the
 *   cap, so the save's level, stats and XP only ever move by what was earned.
 *
 * The cap is decided ONCE, at entry. The clear is recorded while the run is
 * still closing, so a later reader of the record would see "cleared" for the
 * very run that was capped — the mark on the stats is what persistence
 * reads, never the record.
 *
 * In a party the run has ONE cap (owner, 2026-10-05; doc 55 §4.7): no member
 * enters uncapped while any member of the run has not cleared the dungeon.
 * The member who starts or resumes the run asks every connected member for
 * their record over the mission-plan exchange (`MissionPlanResponse.
 * cleared`), and the run start carries `hostFirstClear` when the starter OR
 * any of them has not cleared it — so every member enters capped, a member
 * who has cleared it included, and pressing Enter or Resume as a veteran
 * lifts nothing. The unknowns count as uncleared (doc 55 §5.1): a member who
 * does not answer in `BALANCE.partyMissionPlanWaitMs`, or answers without
 * `cleared` (an older build), caps the party (`everyMemberCleared`). With no
 * `hostFirstClear` every member has cleared it, and each member's own record
 * still applies — which only matters to a late joiner: one who has not
 * cleared it is capped by their own record and does not re-cap the members
 * already inside (doc 55 §5.2).
 */

/** Which kind of run is being entered — only an expedition is capped. */
export type CapRunKind = 'expedition' | 'pit' | 'raid' | 'dojo' | 'tutorial' | 'story' | 'seeded';

/**
 * The first-clear cap for a run, or null for none.
 *
 * - A dungeon recommended below `BALANCE.firstClearCapMinRecommendedLevel`:
 *   null, whatever anyone's record says — `hostFirstClear` included, so the
 *   party exchange may still run for it and caps nobody.
 * - An expedition into a capping dungeon this save has not cleared, or one some
 *   member of the party has not (`hostFirstClear`) whatever this save says:
 *   the dungeon's `recommendedLevel` — the one source, the same number the
 *   gate states —
 *   floored at `BALANCE.starterLevel` (moot while the threshold sits far
 *   above it, kept so a lowered threshold never pulls a new save's starters
 *   down to an early dungeon's Lv 3).
 * - Cleared, and every member of the run (if any) has cleared it too: null.
 *   A solo run never comes back under the cap; a party run only under some
 *   member's first.
 * - The pit, a raid, a dojo bout, the tutorial, a story run (doc 68 §1.2)
 *   or a seeded run (doc 87 §4.1): null. Each has its own entry rule (the
 *   pit's level-5 copies, the raid's fixed endgame curve, the dojo's
 *   ruleset sync, a seeded run's synced copies or preset team) and that rule already decides the level; a raid also
 *   wears a registry dungeon's def, so it must not read that dungeon's clear.
 */
export function firstClearLevelCap(
    def: Pick<DungeonDef, 'index'> | null | undefined,
    opts: {
        kind: CapRunKind;
        /** THIS save's clear record. */
        cleared: boolean;
        /** Some member of the run has not cleared it (`RunStartPayload.hostFirstClear`). */
        hostFirstClear?: boolean;
    },
): number | null {
    if (!def || opts.kind !== 'expedition') return null;
    const recommended = recommendedLevel(def.index);
    if (recommended < BALANCE.firstClearCapMinRecommendedLevel) return null;
    if (opts.cleared && !opts.hostFirstClear) return null;
    return Math.max(recommended, BALANCE.starterLevel);
}

/**
 * Has every member the starter asked cleared the dungeon (doc 55 §4.7)?
 * `expected` is who was asked; `answers` holds each answer's `cleared`, keyed
 * by the TRANSPORT's peer id. A member missing from `answers` (no answer in
 * time) or answering `undefined` (an older build) counts as not cleared
 * (doc 55 §5.1). Nobody asked: true — a party of one is the starter's record.
 */
export function everyMemberCleared(
    expected: Iterable<string>,
    answers: ReadonlyMap<string, boolean | undefined>,
): boolean {
    for (const peerId of expected) {
        if (answers.get(peerId) !== true) return false;
    }
    return true;
}

/**
 * A capped entrant: a roster entry whose `levelCap` tells
 * `createRosterStats` to mark the stats it builds. Never persisted — the
 * scene writes a fixed field list back, and `level` there comes from
 * `bankedLevel`.
 */
export type CappedRosterEntry = PmdRosterEntry & { levelCap?: number };

/**
 * The entrant for one roster member under `cap` (null = no cap).
 *
 * At or under the cap: the saved entry itself, unchanged — the rule does not
 * touch it. Over it: a plain COPY at the cap, with its own moves, carrying
 * its real total XP (floored at its real level's threshold, so a member
 * saved with `xp: 0` — every starter — banks from the right place) and the
 * `levelCap` mark.
 */
export function firstClearEntrant(entry: PmdRosterEntry, cap: number | null): CappedRosterEntry {
    const row = levelSyncRow(entry, cap);
    if (!row.levelSynced) return entry;
    return {
        ...entry,
        level: row.fightLevel,
        xp: Math.max(entry.xp, xpForLevel(entry.level)),
        moves: [...row.moves],
        levelCap: row.fightLevel,
    };
}

/** Is this body fighting under a first-clear cap? */
export function isLevelCapped(stats: Pick<EntityStats, 'levelCap'>): boolean {
    return stats.levelCap !== undefined;
}

/**
 * The Pokémon's real level while its body is capped: what its banked XP
 * has reached, never below the level it fights at. For an uncapped body
 * this is just its level — so it is also the level the roster keeps when
 * any party body is written back.
 */
export function bankedLevel(stats: Pick<EntityStats, 'level' | 'xp' | 'levelCap'>): number {
    if (!isLevelCapped(stats)) return stats.level;
    return Math.max(stats.level, levelForXp(stats.xp ?? 0));
}
