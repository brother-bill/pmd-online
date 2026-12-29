import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, Injector, computed, effect, inject, untracked } from '@angular/core';
import type { Provider } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PLAY_NUMBERS_LIMITS, parsePlayMessage, pmdPlayNumbers, type PlayMessage, type PlayRunEnd } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { PlaytimeService } from '../playtime/playtime.service';
import { activeSaveSlot } from '../save-slots/save-slot-pointer';
import { SceneService } from '../scene/scene.service';
import { RUN_IN_PLAY } from '../sync/run-in-play';
import { PlayDataSharingService } from './play-data-sharing.service';
import { playHit } from './play-hit';
import {
    addVisit,
    isCommonItem,
    readPlayNumbers,
    settlePlayNumbers,
    writePlayNumbers,
    type FinishedVisit,
    type ItemCounts,
    type PlayNumbersState,
    type RunNote,
    type WaitingMessage,
} from './play-numbers-state';
import { RUN_NOTES, type RunBlow, type RunCloseReason, type RunNotes, type RunStart } from './run-notes';

/** Scenes nothing is sent from: a dungeon, and the loading before the title. */
const NOT_IN_TOWN: ReadonlySet<string> = new Set([Scenes.Boot, Scenes.Preloader, Scenes.Dungeon]);

/**
 * How runs and minigame visits end, so a dungeon can be balanced on where
 * players lose: one small message each, sent from town (pmd-contracts'
 * `play-numbers.ts` is the message, `POST /pmd/play-numbers` the route).
 *
 * The dungeon keeps one open note a run on this device (`RunNotes`). The note
 * becomes a message when the run is over, and the messages go out together
 * the next time the player is in town or at the title.
 * A minigame has no note: `MinigameVisitsService` keeps the visit in memory
 * and hands it over once, as it closes (`visited`).
 *
 * - **Never in a turn.** The note is written as the run begins, on each new
 *   floor and as the run closes. A turn changes memory at most: a common
 *   item used is one count.
 * - **Nothing waits for it.** Every call from the game returns at once and
 *   never throws; an error in here loses the number and nothing else.
 * - **A Rest ends nothing.** The note stays open and a resume on this device
 *   picks it up, by its slot, dungeon and seed. After seven days untouched it
 *   is `left`. A run that comes back with no open note (a rescue brought it
 *   back, it was `left`, it began on another device) is counted `again`.
 * - **A loss is counted at once**, an SOS or not. A run revived before anybody
 *   left the dungeon is not over: nothing was sent yet, and its note reopens.
 * - **A run belongs to whoever was signed in when it began.** The note keeps
 *   the account on the device, never in the message. It goes only while that
 *   account is signed in, and is deleted when another one is. A guest's goes
 *   in a request of its own, whoever is signed in.
 * - **No retry loop.** What could not be sent stays for the next visit to
 *   town, the next start of the game, or the browser coming back online.
 * - **Off means off** (`PlayDataSharingService`), and a build with no server
 *   notes and sends nothing.
 */
