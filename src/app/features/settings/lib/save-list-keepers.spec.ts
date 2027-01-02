import {
    DAILY_BOARD_MAX_MISSIONS,
    IQ_SKILLS_OFF_LIMIT,
    DAILY_JOBS_MAX,
    DAILY_POOLS_FROM_DAY,
    REGISTER_CONFIG,
    SAVE_LIMITS,
    dailyJobsFor,
    gameDayKey,
    generateDailyBoard,
} from '@singularity/pmd-contracts';
import { FAVORITE_ITEMS_MAX_LENGTH, FAVORITE_ITEMS_SETTING, withFavoriteItem } from '../../../core/services/save/favorite-items';
import { OWED_COUNTED_MAX, OWED_FLAGS_KEPT, PAID_FLAGS_KEPT } from '../../../core/services/save/owed-upload';
import { RUNS_OVER_KEPT, RUNS_OVER_MAX_LENGTH, RUNS_OVER_SETTING, runsOverNames, withRunOver, withRunsVouchedFor } from '../../../core/services/save/runs-over';
import { BALANCE, BOARD } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { DOJO_PRIZES } from '../../../shared/config/dojo/dojo.config';
import { fishingOwnables } from '../../../shared/config/fishing/fishing.config';
import { FRIEND_AREA_SLUGS } from '../../../shared/lib/camp-housing/camps.config';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { REGIONS } from '../../../shared/config/regions/regions.config';
import { IQ_SKILLS, IQ_SKILLS_OFF_MAX, pmdGenerations } from '../../../shared/lib/pokemon-data';
import {
    CLAIMED_BOARD_JOB_KEEP_DAYS,
    staleClaimedBoardJobs,
} from '../../../shared/lib/mission-ledger/board-claim-window';
import {
    claimedHistoryOverflow,
    staleClaimedRescueJobs,
    type LedgerDocLike,
} from '../../../shared/lib/mission-ledger/claimed-history';
import { postedJobIds } from '../../../shared/lib/records/daily-board';
import { formeItemsOfBoss } from '../../dungeon/lib/forme-item-drop';
import { BOARD_NOTICES } from '../../town/config/board-notices';
import { YARD_PRIZES } from '../../town/config/yard-prizes';
import { wikiIqGroup } from '../../wiki/lib/iq-groups';
import { NICKNAME_MAX_LENGTH } from '../../../shared/lib/team/pokemon-nickname';
import { storyNamesOf } from '../../story/lib/story-names';
import { STORY_QUESTS, storyQuestToMission } from '../../story/config/story-quests';

/**
 * The keepers of the save's lists, against the catalogs they count
 * (`SAVE_LIMITS` in pmd-contracts' save-schema.ts). A list with no keeper
 * fills its bound in normal play, and the cloud then refuses the whole save,
 * which stays on one device: PMD-ONLINE-CV, 2026-12-16, when claimed rescues
 * filled the 256-doc mission ledger and three players' saves stopped, and
 * the item registry (1,136 ids) had already outgrown the 1,024 storage rows.
 *
 * Each keeper is (a) gameplay refusing first, (b) a catalog the bound is at
 * least twice, or (c) a prune rule with a keep window. The catalogs live
 * here, not in the contract, so this is where a keeper breaks: a catalog
 * that outgrows its headroom, or a prune window that no longer fits, fails
 * CI here rather than a player's sync. The fix is to raise the bound in
 * pmd-contracts, and api-time deploys it before pmd-online ships.
 *
 * Here because it reads the story's catalog, and a platform spec cannot
 * import a feature; settings owns the save file.
 */

/** A bound holds at least this many times what its catalog can put in the list. */
const HEADROOM = 2;

