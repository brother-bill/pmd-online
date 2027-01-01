import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the package comes from the one
// shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { FORME_MOVES } from '../../../../../testing/forme-move-cases';
import { FLOOR_SEED, makeEnemy, partyStrikeWorld, SHEET } from '../../../../../testing/party-strike.harness';
import { AppEvents, EventBus } from '../../../../shared/events';
import type { StatusType } from '../../../../shared/types/status';
import { fallbackBeamKeyForType, fallbackParticleKeyForType } from '../../../../shared/config/type-particle-fallback';
import { getMoveMechanics, getPMDMove } from '../../../../shared/lib/pokemon-data';
import { parseFloorEvent } from '../../../multiplayer/lib/parse';
import { CombatResolver } from './combat-resolver';
import { emitMoveVfx, vfxHitsFromResults, type MoveVfxHit } from './combat-vfx';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import type { FloorConditionType } from './floor-condition-type';
import { resolvePartyStrike } from './party-strike-resolver';
import { predictStrikeVfx } from './predicted-strike';
import { RemotePeerEntity, applyCombatSheet } from './remote-peer-entity';

/**
 * A move with no sheet of its own draws the effect of the type it strikes as,
 * which its user can decide: a form (doc 109 §11: Ivy Cudgel has the worn
 * mask's; Aura Wheel is Dark in Hangry Mode), a breed (Raging Bull), its own
 * type (Revelation Dance), an ability, or the floor it stands on. Every screen of a party draws the same one: the
 * attacker's own, the one it predicts on a floor another player hosts, the
 * host's, and a teammate's, which gets it over the wire.
 */

interface Case {
    species: string;
    forme: string | undefined;
    move: string;
    type: string;
    /** What the floor or the body adds. */
    when?: { conditions?: FloorConditionType[]; weather?: string; status?: StatusType; ability?: string };
}

const CASES: Case[] = [
    ...FORME_MOVES.flatMap(({ species, forme, move, type, plain }) => [
        { species, forme, move, type },
        { species, forme: undefined, move, type: plain },
        { species: forme, forme: undefined, move, type },
    ]),
    { species: 'Morpeko', forme: 'Morpeko-Hangry', move: 'Aura Wheel', type: 'Dark' },
    { species: 'Morpeko', forme: undefined, move: 'Aura Wheel', type: 'Electric' },
    ...([
        ['Oricorio', 'Revelation Dance', 'Fire'],
        ['Oricorio-Sensu', 'Revelation Dance', 'Ghost'],
        ['Oricorio', 'Revelation Dance', 'Water', { status: 'soaked' }],
        ['Tauros', 'Raging Bull', 'Normal'],
        ['Tauros-Paldea-Combat', 'Raging Bull', 'Fighting'],
        ['Tauros-Paldea-Blaze', 'Raging Bull', 'Fire'],
        ['Tauros-Paldea-Aqua', 'Raging Bull', 'Water'],
        ['Clawitzer', 'Terrain Pulse', 'Normal'],
        ['Clawitzer', 'Terrain Pulse', 'Grass', { conditions: ['grassyTerrain'] }],
        ['Clawitzer', 'Terrain Pulse', 'Electric', { conditions: ['electricTerrain'] }],
        ['Castform', 'Weather Ball', 'Ice', { weather: 'hail' }],
        // Nothing in the game gives these another type: no memory, drive or plate (Judgment too), and no Tera type.
        ['Silvally', 'Multi-Attack', 'Normal'],
        ['Genesect', 'Techno Blast', 'Normal'],
        ['Mew', 'Tera Blast', 'Normal'],
        ['Mew', 'Tera Blast', 'Electric', { conditions: ['ionDeluge'] }],
        ['Sylveon', 'Giga Impact', 'Fairy', { ability: 'Pixilate' }],
        ['Delcatty', 'Aura Wheel', 'Normal', { ability: 'Normalize' }],
    ] as [string, string, string, Case['when']?][]).map(([species, move, type, when]) => ({ species, forme: undefined, move, type, ...(when ? { when } : {}) })),
];

const effectOf = (type: string) => [fallbackParticleKeyForType(type), fallbackBeamKeyForType(type)];
const effects = (hits: readonly MoveVfxHit[]) => hits.map(hit => [hit.fallbackKey, hit.beamFallbackKey]);

/** The host's floor, with the teammate's mirror as `c`'s body beside a foe no one hit fells. */
function world(c: Case, guarded = false) {
    const { ctx, mirror: pikachu, enemies } = partyStrikeWorld();
    const { conditions = [], weather, status, ability } = c.when ?? {};
    Object.assign(ctx, { getFloorConditions: () => conditions, getWeather: () => weather });
    const mirror = new RemotePeerEntity(pikachu.id, c.species, 30, { x: 2, y: 2 });
    mirror.direction = 'right';
    applyCombatSheet(mirror, {
        ...SHEET, species: c.species, level: 30, moves: [c.move], moveLinks: [false],
        ability: ability ?? 'Run Away', statuses: status ? [status] : [],
        ...(c.forme ? { formeSpecies: c.forme } : {}),
    });
    enemies[0].stats = makeEnemy('enemy-0', 'Snorlax', { x: 3, y: 2 }, 60).stats;
    if (guarded) enemies[0].statuses = [{ type: 'protect', turnsLeft: 3 }];
    /** The same body on its owner's own screen. */
    const own: DungeonEntity = {
        ...makeEnemy('player', c.species, { x: 2, y: 2 }, 30),
        direction: 'right', isPlayer: true, moves: [c.move],
        stats: { ...createEntityStats(c.forme ?? c.species, 30), ability: ability ?? 'Run Away' },
        statuses: status ? [{ type: status, turnsLeft: 5 }] : [],
        ...(c.forme ? { formeSpecies: c.forme } : {}),
    };
    return { ctx, mirror, own };
}

