import { loadSpriteStill } from './sprite-still';
import { SPRITE_STILL_ORIGIN, fakeSpriteFetch } from './sprite-still.testing';

const options = { resolveUrl: (rel: string) => `${SPRITE_STILL_ORIGIN}${rel}`, fetchJson: fakeSpriteFetch };

describe('loadSpriteStill', () => {
    it("draws the Idle sheet's first row (facing the player), in frame order, with its ticks", async () => {
        const still = await loadSpriteStill(options, 'Bulbasaur');
        expect(still).toEqual({
            url: `${SPRITE_STILL_ORIGIN}sprites/0001/0000/Idle-Anim.png`,
            frames: [
                { x: 0, y: 0, w: 32, h: 40 },
                { x: 32, y: 0, w: 32, h: 40 },
                { x: 64, y: 0, w: 32, h: 40 },
            ],
            durations: [40, 6, 6],
        });
    });

    it('wears the coat it is asked for: a shiny is drawn from the shiny folder', async () => {
        const still = await loadSpriteStill(options, 'Bulbasaur', { shiny: true });
        expect(still?.url).toBe(`${SPRITE_STILL_ORIGIN}sprites/0001/0000_0001/Idle-Anim.png`);
    });

    it('stands in Walk when the species has no Idle sheet (ANIMATION_FALLBACKS)', async () => {
        const still = await loadSpriteStill(options, 'Ivysaur');
        expect(still?.url).toBe(`${SPRITE_STILL_ORIGIN}sprites/0002/0000/Walk-Anim.png`);
        expect(still?.frames).toHaveLength(4);
        expect(still?.frames.every(f => f.y === 0 && f.h === 48)).toBe(true);
    });

    it('is null, never a throw, when the CDN has nothing for it', async () => {
        await expect(loadSpriteStill(options, 'Venusaur')).resolves.toBeNull();
        await expect(loadSpriteStill({ ...options, fetchJson: () => Promise.reject(new Error('offline')) }, 'Bulbasaur')).resolves.toBeNull();
    });
});
