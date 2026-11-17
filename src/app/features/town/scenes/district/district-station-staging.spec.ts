import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import { HUB_STATION_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { DistrictScene } from './district.scene';
import { DistrictLightingVisit } from '../../../../core/scenes/district-kit/district-lighting';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';

/**
 * The counters of a town map are staged TOGETHER (`createStations`).
 *
 * The map is held at camera alpha 0 — no chat layer, no presence, no `[E]` —
 * until every station's keeper and sitter has settled. Staged one after
 * another, the Guild Grounds' twelve CDN sheets cost their sum: 6–8s between
 * walker control and joining the room on CI's 2-core runner (run
 * 39651760110), and `stadium-sprite-loading.spec.ts`'s 10s wait for the
 * prompt timed out behind it (run 39670517283). These pin the two halves of
 * the fix: every sheet is requested before any has answered, and one that
 * fails — or never answers — holds nobody else's.
 */

interface Held<T> {
    promise: Promise<T>;
    resolve(value: T): void;
    reject(error: unknown): void;
}

function held<T>(): Held<T> {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
    return { promise, resolve, reject };
}

const ROWS: DistrictStationDef[] = [
    { key: 'shop', anchor: 'shop', x: 10, y: 10, npcId: '0352', npcName: 'Kecleon' },
    { key: 'quiz', anchor: 'quiz', x: 40, y: 20, npcId: '0202', npcName: 'Wobbuffet' },
    {
        key: 'table', anchor: 'table', x: 80, y: 30, table: true,
        sitter: { npcId: '0065', npcName: 'Alakazam', dx: -8, dy: 4, facing: 'right' },
    },
    { key: 'casino', anchor: 'casino', x: 120, y: 40, npcId: '0052', npcName: 'Meowth' },
];

function stagedScene(rows: readonly DistrictStationDef[] = ROWS) {
    // The real sprite stack on a fake Phaser scene: each answered load is a
    // real `PokemonSpriteManager`, and the scene stands it up with the real
    // `PMDAnimationDriver`, so "staged" means a sprite was actually drawn.
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk']));
    /** One pending load per species, answered by the test in any order it likes. */
    const loads = new Map<string, Held<PokemonSpriteManager | undefined>>();
    const loadPokemon = vi.fn((_scene: unknown, id: string, _name: string, _opts?: { animations?: readonly string[] }) => {
        const load = held<PokemonSpriteManager | undefined>();
        loads.set(id, load);
        return load.promise;
    });
    const decorated: string[] = [];
    const visit = new DistrictLightingVisit();
    visit.begin();
    const scene = Object.assign(Object.create(DistrictScene.prototype) as DistrictScene, fake.scene, {
        pokemonLoader: { loadPokemon },
        lightingVisit: visit,
        scene: { key: 'test-district', isActive: () => true },
        descriptor: { key: 'test-district' },
        cutsceneActive: false,
        stationPoints: new Map(),
        stationNpcs: new Map(),
        stationSitters: new Map(),
        swappableKeepers: new Set(),
        districtStations: () => rows,
        stationForgotten: () => false,
        decorateStation: (station: DistrictStationDef) => { decorated.push(station.key); },
    });
    const internals = scene as unknown as {
        stationNpcs: Map<string, unknown>;
        stationSitters: Map<string, unknown>;
        createStations(): Promise<void>;
    };
    /** Answer one species' load with a real, initialised manager. */
    const answer = async (id: string) => {
        const manager = new PokemonSpriteManager(fake.scene, id, { animations: HUB_STATION_ANIMATIONS });
        manager.preloadManifest();
        fake.scene.load.start();
        await manager.initialize();
        loads.get(id)!.resolve(manager);
    };
    const giveUp = (id: string) => loads.get(id)!.resolve(undefined);
    return { scene: internals, loads, loadPokemon, decorated, answer, giveUp };
}

/** Let every already-settled promise run its continuations. */
const flush = () => new Promise<void>(done => setTimeout(done, 0));

describe('DistrictScene.createStations stages every counter at once', () => {
    afterEach(() => vi.restoreAllMocks());

    it('asks for every keeper and sitter sheet before any of them has answered', async () => {
        const f = stagedScene();
        const staging = f.scene.createStations();
        await flush();

        // Four sheets in flight, none answered: the old loop had asked for ONE.
        expect(f.loadPokemon.mock.calls.map(call => call[1]).sort()).toEqual(['0052', '0065', '0202', '0352']);
        expect(f.scene.stationNpcs.size).toBe(0);

        // Answered in reverse — arrival order is the network's, not the rows'.
        for (const id of ['0052', '0065', '0202', '0352']) await f.answer(id);
        await staging;
        expect([...f.scene.stationNpcs.keys()].sort()).toEqual(['casino', 'quiz', 'shop']);
        expect([...f.scene.stationSitters.keys()]).toEqual(['table']);
    });

    it('still decorates the counters in row order, before the first sheet arrives', async () => {
        const f = stagedScene();
        const staging = f.scene.createStations();
        expect(f.decorated).toEqual(['shop', 'quiz', 'table', 'casino']);
        for (const id of [...f.loads.keys()]) await f.answer(id);
        await staging;
    });

    it('keeps the station animation set for every keeper and sitter (never FULL)', async () => {
        const f = stagedScene();
        const staging = f.scene.createStations();
        await flush();
        for (const id of [...f.loads.keys()]) await f.answer(id);
        await staging;
        for (const call of f.loadPokemon.mock.calls) {
            // The one-Idle-group station set it always was, never a FULL load.
            expect(call[3]?.animations, call[1]).toBe(HUB_STATION_ANIMATIONS);
        }
    });

    it('stands the others up while one sheet never answers', async () => {
        const f = stagedScene();
        const staging = f.scene.createStations();
        await flush();
        await f.answer('0352');
        await f.answer('0065');
        await f.answer('0052');
        await flush();

        // Wobbuffet's sheet is still out; nobody waited for it.
        expect([...f.scene.stationNpcs.keys()].sort()).toEqual(['casino', 'shop']);
        expect(f.scene.stationSitters.has('table')).toBe(true);

        await f.answer('0202');
        await staging;
        expect(f.scene.stationNpcs.has('quiz')).toBe(true);
    });

    it('leaves a failed keeper out without failing the visit or its neighbours', async () => {
        const f = stagedScene();
        const staging = f.scene.createStations();
        await flush();
        // One load the service gave up on (it settles undefined) and one that
        // threw outright: both are a quieter counter, never a broken map.
        f.giveUp('0352');
        f.loads.get('0202')!.reject(new Error('CDN 503'));
        await f.answer('0065');
        await f.answer('0052');

        await expect(staging).resolves.toBeUndefined();
        expect([...f.scene.stationNpcs.keys()]).toEqual(['casino']);
        expect(f.scene.stationSitters.has('table')).toBe(true);
    });

    it('fails the visit for a station that throws, but only once its neighbours have settled', async () => {
        const f = stagedScene();
        const boom = new Error('decoration bug');
        Object.assign(f.scene, {
            decorateStation: (station: DistrictStationDef) => {
                if (station.key === 'quiz') throw boom;
            },
        });
        const staging = f.scene.createStations();
        const outcome = staging.then(() => 'resolved', (error: unknown) => error);
        await flush();
        expect(f.loads.has('0202')).toBe(false);
        await f.answer('0352');
        await f.answer('0065');
        await f.answer('0052');
        expect(await outcome).toBe(boom);
        expect([...f.scene.stationNpcs.keys()].sort()).toEqual(['casino', 'shop']);
    });
});
