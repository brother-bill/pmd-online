import { describe, expect, it, vi } from 'vitest';
import {
    WALKER_BODY_DY,
    WALKER_BODY_PX,
    fitWalkerBody,
    walkerBodyBox,
    walkerBodyOffset,
} from './walker-body';
import { WALKER_FEET_DY } from '../../features/town/scenes/district/district-plumbing';
import { SWAP_BODY_PX } from '../../features/town/scenes/district/keeper-swap';
import FRAMES from '../../../testing/fixtures/sprite-frame-sizes.json';
import type { SpriteFrameSizes } from '../../../testing/sprite-frames';
import { largestWalkFrame, smallestWalkFrame } from '../../../testing/sprite-frames';

/**
 * A large Pokémon's feet are where a small one's are (the Articuno/Kecleon
 * bug — see `walker-body.ts`).
 *
 * The frame sizes are the REAL ones, frozen off the CDN manifests by
 * `pnpm run emit:sprite-frames` — so "every frame size in the roster" below
 * is the roster the game ships, from Diglett's 24px Walk up to the 120px
 * legendaries, not three sizes somebody thought were representative.
 */

const SIZES = FRAMES as SpriteFrameSizes;

describe('the walker body is the same feet box on every frame size', () => {
    it('reproduces the shipped 32×32 numbers exactly', () => {
        // The pre-fix constants, which were right for one frame size and only
        // ever wrong because they were TYPED instead of derived. Every fixture
        // and depth rule downstream is calibrated to them.
        expect(walkerBodyOffset({ displayOriginX: 16, displayOriginY: 16 })).toEqual({
            x: 8,
            y: 16,
        });
        expect(WALKER_BODY_PX).toBe(16);
        expect(WALKER_BODY_DY).toBe(8);
        // The three places that model this same body, tied together here so a
        // change to one of them cannot drift silently from the other two.
        expect(WALKER_FEET_DY).toBe(WALKER_BODY_PX);
        expect(SWAP_BODY_PX).toBe(WALKER_BODY_PX);
    });

    it.each([
        ['Phaser __MISSING / a 32px species', 32, 32],
        ['the fake scene / Diglett-sized', 24, 24],
        ['Articuno Walk', 88, 88],
        ['Articuno Swing', 120, 120],
        ['the tallest frame there is', 120, 144],
    ])('%s (%i×%i) puts the box on the sprite', (_label, width, height) => {
        expect(walkerBodyBox(width, height)).toEqual({
            dx: 0,
            dy: WALKER_BODY_DY,
            halfWidth: WALKER_BODY_DY,
            halfHeight: WALKER_BODY_DY,
        });
    });

    it('holds for every Walk frame size the roster actually ships', () => {
        const box = walkerBodyBox(32, 32);
        const seen = new Set<string>();
        for (const [id, size] of Object.entries(SIZES.sprites)) {
            const [width, height] = size.walk;
            seen.add(`${width}x${height}`);
            expect(walkerBodyBox(width, height), `${id} Walk ${width}×${height}`).toEqual(box);
        }
        // The pre-fix body was `frameSize/2 - 8` off centre, so a roster with
        // one frame size in it could not tell the two apart.
        expect(seen.size).toBeGreaterThan(1);
        expect(largestWalkFrame(SIZES).walk[0]).toBeGreaterThan(
            smallestWalkFrame(SIZES).walk[0],
        );
    });

    it('holds under a scaled sprite, because Arcade scales both', () => {
        // `Body.setSize` scales the box and `updateFromGameObject` scales the
        // offset, so the derivation is scale-free — asserted rather than
        // reasoned, since a walker that ever gets a `setScale` should not
        // quietly move its own feet.
        const frame = { displayOriginX: 44, displayOriginY: 44 };
        const offset = walkerBodyOffset(frame);
        for (const scale of [0.5, 1, 2]) {
            const bodyX = scale * (offset.x - frame.displayOriginX) + scale * WALKER_BODY_DY;
            expect(bodyX).toBe(0);
        }
    });
});

describe('fitWalkerBody', () => {
    const fakeBody = () => ({ setSize: vi.fn(), setOffset: vi.fn() });

    it('sizes and offsets the body from the frame, never centring it', () => {
        const body = fakeBody();
        fitWalkerBody({ displayOriginX: 44, displayOriginY: 44 }, body);
        // `center: false` matters: Phaser's default would overwrite the
        // offset with a frame-centred one and put the feet back in the air.
        expect(body.setSize).toHaveBeenCalledWith(16, 16, false);
        expect(body.setOffset).toHaveBeenCalledWith(36, 44);
    });

    it('re-fits when the frame changes and skips when it has not', () => {
        const body = fakeBody();
        const missing = fitWalkerBody({ displayOriginX: 16, displayOriginY: 16 }, body);
        expect(missing).toEqual({ x: 8, y: 16 });

        // Same frame again: the memo means no work, which is what makes this
        // safe to call once per walker per update.
        const again = fitWalkerBody({ displayOriginX: 16, displayOriginY: 16 }, body, missing);
        expect(again).toEqual(missing);
        expect(body.setOffset).toHaveBeenCalledTimes(1);

        // The atlas lands / an attack animation widens the frame.
        const wide = fitWalkerBody({ displayOriginX: 60, displayOriginY: 60 }, body, again);
        expect(wide).toEqual({ x: 52, y: 60 });
        expect(body.setOffset).toHaveBeenLastCalledWith(52, 60);
    });
});
