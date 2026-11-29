import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { SUMMIT_BACKDROP } from './summit-staging';
import { STORY_BACKDROPS, STORY_BACKDROP_STAND_INS, STORY_PROPS, backdropTextureKey, loadStoryBackdrop, overBackdrop, type StoryBackdrop } from './story-backdrops';

/** Every scene file that stages a story beat: the square's, the districts', the Keepers'. */
const SCENES = join(import.meta.dirname, '..');
const TOWN_SCENES = '../../features/town/scenes';
const sceneSources = [`${TOWN_SCENES}/hub-world`, `${TOWN_SCENES}/district`, '../../features/dungeon/scenes'].flatMap(dir =>
    readdirSync(join(SCENES, dir))
        .filter(file => file.endsWith('.ts') && !file.endsWith('.spec.ts') && /cutscene|keeper-scene|epilogue/.test(file))
        .map(file => ({ file: `${basename(dir)}/${file}`, text: readFileSync(join(SCENES, dir, file), 'utf8') })),
);
/** A painting named in a scene: `overBackdrop(scene, 'x'`, `backdrop: 'x'`, or `toldOverBackdrop(..., 'x')`. */
const NAMED = /overBackdrop\([^,]+,\s*'([a-z-]+)'|backdrop: '([a-z-]+)'|\]\s*,\s*'([a-z-]+)'\s*[,)]/g;

/**
 * The published set (`docs/reference/story-backdrops/`): one allowlist row
 * per CDN key, and the native PNG beside it as served on 2026-11-18. The
 * CDN half is `pnpm run audit:story-backdrops`; this spec holds the code to
 * the allowlist and the allowlist to the committed files.
 */
const PUBLISHED = join(import.meta.dirname, '../../../../../docs/reference/story-backdrops');
interface AllowlistRow {
    key: string;
    bytes: number;
    sha256: string;
    width: number;
    height: number;
}
const allowlist = JSON.parse(readFileSync(join(PUBLISHED, 'upload-allowlist.json'), 'utf8')) as AllowlistRow[];

