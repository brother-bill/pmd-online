import {
    WORLD_CAPACITY_DEFAULT,
    WORLD_NAMES_DEFAULT,
    type WorldDirectory,
    type WorldDirectoryEntry,
} from '@singularity/pmd-contracts';
import type { WorldMove, WorldSessionState } from '../../../../multiplayer/services/party-session.service';
import type { PartyWorld } from '../../../../multiplayer/lib/party-world';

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
     * Not in a world: "In Zosma: 23 of 50" and Join. `worldId` is the
     * world to join (`preferredWorld`; before the directory answers, the
     * party's world, or null for auto). `population` is null until the
     * directory answers. `stale` (present only when true): the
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
    /**
     * In: the live count is the roster's, not the directory's. `party`: the
     * party's world when it is another one the directory lists, open, with
     * the move it allows (doc 50 §7a.2, #6464). `move`: how the last
     * `moveWorld` stands, while it is pending or after it was refused.
     */
    | {
          kind: 'in';
          name: string;
          population: number;
          capacity: number;
          party?: PartyWorldOffer;
          move?: ZosmaMoveNote;
      }
    | { kind: 'sign-in'; name: string }
    /** Full, plus the next world with room, or null when every world is full. */
    | { kind: 'full'; name: string; next: WorldDirectoryEntry | null }
    | { kind: 'unavailable'; name: string }
    | { kind: 'update'; name: string };

/**
 * The party's world, seen from another world (doc 50 §7a.2): `move` when it
 * has room ("Your party is in Chertan" and "Move to Chertan"), `full` when it
 * has none ("…, which is full", and no button). A closed party world, or
 * one the directory does not list, offers nothing.
 */
export interface PartyWorldOffer {
    worldId: string;
    name: string;
    state: 'move' | 'full';
}

/** A move's line in the row's live region: under way, refused as full, or failed for any other reason. */
export interface ZosmaMoveNote {
    /** The world the move was to. */
    name: string;
    state: WorldMove['state'];
}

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
    /** `PartySessionService.partyWorld()`: where most of the party is seated, or null. */
    partyWorld: PartyWorld | null;
    /** `PartySessionService.worldMove()`: the last move's outcome, or null. */
    move?: WorldMove | null;
}

/** Zosma: the first of the relay's default names, for the moments before the directory has named anything. */
const DEFAULT_NAME = WORLD_NAMES_DEFAULT[0];

/** `chertan` → `Chertan`: a world's id is its name in lower case (`WorldDirectoryEntrySchema`). */
function nameFromId(id: string): string {
    return id.charAt(0).toUpperCase() + id.slice(1);
}

/** The world `hello.world = 'auto'` would land in: the fullest open world that still has room (doc 50 §4). */
export function autoWorld(directory: WorldDirectory): WorldDirectoryEntry | null {
    const withRoom = directory.filter(world => world.open && world.population < world.capacity);
    return withRoom.reduce<WorldDirectoryEntry | null>(
        (best, world) => (best === null || world.population > best.population ? world : best),
        null,
    );
}

/** A world that would let a player in now: below its cap and not closed (doc 50 §7a.2's "has room"). */
export function worldHasRoom(world: WorldDirectoryEntry): boolean {
    return world.population < world.capacity && !worldClosed(world);
}

/**
 * The world a Join without a choice should land in: the party's world when
 * the directory lists it with room (doc 50 §7a.2, #6464), else `autoWorld`'s
 * fullest. Nothing moves anyone; this is only which entry is recommended.
 */
export function preferredWorld(directory: WorldDirectory, party: PartyWorld | null): WorldDirectoryEntry | null {
    const listed = party ? directory.find(world => world.id === party.worldId) : undefined;
    return listed && worldHasRoom(listed) ? listed : autoWorld(directory);
}

/**
 * The row, from everything it depends on. Pure, so every state is one spec
 * line. Its three "unavailable" faces are the ones `worldUnavailableCause`
 * reports and re-checks (`zosma-row-view.spec.ts` holds the two together).
 */
