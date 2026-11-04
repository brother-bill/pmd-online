import type { Mission } from '@singularity/pmd-contracts';
import { getDungeonById, missionFloorFor } from '../../../../config/dungeon-registry';
import { getItemDef } from '../../../../config/item-registry';
import type { GateTranslate } from '../../dungeon-select-dialog/gate-rows';

/**
 * Requests for this place (doc 69 §4 [P] 5, ticket G4): the board's notices
 * and the missions already taken whose `dungeonId` is the selected place, one
 * row each with its state in words. Pure; the dialog feeds it the day's
 * seeded board (`generateDailyBoard` on the server game day, the board's own
 * offline fallback) and the save's mission docs.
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
    /** Untaken notices on today's board. */
    readonly board: number;
    /** Missions taken and not yet handed in. */
    readonly taken: number;
}

function itemName(id: string | undefined): string {
    return (id && getItemDef(id)?.name) || id || '';
}

/** A request's one-line title, keyed (`set_out.requests.type.*`). */
export function requestTitle(t: GateTranslate, mission: Mission): string {
    switch (mission.type) {
        case 'rescue':
            return t('set_out.requests.type.rescue', { client: mission.client, target: mission.target ?? '' });
        case 'defeat-outlaw':
            return t('set_out.requests.type.outlaw', { target: mission.target ?? '' });
        case 'find-item':
            return t('set_out.requests.type.find', { client: mission.client, item: itemName(mission.target) });
        case 'deliver-item':
            return t('set_out.requests.type.deliver', { client: mission.client, item: itemName(mission.target) });
        case 'escort':
            return t('set_out.requests.type.escort', { client: mission.client });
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

/** dungeonId → how many requests concern it: the row chips and the "with notices" filter. */
export function requestCounts(
    board: readonly Mission[],
    docs: readonly PlaceMissionDoc[],
): ReadonlyMap<string, PlaceRequestCounts> {
    const spoken = spokenForIds(docs);
    const out = new Map<string, { board: number; taken: number }>();
    const bump = (id: string, field: 'board' | 'taken'): void => {
        const entry = out.get(id) ?? { board: 0, taken: 0 };
        entry[field]++;
        out.set(id, entry);
    };
    for (const { mission } of takenMissions(docs)) bump(mission.dungeonId, 'taken');
    for (const mission of board) if (!spoken.has(mission.id)) bump(mission.dungeonId, 'board');
    return out;
}

/** The filter's test: the place has a notice on the board or a request taken. */
export function hasNotices(counts: ReadonlyMap<string, PlaceRequestCounts>, dungeonId: string): boolean {
    const entry = counts.get(dungeonId);
    return !!entry && entry.board + entry.taken > 0;
}
