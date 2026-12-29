import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { DungeonRunService } from '../services/dungeon-run.service';
import type { ResolvedRaidWeek } from '../services/raid-schedule.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import type { PendingPrize, PrizeToHold } from '../../../shared/lib/registry/registry-types';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { raidDungeonDef } from '../../../shared/config/raid-config';
import type { PostCredit } from '@singularity/pmd-contracts';
import type { StoryTextData } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * Everyone who clears the weekly raid claims their own legendary (#7153,
 * doc 100 §4.4). Each player here is a whole client: the real save and run
 * services over their own in-memory save, and the claim driven through the
 * scene's prototype, as `boss-recruit-roll-wiring.spec.ts` does. The Guild
 * Register is a stand-in that records what it was asked.
 */

const WEEK: ResolvedRaidWeek = {
    weekKey: '2026-W49',
    raid: { boss: 'Kyogre', dexNo: 382, sourceDungeonId: DUNGEON_REGISTRY[0].id },
    source: 'server',
};
const DEF = raidDungeonDef(WEEK.raid)!;
const SEED = 4242;
const ALREADY_YOURS = { key: 'dungeon.log.recruit.raid-already-yours', params: { name: 'Kyogre' } };

interface Peer { peerId: string; location: 'dungeon' | 'square'; rc: 0 | 1 }

/** One player's own game. `inRaid: false` is a member who stayed in town. */
function player(selfId: string, peers: Peer[], { inRaid = true } = {}) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [{ provide: DatabaseService, useValue: fakeDatabaseService().service }],
    });
    const save = TestBed.inject(SaveService);
    const run = TestBed.inject(DungeonRunService);
    if (inRaid) expect(run.startRaidRun(WEEK, SEED)).toBe(true);

    const log: { key: string; params: unknown }[] = [];
    const said: string[] = [];
    const held: PendingPrize[] = [];
    /** What the register's answer says the claim paid; undefined for an older server, or no answer. */
    const server: { credit?: PostCredit; onFloor: boolean; answer: Promise<void> } = { onFloor: true, answer: Promise.resolve() };
    const register = vi.fn(async (_entry: unknown, _origin: string, _context: unknown, told?: (credit: PostCredit) => void) => {
        await server.answer;
        if (server.credit) told?.(server.credit);
        return null;
    });
    const updateLocalStatus = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        trans: { instant: (key: string) => key },
        scene: { isActive: () => server.onFloor },
        session: { selfId, isActive: () => peers.length > 0, peers: () => peers, updateLocalStatus },
        run,
        saveService: save,
        guildRegistry: {
            register,
            pendingPrizes: async () => held,
            holdPrize: async (prize: PrizeToHold) => {
                held.push({ ...prize, id: `held-${held.length}`, wonAt: '2026-12-02T00:00:00.000Z' });
            },
        },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        dialogService: {
            // Its nickname: `recruit-nickname-ask.spec.ts`
            confirm: async () => false,
            open: (_component: unknown, { data }: { data: StoryTextData }) => {
                said.push(...(data.lines as string[]));
                return { closed: of(undefined) };
            },
        },
        dungeonTurnStore: {
            addMessage: (key: string, params: unknown) => void log.push({ key, params }),
            floorNumber: () => DEF.floors + 1,
        },
    }) as unknown as DungeonScene;
    const claim = () => (scene as unknown as { bossFloor: BossFloor }).bossFloor.maybeClaimRaidReward(DEF);
    const copies = async () => (await save.getRoster()).filter(entry => entry.origin === 'raid');
    return { save, claim, copies, log, said, held, register, updateLocalStatus, server };
}

const inRaid = (peerId: string, rc: 0 | 1 = 0): Peer => ({ peerId, location: 'dungeon', rc });
const inTown = (peerId: string): Peer => ({ peerId, location: 'square', rc: 0 });

