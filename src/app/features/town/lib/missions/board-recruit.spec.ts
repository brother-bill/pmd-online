import { boardEgg, generateDailyBoard, type Mission } from '@singularity/pmd-contracts';
import { BOARD } from '../../../../shared/config/balance.config';
import { dungeonEnemyLevel, getDungeonById, missionFloorFor } from '../../../../shared/config/dungeon-registry';
import { boardRecruit, boardRecruitLevel, boardRecruitRosterId } from './board-recruit';

/** A daily rescue notice; `n` varies the id. */
function rescueNotice(n: number, over: Partial<Mission> = {}): Mission {
    return {
        id: `daily-2026-12-19-${n}`,
        kind: 'daily',
        type: 'rescue',
        dungeonId: 'mt-thunder',
        targetFloor: 3,
        client: 'Pichu',
        target: 'Togepi',
        difficulty: 1,
        reward: { money: 100, rp: 10 },
        ...over,
    };
}

/** Daily rescue notices with ids `daily-<day>-<i>` across a few years of days. */
function manyRescueNotices(count: number): Mission[] {
    return Array.from({ length: count }, (_, i) => rescueNotice(0, { id: `daily-${2026 + Math.floor(i / 4000)}-r-${i}` }));
}

/** The owner's ruling (2026-12-19): a rescued Pokémon joins only as a rare "???" of a daily rescue notice. */
describe('board-recruit', () => {
    it('is the rescued Pokémon (the target), never the client', () => {
        const picked = manyRescueNotices(500).find(notice => boardRecruit(notice) !== null);
        expect(picked).toBeDefined();
        expect(boardRecruit(picked!)).toBe('Togepi');
    });

    it('is decided by the notice id alone, so every player sees the same notice carry it', () => {
        for (const notice of manyRescueNotices(200)) {
            expect(boardRecruit({ ...notice })).toBe(boardRecruit(notice));
            // The rest of the notice does not move it.
            const moved: Mission = { ...notice, dungeonId: 'tiny-woods', targetFloor: 1 };
            expect(boardRecruit(moved) !== null).toBe(boardRecruit(notice) !== null);
        }
    });

    it('is never a player rescue, a story job, another job type, or a notice with no one to rescue', () => {
        const picked = manyRescueNotices(500).find(notice => boardRecruit(notice) !== null)!;
        expect(boardRecruit({ ...picked, kind: 'player-rescue' })).toBeNull();
        expect(boardRecruit({ ...picked, kind: 'story' })).toBeNull();
        for (const type of ['defeat-outlaw', 'find-item', 'deliver-item', 'escort'] as const) {
            expect(boardRecruit({ ...picked, type })).toBeNull();
        }
        expect(boardRecruit({ ...picked, target: undefined })).toBeNull();
    });

    it('is never on a notice whose "???" is an Egg: a notice shows one "???"', () => {
        const notices = manyRescueNotices(4000);
        const eggs = notices.filter(notice => boardEgg(notice));
        expect(eggs.length).toBeGreaterThan(0);
        for (const notice of eggs) expect(boardRecruit(notice)).toBeNull();
    });

    it('is rare: about BOARD.rescueRecruitChance of the rescue notices that carry no Egg', () => {
        const notices = manyRescueNotices(8000).filter(notice => !boardEgg(notice));
        const share = notices.filter(notice => boardRecruit(notice) !== null).length / notices.length;
        expect(BOARD.rescueRecruitChance).toBeLessThanOrEqual(0.2);
        expect(share).toBeGreaterThan(BOARD.rescueRecruitChance * 0.75);
        expect(share).toBeLessThan(BOARD.rescueRecruitChance * 1.25);
    });

    it('turns up on real daily boards, only on their rescue notices', () => {
        const found: Mission[] = [];
        for (let day = 0; day < 120; day++) {
            const date = new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
            for (const notice of generateDailyBoard(date)) {
                if (boardRecruit(notice) !== null) found.push(notice);
            }
        }
        expect(found.length).toBeGreaterThan(0);
        for (const notice of found) {
            expect(notice.type).toBe('rescue');
            expect(boardRecruit(notice)).toBe(notice.target);
        }
    });

    it('joins at the enemy level of the floor the job sent the team to', () => {
        for (const [dungeonId, targetFloor] of [['tiny-woods', 5], ['mt-thunder', 3], ['silent-chasm', 1]] as const) {
            const def = getDungeonById(dungeonId)!;
            expect(boardRecruitLevel({ dungeonId, targetFloor })).toBe(dungeonEnemyLevel(def, missionFloorFor(targetFloor, def.floors)));
        }
        expect(boardRecruitLevel({ dungeonId: 'no-such-dungeon', targetFloor: 3 })).toBe(1);
    });

    it("has a fixed roster id per notice, so a turn-in run twice adds it once", () => {
        expect(boardRecruitRosterId('daily-2026-12-19-4')).toBe('mission-recruit-daily-2026-12-19-4');
    });
});
