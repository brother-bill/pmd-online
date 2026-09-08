import { vi } from 'vitest';
import type { Scene } from 'phaser';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
import type { PokemonManifest } from './pokemon-sprite-manager';

/**
 * Animation-set scoping (hub load-cost ticket): a scoped loadVariant must
 * queue ONLY the named animations plus AnimData.xml, and an unscoped one
 * must keep queueing everything — the unscoped case is the regression
 * guard for every caller that hasn't opted in yet (dungeon, cutscenes,
 * peer ghosts, which may play arbitrary script-driven animations).
 */

const ANIM_NAMES = ['Walk', 'Idle', 'Attack', 'Swing', 'QuickStrike'];

function makeManifest(): PokemonManifest {
    const animations = Object.fromEntries(
        ANIM_NAMES.map(name => [
            name,
            {
                frame_width: 24,
                frame_height: 24,
                frame_count: 4,
                durations: [8, 8, 8, 8],
                files: {
                    Anim: { image: `${name}-Anim.png`, json: `${name}-Anim.json` },
                    Shadow: { image: `${name}-Shadow.png`, json: `${name}-Shadow.json` },
                    offset_data: `${name}-Offsets.json`,
                },
            },
        ]),
    );
    const variant = (id: string) => ({
        animations,
        metadata: {
            id,
            name: id === '0000' ? 'Normal' : 'Purple',
            isShiny: false,
            isFemale: false,
            isMega: false,
            isGigantamax: false,
            isAltcolor: id !== '0000',
            path: id,
        },
    });
    return {
        id: '0352',
        name: 'Kecleon',
        default_variant: '0000',
        variants: { '0000': variant('0000'), '0001': variant('0001') },
    };
}

interface FakeScene {
    scene: Scene;
    atlas: ReturnType<typeof vi.fn>;
    json: ReturnType<typeof vi.fn>;
    xml: ReturnType<typeof vi.fn>;
}

function makeFakeScene(manifest: PokemonManifest): FakeScene {
    const atlas = vi.fn();
    const json = vi.fn();
    const xml = vi.fn();
    let completeCb: (() => void) | undefined;
    const scene = {
        load: {
            atlas,
            json,
            xml,
            once: (event: string, cb: () => void) => {
                if (event === 'complete') completeCb = cb;
            },
            start: () => {
                const cb = completeCb;
                completeCb = undefined;
                cb?.();
            },
        },
        cache: {
            json: {
                get: (key: string) => (key.endsWith('_manifest') ? manifest : undefined),
            },
            xml: { get: () => undefined },
        },
        textures: { exists: () => false, getFrame: () => undefined },
        anims: { exists: () => false, create: vi.fn(), generateFrameNames: () => [] },
    } as unknown as Scene;
    return { scene, atlas, json, xml };
}

/** Animation names extracted from the queued atlas keys (`<name>_Anim_<id>_<variant>`). */
function queuedAnimAtlases(atlas: ReturnType<typeof vi.fn>, variantId: string): string[] {
    return atlas.mock.calls
        .map(call => String(call[0]))
        .filter(key => key.includes(`_Anim_0352_${variantId}`))
        .map(key => key.split('_Anim_')[0]);
}

describe('PokemonSpriteManager animation-set scoping', () => {
    it('unscoped loadVariant queues every manifest animation (regression guard)', async () => {
        const { scene, atlas, json, xml } = makeFakeScene(makeManifest());
        const manager = new PokemonSpriteManager(scene, '0352');
        await manager.initialize();

        expect(queuedAnimAtlases(atlas, '0000').sort()).toEqual([...ANIM_NAMES].sort());
        // Per animation: Anim atlas + Shadow atlas + offsets JSON
        expect(atlas).toHaveBeenCalledTimes(ANIM_NAMES.length * 2);
        expect(json).toHaveBeenCalledTimes(ANIM_NAMES.length);
        expect(xml).toHaveBeenCalledTimes(1);
    });

    it('a constructor-scoped manager queues only the named animations plus AnimData.xml', async () => {
        const { scene, atlas, json, xml } = makeFakeScene(makeManifest());
        const manager = new PokemonSpriteManager(scene, '0352', {
            animations: ['Idle', 'Walk'],
        });
        await manager.initialize();

        expect(queuedAnimAtlases(atlas, '0000').sort()).toEqual(['Idle', 'Walk']);
        expect(atlas).toHaveBeenCalledTimes(4); // 2 anims × (Anim + Shadow)
        expect(json).toHaveBeenCalledTimes(2); // offsets for the 2 anims only
        // AnimData.xml still loads — parseAnimationData resolves CopyOf from it
        expect(xml).toHaveBeenCalledTimes(1);
        expect(xml.mock.calls[0][1]).toContain('AnimData.xml');
        const allUrls = atlas.mock.calls.flatMap(call => call.slice(1));
        expect(allUrls.some((url: string) => url.includes('QuickStrike'))).toBe(false);
    });

    it('per-call opts.animations narrows a single loadVariant on an unscoped manager', async () => {
        const { scene, atlas } = makeFakeScene(makeManifest());
        const manager = new PokemonSpriteManager(scene, '0352');
        await manager.initialize();
        atlas.mockClear();

        await manager.loadVariant('0001', { animations: ['Walk'] });

        expect(queuedAnimAtlases(atlas, '0001')).toEqual(['Walk']);
        expect(atlas).toHaveBeenCalledTimes(2); // Walk Anim + Walk Shadow
    });

    it('the constructor set also scopes switchVariant (hub npcVariant path)', async () => {
        const { scene, atlas } = makeFakeScene(makeManifest());
        const manager = new PokemonSpriteManager(scene, '0352', {
            animations: ['Idle', 'Walk'],
        });
        await manager.initialize();
        atlas.mockClear();

        await manager.switchVariant('0001');

        expect(queuedAnimAtlases(atlas, '0001').sort()).toEqual(['Idle', 'Walk']);
        expect(atlas).toHaveBeenCalledTimes(4);
    });
});