/** What a screen plays for these hits. */
function play(hits: readonly MoveVfxHit[]) {
    const played: { key: string; fallbackKey?: string; beamFallback?: { key: string } }[] = [];
    const listen = (data: (typeof played)[number]) => void played.push(data);
    EventBus.on(AppEvents.PLAY_PARTICLE, listen);
    emitMoveVfx([...hits], 'right');
    EventBus.off(AppEvents.PLAY_PARTICLE, listen);
    return played;
}

const ACTION = (c: Case) => ({ type: 'attack' as const, moveName: c.move, direction: 'right' as const });

describe.each(CASES)('$move of $species in $forme, $when, draws the $type effect', c => {
    it.each([['', false], [' into a guard', true]] as const)('on every screen%s', (_name, guarded) => {
        const { ctx, mirror, own } = world(c, guarded);
        const wanted = [effectOf(c.type)];
        // Its owner's screen, solo or hosting, and the swing it predicts on another's floor.
        expect(effects(vfxHitsFromResults(CombatResolver.resolve(own, ACTION(c), ctx)))).toEqual(wanted);
        expect(effects(predictStrikeVfx(own, ACTION(c), ctx))).toEqual(wanted);
        // The floor host's copy of it, which is what the host sends everyone.
        const { strikes } = resolvePartyStrike(ctx, mirror, { moveName: c.move, direction: 'right' }, { floorSeed: FLOOR_SEED, seq: 1 });
        expect(strikes.map(strike => effects(strike.vfx))).toEqual([wanted]);
    });

    it('over the wire to a teammate, and out of the one emitter', () => {
        const { ctx, own } = world(c);
        const sent = vfxHitsFromResults(CombatResolver.resolve(own, ACTION(c), ctx));
        const event = parseFloorEvent(JSON.parse(JSON.stringify({
            seq: 1, floor: 1, body: { kind: 'peerActed', peerId: 'peer-a', direction: 'right', moveName: c.move, vfx: sent },
        })));
        const body = event?.body as { vfx?: MoveVfxHit[] } | undefined;
        const played = play(body?.vfx ?? []);
        expect(played.map(p => [p.fallbackKey, p.beamFallback?.key])).toEqual([effectOf(c.type)]);
    });
});

it('a foe stored in a mask’s form draws it too, where its host resolves it and where it is replayed', () => {
    for (const { forme, move, type } of FORME_MOVES) {
        const { ctx, own } = world({ species: 'Mew', forme: undefined, move, type });
        const foe = makeEnemy('foe', forme, { x: 3, y: 2 }, 30);
        const hit = { damage: 3, hit: true, targetPeerId: 'peer-a' };
        const replayed = CombatResolver.applyReplicatedHit(foe, own, move, hit as never, false, ctx);
        expect(effects(vfxHitsFromResults([replayed]))).toEqual([effectOf(type)]);
    }
});

/** Weather Ball has a sheet a sky: the bare name played the fire and the water at once. */
it.each([
    ['sunny', 'Weather_Ball_Fire'], ['rain', 'Weather_Ball_Water'], [undefined, 'Weather_Ball.None'], ['fog', 'Weather_Ball.None'],
])('Weather Ball in %s plays %s on every screen', (weather, sheet) => {
    const c: Case = { species: 'Castform', forme: undefined, move: 'Weather Ball', type: '', when: { weather } };
    const { ctx, mirror, own } = world(c);
    const keys = (hits: readonly MoveVfxHit[]) => hits.map(hit => hit.particleKey);
    expect(keys(vfxHitsFromResults(CombatResolver.resolve(own, ACTION(c), ctx)))).toEqual([sheet]);
    expect(keys(predictStrikeVfx(own, ACTION(c), ctx))).toEqual([sheet]);
    const { strikes } = resolvePartyStrike(ctx, mirror, { moveName: c.move, direction: 'right' }, { floorSeed: FLOOR_SEED, seq: 1 });
    expect(strikes.map(strike => keys(strike.vfx))).toEqual([[sheet]]);
});

/** A guard with no sheet (King's Shield) drew its type's effect only on a guest's own, predicted, screen. */
it.each([
    'Protect', 'Detect', 'Endure', "King's Shield", 'Spiky Shield', 'Baneful Bunker', 'Obstruct', 'Silk Trap',
    'Burning Bulwark', 'Max Guard', 'Wide Guard', 'Quick Guard', 'Crafty Shield', 'Mat Block',
])('%s draws the same on every screen', name => {
    const move = getPMDMove(name);
    expect(getMoveMechanics(name).guard).toBeTruthy();
    const c: Case = { species: 'Aegislash', forme: undefined, move: name, type: move.type };
    const { ctx, mirror, own } = world(c);
    const predicted = play(predictStrikeVfx(own, ACTION(c), ctx));
    expect(predicted).toMatchObject([{ key: move.particleKey, fallbackKey: fallbackParticleKeyForType(move.type) }]);
    expect(play(vfxHitsFromResults(CombatResolver.resolve(own, ACTION(c), ctx)))).toEqual(predicted);
    const { strikes } = resolvePartyStrike(ctx, mirror, { moveName: name, direction: 'right' }, { floorSeed: FLOOR_SEED, seq: 1 });
    expect(strikes.map(strike => play(strike.vfx))).toEqual([predicted]);
});
