import { describe, expect, it, vi } from 'vitest';
import { playPondUnlock, type PondCutsceneContext } from './pond-cutscene';
import { StoryScript } from '../../../story/lib/story-script';
import { GRAYPATCH_REVEAL_SFX } from '../../../../shared/config/graypatch-sfx.config';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/** The `square.pond` scene with a stage that always works, and a log of order. */
function context(withElder = true) {
    const log: string[] = [];
    const elder = { sprite: {}, faceToward: vi.fn() };
    const hero = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
    const partner = { species: 'Eevee', dexNo: 133, name: 'Partner' };
    const ctx: PondCutsceneContext = {
        stage: {
            spawn: vi.fn(async () => (withElder ? elder : null)),
            destroyAll: vi.fn(() => void log.push('destroyAll')),
        } as unknown as PondCutsceneContext['stage'],
        director: {
            flashWhite: vi.fn(async () => undefined),
            panTo: vi.fn(async () => undefined),
            emote: vi.fn(async () => undefined),
        } as unknown as PondCutsceneContext['director'],
        script: new StoryScript({ instant: (key: string) => key }, { hero, partner }),
        speciesName: species => species,
        say: vi.fn(async (lines: (string | StoryLine)[]) => {
            const last = lines[lines.length - 1]!;
            log.push(`say:${typeof last === 'string' ? last : last.text}`);
            return {};
        }),
        pondPoint: { x: 252, y: 476 },
        springPoint: { x: 252, y: 324 },
        playerSprite: { x: 252, y: 450 },
        playSfx: vi.fn((key: string) => void log.push(`sfx:${key}`)),
        colorSea: vi.fn(() => void log.push('colorSea')),
        restoreCamera: vi.fn(() => void log.push('restoreCamera')),
    };
    return { ctx, log };
}

describe('playPondUnlock', () => {
    it('hands the rod over in six lines, and gives the camera back last', async () => {
        const { ctx, log } = context();
        await playPondUnlock(ctx);
        expect(log.filter(entry => entry.startsWith('say:'))).toEqual([2, 3, 5].map(n => `say:story.square.pond.unlock.${n}`));
        expect(log.slice(-2)).toEqual(['destroyAll', 'restoreCamera']);
    });

    it('is told in one box when Whiscash cannot be staged', async () => {
        const { ctx, log } = context(false);
        await playPondUnlock(ctx);
        expect(log.filter(entry => entry.startsWith('say:'))).toEqual(['say:story.square.pond.unlock.4']);
        expect(log.slice(-2)).toEqual(['destroyAll', 'restoreCamera']);
    });

    it.each([true, false])('gives the sea its color under the line that says the gray lifts (Whiscash staged: %s)', async withElder => {
        const { ctx, log } = context(withElder);
        await playPondUnlock(ctx);
        const colored = log.indexOf('colorSea');
        expect(log.filter(entry => entry === 'colorSea')).toHaveLength(1);
        // Right before the box whose first line is the narrator's.
        expect(log[colored + 1]).toBe(log.find(entry => entry.startsWith('say:')));
        expect(vi.mocked(ctx.say).mock.calls[0]![0][0]).toMatchObject({ text: 'story.square.pond.unlock.narrator' });
        expect(log[colored - 1]).toBe(`sfx:${GRAYPATCH_REVEAL_SFX.key}`);
        expect(vi.mocked(ctx.playSfx).mock.calls).toEqual([['EVT_CH01_Transition'], [GRAYPATCH_REVEAL_SFX.key, GRAYPATCH_REVEAL_SFX.volume]]);
    });
});
