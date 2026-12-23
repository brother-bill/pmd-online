vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { Mission } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import { pitBossLevel, pitEnemyLevel } from '../../../shared/config/pit-config';
import { raidBossLevel, raidEnemyLevel } from '../../../shared/config/raid-config';
import { wildFoes, type FloorFoe } from '../lib/party-foe-worth';
import { outlawLevel } from '../lib/turn-system';
import { BossFloor } from './boss-floor';
import { DungeonScene } from './dungeon.scene';

/**
 * What each kind of floor can hold, so what a foe there can pay in a party
 * (doc 100 §4.8): every body the shipped spawners stand up is on the list at
 * its own level, and one from outside pays less or nothing.
 */

const FLOOR = 3;
type Def = NonNullable<ReturnType<typeof getDungeonById>>;
const tiny = getDungeonById('tiny-woods')!;

interface Setup {
    level?: number;
    bossLevel?: number;
    pool?: string[];
    boss?: Def;
    crew?: { species: string }[];
    descent?: { species: string }[];
    missions?: Mission[];
    shop?: boolean;
    detour?: boolean;
    storyFoe?: FloorFoe;
}

function floorOf(opts: Setup) {
    const level = opts.level ?? 12;
    const run = {
        enemyLevelFor: () => level, bossLevel: () => opts.bossLevel ?? 99, dungeon: () => opts.boss ?? tiny,
        storyRun: () => (opts.crew ? { crew: opts.crew } : undefined),
        descent: () => (opts.descent ? { crew: opts.descent } : undefined),
    };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run,
        floorWilds: wildFoes((opts.pool ?? ['Zubat', 'Geodude']).map(name => ({ id: '0001', name })) as never, { levelMin: level, levelMax: level }),
        bossArena: opts.boss ? {} : undefined,
        secretRoom: opts.detour ? {} : undefined,
        storyFoe: opts.storyFoe,
        activeMissions: (opts.missions ?? []).map(mission => ({ mission, doc: null })),
        dungeonTurnStore: { floorNumber: () => FLOOR },
        dungeonState: { hasKecleonShop: () => opts.shop === true },
    });
    Object.defineProperty(scene, 'bossFloor', {
        value: Object.assign(Object.create(BossFloor.prototype) as object, { host: { run } }),
    });
    return (speciesName: string, foeLevel: number): number | null =>
        ((DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => { level: number } | null>)['foeWorthHere']
            .call(scene, { speciesName, level: foeLevel }))?.level ?? null;
}

const outlaw = (over: Partial<Mission> = {}): Mission => ({
    id: 'o', kind: 'daily', type: 'defeat-outlaw', dungeonId: 'not-a-registry-dungeon', targetFloor: FLOOR,
    client: 'Pichu', target: 'Pawniard', difficulty: 1, reward: { money: 1, rp: 1 }, ...over,
});

it("an ordinary floor, its Monster House and its reinforcements: the floor's table at its level", () => {
    const pays = floorOf({ level: 12 });
    expect(pays('Zubat', 12)).toBe(12);
    expect(pays('Zubat', 100)).toBe(12);
    expect(pays('Blissey', 12)).toBeNull();
});

it.each([1, 40, 99])('a Pit floor pays by its own ramp (floor %i)', floor => {
    const pays = floorOf({ level: pitEnemyLevel(floor) });
    expect(pays('Zubat', pitEnemyLevel(floor))).toBe(pitEnemyLevel(floor));
    expect(pays('Zubat', 100)).toBe(pitEnemyLevel(floor));
});

it('a raid pays by its own ramp, and its boss at the raid level', () => {
    expect(floorOf({ level: raidEnemyLevel(1) })('Zubat', 100)).toBe(raidEnemyLevel(1));
    const pays = floorOf({ boss: tiny, bossLevel: raidBossLevel() });
    expect(pays(tiny.boss.species, raidBossLevel())).toBe(raidBossLevel());
});

describe('a boss floor', () => {
    it.each([...DUNGEON_REGISTRY].map(def => [def.id, def] as const))('%s: its boss, every forme of it, at the boss level', (_id, def) => {
        const pays = floorOf({ boss: def, bossLevel: 40 });
        const formes = def.boss.phases ?? [def.boss.species];
        for (const species of formes) expect(pays(species, 40)).toBe(40);
        expect(pays(def.boss.species, 100)).toBe(40);
        // The table's wild Pokémon are here only when the boss calls for help.
        expect(pays('Geodude', 12)).toBe(def.boss.script === 'add-waves' || formes.includes('Geodude') ? 12 : null);
    });

    it("a story crew's and a descent's members, later waves included", () => {
        for (const crew of ['crew', 'descent'] as const) {
            const pays = floorOf({ boss: tiny, bossLevel: pitBossLevel(10), [crew]: [{ species: 'Okidogi' }, { species: 'Pecharunt' }] });
            expect(pays('Pecharunt', pitBossLevel(10))).toBe(pitBossLevel(10));
            expect(pays('Blissey', 10)).toBeNull();
        }
    });
});

it("an outlaw and a bodyguard job's attacker pay on their own floor only", () => {
    for (const mission of [outlaw(), outlaw({ type: 'escort', variant: 'bodyguard' })]) {
        expect(floorOf({ missions: [mission] })('Pawniard', outlawLevel(12))).toBe(outlawLevel(12));
        expect(floorOf({ missions: [mission] })('Pawniard', 100)).toBe(outlawLevel(12));
        expect(floorOf({ missions: [{ ...mission, targetFloor: FLOOR + 1 }] })('Pawniard', 10)).toBeNull();
    }
    expect(floorOf({ missions: [outlaw({ type: 'deliver-item' })] })('Pawniard', 10)).toBeNull();
});

it('Kecleon pays where there is a shop', () => {
    const { level } = BALANCE.kecleonStats;
    expect(floorOf({ shop: true })('Kecleon', level)).toBe(level);
    expect(floorOf({})('Kecleon', level)).toBeNull();
});

it('a story mini-boss pays on its floor, and a detour or rest room holds nobody', () => {
    const storyFoe = { species: 'Corsola', level: 16 };
    expect(floorOf({ storyFoe })('Corsola', 16)).toBe(16);
    expect(floorOf({ detour: true })('Zubat', 12)).toBeNull();
});
