import type Phaser from 'phaser';
import { HUB_PLAYER_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../shared/types/grid';
import type { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import type { ChefState, KitchenState } from '../lib/kitchen/kitchen-machine';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';
import { sortMonByFeet } from '../../../core/scenes/district-kit/district-plumbing';
import { facingFor } from './kitchen-move-input';
import { unitsToWorld } from './restaurant-map';

/**
 * Every chef, drawn from the machine's state (doc 45 §4.1, §4.3).
 *
 * During a service the walker's body is off and nothing here is physics:
 * each chef is a sprite whose position is READ off `KitchenState.chefs`,
 * interpolated between the last two applied ticks by how far into the next
 * one the wall clock is. That is the whole of "draw the kitchen from state"
 * for bodies, and it is the same for the local chef as for anybody else —
 * solo, the local state IS the host's, so there is nothing to predict (R6
 * adds own-chef prediction for a party, §3.5).
 *
 * Each chef is their own leader species with the named
 * `HUB_PLAYER_ANIMATIONS` set, never FULL — the same set the district
 * walker loads, so the local chef's atlas is already in the registry when
 * the service starts.
 */
export interface ChefBody {
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
    driver: PMDAnimationDriver;
    /** What the sprite is doing, so a frame that changes nothing touches nothing. */
    walking: boolean;
    facing: Direction8;
}

/** Linear blend of two chef positions, in units — `alpha` 0 is `from`. */
export function chefAt(from: ChefState, to: ChefState, alpha: number): { x: number; y: number } {
    const a = Math.min(1, Math.max(0, alpha));
    return { x: from.x + (to.x - from.x) * a, y: from.y + (to.y - from.y) * a };
}

export class KitchenView {
    private readonly bodies = new Map<number, ChefBody>();
    private destroyed = false;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly loader: PokemonLoaderService,
        /** A chef's coat by peer id — the scene's `chefVariant`; base by default. */
        private readonly coatFor: (peer: string) => SpriteVariant = () => ({}),
    ) {}

    /**
     * Load a body per chef. Species are the roster's (dex ids, as the walker
     * uses). A chef whose sheet fails is simply not drawn — the machine does
     * not care whether anyone can see them.
     */
    async mount(state: KitchenState): Promise<void> {
        await Promise.all(
            state.chefs.map(async (chef, index) => {
                const manager = await this.loader
                    .loadPokemon(this.scene, chef.species, chef.species, {
                        ...this.coatFor(chef.peer),
                        animations: HUB_PLAYER_ANIMATIONS,
                    })
                    .catch(() => undefined);
                if (!manager || this.destroyed || !this.scene.scene.isActive()) return;
                const driver = new PMDAnimationDriver(this.scene, manager);
                const at = unitsToWorld(chef.x, chef.y);
                const { sprite, shadow } = driver.initSprites(at.x, at.y);
                driver.ensureAnimations();
                const facing = facingFor(chef.face);
                driver.setIdle(facing);
                sortMonByFeet(sprite, shadow);
                this.bodies.set(index, { sprite, shadow, driver, walking: false, facing });
            }),
        );
    }

    /** Once a frame, from the last two applied ticks. */
    render(state: KitchenState, prev: KitchenState, alpha: number): void {
        for (const [index, body] of this.bodies) {
            const to = state.chefs[index];
            if (!to) continue;
            const from = prev.chefs[index] ?? to;
            const units = chefAt(from, to, alpha);
            const at = unitsToWorld(units.x, units.y);
            body.sprite.setPosition(at.x, at.y);
            body.shadow.setPosition(at.x, at.y);
            sortMonByFeet(body.sprite, body.shadow);

            // Walking is "the machine moved you this tick", not "a key is
            // held": a chef pressed against a counter stands, as a walker
            // pressed against a wall does.
            const walking = to.move !== 0 && (to.x !== from.x || to.y !== from.y);
            const facing = facingFor(to.face, body.facing);
            if (walking === body.walking && facing === body.facing) continue;
            body.walking = walking;
            body.facing = facing;
            if (walking) body.driver.playWalk(facing);
            else body.driver.setIdle(facing);
        }
    }

    /** Where a chef's sprite stands right now (the walker goes back there at `ended`). */
    bodyAt(index: number): MapPoint | null {
        const body = this.bodies.get(index);
        return body ? { x: body.sprite.x, y: body.sprite.y } : null;
    }

    /**
     * A chef's body as everyone else should see it: where it stands, whether
     * the view is walking it and which way it faces. The café's presence
     * reads the local chef's (`RestaurantScene.presencePose`), so a player in
     * the lobby who is not in this service sees the cook walk and turn
     * rather than glide. Null while loading.
     */
    poseOf(index: number): { x: number; y: number; walking: boolean; facing: Direction8 } | null {
        const body = this.bodies.get(index);
        return body ? { x: body.sprite.x, y: body.sprite.y, walking: body.walking, facing: body.facing } : null;
    }

    /** A chef's sprite — what a chat bubble hangs over during a service. Null while loading. */
    spriteOf(index: number): Phaser.GameObjects.Sprite | null {
        return this.bodies.get(index)?.sprite ?? null;
    }

    /** A chef's animation driver — what the cosmetics layer dresses (doc 45 §16.7). Null while loading. */
    driverOf(index: number): PMDAnimationDriver | null {
        return this.bodies.get(index)?.driver ?? null;
    }

    /** Each mounted chef's body as drawn (the test API's readout). */
    snapshot(): { index: number; x: number; y: number; walking: boolean; facing: Direction8; anim: string | null }[] {
        return [...this.bodies.entries()].map(([index, body]) => ({
            index,
            x: body.sprite.x,
            y: body.sprite.y,
            walking: body.walking,
            facing: body.facing,
            anim: body.sprite.anims?.currentAnim?.key ?? null,
        }));
    }

    get size(): number {
        return this.bodies.size;
    }

    destroy(): void {
        this.destroyed = true;
        for (const body of this.bodies.values()) {
            body.sprite.destroy();
            body.shadow.destroy();
        }
        this.bodies.clear();
    }
}
