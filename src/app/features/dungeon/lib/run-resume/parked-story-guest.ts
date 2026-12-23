import type { PmdRunStoryGuest } from '../../../../core/services/database/database.service';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import type { EntityStatus } from '../turn-system/entity-types';
import type { PartyCarry } from '../turn-system/leader-switch';
import { parkedBerryGuards } from '../../../../shared/lib/berry-guards/berry-guards';
import { STORY_GUESTS, storyGuestOfDungeon, type StoryGuestDef } from '../../scenes/story-guests';
import { applyResumedVitals } from './resumed-vitals';

/**
 * A story guest across a park (bug #7010, player report: "tyrannitar isnt
 * here with me on returning to the dungeon", Silent Chasm B34F).
 *
 * A guest walks later floors only in the scene's memory (the solo ally
 * carry, `allyCarry`), so a parked run that came back had lost it: the
 * resumed floor is no floor 1, where a guest joins, and nothing was carried.
 * The quicksave now records it (`PmdRunState.storyGuest`) and the resume
 * seeds the carry from the record, so `storyGuestFor` sees it carried and
 * every rule it has still applies (solo only, its beat still due, the
 * Keeper's room).
 */

/** What a park reads off a living ally: the guest's body on the floor. */
export interface StoryGuestBody {
    id: string;
    stats: { hp: number; maxHp: number; level: number };
    moves: readonly string[];
    statuses?: readonly EntityStatus[];
}

/**
 * The guest standing with the team at a park, as the quicksave records it:
 * this dungeon's guest among `allies`, on its feet. Null when there is none
 * (it never joined, it fainted, which keeps it out for the rest of the run
 * by PMD's rule, or this dungeon has no guest).
 */
export function parkedStoryGuest(
    dungeonId: string | null | undefined,
    allies: readonly StoryGuestBody[],
    ppOf: (entityId: string) => readonly number[] | undefined,
    linksOf: (entityId: string) => readonly boolean[] | undefined,
): PmdRunStoryGuest | null {
    const guest = storyGuestOfDungeon(dungeonId);
    if (!guest) return null;
    const body = allies.find(ally => ally.id === guest.id && ally.stats.hp > 0);
    if (!body) return null;
    const links = linksOf(body.id);
    return {
        id: body.id,
        level: body.stats.level,
        hp: body.stats.hp,
        maxHp: body.stats.maxHp,
        moves: [...body.moves],
        // Empty = every move full, as a party member's quicksave reads it.
        pp: [...(ppOf(body.id) ?? [])],
        ...(links?.length ? { moveLinks: [...links] } : {}),
        ...parkedBerryGuards(body.statuses),
    };
}

/**
 * The carry a resumed guest is spawned from (`allyCarry`, read by
 * `spawnStoryGuest`), or undefined for no guest. Its stats are built again
 * at the recorded level, with the recorded HP (at least 1) and PP, as a
 * party member's are (`applyResumedVitals`); a run another team rescued
 * brings it back at full HP and PP. An id no guest has is no guest.
 */
export function resumedStoryGuestCarry(
    record: PmdRunStoryGuest | null | undefined,
    opts: { rescued: boolean },
): PartyCarry | undefined {
    if (!record) return undefined;
    const guest = STORY_GUESTS.find(candidate => candidate.id === record.id);
    if (!guest) return undefined;
    const stats = createEntityStats(guest.species, record.level);
    const pp = applyResumedVitals(stats, record, opts.rescued);
    return {
        stats,
        moves: [...record.moves],
        // No PP to restore = the floor's fresh init, every move full.
        ...(pp?.length ? { pp: [...pp] } : {}),
        ...(record.moveLinks?.length ? { moveLinks: [...record.moveLinks] } : {}),
    };
}

/**
 * Which guest a row parked before the record existed (`storyGuest` absent)
 * brings back: this dungeon's guest when it had joined (its flag is set on
 * joining), its beat is still due, and the resumed floor is past the first
 * (floor 1 is where it joins anyway, lines and all). Such a row cannot say
 * whether the guest was still standing, so it is given the benefit of the
 * doubt, as `parkedDescentBeat` reads an old row by what it can still tell.
 */
export function oldRowStoryGuest(input: {
    dungeonId: string | null | undefined;
    floor: number;
    flagSet: (flag: string) => boolean;
    beatDue: (beatId: string) => boolean;
}): StoryGuestDef | null {
    if (input.floor <= 1) return null;
    const guest = storyGuestOfDungeon(input.dungeonId);
    if (!guest || !input.flagSet(guest.flag) || !input.beatDue(guest.beat)) return null;
    return guest;
}

/**
 * An old row's guest as a record: fresh, at `level` (the floor curve less its
 * `levelsUnder`, as on joining), full HP and every move full.
 */
export function freshStoryGuestRecord(guest: StoryGuestDef, level: number, moves: readonly string[]): PmdRunStoryGuest {
    const { maxHp } = createEntityStats(guest.species, level);
    return { id: guest.id, level, hp: maxHp, maxHp, moves: [...moves], pp: [] };
}

/**
 * The guest a resume stands with: the row's own record (or its `null`), and
 * for a row parked before the record, the guest `oldRowStoryGuest` infers,
 * fresh. A record that is not this dungeon's guest is none.
 */
export async function resumedStoryGuestRecord(
    resume: { floor: number; storyGuest?: PmdRunStoryGuest | null },
    dungeonId: string | null | undefined,
    deps: {
        flagSet: (flag: string) => Promise<boolean>;
        beatDue: (beatId: string) => Promise<boolean>;
        /** The level a guest joins at on this floor (`enemyLevelFor - levelsUnder`). */
        joinLevel: (guest: StoryGuestDef, floor: number) => number;
        movesAt: (species: string, level: number) => Promise<string[]>;
    },
): Promise<PmdRunStoryGuest | null> {
    const guest = storyGuestOfDungeon(dungeonId);
    if (!guest) return null;
    if (resume.storyGuest !== undefined) {
        return resume.storyGuest?.id === guest.id ? resume.storyGuest : null;
    }
    if (resume.floor <= 1) return null;
    const [flagSet, beatDue] = await Promise.all([deps.flagSet(guest.flag), deps.beatDue(guest.beat)]);
    const inferred = oldRowStoryGuest({
        dungeonId,
        floor: resume.floor,
        flagSet: () => flagSet,
        beatDue: () => beatDue,
    });
    if (!inferred) return null;
    const level = deps.joinLevel(inferred, resume.floor);
    return freshStoryGuestRecord(inferred, level, await deps.movesAt(inferred.species, level));
}
