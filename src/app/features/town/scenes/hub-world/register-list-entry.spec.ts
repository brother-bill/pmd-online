import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

import { BALANCE } from '../../../../shared/config/balance.config';
import { useRecruitReceipts } from '../../../../../testing/recruit-receipts-switch';
import { HubWorldScene } from './hub-world.scene';

/** The list of who can be registered, on a town visit (doc 28 §3.1.17). Where it sits in the entry: `hub-mission-turn-in.spec.ts`. */
useRecruitReceipts(true);
afterEach(() => vi.useRealTimers());

function square({ prepare = async () => true, dialogs = false, running = false, open = 0 } = {}) {
    const offer = vi.fn(async (free: () => boolean) => { expect(free()).toBe(true); });
    const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        registerList: { prepare, offer }, run: { isActive: () => running }, departing: false, dialogBusy: false,
        dialogService: { hasOpenDialogs: () => dialogs },
        openReceipts: { choices: () => Array.from({ length: open }) },
        storyText: (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key),
    });
    const call = (name: string, ...args: unknown[]) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[name].apply(scene, args);
    return { offer, call, enter: (alive = true) => call('offerRegistering', () => alive) as Promise<void> };
}

describe('the list on a town visit', () => {
    it('opens when it has somebody new', async () => {
        const s = square();
        await s.enter();
        expect(s.offer).toHaveBeenCalledOnce();
    });

    it.each([
        ['nobody new', square({ prepare: async () => false }), true],
        ['another dialog up', square({ dialogs: true }), true],
        ['a run already on', square({ running: true }), true],
        ['a square already left', square(), false],
    ])('stays closed with %s', async (_what, s, alive) => {
        await s.enter(alive);
        expect(s.offer).not.toHaveBeenCalled();
    });

    it('does not open late over a player who walked on', async () => {
        vi.useFakeTimers();
        const s = square({ prepare: () => new Promise(() => undefined) });
        const entry = s.enter();
        await vi.advanceTimersByTimeAsync(BALANCE.registerListWaitMs);
        await entry;
        expect(s.offer).not.toHaveBeenCalled();
    });
});

describe('Chansey\'s prompt', () => {
    const team = { key: 'team', labelKey: 'desk' };

    it('says how many can be registered, and only hers does', () => {
        const s = square({ open: 5 });
        expect(s.call('stationPromptLabel', team)).toBe('story.square.station.team_open:{"label":"desk","count":5}');
        expect(s.call('stationPromptLabel', { key: 'storage', labelKey: 'storage' })).toBe('storage');
        expect(square().call('stationPromptLabel', team)).toBe('desk');
    });
});
