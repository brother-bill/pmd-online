import { SAVE_ERRORS, SAVE_SCHEMA_VERSION, hasRealSaveProgress, saveProgressSummary } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { TUTORIAL_BEATS, freshOverMature, hasRealProgress, isFreshOverProgress, readFreshOverProgress } from './save-progress';

/**
 * `hasRealProgress` is the contract's `hasRealSaveProgress` (api-time #773),
 * which replaced the client's own rule from #2372. The old rule is kept HERE
 * only, as `rule2372`, to show the two agree on every case #2372 was written
 * for, and to name the cases where the contract's rule decides differently.
 */

const STAMP = '2026-12-03T20:13:00.000Z';
const TUTORIAL = { 'spine.act1.awakening': true, 'spine.act1.tutorial': true };

/** #2372's rule, as it shipped (`SAVE_SYNC.freshSave`: roster 2, Poké 1,000, rank points 20). */
function rule2372(blob: PmdSaveBlob): boolean {
    const story = blob.profile.story as { beats?: Record<string, unknown> } | undefined;
    const beats = Object.entries(story?.beats ?? {}).filter(([beat, set]) => set === true && !TUTORIAL_BEATS.has(beat));
    const cleared = new Set(blob.progress.clearedIds.filter(id => id !== 'tiny-woods-tutorial'));
    return (
        beats.length > 0 ||
        cleared.size > 0 ||
        blob.roster.length > 2 ||
        blob.profile.money + (blob.profile.bankMoney ?? 0) > 1_000 ||
        blob.profile.rankPoints > 20
    );
}

function mon(index: number) {
    return { id: `mon-${index}`, species: 'Bulbasaur', dexNo: 1, level: 5, xp: 0, moves: ['Tackle'], partySlot: index < 2 ? index : -1, isBossRecruit: false, recruitedAt: STAMP };
}

interface Shape {
    beats?: Record<string, boolean>;
    clearedIds?: string[];
    roster?: number;
    money?: number;
    bankMoney?: number;
    rankPoints?: number;
}

/** A new game, the quiz and the tutorial done (or skipped), changed by `shape`. */
function save(shape: Shape = {}): PmdSaveBlob {
    return {
        profile: {
            id: 'profile',
            teamName: 'Team',
            quizCompletedAt: STAMP,
            money: shape.money ?? 0,
            ...(shape.bankMoney === undefined ? {} : { bankMoney: shape.bankMoney }),
            rankPoints: shape.rankPoints ?? 0,
            storyFlags: {},
            story: { beats: { ...TUTORIAL, ...shape.beats }, choices: {}, witnessed: {} },
            updatedAt: STAMP,
        },
        roster: Array.from({ length: shape.roster ?? 2 }, (_, i) => mon(i)),
        bag: [],
        storage: [],
        progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: shape.clearedIds ?? [], updatedAt: STAMP },
        missions: [],
        savedAt: STAMP,
        schemaVersion: SAVE_SCHEMA_VERSION,
    } as PmdSaveBlob;
}

describe('hasRealProgress: the contract’s rule (api-time #773)', () => {
    it('is hasRealSaveProgress', () => {
        for (const blob of [save(), save({ clearedIds: ['tiny-woods'] }), save({ money: 301 })]) {
            expect(hasRealProgress(blob)).toBe(hasRealSaveProgress(blob));
        }
    });

    // The #2372 cases (sync.fresh-over-mature.spec.ts and its report).
    const cases2372: [string, PmdSaveBlob, boolean][] = [
        ['a new game with the tutorial skipped', save(), false],
        ['a new game with the tutorial played: its 300 Poké and 20 rank points', save({ money: 300, rankPoints: 20 }), false],
        ['the same, the thanks banked', save({ bankMoney: 300, rankPoints: 20 }), false],
        ['a guest who cleared a dungeon', save({ clearedIds: ['beach-cave'] }), true],
        ['a third Pokémon', save({ roster: 3 }), true],
        ['an Act 1 beat past the tutorial', save({ beats: { 'spine.act1.bidoof': true } }), true],
        ['a square beat', save({ beats: { 'spine.square.guild': true } }), true],
        [
            'the reported save: 33 Pokémon, 3,471 Poké banked, 640 rank points',
            save({ roster: 33, money: 120, bankMoney: 3471, rankPoints: 640, clearedIds: ['tiny-woods', 'thunderwave-cave'], beats: { 'spine.act1.bidoof': true } }),
            true,
        ],
    ];

    it.each(cases2372)('agrees with #2372 on %s', (_name, blob, progress) => {
        expect(rule2372(blob)).toBe(progress);
        expect(hasRealSaveProgress(blob)).toBe(progress);
        expect(hasRealProgress(blob)).toBe(progress);
    });

    // Where the one rule now decides otherwise than #2372 did. Each is the
    // server's answer too, so the client no longer pushes what it refuses.
    it('counts Poké above the tutorial’s 300 as progress (#2372 waited for 1,000)', () => {
        const blob = save({ money: 200, bankMoney: 101 });
        expect(rule2372(blob)).toBe(false);
        expect(hasRealProgress(blob)).toBe(true);
        expect(saveProgressSummary(blob)).toMatchObject({ money: 200, bankMoney: 101 });
    });

    it('does not count rank points alone (the contract has no rank-point threshold)', () => {
        const blob = save({ rankPoints: 21 });
        expect(rule2372(blob)).toBe(true);
        expect(hasRealProgress(blob)).toBe(false);
    });

    it('counts only campaign beats behind the first dungeon, not every beat past the tutorial', () => {
        const blob = save({ beats: { 'side.lost-scarf': true } });
        expect(rule2372(blob)).toBe(true);
        expect(hasRealProgress(blob)).toBe(false);
    });

    it('weighs a new game against a save with progress the same way: freshOverMature', () => {
        expect(freshOverMature(save(), save({ clearedIds: ['tiny-woods'] }))).toBe(true);
        expect(freshOverMature(save({ roster: 3 }), save({ clearedIds: ['tiny-woods'] }))).toBe(false);
        expect(freshOverMature(save(), save())).toBe(false);
    });
});

describe('the 409 save.freshOverProgress body', () => {
    const stored = save({ roster: 33, clearedIds: ['tiny-woods'] });
    const incoming = save();
    const refusal = {
        code: SAVE_ERRORS.freshOverProgress,
        message: 'A new game cannot replace a save with progress',
        savedAt: stored.savedAt,
        schemaVersion: SAVE_SCHEMA_VERSION,
        blob: stored,
        revision: 7,
        slotRevision: 5,
        storedProgress: saveProgressSummary(stored),
        incomingProgress: saveProgressSummary(incoming),
    };

    it('is recognized by its code, or by a message that carries it', () => {
        expect(isFreshOverProgress(refusal)).toBe(true);
        expect(isFreshOverProgress({ message: SAVE_ERRORS.freshOverProgress })).toBe(true);
        expect(isFreshOverProgress({ code: SAVE_ERRORS.superseded })).toBe(false);
        expect(isFreshOverProgress(null)).toBe(false);
        expect(isFreshOverProgress([SAVE_ERRORS.freshOverProgress])).toBe(false);
    });

    it('reads whole, stored save and both summaries, or not at all', () => {
        expect(readFreshOverProgress(refusal)?.blob?.roster).toHaveLength(33);
        expect(readFreshOverProgress(refusal)?.storedProgress.rosterSize).toBe(33);
        expect(readFreshOverProgress({ code: SAVE_ERRORS.freshOverProgress, message: 'refused' })).toBeNull();
    });
});
