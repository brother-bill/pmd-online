import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../../shared/types/grid';
import { SUBSTITUTE_SPRITE_ID } from '../../../../shared/lib/pokemon-sprite/sprite-fallback';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DEFAULT_PMD_STAT_STAGES } from '../../../../shared/lib/pokemon-data';
import { traversalFor } from './terrain-traversal';
import type { DungeonEntity, EntityAction, EntityStats } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Decoy / Substitute (doc 30 §1.1, G4b): a bait body standing on the
 * caster's side of the board. Foes aggro onto it instead of the real target
 * (`EnemyAI.findTarget`), it soaks `BALANCE.decoyHp`, and that is all of it.
 *
 * Everything it deliberately is NOT is the design:
 *
 *  - it takes no turn (`waitForAction` always waits, and nothing puts it in
 *    a turn queue anyway — `EntityGrid` keeps decoys out of getAllAllies /
 *    getAllEnemies, so the party loops and the enemy loops never see one);
 *  - it holds no PP, earns no XP, is never recruited, and never counts
 *    toward the annihilation-victory check;
 *  - it carries no moves, so every AI scoring pass that reads `moves` reads
 *    an empty list rather than a fake kit.
 *
 * The sprite is optional and arrives LATE. Combat resolution is synchronous
 * and sprite loading is not, so the engine stands the decoy on the grid
 * immediately and attaches art when the atlas lands (`attachSprite`). A
 * decoy whose art never arrives is invisible but completely functional —
 * which is the right failure, because the alternative is a move that does
 * nothing while the CDN is slow.
 */
export class DecoyEntity implements DungeonEntity {
    readonly isPlayer = false;
    readonly isDecoy = true;
    /**
     * Substitute's own sprite id — the `0000` the game already falls back to
     * for a species it has no art for (`pmd-species-adapter`), which happens
     * to BE the Substitute doll — and the doll a sprite whose own art fails
     * falls back to (sprite-fallback.ts).
     */
    static readonly SPRITE_ID = SUBSTITUTE_SPRITE_ID;
    static readonly SPECIES = 'Substitute';

    readonly speciesName = DecoyEntity.SPECIES;
    readonly pokemonId = DecoyEntity.SPRITE_ID;
    direction: Direction8 = 'down';
    moves: string[] = [];
    stats: EntityStats;

    private animationDriver?: IDungeonAnimationDriver;
    private sprite?: Phaser.GameObjects.Sprite;
    private shadow?: Phaser.GameObjects.Sprite;
    private destroyed = false;

    constructor(
        readonly id: string,
        /** The caster's side — decides who aggros onto it. */
        readonly isAlly: boolean,
        public position: GridPosition,
        /** Level shown in the combat log; the decoy's HP is fixed regardless. */
        level: number,
    ) {
        this.stats = {
            hp: BALANCE.decoyHp,
            maxHp: BALANCE.decoyHp,
            // Bulk exists only so the damage calc has numbers to divide by:
            // a decoy is meant to fall, and the HP pool is the whole tuning
            // knob. Attack values are zero-ish for the same reason — nothing
            // ever asks it to swing.
            atk: 1,
            def: 1,
            spAtk: 1,
            spDef: 1,
            speed: 1,
            level,
            types: ['Normal'],
            statStages: { ...DEFAULT_PMD_STAT_STAGES },
            travelSpeed: 1,
            traversal: traversalFor(['Normal']),
        };
    }

    /** Give the standing decoy its art once the atlas has loaded. */
    attachSprite(driver: IDungeonAnimationDriver): void {
        // The decoy may have been knocked down (or the floor changed) while
        // the atlas was in flight — attaching then would leak a sprite with
        // no owner to destroy it.
        if (this.destroyed || this.animationDriver) return;
        this.animationDriver = driver;
        const sprites = driver.initSprites(tileToWorld(this.position.x), tileToWorld(this.position.y));
        this.sprite = sprites.sprite;
        this.shadow = sprites.shadow;
        driver.ensureAnimations();
        driver.setIdle(this.direction);
    }

    /** A warp or a placement: the doll lands on the tile with its grid position. */
    warpTo(pos: GridPosition, direction?: Direction8): void {
        this.position = { x: pos.x, y: pos.y };
        if (direction) this.direction = direction;
        const worldX = tileToWorld(pos.x);
        const worldY = tileToWorld(pos.y);
        this.sprite?.setPosition(worldX, worldY);
        this.shadow?.setPosition(worldX, worldY);
    }

    async waitForAction(): Promise<EntityAction> {
        return { type: 'wait' };
    }

    async executeAction(): Promise<void> {
        /* a decoy does nothing; it is only ever a target */
    }

    destroy(): void {
        this.destroyed = true;
        this.sprite?.destroy();
        this.shadow?.destroy();
        this.sprite = undefined;
        this.shadow = undefined;
        this.animationDriver = undefined;
    }
}
