import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import type { DungeonStateManager as DungeonState } from './dungeon-state';

// Load the subjects after the mock is registered. Angular bundles these into
// shared chunks; eager imports can evaluate a chunk's Phaser dependency before
// this spec installs its mock when another spec has already loaded that chunk.
const { DungeonStateManager } = await import('./dungeon-state');
const { TileInteractionHandler } = await import('./turn-system/tile-interaction-handler');
const { AppEvents, EventBus } = await import('../../../shared/events');
const { playMonsterHouseDropIn, monsterHouseDropDurationMs } = await import(
    './monster-house-drop'
);
const { BALANCE } = await import('../../../shared/config/balance.config');
const { DungeonGenerator } = await import('./dungeon-generator/dungeon-generator');
import type { DropInSprite, DropInTweenConfig } from './monster-house-drop';
import type { DungeonEntity, TurnEngineContext } from './turn-system/entity-types';
import type { DungeonTurnStore } from './turn-system/dungeon-turn.store';
import type { Tile } from '../../../shared/lib/floor-generator';
import { pushLog } from '../../../../testing/log-text';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';

/** Open floor; tiles inside `house` carry the generator's monster-house flag. */
function makeTiles(width: number, height: number, house: { x: number; y: number }[]): Tile[][] {
    const inHouse = new Set(house.map(p => `${p.x},${p.y}`));
    const tiles: Tile[][] = [];
    for (let x = 0; x < width; x++) {
        tiles.push([]);
        for (let y = 0; y < height; y++) {
            tiles[x].push({
                terrain_flags: {
                    terrain_type: 1,
                    f_in_monster_house: inHouse.has(`${x},${y}`),
                },
                spawn_or_visibility_flags: {},
            } as unknown as Tile);
        }
    }
    return tiles;
}

const HOUSE = [
    { x: 2, y: 1 },
    { x: 3, y: 1 },
    { x: 2, y: 2 },
    { x: 3, y: 2 },
];

function makeState(): DungeonState {
    const state = new DungeonStateManager();
    state.processGenerationResult(makeTiles(6, 4, HOUSE), NEUTRAL_LOOT_KEY);
    return state;
}

describe('monster house — dungeon state', () => {
    it('extracts the generator-marked room', () => {
        const state = makeState();
        expect(state.hasMonsterHouse()).toBe(true);
        expect(state.monsterHouseArmed()).toBe(true);
        expect(state.isMonsterHouseAt(2, 1)).toBe(true);
        expect(state.isMonsterHouseAt(0, 0)).toBe(false);
        expect(state.getMonsterHouseTiles()).toHaveLength(4);
    });

    it('springs exactly once', () => {
        const state = makeState();
        expect(state.springMonsterHouse()).toBe(true);
        expect(state.monsterHouseArmed()).toBe(false);
        expect(state.springMonsterHouse()).toBe(false);
    });

    it('a floor without a house is never armed', () => {
        const state = new DungeonStateManager();
        state.processGenerationResult(makeTiles(6, 4, []), NEUTRAL_LOOT_KEY);
        expect(state.hasMonsterHouse()).toBe(false);
        expect(state.monsterHouseArmed()).toBe(false);
    });

    it('re-arms fresh on the next floor build', () => {
        const state = makeState();
        state.springMonsterHouse();
        state.processGenerationResult(makeTiles(6, 4, HOUSE), NEUTRAL_LOOT_KEY);
        expect(state.monsterHouseArmed()).toBe(true);
    });
});

