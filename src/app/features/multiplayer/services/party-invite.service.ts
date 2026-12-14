import { Injectable, Injector, effect, inject, signal, type EffectRef } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../shared/config/balance.config';
import type {
    PartyInvitePayload,
    PartyInviteReply,
    PartyInviteReplyPayload,
} from '../lib/protocol';
import {
    PartyInviteDialogComponent,
    type PartyInviteAnswer,
    type PartyInviteDialogData,
} from '../ui/dialog/party-invite-dialog/party-invite-dialog.component';
import { ChatService } from './chat.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { injectActivityBusy } from './activity-busy';
import { PartySessionService } from './party-session.service';
import { OnlineConsentService } from '../../online-consent/services/online-consent.service';
import { TurnCredentialsService } from './turn-credentials.service';

/**
 * Where an invite we sent stands, as its roster row reads it (doc 50 §7a.2):
 * waiting, or the answer, or no answer within `BALANCE.partyInviteTimeoutMs`.
 */
export type PartyInviteOutcome = 'pending' | 'joined' | 'declined' | 'busy' | 'full' | 'no-answer';

/**
 * What the inviter reads about an invite, by outcome: one line, `{{name}}`
 * the invitee's pseudonym. The world roster row and the player card say the
 * same words (#6461).
 */
export const PARTY_INVITE_OUTCOME_KEYS: Readonly<Record<PartyInviteOutcome, string>> = {
    pending: 'story.zosma.invite.status.pending',
    joined: 'story.zosma.invite.status.joined',
    declined: 'story.zosma.invite.status.declined',
    busy: 'story.zosma.invite.status.busy',
    full: 'story.zosma.invite.status.full',
    'no-answer': 'story.zosma.invite.status.no-answer',
};

const OUTCOME_OF_REPLY: Record<PartyInviteReply, PartyInviteOutcome> = {
    accept: 'joined',
    decline: 'declined',
    busy: 'busy',
    full: 'full',
};

/**
 * Party invites in Zosma (doc 50 §7a.2, §10.3), both ends.
 *
 * Sending: `invite(worldPeerId)` puts our CURRENT party code — creating a
 * party first when we have none — into one targeted `pInvite`, and the
 * answer lands in `outcomes()` under that peer, which the world roster
 * shows on their row. The code rides nothing else: no broadcast, presence
 * or roster.
 *
 * Receiving: an invite from a muted pseudonym is declined without a word,
 * and one that finds us away in a dungeon, at a table, in a spar, on a
 * kitchen shift or watching a cutscene is answered `busy`; a prompt
 * mid-fight is worse than a retry. Anyone else gets a prompt naming the inviter by pseudonym (§9),
 * one per inviter: a newer invite from them replaces the open one.
 *
 * Built by `PhaserGameComponent`, not by whoever asks first, because an
 * invite can arrive before this client has ever opened the roster.
 */
