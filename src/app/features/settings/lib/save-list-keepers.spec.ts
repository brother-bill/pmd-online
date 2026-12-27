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
import { BALANCE, BOARD } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { REGIONS } from '../../../shared/config/regions/regions.config';
import { IQ_SKILLS } from '../../../shared/lib/pokemon-data';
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

        it('switched-off IQ skills: every skill off at once is at most half of what one Pokémon may name', () => {
            expect(IQ_SKILLS.length).toBeGreaterThan(50);
            expect(IQ_SKILLS.length * HEADROOM).toBeLessThanOrEqual(IQ_SKILLS_OFF_LIMIT);
        });

        it('starred dungeons: every dungeon starred at once is at most half of one setting’s value', () => {
            // One comma-separated string (`favorite-dungeons.ts`).
            const all = DUNGEON_REGISTRY.map(dungeon => dungeon.id).join(',');
            expect(all.length * HEADROOM).toBeLessThanOrEqual(SAVE_LIMITS.settingValueMax);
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
