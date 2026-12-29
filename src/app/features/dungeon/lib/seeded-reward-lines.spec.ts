import { LIB_ICON_NAMES } from '@singularity/ngx-ui';
import { SEEDED_SEALS, SEEDED_WEEKLY_REWARD, type SeededSeal } from '@singularity/pmd-contracts';
import { enInstant, enText } from '../../../../testing/en-pack';
import type { SeededGrant, SeededResult } from '../../../shared/lib/records/seeded-records';
import { seededRewardView, seededSealBanked, seededSealBefore, seededSealName, seededSealOf, seededSealTableParams } from './seeded-reward-lines';

/** The rewarded Weekly Trial attempt in words (doc 87 §10, #7234), against the real en.json and the contract's own table. */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
const RESULT: SeededResult = { key: '2026-W52', floor: 30, turns: 900, elapsedMs: 1000, end: 'fainted', team: ['Treecko'], at: 'x' };
const paid = (reward?: SeededGrant): SeededResult => ({
    ...RESULT,
    rewarded: true,
    recording: { attemptKey: 'k', state: 'recorded', timeMs: 1, ...(reward ? { reward } : {}) },
});
const cleared = (reward: SeededGrant): SeededResult => ({ ...paid(reward), floor: 99, end: 'cleared' });
const texts = (result: SeededResult) => seededRewardView(t, 'weekly', result)!.lines.map(line => line.text);

describe('seals in words', () => {
    it('names every seal the contract has, and 0 as no seal', () => {
        expect(SEEDED_SEALS.map(seal => seededSealName(t, seal))).toEqual(['No seal', 'Seal I', 'Seal II', 'Seal III', 'Seal IV', 'Seal V']);
    });

    it('reads a result\'s seal off its depth and its end: B99F is Seal V only when cleared', () => {
        const seal = (floor: number, end: SeededResult['end']) => seededSealOf({ floor, end });
        expect([seal(9, 'fainted'), seal(10, 'fainted'), seal(74, 'gave-up'), seal(99, 'fainted'), seal(99, 'cleared')]).toEqual([0, 1, 3, 4, 5]);
        // An edited save's floor never throws the screen away.
        expect(seal(400, 'cleared')).toBe(5);
    });

    it('states the table\'s own floors and caps in the gate\'s panel', () => {
        const [first, second, third, fourth] = SEEDED_WEEKLY_REWARD.seals.map(row => row.floor);
        expect(seededSealTableParams()).toEqual({ first, second, third, fourth, poke: '4,000', items: 2 });
    });
});

describe('the seal a run logs as banked (doc 87 §10.2)', () => {
    it('says each seal once, on the floor that reaches it, with what waits at the Post in all', () => {
        let banked: SeededSeal = 0;
        const said: [number, string][] = [];
        for (let floor = 1; floor <= 99; floor++) {
            const reached = seededSealBanked(floor, banked);
            if (!reached) continue;
            banked = reached.seal;
            said.push([floor, t(reached.line.key, reached.line.params as Record<string, string | number>)]);
        }
        expect(said).toEqual([
            [10, 'Seal I banked: 300 Poké waiting at the Post.'],
            [25, 'Seal II banked: 800 Poké waiting at the Post.'],
            [50, 'Seal III banked: 1,500 Poké and a Trial Chest item waiting at the Post.'],
            [75, 'Seal IV banked: 2,500 Poké and a Trial Chest item waiting at the Post.'],
        ]);
    });

    it('a lost checkpoint is no lost seal: the next accepted floor names it', () => {
        expect(seededSealBanked(26, 1)?.seal).toBe(2);
        expect(seededSealBanked(26, 2)).toBeNull();
    });

    it('a reload counts the seals above its floor as told, and not its own floor\'s', () => {
        expect(seededSealBefore(1)).toBe(0);
        expect(seededSealBefore(25)).toBe(1);
        expect(seededSealBefore(26)).toBe(2);
    });
});

describe('what the result screen says of the reward', () => {
    it('says nothing of one on the daily', () => {
        expect(seededRewardView(t, 'daily', RESULT)).toBeNull();
    });

    it('pays out a grant: the seal, the Poké, each chest item and a first badge', () => {
        const view = seededRewardView(
            t,
            'weekly',
            cleared({ seal: 5, vaultPoke: 4000, items: [{ itemId: 'reviver_seed', qty: 2 }, { itemId: 'joy_seed', qty: 1 }], badges: ['trial-master', 'a-later-badge'] }),
        )!;
        expect(view.kind).toBe('paid');
        expect(view.lines.map(line => line.text)).toEqual([
            'Seal V',
            '4,000 Poké, in your vault wallet at the Trade Post',
            'Reviver Seed ×2 from the Trial Chest, in your vault',
            'Joy Seed ×1 from the Trial Chest, in your vault',
            'New badge: Trial Master',
        ]);
        expect(new Set(view.lines.map(line => line.key)).size).toBe(view.lines.length);
        for (const line of view.lines) expect(LIB_ICON_NAMES).toContain(line.icon);
    });

    it('says when the seal paid was reached before the trial started again (doc 87 §12)', () => {
        const short = { ...paid({ seal: 2, vaultPoke: 800, items: [], badges: [] }), floor: 12 };
        expect(texts(short)).toEqual(['Seal II', enText('dungeon.seeded.reward.earlier'), '800 Poké, in your vault wallet at the Trade Post']);
        expect(texts({ ...short, floor: 25 })).toEqual(['Seal II', '800 Poké, in your vault wallet at the Trade Post']);
    });

    it('says an attempt after a paid week counts for the board only, whatever its depth', () => {
        const view = seededRewardView(t, 'weekly', { ...paid(), paidBefore: true })!;
        expect(view.kind).toBe('ranked');
        expect(view.lines.map(line => line.text)).toEqual([enText('dungeon.seeded.reward.ranked')]);
    });

    it('says an attempt that ended before B10F reached no seal, and a seal whose credit was withheld', () => {
        expect(texts(paid({ seal: 0, vaultPoke: 0, items: [], badges: [] }))).toEqual(['No seal: the first one is at B10F.']);
        expect(texts(paid({ seal: 2, vaultPoke: 0, items: [], badges: [] }))).toEqual(['Seal II', enText('dungeon.seeded.reward.withheld')]);
    });

    it('names no figure while the grant is not in: owed, refused, or not yet credited', () => {
        const waiting = [enText('dungeon.seeded.reward.waiting')];
        expect(texts(paid())).toEqual(waiting);
        expect(texts({ ...paid(), recording: { attemptKey: 'k', state: 'pending' } })).toEqual(waiting);
        expect(texts({ ...paid(), recording: { attemptKey: 'k', state: 'refused', code: 'seeded.pace' } })).toEqual(waiting);
    });

    it('says what a practice attempt\'s depth would have paid, by the table', () => {
        const view = seededRewardView(t, 'weekly', { ...RESULT, floor: 50 })!;
        expect(view.kind).toBe('practice');
        expect(view.heading).toBe('A rewarded attempt would have paid');
        expect(view.lines.map(line => line.text)).toEqual([
            'Seal III',
            '1,500 Poké at the Trade Post',
            'Items from the Trial Chest: 1',
            'Badge, the first time: Trial Explorer, Trial Expert',
        ]);
        expect(texts({ ...RESULT, floor: 9 })).toEqual(['No seal: the first one is at B10F.']);
    });
});
