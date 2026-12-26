import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { mixSeed } from '../../../shared/lib/util/rng';

export const VOTE_ACTIONS = { message: 'pVote' } as const;
export const MAX_VOTE_OPTIONS = 64;
export interface VoteSpec {
    voteId: string;
    options: readonly string[];
    /** An option key, or 'seeded' to choose among tied leaders on a private stream. */
    tieBreak: string;
    seed?: number;
    /**
     * Everybody or no (doc 105 §7): the one option that needs every voter.
     * It wins only when all of them chose it. One vote against settles the
     * question at once, and a voter who did not answer in time is a no; one
     * who left is no longer asked. The other option is the no, and `tieBreak`
     * must name it. Absent is plurality.
     */
    unanimous?: string;
}
export interface VoteBallot { voter: string; option: string | null }
export interface VoteResult {
    voteId: string;
    option: string;
    tally: Record<string, number>;
    /** `refused`: a `unanimous` vote had a no, and waited for nobody else. */
    reason: 'all-in' | 'left' | 'timeout' | 'refused';
}
/**
 * Who decided a verdict: the floor host, or a guest standing in for a host
 * that never answered (`BALANCE.partyVoteHostGraceMs`). Optional on the wire
 * (a build from before 2026-12-10 sends none, and a host's own result is read
 * as the host's); the parser drops an unknown value rather than the message.
 */
export type VoteVerdictSource = 'host' | 'stand-in';
/**
 * The `pVote` wire. `source` on a result and the `ack` kind were added
 * together (Discord #bugs 2026-12-06/07: a guest that missed the host's one
 * result sat on "waiting for the others"). An older client strips `source`
 * and drops an `ack` in its parser, so a mixed party behaves as before.
 */
export type PartyVoteMessage =
    | { kind: 'ballot'; voteId: string; option: string | null }
    | { kind: 'result'; result: VoteResult; source?: VoteVerdictSource }
    | { kind: 'ack'; voteId: string };

export function validateVoteSpec(spec: VoteSpec): void {
    if (!spec.options.length || spec.options.length > MAX_VOTE_OPTIONS ||
        new Set(spec.options).size !== spec.options.length ||
        spec.options.some(option => !option || option.length > 128 || option === 'seeded') ||
        !spec.voteId || spec.voteId.length > 128 ||
        (spec.tieBreak !== 'seeded' && !spec.options.includes(spec.tieBreak)) ||
        (spec.seed !== undefined && !Number.isSafeInteger(spec.seed)) ||
        (spec.unanimous !== undefined && (spec.options.length !== 2 || !spec.options.includes(spec.unanimous) ||
            spec.tieBreak === 'seeded' || spec.tieBreak === spec.unanimous))) {
        throw new Error('Invalid party vote spec');
    }
}

/** Clock-driven only: arrivals start the deadline; duplicate and late ballots are harmless. */
export class PartyVoteResolver {
    readonly ballots = new Map<string, string | null>();
    deadlineAt: number | null = null;
    private result: VoteResult | null = null;
    private expected: readonly string[] | null = null;
    constructor(readonly spec: VoteSpec) { validateVoteSpec(spec); }

    ingest(ballot: VoteBallot, now: number): void {
        if (this.result || (ballot.option !== null && !this.spec.options.includes(ballot.option))) return;
        this.deadlineAt ??= now + BALANCE.partyVoteTimeoutMs;
        // A retry of an arrival must never erase a choice; the first choice is final.
        if (this.ballots.get(ballot.voter) != null) return;
        this.ballots.set(ballot.voter, ballot.option);
    }

    resolve(voters: readonly string[], now: number): VoteResult | null {
        if (this.result) return this.result;
        const left = this.expected?.some(voter => !voters.includes(voter)) ?? false;
        this.expected = [...voters];
        if (this.deadlineAt === null) return null;
        if (this.spec.unanimous !== undefined && [...this.ballots.values()].includes(this.spec.tieBreak)) {
            this.result = buildVoteResult(this.spec, this.ballots.values(), 'refused');
            return this.result;
        }
        const allIn = voters.every(voter => this.ballots.get(voter) != null);
        if (!allIn && now < this.deadlineAt) return null;
        // Leaving removes the obligation to vote, not a choice already broadcast.
        this.result = buildVoteResult(this.spec, this.ballots.values(),
            allIn ? (left ? 'left' : 'all-in') : 'timeout');
        return this.result;
    }
}

/**
 * Did everybody choose the `unanimous` option? A timeout means somebody did
 * not answer, and a tally with nobody in it is no yes either.
 */
export function everybodyAgreed(spec: VoteSpec, { tally, reason }: Pick<VoteResult, 'tally' | 'reason'>): boolean {
    return spec.unanimous !== undefined && (reason === 'all-in' || reason === 'left') &&
        tally[spec.unanimous] > 0 && tally[spec.tieBreak] === 0;
}

/** The one count, by either rule, also used for an untimed solo choice. */
export function buildVoteResult(spec: VoteSpec, choices: Iterable<string | null>, reason: VoteResult['reason']): VoteResult {
    const tally = Object.fromEntries(spec.options.map(option => [option, 0]));
    for (const option of choices) {
        if (option !== null && spec.options.includes(option)) tally[option]++;
    }
    if (spec.unanimous !== undefined) {
        const option = everybodyAgreed(spec, { tally, reason }) ? spec.unanimous : spec.tieBreak;
        return { voteId: spec.voteId, option, tally, reason };
    }
    const max = Math.max(...Object.values(tally));
    const tied = spec.options.filter(option => tally[option] === max);
    const fallback = spec.tieBreak === 'seeded'
        ? tied[Math.floor(mulberry32(mixSeed(spec.seed ?? 0, hashString(spec.voteId)))() * tied.length)]
        : spec.tieBreak;
    return { voteId: spec.voteId, option: tied.length === 1 ? tied[0] : fallback, tally, reason };
}
