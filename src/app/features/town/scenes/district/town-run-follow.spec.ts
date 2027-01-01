import { describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from '../hub-world/hub-world.scene';
import { LandingScene } from './landing.scene';
import { GuildGroundsScene } from './guild-grounds.scene';
import { PlotScene } from '../../../home/scenes/plot.scene';
import { HomeRoomScene } from '../../../home/scenes/home-room.scene';
import { RestaurantScene } from '../../../restaurant/scenes/restaurant.scene';
import { ClubScene } from '../../../rhythm/scenes/club.scene';
import { Scenes } from '../../../../shared/enums/scenes';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { claimRunStartSlot, followRunIn } from './town-run-follow';

/**
 * A party run start is honoured in every town scene (doc 50 §7a.5).
 *
 * In the square it follows on the spot, exactly as it always has. Anywhere
 * else the member is asked "Your party is entering Tiny Woods" — Follow walks
 * them to the square carrying the run, Stay does nothing, and nothing the
 * member was in the middle of ends without that question.
 *
 * The scenes are stand-ins driven through their prototypes, as
 * `district-story-moments.spec.ts` does — a real one needs a Phaser game.
 * Each carries exactly what the handler reads.
 */

const tinyWoods: RunStartPayload = { dungeonId: 'tiny-woods', runSeed: 1234 };

interface Deferred {
    resolve(answer: boolean): void;
}

function standIn(proto: object, options: { runActive?: boolean; parked?: PmdRunState[] } = {}) {
    const prompts: Deferred[] = [];
    const confirm = vi.fn(
        () => new Promise<boolean>(resolve => prompts.push({ resolve })),
    );
    const dialogs = { confirm, closeAll: vi.fn(), hasOpenDialogs: () => false };
    const run = {
        isActive: vi.fn(() => options.runActive ?? false),
        // The run this client is in is the very one the party starts: still ignored.
        describeForParty: () => (options.runActive ? { dungeonId: 'tiny-woods', runSeed: 1234 } : null),
        runInstanceId: () => 'own-run',
    };
    const trans = {
        instant: (key: string, params?: Record<string, unknown>) =>
            params ? `${key} ${JSON.stringify(params)}` : key,
    };
    const scene = Object.assign(Object.create(proto), {
        scene: { isActive: () => true },
        mapPreview: { active: () => false },
        // Both spellings: the districts inherit `dialogService`, the club has
        // its own `dialogs`.
        dialogService: dialogs,
        dialogs,
        trans,
        run,
        raidSchedule: {
            current: () => null,
            localWeek: () => ({ raid: { boss: 'Groudon' } }),
        },
        departing: false,
        player: { inputLocked: false },
        fadeOut: vi.fn(async () => undefined),
        transitionTo: vi.fn(async function (this: { leavingFor?: string }, key: string) { this.leavingFor = key; }),
        crashReports: { reportRejection: () => () => undefined },
        followPartyRun: vi.fn(async () => undefined),
        // The square reads the parked runs for a teammate's Resume.
        db: { listRunStates: vi.fn(async () => options.parked ?? []) },
        hubVisitId: 0,
        // The square's entry flow ends on the Lantern Festival push; this
        // stand-in has no festival due (`festival-push.ts`).
        maybePushFestival: vi.fn(async () => 'none'),
    }) as Record<string, unknown>;
    const onRunStart = (payload: RunStartPayload) =>
        (proto as Record<string, (p: RunStartPayload) => void>)['onPartyRunStart'].call(
            scene,
            payload,
        );
    return { scene, onRunStart, confirm, dialogs, run, prompts };
}

/** The prompt's answer travels a promise chain; let it land. */
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

const ELSEWHERE: [string, object][] = [
    ['the Landing (south)', LandingScene.prototype],
    ['the Guild Grounds (north)', GuildGroundsScene.prototype],
    ['the plot', PlotScene.prototype],
    ['a room of the house', HomeRoomScene.prototype],
    ['the café', RestaurantScene.prototype],
    ['the club', ClubScene.prototype],
];

describe('a party run start in the square', () => {
    it('follows on the spot, with no question — today’s behaviour', () => {
        const hub = standIn(HubWorldScene.prototype);
        hub.onRunStart(tinyWoods);
        expect(hub.confirm).not.toHaveBeenCalled();
        expect(hub.scene['followPartyRun']).toHaveBeenCalledWith(tinyWoods);
    });

    it('is ignored while this client is already in a run', () => {
        const hub = standIn(HubWorldScene.prototype, { runActive: true });
        hub.onRunStart(tinyWoods);
        expect(hub.scene['followPartyRun']).not.toHaveBeenCalled();
    });
});

/**
 * Doc 52 §6, owner 2026-12-19: a teammate's Resume (a run start with a
 * `floor`) goes to the party that was in the run. A member holding their own
 * parked copy of it follows on the spot; anyone else is asked Follow / Stay.
 */
describe('a teammate resuming a parked run, heard in the square', () => {
    const resumed: RunStartPayload = { dungeonId: 'tiny-woods', runSeed: 1234, floor: 4 };
    const ownCopy = {
        id: 'tiny-woods',
        dungeonId: 'tiny-woods',
        runSeed: 1234,
        floorNumber: 4,
        belly: 80,
        inventory: [],
        status: 'active',
        updatedAt: '2026-12-19T00:00:00.000Z',
    } as PmdRunState;

    it('follows on the spot when this member was in the run', async () => {
        const hub = standIn(HubWorldScene.prototype, { parked: [ownCopy] });
        hub.onRunStart(resumed);
        await settle();
        expect(hub.confirm).not.toHaveBeenCalled();
        expect(hub.scene['followPartyRun']).toHaveBeenCalledWith(resumed);
    });

    it('asks Follow / Stay, naming the floor, when this member was not in it', async () => {
        const hub = standIn(HubWorldScene.prototype);
        hub.onRunStart(resumed);
        await settle();
        expect(hub.scene['followPartyRun']).not.toHaveBeenCalled();
        expect(hub.confirm).toHaveBeenCalledWith({
            title: 'story.party.follow.title {"dungeon":"Tiny Woods"}',
            body: 'story.party.follow.resume_body {"floor":"4"}',
            confirmLabel: 'story.party.follow.follow',
            cancelLabel: 'story.party.follow.stay',
            defaultTo: 'cancel',
        });
    });

    it('Follow takes the run here, on the square’s own follow path', async () => {
        const hub = standIn(HubWorldScene.prototype);
        hub.onRunStart(resumed);
        await settle();
        hub.prompts[0].resolve(true);
        await settle();
        expect(hub.dialogs.closeAll).toHaveBeenCalledTimes(1);
        expect(hub.scene['followPartyRun']).toHaveBeenCalledWith(resumed);
        expect(hub.scene['transitionTo']).not.toHaveBeenCalled();
    });

    it('Stay leaves the member in the square', async () => {
        const hub = standIn(HubWorldScene.prototype);
        hub.onRunStart(resumed);
        await settle();
        hub.prompts[0].resolve(false);
        await settle();
        expect(hub.scene['followPartyRun']).not.toHaveBeenCalled();
    });

    it('is ignored while this client is already in a run', async () => {
        const hub = standIn(HubWorldScene.prototype, { runActive: true });
        hub.onRunStart(resumed);
        await settle();
        expect(hub.confirm).not.toHaveBeenCalled();
        expect(hub.scene['followPartyRun']).not.toHaveBeenCalled();
    });
});

describe.each(ELSEWHERE)('a party run start in %s', (_where, proto) => {
    it('asks Follow / Stay, naming the dungeon, with Stay under the thumb', () => {
        const town = standIn(proto);
        town.onRunStart(tinyWoods);
        expect(town.confirm).toHaveBeenCalledTimes(1);
        expect(town.confirm).toHaveBeenCalledWith({
            title: 'story.party.follow.title {"dungeon":"Tiny Woods"}',
            body: 'story.party.follow.body',
            confirmLabel: 'story.party.follow.follow',
            cancelLabel: 'story.party.follow.stay',
            defaultTo: 'cancel',
        });
        // Nothing moves until the member answers.
        expect(town.scene['transitionTo']).not.toHaveBeenCalled();
        expect(town.dialogs.closeAll).not.toHaveBeenCalled();
    });

    it('Follow walks to the square carrying the run, closing what was open', async () => {
        const town = standIn(proto);
        town.onRunStart(tinyWoods);
        town.prompts[0].resolve(true);
        await settle();
        expect(town.dialogs.closeAll).toHaveBeenCalledTimes(1);
        expect(town.scene['transitionTo']).toHaveBeenCalledWith(Scenes.HubWorld, {
            followRun: tinyWoods,
        });
        // The square never starts the run here: that is its own follow path.
        expect(town.scene['followPartyRun']).not.toHaveBeenCalled();
    });

    it('Stay does nothing at all', async () => {
        const town = standIn(proto);
        town.onRunStart(tinyWoods);
        town.prompts[0].resolve(false);
        await settle();
        expect(town.scene['transitionTo']).not.toHaveBeenCalled();
        expect(town.dialogs.closeAll).not.toHaveBeenCalled();
    });

    it('asks once while the question is open, and again after it is answered', async () => {
        const town = standIn(proto);
        town.onRunStart(tinyWoods);
        town.onRunStart(tinyWoods);
        expect(town.confirm).toHaveBeenCalledTimes(1);
        town.prompts[0].resolve(false);
        await settle();
        town.onRunStart(tinyWoods);
        expect(town.confirm).toHaveBeenCalledTimes(2);
    });

    it('does not ask while this client is already in a run', () => {
        const town = standIn(proto, { runActive: true });
        town.onRunStart(tinyWoods);
        expect(town.confirm).not.toHaveBeenCalled();
    });

    it('does not leave on a Follow that arrives after this client set off on its own run', async () => {
        const town = standIn(proto);
        town.onRunStart(tinyWoods);
        town.run.isActive.mockReturnValue(true);
        town.prompts[0].resolve(true);
        await settle();
        expect(town.scene['transitionTo']).not.toHaveBeenCalled();
    });
});

describe('the square, arriving to follow', () => {
    it('reads the run off the entry and follows it before anything else in the entry sequence', async () => {
        const hub = standIn(HubWorldScene.prototype);
        const proto = HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
        proto['onInit'].call(hub.scene, { followRun: tinyWoods });
        const homeDeeds = { healGrantedPlot: vi.fn(), recoverInterruptedPurchase: vi.fn() };
        Object.assign(hub.scene, {
            homeDeeds,
            followPartyRun: vi.fn(async () => hub.run.isActive.mockReturnValue(true)),
        });
        await proto['runHubEntryFlow'].call(hub.scene);
        expect(hub.scene['followPartyRun']).toHaveBeenCalledWith(tinyWoods);
        // Following left for the dungeon: the rest of the entry waits for
        // the next visit, as it does after any follow.
        expect(homeDeeds.healGrantedPlot).not.toHaveBeenCalled();
    });

    it('carries nothing on an ordinary entry', () => {
        expect(followRunIn({ from: 'north' })).toBeNull();
        expect(followRunIn({})).toBeNull();
        expect(followRunIn(undefined)).toBeNull();
        expect(followRunIn({ followRun: tinyWoods })).toBe(tinyWoods);
    });
});

describe('the run-start slot', () => {
    it('is given back only by the scene that still holds it', () => {
        // A Phaser handoff creates the next scene before it shuts the last
        // one down, so the outgoing release must not clear the incoming claim.
        const session: { onRunStart?: (p: RunStartPayload) => void } = {};
        const outgoing = vi.fn();
        const incoming = vi.fn();
        const releaseOutgoing = claimRunStartSlot(session, outgoing);
        const releaseIncoming = claimRunStartSlot(session, incoming);
        releaseOutgoing();
        expect(session.onRunStart).toBe(incoming);
        releaseIncoming();
        expect(session.onRunStart).toBeUndefined();
    });
});
