import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { allocate, createOutbox, dueAt } from '../lib/intent-outbox';
import type { Outbox } from '../lib/intent-outbox';
import { buildVoteResult, everybodyAgreed, PartyVoteResolver, validateVoteSpec } from '../lib/party-vote';
import type { PartyVoteMessage, VoteResult, VoteSpec, VoteVerdictSource } from '../lib/party-vote';
import { PartySessionService } from './party-session.service';

export interface PartyVoteRun extends VoteSpec {
    voters: () => readonly string[];
    hostId: () => string;
    choose: Promise<string | null>;
    signal?: AbortSignal;
}
export class PartyVoteUnsupportedError extends Error {
    constructor() { super('Party peer does not support voting'); this.name = 'PartyVoteUnsupportedError'; }
}

export class PartyVoteCancelledError extends Error {
    constructor() { super('Party vote cancelled'); this.name = 'PartyVoteCancelledError'; }
}

interface RunningVote {
    run: PartyVoteRun;
    resolver: PartyVoteResolver;
    finish: (result: VoteResult) => void;
    outbox: Outbox<PartyVoteMessage>;
    timer: ReturnType<typeof setInterval> | null;
    /** Another guest's stand-in verdict, adopted only at our own stand-in point. */
    standIn: VoteResult | null;
}

type ResultMessage = PartyVoteMessage & { kind: 'result' };

/**
 * A verdict this peer holds, who decided it, and the peer it named host when
 * it settled (only that peer's resends are acked once settled).
 */
interface Verdict { result: VoteResult; source: VoteVerdictSource; host: string }

/** The host's verdict, resent to each voter until that voter acks it. */
interface VerdictResend {
    message: ResultMessage;
    pending: Set<string>;
    until: number;
    timer: ReturnType<typeof setInterval>;
}

/**
 * One host verdict; every peer keeps broadcast ballots for a host handover.
 *
 * Delivery of the verdict (Discord #bugs 2026-12-06/07: a guest that missed
 * the host's single result sat on "waiting for the others", alone in the
 * count, while the rest of the party had moved on). Three rules, after doc
 * 39's resend-until-acknowledged pattern:
 * - the host resends its verdict to each voter until that voter acks it
 *   (bounded by `BALANCE.partyVoteVerdictResendForMs`);
 * - EVERY peer that holds a verdict replays it, to the asker only, when a
 *   ballot arrives for a vote it has finished, so a late, slow or rejoined
 *   peer is answered by whoever hears it, not only by the host it names;
 * - a guest takes the host's verdict from whoever relays it, and its own
 *   fallback (`partyVoteHostGraceMs`) adopts a verdict it heard before it
 *   counts the ballots itself. The only verdict that can differ from the
 *   party's is a guest's that heard nobody at all.
 */
@Injectable({ providedIn: 'root' })
export class PartyVoteService {
    private readonly session = inject(PartySessionService);
    private readonly cancellations = new Map<string, (error?: Error) => void>();
    private readonly votes = new Map<string, RunningVote>();
    private readonly results = new Map<string, Verdict>();
    private readonly resends = new Map<string, VerdictResend>();
    /** A verdict that arrived before this peer opened the vote (a slow reader). */
    private readonly early = new Map<string, { message: ResultMessage; from: string }[]>();
    private readonly arrivals = new Map<string, { message: PartyVoteMessage & { kind: 'ballot' }; voter: string; now: number; departed?: boolean }[]>();
    private readonly _progress = signal<{ deadlineAt: number | null; voted: number; expected: number }>({
        deadlineAt: null, voted: 0, expected: 0,
    });
    readonly progress = this._progress.asReadonly();
    /**
     * A peer has chosen in a vote this one has not opened. Every other vote is
     * opened by a scene everybody plays; a question one player asks (doc 105
     * §7) starts here. Told again with every resend until it is opened.
     */
    onQuestion?: (voteId: string, option: string, fromPeerId: string) => void;

