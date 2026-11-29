import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the package comes from the ONE
// shared factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { AppEvents, EventBus, type EventMap } from '../../../../shared/events';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { PMD_MOVE_DATA } from '../../../../shared/lib/pokemon-data/pmd-move-data.generated';
import { PMD_MOVE_OVERRIDES } from '../../../../shared/lib/pokemon-data/pmd-move-overrides';
import type { Direction8 } from '../../../../shared/types/grid';
import { beamLayout } from '../sheets/beam-layout';
import { beamGeometryFor, emitMoveVfx, type MoveVfxHit } from './combat-vfx';
import {
    directionAngle,
    orientedHeading,
    particleOrientation,
    particleRotateType,
} from '../particle/particle-orientation';

/**
 * Every directional, projectile and beam move effect, in all eight facings:
 * where it starts and which way it points (owner playtest 2026-11-29:
 * Hydro Pump "doesn't animate correctly from the pokemon its coming from /
 * direction wise when battling / in the dungeon").
 *
 * What was wrong, and is pinned here:
 *
 * - **Hydro Pump played Water Spout's geyser.** `Water_Spout_Up` is a 160px
 *   upright column with one row, so it slid from the user to the target
 *   standing up whichever way it went. It is RSE's own jet now,
 *   `Hydro_Pump_RSE.Dir1`, turned onto the line.
 * - **A projectile at a target carried no facing**, so every directional
 *   shot (Ice Beam's ice shards, Aura Sphere, Focus Blast, Sonic Boom,
 *   Water Pulse, Psychic, Thunder Wave …) played its DOWN row whatever the
 *   line. Only a whiff, flying down the facing, ever had a direction.
 * - **Melee and every hit played on a target carried none either**: Bite,
 *   Crunch, Fury Attack, the fangs, Dragon Claw, the struck tiles of a beam
 *   (Hyper Beam's `Charge_Beam_Shot.Dir8`) and Growl out of its user all
 *   played the down row.
 * - **The loader only knew `.Dir8` sheets.** A `.Dir5` sheet facing right
 *   (it has rows for the left half only) fell back to its down row instead
 *   of the left row mirrored, and `.Dir1` / `.Dir2` sheets (Scratch, Vine
 *   Whip, Night Slash, the Leaf Storm leaf, Hydro Pump) were never turned.
 *
 * Beams were already right (`beam-layout.ts` turns every layer onto the
 * line) and are in the table so they stay right.
 *
 * The particle manifest is the CDN's, so the sheet each move resolves to
 * is written out below (the resolver's rule: the key itself, else the
 * sheets named after it). `pnpm run audit:move-vfx` checks the keys
 * against the live manifest.
 */

type ParticleEvent = EventMap[typeof AppEvents.PLAY_PARTICLE];

const DIRS: readonly Direction8[] = ['down', 'down-left', 'left', 'up-left', 'up', 'up-right', 'right', 'down-right'];
const USER = { x: 10, y: 10 } as const;

function capture(fn: () => void): ParticleEvent[] {
    const events: ParticleEvent[] = [];
    const spy = vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, data: ParticleEvent) => {
        if (event === AppEvents.PLAY_PARTICLE) events.push(data);
        return true;
    }) as never);
    try {
        fn();
    } finally {
        spy.mockRestore();
    }
    return events;
}

