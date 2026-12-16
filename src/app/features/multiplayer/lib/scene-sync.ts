/**
 * A party's story scene on a dungeon floor, as ONE authority orders it
 * (owner report 2026-11-28: a guest who skipped Bidoof's lines was handed
 * the after-battle scene while the host was still in the fight).
 *
 * Each client still PLAYS a scene locally: the lines, the walk-in and the
 * camera are presentation, and a player reads at their own pace. What is no
 * longer local is the scene's PHASE. The floor host orders it on the floor's
 * ordered stream (`scenePhase`, beside the turn events), it lives in the
 * shared floor state, and it is mixed into the state hash, so a client that
 * missed a change pulls the same snapshot any other split pulls.
 *
 *   hiding → a Hiding floor (doc 71 §15 item 7): the party walks the
 *            boss floor before its boss is on it, and `step` is how many
 *            peeks it has reached, judged on the host's board
 *   intro  → the host's walk-in and lines (each closed batch bumps `step`)
 *   battle → the host's swarm is on the board; a guest may build its own
 *   outro  → the host's guardian fell; a guest may end its own fight
 *   done   → the host's after-battle scene ended
 *
 * Only a Hiding floor opens on `hiding`, and only in a party whose every
 * build speaks it (presence `hsv`); every other boss floor opens on
 * `intro`. A guest holds the host's `step` there, and goes into its own
 * intro once the host's stream has.
 *
 * A guest who finishes early changes only its own WAITING state. It enters
 * the next phase when the host's stream has: `sceneVerdict` says whether it
 * may. Every wait has a visible notice and a bound (`sceneWaitNotice`).
 */

export const SCENE_PHASES = ['hiding', 'intro', 'battle', 'outro', 'done'] as const;
export type ScenePhase = (typeof SCENE_PHASES)[number];

/** The scene's half of the shared floor state (`FloorSimState.scene`). */
export interface FloorSceneState {
    /** Which scene. `bossSceneId` is the one there is today. */
    sceneId: string;
    phase: ScenePhase;
    /** Dialogue batches the host has closed in this phase. */
    step: number;
}

/** The boss floor's scene: one per floor, so the floor names it. */
export function bossSceneId(floor: number): string {
    return `boss:${floor}`;
}

export function isScenePhase(value: unknown): value is ScenePhase {
    return typeof value === 'string' && (SCENE_PHASES as readonly string[]).includes(value);
}

export function scenePhaseRank(phase: ScenePhase): number {
    return SCENE_PHASES.indexOf(phase);
}

/**
 * The reducer's rule. A scene only moves FORWARD: a later phase, or a later
 * step of the same phase. Anything else (a duplicate, a delayed older event)
 * leaves it as it is. A different `sceneId` starts the record over.
 */
export function advanceScene(
    current: FloorSceneState | undefined,
    next: FloorSceneState,
): FloorSceneState | undefined {
    if (!current || current.sceneId !== next.sceneId) return { ...next };
    const from = scenePhaseRank(current.phase);
    const to = scenePhaseRank(next.phase);
    if (to < from || (to === from && next.step <= current.step)) return current;
    return { ...next };
}

/** What a client about to enter `want` should do. */
export type SceneVerdict =
    /** We ARE the authority (the floor host, or alone): enter, and announce it. */
    | 'lead'
    /** The host's stream has reached `want` (or passed it): enter. */
    | 'proceed'
    /** The host has not got there yet: hold, and say who we wait for. */
    | 'wait';

export interface SceneCheck {
    sceneId: string;
    want: ScenePhase;
    /** The shared floor state's scene, or null when nothing was ordered yet. */
    shared: FloorSceneState | null | undefined;
    /** This client is the floor host, or has nobody to wait for. */
    leading: boolean;
}

export function sceneVerdict(check: SceneCheck): SceneVerdict {
    if (check.leading) return 'lead';
    const shared = check.shared;
    if (!shared || shared.sceneId !== check.sceneId) return 'wait';
    return scenePhaseRank(shared.phase) >= scenePhaseRank(check.want) ? 'proceed' : 'wait';
}

/**
 * A client already IN `local`, held against the host's stream: the phase
 * check every client runs while a scene is open.
 *
 * - `ok`: the same phase, or we lead.
 * - `behind`: the host is further on. Harmless: the next gate lets us
 *   straight through.
 * - `ahead`: we are in a phase the host never ordered (a fight the host has
 *   not started, an outro for a fight it is still in). That is a split, and
 *   the client resyncs from the host's snapshot instead of carrying on.
 *
 * Nothing ordered yet (an older host, or the event still on its way) is
 * `ok` for the phase a client opens on by itself on arrival (`hiding` on a
 * Hiding floor, the intro on any other), and `ahead` for anything later.
 */
export type ScenePhaseCheck = 'ok' | 'behind' | 'ahead';

export function scenePhaseCheck(
    local: ScenePhase,
    sceneId: string,
    shared: FloorSceneState | null | undefined,
    leading: boolean,
): ScenePhaseCheck {
    if (leading) return 'ok';
    if (!shared || shared.sceneId !== sceneId) return local === 'hiding' || local === 'intro' ? 'ok' : 'ahead';
    const mine = scenePhaseRank(local);
    const theirs = scenePhaseRank(shared.phase);
    if (mine > theirs) return 'ahead';
    return mine < theirs ? 'behind' : 'ok';
}

/** Why a client is waiting on another player, which decides the words. */
export type SceneWaitKind =
    /** A guest holding at a phase gate until the host's stream gets there. */
    | 'host'
    /** The host holding the fight until teammates finish reading. */
    | 'readers';

export interface SceneWaitInput {
    kind: SceneWaitKind;
    /** Who we wait for, display names. Empty reads as "a teammate". */
    names: readonly string[];
    /** The awaited player's link is down (they left the room, maybe briefly). */
    linkDown: boolean;
    elapsedMs: number;
}

export interface SceneWaitBounds {
    /** After this, the notice offers the way out to town. */
    leaveAfterMs: number;
}

/** What the waiting notice shows (`PartySceneWaitComponent`). */
export interface SceneWaitNotice {
    /** i18n key of the line. */
    messageKey: string;
    names: string;
    /** The wait is past its bound: offer Return to town. */
    canLeave: boolean;
    /**
     * i18n key of the way-out button, when it is not Return to town
     * (`story.party.scene-wait.leave`): a story shown to the party offers
     * Stop watching (doc 90 §9).
     */
    leaveKey?: string;
}

export function sceneWaitNotice(input: SceneWaitInput, bounds: SceneWaitBounds): SceneWaitNotice {
    const messageKey = input.linkDown
        ? 'story.party.scene-wait.link'
        : input.kind === 'readers'
            ? 'story.party.scene-wait.readers'
            : 'story.party.scene-wait.host';
    return {
        messageKey,
        names: input.names.join(', '),
        canLeave: input.elapsedMs >= bounds.leaveAfterMs,
    };
}