    constructor() {
        this.session.onVoteMessage = (message, from) => this.receive(message, from);
        this.session.onVotePeerLeave = peerId => {
            // A ballot can arrive before this peer opens the vote. Leaving
            // removes the voting obligation, not an already-broadcast choice.
            for (const arrivals of this.arrivals.values()) {
                for (const arrival of arrivals) {
                    if (arrival.voter === peerId) arrival.departed = true;
                }
            }
            for (const resend of this.resends.values()) resend.pending.delete(peerId);
            for (const vote of this.votes.values()) this.tick(vote);
        };
        this.session.onVoteSessionLeave = () => this.reset();
        inject(DestroyRef).onDestroy(() => {
            this.reset();
            this.session.onVoteMessage = undefined;
            this.session.onVotePeerLeave = undefined;
            this.session.onVoteSessionLeave = undefined;
        });
    }

    async run(run: PartyVoteRun): Promise<VoteResult> {
        validateVoteSpec(run);
        // Attach a rejection handler immediately, even for an already cached result.
        const choice = run.choose.then(option => run.options.includes(option ?? '') ? option : null, () => null);
        if (this.session.isActive() && !this.session.supportsPartyVotes()) throw new PartyVoteUnsupportedError();
        if (run.signal?.aborted) throw new PartyVoteCancelledError();
        const cached = this.results.get(run.voteId);
        if (cached) return cached.result;
        const existing = this.votes.get(run.voteId);
        if (existing || this.cancellations.has(run.voteId)) throw new Error('Party vote already running');
        // Untimed only when nobody else could be waiting on this verdict: solo,
        // or a session in which we are both the one voter and the host.
        const alone = run.voters().length === 1 && run.voters()[0] === this.session.selfId &&
            run.hostId() === this.session.selfId;
        if (!this.session.isActive() || alone) {
            this._progress.set({ deadlineAt: null, voted: 0, expected: 1 });
            return new Promise<VoteResult>((finish, reject) => {
                const cleanup = () => {
                    this.cancellations.delete(run.voteId);
                    run.signal?.removeEventListener('abort', abort);
                };
                const cancel = (error: Error = new PartyVoteCancelledError()) => { cleanup(); reject(error); };
                const abort = () => cancel();
                this.cancellations.set(run.voteId, cancel);
                run.signal?.addEventListener('abort', abort, { once: true });
                void choice.then(option => {
                    if (this.cancellations.get(run.voteId) !== cancel) return;
                    if (this.session.isActive() && !this.session.supportsPartyVotes()) { cancel(new PartyVoteUnsupportedError()); return; }
                    cleanup();
                    const result = buildVoteResult(run, [option], 'all-in');
                    this.results.set(run.voteId, { result, source: 'host', host: this.session.selfId });
                    this.early.delete(run.voteId);
                    if (this.session.isActive()) {
                        // A host that counted only itself still owes the party
                        // its verdict: a guest whose list differs waits on it,
                        // and a late ballot asks for it again (`receive`).
                        this.session.sendVote({ kind: 'result', result, source: 'host' });
                    }
                    finish(result);
                });
            });
        }

        const resolver = new PartyVoteResolver(run);
        return new Promise<VoteResult>((finish, reject) => {
            const cleanup = () => {
                this.cancellations.delete(run.voteId);
                run.signal?.removeEventListener('abort', abort);
            };
            const cancel = (error: Error = new PartyVoteCancelledError()) => {
                this.votes.delete(run.voteId);
                if (vote.timer !== null) clearInterval(vote.timer);
                cleanup();
                reject(error);
            };
            const vote: RunningVote = {
                run, resolver, finish: result => { cleanup(); finish(result); }, outbox: createOutbox(), timer: null, standIn: null,
            };
            this.votes.set(run.voteId, vote);
            const abort = () => cancel();
            this.cancellations.set(run.voteId, cancel);
            run.signal?.addEventListener('abort', abort, { once: true });
            // Establish the expected set before replaying arrivals, so a departure is visible.
            resolver.resolve(run.voters(), Date.now());
            for (const arrival of this.arrivals.get(run.voteId) ?? []) {
                if (arrival.departed || run.voters().includes(arrival.voter)) resolver.ingest({ voter: arrival.voter, option: arrival.message.option }, arrival.now);
            }
            this.arrivals.delete(run.voteId);
            vote.timer = setInterval(() => {
                const resend = dueAt(vote.outbox, Date.now(), {
                    intervalMs: BALANCE.partyVoteRetryMs, maxTries: Infinity,
                });
                vote.outbox = resend.box;
                for (const entry of resend.due) this.session.sendVote(entry.payload);
                this.tick(vote);
            }, BALANCE.partyVoteRetryMs);
            this.ballot(vote, null);
            // A verdict heard before we opened the question settles it now.
            const early = this.early.get(run.voteId) ?? [];
            this.early.delete(run.voteId);
            for (const { message, from } of early) this.hear(vote, message, from);
            void choice.then(option => {
                if (this.votes.get(run.voteId) === vote) this.ballot(vote, option);
            });
        });
    }

