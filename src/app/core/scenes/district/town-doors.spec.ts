import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { GuildGroundsScene } from './guild-grounds.scene';
import { LandingScene } from './landing.scene';
import { HubWorldScene } from '../hub-world/hub-world.scene';
import { FeatureGateService } from '../../services/town/feature-gate.service';
import { ProgressService } from '../../services/progress/progress.service';
import { SaveService } from '../../services/save/save.service';
import { RANK_TIERS } from '../../../shared/config/rank.config';

/**
 * The dojo and the pond each have ONE predicate: their town-feature row,
 * read through `FeatureGateService` (audit 2026-09-11 §F3/§F4). Before, the
 * dojo's door opened on Act 1 or Silver while its Charter row waited for the
 * charter and Mt. Blaze, and the pond's door read a beat the Charter did not
 * — the place and the ledger told the player two things.
 *
 * So for each feature, across the truth table (neither road, the story road
 * only, the rank road only, both), every place that answers "is it open?"
 * gives the Charter page's answer: the station itself, and the square's
 * signpost for the road it stands up. The service is the real one over a
 * fake save; the scenes are stand-ins driven through their prototypes, as
 * `district-story-moments.spec.ts` does — a real district needs a Phaser game.
 */

interface Profile {
    rankPoints: number;
    story?: { beats: Record<string, boolean> };
}

function configure(profile: () => Promise<Profile>, clearedIds: string[] = []) {
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: { getProfile: profile } },
            {
                provide: ProgressService,
                useValue: {
                    whenLoaded: async () => undefined,
                    clearedIds: () => new Set(clearedIds),
                    arrivedRegionIds: () => new Set<string>(),
                },
            },
        ],
    });
    const featureGates = TestBed.inject(FeatureGateService);
    const standIn = <T extends object>(proto: T) =>
        Object.assign(Object.create(proto), { featureGates }) as T;
    const guildGrounds = standIn(GuildGroundsScene.prototype);
    const landing = standIn(LandingScene.prototype);
    const hub = standIn(HubWorldScene.prototype);
    const call = (scene: object, method: string) =>
        (scene as Record<string, () => Promise<boolean>>)[method].call(scene);
    return {
        /** The Charter page's row — what the Team Log renders. */
        charter: async (id: 'dojo' | 'pond') =>
            (await featureGates.snapshot()).find(row => row.def.id === id)!.remembered,
        dojoDoor: () => call(guildGrounds, 'isDojoUnlocked'),
        northSignOpen: async () => !(await call(hub, 'isNorthGateShut')),
        pondDoor: () => call(landing, 'isPondOpen'),
        southSignOpen: async () => !(await call(hub, 'isSouthGateShut')),
    };
}

const rpFor = (tier: number) => RANK_TIERS.find(t => t.tier === tier)!.rpNeeded;

const spine = (beats: string[]) =>
    Object.fromEntries(beats.map(beat => [`spine.${beat}`, true] as const));

interface Row {
    name: string;
    beats: string[];
    cleared: string[];
    tier: number;
    open: boolean;
}

/** Owner 2026-09-28: the dojo opens on Act 1 (`act1.lugia`) OR Silver (tier 3). */
const DOJO: Row[] = [
    { name: 'no beat, below Silver', beats: [], cleared: [], tier: 2, open: false },
    { name: 'act1.lugia only', beats: ['act1.lugia'], cleared: [], tier: 1, open: true },
    { name: 'Silver only', beats: [], cleared: [], tier: 3, open: true },
    { name: 'both', beats: ['act1.lugia'], cleared: [], tier: 3, open: true },
    // The Charter row's OLD anchor no longer opens anything
    {
        name: 'charter + Mt. Blaze (the old row), below Silver',
        beats: ['square.charter'],
        cleared: ['mt-blaze'],
        tier: 2,
        open: false,
    },
];

/** The pond's door as the Landing applied it: first graypatch + Tiny Woods, OR Bronze (tier 2). */
const POND: Row[] = [
    { name: 'no beat, below Bronze', beats: [], cleared: ['tiny-woods'], tier: 1, open: false },
    {
        name: 'first graypatch + Tiny Woods only',
        beats: ['act1.first-graypatch'],
        cleared: ['tiny-woods'],
        tier: 1,
        open: true,
    },
    { name: 'Bronze only', beats: [], cleared: [], tier: 2, open: true },
    {
        name: 'both',
        beats: ['act1.first-graypatch'],
        cleared: ['tiny-woods'],
        tier: 2,
        open: true,
    },
    // Half the story road is no road
    {
        name: 'first graypatch without Tiny Woods',
        beats: ['act1.first-graypatch'],
        cleared: [],
        tier: 1,
        open: false,
    },
    // The Charter row's OLD anchor no longer opens anything
    {
        name: 'charter + Frosty Forest (the old row), below Bronze',
        beats: ['square.charter'],
        cleared: ['frosty-forest'],
        tier: 1,
        open: false,
    },
];

function saveFor(row: Row) {
    return configure(
        async () => ({ rankPoints: rpFor(row.tier), story: { beats: spine(row.beats) } }),
        row.cleared,
    );
}

describe('town doors read their Charter row — the dojo', () => {
    for (const row of DOJO) {
        it(`${row.name}: ${row.open ? 'open' : 'shut'} at the door, the sign and the Charter`, async () => {
            const gates = saveFor(row);
            expect(await gates.charter('dojo')).toBe(row.open);
            expect(await gates.dojoDoor()).toBe(row.open);
            expect(await gates.northSignOpen()).toBe(row.open);
        });
    }
});

describe('town doors read their Charter row — the pond', () => {
    for (const row of POND) {
        it(`${row.name}: ${row.open ? 'open' : 'shut'} at the pier, the sign and the Charter`, async () => {
            const gates = saveFor(row);
            expect(await gates.charter('pond')).toBe(row.open);
            expect(await gates.pondDoor()).toBe(row.open);
            expect(await gates.southSignOpen()).toBe(row.open);
        });
    }

    it('the unlock scene having played keeps the pier open (its beat grandfathers)', async () => {
        const gates = configure(async () => ({
            rankPoints: 0,
            story: { beats: spine(['square.pond']) },
        }));
        expect(await gates.charter('pond')).toBe(true);
        expect(await gates.pondDoor()).toBe(true);
        expect(await gates.southSignOpen()).toBe(true);
    });
});

describe('town doors on a save with nothing to read', () => {
    it('a fresh profile (no story record, no RP) keeps both shut everywhere', async () => {
        const gates = configure(async () => ({ rankPoints: 0 }));
        expect(await gates.charter('dojo')).toBe(false);
        expect(await gates.charter('pond')).toBe(false);
        expect(await gates.dojoDoor()).toBe(false);
        expect(await gates.northSignOpen()).toBe(false);
        expect(await gates.pondDoor()).toBe(false);
        expect(await gates.southSignOpen()).toBe(false);
    });

    it('an unreadable profile is shut at every door, never crashed open', async () => {
        const gates = configure(() => Promise.reject(new Error('profile unreadable')));
        await expect(gates.dojoDoor()).resolves.toBe(false);
        await expect(gates.northSignOpen()).resolves.toBe(false);
        await expect(gates.pondDoor()).resolves.toBe(false);
        await expect(gates.southSignOpen()).resolves.toBe(false);
    });
});