@Injectable({ providedIn: 'root' })
export class PlayNumbersService implements RunNotes {
    private readonly document = inject(DOCUMENT);
    private readonly http = inject(HttpClient);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);
    private readonly auth = inject(PmdAuthService);
    private readonly scenes = inject(SceneService);
    private readonly playtime = inject(PlaytimeService);
    private readonly crashReports = inject(CrashReportService);
    private readonly run = inject(RUN_IN_PLAY);
    private readonly online = inject(ONLINE_FEATURES);
    private readonly sharing = inject(PlayDataSharingService).sharing;

    private started = false;
    /** The note of the run being played here, or of the one that just closed. */
    private current: RunNote | null = null;
    private currentRunId: string | null = null;
    private leaving = false;
    private felled: RunBlow | null = null;
    /** `PlaytimeService.sessionSeconds` when the note's `sec` was last brought up to date, and when that was. */
    private countedTo = 0;
    private countedAt = 0;

    private sending = false;
    private sendAgain = false;
    private request: AbortController | null = null;
    /** Messages the server is done with, should the storage keep them all the same. */
    private readonly forgotten = new Set<string>();

    /** Called once by the app at boot. */
    start(): void {
        if (this.started || !this.online) return;
        this.started = true;
        const sceneKey = computed(() => this.scenes.currentScene()?.scene?.key);
        effect(() => {
            sceneKey();
            untracked(() => this.send());
        }, { injector: this.injector });
        effect(() => {
            if (this.sharing()) return;
            this.current = null;
            this.request?.abort();
        }, { injector: this.injector });
        this.auth.sessionStarted$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.send());
        const onOnline = () => this.send();
        const view = this.document.defaultView;
        view?.addEventListener('online', onOnline);
        this.destroyRef.onDestroy(() => {
            view?.removeEventListener('online', onOnline);
            this.request?.abort();
        });
    }

    begin(start: RunStart): void {
        this.quietly(() => {
            if (!this.on()) return;
            // The same floor built again (a leader switch, Try again).
            if (this.currentRunId === start.runId && this.current?.end === null) return;
            const now = Date.now();
            const state = settlePlayNumbers(readPlayNumbers(), now);
            const slot = activeSaveSlot();
            const parked = start.resumed
                ? state.open.filter(note => note.slot === slot && note.dungeon === start.dungeon && note.seed === start.seed).at(-1)
                : undefined;
            const note: RunNote = parked ?? {
                id: crypto.randomUUID(),
                slot,
                dungeon: start.dungeon,
                seed: start.seed,
                account: this.auth.accountId(),
                mode: start.mode,
                team: start.team,
                level: start.level,
                first: start.first,
                again: start.resumed,
                carried: commonItems(start.bag),
                used: {},
                floor: start.floor,
                boss: start.boss,
                players: start.players,
                sec: 0,
                requestDone: false,
                at: now,
                end: null,
                hit: null,
            };
            this.place(note, start.floor, start.boss, start.players);
            this.current = note;
            this.currentRunId = start.runId;
            this.leaving = false;
            this.felled = null;
            this.countFromHere();
            if (!parked) state.open.push(note);
            note.at = now;
            writePlayNumbers(state);
        });
    }

    floorReached(floor: number, boss: boolean, players: number): void {
        this.quietly(() => {
            const note = this.current;
            if (!note || note.end !== null) return;
            this.place(note, floor, boss, players);
            this.keep(note);
        });
    }

    requestFinished(): void {
        if (this.current?.end === null) this.current.requestDone = true;
    }

    walkedOut(): void {
        this.leaving = true;
    }

    itemUsed(itemKey: string): void {
        this.countUse(itemKey, 1);
    }

    itemReturned(itemKey: string): void {
        this.countUse(itemKey, -1);
    }

    felledBy(blow: RunBlow | null): void {
        this.felled = blow;
    }

    closed(reason: RunCloseReason, floor: number, blow?: RunBlow | null): void {
        this.quietly(() => {
            const note = this.current;
            const leaving = this.leaving;
            const felled = blow ?? this.felled;
            this.leaving = false;
            this.felled = null;
            if (!note || note.end !== null) return;
            this.place(note, floor, note.boss && note.floor === floor, note.players);
            note.end = leaving ? 'gave-up' : endOf(reason, note.requestDone);
            note.hit = note.end === 'lost' && felled ? playHit(felled) : null;
            this.keep(note);
            // Not over: whoever picks it up begins again from the note.
            if (note.end === null) this.current = null;
        });
    }

    reopened(): void {
        this.quietly(() => {
            const note = this.current;
            if (!note || note.end === null) return;
            note.end = null;
            note.hit = null;
            this.countFromHere();
            this.keep(note);
        });
    }

    endedFromTown(dungeon: string, seed: number): void {
        this.quietly(() => {
            if (!this.on()) return;
            const state = readPlayNumbers();
            const slot = activeSaveSlot();
            const notes = state.open.filter(note => note.end === null && note.slot === slot && note.dungeon === dungeon && note.seed === seed);
            if (notes.length === 0) return;
            for (const note of notes) {
                note.end = 'gave-up';
                note.at = Date.now();
            }
            writePlayNumbers(state);
            this.send();
        });
    }

    /** Whether anything is noted now: a build with a server, and the player's switch on. */
    noting(): boolean {
        return this.on();
    }

    /** A minigame visit is over. */
    visited(visit: FinishedVisit): void {
        this.quietly(() => {
            if (!this.on()) return;
            const state = readPlayNumbers();
            addVisit(state, visit, Date.now());
            writePlayNumbers(state);
            this.send();
        });
    }

    private countUse(itemKey: string, by: 1 | -1): void {
        const note = this.current;
        if (note?.end !== null || !isCommonItem(itemKey)) return;
        note.used[itemKey] = Math.max(0, (note.used[itemKey] ?? 0) + by);
    }

    private on(): boolean {
        return this.online && untracked(this.sharing);
    }

    private countFromHere(): void {
        this.countedTo = untracked(this.playtime.sessionSeconds);
        this.countedAt = performance.now();
    }

    private place(note: RunNote, floor: number, boss: boolean, players: number): void {
        note.floor = floor;
        note.boss = boss;
        // The most there were: a party whose others left before the end was still one.
        note.players = Math.max(note.players, players);
    }

    /** Write the run's note as it stands now. A note deleted meanwhile (switched off, another account) stays deleted. */
    private keep(note: RunNote): void {
        const state = readPlayNumbers();
        const at = state.open.findIndex(({ id }) => id === note.id);
        if (!this.on() || at < 0) {
            this.current = null;
            return;
        }
        // The first input of a run is credited with the time since the last one in town: no more than has passed here.
        const played = untracked(this.playtime.sessionSeconds) - this.countedTo;
        note.sec += Math.max(0, Math.min(played, Math.round((performance.now() - this.countedAt) / 1000)));
        this.countFromHere();
        note.at = Date.now();
        state.open[at] = note;
        writePlayNumbers(state);
    }

    private quietly(work: () => void): void {
        try {
            untracked(work);
        } catch (error) {
            this.crashReports.reportRejection('play-numbers')(error);
        }
    }

    private inTown(): boolean {
        const key = this.scenes.getCurrentScene()?.scene?.key;
        return !!key && !NOT_IN_TOWN.has(key) && !this.run.inPlay();
    }

    /** Send what waits, if this is the place for it. Never awaited by anybody. */
    private send(): void {
        if (this.sending) {
            this.sendAgain = true;
            return;
        }
        this.sending = true;
        void this.sendWaiting()
            .catch(this.crashReports.reportRejection('play-numbers/send'))
            .finally(() => {
                this.sending = false;
                if (!this.sendAgain) return;
                this.sendAgain = false;
                this.send();
            });
    }

    private async sendWaiting(): Promise<void> {
        if (!this.on() || !this.inTown()) return;
        const account = this.signedInAs();
        const stored = readPlayNumbers();
        if (stored.open.length === 0 && stored.waiting.length === 0) return;
        writePlayNumbers(withoutOthers(settlePlayNumbers(stored, Date.now()), account));
        await this.sendAll(null);
        if (account !== null) await this.sendAll(account);
    }

    /** The account the server named, not the remembered one: only a live session can send its runs. */
    private signedInAs(): number | null {
        return untracked(() => (this.auth.status() === 'signed-in' ? (this.auth.user()?.id ?? null) : null));
    }

    /** One owner's messages, oldest first, until they are gone or one request fails. */
    private async sendAll(account: number | null): Promise<void> {
        while (this.on() && this.inTown() && (account === null || this.signedInAs() === account)) {
            const batch = readPlayNumbers().waiting
                .filter(entry => entry.account === account && !this.forgotten.has(entry.message.id))
                .slice(0, PLAY_NUMBERS_LIMITS.maxMessages);
            if (batch.length === 0) return;
            const messages = batch.map(entry => asSent(entry, Date.now())).filter(message => message !== null);
            if (messages.length > 0 && !(await this.post(messages, account))) return;
            this.forget(batch);
        }
    }

    /** True when the server is done with them: 204, or a 400 the same request would get again. */
    private async post(messages: readonly PlayMessage[], account: number | null): Promise<boolean> {
        const request = this.request = new AbortController();
        const answer = await pmdRoute(pmdPlayNumbers.pmdSendPlayNumbers, { body: { messages: messages.map(message => ({ ...message })) } }, {
            http: this.http,
            timeoutMs: BALANCE.presence.requestTimeoutMs,
            signal: request.signal,
            ...(account === null ? {} : { session: this.auth }),
        });
        if (this.request === request) this.request = null;
        return answer.ok || answer.status === 400;
    }

    private forget(batch: readonly WaitingMessage[]): void {
        for (const { message } of batch) this.forgotten.add(message.id);
        const state = readPlayNumbers();
        if (state.waiting.length === 0) return;
        writePlayNumbers({ ...state, waiting: state.waiting.filter(({ message }) => !this.forgotten.has(message.id)) });
    }
}

