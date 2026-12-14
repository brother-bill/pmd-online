import { describe, expect, it } from 'vitest';
import { StoryScript } from '../../story/lib/story-script';
import { CREDITS_ROLL_ACTS } from '../../story/config/credits-roll.config';
import { STORY_BACKDROPS } from '../../story/scenes/story-backdrops';
import { enNode } from '../../../../testing/en-pack';
import { creditsRollData, type CreditsRollSave } from './keeper-credits';
import type { KeeperCreditsDirection } from './keeper-scene';
import { CREDITS_VOWS } from './keeper-scenes.act4';

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal' };

/** Keys resolve to their English, `{{partner}}` filled in; a missing key comes back as itself. */
const lookup = enNode;
const script = new StoryScript(
    {
        instant: (key: string, params?: object) => {
            const found = lookup(key);
            if (typeof found !== 'string') return key;
            return found.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String((params as Record<string, string>)[name] ?? ''));
        },
    },
    { hero: HERO, partner: PARTNER },
);

const CREDITS: KeeperCreditsDirection['credits'] = {
    between: [
        { who: 'partner', key: 'story.act4.pecharunt.first.credits.3' },
        { who: 'partner', key: 'story.act4.pecharunt.first.credits.5' },
        { who: 'partner', key: 'story.act4.pecharunt.first.credits.7', emotion: 'Happy' },
    ],
    vows: CREDITS_VOWS,
};

function save(beats: readonly string[], choices: Readonly<Record<string, string>>): CreditsRollSave {
    return {
        hasBeat: async beat => beats.includes(beat),
        getChoice: async id => choices[id] ?? null,
    };
}

describe('creditsRollData: what a { credits } rolls, off this client save', () => {
    it("shows each finished act's card, every moment over its scene's painting with the moment as caption", async () => {
        const data = await creditsRollData(CREDITS, save(['act2.complete', 'act3.complete'], {}), script);
        expect(data.acts.map(act => act.title)).toEqual(['Act 2: The Toll', 'Act 3: Not Chosen. Called.']);
        const act3 = data.acts[1]!;
        expect(act3.stills.map(still => still.image)).toEqual([
            STORY_BACKDROPS['door-of-dusk'],
            STORY_BACKDROPS.hideout,
            STORY_BACKDROPS['vast-ice-summit'],
        ]);
        expect(act3.stills[0]!.caption).toBe('At the top of the tower, Pal said no to going home.');
        // Jirachi's floor and the old well have no painting: their stills stand on the dark panel.
        expect(data.acts[0]!.stills.map(still => still.image)).toEqual([STORY_BACKDROPS['sealed-coast-clash'], null, null]);
    });

    it('leaves out an act that is not finished on this save', async () => {
        const data = await creditsRollData(CREDITS, save(['act2.complete'], {}), script);
        expect(data.acts.map(act => act.title)).toEqual(['Act 2: The Toll']);
    });

    it("reads every vow back in the player's own answer, the goodbye's silent question left out", async () => {
        const data = await creditsRollData(CREDITS, save([], { 'vow-1': 'silent', 'vow-2': 'both', 'vow-3': 'count' }), script);
        expect(data.vows).toEqual([
            { ordinal: 1, question: 'Knowing the price now. Would you still have come?', answer: '(Say nothing.)' },
            { ordinal: 2, question: expect.any(String), answer: expect.any(String) },
            { ordinal: 3, question: null, answer: 'Keep count for me.' },
        ]);
        expect(data.vows[1]!.answer).toBe(lookup('story.keeper.arceus.first.vow.ask-opt.both'));
    });

    it('leaves out a vow never answered, or answered with an option the scene no longer offers', async () => {
        const data = await creditsRollData(CREDITS, save([], { 'vow-2': 'gone', 'vow-3': 'thanks' }), script);
        expect(data.vows).toEqual([{ ordinal: 3, question: null, answer: 'Thank you for wishing.' }]);
    });

    it("says the lines between the blocks in the Partner's voice", async () => {
        const data = await creditsRollData(CREDITS, save([], {}), script);
        expect(data.told).toEqual([
            { speaker: 'Pal', text: "So there's this beach." },
            { speaker: 'Pal', text: "And somebody's face-down in the sand, and I'm like, you'd better be breathing." },
            { speaker: 'Pal', text: "…No, it's a good story. It's got a bell in it." },
        ]);
    });

    it('rolls a card for every act it names, a painting for every moment, and only paintings that exist', () => {
        for (const row of CREDITS_ROLL_ACTS) {
            expect(row.paintings).toHaveLength(row.card.momentKeys.length);
            for (const painting of row.paintings) if (painting) expect(STORY_BACKDROPS[painting]).toBeTruthy();
        }
    });
});
