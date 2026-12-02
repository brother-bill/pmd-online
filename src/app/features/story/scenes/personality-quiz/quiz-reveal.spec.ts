import { describe, expect, it } from 'vitest';
import EN from '../../../../../../public/i18n/en.json';
import ES from '../../../../../../public/i18n/es.json';
import JA from '../../../../../../public/i18n/ja.json';
import { Scenes } from '../../../../shared/enums/scenes';
import { LOADING_PLACE_KEYS } from '../../../../shared/config/loading-titles';
import { NORTH_STATIONS } from '../../../town/scenes/district/guild-grounds-stations';
import { SQUARE_ROADS } from '../../../town/scenes/hub-world/square-stations';
import { QUIZ_RETAKE_PLACE_KEYS, quizNatureLines, quizStarterLines } from './quiz-reveal';
import type { QuizRevealTranslate } from './quiz-reveal';

/**
 * The quiz reveal says the quiz can be taken again (owner 2026-11-28), and
 * where. The line is a promise, so these hold it to the tent it names.
 */

type Pack = Record<string, unknown>;

/** `instant` over a real pack: dotted lookup, then `{{name}}` filled in. */
function translator(pack: Pack): QuizRevealTranslate {
    return (key, params) => {
        const found = key
            .split('.')
            .reduce<unknown>((node, part) => (node as Pack | undefined)?.[part], pack);
        if (typeof found !== 'string') throw new Error(`missing key ${key}`);
        return found.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        );
    };
}

const REVEAL = { natureLabel: 'Hardy', species: 'Pikachu', dexNo: 25 };

/** The nature, then (after the starter choice) who the player is and the retake line. */
const quizRevealLines = (t: QuizRevealTranslate, reveal: typeof REVEAL) => [
    ...quizNatureLines(t, reveal),
    ...quizStarterLines(t, reveal),
];

describe('the quiz reveal', () => {
    it('ends on a narrator line naming the tent and the grounds, in English', () => {
        const lines = quizRevealLines(translator(EN as Pack), REVEAL);
        expect(lines.map(line => line.text)).toEqual([
            'The quiz has spoken... your nature is Hardy.',
            'And so, you wake as... Pikachu! This is who you are now.',
            'Not quite you? You can retake the quiz later at the Quiz Tent on the Guild Grounds.',
        ]);
        // The starter speaks its own line; the reassurance is the narrator's.
        expect(lines[1].speaker).toEqual({ dexNo: 25, name: 'Pikachu' });
        expect(lines[2].speaker).toBeUndefined();
    });

    it.each([
        ['es', ES],
        ['ja', JA],
    ])('fills every placeholder in %s', (_, pack) => {
        const t = translator(pack as Pack);
        const [, , retake] = quizRevealLines(t, REVEAL);
        expect(retake.text).not.toMatch(/\{\{/);
        expect(retake.text).toContain(t(QUIZ_RETAKE_PLACE_KEYS.tent));
        expect(retake.text).toContain(t(QUIZ_RETAKE_PLACE_KEYS.place));
    });

    it('names the tent the Guild Grounds actually has', () => {
        // The quiz station's own label, and the grounds' own name.
        const tent = NORTH_STATIONS.find(station => station.key === 'quiz');
        expect(tent?.labelKey).toBe(QUIZ_RETAKE_PLACE_KEYS.tent);
        expect(LOADING_PLACE_KEYS[Scenes.DistrictNorth]).toBe(QUIZ_RETAKE_PLACE_KEYS.place);
    });

    it('points down a road no story beat closes', () => {
        // "Later" is only true while the north road out of the square is
        // always walkable. If it ever gets a beat, the line needs one too.
        const north = SQUARE_ROADS.find(road => road.exit.to === Scenes.DistrictNorth);
        expect(north).toBeDefined();
        expect(north?.beat).toBeUndefined();
    });
});
