import { describe, expect, it } from 'vitest';
import type { ScenePack } from '@singularity/pmd-contracts';
import { StoryScript } from '../../story/lib/story-script';
import { PackSpeech, PICTURE_MISSING_KEY } from './pack-speech';

/**
 * A pack's words in the box (doc 90 §1.3): our keys through `StoryScript`
 * in the reader's language (the Partner's species line first), the
 * player's own words as written with their language on the line, the three
 * placeholders filled from the reader's save, and each speaker's face.
 */

const english: Record<string, string> = {
    'k.hello': 'Hello, {{player}} of {{team}}.',
    'k.line': 'A line.',
    'k.line_species_eevee': 'An Eevee line.',
    'k.voice': 'The crowd',
};

const script = new StoryScript(
    {
        instant: (key: string, params?: object) => {
            const text = english[key];
            if (text === undefined) return key;
            return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String((params as Record<string, unknown> | undefined)?.[name] ?? ''));
        },
    },
    { hero: { species: 'Pikachu', dexNo: 25, name: 'Pika', shiny: true }, partner: { species: 'Eevee', dexNo: 133, name: 'Vee' } },
);

const cast: ScenePack['cast'] = [
    { id: 'nib', species: 'Bidoof', name: { text: 'Nib' } },
    { id: 'ho', species: 'Ho-Oh', shiny: true },
];

function speech(lang = 'en') {
    return new PackSpeech({ cast, lang }, { script, teamName: 'Team Bright', speciesName: species => `«${species}»` });
}

describe('PackSpeech', () => {
    it('resolves our keys in the reader\'s words with the team name, and leaves them untagged', () => {
        expect(speech().text({ key: 'k.hello' })).toEqual({ text: 'Hello, Pika of Team Bright.' });
    });

    it('shows the player\'s own words as written, fills the three placeholders, and tags their language', () => {
        expect(speech('es').text({ text: '{{player}}, {{partner}} y {{team}}' })).toEqual({ text: 'Pika, Vee y Team Bright', lang: 'es' });
        expect(speech('es').text({ text: 'こんにちは', lang: 'ja' })).toEqual({ text: 'こんにちは', lang: 'ja' });
    });

    it('gives each speaker their face: the leads by role, a cast member by species and name, a voice by name alone', () => {
        const words = speech();
        expect(words.line({ kind: 'line', who: 'hero', say: { key: 'k.line' }, emotion: 'Happy' })).toEqual({
            text: 'A line.',
            speaker: { dexNo: 25, name: 'Pika', emotion: 'Happy', variant: { shiny: true }, species: 'Pikachu', who: 'hero' },
        });
        expect(words.line({ kind: 'line', who: 'cast:nib', say: { text: 'Hi.' } }).speaker).toEqual({ dexNo: 399, name: 'Nib', emotion: 'Normal', species: 'Bidoof', who: 'nib' });
        expect(words.line({ kind: 'line', who: 'cast:ho', say: { text: 'Hi.' } }).speaker).toMatchObject({ dexNo: 250, name: '«Ho-Oh»', variant: { shiny: true } });
        expect(words.line({ kind: 'line', who: { voice: { key: 'k.voice' } }, say: { text: 'Hey!' } }).speaker).toEqual({ name: 'The crowd' });
        expect(words.line({ kind: 'line', who: 'narrator', say: { text: 'Night.' } })).toEqual({ text: 'Night.', lang: 'en' });
    });

    it('tries the Partner\'s species line first, as the story does', () => {
        expect(speech().line({ kind: 'line', who: 'partner', say: { key: 'k.line' } }).text).toBe('An Eevee line.');
    });

    it('marks a thought', () => {
        expect(speech().line({ kind: 'line', who: 'hero', say: { key: 'k.line' }, thought: true }).thought).toBe(true);
    });

    it('builds a choice, a premise and a prompt as box choices keyed by their ids', () => {
        const words = speech();
        expect(words.choice({ kind: 'choice', id: 'c', prompt: { key: 'k.line' }, options: [{ id: 'o', label: { text: 'Go' }, replies: [] }] })).toEqual({
            text: 'A line.',
            choice: { id: 'c', options: [{ key: 'o', label: 'Go', lang: 'en' }] },
        });
        expect(words.premise({ id: 'p', prompt: { text: 'Was it?' }, options: [{ id: 'y', label: { key: 'k.line' } }, { id: 'n', label: { text: 'No' } }], default: 'n' }).choice).toEqual({
            id: 'p',
            options: [{ key: 'y', label: 'A line.' }, { key: 'n', label: 'No', lang: 'en' }],
        });
        expect(words.prompt({ say: { key: 'k.line' }, answer: { key: 'k.line' } }).choice).toEqual({ id: 'prompt', options: [{ key: 'go', label: 'A line.' }] });
    });

    it('says a missing picture with our line, then the picture\'s own words', () => {
        expect(speech().pictureMissing({ text: 'The well at dusk' })).toEqual([{ text: PICTURE_MISSING_KEY }, { text: 'The well at dusk', lang: 'en' }]);
    });
});
