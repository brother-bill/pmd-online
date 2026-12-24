import { StoryScript, speakerOf } from './story-script';
import type { StoryScriptCast, StoryTranslator } from './story-script';
import { lookForm } from '../../../shared/lib/pokemon-data';
import { speciesFormVariant } from '../../../shared/lib/sprites/sprite-variant';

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
                'story.x.1.species_pikachu': 'pika-specific line',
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

    it('a form speaks with its own face, not its usual form\'s (player report 2026-12-24, Alolan Marowak)', () => {
        const script = new StoryScript(translator({}), {
            hero: { ...cast.hero, species: 'Marowak-Alola', dexNo: 105 },
            partner: { ...cast.partner, species: 'Lilligant-Hisui', dexNo: 549, shiny: true },
        });
        expect(script.hero('story.x.1').speaker?.variant).toEqual({ variantId: '0001' });
        expect(script.partner('story.x.1').speaker?.variant).toEqual({ shiny: true, variantId: '0001' });
        const line = script.chorus(['hero', 'partner'], 'story.x.1');
        expect(line.chorus?.map(who => who.variant)).toEqual([{ variantId: '0001' }, { shiny: true, variantId: '0001' }]);
        // Anyone else on stage the same: nothing here knows it is the player's own.
        expect(script.as({ species: 'Marowak-Alola', dexNo: 105, name: 'Marowak' })('story.x.1').speaker?.variant)
            .toEqual({ variantId: '0001' });
    });

    it('a cast member speaks in the form it arrived as, its look, and the forme it is kept in', () => {
        const face = (who: Partial<StoryScriptCast['hero']>) =>
            new StoryScript(translator({}), { ...cast, hero: { ...cast.hero, ...who } }).hero('story.x.1').speaker?.variant;
        expect(face({ species: 'Unown', dexNo: 201, arrivedAs: { name: 'Unown-B' } })).toEqual({ variantId: '0001' });
        expect(face({ look: 1 })).toEqual({ variantId: lookForm({ species: 'Charmander', look: 1 }) });
        expect(face({ species: 'Meloetta', dexNo: 648, forme: 'Pirouette', moves: ['Relic Song'] }))
            .toEqual({ variantId: speciesFormVariant('Meloetta-Pirouette') });
        // The move that keeps it is gone, so it is back in its base forme.
        expect(face({ species: 'Meloetta', dexNo: 648, forme: 'Pirouette', moves: [] })).toBeUndefined();
    });

    it('a fixed coat wins over what the species says', () => {
        const script = new StoryScript(translator({}), cast);
        const fixed = script.as({ species: 'Marowak-Alola', dexNo: 105, name: 'Marowak', variant: { variantId: '0002' } });
        expect(fixed('story.x.1').speaker?.variant).toEqual({ variantId: '0002' });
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

    it('a cast member in a forme of its own speaks with that forme\'s face', () => {
        const who = (species: string, dexNo: number, more: object = {}) => ({ species, dexNo, name: species, ...more });
        for (const [species, dexNo] of [['Meowstic-F', 678], ['Indeedee-F', 876], ['Basculegion-F', 902], ['Oinkologne-F', 916]] as const) {
            expect(speakerOf(who(species, dexNo), 'Normal').variant).toEqual({ variantId: '0000/0000/0002' });
            expect(speakerOf(who(species, dexNo, { shiny: true }), 'Normal').variant)
                .toEqual({ variantId: '0000/0000/0002', shiny: true });
        }
        expect(speakerOf(who('Meowstic', 678), 'Normal')).not.toHaveProperty('variant');
        // An NPC's fixed coat is still its own.
        expect(speakerOf(who('Kecleon', 352, { variant: { variantId: '0001' } }), 'Normal').variant).toEqual({ variantId: '0001' });
    });
});
