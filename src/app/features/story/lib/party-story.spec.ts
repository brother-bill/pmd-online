import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import './campaigns';
import {
    earnsStoryCredit,
    guestStoryOutcome,
    guestStoryWrite,
    isPersonalStoryBeat,
    partySceneBeat,
    storyMissionTally,
} from './party-story';

/** Story in a party (doc 68 §3.8): the pure rules the boss floor asks. */
describe('party story rules', () => {
    it('credits a guest at 75% of the run and not below', () => {
        expect(BALANCE.storyGuestCreditShare).toBe(0.75);
        expect(earnsStoryCredit({ done: 3, total: 4 })).toBe(true);
        expect(earnsStoryCredit({ done: 6, total: 8 })).toBe(true);
        expect(earnsStoryCredit({ done: 5, total: 8 })).toBe(false);
        expect(earnsStoryCredit({ done: 2, total: 4 })).toBe(false);
        expect(earnsStoryCredit({ done: 0, total: 0 })).toBe(false);
    });

    it('counts floors from where the run started to the boss floor', () => {
        expect(storyMissionTally(new Set([1, 2, 3, 4]), 1, 4)).toEqual({ done: 4, total: 4 });
        expect(storyMissionTally(new Set([3, 4]), 1, 4)).toEqual({ done: 2, total: 4 });
        // A resumed run counts from its resume floor.
        expect(storyMissionTally(new Set([5, 6, 7]), 5, 7)).toEqual({ done: 3, total: 3 });
        // Floors outside the run are not objectives.
        expect(storyMissionTally(new Set([0, 9]), 1, 4)).toEqual({ done: 0, total: 4 });
        // Floors a shortcut skipped are not either (doc 105): B3F to B12F here.
        expect(storyMissionTally(new Set([1, 2, 13, 14]), 1, 14, 10)).toEqual({ done: 4, total: 4 });
    });

    it('plays the starter’s beat for a follower, and our own otherwise', () => {
        expect(partySceneBeat(null, 'act2.uxie')).toBe('act2.uxie');
        expect(partySceneBeat({ beat: null, starter: true }, 'act2.uxie')).toBe('act2.uxie');
        expect(partySceneBeat({ beat: 'act2.uxie', starter: false }, null)).toBe('act2.uxie');
        // The host decides what plays, even when our save had a beat due.
        expect(partySceneBeat({ beat: null, starter: false }, 'act2.uxie')).toBeNull();
    });

    it('plays no story scene for a follower whose own save is not ready for it (doc 71 §16.1)', () => {
        const word = { beat: 'act4.pecharunt', starter: false };
        const before = { beat: 'act4.pecharunt', met: false };
        const after = { beat: 'act4.pecharunt', met: true };
        // Before the festival: the wild pair, and `none` for the save.
        expect(partySceneBeat(word, null, before)).toBeNull();
        expect(guestStoryOutcome(partySceneBeat(word, null, before), null, { done: 40, total: 40 })).toBe('none');
        expect(guestStoryWrite('none')).toBe('nothing');
        // At the festival or past it: the party's scene, as before.
        expect(partySceneBeat(word, null, after)).toBe('act4.pecharunt');
        expect(partySceneBeat(word, 'act4.pecharunt', after)).toBe('act4.pecharunt');
        // The starter is never asked: its own director handed it the beat.
        expect(partySceneBeat({ beat: 'act4.pecharunt', starter: true }, 'act4.pecharunt', before)).toBe('act4.pecharunt');
        expect(partySceneBeat(null, 'act4.pecharunt', before)).toBe('act4.pecharunt');
        // A need is about its own scene: another beat on the word plays.
        expect(partySceneBeat({ beat: 'act2.uxie', starter: false }, null, before)).toBe('act2.uxie');
    });

    it('decides played, witnessed or none for a guest', () => {
        const full = { done: 4, total: 4 };
        const half = { done: 2, total: 4 };
        expect(guestStoryOutcome('act2.uxie', 'act2.uxie', full)).toBe('played');
        expect(guestStoryOutcome('act2.uxie', 'act2.uxie', half)).toBe('witnessed');
        // Behind the host: never theirs to mark, however much of the run they did.
        expect(guestStoryOutcome('act2.uxie', null, full)).toBe('witnessed');
        expect(guestStoryOutcome(null, 'act2.uxie', full)).toBe('none');
    });

    it('makes a personal key scene a replay for a guest, never credit (doc 70 §15.1, §17 Q2)', () => {
        const full = { done: 4, total: 4 };
        // Even when it was due on the guest's own save and they did the whole run.
        expect(guestStoryOutcome('act3.offer', 'act3.offer', full)).toBe('replay');
        expect(guestStoryOutcome('act3.offer', null, full)).toBe('replay');
        expect(guestStoryOutcome('fixture.personal', 'fixture.personal', full, true)).toBe('replay');
        // Every other scene keeps doc 68 §3.8's rule.
        expect(guestStoryOutcome('act3.dialga', 'act3.dialga', full)).toBe('played');
        expect(guestStoryOutcome('act3.dialga', null, full)).toBe('witnessed');
    });

    it('knows the refusal is the one personal scene so far', () => {
        expect(isPersonalStoryBeat('act3.offer')).toBe(true);
        expect(isPersonalStoryBeat('act3.dialga')).toBe(false);
        expect(isPersonalStoryBeat('not-a-beat')).toBe(false);
    });

    it('records a replay the way it records a witness: no beat, no choice', () => {
        expect(guestStoryWrite('played')).toBe('play');
        expect(guestStoryWrite('witnessed')).toBe('witness');
        expect(guestStoryWrite('replay')).toBe('witness');
        expect(guestStoryWrite('none')).toBe('nothing');
    });
});
