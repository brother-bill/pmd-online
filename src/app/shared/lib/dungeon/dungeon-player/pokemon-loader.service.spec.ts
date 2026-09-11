import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { PokemonLoaderService } from './pokemon-loader.service';
import type { PokemonManifest } from './pokemon-sprite-manager';

/**
 * Animation-set cache keying (hub load-cost ticket): a manager that loaded
 * only a narrow animation set must NEVER be handed to a caller that asked
 * for more — widening an already-loaded manager is a follow-up ticket, so
 * for now differently-scoped requests get separate managers.
 */

function makeManifest(animNames: string[]): PokemonManifest {
    return {
        id: '0352',
        name: 'Kecleon',
        default_variant: '0000',
        variants: {
            '0000': {
                animations: Object.fromEntries(
                    animNames.map(name => [
                        name,
                        {
                            frame_width: 24,
                            frame_height: 24,
                            frame_count: 4,
                            durations: [8, 8, 8, 8],
                            files: {
                                Anim: {
                                    image: `${name}-Anim.png`,
                                    json: `${name}-Anim.json`,
                                },
                            },
                        },
                    ]),
                ),
                metadata: {
                    id: '0000',
                    name: 'Normal',
                    isShiny: false,
                    isFemale: false,
                    isMega: false,
                    isGigantamax: false,
                    isAltcolor: false,
                    path: '0000',
                },
            },
        },
    };
}

function makeFakeScene(manifest: PokemonManifest) {
    const atlas = vi.fn();
    let completeCb: (() => void) | undefined;
    return {
        atlas,
        scene: {
            load: {
                atlas,
                json: vi.fn(),
                xml: vi.fn(),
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
        } as unknown as Phaser.Scene,
    };
}

describe('PokemonLoaderService animation-set cache keys', () => {
    let service: PokemonLoaderService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(PokemonLoaderService);
    });

    it('returns the cached manager for the same species and same set', async () => {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle', 'QuickStrike']));
        const first = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Idle', 'Walk'],
        });
        const second = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Idle', 'Walk'],
        });
        expect(first).toBeDefined();
        expect(second).toBe(first);
    });

    it('does not hand a narrow manager to a request without a set', async () => {
        const { scene, atlas } = makeFakeScene(makeManifest(['Walk', 'Idle', 'QuickStrike']));
        const narrow = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Idle', 'Walk'],
        });
        const queuedForNarrow = atlas.mock.calls.length;

        const wide = await service.loadPokemon(scene, '0352', 'Kecleon');

        expect(wide).toBeDefined();
        expect(wide).not.toBe(narrow);
        // The wide request triggered its own full load rather than reusing
        // the narrow manager's partial one
        const wideUrls = atlas.mock.calls
            .slice(queuedForNarrow)
            .flatMap(call => call.slice(1) as string[]);
        expect(wideUrls.some(url => url.includes('QuickStrike'))).toBe(true);
    });

    it('treats differently-ordered but equal sets as the same cache entry', async () => {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle']));
        const a = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Walk', 'Idle'],
        });
        const b = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Idle', 'Walk'],
        });
        expect(b).toBe(a);
    });
});

/**
 * Scene-boundary eviction. Narrowing only pays off if the narrowed
 * managers are also let go — a species can hold several cache entries at
 * once (a shiny, a mega, one per animation set), and they all have to go
 * together or the sweep leaves a sprite half-evicted.
 */
describe('PokemonLoaderService eviction', () => {
    let service: PokemonLoaderService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(PokemonLoaderService);
    });

    /** Every entry a species holds, narrow + shiny + wide. */
    async function loadThreeWays(scene: Phaser.Scene, id: string): Promise<unknown[]> {
        return [
            await service.loadPokemon(scene, id, 'Kecleon', { animations: ['Idle', 'Walk'] }),
            await service.loadPokemon(scene, id, 'Kecleon', { shiny: true }),
            await service.loadPokemon(scene, id, 'Kecleon'),
        ];
    }

    it('drops every variant and every animation set of an evicted species', async () => {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle', 'QuickStrike']));
        const managers = await loadThreeWays(scene, '0352');
        const destroys = managers.map(m => vi.spyOn(m as { destroy(): void }, 'destroy'));

        service.unloadAllExcept(['0025']);

        for (const destroy of destroys) expect(destroy).toHaveBeenCalled();
    });

    it('keeps the party across the boundary, unpadded ids included', async () => {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle']));
        const kept = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Idle', 'Walk'],
        });
        const destroy = vi.spyOn(kept as unknown as { destroy(): void }, 'destroy');

        // '352' is what a caller holding a raw dex number passes.
        service.unloadAllExcept(['352']);

        expect(destroy).not.toHaveBeenCalled();
        const again = await service.loadPokemon(scene, '0352', 'Kecleon', {
            animations: ['Idle', 'Walk'],
        });
        expect(again).toBe(kept);
    });

    it('unloadPokemon takes the whole species, not just the default entry', async () => {
        const { scene } = makeFakeScene(makeManifest(['Walk', 'Idle', 'QuickStrike']));
        const managers = await loadThreeWays(scene, '0352');
        const destroys = managers.map(m => vi.spyOn(m as { destroy(): void }, 'destroy'));

        service.unloadPokemon('0352');

        for (const destroy of destroys) expect(destroy).toHaveBeenCalled();
    });
});
