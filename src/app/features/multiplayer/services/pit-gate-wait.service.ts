import { DestroyRef, Injectable, effect, inject, signal, untracked } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { logLine } from '../../../shared/lib/log-line/log-line';
import type { TurnMessage } from '../../../shared/types/turn-message';
import { partyWaitLines } from '../lib/party-wait-lines';
import { PartySessionService } from './party-session.service';

/** What `PeerPresence.md` says of a player at the Pit's gate. */
const IDLE = 0;
const CHOOSING = 1;
const SETTING_OUT = 2;

/**
 * The party's wait at the Pit's gate (doc 97 §5.4): nobody sets out for the
 * Pit while a teammate has the move picker open.
 *
 * There is no floor to agree on yet, so the flag rides presence (`md`), and
 * both halves of it: "I am choosing" from the picker, and "I set out and am
 * waiting" from whoever pressed Enter. The second is how the player being
 * waited on hears of it. Each client writes the lines for itself
 * (`partyWaitLines`), once per player and wait; `lines` is what the town's
 * chat shows beside what players say, never sent and gone with the party.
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

    /** Pickers open on this screen. */
    private pickers = 0;
    private readonly named = new Set<string>();
    private setOut: { ready: Promise<boolean>; answer: (go: boolean) => void } | null = null;

    constructor() {
        effect(() => {
            this.session.peers();
            this.session.isActive();
            untracked(() => this.review());
        });
        inject(DestroyRef).onDestroy(() => this.cancel());
    }

    /** The move picker opened here. Call what it returns when it closes. */
    choosing(): () => void {
        this.pickers++;
        this.tell();
        let open = true;
        return () => {
            if (!open) return;
            open = false;
            this.pickers--;
            this.tell();
        };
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

    private choosers(): { peerId: string; name: string }[] {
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
        this.session.updateLocalStatus({ md: this.pickers > 0 ? CHOOSING : this.setOut ? SETTING_OUT : IDLE });
        this.review();
    }

    private review(): void {
        if (!this.session.isActive()) {
            this.named.clear();
            if (this._lines().length > 0) this._lines.set([]);
            this.finish(true);
            return;
        }
        const waiting = this.setOut !== null || this.session.peers().some(peer => peer.md === SETTING_OUT);
        if (!waiting) {
            this.named.clear();
            return;
        }
        const choosers = this.choosers();
        const news = choosers.filter(peer => !this.named.has(peer.peerId));
        const self = this.session.selfId;
        const own = this.pickers > 0 && !this.named.has(self);
        for (const peer of news) this.named.add(peer.peerId);
        if (own) this.named.add(self);
        const said = partyWaitLines(news.map(peer => peer.name || logLine('dungeon.log.party.a-teammate')), own);
        if (said.length > 0) {
            this._lines.update(lines => [...lines, ...said.map(line => ({ ...line, turn: 0 }))].slice(-BALANCE.chatLogCap));
        }
        if (choosers.length === 0) this.finish(true);
    }
}
