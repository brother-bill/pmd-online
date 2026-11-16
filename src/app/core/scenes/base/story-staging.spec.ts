import { describe, expect, it } from 'vitest';
import type { StoryLine } from '../../../features/story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../../features/story/lib/story-script';
import { castLines, sceneLine, STORY_LIGHT_TINTS } from './story-staging';
import {
    ACT2_SQUARE_CAST,
    ACT2_SQUARE_LINES,
    RASCAL_CHASE_CHOICE,
    playRascalChaseOffer,
    type Act2SquareContext,
} from '../../../features/town/scenes/hub-world/act2-square-cutscenes';
import { ACT2_LANDING_LINES } from '../../../features/town/scenes/district/act2-landing-cutscenes';
import { ACT2_CAFE_LINES } from '../../../features/town/scenes/district/act2-cafe-cutscene';
import { CHIME_GUEST } from '../../../features/dungeon/scenes/story-guests';
import en from '../../../../../public/i18n/en.json';

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal' };
const script = () => new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER });

const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);

/** Every line table Act 2's town scenes speak. */
function allTables(): { key: string }[] {
    const groups: Record<string, readonly { key: string }[]>[] = [...Object.values(ACT2_SQUARE_LINES), ...Object.values(ACT2_LANDING_LINES), ACT2_CAFE_LINES];
    return [...groups.flatMap(group => Object.values(group).flat()), ...CHIME_GUEST.joinLines];
}

describe('the story staging kit', () => {
    it('resolves a line table: the cast by id, the hero and Partner live, the narrator bare', () => {
        const lines = castLines(script(), ACT2_SQUARE_CAST, species => `[${species}]`)([
            sceneLine('nib')('a'),
            sceneLine('sableye')('b'),
            sceneLine('partner')('c'),
            sceneLine('narrator')('d'),
            sceneLine('nobody')('e'),
        ]);
        expect(lines.map(line => line.speaker?.name ?? null)).toEqual(['Nib', '[Sableye]', 'Pal', null, null]);
        expect(lines.map(line => line.text)).toEqual(['a', 'b', 'c', 'd', 'e']);
    });

    it('lights dawn, dusk and night with at least one tint each', () => {
        for (const light of ['dawn', 'dusk', 'night'] as const) expect(STORY_LIGHT_TINTS[light].length).toBeGreaterThan(0);
    });
});

describe("Act 2's town scenes (doc 68 §2.2 to §2.4)", () => {
    it('speaks only keys en.json has, under story.*', () => {
        for (const line of allTables()) {
            expect(line.key.startsWith('story.'), line.key).toBe(true);
            expect(typeof lookup(line.key), line.key).toBe('string');
        }
        for (const prompt of [RASCAL_CHASE_CHOICE.heistPrompt, RASCAL_CHASE_CHOICE.offerPrompt]) {
            expect(typeof lookup(prompt)).toBe('string');
            for (const option of RASCAL_CHASE_CHOICE.options) expect(typeof lookup(`${prompt}-opt.${option}`)).toBe('string');
        }
    });

    it('writes no em dash in any Act 2 line', () => {
        const act2 = JSON.stringify((en as { story: { act2: unknown; keeper: Record<string, unknown> } }).story.act2);
        expect(act2).not.toContain('—');
        for (const keeper of ['ho-oh', 'celebi', 'latias', 'latios']) {
            expect(JSON.stringify((en as { story: { keeper: Record<string, unknown> } }).story.keeper[keeper])).not.toContain('—');
        }
    });

    it('says the doc\'s lines for Team Alakazam (doc 68 §2.2, A2-0b)', () => {
        expect(lookup('story.act2.alakazam.11')).toBe('Go and see. Report back. Use full sentences.');
        expect(ACT2_SQUARE_LINES.teamAlakazam.arrive[0].who).toBe('alakazam');
    });

    it('the chase offer starts the chase only on a "go"', async () => {
        const said: StoryLine[][] = [];
        const ctx = (answer: Record<string, string>) =>
            ({
                script: script(),
                speciesName: (species: string) => species,
                say: async (lines: (string | StoryLine)[]) => {
                    said.push(lines as StoryLine[]);
                    return lines.some(line => typeof line !== 'string' && line.choice) ? answer : {};
                },
            }) as unknown as Act2SquareContext;
        expect(await playRascalChaseOffer(ctx({ [RASCAL_CHASE_CHOICE.id]: 'go' }))).toBe('go');
        expect(await playRascalChaseOffer(ctx({ [RASCAL_CHASE_CHOICE.id]: 'later' }))).toBe('later');
        // A box closed without an answer is never a "go".
        expect(await playRascalChaseOffer(ctx({}))).toBe('later');
        expect(said[0][0].choice?.id).toBe(RASCAL_CHASE_CHOICE.id);
    });
});
