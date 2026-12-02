import {
    WORLD_CAPACITY_DEFAULT,
    WORLD_NAMES_DEFAULT,
    type WorldDirectory,
    type WorldDirectoryEntry,
} from '@singularity/pmd-contracts';
import type { WorldSessionState } from '../../../../multiplayer/services/party-session.service';

/**
 * What the Zosma row says (doc 50 §7.3, §12). Every refusal `worldState()`
 * can hold has its own face, and none of them touches the party section
 * below it: a player can be in both, and a world that is down, closed or
 * full leaves P2P parties exactly as they are.
 */
export type ZosmaRowView =
    /** No world configured (`environment.worldUrl` is ''), or the beta gate is shut for this player. */
    | { kind: 'hidden' }
    /**
     * Not in a world: "In Zosma: 23 of 50" and Join. `population` is null
     * until the directory answers. `stale` (present only when true): the
     * count is the last good directory's, kept through a load that failed
     * (`WorldDirectoryService`), and says it may be out of date.
     */
    | { kind: 'join'; worldId: string | null; name: string; population: number | null; capacity: number; stale?: true }
    | { kind: 'connecting'; name: string }
    /**
     * The relay said it is restarting (a 1012 close, or `bye{restart}`) and
     * the room is retrying every 2 s for up to 2 minutes: "Zosma is
     * restarting…", and Cancel. Past the window it is `unavailable`.
     */
    | { kind: 'restarting'; name: string }
    /** In: the live count is the roster's, not the directory's. */
    | { kind: 'in'; name: string; population: number; capacity: number }
    | { kind: 'sign-in'; name: string }
    /** Full, plus the next world with room, or null when every world is full. */
    | { kind: 'full'; name: string; next: WorldDirectoryEntry | null }
    | { kind: 'unavailable'; name: string }
    | { kind: 'update'; name: string };

export interface ZosmaRowInput {
    /** `environment.worldUrl` is set. */
    configured: boolean;
    signedIn: boolean;
    state: WorldSessionState;
    /** The world `welcome` put us in. */
    worldId: string | null;
    /** How many the roster lists, ourselves included. */
    rosterSize: number;
    /** `GET /worlds`: undefined before it answers, null when it failed. */
    directory: WorldDirectory | null | undefined;
    /** `directory` is kept from before a load that failed (`WorldDirectoryService.stale`). */
    stale?: boolean;
    /** The world id the last Join asked for (`'auto'` for the default). */
    requested: string;
}

/** Zosma: the first of the relay's default names, for the moments before the directory has named anything. */
const DEFAULT_NAME = WORLD_NAMES_DEFAULT[0];

/** The world `hello.world = 'auto'` would land in: the fullest open world that still has room (doc 50 §4). */
export function autoWorld(directory: WorldDirectory): WorldDirectoryEntry | null {
    const withRoom = directory.filter(world => world.open && world.population < world.capacity);
    return withRoom.reduce<WorldDirectoryEntry | null>(
        (best, world) => (best === null || world.population > best.population ? world : best),
        null,
    );
}

/**
 * The row, from everything it depends on. Pure, so every state is one spec
 * line. Its three "unavailable" faces are the ones `worldUnavailableCause`
 * reports and re-checks (`zosma-row-view.spec.ts` holds the two together).
 */
export function zosmaRowView(input: ZosmaRowInput): ZosmaRowView {
    if (!input.configured) return { kind: 'hidden' };
    const directory = input.directory ?? [];
    const nameOf = (id: string | null): string =>
        (id !== null ? directory.find(world => world.id === id)?.name : undefined) ??
        directory[0]?.name ??
        DEFAULT_NAME;
    const requestedId = input.requested === 'auto' ? null : input.requested;
    const state = input.state;
    switch (state.state) {
        case 'in': {
            const entry = directory.find(world => world.id === input.worldId);
            return {
                kind: 'in',
                name: nameOf(input.worldId),
                population: input.rosterSize,
                capacity: entry?.capacity ?? WORLD_CAPACITY_DEFAULT,
            };
        }
        case 'connecting':
            return state.restarting
                ? { kind: 'restarting', name: nameOf(requestedId) }
                : { kind: 'connecting', name: nameOf(requestedId) };
        case 'refused':
            switch (state.reason) {
                // The beta allow-list (api-time's `world_closed`) or
                // `WORLD_OPEN=false`: this player has no world to see.
                case 'closed':
                    return { kind: 'hidden' };
                case 'auth':
                    return { kind: 'sign-in', name: nameOf(requestedId) };
                case 'version':
                    return { kind: 'update', name: nameOf(requestedId) };
                case 'full': {
                    const next = autoWorld(directory.filter(world => world.id !== requestedId));
                    return { kind: 'full', name: nameOf(requestedId), next };
                }
                case 'banned':
                    return { kind: 'unavailable', name: nameOf(requestedId) };
            }
            break;
        case 'lost':
            return { kind: 'unavailable', name: nameOf(requestedId) };
        case 'off':
            break;
    }
    // Off: what a Join would meet.
    if (!input.signedIn) return { kind: 'sign-in', name: nameOf(null) };
    if (input.directory === undefined) {
        return { kind: 'join', worldId: null, name: DEFAULT_NAME, population: null, capacity: WORLD_CAPACITY_DEFAULT };
    }
    if (input.directory === null) return { kind: 'unavailable', name: DEFAULT_NAME };
    if (!directory.some(world => world.open)) return { kind: 'hidden' };
    const pick = autoWorld(directory);
    if (pick === null) return { kind: 'full', name: nameOf(null), next: null };
    return {
        kind: 'join',
        worldId: pick.id,
        name: pick.name,
        population: pick.population,
        capacity: pick.capacity,
        ...(input.stale === true ? { stale: true as const } : {}),
    };
}

/**
 * How a world's head count is colored: muted when nobody is there, the
 * accent while there is room, and "Full" at the cap.
 */
export type WorldCountTone = 'empty' | 'open' | 'full';

export function worldCountTone(population: number, capacity: number): WorldCountTone {
    if (population >= capacity) return 'full';
    return population <= 0 ? 'empty' : 'open';
}

/**
 * Whether anything about Zosma is shown at all: the Tab menu's row and the
 * roster's way in. Only a configured world, and not one the beta gate shut.
 */
export function zosmaShown(configured: boolean, state: WorldSessionState): boolean {
    return configured && !(state.state === 'refused' && state.reason === 'closed');
}
