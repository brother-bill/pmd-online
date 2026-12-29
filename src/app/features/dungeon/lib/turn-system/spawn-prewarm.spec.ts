import { BALANCE } from '../../../../shared/config/balance.config';
import { DUNGEON_ACTOR_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { likeliestSpawns } from './enemy-spawner';
import { TurnEngine } from './turn-engine';

/** A pool of 20: `0001` weighs 1, `0020` weighs 20. */
const POOL = Array.from({ length: 20 }, (_, i) => ({ id: String(i + 1).padStart(4, '0'), name: `Mon${i + 1}`, weight: i + 1 }));

/** The species a floor loads ahead of its reinforcements. */
function warmed(): string[] {
    const loadPokemon = vi.fn((_scene: unknown, _id: string, _name: string, _opts: { animations: readonly string[] }) => Promise.resolve(undefined));
    const engine = Object.assign(Object.create(TurnEngine.prototype), { spawnerScene: {}, spawnerLoader: { loadPokemon }, spawnerPool: POOL });
    engine.prewarmSpawnPool();
    return loadPokemon.mock.calls.filter(([, , , opts]) => opts.animations === DUNGEON_ACTOR_ANIMATIONS).map(([, id]) => id);
}

describe('the spawn pool a floor loads ahead (Sentry PMD-ONLINE-HA)', () => {
    it('is all of it on a desktop', () => {
        expect(warmed()).toEqual(POOL.map(entry => entry.id));
    });

    it('is the likeliest few on a phone', () => {
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1');
        const ids = warmed();
        expect(ids).toHaveLength(BALANCE.phoneSpawnPrewarm);
        expect(ids[0]).toBe('0020');
        expect(ids).toEqual(likeliestSpawns(POOL, BALANCE.phoneSpawnPrewarm).map(entry => entry.id));
    });

    it("brings a species' females too, where the CDN draws them apart", async () => {
        const manifestOf = (...ids: string[]) => ({
            default_variant: '0000',
            variants: Object.fromEntries(ids.map(id => [id, { animations: {}, metadata: { id, name: id, path: id } }])),
        });
        const art: Record<string, ReturnType<typeof manifestOf>> = {
            Pikachu: manifestOf('0000', '0000/0000/0002'),
            Rattata: manifestOf('0000'),
        };
        const loadPokemon = vi.fn((_scene: unknown, _id: string, name: string, _opts: { female?: boolean }) =>
            Promise.resolve(art[name] && { getManifest: () => art[name] }));
        const spawnerPool = [{ id: '0025', name: 'Pikachu' }, { id: '0019', name: 'Rattata' }];
        const engine = Object.assign(Object.create(TurnEngine.prototype), { spawnerScene: {}, spawnerLoader: { loadPokemon }, spawnerPool });
        engine.prewarmSpawnPool();
        await vi.waitFor(() => expect(loadPokemon.mock.calls.filter(([, , , opts]) => opts.female).map(([, , name]) => name)).toEqual(['Pikachu']));
    });

    it('ranks by weight, equal weights in pool order, and leaves the pool as it was', () => {
        const pool = [{ id: '1', name: 'A' }, { id: '2', name: 'B', weight: 9 }, { id: '3', name: 'C' }];
        expect(likeliestSpawns(pool, 2).map(entry => entry.id)).toEqual(['2', '1']);
        expect(pool.map(entry => entry.id)).toEqual(['1', '2', '3']);
    });
});