describe('save list keepers (PMD-ONLINE-CV)', () => {
    describe('(b) catalogs, with headroom', () => {
        it('storage: one row per item id, and the item registry is at most half of storageMax', () => {
            // Every kind of item storage holds is in the registry: furniture,
            // wallpapers and floors, materials, TMs, held items. A storage row
            // is keyed by its item id and removed when emptied, so a save
            // never has more rows than the registry has ids.
            const items = Object.keys(ITEM_REGISTRY).length;
            expect(items).toBeGreaterThan(1000);
            expect(items * HEADROOM).toBeLessThanOrEqual(SAVE_LIMITS.storageMax);
        });

        it('dungeon ids: the dungeons and the regions are each at most half of dungeonIdsMax', () => {
            const dungeonIds = new Set(DUNGEON_REGISTRY.map(dungeon => dungeon.id));
            expect(dungeonIds.size).toBe(DUNGEON_REGISTRY.length);
            expect(dungeonIds.size * HEADROOM).toBeLessThanOrEqual(SAVE_LIMITS.dungeonIdsMax);
            expect(REGIONS.length * HEADROOM).toBeLessThanOrEqual(SAVE_LIMITS.dungeonIdsMax);
        });

        it('story flags: every one the game defines, a full roster\'s and what a copy adds fit, with room over', () => {
            const formeBosses = DUNGEON_REGISTRY.filter(({ boss }) => boss && formeItemsOfBoss(boss.species).length > 0).length;
            const everVisit = YARD_PRIZES.length + DOJO_PRIZES.length + fishingOwnables().length;
            const most = {
                // `StoryStateService.markBeat` mirrors each beat to a flag. The contract's worst save has 1,024 beats.
                beats: 1_024,
                // Met, its reward paid, its first clear's rank points paid
                dungeons: 3 * DUNGEON_REGISTRY.length,
                formeMisses: formeBosses * BALANCE.formeItems.certainByWin,
                ranks: 2 * RANK_TIERS.length,
                quests: 2 * STORY_QUESTS.flatMap(quest => quest.setsFlags).length,
                camps: FRIEND_AREA_SLUGS.length,
                notices: BOARD_NOTICES.length,
                // Single flags with a name of their own (`*_FLAG`), and what one unfinished claim or run has up
                named: 128,
                // A Pokémon asks for its camp once, and a Lycanroc's form is fixed once
                roster: 2 * REGISTER_CONFIG.rosterCap,
                copy: OWED_COUNTED_MAX + OWED_FLAGS_KEPT + PAID_FLAGS_KEPT + everVisit,
            };
            const all = Object.values(most).reduce((sum, count) => sum + count, 0);
            console.info(`[save-keepers] story flags, the most of each: ${JSON.stringify(most)} = ${all} of ${SAVE_LIMITS.recordEntriesMax}`);
            // Under the limit with every bounded kind full: what is left is for receipts that only grow,
            // and a copy leaves the oldest of those out before it goes over (`flag-room.ts`)
            expect(all).toBeLessThan(SAVE_LIMITS.recordEntriesMax);
        });

        it('switched-off IQ skills: every skill a Pokémon can have learned, off at once, is at most half of what it may name', () => {
            // Only a learned skill can be switched off, and an evolution may change the group it learns by.
            const most = Math.max(...[...pmdGenerations.get(9).species].map(({ name }) => {
                const groups = new Set<string>();
                for (let at: string | undefined = name; at; at = pmdGenerations.get(9).species.get(at)?.prevo) groups.add(wikiIqGroup(at));
                return IQ_SKILLS.filter(skill => [...groups].some(group => skill.groups.includes(group))).length;
            }));
            expect(most).toBeGreaterThan(30);
            expect(most).toBeLessThanOrEqual(IQ_SKILLS_OFF_MAX);
            expect(most * HEADROOM).toBeLessThanOrEqual(IQ_SKILLS_OFF_LIMIT);
            expect(IQ_SKILLS.length).toBeLessThanOrEqual(IQ_SKILLS_OFF_LIMIT);
        });

        it('starred dungeons: every dungeon starred at once is at most half of one setting’s value', () => {
            // One comma-separated string (`favorite-dungeons.ts`).
            const all = DUNGEON_REGISTRY.map(dungeon => dungeon.id).join(',');
            expect(all.length * HEADROOM).toBeLessThanOrEqual(SAVE_LIMITS.settingValueMax);
        });
    });

    describe('a fixed pair needs no keeper', () => {
        it("the story's own two names, at their longest, are under 128 bytes of the story record's bound", () => {
            // Two named fields a later write replaces, never a list: nothing grows, so nothing is pruned.
            const longest = '\u3042'.repeat(NICKNAME_MAX_LENGTH);
            const names = storyNamesOf({ names: { player: longest, partner: longest, third: longest } });
            expect(names).toEqual({ player: longest, partner: longest });
            const bytes = new TextEncoder().encode(JSON.stringify({ names })).length;
            console.info(`[save-keepers] story names, at their longest: ${bytes} bytes of ${SAVE_LIMITS.storyBytes}`);
            expect(bytes).toBeLessThan(128);
            expect(bytes * 1_000).toBeLessThan(SAVE_LIMITS.storyBytes);
        });
    });

    describe('(a) gameplay refuses first', () => {
        it('starred items: starring every item stops at half of one setting’s value, with room for 64 of the longest ids', () => {
            // One comma-separated string (`favorite-items.ts`); the whole
            // registry would not fit it, so the list refuses the next star.
            const star = (ids: readonly string[]) => {
                let settings: Record<string, string | number | boolean> = {};
                let starred = 0;
                for (const id of ids) {
                    const next = withFavoriteItem({ settings }, id, true);
                    if (next === 'full' || !next) continue;
                    settings = next;
                    starred++;
                }
                return { starred, length: String(settings[FAVORITE_ITEMS_SETTING]).length };
            };
            const ids = Object.keys(ITEM_REGISTRY);
            expect(ids.join(',').length).toBeGreaterThan(SAVE_LIMITS.settingValueMax);
            const longestFirst = [...ids].sort((a, b) => b.length - a.length);
            for (const order of [ids, longestFirst]) {
                const { starred, length } = star(order);
                expect(starred).toBeGreaterThanOrEqual(64);
                expect(starred).toBeLessThan(ids.length);
                expect(length).toBeLessThanOrEqual(FAVORITE_ITEMS_MAX_LENGTH);
                expect(length * HEADROOM).toBeLessThanOrEqual(SAVE_LIMITS.settingValueMax);
            }
        });

        it('runs that ended: the list keeps its newest, at most half of one setting’s value, in under 600 bytes', () => {
            // One string of names (`runs-over.ts`), in every save for good.
            let settings: ReturnType<typeof withRunOver>;
            const runs = Array.from({ length: 500 }, (_, i) => ({
                id: 'the-pit', dungeonId: 'the-pit', runSeed: i, coatSalt: 0x7fffffff - i, floorNumber: 1, belly: 1, inventory: [],
                status: 'active' as const, rescueJobId: null, updatedAt: new Date(i * 1000).toISOString(),
            }));
            for (const run of runs) settings = withRunOver(settings, run);
            settings = withRunsVouchedFor(settings, runs);
            expect(runsOverNames(settings).size).toBe(RUNS_OVER_KEPT);
            expect(String(settings?.[RUNS_OVER_SETTING])).toHaveLength(RUNS_OVER_MAX_LENGTH);
            expect(RUNS_OVER_MAX_LENGTH * HEADROOM).toBeLessThanOrEqual(SAVE_LIMITS.settingValueMax);
            const bytes = JSON.stringify(settings).length;
            console.info(`[save-keepers] runs that ended, at its fullest: ${bytes} bytes`);
            expect(bytes).toBeLessThan(600);
        });

        it('roster: the client caps it at the contract’s rosterCap, one number', () => {
            expect(BALANCE.rosterCap).toBe(REGISTER_CONFIG.rosterCap);
        });

        it('bag: the largest bag is at most half of bagMax', () => {
            const largestBag = Math.max(...RANK_TIERS.map(tier => tier.bagSlots));
            expect(largestBag * HEADROOM).toBeLessThanOrEqual(SAVE_LIMITS.bagMax);
        });

        it('the day’s posted jobs (`townRecords.daily.board`): never over DAILY_JOBS_MAX, however the reach grows', () => {
            const reached: string[] = [];
            let posted: string[] = [];
            let largest = 0;
            for (const { id } of DUNGEON_REGISTRY) {
                reached.push(id);
                posted = dailyJobsFor({ dateUtc: DAILY_POOLS_FROM_DAY, reached, posted }).map(job => job.id);
                largest = Math.max(largest, posted.length);
            }
            expect(largest).toBe(DAILY_JOBS_MAX);
            // A longer list in a damaged save is cut as it is read.
            const long = Array.from({ length: 5_000 }, (_, i) => `job-${i}`);
            expect(postedJobIds({ day: 'today', jobs: long }, 'today')).toHaveLength(DAILY_JOBS_MAX);
            // It has no bound of its own in the contract, where town records
            // are one opaque field: this is its share of that field's bytes.
            const bytes = new TextEncoder().encode(JSON.stringify({ day: DAILY_POOLS_FROM_DAY, jobs: posted })).length;
            expect(bytes).toBeLessThan(SAVE_LIMITS.townRecordsBytes / 256);
        });
    });

    describe('(c) the mission ledger: prune windows and a safety net', () => {
        /** One claimed story doc per story quest, ever: the id is the quest's, and a claimed one is never pruned. */
        const storyDocs = STORY_QUESTS.length;
        /**
         * What the safety net may never drop: the story quests' docs and the
         * jobs not yet claimed (`acceptMission` refuses past
         * `BOARD.maxAcceptedMissions`, every board alike).
         */
        const neverDropped = storyDocs + BOARD.maxAcceptedMissions;
        /**
         * Claimed daily board jobs a week's window keeps: every board dated
         * from `CLAIMED_BOARD_JOB_KEEP_DAYS` game days ago to today, each at
         * its fullest.
         */
        const dailyWindow = (CLAIMED_BOARD_JOB_KEEP_DAYS + 1) * DAILY_BOARD_MAX_MISSIONS;

        it('a day of the dungeons’ pools leaves no more claimed jobs than the old board’s fullest', () => {
            expect(DAILY_JOBS_MAX).toBeLessThanOrEqual(DAILY_BOARD_MAX_MISSIONS);
        });

        it('one doc per story quest: the ids are distinct', () => {
            const ids = new Set(STORY_QUESTS.map(quest => storyQuestToMission(quest).id));
            expect(ids.size).toBe(storyDocs);
        });

        it('keeps what the net may not drop at most half of missionsMax', () => {
            expect(neverDropped * HEADROOM).toBeLessThanOrEqual(SAVE_LIMITS.missionsMax);
        });

        it('fits a full daily window beside it, leaving a quarter of the ledger for the week’s rescues', () => {
            expect(neverDropped + dailyWindow).toBeLessThanOrEqual(SAVE_LIMITS.missionsMax * 0.75);
        });

        it('brings the heaviest ledger the game can build back under missionsMax', () => {
            const now = Date.parse('2026-12-16T15:00:00.000Z');
            const today = gameDayKey(new Date(now));
            const docs: LedgerDocLike[] = [];
            const doc = (id: string, over: Partial<LedgerDocLike>): LedgerDocLike => ({
                id,
                boardDate: '',
                status: 'claimed',
                acceptedAt: new Date(now - 60_000).toISOString(),
                missionJson: {},
                ...over,
            });
            for (const quest of STORY_QUESTS)
                docs.push(doc(storyQuestToMission(quest).id, { missionJson: { kind: 'story' } }));
            for (let i = 0; i < BOARD.maxAcceptedMissions; i++)
                docs.push(doc(`player-rescue-active-${i}`, { status: 'accepted' }));
            // A full board claimed on every day of the window, and on the
            // week before it (which the window drops).
            const day = 24 * 60 * 60 * 1000;
            for (let back = 0; back <= 2 * CLAIMED_BOARD_JOB_KEEP_DAYS + 1; back++) {
                const date = gameDayKey(new Date(now - back * day));
                for (const mission of generateDailyBoard(date))
                    docs.push(doc(mission.id, { boardDate: date }));
            }
            // A rescuer with no rate limit: a hundred board rescues and a
            // hundred code rescues this week, and as many last month.
            for (let i = 0; i < 100; i++) {
                docs.push(doc(`player-rescue-week-${i}`, { acceptedAt: new Date(now - (i % 6) * day).toISOString() }));
                docs.push(doc(`player-rescue-code-week-${i}`, { acceptedAt: new Date(now - (i % 6) * day).toISOString() }));
                docs.push(doc(`player-rescue-old-${i}`, { acceptedAt: new Date(now - 30 * day).toISOString() }));
            }
            expect(docs.length).toBeGreaterThan(SAVE_LIMITS.missionsMax);

            // What `SaveService.pruneClaimedHistory` does before every push.
            const stale = new Set(
                [...staleClaimedBoardJobs(docs, today), ...staleClaimedRescueJobs(docs, now)].map(d => d.id),
            );
            const pruned = docs.filter(d => !stale.has(d.id));
            const overflow = new Set(claimedHistoryOverflow(pruned).map(d => d.id));
            const kept = pruned.filter(d => !overflow.has(d.id));

            expect(kept.length).toBe(SAVE_LIMITS.missionsMax);
            // Nothing the net may not drop was dropped.
            expect(kept.filter(d => d.status !== 'claimed')).toHaveLength(BOARD.maxAcceptedMissions);
            expect(kept.filter(d => d.id.startsWith('story-'))).toHaveLength(storyDocs);
        });
    });
});
