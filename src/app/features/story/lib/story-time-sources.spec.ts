import { clockGatesWithoutOfflinePath, defineCampaign } from './campaign';
import type { StoryBeatDef, StoryCampaign } from './campaign';
import { BUILT_IN_STORY_CAMPAIGNS } from './campaigns';
import type { Gate } from '../../../shared/lib/progression-gate/gate';

/**
 * Doc 68 §3.7 and doc 21 §6 OFF-1: a story day gate may READ the server's
 * game day, but every one must declare a source that works with no server,
 * or an offline player would wait for a tomorrow that never comes.
 */
describe('story time sources (doc 68 §3.7)', () => {
    it('every built-in day gate has an offline path', () => {
        for (const campaign of BUILT_IN_STORY_CAMPAIGNS) {
            expect({ campaign: campaign.id, stranded: clockGatesWithoutOfflinePath(campaign) }).toEqual({
                campaign: campaign.id,
                stranded: [],
            });
        }
    });

    it('the Week actually uses a clock, so the check above is not vacuous', () => {
        const clocked = BUILT_IN_STORY_CAMPAIGNS.flatMap(c => c.beats).filter(b => b.clock?.kind === 'next-game-day');
        expect(clocked.length).toBeGreaterThanOrEqual(6);
        expect(clocked.every(b => b.clock?.source === 'server-game-day' && b.clock.offline === 'local-game-day')).toBe(true);
    });

    it("Act 3's Long Walk waits for the next dusk, on the server's evening with the device's offline (doc 70 §15.3)", () => {
        const dusk = BUILT_IN_STORY_CAMPAIGNS.flatMap(c => c.beats).filter(b => b.clock?.kind === 'next-dusk');
        expect(dusk.map(b => b.id)).toEqual(['act3.long-walk']);
        expect(dusk[0].clock).toEqual({ kind: 'next-dusk', after: 'act3.offer', source: 'server-dusk', offline: 'local-dusk' });
    });

    it('fails a day gate that reads the server with no offline path', () => {
        const beat = (id: string, clock: StoryBeatDef['clock']): StoryBeatDef => ({ id, home: { kind: 'hub' }, ...(clock ? { clock } : {}) });
        const fixture: StoryCampaign = defineCampaign({
            id: 'fixture-clock',
            order: 999,
            nameKey: 'story.campaign.act1.name',
            beats: [
                beat('fixture.anchor', undefined),
                beat('fixture.server-only', { kind: 'next-game-day', after: 'fixture.anchor', source: 'server-game-day' }),
                beat('fixture.server-twice', {
                    kind: 'next-game-day',
                    after: 'fixture.anchor',
                    source: 'server-game-day',
                    offline: 'server-game-day',
                }),
                beat('fixture.local', { kind: 'next-game-day', after: 'fixture.anchor', source: 'local-game-day' }),
                beat('fixture.covered', {
                    kind: 'next-game-day',
                    after: 'fixture.anchor',
                    source: 'server-game-day',
                    offline: 'local-game-day',
                }),
            ],
        });
        expect(clockGatesWithoutOfflinePath(fixture)).toEqual(['fixture.server-only', 'fixture.server-twice']);
    });

    it('campaign and beat gates stay in the local gate union (no server kind)', () => {
        const kinds = new Set<string>();
        const walk = (gate: Gate | undefined): void => {
            if (!gate) return;
            kinds.add(gate.kind);
            if (gate.kind === 'all' || gate.kind === 'any') gate.of.forEach(walk);
        };
        for (const campaign of BUILT_IN_STORY_CAMPAIGNS) {
            walk(campaign.gate);
            campaign.beats.forEach(b => walk(b.requires));
            campaign.movements?.forEach(m => {
                walk(m.opens);
                walk(m.done);
            });
        }
        const local = new Set(['beat', 'cleared', 'region', 'key', 'token', 'rank', 'choice', 'all', 'any']);
        expect([...kinds].filter(kind => !local.has(kind))).toEqual([]);
    });
});