    /** Leaving a room invalidates its pending votes and remembered verdicts. */
    private reset(): void {
        for (const cancel of [...this.cancellations.values()]) cancel();
        this.results.clear();
        for (const resend of this.resends.values()) clearInterval(resend.timer);
        this.resends.clear();
        this.early.clear();
        this.arrivals.clear();
        this._progress.set({ deadlineAt: null, voted: 0, expected: 0 });
    }

    private ballot(vote: RunningVote, option: string | null): void {
        const message: PartyVoteMessage = { kind: 'ballot', voteId: vote.run.voteId, option };
        // Retain only the latest local state; a stale arrival cannot replace a chosen ballot.
        vote.outbox = allocate(createOutbox<PartyVoteMessage>(vote.outbox.seq), message, Date.now()).box;
        vote.resolver.ingest({ voter: this.session.selfId, option }, Date.now());
        this.session.sendVote(message);
        this.tick(vote);
    }

    private receive(message: PartyVoteMessage, from: string): void {
        if (message.kind === 'ack') {
            const resend = this.resends.get(message.voteId);
            resend?.pending.delete(from);
            if (resend && !resend.pending.size) this.stopResend(message.voteId);
            return;
        }
        const id = message.kind === 'ballot' ? message.voteId : message.result.voteId;
        const vote = this.votes.get(id);
        if (vote && !this.session.supportsPartyVotes()) {
            this.cancellations.get(id)?.(new PartyVoteUnsupportedError());
            return;
        }
        if (message.kind === 'result') {
            if (vote) this.hear(vote, message, from);
            else if (!this.results.has(id)) {
                // Not asked yet: keep it for run(), which judges it against
                // the vote's own options and host. One per sender.
                const early = (this.early.get(id) ?? []).filter(entry => entry.from !== from);
                if (early.length < BALANCE.partyMaxPlayers) early.push({ message, from });
                this.early.set(id, early);
            } else if (from === this.results.get(id)?.host) {
                // Already settled: ack, so the host's resend stops. A relay
                // from anyone else answered a ballot and resends nothing.
                this.session.sendVote({ kind: 'ack', voteId: id }, from);
            }
        } else if (vote) {
            if (!vote.run.voters().includes(from)) return;
            vote.resolver.ingest({ voter: from, option: message.option }, Date.now());
            this.tick(vote);
        } else {
            const verdict = this.results.get(id);
            if (verdict) {
                // Any peer that holds the verdict answers a peer still asking,
                // whoever it calls host: a replay, never a recount.
                this.session.sendVote(resultMessage(verdict), from);
            } else {
                // Before run() supplies a spec, keep the first arrival and latest choice per sender.
                const arrivals = this.arrivals.get(id) ?? [];
                const previous = arrivals.find(arrival => arrival.voter === from);
                if (!previous) arrivals.push({ message, voter: from, now: Date.now() });
                else if (previous.message.option === null) previous.message = message;
                this.arrivals.set(id, arrivals);
                if (message.option !== null) this.onQuestion?.(id, message.option, from);
            }
        }
    }

    /**
     * A verdict for a vote we hold open. The host's is taken from the host
     * itself or from any peer relaying it (`source: 'host'`); a message with
     * no source is a build from before relays, and counts only from the host
     * we name, as it always did. Another guest's stand-in is kept for our own
     * stand-in point. Adopting acks the sender.
     */
    private hear(vote: RunningVote, message: ResultMessage, from: string): void {
        const { result } = message;
        if (this.votes.get(vote.run.voteId) !== vote || !validVerdict(vote.run, result)) return;
        if (message.source === 'stand-in') {
            vote.standIn ??= result;
            this.tick(vote);
        } else if (message.source === 'host' || from === vote.run.hostId()) {
            this.complete(vote, result, 'host');
        }
        if (this.results.has(vote.run.voteId)) this.session.sendVote({ kind: 'ack', voteId: vote.run.voteId }, from);
    }