describe('monster house — step trigger', () => {
    function harness() {
        const state = makeState();
        const store = {} as DungeonTurnStore;
        const handler = new TileInteractionHandler(state, store);
        const messages: string[] = [];
        const context = { addMessage: pushLog(messages) } as TurnEngineContext;
        const player = { isPlayer: true } as DungeonEntity;
        return { state, handler, context, player, messages };
    }

    it('the player stepping in springs the ambush and announces it', () => {
        const { state, handler, context, player, messages } = harness();
        const emit = vi.spyOn(EventBus, 'emit');

        handler.checkTile(player, { x: 2, y: 1 }, context);

        expect(state.monsterHouseArmed()).toBe(false);
        expect(messages.join(' ')).toMatch(/monster house/i);
        expect(emit).toHaveBeenCalledWith(AppEvents.MONSTER_HOUSE_TRIGGERED, { x: 2, y: 1 });
        emit.mockRestore();
    });

    it('later steps inside the sprung house do nothing', () => {
        const { handler, context, player, messages } = harness();
        handler.checkTile(player, { x: 2, y: 1 }, context);
        messages.length = 0;
        const emit = vi.spyOn(EventBus, 'emit');

        handler.checkTile(player, { x: 3, y: 2 }, context);

        expect(messages).toHaveLength(0);
        expect(emit).not.toHaveBeenCalledWith(
            AppEvents.MONSTER_HOUSE_TRIGGERED,
            expect.anything(),
        );
        emit.mockRestore();
    });

    it('non-player entities never spring it', () => {
        const { state, handler, context } = harness();
        const ally = { isPlayer: false, isAlly: true } as DungeonEntity;

        handler.checkTile(ally, { x: 2, y: 1 }, context);

        expect(state.monsterHouseArmed()).toBe(true);
    });
});

/**
 * A house the GENERATOR built, through the same state and trigger as above.
 * Every other test here marks the tiles by hand, and that is how it went
 * unseen that no generated floor had ever held one: the profile carried
 * `fixed_room_id: 1`, and the generator builds no Monster House on a fixed
 * floor (generator 18, Discord 2026-12-11).
 */
describe('monster house — a generated floor', () => {
    /** The first DL 20 floor, by seed, that rolled a house (about one in six do). */
    function generatedHouseFloor() {
        for (let seed = 1; seed <= 200; seed++) {
            const generated = DungeonGenerator.generateReachableFloor({ storeAllSteps: false, seed, dungeonLevel: 20 });
            const step = generated.result.generationSteps[generated.result.generationSteps.length - 1];
            if (step.floor_generation_status.has_monster_house) return step;
        }
        throw new Error('no Monster House in 200 DL 20 floors');
    }

    it('arms the room, baits it with items, and springs when the leader steps in', () => {
        const step = generatedHouseFloor();
        const tiles = step.dungeon_data.list_tiles;
        const state = new DungeonStateManager();
        state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);

        expect(state.monsterHouseArmed()).toBe(true);
        const house = state.getMonsterHouseTiles();
        expect(house.length).toBeGreaterThan(0);
        for (const tile of house) expect(tiles[tile.x][tile.y].terrain_flags.f_in_monster_house).toBe(true);
        // The bait: the room's own items, which the generator lays on top
        // of the floor's count.
        expect(state.getItemLocations().filter(item => state.isMonsterHouseAt(item.x, item.y)).length).toBeGreaterThan(0);

        const handler = new TileInteractionHandler(state, {} as DungeonTurnStore);
        const messages: string[] = [];
        const emit = vi.spyOn(EventBus, 'emit');
        handler.checkTile({ isPlayer: true } as DungeonEntity, house[0], { addMessage: pushLog(messages) } as TurnEngineContext);
        expect(state.monsterHouseArmed()).toBe(false);
        expect(emit).toHaveBeenCalledWith(AppEvents.MONSTER_HOUSE_TRIGGERED, house[0]);
        emit.mockRestore();
    });
});

/**
 * The drop-in (doc 30 §1.7). `monster-house-drop.ts` is deliberately
 * Phaser-free at the type level, so the fall is verified by recording the
 * tweens it asks for rather than by running any — the same trick
 * `screen-flash.spec.ts` uses on the camera.
 */
