import { classifyRejoinFollow, followedCoats, ownRunResume, squareRunStartWay } from './rejoin-follow';
import { PIT_ID } from '../../../../shared/config/pit-config';
import { RAID_ID } from '../../../../shared/config/raid-config';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';

/**
 * Doc 52 §3.3 cause 1: a reload inside a co-op run left the player's own
 * quicksave parked, and the rejoin's follow read it as somebody else's
 * expedition — "bank its items and follow, or stay behind". These pin which
 * parked run is the player's own place in the party's run, and what of it
 * comes back.
 */
const parked = (overrides: Partial<PmdRunState> = {}): PmdRunState => ({
    id: 'tiny-woods',
    dungeonId: 'tiny-woods',
    runSeed: 4242,
    floorNumber: 2,
    belly: 63,
    inventory: [
        { itemKey: 'oran-berry', count: 3 },
        { itemKey: 'gravelerock', count: 9, sticky: true },
    ],
    party: [
        { rosterId: 'leader', hp: 14, maxHp: 30, pp: [10, 3] },
        { rosterId: 'ally-1', hp: 22, maxHp: 22, pp: [] },
    ],
    turnCount: 318,
    turnsOnFloor: 41,
    shopHostile: true,
    shopTheftValue: 120,
    lootedTiles: ['4,7', '11,2'],
    trapUses: { '9,3': 2 },
    money: 350,
    status: 'active',
    updatedAt: '2026-09-30T00:00:00.000Z',
    ...overrides,
});

const partyRun = (overrides: Partial<RunStartPayload> = {}): RunStartPayload => ({
    dungeonId: 'tiny-woods',
    runSeed: 4242,
    floor: 2,
    ...overrides,
});

