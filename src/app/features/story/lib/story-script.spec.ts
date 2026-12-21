import { partnerVariantKeys, speciesVariantKey, StoryScript } from './story-script';
import type { StoryScriptCast, StoryTranslator } from './story-script';

/** ngx-translate semantics: missing keys resolve to the key itself. */
function translator(table: Record<string, string>): StoryTranslator {
    return {
        instant(key: string, params?: object) {
            const raw = table[key];
            if (raw === undefined) return key;
            return raw.replace(/\{\{(\w+)\}\}/g, (_, name) =>
                String((params as Record<string, unknown>)?.[name] ?? `{{${name}}}`),
            );
        },
    };
}

const cast: StoryScriptCast = {
    hero: { rosterId: 'h1', species: 'Charmander', dexNo: 4, name: 'Charmander' },
    partner: { rosterId: 'p1', species: 'Pikachu', dexNo: 25, name: 'Pikachu' },
};

describe('StoryScript (doc 14 §3 keyed say pipeline)', () => {
    it('resolves keys with {{player}}/{{partner}} injected', () => {
        const script = new StoryScript(
            translator({ 'story.x.1': 'Hi {{player}}, I am {{partner}}!' }),
            cast,
        );
        expect(script.partner('story.x.1').text).toBe('Hi Charmander, I am Pikachu!');
    });

    it('a voice with no single face speaks with a name and no dex number (the "?" face)', () => {
        const script = new StoryScript(
            translator({ 'story.speaker.everyone': 'Everyone', 'story.x.nib': '(Everyone, together.) Nib, {{partner}}.' }),
            cast,
        );
        const everyone = script.voice('story.speaker.everyone');
        const line = everyone('story.x.nib');
        expect(line).toEqual({ text: '(Everyone, together.) Nib, Pikachu.', speaker: { name: 'Everyone' } });
        expect(line.speaker?.dexNo).toBeUndefined();
        // Narration is a different thing: no speaker, so no frame at all.
        expect(script.narrator('story.x.nib').speaker).toBeUndefined();
    });

    it('renders a missing key AS the key so authors see the gap', () => {
        const script = new StoryScript(translator({}), cast);
        expect(script.hero('story.missing.9').text).toBe('story.missing.9');
    });

    it('partner lines prefer the species cute-variant sibling (doc 13 §13)', () => {
        const script = new StoryScript(
            translator({
                'story.x.1': 'base line',
                'story.x.1_species_pikachu': 'pika-specific line',
            }),
            cast,
        );
        expect(script.partner('story.x.1').text).toBe('pika-specific line');
        // …and falls back to the base key for other species
        const other = new StoryScript(
            translator({ 'story.x.1': 'base line' }),
            cast,
        );
        expect(other.partner('story.x.1').text).toBe('base line');
    });

    it('keys a variant as the line\'s sibling, never its child (a pack key cannot be a string and a node)', () => {
        expect(speciesVariantKey('story.x.1', 'Mr. Mime')).toBe('story.x.1_species_mr-mime');
        expect(partnerVariantKeys('story.x.1', 'Pikachu')).toEqual(['story.x.1_species_pikachu']);
    });

    it('an evolved partner falls back to the starter its line is named for, then the plain line (doc 60 §2.1)', () => {
        expect(partnerVariantKeys('story.x.1', 'Charizard')).toEqual(['story.x.1_species_charizard', 'story.x.1_species_charmander']);
        expect(partnerVariantKeys('story.x.1', 'Raichu')).toEqual(['story.x.1_species_raichu', 'story.x.1_species_pikachu']);
        expect(partnerVariantKeys('story.x.1', 'Pichu')).toEqual(['story.x.1_species_pichu', 'story.x.1_species_pikachu']);
        const charizard: StoryScriptCast = { ...cast, partner: { rosterId: 'p1', species: 'Charizard', dexNo: 6, name: 'Charizard' } };
        const table = { 'story.x.1': 'base line', 'story.x.1_species_charmander': 'my tail says yes' };
        expect(new StoryScript(translator(table), charizard).partner('story.x.1').text).toBe('my tail says yes');
        const own = { ...table, 'story.x.1_species_charizard': 'big tail' };
        expect(new StoryScript(translator(own), charizard).partner('story.x.1').text).toBe('big tail');
        // A partner outside the starter lines (Eevee) has no line to fall back on.
        const eevee: StoryScriptCast = { ...cast, partner: { rosterId: 'p1', species: 'Eevee', dexNo: 133, name: 'Eevee' } };
        expect(new StoryScript(translator(table), eevee).partner('story.x.1').text).toBe('base line');
    });

    it('speakers carry portrait dexNo, name, and emotion (direction stays in code)', () => {
        const script = new StoryScript(translator({ 'story.x.1': 'grr' }), cast);
        const boss = script.as({ species: 'Lugia', dexNo: 249, name: 'Lugia' });
        expect(boss('story.x.1', 'Angry').speaker).toEqual({
            dexNo: 249,
            name: 'Lugia',
            emotion: 'Angry',
            species: 'Lugia',
        });
    });

    it('speakers say who they are on stage, for talk staging: the species, and the cast id of the pair', () => {
        const script = new StoryScript(translator({}), cast);
        expect(script.hero('story.x.1').speaker).toEqual(expect.objectContaining({ who: 'hero', species: cast.hero.species }));
        expect(script.partner('story.x.1').speaker).toEqual(expect.objectContaining({ who: 'partner', species: cast.partner.species }));
        expect(script.as({ species: 'Lugia', dexNo: 249, name: 'Lugia' })('story.x.1').speaker).not.toHaveProperty('who');
    });

    it('a shiny cast member speaks with the shiny face', () => {
        const shiny: StoryScriptCast = {
            hero: { ...cast.hero, shiny: true },
            partner: { ...cast.partner, shiny: true },
        };
        const script = new StoryScript(translator({}), shiny);
        expect(script.hero('story.x.1').speaker?.variant).toEqual({ shiny: true });
        expect(script.partner('story.x.1', 'Happy').speaker).toEqual({
            dexNo: 25, name: 'Pikachu', emotion: 'Happy', variant: { shiny: true }, species: 'Pikachu', who: 'partner',
        });
        expect(new StoryScript(translator({}), cast).hero('story.x.1').speaker).not.toHaveProperty('variant');
    });

    it('choices pull option labels from the -opt sibling subtree (doc 14 §4)', () => {
        const script = new StoryScript(
            translator({
                'story.x.q': 'What do you remember?',
                'story.x.q-opt.name': 'My name.',
                'story.x.q-opt.nothing': 'Nothing.',
            }),
            cast,
        );
        const line = script.choice('tone-1', 'story.x.q', ['name', 'nothing'], cast.partner);
        expect(line.text).toBe('What do you remember?');
        expect(line.choice).toEqual({
            id: 'tone-1',
            options: [
                { key: 'name', label: 'My name.' },
                { key: 'nothing', label: 'Nothing.' },
            ],
        });
    });
});
