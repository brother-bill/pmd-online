import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import { arenaLayout } from './colosseum-layout';
import { ColosseumScene } from './colosseum.scene';

/**
 * A visit to the arena holds what its current bout needs, not every fighter
 * it ever staged (Sentry PMD-ONLINE-HA: 230 MiB on entry, 1,986 after nine
 * bouts, `e2e/perf/colosseum-memory.spec.ts`). The sweep's own rules are
 * `pokemon-loader.service.spec.ts`'s; this is what the scene asks of it.
 */

type Arena = Record<string, unknown>;

const arena = (fields: Arena): Arena => Object.assign(Object.create(ColosseumScene.prototype) as Arena, fields);
const call = (scene: Arena, method: string, ...args: unknown[]): unknown =>
    (Reflect.get(ColosseumScene.prototype, method) as (...a: unknown[]) => unknown).apply(scene, args);

afterEach(() => vi.unstubAllGlobals());

describe('the sheets a staging gives back', () => {
    it('keeps the hosts and the seated cast, and forgets the guests who left', () => {
        const [marowak, eevee, mew, jirachi] = ['marowak', 'eevee', 'mew', 'jirachi'].map(name => ({ name }));
        const crowdSheets = new Map<string, unknown>([
            ['Eevee', { manager: eevee }],
            ['Mew', { manager: mew }],
            ['Jirachi:shiny', { manager: jirachi }],
        ]);
        const sweepStretch = vi.fn();
        const scene = arena({ hostSheets: new Set([marowak]), crowdSheets, crowdWanted: new Set(['Eevee', 'Mew']), pokemonLoader: { sweepStretch } });

        call(scene, 'freeLeftSheets');

        expect(sweepStretch).toHaveBeenCalledExactlyOnceWith(scene, new Set([marowak, eevee, mew]));
        // Seated again later, Jirachi is loaded again instead of drawn from a freed sheet.
        expect([...crowdSheets.keys()]).toEqual(['Eevee', 'Mew']);
    });

    it.each(['reveal', 'playBout'])('%s opens its stretch before anything asks for a sheet', async method => {
        const order: string[] = [];
        const scene = arena({
            paused: false,
            presenter: {},
            pokemonLoader: { beginStretch: () => order.push('stretch') },
            castCrowdFor: () => {
                order.push('cast');
                throw new Error('far enough');
            },
        });
        const matchup = { pit: { w: 12, h: 8 } };
        await expect(call(scene, method, method === 'reveal' ? matchup : { matchup, opening: [] })).rejects.toThrow('far enough');
        expect(order).toEqual(['stretch', 'cast']);
    });
});

describe('the painted ground', () => {
    function ground() {
        vi.stubGlobal('ImageData', class {});
        const held = new Set(['colosseum-start-line']);
        const image = () => new Proxy({}, { get: (_t, key, self: unknown) => (key === 'then' ? undefined : () => self) });
        const scene = arena({
            paint: null,
            groundKey: null,
            startLines: [],
            textures: {
                exists: (key: string) => held.has(key),
                remove: (key: string) => held.delete(key),
                createCanvas: (key: string) => {
                    held.add(key);
                    return { getContext: () => ({ putImageData: () => undefined }), refresh: () => undefined, setFilter: () => undefined };
                },
            },
            add: { image },
        });
        return { scene, held };
    }

    it('holds the pit on show and no other, and none once it is dropped', () => {
        const { scene, held } = ground();
        call(scene, 'paintGround', arenaLayout(12, 8));
        call(scene, 'paintGround', arenaLayout(16, 10));
        expect([...held]).toEqual(['colosseum-start-line', 'colosseum-ground-16x10']);

        call(scene, 'dropGround');
        expect([...held]).toEqual(['colosseum-start-line']);
    });
});