@Injectable({ providedIn: 'root' })
export class PartyInviteService {
    private readonly session = inject(PartySessionService);
    private readonly consent = inject(OnlineConsentService);
    private readonly chat = inject(ChatService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly crashReports = inject(CrashReportService);
    private readonly turnCredentials = inject(TurnCredentialsService);
    /** The shared test (`activity-busy.ts`); an invite counts a cutscene too (doc 54 §11.5, #6465). */
    private readonly isBusy = injectActivityBusy();
    private readonly injector = inject(Injector);

    private readonly _outcomes = signal<ReadonlyMap<string, PartyInviteOutcome>>(new Map());
    /** The no-answer timer per invited world peer. */
    private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
    /** The one open prompt per inviter (by world peer id). */
    private readonly prompts = new Map<string, DialogRef<PartyInviteAnswer, PartyInviteDialogComponent>>();
    /** An accepted invite's wait for the party's verdict — one at a time, as there is one party. */
    private joinWatch: { effect: EffectRef; timer: ReturnType<typeof setTimeout> } | null = null;

    /** Invites we sent, by world peer id: what each roster row says. */
    readonly outcomes = this._outcomes.asReadonly();

    private started = false;

    /**
     * Start listening. Idempotent. The game host calls it once at boot
     * (`PhaserGameComponent`): building this service arms nothing.
     */
    start(): void {
        if (this.started) return;
        this.started = true;
        this.session.onPartyInvite = (invite, from) => this.receive(invite, from);
        this.session.onPartyInviteReply = (reply, from) => this.answered(reply, from);
    }

    // ─── sending ───

    /**
     * Invite one world peer into our party, creating one first when we are
     * in none. The row reads `pending` from the press, so a second press
     * cannot send a second invite while the first is out.
     */
    async invite(worldPeerId: string): Promise<void> {
        if (!this.session.inWorld() || worldPeerId === this.session.worldSelfId()) return;
        if (this._outcomes().get(worldPeerId) === 'pending') return;
        this.setOutcome(worldPeerId, 'pending');
        // A new party is a P2P room: the online-play gate first. Zosma's own
        // ticket was minted only after the notice was accepted, so this is
        // normally the cached answer.
        if (!this.session.isActive() && ((!this.consent.allowedNow() && !(await this.consent.gate())) || (await this.session.createParty()) === null)) {
            this.clearOutcome(worldPeerId);
            return;
        }
        if (!this.session.sendPartyInvite(worldPeerId)) {
            this.clearOutcome(worldPeerId);
            return;
        }
        this.clearTimer(worldPeerId);
        this.timers.set(
            worldPeerId,
            setTimeout(() => {
                this.timers.delete(worldPeerId);
                if (this._outcomes().get(worldPeerId) === 'pending') this.setOutcome(worldPeerId, 'no-answer');
            }, BALANCE.partyInviteTimeoutMs),
        );
    }

    /**
     * An answer from a peer we invited. A late one still counts — it
     * replaces "no answer", because they did choose — and one we never
     * asked for is nobody's business.
     */
    private answered(reply: PartyInviteReplyPayload, from: string): void {
        const current = this._outcomes().get(from);
        if (current !== 'pending' && current !== 'no-answer') return;
        this.clearTimer(from);
        this.setOutcome(from, OUTCOME_OF_REPLY[reply.r]);
    }

    private setOutcome(worldPeerId: string, outcome: PartyInviteOutcome): void {
        const next = new Map(this._outcomes());
        next.set(worldPeerId, outcome);
        this._outcomes.set(next);
    }

    private clearOutcome(worldPeerId: string): void {
        const next = new Map(this._outcomes());
        if (next.delete(worldPeerId)) this._outcomes.set(next);
    }

    private clearTimer(worldPeerId: string): void {
        const timer = this.timers.get(worldPeerId);
        if (timer !== undefined) clearTimeout(timer);
        this.timers.delete(worldPeerId);
    }

    // ─── receiving ───

    private receive(invite: PartyInvitePayload, from: string): void {
        if (from === this.session.worldSelfId()) return;
        // The prompt has to name who is asking (§9). The relay delivers only
        // inside one world, so an inviter missing from the roster is a delta
        // still in flight or a peer already gone: nobody to name, so no prompt.
        const alias = this.session.worldRoster().find(entry => entry.id === from)?.alias;
        if (alias === undefined) return;
        // A mute is also an invite block (§10.3): declined, and never shown.
        if (this.chat.isMuted(alias)) {
            this.reply(from, 'decline');
            return;
        }
        if (this.isBusy({ cutscene: true })) {
            this.reply(from, 'busy');
            return;
        }
        // Already in that party: nothing to ask.
        if (this.session.shareCode() === invite.c) {
            this.reply(from, 'accept');
            return;
        }
        this.prompt(invite.c, from, alias);
    }

    private prompt(code: string, from: string, inviter: string): void {
        // One open prompt per inviter: the newer invite replaces it, and the
        // replaced one's answer is never sent — the inviter asked again.
        const open = this.prompts.get(from);
        this.prompts.delete(from);
        open?.close();
        // Accept is a join: fetch its TURN set while the player reads the
        // prompt, so the room opens with a relay (#1406 audit §3.4).
        this.turnCredentials.prefetch();
        const ref = this.dialogs.open<PartyInviteDialogComponent, PartyInviteDialogData, PartyInviteAnswer>(
            PartyInviteDialogComponent,
            {
                role: 'alertdialog',
                data: { kind: 'ask', inviter, leavesParty: this.session.isActive() },
            },
            { prompt: true },
        );
        this.prompts.set(from, ref);
        ref.closed.subscribe(answer => {
            if (this.prompts.get(from) !== ref) return;
            this.prompts.delete(from);
            if (answer === 'accept') {
                this.accept(code, from).catch(this.crashReports.reportRejection('PartyInviteService.accept'));
            } else {
                this.reply(from, 'decline');
            }
        });
    }

    /**
     * Accept is `joinParty(c)`, which leaves any party we were in first.
     * The answer waits for the party's verdict: `full` when it refused us
     * (`refusedFull`), `accept` once the inviter's own presence is admitted
     * here. A full member sends `partyFull` on the link's first beat, ahead
     * of anything else on it, so their presence cannot overtake the refusal.
     * Neither within the refusal window (a party that never answers) sends
     * nothing, and the inviter reads "no answer", which is what happened.
     */
    private async accept(code: string, from: string): Promise<void> {
        this.stopJoinWatch();
        // Declining the online-play notice is declining the invite.
        if (!this.consent.allowedNow() && !(await this.consent.gate())) {
            this.reply(from, 'decline');
            return;
        }
        const joined = await this.session.joinParty(code);
        if (!joined) {
            if (this.session.refusedFull() === code) this.refusedFull(code, from);
            return;
        }
        const watch = effect(
            () => {
                const refused = this.session.refusedFull() === code;
                const arrived = this.session.peers().some(peer => peer.wid === from);
                const gone = this.session.shareCode() !== code;
                if (!refused && !arrived && !gone) return;
                if (this.joinWatch?.effect !== watch) return;
                this.stopJoinWatch();
                if (refused) this.refusedFull(code, from);
                else if (arrived) this.reply(from, 'accept');
            },
            { injector: this.injector },
        );
        const timer = setTimeout(() => {
            if (this.joinWatch?.effect === watch) this.stopJoinWatch();
        }, BALANCE.partyFullRefusalWindowMs);
        this.joinWatch = { effect: watch, timer };
    }

    private refusedFull(code: string, from: string): void {
        this.reply(from, 'full');
        this.dialogs.open<PartyInviteDialogComponent, PartyInviteDialogData, PartyInviteAnswer>(
            PartyInviteDialogComponent,
            {
                data: {
                    kind: 'full',
                    message: String(this.trans.instant('story.party.full', { code, max: this.session.maxPlayers })),
                },
            },
        );
    }

    private stopJoinWatch(): void {
        if (!this.joinWatch) return;
        this.joinWatch.effect.destroy();
        clearTimeout(this.joinWatch.timer);
        this.joinWatch = null;
    }

    private reply(to: string, reply: PartyInviteReply): void {
        this.session.sendPartyInviteReply(to, reply);
    }
}