describe('monster house — the wave drops in', () => {
    const TILE_X = 120;
    const TILE_Y = 96;

    function fakeSprite(): DropInSprite & {
        alpha: number;
        scaleX: number;
        scaleY: number;
    } {
        return {
            x: TILE_X,
            y: TILE_Y,
            alpha: 1,
            scaleX: 1,
            scaleY: 1,
            setPosition(x: number, y: number) {
                this.x = x;
                this.y = y;
            },
            setAlpha(alpha: number) {
                this.alpha = alpha;
            },
            setScale(x: number, y = x) {
                this.scaleX = x;
                this.scaleY = y;
            },
        };
    }

    function recorder() {
        const added: DropInTweenConfig[] = [];
        return { added, add: (config: DropInTweenConfig) => void added.push(config) };
    }

    it('starts the sprite above its tile and falls it onto the shadow', () => {
        const sprite = fakeSprite();
        const shadow = fakeSprite();
        const tweens = recorder();

        playMonsterHouseDropIn(tweens, sprite, shadow, { index: 0, reducedMotion: false });

        // Lifted off the floor; the shadow never leaves it.
        expect(sprite.y).toBe(TILE_Y - BALANCE.monsterHouseDrop.heightPx);
        expect(shadow.y).toBe(TILE_Y);
        // The shadow is what says "that sprite is in the air".
        expect(shadow.scaleX).toBe(BALANCE.monsterHouseDrop.shadowStartScale);
        // Nothing is drawn until its own fall starts — a queued member must
        // not hang in the air waiting for its stagger.
        expect(sprite.alpha).toBe(0);
        expect(shadow.alpha).toBe(0);

        const fall = tweens.added.find(c => c.targets === sprite && c.y !== undefined);
        expect(fall?.y).toBe(TILE_Y);
        expect(fall?.duration).toBe(BALANCE.monsterHouseDrop.fallMs);
        // Gravity, not a glide.
        expect(fall?.ease).toBe('Quad.easeIn');

        const appear = tweens.added.find(c => c.targets === sprite && c.alpha !== undefined);
        expect(appear?.alpha).toBe(1);
        expect(appear?.duration).toBe(BALANCE.monsterHouseDrop.appearMs);

        const grow = tweens.added.find(c => c.targets === shadow);
        expect(grow?.scaleX).toBe(1);
        expect(grow?.alpha).toBe(1);
    });

    it('staggers the wave by its spawn order, and nothing else', () => {
        const stagger = BALANCE.monsterHouseDrop.staggerMs;
        for (const index of [0, 1, 4]) {
            const tweens = recorder();
            const landed = playMonsterHouseDropIn(tweens, fakeSprite(), fakeSprite(), {
                index,
                reducedMotion: false,
            });
            expect(tweens.added.every(c => c.delay === index * stagger)).toBe(true);
            expect(landed).toBe(
                index * stagger +
                    BALANCE.monsterHouseDrop.fallMs +
                    BALANCE.monsterHouseDrop.squashMs,
            );
        }
    });

    it('the whole wave arrives well inside a second', () => {
        // The pacing contract, held as a number rather than a comment: this
        // is cosmetic and on no await, but a wave that took three seconds to
        // finish landing would still read as the game having stopped. If a
        // retune makes this go red, the retune is the thing to look at.
        expect(monsterHouseDropDurationMs(BALANCE.monsterHouseWaveSize)).toBeLessThan(1000);
        expect(
            monsterHouseDropDurationMs(BALANCE.monsterHouseWaveSize, true),
        ).toBeLessThan(1000);
    });

    it('reports the whole wave as one duration', () => {
        expect(monsterHouseDropDurationMs(0)).toBe(0);
        expect(monsterHouseDropDurationMs(1)).toBe(
            BALANCE.monsterHouseDrop.fallMs + BALANCE.monsterHouseDrop.squashMs,
        );
        expect(monsterHouseDropDurationMs(BALANCE.monsterHouseWaveSize)).toBe(
            (BALANCE.monsterHouseWaveSize - 1) * BALANCE.monsterHouseDrop.staggerMs +
                BALANCE.monsterHouseDrop.fallMs +
                BALANCE.monsterHouseDrop.squashMs,
        );
    });

    it('under reduced motion the arrival fades instead of falling', () => {
        const sprite = fakeSprite();
        const shadow = fakeSprite();
        const tweens = recorder();

        const landed = playMonsterHouseDropIn(tweens, sprite, shadow, {
            index: 2,
            reducedMotion: true,
        });

        // Nothing is ever off its tile, and nothing is ever tweened THERE.
        expect(sprite.y).toBe(TILE_Y);
        expect(shadow.scaleX).toBe(1);
        expect(tweens.added.every(c => c.y === undefined)).toBe(true);
        expect(tweens.added.every(c => c.scaleX === undefined)).toBe(true);
        // But the arrival is still perceivable — it is the only non-audio,
        // non-text cue that the room just filled.
        expect(sprite.alpha).toBe(0);
        expect(tweens.added).toHaveLength(1);
        expect(tweens.added[0].alpha).toBe(1);
        expect(landed).toBe(
            2 * BALANCE.monsterHouseDrop.staggerMs + BALANCE.monsterHouseDrop.reducedFadeMs,
        );
    });
});
