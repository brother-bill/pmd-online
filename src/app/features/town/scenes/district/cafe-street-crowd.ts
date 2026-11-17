import type Phaser from 'phaser';
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HUB_NPC_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { CutsceneStage, stageDirection } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StageActor } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { Direction8 } from '../../../../shared/types/grid';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { freshSeed } from '../../../../shared/lib/util/rng';
import { customerSpecies } from '../../../restaurant/lib/kitchen/kitchen-machine';
import type { LightingPhase } from '../../../../shared/lib/lighting/lighting-clock';
import { CafeStreet, strollerAt, streetLane } from './cafe-street';
import type { StreetStroller } from './cafe-street';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { sortMonByFeet } from '../../../../core/scenes/district-kit/district-plumbing';

export interface CafeStreetCrowdDeps {
    scene: Phaser.Scene;
    loader: PokemonLoaderService;
    /** The café's station anchor (Spinda's post in the doorway). */
    anchor: MapPoint;
    /** The hub clock's phase now. */
    phase(): LightingPhase;
    /** The town has remembered the café: shut, nobody goes in or out. */
    open(): boolean;
    /** A cutscene or story beat owns the grounds: the lane empties and stays empty. */
    quiet(): boolean;
    rng?: () => number;
}

/** How far outside the camera the lane may be and still count as on screen, world px. */
const ON_SCREEN_MARGIN = 32;
/** The phase is a clock read: every few seconds is plenty. */
const PHASE_REFRESH_MS = 5000;

/**
 * The street half of the idle café (`cafe-street.ts` decides; this draws).
 *
 * Its strollers are the town's own regulars (`townRegulars`, through the
 * shift's `customerSpecies`), drawn as `CutsceneStage` actors sorted on the
 * map's feet rule, with the walk set only (`HUB_NPC_ANIMATIONS`). Nothing is
 * solid and nothing reads input.
 *
 * It costs nothing while it cannot be seen: no step and no draw while the
 * tab is hidden, or while the lane is off the camera — the Guild Grounds is
 * a big map, and the café is in one corner of it.
 */
export class CafeStreetCrowd {
    private readonly street: CafeStreet;
    private readonly stage: CutsceneStage;
    private readonly lane: MapPoint[];
    private readonly bounds: { x0: number; y0: number; x1: number; y1: number };
    private readonly bodies = new Map<number, { actor: StageActor; facing: Direction8 }>();
    private readonly spawning = new Set<number>();
    private castReady = false;
    private phaseNow?: LightingPhase;
    private phaseAgeMs = 0;
    private destroyed = false;

    constructor(private readonly deps: CafeStreetCrowdDeps) {
        const rng = deps.rng ?? mulberry32(freshSeed());
        const cast = customerSpecies(rng, []).slice(0, BALANCE.restaurant.ambience.castSize);
        this.lane = streetLane(deps.anchor);
        this.street = new CafeStreet(this.lane, cast, rng);
        this.stage = new CutsceneStage(deps.scene, deps.loader, undefined, sortMonByFeet);
        const xs = this.lane.map(p => p.x);
        const ys = this.lane.map(p => p.y);
        this.bounds = {
            x0: Math.min(...xs) - ON_SCREEN_MARGIN,
            y0: Math.min(...ys) - ON_SCREEN_MARGIN * 2,
            x1: Math.max(...xs) + ON_SCREEN_MARGIN,
            y1: Math.max(...ys) + ON_SCREEN_MARGIN,
        };
        void this.stage
            .ensureLoaded(cast.map(species => ({ species, animations: HUB_NPC_ANIMATIONS })))
            .catch(() => undefined)
            .then(() => {
                this.castReady = true;
            });
    }

    /** Once a frame. */
    update(deltaMs: number): void {
        if (this.destroyed) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        if (this.deps.quiet()) {
            if (this.street.strollers.length > 0) this.street.clear();
            this.sync();
            return;
        }
        if (!this.onScreen()) return;
        this.phaseAgeMs += deltaMs;
        if (this.phaseNow === undefined || this.phaseAgeMs >= PHASE_REFRESH_MS) {
            this.phaseNow = this.deps.phase();
            this.phaseAgeMs = 0;
        }
        // A frame after a long stall does not teleport anybody down the lawn.
        this.street.step(Math.min(deltaMs, 100), this.phaseNow, this.deps.open());
        this.sync();
    }

    destroy(): void {
        this.destroyed = true;
        this.stage.destroyAll();
        this.bodies.clear();
        this.spawning.clear();
    }

    private onScreen(): boolean {
        const view = this.deps.scene.cameras.main?.worldView;
        if (!view) return true;
        const b = this.bounds;
        return view.right >= b.x0 && view.x <= b.x1 && view.bottom >= b.y0 && view.y <= b.y1;
    }

    private sync(): void {
        const live = new Set<number>();
        for (const stroller of this.street.strollers) {
            live.add(stroller.id);
            const body = this.bodies.get(stroller.id);
            if (body) this.place(body, stroller);
            else this.spawn(stroller);
        }
        for (const [id, body] of this.bodies) {
            if (live.has(id)) continue;
            this.stage.remove(body.actor);
            this.bodies.delete(id);
        }
    }

    private spawn(stroller: StreetStroller): void {
        if (!this.castReady || this.spawning.has(stroller.id)) return;
        this.spawning.add(stroller.id);
        const at = strollerAt(this.lane, stroller);
        void this.stage
            .spawn(stroller.species, at, { facing: 'down' })
            .then(actor => {
                this.spawning.delete(stroller.id);
                if (!actor) return;
                if (this.destroyed || !this.street.strollers.includes(stroller)) {
                    this.stage.remove(actor);
                    return;
                }
                actor.setAlpha(0);
                const body = { actor, facing: 'down' as Direction8 };
                this.bodies.set(stroller.id, body);
                this.place(body, stroller, true);
            })
            .catch(() => this.spawning.delete(stroller.id));
    }

    private place(body: { actor: StageActor; facing: Direction8 }, stroller: StreetStroller, fresh = false): void {
        const at = strollerAt(this.lane, stroller);
        body.actor.placeAt(at);
        body.actor.setAlpha(at.alpha);
        const facing = stageDirection(at.dx, at.dy);
        if (fresh || facing !== body.facing) {
            body.actor.driver.playWalk(facing);
            body.actor.direction = facing;
            body.facing = facing;
        }
    }
}
