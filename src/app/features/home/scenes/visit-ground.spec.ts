import { describe, expect, it } from 'vitest';
import { getModelHome } from '../config/model-homes';
import { DEFAULT_TERRAIN, terrainFor } from '../../../shared/config/terrain-registry';
import type { BaseTerrainId, TerrainId } from '../../../shared/config/terrain-registry';
import type { HomeSnapshot } from '../../../shared/lib/home-snapshot/home-snapshot';
import { groundMove, visitGround } from './visit-ground';

/**
 * Which camp a visit stands on, and how the plot gets there (doc 33 §3, W5a).
 *
 * `base-terrain.spec.ts`'s visit case is the e2e for this. It went red with
 * #572, which gave the yard watcher its own restage. The visit's ground was
 * still chosen correctly. What broke was the MOVE: two callers each restarted
 * the scene. When both restarts landed in one frame, the second stop read as
 * leaving the plot and ended the visit, so the visitor came back up on their
 * own forest. When the watcher's restart landed under the visit's fade, it
 * destroyed the camera that fade was waiting on, and the visit never
 * finished.
 *
 * PlotScene cannot be imported here: it pulls the Angular scene graph and
 * Trystero into the shared module cache (see `home-room.scene.spec.ts`). So
 * the scene's part is modelled below, with only the lifecycle that matters
 * here, and the real decision (`groundMove`) sits in the middle of it.
 */

const FOREST = terrainFor('forest');
const chansey = (): HomeSnapshot => getModelHome('chansey')!.snapshot;

describe('visitGround: whose camp is on screen', () => {
    it("puts a visitor on the host's camp: Chansey's model home is the spring", () => {
        expect(visitGround(chansey(), FOREST).id).toBe('spring');
    });

    it('is our own pick when nobody is being visited', () => {
        expect(visitGround(null, FOREST).id).toBe('forest');
        expect(visitGround(null, terrainFor('cliff')).id).toBe('cliff');
    });

    it("clamps a host's unknown camp to the default, like the rest of a snapshot", () => {
        const odd = { terrain: 'moon' as BaseTerrainId };
        expect(visitGround(odd, terrainFor('cliff')).id).toBe(DEFAULT_TERRAIN);
    });

    it.each([
        ['beau-plains', 'forest'],
        ['mt-cleft', 'cliff'],
        ['frigid-cavern', 'cliff'],
        ['peanut-swamp', 'spring'],
        ['boulder-cave', 'cavestop'],
        ['scorched-plains', 'cliff'],
        ['garden', 'forest'],
        ['snow', 'cliff'],
        ['canyon', 'cliff'],
    ] as const)("stands a host whose save still says %s on the %s camp, never on the zone", (zone, camp) => {
        // An old save's ground, as a payload that skipped the sanitiser.
        const stale = { terrain: zone as string as BaseTerrainId };
        expect(visitGround(stale, terrainFor('spring')).id).toBe(camp);
    });

    it('gives each model home its own camp, so the e2e visit is a real move', () => {
        const camps = ['bidoof', 'chansey', 'boarded'].map(
            id => visitGround(getModelHome(id)!.snapshot, FOREST).id,
        );
        expect(camps).toEqual(['cavestop', 'spring', 'forest']);
    });
});

describe('groundMove: one restart, owned by the visit', () => {
    const base = { onScreen: 'forest', wanted: 'spring', leaving: false, heldByVisit: false };

    it('stays when the camp on screen is the one wanted', () => {
        expect(groundMove({ ...base, wanted: 'forest' })).toBe('stay');
    });

    it('restarts onto a different camp', () => {
        expect(groundMove(base)).toBe('restart');
    });

    it('holds the watcher while a visit transition owns the move', () => {
        expect(groundMove({ ...base, heldByVisit: true })).toBe('held');
    });

    it('never queues a second restart behind the first', () => {
        expect(groundMove({ ...base, leaving: true })).toBe('leaving');
        // …and not even when the ground looks right again: a scene that is
        // leaving draws nothing.
        expect(groundMove({ ...base, wanted: 'forest', leaving: true })).toBe('leaving');
    });

    it('restarts onto the SAME camp when the visit retired the stage in flight', () => {
        // Nothing else will ever finish a stage whose visit owner changed.
        expect(groundMove({ ...base, wanted: 'forest', retired: true })).toBe('restart');
        // …but still one restart, and still not under somebody else's fade.
        expect(groundMove({ ...base, wanted: 'forest', retired: true, leaving: true })).toBe('leaving');
        expect(groundMove({ ...base, wanted: 'forest', retired: true, heldByVisit: true })).toBe('held');
    });
});

