import { setGameplayRng } from '../../../shared/lib/util/rng';
import { BALANCE } from '../../../shared/config/balance.config';
import { parsePartyVoteMessage } from './parse';
import { buildVoteResult, PartyVoteResolver, validateVoteSpec } from './party-vote';

const spec = { voteId: 'boss-1', options: ['fight', 'leave'], tieBreak: 'leave' };
describe('PartyVoteResolver', () => {
    it('resolves all-in and ignores duplicate and late choices', () => {
        const vote = new PartyVoteResolver(spec);
        vote.ingest({ voter: 'a', option: null }, 100);
        vote.ingest({ voter: 'a', option: 'fight' }, 101);
        vote.ingest({ voter: 'a', option: null }, 102);
        vote.ingest({ voter: 'a', option: 'leave' }, 103);
        const result = vote.resolve(['a'], 104);
        expect(result).toEqual({ voteId: 'boss-1', option: 'fight', tally: { fight: 1, leave: 0 }, reason: 'all-in' });
        vote.ingest({ voter: 'b', option: 'leave' }, 105);
        expect(vote.resolve(['a', 'b'], 106)).toBe(result);
    });
    it('finishes when the unchosen peer leaves', () => {
        const vote = new PartyVoteResolver(spec);
        vote.ingest({ voter: 'a', option: 'fight' }, 10);
        expect(vote.resolve(['a', 'b'], 10)).toBeNull();
        expect(vote.resolve(['a'], 11)?.reason).toBe('left');
    });
    it('starts at arrival, times out with abstentions, and uses the explicit tie break', () => {
        const vote = new PartyVoteResolver(spec);
        expect(vote.resolve(['a', 'b'], 50_000)).toBeNull();
        vote.ingest({ voter: 'a', option: null }, 60_000);
        const deadlineAt = 60_000 + BALANCE.partyVoteTimeoutMs;
        expect(vote.deadlineAt).toBe(deadlineAt);
        expect(vote.resolve(['a', 'b'], deadlineAt - 1)).toBeNull();
        expect(vote.resolve(['a', 'b'], deadlineAt)).toEqual({
            voteId: 'boss-1', option: 'leave', tally: { fight: 0, leave: 0 }, reason: 'timeout',
        });
    });
    it('keeps a departed voter’s cast ballot', () => {
        const vote = new PartyVoteResolver(spec);
        vote.ingest({ voter: 'a', option: 'fight' }, 0);
        vote.ingest({ voter: 'b', option: 'leave' }, 0);
        vote.resolve(['a', 'b', 'c'], 0);
        vote.ingest({ voter: 'c', option: 'fight' }, 1);
        expect(vote.resolve(['b', 'c'], 1)).toMatchObject({ option: 'fight', tally: { fight: 2, leave: 1 }, reason: 'left' });
    });
    it('seeded zero-ballot fallback never consumes the gameplay stream', () => {
        const gameplay = vi.fn(() => 0.5);
        setGameplayRng(gameplay);
        const vote = new PartyVoteResolver({ ...spec, tieBreak: 'seeded', seed: 42 });
        vote.ingest({ voter: 'a', option: null }, 0);
        expect(spec.options).toContain(vote.resolve(['a'], BALANCE.partyVoteTimeoutMs)?.option);
        expect(gameplay).not.toHaveBeenCalled();
    });
    it('resolves plurality and both tie rules deterministically', () => {
        for (const tieBreak of ['leave', 'seeded']) {
            const resolve = () => {
                const vote = new PartyVoteResolver({ ...spec, tieBreak, seed: 73 });
                vote.ingest({ voter: 'a', option: 'fight' }, 0);
                vote.ingest({ voter: 'b', option: 'leave' }, 0);
                return vote.resolve(['a', 'b'], 0)!;
            };
            expect(resolve()).toEqual(resolve());
            expect(spec.options).toContain(resolve().option);
            if (tieBreak === 'leave') expect(resolve().option).toBe('leave');
        }
        const vote = new PartyVoteResolver(spec);
        ['a', 'b', 'c'].forEach((voter, i) => vote.ingest({ voter, option: i === 2 ? 'leave' : 'fight' }, 0));
        expect(vote.resolve(['a', 'b', 'c', 'afk'], BALANCE.partyVoteTimeoutMs)?.option).toBe('fight');
    });
});

describe('everybody or no (doc 105 §7)', () => {
    const ask = { voteId: 'tunnel-1', options: ['yes', 'no'], tieBreak: 'no', unanimous: 'yes' };
    const cast = (vote: PartyVoteResolver, ballots: Record<string, string | null>, now = 0) => {
        for (const [voter, option] of Object.entries(ballots)) vote.ingest({ voter, option }, now);
    };

    it('is a yes only once every voter said yes', () => {
        const vote = new PartyVoteResolver(ask);
        cast(vote, { a: 'yes', b: 'yes' });
        expect(vote.resolve(['a', 'b', 'c'], 1)).toBeNull();
        cast(vote, { c: 'yes' });
        expect(vote.resolve(['a', 'b', 'c'], 2)).toEqual({
            voteId: 'tunnel-1', option: 'yes', tally: { yes: 3, no: 0 }, reason: 'all-in',
        });
    });
    it('is a no at the first no, with the others still thinking', () => {
        const vote = new PartyVoteResolver(ask);
        cast(vote, { a: 'yes', b: 'yes', c: 'yes', d: 'no' });
        const result = vote.resolve(['a', 'b', 'c', 'd', 'e'], 1);
        expect(result).toEqual({ voteId: 'tunnel-1', option: 'no', tally: { yes: 3, no: 1 }, reason: 'refused' });
        expect(parsePartyVoteMessage(JSON.parse(JSON.stringify({ kind: 'result', result })))).toEqual({ kind: 'result', result });
    });
    it('is a no for whoever did not answer in time', () => {
        const vote = new PartyVoteResolver(ask);
        cast(vote, { a: 'yes', b: 'yes', c: null });
        expect(vote.resolve(['a', 'b', 'c'], BALANCE.partyVoteTimeoutMs - 1)).toBeNull();
        expect(vote.resolve(['a', 'b', 'c'], BALANCE.partyVoteTimeoutMs)).toMatchObject({ option: 'no', reason: 'timeout' });
    });
    it('no longer asks a voter who left, but keeps the no they said', () => {
        const silent = new PartyVoteResolver(ask);
        cast(silent, { a: 'yes', b: 'yes', c: null });
        expect(silent.resolve(['a', 'b', 'c'], 1)).toBeNull();
        expect(silent.resolve(['a', 'b'], 2)).toMatchObject({ option: 'yes', reason: 'left' });
        const said = new PartyVoteResolver(ask);
        cast(said, { a: 'yes', b: 'yes', c: 'no' });
        expect(said.resolve(['a', 'b'], 1)).toMatchObject({ option: 'no', reason: 'refused' });
    });
    it('alone, no answer is a no', () => {
        expect(buildVoteResult(ask, ['yes'], 'all-in').option).toBe('yes');
        expect(buildVoteResult(ask, ['no'], 'all-in').option).toBe('no');
        expect(buildVoteResult(ask, [null], 'all-in').option).toBe('no');
    });
    it('needs one yes and one no, with the no as the fallback', () => {
        expect(() => validateVoteSpec(ask)).not.toThrow();
        for (const bad of [
            { unanimous: 'maybe' }, { tieBreak: 'yes' }, { tieBreak: 'seeded' }, { options: ['yes', 'no', 'later'] },
        ]) expect(() => validateVoteSpec({ ...ask, ...bad }), JSON.stringify(bad)).toThrow();
    });
});
