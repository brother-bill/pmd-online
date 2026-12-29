import { describe, expect, it } from 'vitest';
import { LOG_TONE_GLYPHS, dungeonLogView } from './dungeon-log-view';
import { entityRef, logLine } from '../../../../shared/lib/log-line/log-line';
import { logText } from '../../../../../testing/log-text';

/** One log row as the chat widget draws it (doc 69 §5.2, ticket H8). */
describe('dungeonLogView (doc 69 §5.2, H8)', () => {
    const translate = (key: string, params?: Record<string, string | number>) => logText(key, params);

    it('keeps the plain sentence as the name, and splits out the named Pokémon by side', () => {
        const line = logLine('dungeon.log.combat.took-damage', {
            name: entityRef('self', 'Pikachu'),
            damage: 3,
            hp: 4,
            maxHp: 7,
        });
        const view = dungeonLogView(line, translate);
        expect(view.tone).toBe('hurt');
        expect(view.text).toContain('Pikachu');
        expect(view.segments.map(s => s.text).join('')).toBe(view.text);
        expect(view.segments).toContainEqual({ kind: 'entity', text: 'Pikachu', side: 'self' });
        expect(view.segments.some(s => s.kind === 'number' && s.text === '3')).toBe(true);
    });

    it('a foe taking the same hit is a hit, not a hurt', () => {
        const line = logLine('dungeon.log.combat.took-damage', { name: entityRef('foe', 'Rattata'), damage: 3, hp: 4, maxHp: 7 });
        expect(dungeonLogView(line, translate).tone).toBe('hit');
    });

    it('ends a folded row’s sentence with its count, in the name and on screen (doc 69 §5.3)', () => {
        const line = logLine('dungeon.log.status.burn.hurt', { name: entityRef('foe', 'Rattata'), amount: 3 });
        const once = dungeonLogView(line, translate);
        const view = dungeonLogView(line, translate, 4);
        expect(view.text).toBe(`${once.text} ×4`);
        expect(view.segments.map(s => s.text).join('')).toBe(view.text);
        expect(dungeonLogView(line, translate, 1)).toEqual(once);
    });

    it.each(['dungeon.log.recruit.offer', 'dungeon.log.recruit.offer-shiny'])('%s has its own icon', key => {
        const view = dungeonLogView(logLine(key, { name: entityRef('neutral', 'Oddish') }), translate);
        expect(view.icon).toBe('coop');
        expect(view.text).toContain('Oddish');
    });

    it('no other recruit line has one', () => {
        for (const key of ['joined', 'stored', 'declined'].map(id => `dungeon.log.recruit.${id}`)) {
            expect(dungeonLogView(logLine(key, { name: 'Oddish' }), translate).icon, key).toBeNull();
        }
    });

    it('has a glyph of its own shape for every tone (colour is never the only cue, SC 1.4.1)', () => {
        const tones = Object.keys(LOG_TONE_GLYPHS);
        expect(new Set(tones)).toEqual(new Set(['hit', 'hurt', 'danger', 'heal', 'levelUp', 'reward', 'status', 'info']));
        expect(new Set(Object.values(LOG_TONE_GLYPHS)).size).toBe(tones.length);
    });
});
