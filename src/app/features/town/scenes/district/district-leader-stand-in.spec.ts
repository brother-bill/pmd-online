import { describe, expect, it } from 'vitest';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import type { StoryScript } from '../../../story/lib/story-script';
import { LandingScene } from './landing.scene';

/**
 * A map's scene on a save with no Partner: the leader fills both slots
 * (`DistrictScene.buildLeaderStandInScript`), in its own form and coat.
 */

const LEADER: PmdRosterEntry = {
    id: 'lead', species: 'Charmander', dexNo: 4, level: 5, xp: 0, moves: [], partySlot: 0, isBossRecruit: false,
    recruitedAt: '2026-12-24T00:00:00.000Z',
};

function build(leader: PmdRosterEntry | undefined): Promise<StoryScript | null> {
    const scene = Object.assign(Object.create(LandingScene.prototype), {
        save: { getLeader: async () => leader },
        storyState: { memberName: (entry: PmdRosterEntry) => entry.species, protagonistName: async () => 'Ash', storyParams: async () => ({}) },
        trans: { instant: (key: string) => key },
    }) as { buildLeaderStandInScript(): Promise<StoryScript | null> };
    return scene.buildLeaderStandInScript();
}

describe('DistrictScene: the leader stands in for both leads', () => {
    it.each<[string, Partial<PmdRosterEntry>, object]>([
        ['Marowak-Alola', { species: 'Marowak-Alola', dexNo: 105 }, { variantId: '0001' }],
        ['an arrived Unown-B', { species: 'Unown', dexNo: 201, arrivedAs: { id: 'unownb', name: 'Unown-B' } }, { variantId: '0001' }],
        ['a shiny in alternate colors', { species: 'Bulbasaur', dexNo: 1, look: 1, shiny: true }, { shiny: true, variantId: '0001' }],
    ])('%s speaks and stands in its own look', async (_name, look, face) => {
        const leader = { ...LEADER, ...look };
        const script = (await build(leader))!;
        expect(script.hero('story.x.1').speaker?.variant).toEqual(face);
        expect(script.partner('story.x.1').speaker?.variant).toEqual(face);
        expect(spriteVariantFor(script.cast.hero)).toEqual(spriteVariantFor(leader));
        expect(spriteVariantFor(script.cast.partner)).toEqual(spriteVariantFor(leader));
    });

    it("speaks under the story's protagonist name, not the leader's own", async () => {
        const script = (await build({ ...LEADER, nickname: 'Rio' }))!;
        expect(script.hero('story.x.1').speaker).toMatchObject({ name: 'Ash', species: 'Charmander' });
    });

    it('has no script on a save with no leader', async () => {
        expect(await build(undefined)).toBeNull();
    });
});
