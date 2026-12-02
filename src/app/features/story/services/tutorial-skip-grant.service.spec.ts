import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TUTORIAL_SKIP_GRANT_FLAG, TutorialSkipGrantService, tutorialSkipItemGrantId } from './tutorial-skip-grant.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../core/services/save/save.service';
import { TUTORIAL_FLOOR, TUTORIAL_REWARD } from '../config/tutorial.config';
import { tutorialExperience, tutorialHaul } from '../config/tutorial-haul';
import { BALANCE } from '../../../shared/config/balance.config';
import { levelForXp, xpForLevel } from '../../../shared/lib/xp-engine/xp-engine';

interface Row { id: string; level: number; xp: number }

/** A save in memory: flags, a two-member roster, money, RP and a grant ledger keyed on grant id. */
function setup(flags: Record<string, boolean>, roster: Row[] = [
    { id: 'hero', level: BALANCE.starterLevel, xp: xpForLevel(BALANCE.starterLevel) },
    { id: 'partner', level: BALANCE.starterLevel, xp: xpForLevel(BALANCE.starterLevel) },
]) {
    const state = { flags: { ...flags }, money: 0, rp: 0, roster: roster.map(r => ({ ...r })), bag: {} as Record<string, number> };
    const ledger = new Set<string>();
    const grant = vi.fn(async ({ id, itemId, qty }: { id: string; itemId: string; qty?: number }) => {
        if (ledger.has(id)) return 'already-granted';
        ledger.add(id);
        state.bag[itemId] = (state.bag[itemId] ?? 0) + (qty ?? 1);
        return 'bag';
    });
    const save = {
        getProfile: vi.fn(async () => ({ storyFlags: { ...state.flags }, heroRosterId: 'hero', partnerRosterId: 'partner' })),
        getRoster: vi.fn(async () => state.roster.map(r => ({ ...r }))),
        updateRosterEntry: vi.fn(async (id: string, patch: Partial<Row>) => {
            Object.assign(state.roster.find(r => r.id === id)!, patch);
        }),
        claimStoryReward: vi.fn(async (flag: string, money: number, rp: number) => {
            if (state.flags[flag]) return { claimed: false, crossed: [] };
            state.flags[flag] = true;
            state.money += money;
            state.rp += rp;
            return { claimed: true, crossed: [] };
        }),
    };
    TestBed.configureTestingModule({ providers: [
        { provide: ItemGrantService, useValue: { grant } },
        { provide: SaveService, useValue: save },
    ] });
    return { service: TestBed.inject(TutorialSkipGrantService), state, grant, save };
}

afterEach(() => TestBed.resetTestingModule());

describe('TutorialSkipGrantService', () => {
    it('hands a skipper everything the tutorial gives, once', async () => {
        const { service, state } = setup({});
        expect(await service.settle(() => true, { skipping: true })).toBe(true);
        for (const id of TUTORIAL_FLOOR.items) expect(state.bag[id]).toBe(1);
        for (const m of TUTORIAL_REWARD.materials) expect(state.bag[m.itemId]).toBe(m.qty);
        expect(state.money).toBe(TUTORIAL_REWARD.money);
        expect(state.rp).toBe(TUTORIAL_REWARD.rp);
        const haul = tutorialHaul();
        expect(state.roster.find(r => r.id === 'hero')).toMatchObject({ xp: haul.starterXp, level: haul.starterLevel });
        expect(state.roster.find(r => r.id === 'partner')).toMatchObject({ xp: haul.partnerXp, level: haul.partnerLevel });
        expect(state.flags[TUTORIAL_SKIP_GRANT_FLAG]).toBe(true);

        // A second pass, a reload, another Play: nothing doubles.
        const paid = () => JSON.stringify({ money: state.money, rp: state.rp, bag: state.bag, roster: state.roster });
        const before = paid();
        state.flags['tutorial-skipped'] = true;
        expect(await service.settle(() => true)).toBe(true);
        expect(await service.settle(() => true, { skipping: true })).toBe(true);
        expect(paid()).toBe(before);
    });

    it('brings a skipper up to the level a tutorial player leaves at', () => {
        // The floor's two kills at the authored yield level take the leader
        // past its first level, as playing it does.
        expect(levelForXp(tutorialExperience(BALANCE.starterLevel, true))).toBeGreaterThan(BALANCE.starterLevel);
        expect(tutorialExperience(BALANCE.starterLevel, false)).toBeGreaterThan(xpForLevel(BALANCE.starterLevel));
    });

    it('pays a save that skipped before the grant existed on its next load', async () => {
        const { service, state } = setup({ 'tutorial-skipped': true });
        expect(await service.settle(() => true)).toBe(true);
        expect(state.bag['reviver_seed']).toBe(1);
        expect(state.bag['oran_berry']).toBe(1);
        expect(state.money).toBe(TUTORIAL_REWARD.money);
        expect(state.flags[TUTORIAL_SKIP_GRANT_FLAG]).toBe(true);
    });

    it('owes nothing to a save that never skipped, or that played the rescue through', async () => {
        const saves: Record<string, boolean>[] = [{}, { 'tutorial-skipped': true, 'tutorial-child-found': true }];
        for (const flags of saves) {
            const { service, state, grant, save } = setup(flags);
            expect(await service.settle(() => true)).toBe(true);
            expect(grant).not.toHaveBeenCalled();
            expect(save.claimStoryReward).not.toHaveBeenCalled();
            expect(state.flags[TUTORIAL_SKIP_GRANT_FLAG]).toBeUndefined();
            TestBed.resetTestingModule();
        }
    });

    it('grants only the floor items the skip did not already carry out', async () => {
        const { service, grant } = setup({});
        await service.settle(() => true, { skipping: true, carried: { oran_berry: 1, apple_red: 1 } });
        const floorGrants = grant.mock.calls.map(([request]) => request).filter(r => (TUTORIAL_FLOOR.items as readonly string[]).includes(r.itemId));
        expect(floorGrants).toEqual([{ id: tutorialSkipItemGrantId('reviver_seed'), itemId: 'reviver_seed', qty: 1, source: 'generic' }]);
    });

    it('never lowers a Pokémon that has already grown past the tutorial', async () => {
        const { service, state, save } = setup({ 'tutorial-skipped': true }, [
            { id: 'hero', level: 12, xp: xpForLevel(12) },
            { id: 'partner', level: BALANCE.starterLevel, xp: tutorialExperience(BALANCE.starterLevel, false) + 5 },
        ]);
        await service.settle(() => true);
        expect(save.updateRosterEntry).not.toHaveBeenCalled();
        expect(state.roster[0]).toMatchObject({ level: 12 });
    });

    it('stops without stamping the receipt once the save is no longer ours, and finishes on the retry', async () => {
        const { service, state, grant } = setup({ 'tutorial-skipped': true });
        let alive = true;
        grant.mockImplementationOnce(async ({ itemId, qty }) => { alive = false; state.bag[itemId] = qty ?? 1; return 'bag'; });
        expect(await service.settle(() => alive)).toBe(false);
        expect(state.flags[TUTORIAL_SKIP_GRANT_FLAG]).toBeUndefined();
        expect(state.money).toBe(0);
    });
});