export function zosmaRowView(input: ZosmaRowInput): ZosmaRowView {
    if (!input.configured) return { kind: 'hidden' };
    const directory = input.directory ?? [];
    // A world the directory does not list (joined by name to follow a
    // friend, §4) is named from its id, which is its name in lower case.
    const nameOf = (id: string | null): string =>
        (id !== null ? (directory.find(world => world.id === id)?.name ?? nameFromId(id)) : undefined) ??
        directory[0]?.name ??
        DEFAULT_NAME;
    const requestedId = input.requested === 'auto' ? null : input.requested;
    const state = input.state;
    switch (state.state) {
        case 'in': {
            const entry = directory.find(world => world.id === input.worldId);
            // While a move is under way the status line says so; the offer
            // comes back if it is refused.
            const party = input.move?.state === 'moving' ? null : partyWorldOffer(input);
            const move = input.move ? { name: nameOf(input.move.to), state: input.move.state } : null;
            return {
                kind: 'in',
                name: nameOf(input.worldId),
                population: input.rosterSize,
                capacity: entry?.capacity ?? WORLD_CAPACITY_DEFAULT,
                ...(party ? { party } : {}),
                ...(move ? { move } : {}),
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
                    const next = preferredWorld(
                        directory.filter(world => world.id !== requestedId),
                        input.partyWorld,
                    );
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
        // No counts yet, so no telling whether the party's world has room:
        // the head's Join asks for it by id all the same, and a full one is
        // refused into the full face, which offers the next.
        const party = input.partyWorld?.worldId ?? null;
        return {
            kind: 'join',
            worldId: party,
            name: party !== null ? nameOf(party) : DEFAULT_NAME,
            population: null,
            capacity: WORLD_CAPACITY_DEFAULT,
        };
    }
    if (input.directory === null) return { kind: 'unavailable', name: DEFAULT_NAME };
    // Every world closed (`WORLD_OPEN=false`): nothing to show. A FULL world
    // is not closed, so every world full is the full face below, not hidden.
    if (directory.every(worldClosed)) return { kind: 'hidden' };
    const pick = preferredWorld(directory, input.partyWorld);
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
 * What the party's world offers from inside another world: nothing when we
 * are not in a world, the party has none, it is ours, or the directory does
 * not list it or lists it closed; else a move when it has room, and only a
 * line when it is full.
 */
function partyWorldOffer(input: ZosmaRowInput): PartyWorldOffer | null {
    const party = input.partyWorld;
    if (!party || input.worldId === null || party.worldId === input.worldId) return null;
    const world = input.directory?.find(entry => entry.id === party.worldId);
    if (!world || worldClosed(world)) return null;
    return { worldId: world.id, name: world.name, state: worldFull(world) ? 'full' : 'move' };
}

/**
 * A world is FULL at its cap, whatever `open` says: the relay reports a full
 * world as `open: false` (`WorldRegistry.directoryWith` in apps/pmd-world
 * sets `open` to "a hello naming it would be let in right now", which a
 * full world fails), so `open` alone cannot tell full from closed.
 */
export function worldFull(world: WorldDirectoryEntry): boolean {
    return world.population >= world.capacity;
}

/** CLOSED: not taking players for a reason other than being full (`WORLD_OPEN=false`). */
export function worldClosed(world: WorldDirectoryEntry): boolean {
    return !world.open && !worldFull(world);
}

/**
 * What one world's entry in the list is: `here` (the world the player is
 * in), `join` (not in a world: Join it), `switch` (in another world: leave
 * it and join this one; the party is untouched, doc 50 §7), `full` (at the
 * cap) or `closed` (the relay is not taking players there). Only `join` and
 * `switch` do anything; the other three are shown, disabled, with their
 * state in words.
 */
export type WorldListState = 'here' | 'join' | 'switch' | 'full' | 'closed';

/** One world in the list: its count as the row draws it, its state, and whether it is the one to pick. */
export interface WorldListEntry {
    id: string;
    name: string;
    population: number;
    capacity: number;
    state: WorldListState;
    /**
     * The world to pick (`preferredWorld`): the party's world when it has
     * room, else the one `autoWorld` would land in; after a refused join, the
     * next one with room by the same rule. At most one entry carries it, and
     * only outside a world.
     */
    recommended: boolean;
    /**
     * Party members seated there (`partyWorld`'s count, ourselves included
     * when we are), said in words beside the count ("Your party: 2"); 0 on
     * every world but the party's.
     */
    party: number;
}

/**
 * Every world the directory lists, in its order, one entry each (owner
 * 2026-12-09). Nothing is dropped: a full world says Full and a closed one
 * Closed, both disabled, where they used to vanish (a full Zosma arrived as
 * `open: false` and was left out as closed, so only Chertan showed). The
 * recommended world is MARKED in the list rather than offered a second time
 * above it, so each world has exactly one Join: the head's own Join is
 * there only while there is no list (`zosma-row.component.ts`).
 *
 * The world the player is in counts its roster, as the head line does, and
 * is added when the directory does not list it (a world joined by name to
 * follow a friend, doc 50 §4).
 *
 * Null before the directory has answered, when it failed, and in every face
 * but join, in and full: connecting, a refusal other than full, sign-in and
 * unavailable have nothing to pick from. One world is a list of one.
 */
export function worldList(input: ZosmaRowInput, view: ZosmaRowView): readonly WorldListEntry[] | null {
    if (view.kind !== 'join' && view.kind !== 'in' && view.kind !== 'full') return null;
    if (!input.directory) return null;
    const inWorld = view.kind === 'in' ? input.worldId : null;
    const recommended = view.kind === 'join' ? view.worldId : view.kind === 'full' ? (view.next?.id ?? null) : null;
    const partyOn = (id: string): number => (input.partyWorld?.worldId === id ? input.partyWorld.members : 0);
    const entries: WorldListEntry[] = input.directory.map(world => {
        const here = inWorld !== null && world.id === inWorld;
        const population = here ? input.rosterSize : world.population;
        const state: WorldListState = here
            ? 'here'
            : population >= world.capacity
              ? 'full'
              : worldClosed(world)
                ? 'closed'
                : inWorld !== null
                  ? 'switch'
                  : 'join';
        return {
            id: world.id,
            name: world.name,
            population,
            capacity: world.capacity,
            state,
            recommended: state === 'join' && world.id === recommended,
            party: partyOn(world.id),
        };
    });
    if (view.kind === 'in' && inWorld !== null && !entries.some(entry => entry.id === inWorld)) {
        entries.push({
            id: inWorld,
            name: view.name,
            population: view.population,
            capacity: view.capacity,
            state: 'here',
            recommended: false,
            party: partyOn(inWorld),
        });
    }
    return entries.length > 0 ? entries : null;
}

/** Where the list's cursor rests: the recommended world, else the one the player is in, else the first. */
export function worldListHome(entries: readonly WorldListEntry[]): number {
    const recommended = entries.findIndex(entry => entry.recommended);
    if (recommended >= 0) return recommended;
    return Math.max(0, entries.findIndex(entry => entry.state === 'here'));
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
