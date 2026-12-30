import type { CafeMealRun } from '../../../shared/lib/cafe-meal/cafe-meal';
import type { LateNumber } from '../../../shared/lib/registry/late-number';
import type { PmdRecruitAsk } from '../../../shared/lib/recruit-ask/recruit-ask';
import type { PmdPitPartyMember, PmdRunPartyMember, PmdRunShortcuts, PmdRunState, PmdRunStoryGuest } from '../../../core/services/database/database.service';

/** Quicksave payload handed to the scene on a resumed run (doc 05 §4). */
export interface RunResume {
    floor: number;
    belly: number;
    /** One entry per bag STACK, sticky flag included (doc 30 §1.4). */
    inventory: { itemKey: string; count: number; sticky?: boolean }[];
    /** Party vitals at the quicksave (doc 09 §1 runState). */
    party?: PmdRunPartyMember[];
    turnCount?: number;
    /** Turns already spent on the saved FLOOR (doc 30 §1.3 floor clock). */
    turnsOnFloor?: number;
    /** Hostility on the saved floor; absent on older saves, which resume calm. */
    shopHostile?: boolean;
    /** Cumulative stolen value for the run-end rank penalty; legacy saves default to zero. */
    shopTheftValue?: number;
    /** Looted "x,y" tiles on the saved floor — no respawn on resume. */
    lootedTiles?: string[];
    /**
     * "x,y" → times sprung, for the saved floor's traps with a use limit
     * (the Summon Trap). A spent one stays spent on resume.
     */
    trapUses?: Record<string, number>;
    /** Run-locked money found before the park. */
    money?: number;
    /** Pit resumes rebuild the level-5 copies from this, not the roster. */
    pitParty?: PmdPitPartyMember[];
    /** Well rested's max-belly bonus the run started with; absent = 0. */
    restedBellyBonus?: number;
    /** Max belly the run's apples raised (the store's `maxBellyRaise`); absent = 0. */
    maxBellyRaise?: number;
    /** Move rank points the run earned and had not banked when it was parked (doc 87 §5); absent = none. */
    moveRankPoints?: Record<string, number>;
    /** The Zosma café meal the run took (doc 75 §4.3), with its buff's floors left on the saved floor; absent = none. */
    cafeMeal?: CafeMealRun;
    /**
     * The story guest standing with the team at the park (bug #7010), as the
     * row holds it: absent = a row parked before the field (the scene infers
     * the guest), `null` = none was standing, a record = the guest.
     */
    storyGuest?: PmdRunStoryGuest | null;
    /**
     * Another team rescued this run (an answered SOS or a code rescue): it
     * resumes with the whole team at full HP, PP and belly rather than as
     * the collapse snapshot left it (`applyResumedVitals`). Absent = a plain
     * parked run.
     */
    rescued?: boolean;
    /**
     * The salt the run's shiny coats rolled on when it was parked (owner
     * 2026-12-19, epic #85): the resume rolls them on it again, so the
     * floors keep their shinies. Absent = parked before the field, which
     * rolls the visit's own.
     */
    coatSalt?: number;
    /** The key of the run's number (doc 28 §3.1.4), when `coatSalt` is one. Absent = the run started with none. */
    numberKey?: string;
    /** The number it was given on its way, for its floors from `fromFloor` on. Absent = none came. */
    lateNumber?: LateNumber;
    /** The first game day it may ask for one on its way. Absent = never. */
    numberAskDay?: string;
    /** Coat draws on the resumed floor whose shiny was knocked out: they come back plain. */
    coatsTaken?: number[];
    /** The boss floor whose boss already joined, or whose Pit trial already paid: neither happens again. Absent = none. */
    bossTakenFloor?: number;
    /** What the run's shortcuts skipped, and where the last one came out (doc 105 §8). Absent = it took none. */
    shortcuts?: PmdRunShortcuts;
    /** Members sent home on this run, who stay in town. Absent = none. */
    sentHome?: string[];
    /** Beaten shinies whose question to join was still open at the park, on whatever floor: they ask again. Absent = none. */
    recruitAsks?: PmdRecruitAsk[];
}

/**
 * A parked run (a Rest, a reload, an SOS) re-armed on its own floor: what
 * every solo resume from town carries back into the dungeon. The expedition
 * board, the gate's story tab, the Pit and a raid each add their own extras
 * (a café meal, the Pit's level-5 copies, a rescue) on top of this.
 *
 * One builder so a field the park writes cannot be dropped by one resume
 * path and kept by another. The run-locked Poké (`money`) was exactly that:
 * the park saved it and only the party rejoin (`ownRunResume`) handed it
 * back, so a reload mid-run zeroed the Poké picked up so far, and a Kecleon
 * shop on the resumed floor saw none of it (Discord #bugs, 2026-12-08).
 */
export function parkedRunResume(state: PmdRunState, floor: number): RunResume {
    return {
        floor,
        belly: state.belly,
        inventory: state.inventory,
        party: state.party,
        turnCount: state.turnCount,
        turnsOnFloor: state.turnsOnFloor,
        shopHostile: state.shopHostile,
        shopTheftValue: state.shopTheftValue,
        lootedTiles: state.lootedTiles,
        trapUses: state.trapUses,
        maxBellyRaise: state.maxBellyRaise,
        moveRankPoints: state.moveRankPoints,
        money: state.money,
        // Absent stays absent and `null` stays `null`: they mean different things.
        ...(state.storyGuest !== undefined ? { storyGuest: state.storyGuest } : {}),
        // The floors' coats as they were (owner 2026-12-19): a resume that
        // rerolled them was a shiny farm.
        ...(state.coatSalt !== undefined ? { coatSalt: state.coatSalt } : {}),
        // …under the number they were rolled from.
        ...(state.numberKey !== undefined ? { numberKey: state.numberKey } : {}),
        ...(state.lateNumber !== undefined ? { lateNumber: state.lateNumber } : {}),
        ...(state.numberAskDay !== undefined ? { numberAskDay: state.numberAskDay } : {}),
        ...(state.coatsTaken?.length ? { coatsTaken: state.coatsTaken } : {}),
        ...(state.bossTakenFloor !== undefined ? { bossTakenFloor: state.bossTakenFloor } : {}),
        ...(state.shortcuts !== undefined ? { shortcuts: state.shortcuts } : {}),
        ...(state.sentHome?.length ? { sentHome: state.sentHome } : {}),
        ...(state.recruitAsks?.length ? { recruitAsks: state.recruitAsks } : {}),
    };
}
