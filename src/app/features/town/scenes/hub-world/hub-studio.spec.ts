import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatterHost } from '../district/district-chatter';
import { DistrictScene } from '../district/district.scene';
import { InteractableRegistry } from '../../../../core/scenes/district-kit/district-interactables';
import { BALANCE } from '../../../../shared/config/balance.config';
import { SQUARE_STUDIO_KEY, SQUARE_TOWNSFOLK, townsfolkInteractable } from './square-pois';
import { HubWorldScene } from './hub-world.scene';

/**
 * `HubWorldScene`'s half of Smeargle's look studio (owner playtest
 * 2026-11-21): `[E]` at his counter plays his greeting as any townsfolk talk
 * plays (`DistrictScene.interactWith`, stubbed here) and then opens the
 * player's own card in Edit look; and his idle lines hang over his head
 * through the square's chatter host. Run on the scene's own methods against
 * a stub `this`, as `hub-townsfolk-lines.spec.ts` does. Where he stands is
 * `square-studio.spec.ts`; the card opening in Edit look is the card's own
 * spec; the whole press in a browser is the e2e `smeargle-studio.spec.ts`.
 */

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

afterEach(() => vi.restoreAllMocks());

const call = <T>(scene: object, method: string, ...args: unknown[]): T =>
    (HubWorldScene.prototype as unknown as Record<string, (...args: unknown[]) => T>)[method].apply(scene, args);

const SMEARGLE = SQUARE_TOWNSFOLK.find(row => row.id === 'smeargle')!;

describe("Smeargle's look studio: the press", () => {
    function stubScene() {
        const order: string[] = [];
        // The scene's own prototype under the stub, so `visitStudio` and its
        // `super.interactWith` are the real ones.
        const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            hubVisitId: 3,
            dialogBusy: false,
            cutsceneActive: false,
            captured: false,
            scene: { isActive: () => true },
            isUiCaptured() {
                return this.captured;
            },
            storySay: { close: vi.fn(() => order.push('close')) },
            openOwnCard: vi.fn((..._args: unknown[]) => {
                order.push('card');
                return true;
            }),
        });
        return { scene, order };
    }

    /** The greeting, as the district's talk runner plays it: `answer` is whether it played. */
    function greeting(answer: boolean, during?: () => void) {
        return vi.spyOn(DistrictScene.prototype as unknown as { interactWith(key: string): Promise<boolean> }, 'interactWith')
            .mockImplementation(async () => {
                during?.();
                return answer;
            });
    }

    it('[E] at the studio is the greeting, then the own card in Edit look, the story box shut first', async () => {
        const { scene, order } = stubScene();
        const talk = greeting(true);
        await expect(call<Promise<boolean>>(scene, 'interactWith', SQUARE_STUDIO_KEY)).resolves.toBe(true);
        expect(talk).toHaveBeenCalledWith(SQUARE_STUDIO_KEY);
        expect(scene.openOwnCard).toHaveBeenCalledWith('key', { editLook: true });
        expect(order).toEqual(['close', 'card']);
    });

    it('a greeting that did not play opens nothing', async () => {
        const { scene } = stubScene();
        greeting(false);
        await expect(call<Promise<boolean>>(scene, 'interactWith', SQUARE_STUDIO_KEY)).resolves.toBe(false);
        expect(scene.storySay.close).not.toHaveBeenCalled();
        expect(scene.openOwnCard).not.toHaveBeenCalled();
    });

    it('a visit that ended under the greeting opens nothing', async () => {
        const { scene } = stubScene();
        greeting(true, () => scene.hubVisitId++);
        await call<Promise<boolean>>(scene, 'interactWith', SQUARE_STUDIO_KEY);
        expect(scene.openOwnCard).not.toHaveBeenCalled();
    });

    it('a cutscene or another surface taking input after the greeting opens nothing', async () => {
        const cut = stubScene();
        greeting(true, () => (cut.scene.cutsceneActive = true));
        await call<Promise<boolean>>(cut.scene, 'interactWith', SQUARE_STUDIO_KEY);
        expect(cut.scene.storySay.close).not.toHaveBeenCalled();
        expect(cut.scene.openOwnCard).not.toHaveBeenCalled();

        vi.restoreAllMocks();
        const chat = stubScene();
        greeting(true, () => (chat.scene.captured = true));
        await call<Promise<boolean>>(chat.scene, 'interactWith', SQUARE_STUDIO_KEY);
        expect(chat.scene.openOwnCard).not.toHaveBeenCalled();
    });

    it('any other townsfolk is a plain talk', async () => {
        const { scene } = stubScene();
        const talk = greeting(true);
        const psyduck = townsfolkInteractable(SQUARE_TOWNSFOLK.find(row => row.id === 'cultivator')!).key;
        await call<Promise<boolean>>(scene, 'interactWith', psyduck);
        expect(talk).toHaveBeenCalledWith(psyduck);
        expect(scene.openOwnCard).not.toHaveBeenCalled();
        expect(scene.storySay.close).not.toHaveBeenCalled();
    });
});

