import type { PmdRunState } from '../../../../core/services/database/database.service';
import type { RunResume } from '../../../dungeon/services/dungeon-run.service';
import { partyShortcutRecord } from '../../../dungeon/lib/rescue-shortcut/rescue-shortcut';
import type { RunShortcuts, RunStartPayload } from '../../../multiplayer/lib/protocol';
import { PIT_ID } from '../../../../shared/config/pit-config';
import type { LateNumber } from '../../../../shared/lib/registry/late-number';
import { withPartyFloorTaken, type FloorTaken } from '../../../../shared/lib/floor-taken/floor-taken';

/**
 * What a parked expedition means for a party run we are about to follow
 * (doc 52 §3.3 cause 1).
 *
 * - `none`: nothing parked in that dungeon — an ordinary follow.
 * - `other`: a parked run there that is NOT this one. The shared run's first
 *   quicksave would overwrite it, so the player is asked first (bank its
 *   items and follow, or stay behind), as always.
 * - `own`: the parked run IS this one — same `dungeonId` and same `runSeed`.
 *   It is the co-op quicksave `DungeonScene` wrote on the floor the player
 *   reloaded from. Either the party is still in it (a rejoin), or the whole
 *   party left it and a teammate is resuming it now (a live `runStart` from
 *   their own copy, after everyone reloaded for an update). Following it is
 *   going back, not leaving it, so there is no question to ask and nothing
 *   to bank: the follow carries `resume` in instead.
 *
 * Seeds are drawn per run, so a matching seed in the same dungeon is the
 * same expedition. The pit and the raid park under `PIT_ID` / `RAID_ID`,
 * which is also what `describeForParty` sends, so the one rule covers both.
 */
export type RejoinFollowPlan =
    | { kind: 'none' }
    | { kind: 'other'; parked: PmdRunState }
    | { kind: 'own'; parked: PmdRunState; resume: RunResume };

export function classifyRejoinFollow(
    parkedRuns: readonly PmdRunState[],
    run: Pick<RunStartPayload, 'dungeonId' | 'runSeed' | 'floor' | 'floorTaken' | 'arena' | 'shortcuts'>,
): RejoinFollowPlan {
    const parked = parkedRuns.find(state => state.dungeonId === run.dungeonId);
    if (!parked) return { kind: 'none' };
    if (parked.runSeed !== run.runSeed) return { kind: 'other', parked };
    return { kind: 'own', parked, resume: ownRunResume(parked, run.floor ?? 1, run.floorTaken, run.arena, run.shortcuts) };
}

/**
 * The parked run, re-armed at the PARTY's floor rather than its own: the
 * party may have gone down a floor or two while this page reloaded, and the
 * floor they are on is the only one there is to join (on a rejoin the follow
 * is a cold join, so the host's snapshot settles that floor once we arrive;
 * on a teammate's Resume everyone builds it together).
 *
 * Everything that belongs to the RUN comes back — belly, bag, team vitals,
 * the turn count, run-locked money, theft so far, the pit's level-5 copies,
 * Well rested's belly bonus, the apples' max-belly raise, the move rank
 * points not banked yet, a café meal (its buff's floors counted from the
 * party's floor).
 * What belongs to the saved FLOOR (the looted tiles, its clock, a robbed
 * shop's hostility, the shinies knocked out on it) only comes back when that is still the party's floor;
 * a different floor is new ground to us, and its state is the host's.
 *
 * `partyTaken` is the party's word on what was taken there
 * (`RunStartPayload.floorTaken`): it replaces our own record, so every
 * member stands on one floor. Absent (an older build's run start), ours stands.
 *
 * `arena`: the party is in the boss arena, on `partyFloor`. A row's record of
 * what was taken is then the floor behind it, which a row parked on that floor
 * holds as well as one parked in the arena.
 *
 * `partyShortcuts`: what the party's shortcuts have skipped by now (doc 105
 * §7). Its count replaces ours, and the floors skipped since our row was
 * parked are no floors walked, so the café meal does not pay for them.
 * Absent (an older build's run start), our own count stands.
 */
