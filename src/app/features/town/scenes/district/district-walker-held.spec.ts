import { describe, expect, it, vi } from 'vitest';
import { Scenes } from '../../../../shared/enums/scenes';
import { HubWorldScene } from '../hub-world/hub-world.scene';
import { DistrictScene } from './district.scene';
import { GuildGroundsScene } from './guild-grounds.scene';

/**
 * In-game report 2027-01-01: "I Cant move in town". Whatever holds a map's
 * walker to hand over to another scene gives it back when the handoff does
 * not happen (`DistrictScene.leaveFor`), and the map can say what holds the
 * walker (`inputHolds`, the bug report's screen line). Real methods on a
 * prototype stand-in, as `district-travel.spec.ts` does.
 */

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function standIn(proto: object, extra: Record<string, unknown> = {}) {
    const fadeIn = vi.fn();
    const captureDegradation = vi.fn();
    const scene = Object.assign(Object.create(proto), {
        scene: { key: Scenes.DistrictNorth, isActive: () => true },
        player: { inputLocked: false, sprite: { x: 8, y: 8, alpha: 1 }, direction: 'down' },
        departing: false,
        dialogBusy: false,
        cutsceneFlag: false,
        inputHeld: false,
        pendingHandOffs: 0,
        cameras: { main: { fadeIn } },
        tweens: { killTweensOf: vi.fn() },
        crashReports: { captureDegradation, captureException: vi.fn(), reportRejection: () => () => undefined },
        fadeOut: vi.fn(async () => undefined),
        ...extra,
    });
    const call = (method: string, ...args: unknown[]): unknown => (Reflect.get(proto, method) as (...a: unknown[]) => unknown).apply(scene, args);
    return { scene, call, fadeIn, captureDegradation };
}

/** The ways a handoff can end with the player still here. */
const FAILURES: [string, () => Promise<void>][] = [
    ['is refused', async () => undefined],
    ['never downloads', async () => { throw new Error('Failed to fetch dynamically imported module'); }],
];

describe.each(FAILURES)('a handoff that %s gives the walker back', (_how, transition) => {
    const walks = (map: ReturnType<typeof standIn>) => {
        expect(map.scene.player.inputLocked).toBe(false);
        expect(map.scene.departing).toBe(false);
        expect(map.fadeIn, 'not left on a black screen').toHaveBeenCalled();
        expect(map.captureDegradation).toHaveBeenCalledOnce();
    };

    it('a party member followed to the square', async () => {
        const transitionTo = vi.fn(transition);
        const map = standIn(GuildGroundsScene.prototype, {
            transitionTo,
            dialogService: { confirm: async () => true, closeAll: vi.fn() },
            trans: { instant: (key: string) => key },
            run: { isActive: () => false },
            raidSchedule: { current: () => null, localWeek: () => ({ raid: { boss: 'Groudon' } }) },
        });
        map.call('onPartyRunStart', { dungeonId: 'tiny-woods', runSeed: 1 });
        await settle();
        expect(transitionTo).toHaveBeenCalledOnce();
        walks(map);
    });

    it('a story told on another map', async () => {
        const map = standIn(DistrictScene.prototype, { transitionToLazy: transition });
        const to = { scene: Scenes.GuildHall, painting: null, returns: true, data: () => ({}) };
        expect(await map.call('handOffStoryScene', to, () => true)).toBe(true);
        walks(map);
    });

    it('the stairs down to the guild hall', async () => {
        const map = standIn(HubWorldScene.prototype, { transitionToLazy: transition });
        await map.call('goDownGuildStairs');
        walks(map);
    });
});

describe('DistrictScene.leaveFor', () => {
    it('holds the walker until the next scene has the screen, and gives nothing back then', async () => {
        const map = standIn(DistrictScene.prototype);
        const handOff = vi.fn(() => void (map.scene.leavingFor = Scenes.HubWorld));
        const done = map.call('leaveFor', Scenes.HubWorld, handOff) as Promise<void>;
        expect(map.scene.player.inputLocked).toBe(true);
        await done;
        expect(handOff).toHaveBeenCalledOnce();
        expect(map.scene.player.inputLocked).toBe(true);
        expect(map.fadeIn).not.toHaveBeenCalled();
    });
});

describe('DistrictScene.inputHolds', () => {
    const open = (over: Record<string, unknown> = {}) => standIn(DistrictScene.prototype, {
        chatCapture: { inputCaptured: () => false },
        hubMenu: { open: () => false },
        worldMap: { isOpen: () => false },
        playerCard: { capturesInput: () => false },
        dialogService: { hasOpenDialogs: () => false },
        ...over,
    });
    const locked = { inputLocked: true };

    it.each<[string, Record<string, unknown>, string[]]>([
        ['nothing', {}, []],
        ['the chat', { chatCapture: { inputCaptured: () => true } }, ['chat']],
        ['the Tab menu', { hubMenu: { open: () => true } }, ['menu']],
        ['the world map', { worldMap: { isOpen: () => true } }, ['map']],
        ['a player card', { playerCard: { capturesInput: () => true } }, ['card']],
        ['a story, whose lock is its own', { cutsceneFlag: true, player: locked }, ['story']],
        ['a way out, whose lock is its own', { departing: true, player: locked }, ['leave']],
        ['a lock nobody explains', { player: locked }, ['lock']],
        ['a map still loading', { inputHeld: true }, ['load']],
        ['the turn-in-place button', { player: { facingInPlace: true } }, ['turn']],
        ['a gate of a subclass', { isUiCaptured: () => true }, ['other']],
        ['the report form itself', { dialogService: { hasOpenDialogs: () => true } }, []],
    ])('names %s', (_what, over, holds) => {
        expect(open(over).call('inputHolds')).toEqual(holds);
    });
});

describe('DistrictScene.pictureDue', () => {
    const standing = { revealAt: 1, visitArrival: { settled: true } };
    it('is a map that is up with its walker free', () => {
        expect(standIn(DistrictScene.prototype, standing).call('pictureDue')).toBe(true);
    });

    it.each<[string, Record<string, unknown>]>([
        ['still being built', { revealAt: null }],
        ['still loading', { inputHeld: true }],
        ['telling a story', { cutsceneActive: true }],
        ['leaving', { departing: true }],
        ['behind a dialog or a room door', { dialogBusy: true }],
        ['holding its walker', { player: { inputLocked: true } }],
        ['without a walker', { player: undefined }],
    ])('is not one %s', (_what, over) => {
        expect(standIn(DistrictScene.prototype, { ...standing, ...over }).call('pictureDue')).toBe(false);
    });

    it('opens a shut camera again, through a fade-in that frees whatever waited on a fade-out', () => {
        const camera = { setVisible: vi.fn(() => camera), setAlpha: vi.fn(() => camera), fadeIn: vi.fn() };
        standIn(DistrictScene.prototype, { cameras: { main: camera } }).call('reopenPicture');
        expect(camera.setAlpha).toHaveBeenCalledWith(1);
        expect(camera.setVisible).toHaveBeenCalledWith(true);
        expect(camera.fadeIn).toHaveBeenCalledOnce();
    });
});
