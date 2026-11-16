import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { STORY_BACKDROPS, STORY_PROPS, backdropTextureKey, loadStoryBackdrop, type StoryBackdrop } from './story-backdrops';

/** Every scene file that stages a story beat: the square's, the districts', the Keepers'. */
const SCENES = join(import.meta.dirname, '..');
const TOWN_SCENES = '../../features/town/scenes';
const sceneSources = [`${TOWN_SCENES}/hub-world`, `${TOWN_SCENES}/district`, '../../features/dungeon/scenes'].flatMap(dir =>
    readdirSync(join(SCENES, dir))
        .filter(file => file.endsWith('.ts') && !file.endsWith('.spec.ts') && /cutscene|keeper-scene|epilogue/.test(file))
        .map(file => ({ file: `${basename(dir)}/${file}`, text: readFileSync(join(SCENES, dir, file), 'utf8') })),
);
/** A painting named in a scene: `overBackdrop(scene, 'x'`, `backdrop: 'x'`, or `toldOverBlack(..., 'x')`. */
const NAMED = /overBackdrop\([^,]+,\s*'([a-z-]+)'|backdrop: '([a-z-]+)'|\]\s*,\s*'([a-z-]+)'\s*[,)]/g;

describe('story backdrops', () => {
    it('serves every painting from feature/story/', () => {
        for (const [name, path] of Object.entries(STORY_BACKDROPS)) {
            expect(path).toBe(`feature/story/${name}.png`);
            expect(backdropTextureKey(name as StoryBackdrop)).toBe(`story-backdrop-${name}`);
        }
    });

    it('falls back to black on a scene that cannot load it', async () => {
        await expect(loadStoryBackdrop({} as never, 'hideout')).resolves.toBe(false);
    });

    it('uses a texture that is already loaded without fetching', async () => {
        const scene = {
            assetUrl: () => 'x',
            load: { image: vi.fn() },
            textures: { exists: () => true },
        };
        await expect(loadStoryBackdrop(scene as never, 'hideout')).resolves.toBe(true);
        expect(scene.load.image).not.toHaveBeenCalled();
    });

    it('names only paintings it serves, and serves none that no beat shows (art pass 2)', () => {
        const named = new Set<string>();
        for (const { text } of sceneSources) for (const m of text.matchAll(NAMED)) named.add(m[1] ?? m[2] ?? m[3]);
        for (const name of named) expect(Object.keys(STORY_BACKDROPS), name).toContain(name);
        for (const name of Object.keys(STORY_BACKDROPS)) expect([...named], name).toContain(name);
    });

    it('leaves plain overBlack only as the fallback inside the told-over-black helper', () => {
        const calls = sceneSources.flatMap(({ file, text }) => [...text.matchAll(/await overBlack\(/g)].map(() => file));
        expect(calls).toEqual(['hub-world/act4-square-cutscenes.ts']);
    });

    it('loads each prop from its staged object sheet', () => {
        for (const sheet of Object.values(STORY_PROPS)) expect(sheet).toMatch(/^[A-Z][A-Za-z_]+\.None$/);
    });
});