    private tick(vote: RunningVote): void {
        if (this.votes.get(vote.run.voteId) !== vote) return;
        if (!this.session.supportsPartyVotes()) {
            this.cancellations.get(vote.run.voteId)?.(new PartyVoteUnsupportedError());
            return;
        }
        const voters = vote.run.voters();
        this._progress.set({ deadlineAt: vote.resolver.deadlineAt,
            voted: voters.filter(voter => vote.resolver.ballots.get(voter) != null).length, expected: voters.length });
        const now = Date.now();
        const hosting = vote.run.hostId() === this.session.selfId;
        // A guest whose host has said nothing well past the deadline settles
        // the vote itself (`BALANCE.partyVoteHostGraceMs`). Without this a
        // host that never opened the vote held every guest on the question.
        const standIn = !hosting && vote.resolver.deadlineAt !== null &&
            now >= vote.resolver.deadlineAt + BALANCE.partyVoteHostGraceMs;
        if (!hosting && !standIn) return;
        // A stand-in that heard another guest's settles on that one: the
        // ballots it counted were the same broadcast ones, so it can only
        // agree, and a guest that missed some of them is put right.
        if (!hosting && vote.standIn) {
            this.complete(vote, vote.standIn, 'stand-in');
            return;
        }
        const result = vote.resolver.resolve(voters, now);
        if (!result) return;
        const source: VoteVerdictSource = hosting ? 'host' : 'stand-in';
        // Cache before broadcast: an immediate retry may re-enter the handler,
        // and an ack may come back before the send returns.
        this.complete(vote, result, source);
        if (hosting) this.startResend(result, voters);
        this.session.sendVote({ kind: 'result', result, source });
    }

    private complete(vote: RunningVote, result: VoteResult, source: VoteVerdictSource): void {
        this.results.set(result.voteId, { result, source, host: vote.run.hostId() });
        this.early.delete(result.voteId);
        this.votes.delete(result.voteId);
        if (vote.timer !== null) clearInterval(vote.timer);
        vote.finish(result);
    }

    /** Resend the host's verdict to every voter that has not acked it yet. */
    private startResend(result: VoteResult, voters: readonly string[]): void {
        this.stopResend(result.voteId);
        const pending = new Set(voters.filter(voter => voter !== this.session.selfId));
        if (!pending.size) return;
        const message: ResultMessage = { kind: 'result', result, source: 'host' };
        const resend: VerdictResend = {
            message, pending, until: Date.now() + BALANCE.partyVoteVerdictResendForMs,
            timer: setInterval(() => {
                if (this.resends.get(result.voteId) !== resend) return;
                if (!resend.pending.size || Date.now() >= resend.until) {
                    this.stopResend(result.voteId);
                    return;
                }
                for (const peer of resend.pending) this.session.sendVote(message, peer);
            }, BALANCE.partyVoteVerdictResendMs),
        };
        this.resends.set(result.voteId, resend);
    }

    private stopResend(voteId: string): void {
        const resend = this.resends.get(voteId);
        if (!resend) return;
        clearInterval(resend.timer);
        this.resends.delete(voteId);
    }
}

function resultMessage(verdict: Verdict): ResultMessage {
    return { kind: 'result', result: verdict.result, source: verdict.source };
}

/**
 * A verdict over this vote's own options, no more ballots than a party holds,
 * and no yes to an everybody-or-no question that its own count denies.
 */
function validVerdict(spec: VoteSpec, result: VoteResult): boolean {
    return spec.options.includes(result.option) &&
        Object.keys(result.tally).length === spec.options.length &&
        spec.options.every(option => Object.prototype.hasOwnProperty.call(result.tally, option)) &&
        Object.values(result.tally).reduce((sum, count) => sum + count, 0) <= BALANCE.partyMaxPlayers &&
        (result.option !== spec.unanimous || everybodyAgreed(spec, result));
}
