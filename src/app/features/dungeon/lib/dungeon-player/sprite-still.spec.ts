import { PMD_DIRECTIONS } from '../../../../shared/lib/grid/grid-util';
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

    describe('a sheet short of the row facing the player (drawnDirection)', () => {
        /** Farigiraf (0981) with an Idle drawn only in `rows` (all eight without them), and a full Walk. */
        function farigiraf(rows: readonly string[] = PMD_DIRECTIONS, listed?: string[]) {
            const atlas = (anim: string, w: number, frames: number, drawn: readonly string[] = PMD_DIRECTIONS) => ({
                frames: Object.fromEntries(PMD_DIRECTIONS.flatMap((direction, row) => !drawn.includes(direction) ? [] :
                    Array.from({ length: frames }, (_, i) => [
                        `${anim}-Anim_${String(row).padStart(3, '0')}_${String(i).padStart(3, '0')}.png`,
                        { frame: { x: i * w, y: row * 10, w, h: 10 } },
                    ]))),
            });
            const sheet = (anim: string, durations: number[]) => ({
                frame_width: 1, frame_height: 1, frame_count: durations.length, durations,
                ...(listed && anim === 'Idle' ? { available_directions: listed } : {}),
                files: { Anim: { image: `${anim}-Anim.png`, json: `${anim}-Anim.json` } },
            });
            const cdn: Record<string, unknown> = {
                'sprites/0981/manifest.json': {
                    id: '0981', name: 'Farigiraf', default_variant: '0000',
                    variants: { '0000': {
                        animations: { Idle: sheet('Idle', [30, 8]), Walk: sheet('Walk', [10, 12, 10, 12]) },
                        metadata: { id: '0000', name: '0000', path: '0000' },
                    } },
                },
                'sprites/0981/0000/Idle-Anim.json': atlas('Idle', 72, 2, rows),
                'sprites/0981/0000/Walk-Anim.json': atlas('Walk', 56, 4),
            };
            return {
                ...options,
                fetchJson: async (url: string) => {
                    const body = cdn[url.slice(SPRITE_STILL_ORIGIN.length)];
                    if (body === undefined) throw new Error(`404 ${url}`);
                    return body;
                },
            };
        }

        it('draws a sheet with the row exactly as before', async () => {
            const still = await loadSpriteStill(farigiraf(['down', 'down-right', 'up-right', 'up', 'up-left', 'down-left']), 'Farigiraf');
            expect(still?.url).toBe(`${SPRITE_STILL_ORIGIN}sprites/0981/0000/Idle-Anim.png`);
            expect(still?.frames.map(f => f.y)).toEqual([0, 0]);
        });

        it('draws the row facing the player when the atlas has it, whatever the manifest lists', async () => {
            const still = await loadSpriteStill(farigiraf(PMD_DIRECTIONS, ['up', 'left', 'right']), 'Farigiraf');
            expect(still?.url).toBe(`${SPRITE_STILL_ORIGIN}sprites/0981/0000/Idle-Anim.png`);
            expect(still?.frames.map(f => f.y)).toEqual([0, 0]);
        });

        it('draws the nearest row it has, 45° off', async () => {
            const still = await loadSpriteStill(farigiraf(['down-right', 'up', 'down-left']), 'Farigiraf');
            expect(still?.url).toBe(`${SPRITE_STILL_ORIGIN}sprites/0981/0000/Idle-Anim.png`);
            expect(still?.frames.map(f => f.y), 'row 1, down-right').toEqual([10, 10]);
        });

        it("stands on Walk's first frame facing the player when no row is that near", async () => {
            const still = await loadSpriteStill(farigiraf(['up', 'left', 'right']), 'Farigiraf');
            expect(still).toEqual({
                url: `${SPRITE_STILL_ORIGIN}sprites/0981/0000/Walk-Anim.png`,
                frames: [{ x: 0, y: 0, w: 56, h: 10 }],
                durations: [10],
            });
        });
    });
});
