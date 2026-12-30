import {
    PLAY_ITEMS,
    PLAY_NUMBERS_LIMITS,
    PLAY_RUN_ENDS,
    PLAY_RUN_MODES,
    gameDayKey,
    type PlayMinigame,
    type PlayMinigameEnd,
    type PlayMinigameMessage,
    type PlayRunEnd,
    type PlayRunMessage,
    type PlayRunMode,
} from '@singularity/pmd-contracts';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * What the player numbers keep on this device, under one localStorage key of
 * their own: the open note of each run, and the messages that wait to be
 * sent. Never in the save, the cloud copy or the save database, so it can
 * neither make a save larger nor break one. A storage that is full or
 * blocked loses the number and nothing else.
 */
export const PLAY_NUMBERS_KEY = 'pmd.playNumbers.v1';

const L = PLAY_NUMBERS_LIMITS;

/** A run left alone this long has ended, and a message that waited this long is dropped. */
export const PLAY_NUMBERS_KEEP_MS = L.maxAgeSeconds * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Counts of the common items (`PLAY_ITEMS`), by item id. No other item is in one. */
export type ItemCounts = Record<string, number>;

const COMMON_ITEMS: ReadonlySet<string> = new Set(PLAY_ITEMS);

export const isCommonItem = (itemKey: string): boolean => COMMON_ITEMS.has(itemKey);

/** One run on this device, from its first floor until it is over. */
export interface RunNote {
    /** The message's id once the run is over. */
    readonly id: string;
    /** The save slot it is played in, its dungeon and its seed: what a resume finds it by. */
    readonly slot: number;
    readonly dungeon: string;
    readonly seed: number;
    /** The account signed in when it began, null for a guest. Never sent. */
    readonly account: number | null;
    readonly mode: PlayRunMode;
    readonly team: number;
    readonly level: number;
    readonly first: boolean;
    /** It was counted once already. */
    readonly again: boolean;
    /** Common items in the bag as it began. */
    readonly carried: ItemCounts;
    /** Common items the bag gave up to be used. Counted in memory; written when the note is. */
    readonly used: ItemCounts;
    floor: number;
    boss: boolean;
    players: number;
    /** Seconds played. */
    sec: number;
    /** A request or a rescue was finished on it. */
    requestDone: boolean;
    /** When it was last written (ms). */
    at: number;
    /** How it ended, null while it goes on or waits to be picked up. */
    end: PlayRunEnd | null;
    /** What dealt the last hit of a lost run (`playHit`). */
    hit: string[] | null;
}

/** A finished run or minigame visit waiting to be sent. `ago` is worked out as it goes. */
export interface WaitingMessage {
    readonly account: number | null;
    readonly endedAt: number;
    readonly message: Omit<PlayRunMessage, 'ago'> | Omit<PlayMinigameMessage, 'ago'>;
}

/** One visit to a minigame, over (`MinigameVisits`). */
export interface FinishedVisit {
    readonly game: PlayMinigame;
    readonly end: PlayMinigameEnd;
    /** Rounds played to their end. */
    readonly rounds: number;
    /** The most players there were in a round, this one included. */
    readonly players: number;
    /** Seconds played. */
    readonly sec: number;
    /** The account signed in when it began, null for a guest. Never sent. */
    readonly account: number | null;
}

export interface PlayNumbersState {
    open: RunNote[];
    waiting: WaitingMessage[];
    /** Runs and visits this device finished, by game day and then by mode and dungeon, or minigame: the message's `nth`. */
    counts: Record<string, Record<string, number>>;
}

const emptyState = (): PlayNumbersState => ({ open: [], waiting: [], counts: {} });

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isAccount = (value: unknown): value is number | null => value === null || Number.isSafeInteger(value);

function parseItems(value: unknown): ItemCounts {
    if (!isRecord(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, number] => isCommonItem(entry[0]) && isCount(entry[1])));
}

/** A hit of another shape is left out: it would cost the run its whole message. */
function parseHit(value: unknown): string[] | null {
    if (!Array.isArray(value) || value.length < 1 || value.length > 2) return null;
    return value.every((name): name is string => typeof name === 'string') ? value : null;
}

function parseNote(value: unknown): RunNote | null {
    if (!isRecord(value)) return null;
    const { id, slot, dungeon, seed, account, mode, team, level, first, again, floor, boss, players, sec, requestDone, at, end } = value;
    if (typeof id !== 'string' || typeof dungeon !== 'string' || !isAccount(account)) return null;
    if (!(PLAY_RUN_MODES as readonly unknown[]).includes(mode)) return null;
    if (end !== null && !(PLAY_RUN_ENDS as readonly unknown[]).includes(end)) return null;
    if (typeof seed !== 'number') return null;
    if (![slot, team, level, floor, players, sec, at].every(isCount)) return null;
    return {
        id, dungeon, seed, account,
        slot: slot as number,
        mode: mode as PlayRunMode,
        team: team as number,
        level: level as number,
        first: first === true,
        again: again === true,
        // A note from before these were kept has neither.
        carried: parseItems(value['carried']),
        used: parseItems(value['used']),
        floor: floor as number,
        boss: boss === true,
        players: players as number,
        sec: sec as number,
        requestDone: requestDone === true,
        at: at as number,
        end: end as PlayRunEnd | null,
        hit: parseHit(value['hit']),
    };
}

/** The message itself is checked as it is sent (`parsePlayMessage`). */
function parseWaiting(value: unknown): WaitingMessage | null {
    if (!isRecord(value) || !isAccount(value['account']) || !isCount(value['endedAt'])) return null;
    const message = value['message'];
    if (!isRecord(message) || typeof message['id'] !== 'string') return null;
    return { account: value['account'], endedAt: value['endedAt'], message: message as unknown as WaitingMessage['message'] };
}