export function ownRunResume(
    parked: PmdRunState,
    partyFloor: number,
    partyTaken?: FloorTaken,
    arena = false,
    partyShortcuts?: RunShortcuts,
): RunResume {
    const shortcuts = partyShortcuts ? partyShortcutRecord(partyShortcuts) : parked.shortcuts;
    const skippedMeanwhile = Math.max(0, (shortcuts?.skipped ?? 0) - (parked.shortcuts?.skipped ?? 0));
    const walkedMeanwhile = Math.max(0, partyFloor - parked.floorNumber - skippedMeanwhile);
    const sameFloor = parked.floorNumber === partyFloor;
    const sameTaken = sameFloor || (arena && parked.dungeonId !== PIT_ID && parked.floorNumber === partyFloor - 1);
    return {
        floor: partyFloor,
        belly: parked.belly,
        inventory: parked.inventory,
        // A cure berry's guard ends with its floor (doc 07 §6)
        party: sameFloor ? parked.party : parked.party?.map(({ guards: _guards, ...member }) => member),
        turnCount: parked.turnCount,
        shopTheftValue: parked.shopTheftValue,
        money: parked.money,
        ...(parked.restedBellyBonus ? { restedBellyBonus: parked.restedBellyBonus } : {}),
        ...(parked.maxBellyRaise ? { maxBellyRaise: parked.maxBellyRaise } : {}),
        // Rank points are the team's, earned on any floor (doc 87 §5)
        ...(parked.moveRankPoints ? { moveRankPoints: parked.moveRankPoints } : {}),
        // A café meal's buff counts the floors the party walked meanwhile
        ...(parked.cafeMeal
            ? {
                  cafeMeal: {
                      dish: parked.cafeMeal.dish,
                      floorsLeft: Math.max(0, parked.cafeMeal.floorsLeft - walkedMeanwhile),
                  },
              }
            : {}),
        ...(parked.pitParty ? { pitParty: parked.pitParty } : {}),
        // A boss that already joined us is the run's, whatever the floor
        ...(parked.bossTakenFloor !== undefined ? { bossTakenFloor: parked.bossTakenFloor } : {}),
        // …and the floors its shortcuts skipped (doc 105 §8)
        ...(shortcuts !== undefined ? { shortcuts } : {}),
        // …and who was sent home on it
        ...(parked.sentHome?.length ? { sentHome: parked.sentHome } : {}),
        // So is a shiny still waiting for our answer
        ...(parked.recruitAsks?.length ? { recruitAsks: parked.recruitAsks } : {}),
        ...(sameFloor
            ? {
                  turnsOnFloor: parked.turnsOnFloor,
                  shopHostile: parked.shopHostile,
              }
            : {}),
        ...(sameTaken
            ? {
                  lootedTiles: parked.lootedTiles,
                  trapUses: parked.trapUses,
                  // Its knocked-out shinies too; the coat salt is the run
                  // start's (`RunStartPayload.coatSalt`), the party's, and
                  // so is its number (`followedCoats`).
                  ...(parked.coatsTaken?.length ? { coatsTaken: parked.coatsTaken } : {}),
              }
            : {}),
        ...(partyTaken ? withPartyFloorTaken(partyTaken, sameTaken ? parked.lootedTiles : undefined) : {}),
    };
}

/** What a followed run rolls its coats on, and its number (doc 28 §3.1.4): `DungeonRunService.setCoatSalt`'s words. */
export interface FollowedCoats {
    coatSalt: number | null;
    /** Null = the run started with no number. */
    numberKey: string | null;
    /** The number it was given on its way. */
    lateNumber?: LateNumber;
}

/**
 * The coats and the number a followed run goes by: the ones the party's word
 * names. A member whose build names no number can still be bringing back a run
 * we hold parked with its number: ours stands then, as long as the party rolls
 * the very coats it was parked with.
 *
 * With a number that came on the way, the word's coat salt is the one of the
 * floor the party is on. The floors before the number keep the salt they had,
 * which past them only our own copy of the run still knows.
 */
export function followedCoats(
    run: Pick<RunStartPayload, 'floor' | 'contentsSalt' | 'coatSalt' | 'numberKey' | 'lateNumber'>,
    parked?: Pick<PmdRunState, 'coatSalt' | 'numberKey' | 'lateNumber'>,
): FollowedCoats {
    const coatSalt = run.coatSalt ?? null;
    const ownLate = parked?.lateNumber;
    // An older build passes the key on, and not which floor it is from
    const lateNumber = run.lateNumber ?? (run.numberKey && ownLate?.numberKey === run.numberKey ? ownLate : undefined);
    if (lateNumber) {
        const before = (run.floor ?? 1) < lateNumber.fromFloor;
        return { coatSalt: before ? coatSalt : (parked?.coatSalt ?? null), numberKey: null, lateNumber };
    }
    if (run.numberKey) return { coatSalt, numberKey: run.numberKey };
    const ours = parked?.numberKey && parked.coatSalt !== undefined && parked.coatSalt === (run.coatSalt ?? run.contentsSalt);
    return { coatSalt, numberKey: ours ? parked.numberKey! : null };
}

/**
 * How the square takes a party member's live `runStart` (doc 52 §6, owner
 * 2026-12-19).
 *
 * - `follow`: on the spot, as the square always has. A fresh start (no
 *   `floor`) is the party setting off from the gate beside us, and a resume
 *   of a run we were IN (`own`: our own parked copy of it) is our run coming
 *   back, so going with it is going back, not leaving.
 * - `ask`: the Follow / Stay prompt every other town map asks
 *   (`TownRunFollow`). A resume (`floor` is set only by a resume) of a run we
 *   were not in is somebody else's expedition picking up again, on a floor
 *   of theirs, and we are not pulled into it.
 *
 * A resume where we hold a DIFFERENT parked run there (`other`) follows: the
 * follow's own question ("bank its items and follow, or stay behind") is the
 * invite, and asking Follow / Stay first would ask the same thing twice.
 */
export type SquareRunStartWay = 'follow' | 'ask';

export function squareRunStartWay(
    plan: RejoinFollowPlan,
    run: Pick<RunStartPayload, 'floor'>,
): SquareRunStartWay {
    if (run.floor === undefined) return 'follow';
    return plan.kind === 'none' ? 'ask' : 'follow';
}
