import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { allocate, createOutbox, dueAt } from '../lib/intent-outbox';
import type { Outbox } from '../lib/intent-outbox';
import { buildVoteResult, PartyVoteResolver, validateVoteSpec } from '../lib/party-vote';
import type { PartyVoteMessage, VoteResult, VoteSpec } from '../lib/party-vote';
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
}

/** One host verdict; every peer keeps broadcast ballots for a host handover. */
@Injectable({ providedIn: 'root' })
export class PartyVoteService {
    private readonly session = inject(PartySessionService);
    private readonly cancellations = new Map<string, (error?: Error) => void>();
    private readonly votes = new Map<string, RunningVote>();
    private readonly results = new Map<string, VoteResult>();
    private readonly completedHosts = new Map<string, () => string>();
    private readonly arrivals = new Map<string, { message: PartyVoteMessage & { kind: 'ballot' }; voter: string; now: number; departed?: boolean }[]>();
    private readonly _progress = signal<{ deadlineAt: number | null; voted: number; expected: number }>({
        deadlineAt: null, voted: 0, expected: 0,
    });
    readonly progress = this._progress.asReadonly();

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
        if (cached) return cached;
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
                    this.results.set(run.voteId, result);
                    if (this.session.isActive()) {
                        // A host that counted only itself still owes the party
                        // its verdict: a guest whose list differs waits on it,
                        // and a late ballot asks for it again (`receive`).
                        this.completedHosts.set(run.voteId, run.hostId);
                        this.session.sendVote({ kind: 'result', result });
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
            const vote: RunningVote = { run, resolver, finish: result => { cleanup(); finish(result); }, outbox: createOutbox(), timer: null };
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
            void choice.then(option => {
                if (this.votes.get(run.voteId) === vote) this.ballot(vote, option);
            });
        });
    }

    /** Leaving a room invalidates its pending votes and remembered verdicts. */
    private reset(): void {
        for (const cancel of [...this.cancellations.values()]) cancel();
        this.results.clear();
        this.completedHosts.clear();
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
        const id = message.kind === 'ballot' ? message.voteId : message.result.voteId;
        const vote = this.votes.get(id);
        if (vote && !this.session.supportsPartyVotes()) {
            this.cancellations.get(id)?.(new PartyVoteUnsupportedError());
            return;
        }
        if (message.kind === 'result') {
            if (!vote || from !== vote.run.hostId() ||
                !vote.run.options.includes(message.result.option) ||
                Object.keys(message.result.tally).length !== vote.run.options.length ||
                vote.run.options.some(option => !Object.prototype.hasOwnProperty.call(message.result.tally, option)) ||
                Object.values(message.result.tally).reduce((sum, count) => sum + count, 0) > BALANCE.partyMaxPlayers) return;
            this.complete(vote, message.result);
        } else if (vote) {
            if (!vote.run.voters().includes(from)) return;
            vote.resolver.ingest({ voter: from, option: message.option }, Date.now());
            this.tick(vote);
        } else {
            const cached = this.results.get(id);
            const authority = this.completedHosts.get(id);
            if (cached && authority?.() === this.session.selfId) {
                this.session.sendVote({ kind: 'result', result: cached });
            } else if (!cached) {
                // Before run() supplies a spec, keep the first arrival and latest choice per sender.
                const arrivals = this.arrivals.get(id) ?? [];
                const previous = arrivals.find(arrival => arrival.voter === from);
                if (!previous) arrivals.push({ message, voter: from, now: Date.now() });
                else if (previous.message.option === null) previous.message = message;
                this.arrivals.set(id, arrivals);
            }
        }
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
        const result = vote.resolver.resolve(voters, now);
        if (!result) return;
        // Cache before broadcast: an immediate retry may re-enter the handler.
        this.complete(vote, result);
        // Only the host speaks for the party; a stand-in's verdict is its own.
        if (hosting) this.session.sendVote({ kind: 'result', result });
    }

    private complete(vote: RunningVote, result: VoteResult): void {
        this.results.set(result.voteId, result);
        this.completedHosts.set(result.voteId, vote.run.hostId);
        this.votes.delete(result.voteId);
        if (vote.timer !== null) clearInterval(vote.timer);
        vote.finish(result);
    }
}
