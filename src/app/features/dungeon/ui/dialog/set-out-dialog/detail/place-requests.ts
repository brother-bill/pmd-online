import { localizeMissionClient } from '../../../../lib/rescue-code/rescue-code-client';
import { missionVariantOf, type Mission, type MissionVariant } from '@singularity/pmd-contracts';
import { getDungeonById, missionFloorFor } from '../../../../../../shared/config/dungeon-registry';
import { itemNameText } from '../../../../../../shared/lib/items/item-name';
import type { GateTranslate } from '../../dungeon-select-dialog/gate-rows';

/**
 * Requests for this place (doc 69 §4 [P] 5, ticket G4): the board's notices
 * and the missions already taken whose `dungeonId` is the selected place, one
 * row each with its state in words. Pure; the dialog feeds it the day's
 * seeded board (`generateDailyBoard` on the server game day, the board's own
 * offline fallback), less the notices held back from this team
 * (`story/lib/notice-reach.ts`), and the save's mission docs.
 *
 * The counts also carry the place's open story quests (`availableStoryQuests`
 * on the square's board, the ones not yet taken; a quest posted on a place's
 * own board is counted only once taken): a story mission is a request too (owner
 * 2026-11-06), counted apart so the row chips and the map say which is which.
 * A story quest once taken is a mission doc like any other, so it is counted
 * as taken, never twice.
 */

/** Where a request stands. The word says it; the colour only adds. */
export type PlaceRequestState = 'taken' | 'board';

export interface PlaceRequest {
    /** `<state>:<posting id>`: the posting id is the board row's own id. */
    readonly id: string;
    readonly title: string;
    /** "B3F · 2 stars". */
    readonly detail: string;
    readonly state: PlaceRequestState;
    readonly stateText: string;
    /** The row button's whole spoken name: title, detail, state, what pressing does. */
    readonly aria: string;
    /** The board tab that holds it: what the row opens. */
    readonly boardTab: 'daily' | 'accepted';
}

/** A mission doc, as far as this reads it (`PmdMissionDoc`). */
export interface PlaceMissionDoc {
    readonly id: string;
    readonly status: string;
    readonly missionJson: unknown;
}

export interface PlaceRequestCounts {
    /** Story quests open here and not yet taken. */
    readonly story: number;
    /** Untaken notices on today's board. */
    readonly board: number;
    /** Missions taken and not yet handed in. */
    readonly taken: number;
}

/** A story quest, as far as the counts read it (`StoryQuestDef`). */
export interface PlaceStoryQuest {
    readonly mission: { readonly dungeonId: string };
}

function itemName(t: GateTranslate, id: string | undefined): string {
    return id ? itemNameText(id, t) : '';
}

/** Each special job's row title (#7152), in place of its base type's. */
const VARIANT_TITLE_KEYS: Readonly<Record<MissionVariant, string>> = {
    'bodyguard': 'set_out.requests.type.bodyguard',
    'treasure-hunt': 'set_out.requests.type.treasure-hunt',
    'thief': 'set_out.requests.type.thief',
    'monster-house': 'set_out.requests.type.monster-house',
    'impostor': 'set_out.requests.type.impostor',
};

/** A request's one-line title, keyed (`set_out.requests.type.*`). */
export function requestTitle(t: GateTranslate, mission: Mission): string {
    const variant = missionVariantOf(mission);
    if (variant) {
        const client = localizeMissionClient(mission.client, t);
        const target = mission.target ?? '';
        // A treasure hunt's target is its box, every other one's a species.
        const params: Record<string, string> =
            variant === 'treasure-hunt' ? { client, item: itemNameText(target, t) } : { client, target };
        return t(VARIANT_TITLE_KEYS[variant], params);
    }
    switch (mission.type) {
        case 'rescue':
            return t('set_out.requests.type.rescue', { client: localizeMissionClient(mission.client, t), target: mission.target ?? '' });
        case 'defeat-outlaw':
            return t('set_out.requests.type.outlaw', { target: mission.target ?? '' });
        case 'find-item':
            return t('set_out.requests.type.find', { client: localizeMissionClient(mission.client, t), item: itemName(t, mission.target) });
        case 'deliver-item':
            return t('set_out.requests.type.deliver', { client: localizeMissionClient(mission.client, t), item: itemName(t, mission.target) });
        case 'escort':
            return t('set_out.requests.type.escort', { client: localizeMissionClient(mission.client, t) });
        default:
            return mission.client;
    }
}

function requestDetail(t: GateTranslate, mission: Mission): string {
    const def = getDungeonById(mission.dungeonId);
    const floor = def ? missionFloorFor(mission.targetFloor, def.floors) : mission.targetFloor;
    return t('set_out.requests.detail', { floor, stars: mission.difficulty });
}

