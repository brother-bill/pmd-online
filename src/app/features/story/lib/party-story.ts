/**
 * Story in a party (doc 68 §3.8): the host's save decides what plays, a
 * guest WITNESSES the key scenes it sees, and a guest earns the story
 * mission only for a run it mostly did.
 *
 * Pure rules, no Angular: the dungeon's boss floor (`boss-floor.ts`) asks
 * them, and `party-story.spec.ts` proves them.
 *
 * **Who the host is.** The run's STARTER, the member who pressed Enter. Its
 * run start carries the boss beat its own save would play on this dungeon's
 * boss floor (`RunStartPayload.storyBeat`), so every follower plays the same
 * scene, Keeper votes included, whatever its own save says. The floor host
 * (who simulates enemies) can migrate mid-run; the story host cannot, which
 * is why it travels on the run start and not with floor sync.
 *
 * **What a guest's save gets.** One of three outcomes per scene, decided in
 * `guestStoryOutcome` and nowhere else:
 * - `played`: the beat was due on the guest's own save too, and the guest
 *   did at least `BALANCE.storyGuestCreditShare` of the run: the mission
 *   counts, exactly as if they had led it. Their own vote is what the scene's
 *   choices recorded.
 * - `witnessed`: they saw the scene to its end but it is not theirs to
 *   mark (behind the host, or below the share). A key scene counts toward
 *   their act gate; the beat stays due, and its choices are asked when they
 *   play it themselves (choices are never taken from someone else's save).
 * - `none`: no scene was handed to the party, or this guest's save is not
 *   ready for the one that was (`PartySceneNeed`): nothing is written.
 *
 * - `replay`: the scene is a PERSONAL key scene (`StoryBeatDef.personal`,
 *   doc 70 §15.1 and §17 Q2, owner 2026-11-03: Act 3's refusal; Act 4's
 *   Calyrex vision and farewell). It is about the starter's own Partner, so
 *   it never credits a guest from the host's run, however much of the run
 *   they did and whether or not it was due on their save: their own save
 *   plays it. The copy they saw is recorded as witnessed so it can be
 *   offered as a replay, and the act gate ignores it (`isBeatSatisfied`).
 *   No choice is taken from it.
 */
import { BALANCE } from '../../../shared/config/balance.config';
import { floorEncounterDef } from '../config/story-floor-encounters.config';
import { storyBeat } from './campaign-registry';

/**
 * The starter's word on the run's story, as a run carries it. `beat` is the
 * boss beat the starter's save plays on this dungeon's boss floor, or null
 * for none. `starter` is true on the starter's own client.
 */
export interface PartyStoryWord {
    beat: string | null;
    starter: boolean;
    /**
     * The mid-run story encounters (`story-floor-encounters.config.ts`) due on
     * the starter's save in this dungeon at run start, each staged on its own
     * floor (`floorEncounterBeat`). Absent means a starter on a build that
     * predates the field: in a party, nobody stages one.
     */
    floors?: readonly string[];
}

/** A story run's objectives: the floors it spans, and the ones this client was on. */
export interface StoryMissionTally {
    done: number;
    total: number;
}

/**
 * Count a story run's objectives (doc 68 §3.8). Its objectives are its
 * floors, from the floor the run started on to the boss floor, both
 * included; a floor counts as done when this client entered it during the
 * run. A detour (the treasure room, the bazaar) keeps its floor number and
 * is not an extra objective. Neither is a floor a shortcut skipped (`skipped`
 * of them between the two, doc 105): nobody could enter it, so it neither
 * earns nor costs credit.
 */
export function storyMissionTally(
    present: ReadonlySet<number>,
    firstFloor: number,
    bossFloor: number,
    skipped = 0,
): StoryMissionTally {
    const first = Math.max(1, Math.floor(firstFloor));
    const last = Math.floor(bossFloor);
    if (last < first) return { done: 0, total: 0 };
    let done = 0;
    for (let floor = first; floor <= last; floor++) if (present.has(floor)) done++;
    return { done, total: last - first + 1 - skipped };
}

/** Did this tally earn the story mission (`BALANCE.storyGuestCreditShare`)? */
export function earnsStoryCredit(tally: StoryMissionTally): boolean {
    return tally.total > 0 && tally.done / tally.total >= BALANCE.storyGuestCreditShare;
}

/**
 * What a boss floor's story scene asks of a follower's own save before it
 * plays there (`BossEncounter.story.partyNeeds`, doc 71 §16.1): `beat` is the
 * scene's beat, `met` whether this follower's save has the beat it needs.
 */
export interface PartySceneNeed {
    beat: string;
    met: boolean;
}

