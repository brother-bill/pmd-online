/**
 * The story as one ordered line (Dev tools → Story → Story browser).
 *
 * Built from the real registries every time it is asked for: the campaign
 * registry's beats and gates (doc 35), the dungeon registry's unlock chain
 * (doc 21, through the unlock web the caller hands in) and the set of
 * dungeons whose first boss visit is a story scene (`BOSS_ENCOUNTERS`). A
 * beat added to a campaign, a dungeon added to the chain or a gate changed
 * moves the line on the next build; nothing here lists a beat by hand.
 *
 * ## How the line is ordered
 *
 * A "natural player" is simulated over a `GateSnapshot`:
 *
 * 1. Every town beat that is due (its campaign active and unfinished, its own
 *    gate passing) plays first, best first by the director's own order for a
 *    beat met at its home: priority, then campaign order, then declaration
 *    order (`compareCandidates` in `story-director.ts`).
 * 2. With nothing due in town, the player clears the next dungeon THE STORY
 *    NAMES (`nextStoryClear`, R59): the lowest-index open dungeon where a
 *    due beat lives, a pending beat's or campaign's gate names, or a story
 *    boss waits, else a door on the way to one of those. Never every open
 *    dungeon in index order: that walked the 44 dungeons numbered 47 to 90
 *    between Harrowfield and Apple Woods (points 103 to 146), all at full
 *    depth, and nothing asks for them. A beat that lives on one of its floors plays on the way, and a
 *    beat that lives at its boss IS the boss fight (that step also records
 *    the clear). A dungeon with a story boss but no beat is a `boss` step,
 *    and any other dungeon a plain `clear`. A due beat whose dungeon was
 *    cleared earlier is played on a REVISIT of it, before any new clear
 *    (Mewtwo's pay-off in Western Cave, #6489): a beat step with no clear.
 * 3. It stops when every beat has played, or when nothing left can make the
 *    rest due (those beats come back as `unreached`, with why).
 *
 * A beat a board quest records when claimed (`questBeats`: a story quest's
 * `setsBeat`, `quest.kecleon-messages`) is no campaign's, so no step plays
 * it; one that IS a campaign's (A3-4b, `act3.return-to-sender`) has no scene
 * either, and is claimed the same way before it could be a step. The natural player takes such a quest as soon as it is offered and
 * claims it on the way, so the beat joins the adds of the step after which
 * its quest chain's gate first passes. "Jump to" a later step therefore
 * writes it, as a player who carried the quest would hold it; the quest
 * itself is not marked claimed there.
 *
 * A beat whose scene plays other beats in the same sitting (`sittings`:
 * Pecharunt's unbinding and farewell) is ONE step. Each of those beats
 * joins its host's step where it is due once the ones before it are
 * recorded, as the game records them, and is listed in `alsoPlays`. A beat
 * that is not due then stays a step of its own (R62: the line had a point
 * for each, and Play went to the square, which only recorded the first two
 * and played the Return again for the third). The Return is a step of its
 * own again since 2026-11-29 (`story-stage-catalog.ts`): on a parked save
 * the square plays Three seats alone, so each point's Play plays its point.
 *
 * The state BEFORE a step is the union of what every earlier step added, so
 * "jump to step i" writes exactly the beats, clears and flags a player who
 * got there by playing would hold, and step i is the next thing that plays.
 *
 * Pure: no Angular, no services, no IO. `story-timeline.spec.ts` holds it
 * against fixture campaigns and against the shipped ones.
 */