function row(t: GateTranslate, mission: Mission, state: PlaceRequestState, postingId: string): PlaceRequest {
    const title = requestTitle(t, mission);
    const detail = requestDetail(t, mission);
    const stateText = t(state === 'taken' ? 'set_out.requests.state.taken' : 'set_out.requests.state.board');
    return {
        id: `${state}:${postingId}`,
        title,
        detail,
        state,
        stateText,
        aria: t('set_out.requests.row_aria', { title, detail, state: stateText }),
        boardTab: state === 'taken' ? 'accepted' : 'daily',
    };
}

/** The accepted missions in the save, each with its doc id (the board's Accepted row id). */
export function takenMissions(docs: readonly PlaceMissionDoc[]): { readonly docId: string; readonly mission: Mission }[] {
    return docs
        .filter(doc => doc.status === 'accepted')
        .map(doc => ({ docId: doc.id, mission: doc.missionJson as Mission }));
}

/** Board ids with a live doc (accepted, completed or claimed): those are not "on the board" any more. */
export function spokenForIds(docs: readonly PlaceMissionDoc[]): ReadonlySet<string> {
    return new Set(docs.map(doc => doc.id));
}

/**
 * The rows for one place: taken first (they are yours), then the board's,
 * each list in its own order.
 */
export function placeRequests(
    t: GateTranslate,
    dungeonId: string,
    board: readonly Mission[],
    docs: readonly PlaceMissionDoc[],
): PlaceRequest[] {
    const spoken = spokenForIds(docs);
    const taken = takenMissions(docs).filter(entry => entry.mission.dungeonId === dungeonId);
    const open = board.filter(mission => mission.dungeonId === dungeonId && !spoken.has(mission.id));
    return [
        ...taken.map(entry => row(t, entry.mission, 'taken', entry.docId)),
        ...open.map(mission => row(t, mission, 'board', mission.id)),
    ];
}

/** dungeonId → how many requests concern it: the row chips, the map pins and the "Has requests" filter. */
export function requestCounts(
    board: readonly Mission[],
    docs: readonly PlaceMissionDoc[],
    storyQuests: readonly PlaceStoryQuest[] = [],
): ReadonlyMap<string, PlaceRequestCounts> {
    const spoken = spokenForIds(docs);
    const out = new Map<string, { story: number; board: number; taken: number }>();
    const bump = (id: string, field: keyof PlaceRequestCounts): void => {
        const entry = out.get(id) ?? { story: 0, board: 0, taken: 0 };
        entry[field]++;
        out.set(id, entry);
    };
    for (const quest of storyQuests) bump(quest.mission.dungeonId, 'story');
    for (const { mission } of takenMissions(docs)) bump(mission.dungeonId, 'taken');
    for (const mission of board) if (!spoken.has(mission.id)) bump(mission.dungeonId, 'board');
    return out;
}

function total(entry: PlaceRequestCounts | undefined): number {
    return entry ? entry.story + entry.board + entry.taken : 0;
}

/** The filter's test: the place has a story quest open, a notice on the board or a request taken. */
export function hasNotices(counts: ReadonlyMap<string, PlaceRequestCounts>, dungeonId: string): boolean {
    return total(counts.get(dungeonId)) > 0;
}

/**
 * One map node's requests: the sum over its places the player can enter
 * (a shut place's request is not one they can act on, as the list's filter
 * has it). Null when there are none, so the map draws no pin.
 */
export function regionRequestCounts(
    counts: ReadonlyMap<string, PlaceRequestCounts>,
    dungeonIds: readonly string[],
    isUnlocked: (dungeonId: string) => boolean,
): PlaceRequestCounts | null {
    const sum = { story: 0, board: 0, taken: 0 };
    for (const id of dungeonIds) {
        const entry = counts.get(id);
        if (!entry || !isUnlocked(id)) continue;
        sum.story += entry.story;
        sum.board += entry.board;
        sum.taken += entry.taken;
    }
    return total(sum) > 0 ? sum : null;
}

/**
 * The counts in words, story first ("1 side quest(s), 2 on the board"):
 * a map node's accessible name says what its pins draw. '' for none.
 */
export function requestCountsSpoken(t: GateTranslate, counts: PlaceRequestCounts | null | undefined): string {
    if (!counts) return '';
    const parts: string[] = [];
    if (counts.story > 0) parts.push(t('set_out.row.story', { count: counts.story }));
    if (counts.board > 0) parts.push(t('set_out.row.board', { count: counts.board }));
    if (counts.taken > 0) parts.push(t('set_out.row.taken', { count: counts.taken }));
    return parts.join(', ');
}