describe('story backdrops', () => {
    it('serves every painting from feature/story/', () => {
        for (const [name, path] of Object.entries(STORY_BACKDROPS)) {
            expect(path).toBe(`feature/story/${name}.png`);
            expect(backdropTextureKey(name as StoryBackdrop)).toBe(`story-backdrop-${name}`);
        }
    });

    it('lists every painting in the committed upload allowlist, and nothing else', () => {
        expect(allowlist.map(row => row.key).sort()).toEqual(Object.values(STORY_BACKDROPS).sort());
    });

    it('commits each allowlisted painting as served: its bytes, sha256 and native 320×180', () => {
        for (const row of allowlist) {
            const bytes = readFileSync(join(PUBLISHED, 'staging', row.key));
            expect(row.sha256, row.key).toMatch(/^[0-9a-f]{64}$/);
            expect(bytes.length, row.key).toBe(row.bytes);
            expect(createHash('sha256').update(bytes).digest('hex'), row.key).toBe(row.sha256);
            // IHDR: width and height, big-endian, at bytes 16 and 20.
            expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], row.key).toEqual([320, 180]);
            expect([row.width, row.height], row.key).toEqual([320, 180]);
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
        // The summit's scenes name theirs through its constant (`summit-staging.ts`).
        if (sceneSources.some(({ text }) => /\bSUMMIT_BACKDROP\b/.test(text))) named.add(SUMMIT_BACKDROP);
        for (const name of named) expect(Object.keys(STORY_BACKDROPS), name).toContain(name);
        for (const name of Object.keys(STORY_BACKDROPS)) expect([...named], name).toContain(name);
    });

    it('draws the summit (A3-7d, A3-7e) on its own painting, the Observatory standing in until the CDN serves it', () => {
        expect(SUMMIT_BACKDROP).toBe('vast-ice-summit');
        expect(Object.keys(STORY_BACKDROPS)).toContain(SUMMIT_BACKDROP);
        expect(STORY_BACKDROP_STAND_INS[SUMMIT_BACKDROP]).toBe('observatory');
    });

    it('stands in only with a painting it serves, for a painting it serves, never for itself or a chain', () => {
        for (const [name, standIn] of Object.entries(STORY_BACKDROP_STAND_INS)) {
            expect(Object.keys(STORY_BACKDROPS), name).toContain(name);
            expect(Object.keys(STORY_BACKDROPS), standIn).toContain(standIn);
            expect(standIn, name).not.toBe(name);
            expect(STORY_BACKDROP_STAND_INS[standIn!], standIn).toBeUndefined();
        }
    });

    describe('overBackdrop', () => {
        /** A scene whose loader answers each image with a 404 or a load, by texture key; `overBlack` finds what loaded in `textures`. */
        function loaderScene(serves: readonly StoryBackdrop[]) {
            const loaded = new Set<string>();
            const handlers = new Map<string, ((file: { key?: string }) => void)[]>();
            const on = (event: string, fn: (file: { key?: string }) => void) => void handlers.set(event, [...(handlers.get(event) ?? []), fn]);
            const fire = (event: string, file: { key?: string }) => {
                for (const fn of [...(handlers.get(event) ?? [])]) fn(file);
            };
            const made: string[] = [];
            const object = () => {
                const o: Record<string, unknown> = { width: 320, height: 180, scaleX: 1, scaleY: 1, active: true };
                for (const name of ['setScrollFactor', 'setDepth', 'setAlpha', 'setScale', 'setOrigin', 'setPosition', 'setBlendMode']) o[name] = () => o;
                o['destroy'] = () => void (o['active'] = false);
                return o;
            };
            const scene = {
                assetUrl: (path: string) => `https://cdn.test/${path}`,
                cameras: { main: { width: 320, height: 180, zoom: 1 } },
                textures: { exists: (key: string) => loaded.has(key) },
                load: {
                    isLoading: () => false,
                    start: vi.fn(),
                    once: on,
                    on,
                    off: (event: string, fn: (file: { key?: string }) => void) => void handlers.set(event, (handlers.get(event) ?? []).filter(h => h !== fn)),
                    image: vi.fn((key: string) => {
                        if (serves.some(name => backdropTextureKey(name) === key)) {
                            loaded.add(key);
                            fire(`filecomplete-image-${key}`, { key });
                        } else fire('loaderror', { key });
                    }),
                },
                add: {
                    rectangle: () => object(),
                    image: vi.fn((_x: number, _y: number, key: string) => {
                        made.push(key);
                        return object();
                    }),
                },
                tweens: { add: (tween: { onComplete?: () => void }) => tween.onComplete?.(), killTweensOf: vi.fn() },
                time: { delayedCall: vi.fn() },
            };
            return { scene, made };
        }

        it('draws the painting itself when it loads, and asks for nothing else', async () => {
            const { scene, made } = loaderScene(['vast-ice-summit', 'observatory']);
            const held = await overBackdrop(scene as never, 'vast-ice-summit', 0);
            expect(held.hasBackdrop).toBe(true);
            expect(made).toEqual([backdropTextureKey('vast-ice-summit')]);
            expect(scene.load.image).toHaveBeenCalledTimes(1);
        });

        it('draws the stand-in while the painting 404s: a place, never a missing texture', async () => {
            const { scene, made } = loaderScene(['observatory']);
            const held = await overBackdrop(scene as never, 'vast-ice-summit', 0);
            expect(held.hasBackdrop).toBe(true);
            expect(made).toEqual([backdropTextureKey('observatory')]);
        });

        it('falls back to plain black when neither loads, and a painting with no stand-in goes straight to black', async () => {
            const none = loaderScene([]);
            expect((await overBackdrop(none.scene as never, 'vast-ice-summit', 0)).hasBackdrop).toBe(false);
            expect(none.made).toEqual([]);
            const plain = loaderScene([]);
            expect((await overBackdrop(plain.scene as never, 'hideout', 0)).hasBackdrop).toBe(false);
            expect(plain.scene.load.image).toHaveBeenCalledTimes(1);
        });
    });

    it('leaves no scene on a plain overBlack: every told beat names its painting, or holds a blank stage on purpose', () => {
        // A blank stage (`blankStage: true`) is a black with figures stood on it
        // (Calyrex's crossing, the Return's kitchen): the place is never
        // painted by design, and something is always standing in it.
        const calls = sceneSources.flatMap(({ file, text }) =>
            [...text.matchAll(/\boverBlack\(([^;]*?)\);/g)].filter(m => !/blankStage: true/.test(m[1])).map(() => file),
        );
        expect(calls).toEqual([]);
        const blank = sceneSources.filter(({ text }) => /\boverBlack\([^;]*blankStage: true/.test(text)).map(({ file }) => file);
        expect(blank.sort()).toEqual(['hub-world/act4-square-cutscenes.ts', 'scenes/keeper-scene.ts']);
    });

    it('loads each prop from its staged object sheet', () => {
        // `.Flip` is the dump's other suffix for a still sheet (`Campfire.Flip`, one 32×32 frame like the rest).
        for (const sheet of Object.values(STORY_PROPS)) expect(sheet).toMatch(/^[A-Z][A-Za-z_]+\.(None|Flip)$/);
    });
});
