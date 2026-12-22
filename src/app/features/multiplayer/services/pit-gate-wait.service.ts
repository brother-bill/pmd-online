import { DestroyRef, Injectable, effect, inject, signal, untracked } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { logLine, type LogLine } from '../../../shared/lib/log-line/log-line';
import type { TurnMessage } from '../../../shared/types/turn-message';
import { MoveWaitClock } from '../lib/move-wait-clock';
import { ownNoteLine, partyNoteLine, partyWaitLine } from '../lib/party-wait-lines';
import { NOTE_AWAY, NOTE_WAITING, type MoveWaitNote } from '../lib/protocol';
import { MoveWaitNoticeService } from './move-wait-notice.service';
import { PartySessionService, type PeerPresence } from './party-session.service';

/** What `PeerPresence.md` says of a player at the Pit's gate. */
const IDLE = 0;
const CHOOSING = 1;
const SETTING_OUT = 2;
/** `mn` starts again after this many: only a change of it is news. */
const MAX_NOTES = 9_999;

/**
 * The party's wait at the Pit's gate (doc 97 §5.4): nobody sets out for the
 * Pit while a teammate has the move picker open.
 *
 * There is no floor to agree on yet, so the flag rides presence (`md`), and
 * both halves of it: "I am choosing" from the picker, and "I set out and am
 * waiting" from whoever pressed Enter. The second is how the player being
 * waited on hears of it. Each client writes the lines for itself; `lines` is
 * what the town's chat shows beside what players say, never sent and gone
 * with the party.
 *
 * The wait goes as it does on a floor (`MoveWaitClock`): the choosing player's
 * client tells the party every 30 seconds how it stands, on presence too
 * (`mn`, the note's number, and `ml`), and closes the picker on a player who
 * has been away for two minutes. Nothing they had not saved is saved.
 *
 * A teammate counts while the party has their presence, so one who drops
 * stops being waited for. The player setting out can always change their
 * mind: `cancel`, which opening the gate again and leaving the square call.
 */
@Injectable({ providedIn: 'root' })
export class PitGateWaitService {
    private readonly session = inject(PartySessionService);

    private readonly _lines = signal<readonly TurnMessage[]>([]);
    /** The wait's own lines in the town's chat, oldest first. */
    readonly lines = this._lines.asReadonly();

    private readonly notice = inject(MoveWaitNoticeService);
    private readonly input = inject(InputDeviceService);

    /** Pickers open on this screen, by how to close each. */
    private readonly pickers = new Set<() => void>();
    /** Everybody this wait has named, and the last note read from each. */
    private readonly named = new Map<string, number>();
    private waiting = false;
    /** The lines that said a choice closed by itself, for the run that starts at once (`takeClosed`). */
    private closed: LogLine[] = [];
    private readonly clock = new MoveWaitClock(() => this.input.idleMs());
    private poll: ReturnType<typeof setInterval> | undefined;
    private notes = 0;
    private setOut: { ready: Promise<boolean>; answer: (go: boolean) => void } | null = null;

    constructor() {
        effect(() => {
            this.session.peers();
            this.session.isActive();
            untracked(() => this.review());
        });
        inject(DestroyRef).onDestroy(() => {
            this.cancel();
            this.standDown();
        });
    }

    /** The move picker opened here; `close` takes it away. Call what this returns when it closes. */
    choosing(close: () => void): () => void {
        const picker = () => close();
        this.pickers.add(picker);
        this.tell();
        return () => {
            if (this.pickers.delete(picker)) this.tell();
        };
    }

    /** What the last wait closed by itself, once: the town's chat is gone when its run begins. */
    takeClosed(): LogLine[] {
        return this.closed.splice(0);
    }

    /**
     * Ready to set out for the Pit: resolves true once no teammate has the
     * picker open (at once when none has), false when `cancel` came first.
     */
    async whenReady(): Promise<boolean> {
        if (!this.session.isActive() || this.choosers().length === 0) return true;
        if (!this.setOut) {
            let answer!: (go: boolean) => void;
            const ready = new Promise<boolean>(resolve => (answer = resolve));
            this.setOut = { ready, answer };
            this.tell();
        }
        return this.setOut.ready;
    }

    /** Whoever set out changed their mind, or left the square. */
    cancel(): void {
        this.finish(false);
    }

    private choosers(): PeerPresence[] {
        return this.session.peers().filter(peer => peer.md === CHOOSING);
    }

    private finish(go: boolean): void {
        const setOut = this.setOut;
        if (!setOut) return;
        this.setOut = null;
        this.tell();
        setOut.answer(go);
    }

    /** Our half of the flag, then whatever it changes here. */
    private tell(): void {
        this.session.updateLocalStatus({ md: this.pickers.size > 0 ? CHOOSING : this.setOut ? SETTING_OUT : IDLE });
        this.review();
    }

    private review(): void {
        if (!this.session.isActive()) {
            this.standDown();
            this.named.clear();
            this.waiting = false;
            if (this._lines().length > 0) this._lines.set([]);
            this.finish(true);
            return;
        }
        // Before anything else: a picker that closed by itself says so as it goes.
        for (const { peerId, name, mn = 0, ml = NOTE_WAITING } of this.session.peers()) {
            const read = this.named.get(peerId);
            if (read === undefined || read === mn) continue;
            this.named.set(peerId, mn);
            if (this.waiting || ml === NOTE_AWAY) this.say(partyNoteLine(ml, this.nameOf({ name })), ml);
        }

        const waiting = this.setOut !== null || this.session.peers().some(peer => peer.md === SETTING_OUT);
        if (waiting && !this.waiting) {
            this.named.clear();
            this.closed = [];
        }
        this.waiting = waiting;
        if (!waiting) {
            this.standDown();
            return;
        }
        if (this.pickers.size > 0) this.watchSelf();
        else this.standDown();
        const choosers = this.choosers();
        const news = choosers.filter(peer => !this.named.has(peer.peerId));
        for (const { peerId, mn = 0 } of news) this.named.set(peerId, mn);
        const [first, ...rest] = news.map(peer => this.nameOf(peer));
        if (first !== undefined) this.say(partyWaitLine([first, ...rest]));
        if (choosers.length === 0) this.finish(true);
    }

    /** The party waits for us: tell it how that stands, and close the picker if nobody is here. */
    private watchSelf(): void {
        const now = Date.now();
        if (this.poll === undefined) {
            this.clock.start(now);
            this.poll = setInterval(() => this.review(), BALANCE.partyLeave.decisionSettleMs);
            this.sayOwn(NOTE_WAITING);
        }
        const note = this.clock.tick(now);
        if (note === null) return;
        this.sayOwn(note);
        this.notes = (this.notes % MAX_NOTES) + 1;
        this.session.updateLocalStatus({ mn: this.notes, ml: note });
        if (note === NOTE_AWAY) for (const close of [...this.pickers]) close();
    }

    /** Nobody waits for us. */
    private standDown(): void {
        clearInterval(this.poll);
        this.poll = undefined;
        this.clock.stop();
        this.notice.show(null);
    }

    private sayOwn(note: MoveWaitNote): void {
        const line = ownNoteLine(note);
        this.notice.show(line);
        this.say(line, note);
    }

    private say(line: LogLine, note: MoveWaitNote = NOTE_WAITING): void {
        if (note === NOTE_AWAY) this.closed.push(line);
        this._lines.update(lines => [...lines, { ...line, turn: 0 }].slice(-BALANCE.chatLogCap));
    }

    private nameOf({ name }: { name: string }): string | LogLine {
        return name || logLine('dungeon.log.party.a-teammate');
    }
}
