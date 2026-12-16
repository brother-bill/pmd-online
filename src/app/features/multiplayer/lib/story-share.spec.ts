import { describe, expect, it } from 'vitest';
import {
    canonicalJson,
    SCENE_PACK_FORMAT,
    SCENE_PACK_LIMITS,
    SCENE_PACK_VERSION,
    scenePackHash,
    type ScenePack,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { parseScenePackOffer, parseStoryShareHave, parseStorySharePhase } from './parse';
import { advanceStoryPhase, STORY_SHARE_ACTIONS, storyVoteId, storyVoteSeed, type StoryPhaseState } from './story-share';

/**
 * A story shown to the party, on the wire (doc 90 §9, PS-12): the three
 * channels' parsers and the host's forward-only stream. The game's half of
 * the receive path (the validator's party rule, the word filter) is
 * `player-stories/lib/party-pack.spec.ts`; two clients playing one story
 * together is `player-stories/services/pack-session.two-client.spec.ts`.
 */

const HASH = 'a'.repeat(64);

function pack(extra: Partial<ScenePack> = {}): ScenePack {
    return {
        format: SCENE_PACK_FORMAT,
        version: SCENE_PACK_VERSION,
        id: '00000000-0000-4000-8000-000000000001',
        title: { text: 'Lanterns' },
        lang: 'en',
        cast: [],
        premises: [],
        images: [],
        acts: [{ id: 'a', title: { text: 'A' }, scenes: [{ id: 's', title: { text: 'S' }, stage: { blank: true }, blocks: [{ kind: 'line', who: 'narrator', say: { text: 'Hello.' } }] }] }],
        start: { act: 'a', scene: 's' },
        ...extra,
    };
}

describe('story share: the wire (doc 90 §9)', () => {
    it('names three channels inside the 12-byte action id cap', () => {
        for (const action of Object.values(STORY_SHARE_ACTIONS)) expect(new TextEncoder().encode(action).length).toBeLessThanOrEqual(12);
    });

    it('holds the party ceiling to the contract ceiling, inside the inbound message limit', () => {
        expect(BALANCE.scenePackMaxBytes).toBe(SCENE_PACK_LIMITS.packBytes);
        // A string carried in a message can at most double under JSON escaping (a quote or a backslash).
        expect(2 * BALANCE.scenePackMaxBytes).toBeLessThan(BALANCE.partyMaxInboundBytes);
    });

    it('gives budgets to all three channels, the pack the tightest', () => {
        const budgets = BALANCE.partyReceiveBudgets as Record<string, { rate: number; burst: number }>;
        for (const action of Object.values(STORY_SHARE_ACTIONS)) expect(budgets[action]).toBeDefined();
        expect(budgets[STORY_SHARE_ACTIONS.pack]!.rate).toBeLessThan(budgets[STORY_SHARE_ACTIONS.have]!.rate);
        expect(budgets[STORY_SHARE_ACTIONS.pack]!.burst).toBeLessThanOrEqual(2);
    });
});

describe('parseScenePackOffer', () => {
    it('reads a pack under its own hash', async () => {
        const story = pack();
        const read = await parseScenePackOffer({ hash: await scenePackHash(story), pack: canonicalJson(story) });

        expect(read).toEqual({ ok: true, hash: await scenePackHash(story), pack: story });
    });

    it('drops a pack whose hash is not the one it came under', async () => {
        const story = pack();
        const other = pack({ title: { text: 'Something else' } });

        expect(await parseScenePackOffer({ hash: await scenePackHash(other), pack: canonicalJson(story) })).toEqual({ ok: false, reason: 'hashMismatch' });
        expect(await parseScenePackOffer({ hash: HASH, pack: canonicalJson(story) })).toEqual({ ok: false, reason: 'hashMismatch' });
    });

    it('drops an oversize pack from its length, before it is parsed', async () => {
        const over = ' '.repeat(BALANCE.scenePackMaxBytes + 1);
        expect(await parseScenePackOffer({ hash: HASH, pack: over })).toEqual({ ok: false, reason: 'tooLarge' });
        // Counted in UTF-8 bytes: fewer characters than the limit, more bytes.
        const wide = '語'.repeat(Math.ceil(BALANCE.scenePackMaxBytes / 3) + 1);
        expect(wide.length).toBeLessThan(BALANCE.scenePackMaxBytes);
        expect(await parseScenePackOffer({ hash: HASH, pack: wide })).toEqual({ ok: false, reason: 'tooLarge' });
    });

    it('drops a pack the contract refuses, with its reason', async () => {
        expect(await parseScenePackOffer({ hash: HASH, pack: '{not json' })).toEqual({ ok: false, reason: 'notJson' });
        expect(await parseScenePackOffer({ hash: HASH, pack: '[]' })).toEqual({ ok: false, reason: 'notAPack' });
        const unknownField = { ...pack(), extra: 1 };
        expect(await parseScenePackOffer({ hash: HASH, pack: JSON.stringify(unknownField) })).toEqual({ ok: false, reason: 'invalid' });
        const newer = { ...pack(), version: SCENE_PACK_VERSION + 1 };
        expect(await parseScenePackOffer({ hash: HASH, pack: JSON.stringify(newer) })).toEqual({ ok: false, reason: 'newer' });
    });

    it('drops a pack file: a party carries the bare pack', async () => {
        const story = pack();
        const hash = await scenePackHash(story);
        const file = { format: 'pmd-online-scene-pack-file', version: 1, exportedAt: '2026-12-16T00:00:00.000Z', hash, pack: story };

        expect(await parseScenePackOffer({ hash, pack: JSON.stringify(file) })).toEqual({ ok: false, reason: 'notAPack' });
    });

    it('drops a message of the wrong shape', async () => {
        const story = pack();
        for (const raw of [null, [], 'x', { hash: HASH }, { pack: canonicalJson(story) }, { hash: 'A'.repeat(64), pack: canonicalJson(story) }, { hash: HASH, pack: story }]) {
            expect(await parseScenePackOffer(raw)).toEqual({ ok: false, reason: 'shape' });
        }
    });
});

describe('parseStorySharePhase', () => {
    it('reads an offer, filtering the title on receive', () => {
        expect(parseStorySharePhase({ k: 'offer', hash: HASH, title: { text: 'Lanterns', lang: 'en' }, scenes: 4 })).toEqual({
            k: 'offer', hash: HASH, title: { text: 'Lanterns', lang: 'en' }, scenes: 4,
        });
        expect(parseStorySharePhase({ k: 'offer', hash: HASH, title: { key: 'story.act1.title' }, scenes: 1 })).toEqual({
            k: 'offer', hash: HASH, title: { key: 'story.act1.title' }, scenes: 1,
        });
        // The chat filter's glyphs stand where a filtered word was.
        const offer = parseStorySharePhase({ k: 'offer', hash: HASH, title: { text: 'bastard story' }, scenes: 1 });
        expect(offer?.k === 'offer' && 'text' in offer.title ? offer.title.text : null).not.toContain('bastard');
    });

    it('reads a start, a phase and an end', () => {
        expect(parseStorySharePhase({ k: 'start', hash: HASH, premises: { mood: 'calm' }, watchers: ['h', 'g', 'g'] })).toEqual({
            k: 'start', hash: HASH, premises: { mood: 'calm' }, watchers: ['h', 'g'],
        });
        expect(parseStorySharePhase({ k: 'phase', hash: HASH, scene: 's', step: 7, watchers: ['h'] })).toEqual({
            k: 'phase', hash: HASH, scene: 's', step: 7, watchers: ['h'],
        });
        expect(parseStorySharePhase({ k: 'end', hash: HASH, step: 9 })).toEqual({ k: 'end', hash: HASH, step: 9 });
    });

    it('drops anything else', () => {
        for (const raw of [
            null,
            { k: 'offer', hash: 'nope', title: { text: 'T' }, scenes: 1 },
            { k: 'offer', hash: HASH, title: { text: 'T', extra: 1 }, scenes: 1 },
            { k: 'offer', hash: HASH, title: { text: 'T' }, scenes: 0 },
            { k: 'start', hash: HASH, premises: { __proto__x: 'a', _bad: 'b' }, watchers: [] },
            { k: 'start', hash: HASH, premises: {}, watchers: Array.from({ length: 9 }, (_, i) => `p${i}`) },
            { k: 'phase', hash: HASH, scene: 's', step: -1, watchers: [] },
            { k: 'phase', hash: HASH, scene: 's', step: 1.5, watchers: [] },
            { k: 'end', hash: HASH },
            { k: 'skip', hash: HASH },
        ]) {
            expect(parseStorySharePhase(raw)).toBeNull();
        }
    });
});

describe('parseStoryShareHave', () => {
    it('reads the three answers and drops the rest', () => {
        for (const answer of ['watch', 'have', 'decline'] as const) expect(parseStoryShareHave({ hash: HASH, answer })).toEqual({ hash: HASH, answer });
        expect(parseStoryShareHave({ hash: HASH, answer: 'maybe' })).toBeNull();
        expect(parseStoryShareHave({ hash: 'x', answer: 'watch' })).toBeNull();
    });
});

describe('advanceStoryPhase: forward only', () => {
    const at = (step: number, scene = 's'): StoryPhaseState => ({ hash: HASH, scene, step });

    it('takes a later step, and keeps the one held for a duplicate or an older one', () => {
        let state = advanceStoryPhase(null, at(3));
        state = advanceStoryPhase(state, at(5, 'b'));
        expect(state).toEqual(at(5, 'b'));
        expect(advanceStoryPhase(state, at(5, 'c'))).toBe(state);
        expect(advanceStoryPhase(state, at(4))).toBe(state);
    });

    it('is moved on by a goto back to an earlier scene: the step, not the scene, orders it', () => {
        const state = advanceStoryPhase(at(10, 'b'), at(11, 's'));
        expect(state).toEqual(at(11, 's'));
    });

    it('ignores another story', () => {
        const state = at(2);
        expect(advanceStoryPhase(state, { hash: 'b'.repeat(64), scene: 's', step: 99 })).toBe(state);
    });
});

describe('the vote id', () => {
    it('fits the party vote bound with the longest choice id and a large visit', () => {
        expect(storyVoteId(HASH, 'c'.repeat(SCENE_PACK_LIMITS.idChars), 10_000).length).toBeLessThanOrEqual(128);
    });

    it('is a new vote each time a choice is asked, and seeds ties from the hash', () => {
        expect(storyVoteId(HASH, 'c', 1)).not.toBe(storyVoteId(HASH, 'c', 2));
        expect(storyVoteSeed(HASH)).toBe(0xaaaaaaaa);
        expect(Number.isSafeInteger(storyVoteSeed('f'.repeat(64)))).toBe(true);
    });
});
