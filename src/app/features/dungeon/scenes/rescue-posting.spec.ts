import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import type { RescuePostResult } from '../services/rescue.service';
import { SosPostDialogComponent, type SosPostAnswer } from '../ui/dialog/sos-post-dialog/sos-post-dialog.component';

/**
 * A `dialogService.open` that answers the signed-in SOS prompt with `sos`
 * (false: Abandon) and hands every other dialog to `other`, so `other`'s
 * calls are the offer picker and the code dialog alone.
 */
function routedOpen(other: (...args: unknown[]) => unknown, sos: SosPostAnswer | false = { friendsOnly: false }) {
    const sosPrompt = vi.fn((_component: unknown, _config: unknown, _options: unknown) => ({ closed: of(sos) }));
    const open = (component: unknown, config: unknown, options: unknown) =>
        component === SosPostDialogComponent ? sosPrompt(component, config, options) : other(component, config, options);
    return { open, sosPrompt };
}

/** The code a `dialogService.open` call showed, if that call was the code dialog. */
function shownCode(open: { mock: { calls: unknown[][] } }, call: number) {
    const config = open.mock.calls[call]?.[1] as { data?: { show?: { code: string; title: string; body: string } } } | undefined;
    return config?.data?.show;
}

describe('posting an SOS with a thank-you offer (owner 2026-12-02)', () => {
    function scene(opts: { offer: unknown; options?: unknown[]; posted?: RescuePostResult; signedIn?: boolean; sos?: SosPostAnswer | false }) {
        TestBed.configureTestingModule({});
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.resumeRunState(2, 80, [{ itemKey: 'oran_berry', count: 3 }]);
        const post = vi.fn().mockResolvedValue(opts.posted ?? { kind: 'posted', job: { id: 42 } });
        const saveRunState = vi.fn();
        const holdSosWallets = vi.fn(async (_active: () => boolean) => {});
        const open = vi.fn(() => ({ closed: of(opts.offer) }));
        const routed = routedOpen(open, opts.sos);
        const confirm = vi.fn(async () => true);
        const frozen = { id: 'tiny-woods', collapseSettlementId: 'settle-1' };
        const setOffer = vi.fn().mockResolvedValue('offered');
        const options = vi.fn().mockResolvedValue(opts.options ?? [{ itemId: 'oran_berry', from: 'bag', count: 3 }]);
        const subject = Object.assign(Object.create(DungeonScene.prototype), {
            auth: { isSignedIn: () => opts.signedIn ?? true, accountVersion: 1 }, dungeonTurnStore: store, nameText: (key: string) => key,
            dialogService: { confirm, open: routed.open },
            run: { runSeed: () => 123, restedBellyBonus: () => 0, expLadderScale: () => 0.4, expCatchUp: () => undefined, cafeMealOn: () => null },
            rescue: { post }, db: { saveRunState, getRunState: vi.fn().mockResolvedValue(frozen) },
            rescueOffers: { options, setOffer },
            saveService: { getProfile: async () => ({ teamName: 'Team' }), holdSosWallets },
            crashReports: { reportRejection: () => () => undefined },
            rescueCodes: { sosCodeFor: () => 'SOSCODE' },
            trans: { instant: (key: string) => key },
            dungeonState: { getLootedTiles: () => [], getTrapUses: () => ({}) },
            turnEngine: { getTurnsOnFloor: () => 0 },
            snapshotPartyVitals: () => [],
        }) as DungeonScene;
        return { subject, store, post, saveRunState, holdSosWallets, open, confirm, setOffer, options, frozen, sosPrompt: routed.sosPrompt };
    }

    // #5810 (owner 2026-12-06): Friends only, asked in the board prompt.
    it('asks a signed-in player through the SOS prompt, with the collapse in its body, and posts to anyone by default', async () => {
        const h = scene({ offer: null });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(true);
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.sosPrompt).toHaveBeenCalledWith(SosPostDialogComponent,
            expect.objectContaining({ data: { body: 'story.rescue.sos.body-board' }, disableClose: true, role: 'alertdialog' }),
            { prompt: true });
        expect(h.post.mock.calls[0][0]).not.toHaveProperty('friendsOnly');
    });

    // Owner 2026-12-24: the prompt names the Poké at stake, the wallet and what the run found.
    it.each([['board', true], ['guest', false]] as const)('names all the Poké the team carries (%s), and none when there is none to name', async (kind, signedIn) => {
        const asked = async (profile: () => Promise<{ teamName: string; money?: number }>, found: number) => {
            const h = scene({ offer: null, signedIn });
            h.store.earnRunMoney(found);
            const instant = vi.fn((key: string, _params?: Record<string, string>) => key);
            Object.assign(h.subject, { trans: { instant } });
            (h.subject as unknown as { saveService: object }).saveService = { getProfile: profile, holdSosWallets: h.holdSosWallets };
            await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0]);
            TestBed.resetTestingModule();
            return instant.mock.calls.find(([key]) => key.startsWith(`story.rescue.sos.body-${kind}`))!;
        };
        const [key, params] = await asked(async () => ({ teamName: 'Team', money: 200 }), 30);
        expect(key).toBe(`story.rescue.sos.body-${kind}-held`);
        expect(params).toMatchObject({ money: '230' });
        expect((await asked(async () => ({ teamName: 'Team', money: 0 }), 0))[0]).toBe(`story.rescue.sos.body-${kind}`);
    });

    // Owner 2026-12-23 (#7710): the wallet goes down with the team.
    it.each([['on the board', true], ['as a code', false]] as const)('takes the wallet into the frozen run once it is saved, %s', async (_label, signedIn) => {
        const h = scene({ offer: null, signedIn });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(true);
        expect(h.holdSosWallets).toHaveBeenCalledOnce();
        expect(h.saveRunState.mock.invocationCallOrder[0]).toBeLessThan(h.holdSosWallets.mock.invocationCallOrder[0]);
    });

    it('leaves the wallet alone when the run is abandoned instead', async () => {
        const h = scene({ offer: null, sos: false });
        await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0]);
        expect(h.holdSosWallets).not.toHaveBeenCalled();
    });

    it('still sends the SOS when the wallet could not follow, and reports it', async () => {
        const h = scene({ offer: null });
        h.holdSosWallets.mockRejectedValueOnce(new Error('save closed'));
        const reported = vi.fn();
        Object.assign(h.subject, { crashReports: { reportRejection: () => reported } });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(true);
        expect(reported).toHaveBeenCalledOnce();
    });

    it('posts friendsOnly when the player ticks Friends only, and still hands out the code', async () => {
        const h = scene({ offer: null, sos: { friendsOnly: true } });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(true);
        expect(h.post.mock.calls[0][0]).toMatchObject({ friendsOnly: true });
        expect(h.saveRunState).toHaveBeenCalledWith(expect.objectContaining({ rescueJobId: 42, rescueCode: 'SOSCODE' }));
    });

    it('abandons from the SOS prompt: nothing is offered, posted or frozen', async () => {
        const h = scene({ offer: null, sos: false });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(false);
        expect(h.options).not.toHaveBeenCalled();
        expect(h.post).not.toHaveBeenCalled();
        expect(h.saveRunState).not.toHaveBeenCalled();
    });

    it('takes a bag offer out of the bag in the freeze itself, and posts it', async () => {
        const h = scene({ offer: { itemId: 'oran_berry', from: 'bag' } });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(true);
        expect(h.post.mock.calls[0][0]).toMatchObject({ rewardItemId: 'oran_berry' });
        expect(h.saveRunState).toHaveBeenCalledWith(expect.objectContaining({
            inventory: [{ itemKey: 'oran_berry', count: 2 }], rescueRewardItem: 'oran_berry', rescueJobId: 42 }));
        expect(h.setOffer).not.toHaveBeenCalled();
    });

    it('escrows a storage offer through the escrow service after the freeze', async () => {
        const h = scene({ offer: { itemId: 'max_elixir', from: 'storage' } });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(true);
        expect(h.post.mock.calls[0][0]).toMatchObject({ rewardItemId: 'max_elixir' });
        expect(h.saveRunState).toHaveBeenCalledWith(expect.objectContaining({
            inventory: [{ itemKey: 'oran_berry', count: 3 }], rescueRewardItem: null }));
        expect(h.setOffer).toHaveBeenCalledWith(h.frozen, { itemId: 'max_elixir', from: 'storage' }, expect.any(Function));
    });

    it('posts no offer and moves nothing when the player picks "No item"', async () => {
        const h = scene({ offer: null });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(true);
        expect(h.post.mock.calls[0][0]).not.toHaveProperty('rewardItemId');
        expect(h.saveRunState).toHaveBeenCalledWith(expect.objectContaining({
            inventory: [{ itemKey: 'oran_berry', count: 3 }], rescueRewardItem: null }));
        expect(h.store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 3 }]);
    });

    it('does not ask when nothing can be offered', async () => {
        const h = scene({ offer: undefined, options: [] });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(true);
        // The one dialog is the code beside the post, never the offer picker
        expect(h.open).toHaveBeenCalledTimes(1);
        expect(shownCode(h.open, 0)?.code).toBe('SOSCODE');
        expect(h.post.mock.calls[0][0]).not.toHaveProperty('rewardItemId');
    });

    // #5694 item 5: a board post no longer means the code is withheld, so
    // the player can hand it to a friend directly.
    it('hands out the code beside a successful board post, after the offer', async () => {
        const h = scene({ offer: { itemId: 'oran_berry', from: 'bag' } });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(true);
        expect(h.saveRunState).toHaveBeenCalledWith(expect.objectContaining({ rescueJobId: 42, rescueCode: 'SOSCODE' }));
        // First the offer picker, then the code
        expect(h.open).toHaveBeenCalledTimes(2);
        expect(shownCode(h.open, 0)).toBeUndefined();
        expect(shownCode(h.open, 1)).toEqual({
            code: 'SOSCODE', title: 'story.rescue.code.title', body: 'story.rescue.code.board-posted' });
    });

    it('lets a board post stand alone when no code can name the dungeon', async () => {
        const h = scene({ offer: undefined, options: [] });
        Object.assign(h.subject, { rescueCodes: { sosCodeFor: () => null } });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(true);
        expect(h.saveRunState).toHaveBeenCalledWith(expect.objectContaining({ rescueJobId: 42, rescueCode: null }));
        expect(h.open).not.toHaveBeenCalled();
    });

    it('takes nothing when the board refuses the post and the SOS becomes a code', async () => {
        const h = scene({ offer: { itemId: 'oran_berry', from: 'bag' }, posted: { kind: 'unavailable' } });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(true);
        expect(h.saveRunState).toHaveBeenCalledWith(expect.objectContaining({
            inventory: [{ itemKey: 'oran_berry', count: 3 }], rescueRewardItem: null, rescueCode: 'SOSCODE' }));
        expect(h.setOffer).not.toHaveBeenCalled();
    });

    it('tells a guest why the SOS will be a code, and asks for no offer', async () => {
        const h = scene({ offer: undefined, signedIn: false });
        expect(await DungeonScene.prototype['maybePostRescue'].call(h.subject, DUNGEON_REGISTRY[0])).toBe(true);
        expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({ body: 'story.rescue.sos.body-guest', confirmLabel: 'story.rescue.sos.code' }));
        expect(h.options).not.toHaveBeenCalled();
        expect(h.post).not.toHaveBeenCalled();
        // A code has no board to narrow: no Friends only for a guest
        expect(h.sosPrompt).not.toHaveBeenCalled();
    });

    // api-time #552: 3 live calls or 10 a day answers 409 rescue-post-limit.
    // The run still freezes, as a code, and the code dialog says WHY the
    // board refused rather than claiming it could not be reached.
    it.each([
        [{ kind: 'post-limit' }, 'story.rescue.post-limit'],
        [{ kind: 'unavailable' }, 'story.rescue.code.board-down'],
    ] as [RescuePostResult, string][])('freezes a %o post as a code and says why', async (posted, body) => {
        TestBed.configureTestingModule({});
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.resumeRunState(2, 80, [{ itemKey: 'oran_berry', count: 3 }]);
        const saveRunState = vi.fn();
        const open = vi.fn(() => ({ closed: of(undefined) }));
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            auth: { isSignedIn: () => true }, dungeonTurnStore: store, nameText: (key: string) => key,
            dialogService: { confirm: async () => true, open: routedOpen(open).open },
            run: { runSeed: () => 123, restedBellyBonus: () => 0, expLadderScale: () => 0.4, expCatchUp: () => undefined, cafeMealOn: () => null },
            rescue: { post: vi.fn().mockResolvedValue(posted) }, db: { saveRunState },
            rescueOffers: { options: vi.fn().mockResolvedValue([]) },
            saveService: { getProfile: async () => ({ teamName: 'Team' }), holdSosWallets: async () => {} },
            crashReports: { reportRejection: () => () => undefined },
            rescueCodes: { sosCodeFor: () => 'SOSCODE' },
            trans: { instant: (key: string) => key },
            dungeonState: { getLootedTiles: () => [], getTrapUses: () => ({}) },
            turnEngine: { getTurnsOnFloor: () => 0 },
            snapshotPartyVitals: () => [],
        }) as DungeonScene;
        expect(await DungeonScene.prototype['maybePostRescue'].call(scene, DUNGEON_REGISTRY[0])).toBe(true);
        expect(saveRunState).toHaveBeenCalledWith(expect.objectContaining({ rescueJobId: null, rescueCode: 'SOSCODE' }));
        const data = (open.mock.calls[0] as unknown as [unknown, { data: { show: { body: string } } }])[1].data;
        expect(data.show.body).toContain(body);
    });
});
