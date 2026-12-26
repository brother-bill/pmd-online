import { TestBed } from '@angular/core/testing';
import { seededRunFor } from '@singularity/pmd-contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { placementFor } from '../../../../shared/config/regions/regions.config';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { RASCAL_CHASE_ID } from '../../../story/config/story-runs.config';
import { GatheringLineService } from '../../services/gathering-line.service';
import { WorldMapHereService } from '../../services/world-map-here.service';
import { HubWorldScene } from './hub-world.scene';

/**
 * Every run launched from the square marks the departure (R73). The story
 * run (`launchStoryRun`) and the gate's `launchRun` never did, so while the
 * dungeon loaded behind the curtain the square still offered its walk-ups,
 * its roads and its click walk, and its cursor read keepers whose sheets the
 * dungeon's entry had swept. They all hand off through `changeScene`.
 */

interface StandIn {
    hubVisitId: number;
    departing: boolean;
    player: { inputLocked: boolean };
    sys: { isTransitioning: () => boolean; settings: { isTransition: boolean } };
    transitionToLazy: ReturnType<typeof vi.fn>;
    gatheringLine: GatheringLineService;
    run: DungeonRunService;
    worldMapHere: WorldMapHereService;
}

function square(options: { handsOff: boolean; locked?: boolean }): StandIn {
    const phaser = { outgoing: false };
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        hubVisitId: 3,
        departing: false,
        player: { inputLocked: options.locked ?? false },
        scene: { isActive: () => true, key: 'HubWorldScene' },
        sys: { isTransitioning: () => phaser.outgoing, settings: { isTransition: false } },
        transitionToLazy: vi.fn(async () => {
            // Phaser takes the handoff, or refuses it.
            if (options.handsOff) phaser.outgoing = true;
        }),
        gatheringLine: new GatheringLineService(),
        pitGate: { cancel: vi.fn() },
        run: TestBed.inject(DungeonRunService),
        worldMapHere: TestBed.inject(WorldMapHereService),
    });
    return hub as unknown as StandIn;
}

const changeScene = (hub: StandIn) => (HubWorldScene.prototype.changeScene as (this: StandIn) => Promise<void>).call(hub);

describe('a run launched from the square marks its departure (R73)', () => {
    it('departs and locks the walker before the dungeon is asked for, and stays departed once handed off', async () => {
        const hub = square({ handsOff: true });
        hub.transitionToLazy.mockImplementationOnce(async () => {
            expect(hub.departing).toBe(true);
            expect(hub.player.inputLocked).toBe(true);
            hub.sys.isTransitioning = () => true;
        });
        await changeScene(hub);
        expect(hub.transitionToLazy).toHaveBeenCalledWith('DungeonScene', undefined, expect.any(Function));
        expect(hub.departing).toBe(true);
        expect(hub.player.inputLocked).toBe(true);
    });

    // Doc 66 §4: the "Gathering the party…" line is the square's, and the
    // handoff starting takes it down, whatever wait is still pending.
    it('takes the gathering line down before the dungeon is asked for', async () => {
        vi.useFakeTimers();
        try {
            const hub = square({ handsOff: true });
            void hub.gatheringLine.during(new Promise(() => undefined));
            await vi.advanceTimersByTimeAsync(10_000);
            expect(hub.gatheringLine.visible()).toBe(true);
            hub.transitionToLazy.mockImplementationOnce(async () => {
                expect(hub.gatheringLine.visible()).toBe(false);
            });
            await changeScene(hub);
            expect(hub.transitionToLazy).toHaveBeenCalledOnce();
        } finally {
            vi.useRealTimers();
        }
    });

    it('gives the square back when the handoff never happened', async () => {
        const hub = square({ handsOff: false });
        await changeScene(hub);
        expect(hub.departing).toBe(false);
        expect(hub.player.inputLocked).toBe(false);
    });

    it('leaves a lock it did not take where it found it', async () => {
        const hub = square({ handsOff: false, locked: true });
        await changeScene(hub);
        expect(hub.departing).toBe(false);
        expect(hub.player.inputLocked).toBe(true);
    });
});

/**
 * "You are here" follows every run the square launches (doc 41 §9 W4). A
 * followed, rejoined or resumed run never passes the gate, so the handoff
 * they share stamps it. The run is the REAL service's, so the id is the one
 * a dungeon would read.
 */
describe('a run launched from the square stamps where it goes on the world map', () => {
    let run: DungeonRunService;
    let here: WorldMapHereService;

    beforeEach(() => {
        run = TestBed.inject(DungeonRunService);
        here = TestBed.inject(WorldMapHereService);
        // Somewhere no run below goes, so an untouched marker still reads it.
        here.setOutTo('the-worlds-edge');
    });

    it('stamps the region a placed dungeon stands in', async () => {
        const def = getDungeonById('tiny-woods')!;
        const regionId = placementFor(def.id)!.regionId;
        expect(regionId).not.toBe('the-worlds-edge');
        run.startRun(def);
        await changeScene(square({ handsOff: true }));
        expect(here.region()).toBe(regionId);
        // The gate opens on it next time (owner 2026-12-23).
        expect(here.dungeon()).toBe(def.id);
    });

    // These wear a borrowed dungeon's skin, which IS on a region:
    // the skin's id would move the marker there.
    it.each<[string, () => void]>([
        ['the Pit', () => run.startPitRun(1)],
        ['a raid', () => {
            const raid = { sourceDungeonId: 'tiny-woods', boss: 'Mew', dexNo: 151 };
            expect(run.startRaidRun({ weekKey: '2026-W38', raid } as never, 9)).toBe(true);
        }],
        ['a seeded run', () => {
            const day = seededRunFor('2026-12-28')!;
            // On the day's own generator, so a generator bump never refuses it.
            expect(run.startSeededRun(day, day.generatorVersion)).toBeNull();
        }],
    ])('%s leaves the marker alone, whatever skin it wears', async (_name, start) => {
        start();
        const skin = placementFor(run.dungeon()!.id)?.regionId;
        expect(skin).toBeDefined();
        expect(skin).not.toBe('the-worlds-edge');
        await changeScene(square({ handsOff: true }));
        expect(here.region()).toBe('the-worlds-edge');
        expect(here.dungeon()).toBeNull();
    });

    it('a story run leaves the marker alone', async () => {
        expect(run.startStoryRun(RASCAL_CHASE_ID)).toBe(true);
        await changeScene(square({ handsOff: true }));
        expect(here.region()).toBe('the-worlds-edge');
        expect(here.dungeon()).toBeNull();
    });
});
