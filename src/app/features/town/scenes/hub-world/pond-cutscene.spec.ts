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
        restoreCamera: vi.fn(() => void log.push('restoreCamera')),
        healPond: vi.fn(async (ms: number) => void log.push(`heal:${ms}`)),
    };
    return { ctx, log };
}

describe('playPondUnlock — the water remembers', () => {
    it('heals the pond over ~3s as the rod changes hands, before the camera comes back', async () => {
        const { ctx, log } = context();
        await playPondUnlock(ctx);
        expect(ctx.healPond).toHaveBeenCalledExactlyOnceWith(3000);
        expect(log.indexOf('heal:3000')).toBeGreaterThan(log.indexOf('say:story.square.pond.unlock.3'));
        expect(log.indexOf('heal:3000')).toBeLessThan(log.indexOf('say:story.square.pond.unlock.5'));
        expect(log.at(-1)).toBe('restoreCamera');
    });

    it('heals in the dialog-only fallback too', async () => {
        const { ctx, log } = context(false);
        await playPondUnlock(ctx);
        expect(ctx.healPond).toHaveBeenCalledExactlyOnceWith(3000);
        expect(log.indexOf('heal:3000')).toBeLessThan(log.indexOf('destroyAll'));
    });

    it('plays unchanged for a host without a pond wash', async () => {
        const { ctx } = context();
        delete ctx.healPond;
        await expect(playPondUnlock(ctx)).resolves.toBeUndefined();
        expect(ctx.playSfx).not.toHaveBeenCalledWith(GRAYPATCH_REVEAL_SFX.key, expect.anything());
    });

    it.each([true, false])('plays the graypatch reveal cue once, as the water starts healing (elder staged: %s)', async withElder => {
        const { ctx, log } = context(withElder);
        await playPondUnlock(ctx);
        expect(ctx.playSfx).toHaveBeenCalledWith(GRAYPATCH_REVEAL_SFX.key, GRAYPATCH_REVEAL_SFX.volume);
        expect(log.filter(entry => entry === `sfx:${GRAYPATCH_REVEAL_SFX.key}`)).toHaveLength(1);
        expect(log.indexOf(`sfx:${GRAYPATCH_REVEAL_SFX.key}`)).toBe(log.indexOf('heal:3000') - 1);
    });
});
