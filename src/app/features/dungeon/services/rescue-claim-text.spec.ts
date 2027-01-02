import { heldLostText, withHeldAtRisk } from './collapse-text';
import { useCollapseHeldItems } from '../../../../testing/collapse-held-items-switch';
import { posterClaimText, rescuerClaimText, withdrawSosText } from './rescue-claim-text';

/** Renders the key and its params, so a test reads which line was chosen. */
const t = (key: string, params?: Record<string, string | null | undefined>) =>
    `${key}${params ? JSON.stringify(Object.fromEntries(Object.entries(params).filter(([, v]) => v != null))) : ''}`;

describe('a claimed rescue, read from the server fields', () => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    const waiting = { claimedByName: 'Bree', claimExpiresAt: '2026-12-08T12:18:00Z', startedAt: null };
    const started = { claimedByName: 'Bree', claimExpiresAt: '2026-12-08T17:59:00Z', startedAt: '2026-12-08T11:59:00Z' };

    it('tells the poster who they are waiting on and how long the claim has to set out', () => {
        expect(posterClaimText(waiting, now, t)).toBe('story.rescue.waiting-set-out{"name":"Bree"} · story.rescue.time-left{"time":"18m"}');
        expect(posterClaimText({ ...waiting, claimedByName: null }, now, t))
            .toBe('story.rescue.waiting-set-out-unnamed{} · story.rescue.time-left{"time":"18m"}');
    });

    it('tells the poster their rescuer is on the way once the server stamps startedAt', () => {
        expect(posterClaimText(started, now, t)).toBe('story.rescue.on-the-way{"name":"Bree"}');
        expect(posterClaimText({ ...started, claimedByName: undefined }, now, t)).toBe('story.rescue.on-the-way-unnamed{}');
    });

    it('tells the rescuer how long they have to enter, then how long the claim lasts', () => {
        expect(rescuerClaimText(waiting, now, t)).toBe('story.rescue.set-out-within{"time":"18m"}');
        expect(rescuerClaimText(started, now, t)).toBe('story.rescue.you-on-the-way · story.rescue.time-left{"time":"5h 59m"}');
    });

    it('never invents a deadline: a passed one asks for a refresh, a missing one says so', () => {
        const passed = { ...waiting, claimExpiresAt: '2026-12-08T11:00:00Z' };
        expect(posterClaimText(passed, now, t)).toContain('story.rescue.revalidate');
        expect(rescuerClaimText(passed, now, t)).toBe('story.rescue.revalidate{"time":"0m"}');
        expect(rescuerClaimText({ ...waiting, claimExpiresAt: null }, now, t)).toBe('story.rescue.time-unavailable{}');
    });
});

describe('what withdrawing an SOS costs (owner 2026-12-24)', () => {
    it('names all the Poké the run holds: the wallet and what it found', () => {
        expect(withdrawSosText(null, { walletAtCollapse: 200, money: 30 }, t)).toBe('story.rescue.withdraw-body-held{"money":"230"}');
        expect(withdrawSosText('Bree', { walletAtCollapse: 200 }, t)).toBe('story.rescue.withdraw-claimed-held{"name":"Bree","money":"200"}');
    });

    it('names no amount for an SOS from before v23, whose purse is not safe, an empty one, or a run on another device', () => {
        for (const run of [{ money: 30 }, { walletAtCollapse: 0, money: 0 }, undefined]) {
            expect(withdrawSosText(null, run, t)).toBe('story.rescue.withdraw-body{}');
            expect(withdrawSosText('Bree', run, t)).toBe('story.rescue.withdraw-claimed{"name":"Bree"}');
        }
    });
});

describe('held items at stake (owner, 2027-01-02)', () => {
    const RISK = ' story.rescue.held-at-risk{"pct":"50"}';

    describe('switched on', () => {
        useCollapseHeldItems(true);

        it('every question about the cost ends with the one sentence', () => {
            expect(withdrawSosText(null, { walletAtCollapse: 200, money: 30 }, t)).toBe(`story.rescue.withdraw-body-held{"money":"230"}${RISK}`);
            expect(withdrawSosText('Bree', undefined, t)).toBe(`story.rescue.withdraw-claimed{"name":"Bree"}${RISK}`);
            expect(withHeldAtRisk('Post an SOS?', t)).toBe(`Post an SOS?${RISK}`);
        });
    });

    describe('switched off', () => {
        useCollapseHeldItems(false);

        it('no question mentions them', () => expect(withHeldAtRisk('Post an SOS?', t)).toBe('Post an SOS?'));
    });

    it('what went is named item by item, with who held it, and a fusion that ended', () => {
        const english = (key: string, params?: Record<string, string>) => (key.startsWith('item_names.') ? { 'item_names.id.power_band': 'Power Band' }[key] ?? key : t(key, params));
        expect(heldLostText({ hands: [{ itemId: 'power_band', name: 'Biscuit' }, { itemId: 'power_band' }], fusions: [] }, english))
            .toBe('story.rescue.ended.held-lost{"items":"Power Band (Biscuit), Power Band"}');
        expect(heldLostText({ hands: [], fusions: [{ itemId: 'dna_splicers', name: 'Kyurem', partner: 'Zekrom' }] }, t))
            .toMatch(/^story\.rescue\.ended\.fusion-ended\{.*"name":"Kyurem","partner":"Zekrom"\}$/);
        expect(heldLostText({ hands: [], fusions: [] }, t)).toBe('');
    });
});