/**
 * The beat whose scene this client plays on a boss floor. Solo, the starter,
 * and a follower of a starter too old to say (`word` null) play their own
 * save's beat. A follower plays the starter's, which may be none, unless
 * that scene has a `need` this follower's save does not meet: then it plays
 * no story scene (the row's wild pair), and `guestStoryOutcome` makes that
 * `none`, so nothing of the scene is written to its save. Pecharunt's finale
 * for a member before Act 4's festival. The run itself (its descent, its
 * crew) stays the party's; only the scene and the save writes differ.
 */
export function partySceneBeat(
    word: PartyStoryWord | null,
    ownBeat: string | null,
    need: PartySceneNeed | null = null,
): string | null {
    if (!word || word.starter) return ownBeat;
    if (need && !need.met && word.beat === need.beat) return null;
    return word.beat;
}

export type GuestStoryOutcome = 'played' | 'witnessed' | 'replay' | 'none';

/** Is this beat a personal key scene (`StoryBeatDef.personal`)? Unknown beats are not. */
export function isPersonalStoryBeat(beatId: string): boolean {
    return storyBeat(beatId)?.personal === true;
}

/**
 * What a guest's own save records for the party's scene, seen to its end.
 *
 * @param sceneBeat the beat the party's scene played (`partySceneBeat`)
 * @param ownBeat the beat this guest's own save had due on that floor
 * @param tally the guest's share of the run
 * @param personal is `sceneBeat` a personal key scene? Defaults to the
 *   registry's word (`isPersonalStoryBeat`).
 */
export function guestStoryOutcome(
    sceneBeat: string | null,
    ownBeat: string | null,
    tally: StoryMissionTally,
    personal: boolean = sceneBeat !== null && isPersonalStoryBeat(sceneBeat),
): GuestStoryOutcome {
    if (!sceneBeat) return 'none';
    // Never credit from someone else's run, not even when it was due here
    // and the guest did the whole run: the guest's own save plays it.
    if (personal) return 'replay';
    if (ownBeat === sceneBeat && earnsStoryCredit(tally)) return 'played';
    return 'witnessed';
}

/**
 * What a guest's save WRITES for an outcome (doc 68 §3.8, doc 70 §15.1):
 * - `play`: mark the beat (the director's `played`), and keep the guest's
 *   own votes as their choices;
 * - `witness`: record the scene as witnessed (the director's `witnessed`),
 *   no beat and no choice. A personal scene's replay is recorded the same
 *   way, and the act gate does not count it;
 * - `nothing`: no scene was handed to the party.
 */
export function guestStoryWrite(outcome: GuestStoryOutcome): 'play' | 'witness' | 'nothing' {
    switch (outcome) {
        case 'played':
            return 'play';
        case 'witnessed':
        case 'replay':
            return 'witness';
        default:
            return 'nothing';
    }
}

/** Is this beat a mid-run story encounter whose home is this dungeon's floor? */
export function isFloorEncounterAt(beatId: string, dungeonId: string, floor: number): boolean {
    if (!floorEncounterDef(beatId)) return false;
    const home = storyBeat(beatId)?.home;
    return home?.kind === 'floor' && home.dungeonId === dungeonId && home.floor === floor;
}

/**
 * The mid-run story encounter this client stages on entering a floor (doc 70
 * §8.1, A3-5c), or null. Every client of a party stages the same one or none,
 * because a mini-boss is an enemy the floor host simulates:
 *
 * - **Solo** (no party session): the beat this save's director handed this
 *   floor (`ownBeat`, a home delivery of `floor-enter`), when it is an
 *   encounter whose home is this very floor.
 * - **A party**: the STARTER's save decides, as on a boss floor: the
 *   encounters its run start carried (`PartyStoryWord.floors`), the starter
 *   included, so a member whose own save differs never splits the floor. A
 *   starter too old to say (no `floors`) stages nothing for anyone.
 * - **Settled** this run (freed or waved at already, `settled`): nothing,
 *   so a same-floor rebuild never stands it up twice.
 */
export function floorEncounterBeat(input: {
    word: PartyStoryWord | null;
    /** Is a party session live? */
    party: boolean;
    ownBeat: string | null;
    dungeonId: string;
    floor: number;
    settled?: ReadonlySet<string>;
}): string | null {
    const fits = (id: string | null | undefined): id is string =>
        !!id && !input.settled?.has(id) && isFloorEncounterAt(id, input.dungeonId, input.floor);
    if (input.word?.floors !== undefined) return input.word.floors.find(fits) ?? null;
    if (input.party) return null;
    return fits(input.ownBeat) ? input.ownBeat : null;
}
