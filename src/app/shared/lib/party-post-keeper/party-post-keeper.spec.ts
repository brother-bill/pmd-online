import { describe, expect, it } from 'vitest';
import { PARTY_POST_HANDOVER_BEAT, PARTY_POST_KEEPERS, PARTY_POST_RETURN_BEAT, partyPostKeeper } from './party-post-keeper';
import { HUB_CHATTER, eligibleChatter } from '../../config/town/hub-chatter';

const holding = (...beats: string[]) => (beat: string) => beats.includes(beat);

describe('who keeps the party post (doc 70 §14 item 6)', () => {
    it('is Chime until the empty post, Zangoose after, and Chime again at Act 4’s epilogue', () => {
        expect(partyPostKeeper(holding())).toBe('chime');
        expect(partyPostKeeper(holding(PARTY_POST_HANDOVER_BEAT))).toBe('zangoose');
        expect(partyPostKeeper(holding(PARTY_POST_HANDOVER_BEAT, PARTY_POST_RETURN_BEAT))).toBe('chime');
        expect(PARTY_POST_HANDOVER_BEAT).toBe('act3.empty-post');
        expect(PARTY_POST_KEEPERS.zangoose).toEqual({ species: 'Zangoose', dexNo: 335, npcId: '0335' });
        expect(PARTY_POST_KEEPERS.chime.npcId).toBe('0358');
    });

    it("swaps Chime's square lines for Zangoose's from the empty post", () => {
        const ids = (beats: string[]) =>
            eligibleChatter(
                {
                    present: new Set(['party', 'tmshop', 'team', 'shop', 'storage', 'bank'] as const),
                    beats: new Set(beats),
                    choices: {},
                    standing: {},
                    rankTier: 1,
                    weekday: 1,
                    visitor: null,
                    partySize: 1,
                    partySpecies: new Set(),
                    hasCast: true,
                } as unknown as Parameters<typeof eligibleChatter>[0],
                HUB_CHATTER,
            ).map(def => def.id);
        const before = ids([]);
        expect(before).toContain('chimecho-roll-call');
        expect(before).not.toContain('act3-zangoose-post-count');
        const after = ids([PARTY_POST_HANDOVER_BEAT]);
        expect(after).not.toContain('chimecho-roll-call');
        expect(after).not.toContain('chimecho-unlisted');
        expect(after).toContain('act3-zangoose-post-count');
        expect(after).toContain('act3-zangoose-post-slips');
        // Chime back at the post (epilogue.post): Zangoose's keeper lines stop
        // and Chime's come back (in-game report, 2026.12.19).
        const returned = ids([PARTY_POST_HANDOVER_BEAT, PARTY_POST_RETURN_BEAT]);
        expect(returned).not.toContain('act3-zangoose-post-count');
        expect(returned).not.toContain('act3-zangoose-post-slips');
        expect(returned).toContain('chimecho-roll-call');
    });

    it('gives every Zangoose keeper line the same window as the keeper itself', () => {
        const zangooseLines = HUB_CHATTER.filter(def => def.id.includes('zangoose'));
        expect(zangooseLines.length).toBeGreaterThan(0);
        for (const def of zangooseLines) {
            expect(def.requires?.beats).toContain(PARTY_POST_HANDOVER_BEAT);
            expect(def.requires?.notBeats).toContain(PARTY_POST_RETURN_BEAT);
        }
    });
});