/**
 * The plot's ground moves, the way Phaser and PlotScene run them.
 *
 * - `scene.restart()` queues a stop and a start, and the queue drains on the
 *   next game step (`SceneManager.processQueue`).
 * - A stop is `onShutdown`. It ends the visit unless `restaging` is set.
 * - A start is `create`. `resetVisitState` clears `restaging`, and
 *   `resolveDescriptor` reads the ground through `visitGround`.
 *
 * `ask` is `PlotScene.restageForTerrain`. `ignoreLeaving` turns its
 * second-restart guard off, to show that the model reproduces the e2e's
 * failure without it.
 */
class PlotModel {
    onScreen: TerrainId = 'forest';
    restaging = false;
    visitBusy = false;
    snapshot: HomeSnapshot | null = null;
    restarts = 0;
    private queue: ('stop' | 'start')[] = [];

    constructor(private readonly ignoreLeaving = false) {}

    ask(caller: 'visit' | 'watcher'): boolean {
        const move = groundMove({
            onScreen: this.onScreen,
            wanted: visitGround(this.snapshot, FOREST).id,
            leaving: this.restaging && !this.ignoreLeaving,
            heldByVisit: caller === 'watcher' && this.visitBusy,
        });
        if (move === 'restart') {
            this.restaging = true;
            this.restarts++;
            this.queue.push('stop', 'start');
        }
        return move !== 'stay';
    }

    step(): void {
        for (const op of this.queue.splice(0)) {
            if (op === 'stop') {
                if (!this.restaging) this.snapshot = null;
            } else {
                this.restaging = false;
                this.onScreen = visitGround(this.snapshot, FOREST).id;
            }
        }
    }
}

describe('a visit to a base on another camp (the scene, modelled)', () => {
    it("lands on the host's garden when the watcher fires under the visit's fade", () => {
        const plot = new PlotModel();
        // beginVisit: busy, the store goes ready, the fade starts…
        plot.visitBusy = true;
        plot.snapshot = chansey();
        // …and the yard watcher sees the snapshot mid-fade. It waits for the visit.
        expect(plot.ask('watcher')).toBe(true);
        expect(plot.restarts).toBe(0);
        // The fade ends, and the visit restages.
        expect(plot.ask('visit')).toBe(true);
        plot.visitBusy = false;
        plot.step();
        expect(plot.restarts).toBe(1);
        expect(plot.onScreen).toBe('spring');
        expect(plot.snapshot).not.toBeNull();
    });

    it('queues one restart when the watcher and the visit ask in the same frame', () => {
        // A visit begun while the scene is still staging. The watcher is
        // created after the visit started, and its first run lands with the
        // visit's own restage, after the visit is no longer busy.
        const plot = new PlotModel();
        plot.snapshot = chansey();
        expect(plot.ask('visit')).toBe(true);
        expect(plot.ask('watcher')).toBe(true);
        plot.step();
        expect(plot.restarts).toBe(1);
        expect(plot.onScreen).toBe('spring');
        expect(plot.snapshot).not.toBeNull();
    });

    it('without the guard, two restarts in one frame put the visitor back on their own camp', () => {
        // The control: this is the e2e failure, reproduced by the model.
        const plot = new PlotModel(true);
        plot.snapshot = chansey();
        plot.ask('visit');
        plot.ask('watcher');
        plot.step();
        expect(plot.restarts).toBe(2);
        expect(plot.snapshot).toBeNull();
        expect(plot.onScreen).toBe('forest');
    });

    it('goes home to our own camp when the visit ends', () => {
        const plot = new PlotModel();
        plot.snapshot = chansey();
        plot.ask('visit');
        plot.step();
        expect(plot.onScreen).toBe('spring');

        // returnToOwnPlot: busy, the store ends the visit, the watcher waits.
        plot.visitBusy = true;
        plot.snapshot = null;
        plot.ask('watcher');
        expect(plot.restarts).toBe(1);
        plot.ask('visit');
        plot.visitBusy = false;
        plot.step();
        expect(plot.restarts).toBe(2);
        expect(plot.onScreen).toBe('forest');
    });
});