import type { Gate, GateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { emptyGateSnapshot, evaluateGate } from '../../../../shared/lib/progression-gate/gate';
import type { StoryBeatDef, StoryCampaign } from '../../../story/lib/campaign';
import { dueBeats, isBeatExcluded, isCampaignActive, isCampaignComplete } from '../../../story/lib/campaign';

/**
 * A beat a board quest records when claimed (`StoryQuestDef.setsBeat`), and
 * the gate its quest chain is offered on (`storyQuestBeats()` in the catalog).
 */
export interface TimelineQuestBeat {
    beat: string;
    requires: Gate;
}

/** The slice of a `DungeonDef` the line needs. */
export interface TimelineDungeon {
    id: string;
    index: number;
    displayName: string;
}

/** A home a beat's scene grants on the way (the deed writes, `HomeDeedsService`). */
export type StoryHomeGrant = 'tutorial-plot' | 'plot';

/**
 * What playing a beat writes besides the beat itself. Scene-owned writes the
 * campaign registry cannot express (a one-shot story flag, a plot deed); the
 * table is `STORY_BEAT_EFFECTS` (`story-stage-catalog.ts`).
 */
export interface StoryBeatEffects {
    flags?: readonly string[];
    grants?: readonly StoryHomeGrant[];
    /**
     * Beats the scene records besides its own. The tutorial's tent grant
     * records `square.plot` (`HomeDeedsService.grantTutorialPlot`), so a
     * player who went through the tutorial never sits through Persian's
     * grant, and the camp welcome is due the moment the family has thanked
     * them. Without it the line listed both as later points of their own,
     * and the welcome played twice (owner playtest 2026-11-29).
     */
    beats?: readonly string[];
}

export interface StoryTimelineInput {
    campaigns: readonly StoryCampaign[];
    /** The dungeon registry, any order (sorted by `index` here). */
    dungeons: readonly TimelineDungeon[];
    /** The dungeons a snapshot opens: `evaluateUnlocks(snapshot).dungeons`. */
    unlocked: (snapshot: GateSnapshot) => ReadonlySet<string>;
    /** Dungeons whose FIRST boss visit is a story scene of its own. */
    storyBossDungeons?: ReadonlySet<string>;
    /** Scene-owned writes per beat id. */
    effects?: Readonly<Record<string, StoryBeatEffects>>;
    /** Flags a clear writes (the boss's first-met flag). */
    clearFlags?: (dungeonId: string) => readonly string[];
    /**
     * Beats a beat's scene plays besides its own in the same sitting, in
     * order, keyed by the host beat (`storySittings()` in the catalog).
     */
    sittings?: Readonly<Record<string, readonly string[]>>;
    /** Beats board quests record when claimed, with the gate each is offered on. */
    questBeats?: readonly TimelineQuestBeat[];
}

/** What one step adds to the save. */
export interface StoryStepAdds {
    beats: readonly string[];
    clears: readonly string[];
    flags: readonly string[];
    grants: readonly StoryHomeGrant[];
}

export type StoryStep =
    | {
          kind: 'beat';
          index: number;
          campaignId: string;
          beat: StoryBeatDef;
          dungeonId?: string;
          /** Beats the host's scene played in the same sitting (`sittings`), in order. */
          alsoPlays?: readonly string[];
          adds: StoryStepAdds;
      }
    | { kind: 'boss'; index: number; dungeonId: string; adds: StoryStepAdds }
    | { kind: 'clear'; index: number; dungeonId: string; adds: StoryStepAdds };

/** A beat the simulated player never reached, and why. */
export interface UnreachedBeat {
    campaignId: string;
    beatId: string;
    reason: string;
}

export interface StoryTimeline {
    steps: readonly StoryStep[];
    unreached: readonly UnreachedBeat[];
}

/** The save a step is played from, as the lists the story dev slot writes. */
export interface StoryPointState {
    beats: readonly string[];
    clears: readonly string[];
    flags: readonly string[];
    grants: readonly StoryHomeGrant[];
}

/** Upper bound on simulated steps: a broken unlock web must end, not spin. */
const MAX_STEPS = 2000;

export function stepId(step: StoryStep): string {
    return step.kind === 'beat' ? `beat:${step.beat.id}` : `${step.kind}:${step.dungeonId}`;
}

/** Is this beat played inside a dungeon (a floor or a boss), rather than in town? */
export function isDungeonBeat(beat: StoryBeatDef): boolean {
    return beat.home.kind === 'boss' || beat.home.kind === 'floor';
}

/**
 * The dungeon whose boss floor a step is played on, or null: a story boss,
 * a guardian clear, and a beat whose home is a boss (the Act 1 finale).
 * Those are the points with a post-battle scene, the outro, which only the
 * win plays (`boss-floor.ts`, `runBossOutroCinematic`), so the story
 * browser gives them "Play the outro" (R78).
 */
export function bossFloorDungeon(step: StoryStep): string | null {
    if (step.kind !== 'beat') return step.dungeonId;
    return step.beat.home.kind === 'boss' ? step.beat.home.dungeonId : null;
}

function beatDungeon(beat: StoryBeatDef): string | null {
    return beat.home.kind === 'boss' || beat.home.kind === 'floor' ? beat.home.dungeonId : null;
}

/** Every dungeon id a gate names through `cleared` (all branches of an `any`). */
export function gateClears(gate: Gate | undefined): string[] {
    if (!gate) return [];
    switch (gate.kind) {
        case 'cleared':
            return [gate.dungeonId];
        case 'all':
        case 'any':
            return gate.of.flatMap(gateClears);
        default:
            return [];
    }
}

/** Every beat id a gate names (all branches of an `any`). */
export function gateBeats(gate: Gate | undefined): string[] {
    if (!gate) return [];
    switch (gate.kind) {
        case 'beat':
            return [gate.beat];
        case 'all':
        case 'any':
            return gate.of.flatMap(gateBeats);
        default:
            return [];
    }
}

/** The beat ids every campaign declares, plus each one's completion beat. */
export function writtenBeatIds(campaigns: readonly StoryCampaign[]): Set<string> {
    const ids = new Set<string>();
    for (const campaign of campaigns) {
        for (const beat of campaign.beats) ids.add(beat.id);
        if (campaign.completionBeat) ids.add(campaign.completionBeat);
    }
    return ids;
}

/**
 * The dependency chain of one beat: every beat and dungeon clear that must
 * be in the save before it can be due, transitively through each named
 * beat's own gate and its campaign's gate. An `any` contributes its FIRST
 * branch (the one a natural player meets first); `requiresUnknown` lists
 * beat ids the chain names that no campaign declares and no board quest
 * records (`questBeats`) — doors nothing opens. A quest's beat is in the
 * chain's `beats`, and its quest chain's gate is walked like a beat's.
 */
export interface BeatChain {
    beats: readonly string[];
    clears: readonly string[];
    requiresUnknown: readonly string[];
}

export function beatChain(
    beatId: string,
    campaigns: readonly StoryCampaign[],
    questBeats: readonly TimelineQuestBeat[] = [],
): BeatChain {
    const byId = new Map<string, { beat: StoryBeatDef; campaign: StoryCampaign }>();
    const byQuest = new Map(questBeats.map(quest => [quest.beat, quest]));
    const byCompletion = new Map<string, StoryCampaign>();
    for (const campaign of campaigns) {
        for (const beat of campaign.beats) byId.set(beat.id, { beat, campaign });
        if (campaign.completionBeat) byCompletion.set(campaign.completionBeat, campaign);
    }
    const beats = new Set<string>();
    const clears = new Set<string>();
    const unknown = new Set<string>();
    const seen = new Set<string>();

    const walkGate = (gate: Gate | undefined): void => {
        if (!gate) return;
        switch (gate.kind) {
            case 'beat':
                visit(gate.beat);
                return;
            case 'cleared':
                clears.add(gate.dungeonId);
                return;
            case 'all':
                gate.of.forEach(walkGate);
                return;
            case 'any':
                if (gate.of.length > 0) walkGate(gate.of[0]);
                return;
            default:
                return;
        }
    };
    const visit = (id: string): void => {
        if (seen.has(id)) return;
        seen.add(id);
        const completion = byCompletion.get(id);
        if (completion) {
            // A completion beat stands for every required beat of its campaign.
            for (const beat of completion.beats) if (beat.required !== false) visit(beat.id);
            return;
        }
        const entry = byId.get(id);
        if (!entry) {
            const quest = byQuest.get(id);
            if (quest) {
                beats.add(id);
                walkGate(quest.requires);
            } else {
                unknown.add(id);
            }
            return;
        }
        beats.add(id);
        walkGate(entry.campaign.gate);
        walkGate(entry.beat.requires);
    };

    const root = byId.get(beatId);
    if (!root) return { beats: [], clears: [], requiresUnknown: [beatId] };
    seen.add(beatId);
    walkGate(root.campaign.gate);
    walkGate(root.beat.requires);
    return { beats: [...beats], clears: [...clears], requiresUnknown: [...unknown] };
}

interface SimState {
    beats: Set<string>;
    clears: Set<string>;
}

function snapshotOf(sim: SimState): GateSnapshot {
    const clearedCounts: Record<string, number> = {};
    for (const id of sim.clears) clearedCounts[id] = 1;
    return { ...emptyGateSnapshot(), beats: new Set(sim.beats), clearedCounts };
}

/**
 * Simulate the natural player (see the file header) and return the line.
 */
export function buildStoryTimeline(input: StoryTimelineInput): StoryTimeline {
    const campaigns = input.campaigns;
    const dungeons = [...input.dungeons].sort((a, b) => a.index - b.index);
    const storyBosses = input.storyBossDungeons ?? new Set<string>();
    const effects = input.effects ?? {};
    const clearFlags = input.clearFlags ?? (() => []);
    const sittings = input.sittings ?? {};
    const questBeats = input.questBeats ?? [];
    const sim: SimState = { beats: new Set(), clears: new Set() };
    const steps: StoryStep[] = [];

    const allBeats: { campaign: StoryCampaign; beat: StoryBeatDef; campaignIndex: number; beatIndex: number }[] = [];
    campaigns.forEach((campaign, campaignIndex) =>
        campaign.beats.forEach((beat, beatIndex) => allBeats.push({ campaign, beat, campaignIndex, beatIndex })),
    );

    const beatAdds = (beat: StoryBeatDef, clear: string | null): StoryStepAdds => {
        const effect = effects[beat.id] ?? {};
        return {
            beats: [beat.id, ...(effect.beats ?? []).filter(id => id !== beat.id)],
            clears: clear ? [clear] : [],
            flags: [...(effect.flags ?? []), ...(clear ? clearFlags(clear) : [])],
            grants: [...(effect.grants ?? [])],
        };
    };

    /** Is this beat due right now (its campaign active and unfinished, its gate passing)? */
    const isDueNow = (campaign: StoryCampaign, beat: StoryBeatDef, snapshot: GateSnapshot = snapshotOf(sim)): boolean => {
        return isCampaignActive(campaign, snapshot) && !isCampaignComplete(campaign, snapshot) && dueBeats(campaign, snapshot).includes(beat);
    };

    /** Apply a step's adds, fold in the beats its scene plays in the same sitting, then stamp any campaign it finished. */
    const push = (pushed: StoryStep): void => {
        let step = pushed;
        for (const id of step.adds.beats) sim.beats.add(id);
        for (const id of step.adds.clears) sim.clears.add(id);
        if (step.kind === 'beat') {
            const joined: string[] = [];
            let adds = step.adds;
            for (const id of sittings[step.beat.id] ?? []) {
                const entry = allBeats.find(({ beat }) => beat.id === id);
                if (!entry || sim.beats.has(id) || !isDueNow(entry.campaign, entry.beat)) continue;
                joined.push(id);
                const more = beatAdds(entry.beat, null);
                const fresh = more.beats.filter(beat => !sim.beats.has(beat));
                for (const beat of fresh) sim.beats.add(beat);
                adds = {
                    ...adds,
                    beats: [...adds.beats, ...fresh],
                    flags: [...adds.flags, ...more.flags],
                    grants: [...adds.grants, ...more.grants],
                };
            }
            if (joined.length) step = { ...step, alsoPlays: joined, adds };
        }
        const finished: string[] = [];
        for (const campaign of campaigns) {
            if (!campaign.completionBeat || sim.beats.has(campaign.completionBeat)) continue;
            if (isCampaignComplete(campaign, snapshotOf(sim))) finished.push(campaign.completionBeat);
        }
        for (const id of finished) sim.beats.add(id);
        // Board quests this step opened, taken and claimed on the way (one
        // claim can open the next quest of a chain, hence the loop).
        const claimed: string[] = [];
        for (let more = true; more; ) {
            more = false;
            for (const quest of questBeats) {
                if (sim.beats.has(quest.beat) || !evaluateGate(quest.requires, snapshotOf(sim))) continue;
                sim.beats.add(quest.beat);
                claimed.push(quest.beat);
                more = true;
            }
        }
        const extra = [...finished, ...claimed];
        steps.push(extra.length ? { ...step, adds: { ...step.adds, beats: [...step.adds.beats, ...extra] } } : step);
    };

    /** Due beats of active, unfinished campaigns, as the director sees them. */
    const due = (filter: (beat: StoryBeatDef) => boolean) => {
        const snapshot = snapshotOf(sim);
        return allBeats.filter(({ campaign, beat }) => filter(beat) && isDueNow(campaign, beat, snapshot));
    };

    // A beat a played rival excludes (the other dragon) is not pending: it never comes due.
    const pending = () => allBeats.filter(({ beat }) => !sim.beats.has(beat.id) && !isBeatExcluded(beat, snapshotOf(sim)));

    /** What the pending beats and the unfinished campaigns still ask the dungeons for. */
    const storyNeeds = (): StoryClearNeeds => {
        const snapshot = snapshotOf(sim);
        const dueHomes = new Set<string>();
        const waitingHomes = new Set<string>();
        const gates = new Set<string>();
        for (const { campaign, beat } of pending()) {
            const home = beatDungeon(beat);
            if (home) (isDueNow(campaign, beat, snapshot) ? dueHomes : waitingHomes).add(home);
            for (const id of gateClears(beat.requires)) gates.add(id);
            for (const id of gateClears(campaign.gate)) gates.add(id);
        }
        for (const campaign of campaigns) {
            if (!campaign.completionBeat || sim.beats.has(campaign.completionBeat)) continue;
            for (const id of gateClears(campaign.completionRequires)) gates.add(id);
        }
        return { dueHomes, waitingHomes, gates, scenes: storyBosses };
    };

    for (let guard = 0; guard < MAX_STEPS; guard++) {
        // 1. Town beats first, best first.
        const town = due(beat => !isDungeonBeat(beat)).sort(
            (a, b) =>
                (b.beat.priority ?? 0) - (a.beat.priority ?? 0) ||
                a.campaignIndex - b.campaignIndex ||
                a.beatIndex - b.beatIndex,
        );
        if (town.length > 0) {
            const { campaign, beat } = town[0];
            push({ kind: 'beat', index: steps.length, campaignId: campaign.id, beat, adds: beatAdds(beat, null) });
            continue;
        }
        // 1b. A due beat whose dungeon is already cleared: the director
        // hands it to that dungeon's next VISIT, the boss floor of a revisit
        // (Mewtwo's pay-off in Western Cave, A2-5e, #6489). No new clear.
        const revisit = due(beat => {
            const home = beatDungeon(beat);
            return home !== null && sim.clears.has(home);
        })[0];
        if (revisit) {
            const home = beatDungeon(revisit.beat)!;
            push({ kind: 'beat', index: steps.length, campaignId: revisit.campaign.id, beat: revisit.beat, dungeonId: home, adds: beatAdds(revisit.beat, null) });
            continue;
        }
        if (pending().length === 0) break;
        const needs = storyNeeds();
        const needed = [...needs.dueHomes, ...needs.waitingHomes, ...needs.gates].filter(id => !sim.clears.has(id));
        if (needed.length === 0) break;

        // 2. The next dungeon the story names (or a door on the way to one).
        const next = nextStoryClear(dungeons, input.unlocked, sim, needs);
        if (!next) break;

        const inside = due(beat => beatDungeon(beat) === next.id);
        const floors = inside
            .filter(({ beat }) => beat.home.kind === 'floor')
            .sort((a, b) => floorOf(a.beat) - floorOf(b.beat));
        for (const { campaign, beat } of floors) {
            push({ kind: 'beat', index: steps.length, campaignId: campaign.id, beat, dungeonId: next.id, adds: beatAdds(beat, null) });
        }
        const boss = inside.find(({ beat }) => beat.home.kind === 'boss');
        if (boss) {
            push({
                kind: 'beat',
                index: steps.length,
                campaignId: boss.campaign.id,
                beat: boss.beat,
                dungeonId: next.id,
                adds: beatAdds(boss.beat, next.id),
            });
        } else {
            const adds: StoryStepAdds = { beats: [], clears: [next.id], flags: [...clearFlags(next.id)], grants: [] };
            push({ kind: storyBosses.has(next.id) ? 'boss' : 'clear', index: steps.length, dungeonId: next.id, adds });
        }
    }

    const unreached: UnreachedBeat[] = pending().map(({ campaign, beat }) => ({
        campaignId: campaign.id,
        beatId: beat.id,
        reason: unreachedReason(campaign, beat, sim),
    }));
    return { steps, unreached };
}

function floorOf(beat: StoryBeatDef): number {
    return beat.home.kind === 'floor' ? beat.home.floor : 0;
}

function unreachedReason(campaign: StoryCampaign, beat: StoryBeatDef, sim: SimState): string {
    const snapshot = snapshotOf(sim);
    if (!isCampaignActive(campaign, snapshot)) return `campaign '${campaign.id}' never opens`;
    const home = beatDungeon(beat);
    if (home && sim.clears.has(home)) return `its dungeon '${home}' was cleared before its gate passed`;
    if (home) return `its dungeon '${home}' never opens`;
    if (beat.requires && !evaluateGate(beat.requires, snapshot)) return 'its gate never passes';
    return 'never handed out';
}

/** The save before step `index`: every earlier step's adds, in order, de-duplicated. */
export function stateBefore(timeline: StoryTimeline, index: number): StoryPointState {
    const beats: string[] = [];
    const clears: string[] = [];
    const flags: string[] = [];
    const grants: StoryHomeGrant[] = [];
    const end = Math.max(0, Math.min(index, timeline.steps.length));
    for (const step of timeline.steps.slice(0, end)) {
        for (const id of step.adds.beats) if (!beats.includes(id)) beats.push(id);
        for (const id of step.adds.clears) if (!clears.includes(id)) clears.push(id);
        for (const id of step.adds.flags) if (!flags.includes(id)) flags.push(id);
        for (const id of step.adds.grants) if (!grants.includes(id)) grants.push(id);
    }
    return { beats, clears, flags, grants };
}

/** The state after the whole line: every step played. */
export function stateAfterAll(timeline: StoryTimeline): StoryPointState {
    return stateBefore(timeline, timeline.steps.length);
}

/** What the story still asks the dungeons for, as `nextStoryClear` ranks it. */
interface StoryClearNeeds {
    /** Homes of beats due now: clearing one plays its beat. */
    dueHomes: ReadonlySet<string>;
    /** Homes of beats not due yet: a clear now would pass their boss or floor by. */
    waitingHomes: ReadonlySet<string>;
    /** Dungeons a pending beat's, its campaign's or a completion gate names through `cleared`. */
    gates: ReadonlySet<string>;
    /**
     * Dungeons whose first boss visit is a story scene of its own
     * (`storyBossDungeons`): taken when open, as a player meets them, but
     * never a reason to keep clearing.
     */
    scenes: ReadonlySet<string>;
}

/**
 * The dungeon a story player clears next (R59), best first:
 *
 * 1. an open dungeon where a due beat lives, a gate names, or a story boss
 *    waits, lowest index first, skipping one where a beat not due yet
 *    lives (a clear now would pass its boss or floor by);
 * 2. an open dungeon whose clear opens a dungeon a beat or gate names (a
 *    door on the way), under the same rule;
 * 3. else the lowest-index open dungeon, as the line used to choose every
 *    time (a web whose next door needs several clears at once).
 *
 * Null when nothing is open.
 */
function nextStoryClear(
    dungeons: readonly TimelineDungeon[],
    unlocked: StoryTimelineInput['unlocked'],
    sim: SimState,
    needs: StoryClearNeeds,
): TimelineDungeon | null {
    const open = unlocked(snapshotOf(sim));
    const candidates = dungeons.filter(d => open.has(d.id) && !sim.clears.has(d.id));
    if (candidates.length === 0) return null;
    const free = (d: TimelineDungeon) => needs.dueHomes.has(d.id) || !needs.waitingHomes.has(d.id);
    const named = candidates.find(
        d => needs.dueHomes.has(d.id) || (free(d) && (needs.gates.has(d.id) || needs.scenes.has(d.id))),
    );
    if (named) return named;
    const wanted = (id: string) => needs.dueHomes.has(id) || needs.waitingHomes.has(id) || needs.gates.has(id);
    const onTheWay = candidates.find(d => {
        if (!free(d)) return false;
        const after = unlocked(snapshotOf({ beats: sim.beats, clears: new Set([...sim.clears, d.id]) }));
        return [...after].some(id => !open.has(id) && !sim.clears.has(id) && wanted(id));
    });
    return onTheWay ?? candidates.find(free) ?? candidates[0];
}

/**
 * The clears a natural player makes, from `from`, until every id in `targets`
 * is cleared: a target as soon as it is open, else a door on the way to one
 * (`nextStoryClear`), never every open dungeon in index order. Null when the
 * web never opens one of them (a door nothing in the registry opens).
 */
export function clearPathTo(
    targets: readonly string[],
    input: Pick<StoryTimelineInput, 'dungeons' | 'unlocked'>,
    from: StoryPointState,
): string[] | null {
    const dungeons = [...input.dungeons].sort((a, b) => a.index - b.index);
    const sim: SimState = { beats: new Set(from.beats), clears: new Set(from.clears) };
    const needs: StoryClearNeeds = { dueHomes: new Set(), waitingHomes: new Set(), gates: new Set(targets), scenes: new Set() };
    const path: string[] = [];
    for (let guard = 0; guard <= dungeons.length; guard++) {
        if (targets.every(id => sim.clears.has(id))) return path;
        const next = nextStoryClear(dungeons, input.unlocked, sim, needs);
        if (!next) return null;
        sim.clears.add(next.id);
        path.push(next.id);
    }
    return targets.every(id => sim.clears.has(id)) ? path : null;
}

/**
 * Beat ids named by a gate somewhere in the game that no campaign writes —
 * doors waiting on an act that is not written yet (Act 2, Act 3). Keyed by
 * beat id, valued by what each gate guards.
 */
export function unwrittenGateBeats(
    gates: readonly { owner: string; gate: Gate }[],
    campaigns: readonly StoryCampaign[],
): Map<string, string[]> {
    const written = writtenBeatIds(campaigns);
    const out = new Map<string, string[]>();
    for (const { owner, gate } of gates) {
        for (const beat of gateBeats(gate)) {
            if (written.has(beat)) continue;
            const owners = out.get(beat) ?? [];
            if (!owners.includes(owner)) owners.push(owner);
            out.set(beat, owners);
        }
    }
    return out;
}
