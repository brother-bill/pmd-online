import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { StoryScript } from '../../../story/lib/story-script';
import type { SceneLine } from '../../../story/scenes/story-staging';
import { ACT4_SQUARE_CAST, ACT4_SQUARE_LINES, ACT4_SQUARE_VOICES, act4SquareLines } from './act4-square-cutscenes';

/**
 * Who says each line of Act 4's epilogue (A4-7a to A4-7d, doc 71), and of
 * the scene before it, A4-6b "Three seats" (point 170 in the story browser
 * on 2026-11-28, the owner's R6 point).
 *
 * Every line somebody SAYS has a speaker, so the box draws the portrait
 * frame: a face, or the "?" face for a voice with no single face (A4-7a's
 * "Everyone, together.", a narrator line until R6). A line nobody says (the
 * place described, a stage direction) stays narration and gets no frame:
 * the list below pins those, so a new unattributed line is a choice.
 */
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const EN = JSON.parse(readFileSync(join(nodeProcess?.cwd() ?? '', 'public/i18n/en.json'), 'utf8')) as Record<string, unknown>;

function english(key: string): string | undefined {
    let at: unknown = EN;
    for (const part of key.split('.')) at = at && typeof at === 'object' ? (at as Record<string, unknown>)[part] : undefined;
    return typeof at === 'string' ? at : undefined;
}

const hero = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const partner = { species: 'Eevee', dexNo: 133, name: 'Partner' };
const script = new StoryScript({ instant: (key: string) => english(key) ?? key }, { hero, partner }, { nib: 'Inky' });
const say = act4SquareLines(script, species => species);

const SCENES = ['threeSeats', 'names', 'post', 'evensong', 'well'] as const;
const tables = (scene: (typeof SCENES)[number]): readonly SceneLine[][] =>
    Object.values(ACT4_SQUARE_LINES[scene]) as unknown as SceneLine[][];

/** The lines nobody says: the place, what someone does, a sound. */
const NARRATION = [
    'story.act4.three-seats.open.1',
    'story.act4.three-seats.open.2',
    'story.act4.three-seats.open.3',
    'story.act4.three-seats.open.4',
    'story.act4.three-seats.3',
    'story.act4.three-seats.close.1',
    'story.act4.three-seats.close.2',
    'story.act4.names.open.1',
    'story.act4.names.open.2',
    'story.act4.names.3',
    'story.act4.post.open.1',
    'story.act4.post.open.2',
    'story.act4.post.forgive.2',
    'story.act4.post.blame.2',
    'story.act4.post.silent.1',
    'story.act4.post.5',
    'story.act4.post.close.1',
    'story.act4.evensong.open.1',
    'story.act4.evensong.open.2',
    'story.act4.evensong.lane.1',
    'story.act4.evensong.lane.1b',
    'story.act4.evensong.lane.2',
    'story.act4.evensong.darkrai.1',
    'story.act4.evensong.step.0',
    'story.act4.evensong.tower.1',
    'story.act4.evensong.river.1',
    'story.act4.well.open.1',
    'story.act4.well.open.2',
    'story.act4.well.close.1',
];

describe('Act 4 epilogue: every spoken line shows who says it', () => {
    it('A4-7a: Nib’s name is said by Everyone, with the "?" face and a name', () => {
        const [ampharos, everyone, nameplate] = say(ACT4_SQUARE_LINES.names.call);
        expect(ampharos.speaker).toMatchObject({ dexNo: ACT4_SQUARE_CAST.ampharos.dexNo, name: 'Ampharos' });
        expect(everyone.speaker).toEqual({ name: 'Everyone' });
        expect(everyone.speaker?.dexNo).toBeUndefined();
        expect(nameplate.speaker).toBeUndefined();
    });

    it('keeps the line itself: the same key and the same English', () => {
        expect(ACT4_SQUARE_LINES.names.call[1]).toEqual({ who: 'everyone', key: 'story.act4.names.2' });
        expect(english('story.act4.names.2')).toBe('(Everyone, together.) Nib.');
        expect(say(ACT4_SQUARE_LINES.names.call)[1].text).toBe('(Everyone, together.) Nib.');
    });

    it('names every voice in all three packs', () => {
        for (const lang of ['en', 'es', 'ja']) {
            const pack = JSON.parse(readFileSync(join(nodeProcess?.cwd() ?? '', `public/i18n/${lang}.json`), 'utf8')) as {
                story: { speaker?: Record<string, string>; box: Record<string, string> };
            };
            for (const key of Object.values(ACT4_SQUARE_VOICES)) {
                expect(pack.story.speaker?.[key.split('.').at(-1)!], `${lang} ${key}`).toBeTruthy();
            }
            expect(pack.story.box['speaker'], lang).toContain('{{name}}');
        }
    });

    it('every speaker id resolves: the cast, the pair, a voice or the narrator, never a gap', () => {
        const known = new Set<string>(['hero', 'partner', 'narrator', ...Object.keys(ACT4_SQUARE_CAST), ...Object.keys(ACT4_SQUARE_VOICES)]);
        for (const scene of SCENES) {
            for (const line of tables(scene).flat()) expect(known.has(line.who), `${scene}: ${line.who} (${line.key})`).toBe(true);
        }
    });

    it('only narration is unattributed, and every other line has a speaker with a name', () => {
        const unattributed: string[] = [];
        for (const scene of SCENES) {
            for (const table of tables(scene)) {
                for (const [i, line] of say(table).entries()) {
                    if (!line.speaker) unattributed.push(table[i].key);
                    else expect(line.speaker.name, table[i].key).toBeTruthy();
                }
            }
        }
        expect(unattributed).toEqual(NARRATION);
    });

    it('every key has an English line', () => {
        for (const scene of SCENES) {
            for (const line of tables(scene).flat()) expect(english(line.key), line.key).toBeTruthy();
        }
    });
});
