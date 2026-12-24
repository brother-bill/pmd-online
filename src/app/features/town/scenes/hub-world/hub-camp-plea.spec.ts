import { describe, expect, it, vi } from 'vitest';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { HubWorldScene } from './hub-world.scene';

/**
 * The homeless recruit's plea (doc 65 §3) is said with the recruit's own
 * face: its form's portrait and its coat, never the plain species'.
 *
 * Driven through the prototype, as `hub-festival-push.spec.ts` does: a real
 * HubWorldScene needs a Phaser game.
 */

const RECRUIT: PmdRosterEntry = {
    id: 'new', species: 'Bulbasaur', dexNo: 1, level: 5, xp: 0, moves: [], partySlot: -1, isBossRecruit: false,
    recruitedAt: '2026-12-24T00:00:00.000Z',
};

async function plea(look: Partial<PmdRosterEntry>) {
    const recruit = { ...RECRUIT, ...look };
    const said: (string | StoryLine)[] = [];
    const report = vi.fn();
    const markAsked = vi.fn(async () => undefined);
    const scene = Object.assign(Object.create(HubWorldScene.prototype), {
        scene: { isActive: () => true },
        cutsceneActive: false,
        dialogBusy: false,
        dialogService: { hasOpenDialogs: () => false },
        camps: { nextPlea: async () => recruit, markAsked },
        save: { getLeader: async () => undefined },
        storyState: { speciesName: (species: string) => species, memberName: (entry: PmdRosterEntry) => entry.species },
        trans: { instant: (key: string) => key },
        storyText: (key: string) => key,
        sayStory: async (lines: (string | StoryLine)[]) => void said.push(...lines),
        crashReports: { ...fakeCrashReports(), reportRejection: () => report },
    }) as { maybeAskForHome(): Promise<void> };
    await scene.maybeAskForHome();
    expect(report).not.toHaveBeenCalled();
    expect(markAsked).toHaveBeenCalledWith(recruit);
    return said;
}

const speakersOf = (lines: (string | StoryLine)[]) =>
    lines.flatMap(line => (typeof line === 'string' || !line.speaker ? [] : [line.speaker]));

describe('HubWorldScene: the plea for a home', () => {
    it.each<[string, Partial<PmdRosterEntry>, object]>([
        ['Marowak-Alola', { species: 'Marowak-Alola', dexNo: 105 }, { variantId: '0001' }],
        ['an arrived Unown-B', { species: 'Unown', dexNo: 201, arrivedAs: { id: 'unownb', name: 'Unown-B' } }, { variantId: '0001' }],
        ['alternate colors', { look: 1 }, { variantId: '0001' }],
        ['a shiny in alternate colors', { look: 1, shiny: true }, { shiny: true, variantId: '0001' }],
        ['a plain shiny', { shiny: true }, { shiny: true }],
    ])('%s asks with its own face on every line', async (_name, look, face) => {
        const speakers = speakersOf(await plea(look));
        expect(speakers.map(speaker => speaker.emotion)).toEqual(['Worried', 'Sad', 'Normal']);
        expect(speakers.map(speaker => speaker.variant)).toEqual([face, face, face]);
    });

    it('a recruit in its usual look asks for no variant', async () => {
        const speakers = speakersOf(await plea({}));
        expect(speakers).toHaveLength(3);
        for (const speaker of speakers) expect(speaker).not.toHaveProperty('variant');
    });
});
