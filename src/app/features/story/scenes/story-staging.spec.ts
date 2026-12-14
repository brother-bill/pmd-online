import { describe, expect, it } from 'vitest';
import type { StoryLine } from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../lib/story-script';
import { castLines, sceneChorus, sceneLine, STORY_LIGHT_TINTS, wholePixelCoverScale } from './story-staging';
import {
    ACT2_SQUARE_CAST,
    ACT2_SQUARE_LINES,
    RASCAL_CHASE_CHOICE,
    playRascalChaseOffer,
    type Act2SquareContext,
} from '../../town/scenes/hub-world/act2-square-cutscenes';
import { ACT3_SQUARE_LINES } from '../../town/scenes/hub-world/act3-square-cutscenes';
import { ACT2_LANDING_LINES } from '../../town/scenes/district/act2-landing-cutscenes';
import { ACT2_CAFE_LINES } from '../../town/scenes/district/act2-cafe-cutscene';
import { CHIME_GUEST, isStoryGuestLine } from '../../dungeon/scenes/story-guests';
import en from '../../../../../public/i18n/en.json';

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal' };
const script = () => new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER });

const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);

/** Every line table Act 2's town scenes speak. */
function allTables(): { key: string }[] {
    const groups: Record<string, readonly { key: string }[]>[] = [...Object.values(ACT2_SQUARE_LINES), ...Object.values(ACT2_LANDING_LINES), ACT2_CAFE_LINES];
    return [...groups.flatMap(group => Object.values(group).flat()), ...CHIME_GUEST.joinLines.filter(isStoryGuestLine)];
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

    it('resolves a cut-off line\'s new speaker as it resolves who says it, and leaves it off a line with none', () => {
        const cast = { ...ACT2_SQUARE_CAST, quiet: { species: 'Sableye', dexNo: 302, name: '▯▯▯' } };
        const lines = castLines(script(), cast, species => `[${species}]`)([
            { ...sceneLine('sableye')('a'), cutOff: 'quiet' },
            { ...sceneLine('sableye')('b'), cutOff: 'narrator' },
            sceneLine('sableye')('c'),
        ]);
        expect(lines[0].speaker).toMatchObject({ name: '[Sableye]', who: 'sableye' });
        expect(lines[0].cutOff).toMatchObject({ dexNo: 302, name: '▯▯▯', who: 'quiet' });
        expect(lines[0].text).toBe('a');
        // The narrator is nobody to cut to.
        expect(lines[1].cutOff).toBeUndefined();
        expect('cutOff' in lines[2]).toBe(false);
    });

    it('resolves a chorus: every face in its order and coat, the line once, nobody alone', () => {
        const cast = { ...ACT2_SQUARE_CAST, purple: { species: 'Kecleon', dexNo: 352, variant: { variantId: '0001' } } };
        const [line] = castLines(script(), cast, species => `[${species}]`)([
            sceneChorus(['hero', 'partner', 'narrator', 'nib', 'nobody', 'purple'])('oath', 'Happy'),
        ]);
        expect(line.text).toBe('oath');
        expect(line.speaker).toBeUndefined();
        expect(line.chorus?.map(member => [member.name, member.who, member.emotion])).toEqual([
            ['Hero', 'hero', 'Happy'],
            ['Pal', 'partner', 'Happy'],
            ['Nib', 'nib', 'Happy'],
            ['[Kecleon]', 'purple', 'Happy'],
        ]);
        expect(line.chorus?.[3].variant).toEqual({ variantId: '0001' });
    });

    it('says a chorus with nobody to draw as narration', () => {
        const [line] = castLines(script(), ACT2_SQUARE_CAST, species => species)([sceneChorus(['narrator', 'nobody'])('d')]);
        expect(line).toEqual({ text: 'd' });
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
        expect(lookup('story.act2.alakazam.11')).toBe('Go, then. See for me.\nReport back when you are done.\nUse full sentences.');
        expect(ACT2_SQUARE_LINES.teamAlakazam.arrive[0].who).toBe('alakazam');
    });

    it('the chase offer starts the chase only on a "go"', async () => {
        const said: StoryLine[][] = [];
        // The offer stages the Partner (`playSquareReask`); a sprite that never
        // loads leaves the choice and its lines to play alone, which is all
        // this case reads. The stage itself is `square-reask-cutscene.spec.ts`'s.
        const ctx = (answer: Record<string, string>) =>
            ({
                script: script(),
                speciesName: (species: string) => species,
                stage: { ensureLoaded: async () => undefined, spawn: async () => null, remove: () => undefined },
                director: { emote: async () => undefined },
                playerSprite: { x: 100, y: 100 },
                waypoint: () => ({ x: 100, y: 20 }),
                reducedMotion: () => true,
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
        expect(said[1].map(line => line.text)).toEqual(ACT2_SQUARE_LINES.offer.go.map(line => line.key));
        expect(said[3].map(line => line.text)).toEqual(ACT2_SQUARE_LINES.offer.later.map(line => line.key));
    });

    it('every "later" ends on where the run waits: the Story tab at the Dungeon Gate (R74)', () => {
        for (const lines of [ACT2_SQUARE_LINES.heist.later, ACT2_SQUARE_LINES.offer.later, ACT3_SQUARE_LINES.climb.later]) {
            const last = lines[lines.length - 1];
            expect(last.who).toBe('partner');
            const text = String(lookup(last.key));
            expect(text).toContain('Story tab');
            expect(text).toContain(String(lookup('story.square.station.gate')));
        }
    });

    it('the chase offer in a party says the company line and asks nothing', async () => {
        const said: StoryLine[] = [];
        const ctx = {
            script: script(),
            speciesName: (species: string) => species,
            stage: { ensureLoaded: async () => undefined, spawn: async () => null, remove: () => undefined },
            director: { emote: async () => undefined },
            playerSprite: { x: 100, y: 100 },
            waypoint: () => ({ x: 100, y: 20 }),
            reducedMotion: () => true,
            say: async (lines: (string | StoryLine)[]) => {
                said.push(...(lines as StoryLine[]));
                return { [RASCAL_CHASE_CHOICE.id]: 'go' };
            },
        } as unknown as Act2SquareContext;
        expect(await playRascalChaseOffer(ctx, { company: true })).toBe('later');
        expect(said.map(line => line.text)).toEqual(ACT2_SQUARE_LINES.offer.company.map(line => line.key));
        expect(said.some(line => line.choice)).toBe(false);
    });
});

describe('wholePixelCoverScale', () => {
    const painting = { width: 320, height: 180 };
    /** Canvas pixels per painting pixel: what the screen actually draws. */
    const onScreen = (camera: { width: number; height: number; zoom: number }) => wholePixelCoverScale(camera, painting) * camera.zoom;

    it('draws a 16:9 view at exactly six canvas pixels a painting pixel, at any camera zoom', () => {
        for (const zoom of [1, 2, 3, 1.5]) expect(onScreen({ width: 1920, height: 1080, zoom })).toBeCloseTo(6, 9);
    });

    it('rounds a wider view up to the next whole number, so the painting still covers it', () => {
        // 2640 / 320 = 8.25: drawn at 9, never 8.25.
        const camera = { width: 2640, height: 1080, zoom: 2 };
        expect(onScreen(camera)).toBeCloseTo(9, 9);
        expect(painting.width * onScreen(camera)).toBeGreaterThanOrEqual(camera.width);
        expect(painting.height * onScreen(camera)).toBeGreaterThanOrEqual(camera.height);
    });

    it('never draws below one canvas pixel a painting pixel', () => {
        expect(onScreen({ width: 160, height: 90, zoom: 1 })).toBe(1);
    });
});
