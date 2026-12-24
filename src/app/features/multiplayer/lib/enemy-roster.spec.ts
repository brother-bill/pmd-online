import { describe, expect, it } from 'vitest';
import { isEmptyRepair, planEnemyRosterRepair } from './enemy-roster';
import type { LocalEnemy, SharedEnemyRoster } from './enemy-roster';
import type { EnemyLiveState } from './floor-state';

function live(species: string, over: Partial<EnemyLiveState> = {}): EnemyLiveState {
    return { pos: { x: 4, y: 4 }, dir: 'down', hp: -1, species, level: 5, shiny: false, ...over };
}

function roster(
    enemies: Record<string, EnemyLiveState>,
    over: Partial<SharedEnemyRoster> = {},
): SharedEnemyRoster {
    return { hosting: false, enemies, defeated: [], ...over };
}

const body = (id: string, species: string, shiny = false): LocalEnemy => ({ id, species, shiny });

describe('planEnemyRosterRepair (doc 51 §3)', () => {
    it('spawns an id the shared roster has and the scene lacks, as the shared one', () => {
        const plan = planEnemyRosterRepair(
            [body('enemy-0', 'Rattata')],
            roster({
                'enemy-0': live('Rattata'),
                'enemy-1': live('Pidgey', { pos: { x: 9, y: 2 }, dir: 'left', hp: 7, level: 6, shiny: true }),
            }),
        );
        expect(plan.spawn).toEqual([{
            enemyId: 'enemy-1',
            pos: { x: 9, y: 2 },
            dir: 'left',
            hp: 7,
            species: 'Pidgey',
            level: 6,
            shiny: true,
        }]);
        expect(plan.remove).toEqual([]);
        expect(plan.respecies).toEqual([]);
    });

    it('leaves an enemy the shared roster has at 0 HP to its defeat', () => {
        const plan = planEnemyRosterRepair(
            [body('enemy-1', 'Pidgey')],
            roster({ 'enemy-0': live('Rattata', { hp: 0 }), 'enemy-1': live('Zubat', { hp: 0 }) }),
        );
        expect(plan).toEqual({ spawn: [], remove: [], respecies: [] });
    });

    it('removes a living local enemy the shared roster lacks', () => {
        const plan = planEnemyRosterRepair(
            [body('enemy-0', 'Rattata'), body('enemy-7', 'Zubat')],
            roster({ 'enemy-0': live('Rattata') }),
        );
        expect(plan).toEqual({ spawn: [], remove: ['enemy-7'], respecies: [] });
    });

    it('re-species a local enemy whose species or shininess disagrees', () => {
        const plan = planEnemyRosterRepair(
            [body('enemy-0', 'Rattata'), body('enemy-1', 'Pidgey'), body('enemy-2', 'Zubat')],
            roster({
                'enemy-0': live('Caterpie'),
                'enemy-1': live('Pidgey', { shiny: true }),
                'enemy-2': live('Zubat'),
            }),
        );
        expect(plan.respecies.map(e => [e.enemyId, e.species, e.shiny])).toEqual([
            ['enemy-0', 'Caterpie', false],
            ['enemy-1', 'Pidgey', true],
        ]);
        expect(plan.spawn).toEqual([]);
        expect(plan.remove).toEqual([]);
    });

    it('does not read a level change as a split — a Joy Seed moves it on one screen only', () => {
        const plan = planEnemyRosterRepair(
            [body('enemy-0', 'Rattata')],
            roster({ 'enemy-0': live('Rattata', { level: 9 }) }),
        );
        expect(isEmptyRepair(plan)).toBe(true);
    });

    it('plans nothing on the host, whose scene IS the roster', () => {
        const plan = planEnemyRosterRepair(
            [body('enemy-0', 'Rattata'), body('enemy-7', 'Zubat')],
            roster({ 'enemy-0': live('Caterpie'), 'enemy-1': live('Pidgey') }, { hosting: true }),
        );
        expect(plan).toEqual({ spawn: [], remove: [], respecies: [] });
        expect(isEmptyRepair(plan)).toBe(true);
    });

    it('leaves a defeated id to the defeat path, whichever side still holds it', () => {
        const plan = planEnemyRosterRepair(
            // A local body the host has already killed (its event is on the way).
            [body('enemy-3', 'Zubat')],
            roster(
                // …and a shared entry for a kill this client made first.
                { 'enemy-4': live('Pidgey') },
                { defeated: ['enemy-3', 'enemy-4'] },
            ),
        );
        expect(isEmptyRepair(plan)).toBe(true);
    });

    it('builds nothing it has not been told: unknown species, or no tile yet', () => {
        const plan = planEnemyRosterRepair(
            [body('enemy-0', 'Rattata')],
            roster({
                'enemy-0': live('', { level: 0 }),
                'enemy-1': live('', { level: 0 }),
                'enemy-2': live('Pidgey', { pos: { x: -1, y: -1 } }),
            }),
        );
        expect(isEmptyRepair(plan)).toBe(true);
    });

    it('plans in id order, so every client repairs a split the same way', () => {
        const plan = planEnemyRosterRepair(
            [body('enemy-9', 'Zubat'), body('enemy-8', 'Zubat')],
            roster({ 'enemy-2': live('Pidgey'), 'enemy-1': live('Pidgey') }),
        );
        expect(plan.spawn.map(e => e.enemyId)).toEqual(['enemy-1', 'enemy-2']);
        expect(plan.remove).toEqual(['enemy-8', 'enemy-9']);
    });
});
