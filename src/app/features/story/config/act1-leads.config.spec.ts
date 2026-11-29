import { describe, expect, it } from 'vitest';
import en from '../../../../../public/i18n/en.json';
import { CAMPAIGN_ROUTE } from '../lib/campaigns/campaign-route';
import { ACT1_DESK_LEADS, ACT1_LEADS, act1DeskNews, act1GateLine, act1Lead } from './act1-leads.config';

/**
 * Why the team goes to each Act 1 place, and what the town hears after
 * (owner playtest 2026-11-29: "I am confused why we are just jumping from
 * one legendary pokemon dungeon to the next").
 */

const enText = (key: string): unknown => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);
const cleared = (...ids: string[]) => (id: string) => ids.includes(id);
const act1 = CAMPAIGN_ROUTE.find(act => act.act === 1)!;

describe('Act 1 leads', () => {
    it("gives every one of Act 1's ten places a reason and a consequence, in English", () => {
        expect(ACT1_LEADS.map(lead => lead.dungeonId).sort()).toEqual([...act1.dungeonIds].sort());
        for (const lead of ACT1_LEADS) {
            expect(typeof enText(lead.why), lead.why).toBe('string');
            expect(typeof enText(lead.after), lead.after).toBe('string');
        }
    });

    it('keeps the word graypatch for Lugia to say first (owner #5072 R45)', () => {
        const early = ACT1_LEADS.flatMap(lead => [lead.why, ...(lead.dungeonId === 'surrounded-sea' ? [] : [lead.after])]);
        expect(early.filter(key => /graypatch/i.test(String(enText(key))))).toEqual([]);
    });

    it("quotes Team Alakazam's notes as haiku: three lines (R33)", () => {
        for (const key of ['story.act1.lead.western-cave.why', 'story.act1.lead.western-cave.after']) {
            const note = String(enText(key)).split('\n').slice(1);
            expect(note, key).toHaveLength(3);
        }
    });

    it('the gate says why before a clear and what changed after; nothing outside Act 1', () => {
        expect(act1GateLine('mt-thunder', false)).toEqual({ kind: 'why', key: 'story.act1.lead.mt-thunder.why' });
        expect(act1GateLine('mt-thunder', true)).toEqual({ kind: 'after', key: 'story.act1.lead.mt-thunder.after' });
        expect(act1GateLine('mt-faraway', false)).toBeNull();
        expect(act1Lead('mt-faraway')).toBeUndefined();
    });

    it("the desk gives the last clear's news, then the next place the guild needs a team, and why", () => {
        expect(act1DeskNews(cleared('tiny-woods'))).toEqual({
            news: 'story.act1.lead.tiny-woods.after',
            lead: 'story.act1.lead.frosty-forest.why',
        });
        expect(act1DeskNews(cleared('tiny-woods', 'frosty-forest', 'mt-thunder'))).toEqual({
            news: 'story.act1.lead.mt-thunder.after',
            lead: 'story.act1.lead.mt-blaze.why',
        });
    });

    it('a team that went out of order is still sent somewhere true, with no news it has not made', () => {
        // Mt. Blaze before Mt. Thunder: the lead is Mt. Thunder, and the
        // news would be Frosty Forest's, which is cleared.
        expect(act1DeskNews(cleared('tiny-woods', 'frosty-forest', 'mt-blaze'))).toEqual({
            news: 'story.act1.lead.frosty-forest.after',
            lead: 'story.act1.lead.mt-thunder.why',
        });
        // Frosty Forest skipped: the lead goes back for it, and Tiny Woods' news still holds.
        expect(act1DeskNews(cleared('tiny-woods', 'mt-thunder')).lead).toBe('story.act1.lead.frosty-forest.why');
        // Western Cave skipped but Buried Relic cleared: back to the cave, Mt. Blaze's news.
        expect(act1DeskNews(cleared('tiny-woods', 'frosty-forest', 'mt-thunder', 'mt-blaze', 'buried-relic'))).toEqual({
            news: 'story.act1.lead.mt-blaze.after',
            lead: 'story.act1.lead.western-cave.why',
        });
        // A lead whose place before it was skipped carries no news.
        expect(act1DeskNews(cleared('mt-thunder')).news).toBeNull();
    });

    it('says nothing once the sea is cleared: Act 1 is over, and the gate still says why for a skipped place', () => {
        expect(act1DeskNews(cleared('tiny-woods', 'surrounded-sea'))).toEqual({ news: null, lead: null });
        expect(act1DeskNews(cleared(...ACT1_LEADS.map(lead => lead.dungeonId)))).toEqual({ news: null, lead: null });
        expect(act1GateLine('lightning-field', false)?.kind).toBe('why');
    });

    it('leads in route order: each desk lead sits on Act 1 route after the one before it', () => {
        const order = ACT1_DESK_LEADS.map(lead => act1.dungeonIds.indexOf(lead.dungeonId));
        expect(order.every(index => index >= 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
    });
});