describe('the weekly raid prize: everyone who cleared claims their own (#7153)', () => {
    it('two entrants of one party both get a copy, each registered for its own player', async () => {
        const ash = player('ash', [inRaid('bea')]);
        const bea = player('bea', [inRaid('ash')]);
        await ash.claim();
        await bea.claim();

        for (const client of [ash, bea]) {
            const copies = await client.copies();
            expect(copies).toHaveLength(1);
            expect(copies[0]).toMatchObject({ species: 'Kyogre', shiny: true, isBossRecruit: true, partySlot: -1 });
            expect(client.register).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ id: copies[0].id }), 'raid', { weekKey: WEEK.weekKey }, expect.any(Function),
            );
            expect(await client.save.hasClaimedRaid(WEEK.weekKey)).toBe(true);
            expect(client.log).toEqual([]);
            expect(client.said).toContain('story.dungeon.boss.raid-shiny');
            // Older clients still read the field.
            expect(client.updateLocalStatus).toHaveBeenCalledWith({ rc: 1 });
        }
    });

    describe('what the claim paid into the Post Vault (doc 100 §6)', () => {
        const BOX = ['story.dungeon.boss.raid-shiny', 'story.register.prize.claimed'];

        it.each<[string, PostCredit, string]>([
            ['paid', { paid: 2000, reason: null }, 'story.register.prize.credit'],
            ['no run on record', { paid: 0, reason: 'no-run' }, 'story.register.prize.no-credit.no-run'],
            ['the day’s limit', { paid: 0, reason: 'daily-cap' }, 'story.register.prize.no-credit.daily-cap'],
            ['a reason with no words here', { paid: 0, reason: 'some-later-reason' }, 'story.register.prize.no-credit.other'],
            ['no reason', { paid: 0, reason: null }, 'story.register.prize.no-credit.other'],
        ])('says it in one line after the prize box: %s', async (_case, credit, line) => {
            const client = player('ash', []);
            client.server.credit = credit;
            await client.claim();
            expect(client.said).toEqual([...BOX, line]);
        });

        it('opens no box when the answer does not say (an older server), or never comes', async () => {
            const older = player('ash', []);
            await older.claim();
            expect(older.said).toEqual(BOX);

            const silent = player('ash', []);
            silent.server.credit = { paid: 2000, reason: null };
            silent.server.answer = new Promise(() => undefined);
            // The run's end does not wait for it.
            await silent.claim();
            expect(silent.said).toEqual(BOX);
        });

        it('says a slow answer when it comes, and drops it once the floor is gone', async () => {
            for (const onFloor of [true, false]) {
                const client = player('ash', []);
                let answer!: () => void;
                client.server.credit = { paid: 2000, reason: null };
                client.server.answer = new Promise(resolve => (answer = resolve));
                await client.claim();
                expect(client.said).toEqual(BOX);
                client.server.onFloor = onFloor;
                answer();
                await new Promise(resolve => setTimeout(resolve, 0));
                expect(client.said).toEqual(onFloor ? [...BOX, 'story.register.prize.credit'] : BOX);
            }
        });
    });

    it('a player who already claimed is told so and gets nothing more; their teammate still gets one', async () => {
        const veteran = player('ash', [inRaid('bea')]);
        await veteran.save.markRaidClaimed(WEEK.weekKey);
        const friend = player('bea', [inRaid('ash', 1)]);
        await veteran.claim();
        await friend.claim();

        expect(await veteran.copies()).toEqual([]);
        expect(veteran.register).not.toHaveBeenCalled();
        expect(veteran.said).toEqual([]);
        expect(veteran.log).toEqual([ALREADY_YOURS]);
        expect(await friend.copies()).toHaveLength(1);
        expect(friend.log).toEqual([]);
    });

    it('what a teammate says of its own week changes nothing for this player', async () => {
        for (const rc of [0, 1] as const) {
            const client = player('ash', [inRaid('bea', rc), inRaid('cy', rc)]);
            await client.claim();
            expect(await client.copies(), `teammates at ${rc}`).toHaveLength(1);
        }
    });

    it('a last week’s claim does not use up this week', async () => {
        const client = player('ash', []);
        await client.save.markRaidClaimed('2026-W48');
        await client.claim();
        expect(await client.copies()).toHaveLength(1);
    });

    it('a full roster holds the prize once, and the week stays open for it', async () => {
        const client = player('ash', [inRaid('bea')]);
        const room = vi.spyOn(client.save, 'canAddToRoster').mockResolvedValue(false);
        await client.claim();
        expect(client.held).toHaveLength(1);
        expect(client.held[0]).toMatchObject({
            species: 'Kyogre', shiny: true, origin: 'raid', prizeSource: 'weekly-raid', weekKey: WEEK.weekKey,
        });
        expect(client.said).toEqual(['story.register.cap.raid_held']);
        expect(await client.copies()).toEqual([]);
        expect(await client.save.hasClaimedRaid(WEEK.weekKey)).toBe(false);

        // The held one is this week's, with room in the roster or without.
        await client.claim();
        room.mockResolvedValue(true);
        await client.claim();
        expect(client.held).toHaveLength(1);
        expect(await client.copies()).toEqual([]);
        expect(client.log).toEqual([ALREADY_YOURS, ALREADY_YOURS]);
    });

    it('a member who stayed in town gets nothing, and the one who went still does', async () => {
        const stayer = player('bea', [inRaid('ash')], { inRaid: false });
        const entrant = player('ash', [inTown('bea')]);
        await stayer.claim();
        await entrant.claim();

        expect(await stayer.copies()).toEqual([]);
        expect(stayer.held).toEqual([]);
        expect(stayer.register).not.toHaveBeenCalled();
        expect(stayer.log).toEqual([]);
        expect(await entrant.copies()).toHaveLength(1);
    });
});
