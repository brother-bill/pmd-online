import { setGameplayRng } from '../../../shared/lib/dungeon/rng';
import { BALANCE } from '../../../shared/config/balance.config';
import { PartyVoteResolver } from './party-vote';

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