describe("Smeargle's look studio: his idle lines", () => {
    function stubScene(opts: { player: { x: number; y: number }; visible?: boolean; cardOpen?: boolean }) {
        const interactables = new InteractableRegistry<{ sprite: object }>();
        // A 40 px frame on its centre with no readable texture: the bubble
        // anchors on the frame's top edge (`chatBubbleAnchor`'s fallback).
        const sprite = { x: 760, y: 479, visible: opts.visible ?? true, active: true, height: 40, displayOriginY: 20, scaleY: 1, texture: null };
        interactables.add(townsfolkInteractable(SMEARGLE), { sprite });
        const stations: ChatterHost = {
            speakerAt: vi.fn(() => ({ x: 1, y: 1 })),
            stackFor: vi.fn(() => null),
            castInEarshot: () => new Set(['bank'] as const),
            busy: () => false,
            alive: () => true,
        };
        const scene = {
            townsfolkRows: SQUARE_TOWNSFOLK,
            interactables,
            player: { sprite: opts.player },
            playerCard: { isOpen: () => opts.cardOpen === true },
            stationChatterHost: () => stations,
        };
        return { host: call<ChatterHost>(scene, 'squareChatterHost'), stations, sprite };
    }

    it('he is in earshot within the chatter radius, beside the keepers, and his line hangs over his own head', () => {
        const { host, stations } = stubScene({ player: { x: 760, y: 479 + BALANCE.hubChatterRadiusPx - 1 } });
        expect([...host.castInEarshot()].sort()).toEqual(['bank', 'studio']);
        expect(host.speakerAt('studio')).toEqual({ x: 760, y: 479 - 20 - BALANCE.chatBubbleHeadGapPx });
        expect(stations.speakerAt).not.toHaveBeenCalled();
        // A keeper's line is still the keeper's.
        expect(host.speakerAt('bank')).toEqual({ x: 1, y: 1 });
        expect(stations.speakerAt).toHaveBeenCalledWith('bank');
    });

    it('out of earshot, or hidden for a story scene, he says nothing', () => {
        expect([...stubScene({ player: { x: 760, y: 479 + BALANCE.hubChatterRadiusPx + 1 } }).host.castInEarshot()]).toEqual(['bank']);
        const hidden = stubScene({ player: { x: 760, y: 500 }, visible: false });
        expect([...hidden.host.castInEarshot()]).toEqual(['bank']);
        expect(hidden.host.speakerAt('studio')).toEqual({ x: 1, y: 1 });
    });

    it('the square holds its tongue while a player card is up (the look he is helping choose)', () => {
        expect(stubScene({ player: { x: 0, y: 0 } }).host.busy()).toBe(false);
        expect(stubScene({ player: { x: 0, y: 0 }, cardOpen: true }).host.busy()).toBe(true);
    });
});