describe('classifyRejoinFollow', () => {
    it('is our own run when the dungeon AND the seed match', () => {
        const mine = parked();
        const plan = classifyRejoinFollow([mine], partyRun());
        expect(plan.kind).toBe('own');
        if (plan.kind !== 'own') return;
        expect(plan.parked).toBe(mine);
        expect(plan.resume.floor).toBe(2);
    });

    it('is somebody else’s run when only the dungeon matches', () => {
        const older = parked({ runSeed: 7 });
        expect(classifyRejoinFollow([older], partyRun())).toEqual({ kind: 'other', parked: older });
    });

    it('is nothing when the parked runs are all in other dungeons', () => {
        const elsewhere = parked({ id: 'mt-steel', dungeonId: 'mt-steel' });
        expect(classifyRejoinFollow([elsewhere], partyRun())).toEqual({ kind: 'none' });
        expect(classifyRejoinFollow([], partyRun())).toEqual({ kind: 'none' });
    });

    it('never matches on the seed alone — the same seed in another dungeon is not this run', () => {
        const elsewhere = parked({ id: 'mt-steel', dungeonId: 'mt-steel' });
        expect(classifyRejoinFollow([elsewhere], partyRun()).kind).toBe('none');
    });

    it('picks the dungeon’s own row out of several parked runs', () => {
        const mine = parked();
        const plan = classifyRejoinFollow(
            [parked({ id: 'mt-steel', dungeonId: 'mt-steel', runSeed: 1 }), mine],
            partyRun(),
        );
        expect(plan.kind === 'own' && plan.parked).toBe(mine);
    });

    it('reads a payload with no floor as floor 1, which is what a party on B1F sends', () => {
        const plan = classifyRejoinFollow(
            [parked({ floorNumber: 1 })],
            partyRun({ floor: undefined }),
        );
        expect(plan.kind === 'own' && plan.resume.floor).toBe(1);
        // B1F is the saved floor, so the floor's own state comes back too.
        expect(plan.kind === 'own' && plan.resume.lootedTiles).toEqual(['4,7', '11,2']);
    });

    describe('the pit', () => {
        const pitParty = [
            {
                rosterId: 'leader',
                species: 'Pikachu',
                dexNo: 25,
                level: 9,
                xp: 140,
                moves: ['thunder-shock', 'quick-attack'],
                heldItem: null,
            },
        ];

        it('is our own pit run on the same seed, and brings the level-5 copies back', () => {
            const mine = parked({ id: PIT_ID, dungeonId: PIT_ID, mode: 'pit', pitParty });
            const plan = classifyRejoinFollow([mine], partyRun({ dungeonId: PIT_ID, floor: 6 }));
            expect(plan.kind).toBe('own');
            if (plan.kind !== 'own') return;
            expect(plan.resume.pitParty).toEqual(pitParty);
            expect(plan.resume.floor).toBe(6);
        });

        it('is somebody else’s pit run on another seed', () => {
            const older = parked({ id: PIT_ID, dungeonId: PIT_ID, runSeed: 9, mode: 'pit', pitParty });
            expect(classifyRejoinFollow([older], partyRun({ dungeonId: PIT_ID })).kind).toBe('other');
        });

        it('is nothing without a parked pit run', () => {
            expect(classifyRejoinFollow([parked()], partyRun({ dungeonId: PIT_ID })).kind).toBe(
                'none',
            );
        });
    });

    describe('the raid', () => {
        const raid = (overrides: Partial<PmdRunState> = {}) =>
            parked({ id: RAID_ID, dungeonId: RAID_ID, raidWeekKey: '2026-W40', ...overrides });

        it('is our own raid run on the same seed', () => {
            const plan = classifyRejoinFollow(
                [raid()],
                partyRun({ dungeonId: RAID_ID, raidWeekKey: '2026-W40' }),
            );
            expect(plan.kind).toBe('own');
        });

        it('is somebody else’s raid run on another seed', () => {
            expect(
                classifyRejoinFollow([raid({ runSeed: 3 })], partyRun({ dungeonId: RAID_ID })).kind,
            ).toBe('other');
        });

        it('is nothing when the parked run is the dungeon the raid borrowed its skin from', () => {
            // Raids park under RAID_ID, never under their skin's dungeon id.
            expect(classifyRejoinFollow([parked()], partyRun({ dungeonId: RAID_ID })).kind).toBe(
                'none',
            );
        });
    });
});