/** Two angles name the same heading (mod 2π). */
function sameHeading(a: number, b: number): boolean {
    const d = Math.abs((((a - b) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
    return d < 1e-9;
}

/** The tile `tiles` steps from the user along `dir`. */
function ahead(dir: Direction8, tiles: number): { x: number; y: number } {
    const d = DIRECTION_OFFSETS[dir];
    return { x: USER.x + d.x * tiles, y: USER.y + d.y * tiles };
}

/** The hit the resolver hands over for `name` against a foe `tiles` away along `dir`. */
function hitFor(name: string, dir: Direction8, tiles: number): MoveVfxHit {
    const move = getPMDMove(name);
    return {
        particleKey: move.particleKey,
        animationType: move.animationType,
        beamKey: move.beamKey,
        beamShape: move.beamShape,
        ...(move.vfxAnchor === 'user' ? { anchor: 'user' as const } : {}),
        attacker: { ...USER },
        target: ahead(dir, tiles),
    };
}

/**
 * Every move whose particle is (or includes) a sheet with directional rows,
 * and that sheet. Bare keys play every sheet they prefix-match, so a move
 * may list more than one; the undirected companions (`Brave_Bird_Hit.None`)
 * are left out. One row per move, alphabetical.
 */
// prettier-ignore
const DIRECTIONAL: readonly (readonly [move: string, sheets: readonly string[]])[] = [
    ['Air Cutter', ['Air_Slash_Particle.Flip']],
    ['Air Slash', ['Air_Slash_Particle.Flip']],
    ['Attack Order', ['Attack_Order_Bee.Dir5', 'Attack_Order_Dust.Flip']],
    ['Aura Sphere', ['Aura_Sphere_Shot.Dir8']],
    ['Aurora Beam', ['Aurora_Beam_Custom.Dir8']],
    ['Bite', ['Bite.Dir8']],
    ['Bonemerang', ['Bonemarang.Flip']],
    ['Brave Bird', ['Brave_Bird.Dir8']],
    ['Charge Beam', ['Charge_Beam_Shot.Dir8']],
    ['Crunch', ['Crunch.Dir8']],
    ['Crush Grip', ['Crush_Grip_Hand.Dir8']],
    ['Curse', ['Curse_Nail.Flip']],
    ['Cut', ['Cut.Dir8', 'Cut_Dark.Dir8']],
    ['Defend Order', ['Defend_Order_Dust.Flip']],
    ['Dragon Claw', ['Wide_Slash.Dir8']],
    ['Dragon Rush', ['Dragon_Rush_Back.Flip', 'Dragon_Rush_Front.Flip']],
    ['Drill Peck', ['Fury_Attack.Dir8']],
    ['Feather Dance', ['Feather.Flip']],
    ['Fling', ['Knock_Off.Flip']],
    ['Focus Blast', ['Focus_Blast_Ball.Dir8']],
    ['Fury Attack', ['Fury_Attack.Dir8']],
    ['Growl', ['Growl.Dir8']],
    ['Gunk Shot', ['Gunk_Shot.Dir8']],
    ['Heal Order', ['Heal_Order_Dust.Flip']],
    ['Healing Wish', ['Healing_Wish_Projectile.Dir8']],
    ['Horn Attack', ['Fury_Attack.Dir8']],
    ['Hydro Pump', ['Hydro_Pump_RSE.Dir1']],
    ['Hyper Beam', ['Charge_Beam_Shot.Dir8']],
    ['Hyper Fang', ['Fangs_Red.Dir5']],
    ['Ice Beam', ['Ice_Shard.Dir8']],
    ['Ice Shard', ['Ice_Shard.Dir8']],
    ['Icicle Spear', ['Icicle_Spear.Dir8']],
    ['Knock Off', ['Knock_Off.Flip']],
    ['Leaf Storm', ['Leaf_Storm_Leaf.Dir2']],
    ['Magnet Rise', ['Magnet_Rise_Line.Dir1']],
    ['Metal Sound', ['Metal_Sound_Wave.Dir5']],
    ['Meteor Mash', ['Meteor_Mash_Star.Dir8']],
    ['Needle Arm', ['Needle_Arm_RSE.Dir2']],
    ['Night Slash', ['Night_Slash.Dir1']],
    ['Pay Day', ['Pay_Day.Dir1']],
    ['Pin Missile', ['Pin_Missile.Dir5']],
    ['Poison Fang', ['Fangs_Purple.Dir5']],
    ['Poison Sting', ['Pin_Missile.Dir5']],
    ['Psychic', ['Wave_Circle_Pink.Dir5']],
    ['Psycho Cut', ['Psycho_Cut_Ranger.Dir2', 'Psycho_Cut_Shot.Dir8', 'Psycho_Cut_Shot_Dark.Dir8']],
    ['Psywave', ['Wave_Circle_Purple.Dir5']],
    ['Rock Climb', ['Rock_Climb_Piece.Flip']],
    ['Scratch', ['Scratch.Dir1']],
    ['Screech', ['Metal_Sound_Wave.Dir5']],
    ['Sky Attack', ['Sky_Attack.Dir2']],
    ['Slash', ['Slash_Ranger.Dir1']],
    ['Sonic Boom', ['Sonic_Boom.Dir8']],
    ['Spike Cannon', ['Spike_Cannon.Dir8']],
    ['Spikes', ['Spikes_Purple_RSE.Flip', 'Spikes_RSE.Flip']],
    ['Swagger', ['Swagger.Flip']],
    ['Tailwind', ['Tailwind.Dir1']],
    ['Taunt', ['Taunt.Flip']],
    ['Thunder Wave', ['Wave_Circle_Yellow.Dir5']],
    ['Torment', ['Torment_Speech.Flip']],
    ['Toxic Spikes', ['Spikes_Purple_RSE.Flip']],
    ['Twineedle', ['Twin_Needle.Dir8']],
    ['Vine Whip', ['Vine_Whip.Dir1']],
    ['Water Pulse', ['Wave_Circle_Blue.Dir5']],
    ['Weather Ball', ['Weather_Ball_Fire_3.Flip']],
    ['Withdraw', ['Withdraw.Flip']],
];

/** Does the resolver reach `sheet` from the move's `particleKey`? (`resolveAllParticleKeys`'s rule.) */
function resolvesTo(particleKey: string, sheet: string): boolean {
    const name = sheet.slice(0, sheet.lastIndexOf('.'));
    return sheet === particleKey || name === particleKey || name.startsWith(`${particleKey}_`);
}

/**
 * The event that carries a move's look onto the foe (or out of its user):
 * a projectile's flight, else the play on the target, else the play on the
 * user for a move anchored there.
 */
function aimedEvent(events: readonly ParticleEvent[], hit: MoveVfxHit): ParticleEvent | undefined {
    const at = (p: { x: number; y: number }) => (e: ParticleEvent) => e.worldX === tileToWorld(p.x) && e.worldY === tileToWorld(p.y);
    if (hit.animationType === 'projectile') return events.find(e => e.mode === 'to');
    if (hit.anchor === 'user') return events.find(at(hit.attacker!));
    return events.find(at(hit.target!));
}

describe('the directional table is what the moves resolve to', () => {
    it.each(DIRECTIONAL)('%s', (name, sheets) => {
        const move = getPMDMove(name);
        expect(move.particleKey, name).toBeTruthy();
        for (const sheet of sheets) {
            expect(particleRotateType(sheet), sheet).not.toBe('none');
            expect(resolvesTo(move.particleKey!, sheet), `${name}: ${move.particleKey} → ${sheet}`).toBe(true);
        }
    });

    it('Hydro Pump flies its own jet, not Water Spout\'s upright geyser', () => {
        const move = getPMDMove('Hydro Pump');
        expect(move.particleKey).toBe('Hydro_Pump_RSE.Dir1');
        expect(move.animationType).toBe('projectile');
    });
});

describe('every directional move effect points the way it is aimed, in all eight facings', () => {
    for (const [name, sheets] of DIRECTIONAL) {
        it(name, () => {
            for (const dir of DIRS) {
                const hit = hitFor(name, dir, 2);
                const event = aimedEvent(capture(() => emitMoveVfx([hit], dir)), hit);
                expect(event, `${name} ${dir}: no aimed play`).toBeDefined();
                expect(event!.direction, `${name} ${dir}`).toBe(dir);
                for (const sheet of sheets) {
                    const o = particleOrientation(sheet, event!.direction!);
                    if (particleRotateType(sheet) === 'flip') {
                        // One undirected row, mirrored for the right half.
                        expect(o.flipX, `${sheet} ${dir}`).toBe(DIRECTION_OFFSETS[dir].x > 0);
                    } else {
                        expect(sameHeading(orientedHeading(o), directionAngle(dir)), `${sheet} ${dir}`).toBe(true);
                    }
                }
            }
        });
    }
});

/** Every move the game knows: the EoS list and the hand overrides. */
const ALL_MOVES = [...new Set([...Object.keys(PMD_MOVE_DATA), ...Object.keys(PMD_MOVE_OVERRIDES)])];

describe('every projectile leaves its user and lands on its target, facing the line', () => {
    const projectiles = ALL_MOVES.map(id => getPMDMove(id)).filter(m => m.animationType === 'projectile' && m.particleKey);

    it('reads every projectile (over 80 of them)', () => {
        expect(projectiles.length).toBeGreaterThan(80);
    });

    for (const dir of DIRS) {
        it(dir, () => {
            for (const move of projectiles) {
                const hit = hitFor(move.name, dir, 3);
                if (hit.anchor === 'user') continue; // played on the user by design (Growl's rule)
                const shot = capture(() => emitMoveVfx([hit], dir)).find(e => e.mode === 'to');
                expect(shot, move.name).toBeDefined();
                expect([shot!.worldX, shot!.worldY], `${move.name}: from the user`).toEqual([tileToWorld(USER.x), tileToWorld(USER.y)]);
                const target = ahead(dir, 3);
                expect([shot!.targetWorldX, shot!.targetWorldY], `${move.name}: to the target`).toEqual([tileToWorld(target.x), tileToWorld(target.y)]);
                expect(shot!.direction, move.name).toBe(dir);
            }
        });
    }

    it('a whiff flies three tiles down the facing, facing it', () => {
        for (const dir of DIRS) {
            const hit = { ...hitFor('Hydro Pump', dir, 3), target: undefined };
            const [shot] = capture(() => emitMoveVfx([hit], dir));
            expect(shot).toMatchObject({ mode: 'to', direction: dir, distanceTiles: 3, worldX: tileToWorld(USER.x), worldY: tileToWorld(USER.y) });
        }
    });
});

describe('every beam runs from its user to its target, its art turned onto the line', () => {
    const beams = ALL_MOVES.map(id => getPMDMove(id)).filter(m => m.beamKey && m.beamShape !== 'column');
    const LAYER = { frame_width: 16, frame_height: 1, stretch: true };

    it('reads every line beam', () => {
        expect(beams.map(m => m.name)).toEqual(expect.arrayContaining(['Hyper Beam', 'Solar Beam', 'Signal Beam', 'Flash Cannon', 'Aurora Beam']));
    });

    for (const dir of DIRS) {
        it(dir, () => {
            for (const move of beams) {
                const target = ahead(dir, 4);
                const geometry = beamGeometryFor({ attacker: { ...USER }, target, beamShape: move.beamShape }, dir);
                expect(geometry, move.name).toMatchObject({ from: USER, to: target, column: false });
                const layout = beamLayout(geometry!.from, geometry!.to, { tail: LAYER, body: LAYER, head: LAYER });
                expect(layout.direction, move.name).toBe(dir);
                expect(layout.tail, move.name).toEqual({ x: tileToWorld(USER.x), y: tileToWorld(USER.y) });
                // The art points along its own +Y (down), turned by the rotation.
                expect(sameHeading(directionAngle('down') + layout.rotation, directionAngle(dir)), move.name).toBe(true);
            }
        });
    }
});