function parseCounts(value: unknown): PlayNumbersState['counts'] {
    const counts: PlayNumbersState['counts'] = {};
    if (!isRecord(value)) return counts;
    for (const [day, runs] of Object.entries(value)) {
        if (isRecord(runs)) counts[day] = Object.fromEntries(Object.entries(runs).filter((entry): entry is [string, number] => isCount(entry[1])));
    }
    return counts;
}

function readable<T>(value: unknown, parse: (item: unknown) => T | null): T[] {
    return Array.isArray(value) ? value.map(parse).filter((item): item is T => item !== null) : [];
}

/** What is stored, item by item: one that cannot be read is left out. */
export function readPlayNumbers(): PlayNumbersState {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(PLAY_NUMBERS_KEY) ?? 'null');
        if (!isRecord(parsed)) return emptyState();
        return {
            open: readable(parsed['open'], parseNote),
            waiting: readable(parsed['waiting'], parseWaiting),
            counts: parseCounts(parsed['counts']),
        };
    } catch {
        return emptyState();
    }
}

export function writePlayNumbers(state: PlayNumbersState): void {
    try {
        localStorage.setItem(PLAY_NUMBERS_KEY, JSON.stringify(state));
    } catch {
        /* full or blocked: this number is lost, and nothing else */
    }
}

export function clearPlayNumbers(): void {
    try {
        localStorage.removeItem(PLAY_NUMBERS_KEY);
    } catch {
        /* storage refused: there is nothing of ours in it either */
    }
}

const within = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, Math.round(value)));

/** Carried in and used, of each common item that was either. */
function itemsOf({ carried, used }: RunNote): PlayRunMessage['items'] {
    const count = (counts: ItemCounts, item: string) => within(counts[item] ?? 0, 0, L.maxItemCount);
    const items = PLAY_ITEMS
        .map((item): [string, [number, number]] => [item, [count(carried, item), count(used, item)]])
        .filter(([, [brought, spent]]) => brought > 0 || spent > 0);
    return items.length > 0 ? Object.fromEntries(items) : undefined;
}

/** Which one this is here today, counted into `counts` by the game day it ended on. */
function countOne(counts: PlayNumbersState['counts'], endedAt: number, key: string): number {
    const day = (counts[gameDayKey(new Date(endedAt))] ??= {});
    return (day[key] = (day[key] ?? 0) + 1);
}

/** Put a visit that ended now among the messages that wait. */
export function addVisit(state: PlayNumbersState, visit: FinishedVisit, now: number): void {
    const nth = countOne(state.counts, now, `minigame:${visit.game}`);
    state.waiting.push({
        account: visit.account,
        endedAt: now,
        message: {
            id: crypto.randomUUID(),
            game: visit.game,
            end: visit.end,
            rounds: within(visit.rounds, 0, L.maxRounds),
            players: within(visit.players, 1, L.maxPlayers),
            sec: within(visit.sec, 0, L.maxSeconds),
            nth: within(nth, 1, L.maxRounds),
            ...(visit.account === null ? { guest: true as const } : {}),
        },
    });
    state.waiting = state.waiting.slice(-L.maxWaiting);
}

function messageOf(note: RunNote, end: PlayRunEnd, nth: number): WaitingMessage['message'] {
    const items = itemsOf(note);
    return {
        id: note.id,
        mode: note.mode,
        dungeon: note.dungeon,
        end,
        floor: within(note.floor, 1, L.maxFloor),
        boss: note.boss,
        players: within(note.players, 1, L.maxPlayers),
        team: within(note.team, 1, L.maxTeam),
        level: within(note.level, 1, L.maxLevel),
        sec: within(note.sec, 0, L.maxSeconds),
        nth: within(nth, 1, L.maxRounds),
        ...(note.first ? { first: true as const } : {}),
        ...(note.again ? { again: true as const } : {}),
        ...(note.account === null ? { guest: true as const } : {}),
        ...(end === 'lost' && note.hit ? { hit: note.hit } : {}),
        ...(items ? { items } : {}),
    };
}

/**
 * Turn every note that is over into a message, and drop what waited too long.
 *
 * A note nobody picked up for seven days is `left`, and that is when it
 * ended: seven days after it was last written. `live` is the note of the run
 * being played, which is never old.
 */
export function settlePlayNumbers(state: PlayNumbersState, now: number, live: string | null = null): PlayNumbersState {
    const over: { note: RunNote; end: PlayRunEnd; endedAt: number }[] = [];
    const open: RunNote[] = [];
    for (const note of state.open) {
        if (note.end !== null) over.push({ note, end: note.end, endedAt: note.at });
        else if (note.id !== live && now - note.at >= PLAY_NUMBERS_KEEP_MS) over.push({ note, end: 'left', endedAt: note.at + PLAY_NUMBERS_KEEP_MS });
        else open.push(note);
    }
    const oldestDay = gameDayKey(new Date(now - PLAY_NUMBERS_KEEP_MS - DAY_MS));
    const counts = Object.fromEntries(Object.entries(state.counts).filter(([day]) => day >= oldestDay));
    const waiting = [...state.waiting];
    for (const { note, end, endedAt } of over.sort((a, b) => a.endedAt - b.endedAt)) {
        const nth = countOne(counts, endedAt, `${note.mode}:${note.dungeon}`);
        waiting.push({ account: note.account, endedAt, message: messageOf(note, end, nth) });
    }
    return {
        open: open.sort((a, b) => a.at - b.at).slice(-L.maxWaiting),
        waiting: waiting
            .filter(({ endedAt }) => now - endedAt <= PLAY_NUMBERS_KEEP_MS)
            .sort((a, b) => a.endedAt - b.endedAt)
            .slice(-L.maxWaiting),
        counts,
    };
}