describe('ownRunResume', () => {
    it('brings the whole run back on the floor it was saved on', () => {
        expect(ownRunResume(parked(), 2)).toEqual({
            floor: 2,
            belly: 63,
            inventory: [
                { itemKey: 'oran-berry', count: 3 },
                { itemKey: 'gravelerock', count: 9, sticky: true },
            ],
            party: [
                { rosterId: 'leader', hp: 14, maxHp: 30, pp: [10, 3] },
                { rosterId: 'ally-1', hp: 22, maxHp: 22, pp: [] },
            ],
            turnCount: 318,
            turnsOnFloor: 41,
            shopHostile: true,
            shopTheftValue: 120,
            lootedTiles: ['4,7', '11,2'],
            trapUses: { '9,3': 2 },
            money: 350,
        });
    });

    it('lands on the PARTY’s floor, carrying the run but not the old floor’s state', () => {
        const resume = ownRunResume(parked(), 4);
        expect(resume.floor).toBe(4);
        // The run: bag, belly, team, turns, money, theft so far.
        expect(resume.belly).toBe(63);
        expect(resume.inventory).toHaveLength(2);
        expect(resume.party).toHaveLength(2);
        expect(resume.turnCount).toBe(318);
        expect(resume.money).toBe(350);
        expect(resume.shopTheftValue).toBe(120);
        // B2F's looted tiles would erase B4F's items at the same coordinates,
        // its clock would start B4F part-spent, and its shop is not B4F's.
        expect(resume).not.toHaveProperty('lootedTiles');
        // …and a Summon Trap spent on B2F says nothing about B4F's traps.
        expect(resume).not.toHaveProperty('trapUses');
        expect(resume).not.toHaveProperty('turnsOnFloor');
        expect(resume).not.toHaveProperty('shopHostile');
    });

    it('keeps a cure berry\'s guard on its own floor only (doc 07 §6)', () => {
        const member = { rosterId: 'a', hp: 9, maxHp: 30, pp: [1] };
        const row = parked({ party: [{ ...member, guards: { burnGuard: 12 } }] });
        expect(ownRunResume(row, 2).party).toEqual([{ ...member, guards: { burnGuard: 12 } }]);
        expect(ownRunResume(row, 4).party).toEqual([member]);
    });

    it('gives way to the party\'s record of the floor, on whatever floor it was parked (owner 2026-12-23)', () => {
        const floorTaken = { lootedTiles: ['1,1', 'room@3,3'], trapUses: {} };
        for (const floorNumber of [2, 3]) {
            const plan = classifyRejoinFollow([parked({ floorNumber })], partyRun({ floorTaken }));
            expect(plan.kind === 'own' && plan.resume).toMatchObject({ floor: 2, money: 350, ...floorTaken });
        }
        // Our own purchases off the bazaar's shelf are ours
        const buyer = parked({ lootedTiles: ['4,7', 'bazaar-sold:2'] });
        expect(ownRunResume(buyer, 2, floorTaken).lootedTiles).toEqual(['1,1', 'room@3,3', 'bazaar-sold:2']);
        expect(ownRunResume(buyer, 4, floorTaken).lootedTiles).toEqual(['1,1', 'room@3,3']);
    });

    it('keeps the shinies knocked out on its own floor only, and leaves the coat salt to the run start (owner 2026-12-19)', () => {
        const row = parked({ coatSalt: 0x51a7, coatsTaken: [3] });
        expect(ownRunResume(row, 2).coatsTaken).toEqual([3]);
        expect(ownRunResume(row, 4)).not.toHaveProperty('coatsTaken');
        expect(ownRunResume(row, 2)).not.toHaveProperty('coatSalt');
    });

    it('goes by the party\'s run number, or by our own parked one when the party rolls the coats it names (doc 28 §3.1.4)', () => {
        const THEIRS = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02'; // gitleaks:allow (a fixture run number, not a secret)
        const OURS = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e03'; // gitleaks:allow (a fixture run number, not a secret)
        const mine = parked({ coatSalt: 0x51a7, numberKey: OURS });
        expect(followedCoats({ coatSalt: 0x51a7, numberKey: THEIRS }, mine).numberKey).toBe(THEIRS);
        expect(followedCoats({ coatSalt: 0x51a7, numberKey: THEIRS }).numberKey).toBe(THEIRS);
        // A member whose build says nothing of numbers brings our own run back
        expect(followedCoats({ contentsSalt: 9, coatSalt: 0x51a7 }, mine).numberKey).toBe(OURS);
        // Other coats are not the ones our number stands for
        expect(followedCoats({ contentsSalt: 9 }, mine).numberKey).toBeNull();
        expect(followedCoats({}, mine).numberKey).toBeNull();
        expect(followedCoats({ coatSalt: 0x51a7 }, parked({ coatSalt: 0x51a7 })).numberKey).toBeNull();
        expect(followedCoats({ coatSalt: 0x51a7 }).numberKey).toBeNull();
        expect(ownRunResume(mine, 2)).not.toHaveProperty('numberKey');
    });

    it('goes by a number that came on the way from its first floor on, and keeps the salt of the floors before (doc 28 §3.1.4)', () => {
        const numberKey = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e04'; // gitleaks:allow (a fixture run number, not a secret)
        const lateNumber = { numberKey, coatSalt: 1000, fromFloor: 5 };
        // On its way still: the party's floor rolls on the salt the run had
        expect(followedCoats({ floor: 4, contentsSalt: 9, coatSalt: 7, lateNumber })).toEqual({ coatSalt: 7, numberKey: null, lateNumber });
        // Past its first floor, only a copy of our own still knows that salt
        const there = { floor: 6, contentsSalt: 9, coatSalt: 1000, numberKey, lateNumber };
        expect(followedCoats(there)).toEqual({ coatSalt: null, numberKey: null, lateNumber });
        expect(followedCoats(there, parked({ coatSalt: 7 }))).toEqual({ coatSalt: 7, numberKey: null, lateNumber });
        // An older build passes the key on without its first floor: our own copy knows it, a newcomer needs none
        const older = { floor: 6, contentsSalt: 9, coatSalt: 1000, numberKey };
        expect(followedCoats(older, parked({ coatSalt: 7, lateNumber }))).toEqual({ coatSalt: 7, numberKey: null, lateNumber });
        expect(followedCoats(older)).toEqual({ coatSalt: 1000, numberKey });
        // A party that never had it rolls on without: so do we
        expect(followedCoats({ floor: 6, contentsSalt: 9 }, parked({ coatSalt: 9, lateNumber }))).toEqual({ coatSalt: null, numberKey: null });
    });

    it('a beaten shiny still waiting for our answer comes back on whatever floor the party is', () => {
        const recruitAsks = [{ species: 'Zubat', level: 7, moves: ['Absorb'], floor: 2, draw: 4, x: 5, y: 6 }];
        for (const floor of [2, 4]) expect(ownRunResume(parked({ recruitAsks }), floor).recruitAsks).toEqual(recruitAsks);
        expect(ownRunResume(parked(), 2)).not.toHaveProperty('recruitAsks');
        // …and whoever was sent home on the run stays home
        expect(ownRunResume(parked({ sentHome: ['r1'] }), 4).sentHome).toEqual(['r1']);
    });

    it('in the boss arena, brings the record of the floor behind it, parked there or in the arena', () => {
        const record = { lootedTiles: ['4,7', '11,2'], trapUses: { '9,3': 2 } };
        const resumeOf = (row: PmdRunState, run: Partial<RunStartPayload>) => {
            const plan = classifyRejoinFollow([row], partyRun({ dungeonId: row.dungeonId, ...run }));
            return plan.kind === 'own' ? plan.resume : null;
        };
        expect(resumeOf(parked(), { floor: 2, arena: true })).toMatchObject({ floor: 2, ...record });
        const above = resumeOf(parked(), { floor: 3, arena: true })!;
        expect(above).toMatchObject({ floor: 3, ...record });
        // The floor's own clock and its robbed shop stayed on it
        expect(above).not.toHaveProperty('turnsOnFloor');
        expect(above).not.toHaveProperty('shopHostile');
        expect(resumeOf(parked(), { floor: 4, arena: true })).not.toHaveProperty('lootedTiles');
        expect(resumeOf(parked(), { floor: 3 })).not.toHaveProperty('lootedTiles');
        // A Pit trial has no floor behind it: the row is of its own number
        const pit = parked({ id: PIT_ID, dungeonId: PIT_ID, floorNumber: 9 });
        expect(resumeOf(pit, { floor: 10, arena: true })).not.toHaveProperty('lootedTiles');
    });

    it('a boss that already joined us comes back whatever the party\'s floor (owner 2026-12-23)', () => {
        const row = parked({ bossTakenFloor: 5 });
        expect(ownRunResume(row, 2).bossTakenFloor).toBe(5);
        expect(ownRunResume(row, 5).bossTakenFloor).toBe(5);
        expect(ownRunResume(parked(), 2)).not.toHaveProperty('bossTakenFloor');
    });

    it('keeps the floors our own copy of the run skipped, whatever the party\'s floor (doc 105 §8)', () => {
        const shortcuts = { skipped: 10, landing: 25 };
        const row = parked({ floorNumber: 25, shortcuts });
        expect(ownRunResume(row, 25).shortcuts).toEqual(shortcuts);
        expect(ownRunResume(row, 27).shortcuts).toEqual(shortcuts);
        expect(ownRunResume(parked(), 2)).not.toHaveProperty('shortcuts');
    });

    it('never invents a pit party for a story run', () => {
        expect(ownRunResume(parked(), 2)).not.toHaveProperty('pitParty');
    });

    it('keeps Well rested’s bigger belly on any floor — it belongs to the run (doc 58 §4.2)', () => {
        expect(ownRunResume(parked({ restedBellyBonus: 20 }), 2).restedBellyBonus).toBe(20);
        expect(ownRunResume(parked({ restedBellyBonus: 20 }), 4).restedBellyBonus).toBe(20);
        expect(ownRunResume(parked(), 2)).not.toHaveProperty('restedBellyBonus');
    });

    it('keeps a café meal, its buff’s floors counted down to the party’s floor (doc 75 §4.3)', () => {
        const meal = { dish: 'steak', floorsLeft: 2 };
        const at = parked().floorNumber;
        expect(ownRunResume(parked({ cafeMeal: meal }), at).cafeMeal).toEqual(meal);
        expect(ownRunResume(parked({ cafeMeal: meal }), at + 1).cafeMeal).toEqual({ dish: 'steak', floorsLeft: 1 });
        expect(ownRunResume(parked({ cafeMeal: meal }), at + 5).cafeMeal).toEqual({ dish: 'steak', floorsLeft: 0 });
        expect(ownRunResume(parked(), at)).not.toHaveProperty('cafeMeal');
    });

    it('keeps the move rank points it had not banked on any floor — they are the team\'s (doc 87 §5)', () => {
        const points = { tackle: 6, ember: 2 };
        expect(ownRunResume(parked({ moveRankPoints: points }), 2).moveRankPoints).toEqual(points);
        expect(ownRunResume(parked({ moveRankPoints: points }), 5).moveRankPoints).toEqual(points);
        expect(ownRunResume(parked(), 2)).not.toHaveProperty('moveRankPoints');
    });
});

