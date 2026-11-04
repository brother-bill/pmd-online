import { STORY_BACKDROPS, backdropTextureKey, loadStoryBackdrop, type StoryBackdrop } from './story-backdrops';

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
});