function commonItems(bag: RunStart['bag']): ItemCounts {
    const counts: ItemCounts = {};
    for (const { itemKey, count } of bag) {
        if (isCommonItem(itemKey)) counts[itemKey] = (counts[itemKey] ?? 0) + count;
    }
    return counts;
}

function endOf(reason: RunCloseReason, requestDone: boolean): PlayRunEnd | null {
    switch (reason) {
        case 'clear':
            return 'cleared';
        case 'defeat':
            return 'lost';
        case 'escape':
            return requestDone ? 'done' : 'gave-up';
        case null:
            return null;
    }
}

/** Another account's are deleted. A guest's stay, and so does everybody's while nobody is signed in. */
function withoutOthers(state: PlayNumbersState, account: number | null): PlayNumbersState {
    if (account === null) return state;
    const kept = (entry: { account: number | null }) => entry.account === null || entry.account === account;
    return { ...state, open: state.open.filter(kept), waiting: state.waiting.filter(kept) };
}

/** The message with its age, or null for one the server could not read. */
function asSent({ message, endedAt }: WaitingMessage, now: number): PlayMessage | null {
    return parsePlayMessage({ ...message, ago: Math.max(0, Math.floor((now - endedAt) / 1000)) });
}

/** The dungeon and the town note their runs here (`RUN_NOTES`). Provided once, in `app.config.ts`. */
export function provideRunNotes(): Provider {
    return { provide: RUN_NOTES, useExisting: PlayNumbersService };
}