/**
 * Doc 52 §6, owner 2026-12-19: a teammate's Resume of a parked run goes to
 * the party that was in it (they hold their own copy, `own`); anyone else is
 * invited (Follow / Stay) rather than pulled in on the spot.
 */
describe('squareRunStartWay', () => {
    it('follows a fresh start on the spot, whatever is parked', () => {
        const fresh = partyRun({ floor: undefined });
        expect(squareRunStartWay(classifyRejoinFollow([], fresh), fresh)).toBe('follow');
        expect(squareRunStartWay(classifyRejoinFollow([parked({ runSeed: 7 })], fresh), fresh)).toBe('follow');
    });

    it('follows the resume of a run we were in: our own copy of it is parked', () => {
        const resume = partyRun({ floor: 5 });
        expect(squareRunStartWay(classifyRejoinFollow([parked()], resume), resume)).toBe('follow');
    });

    it('asks before joining the resume of a run we were not in', () => {
        const resume = partyRun({ floor: 5 });
        expect(squareRunStartWay(classifyRejoinFollow([], resume), resume)).toBe('ask');
        const elsewhere = parked({ id: 'mt-steel', dungeonId: 'mt-steel' });
        expect(squareRunStartWay(classifyRejoinFollow([elsewhere], resume), resume)).toBe('ask');
    });

    it('asks even at floor 1: a resume is told by its floor field, not its depth', () => {
        const resume = partyRun({ floor: 1 });
        expect(squareRunStartWay(classifyRejoinFollow([], resume), resume)).toBe('ask');
    });

    it('leaves a different parked run there to the follow’s own question, never asking twice', () => {
        const resume = partyRun({ floor: 5 });
        expect(squareRunStartWay(classifyRejoinFollow([parked({ runSeed: 7 })], resume), resume)).toBe('follow');
    });
});
