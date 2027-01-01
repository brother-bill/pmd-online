import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { MARKET_CONFIG, type Mission } from '@singularity/pmd-contracts';
import type { PmdMissionDoc } from '../../../../../core/services/database/database.service';
import { RANK_TIERS } from '../../../../../shared/config/rank.config';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { getStoryQuest, storyQuestToMission } from '../../../../story/config/story-quests';
import type { BatchTurnIn, TurnInPaid } from '../../../services/mission-turn-in/mission-turn-in.service';
import { enInstant } from '../../../../../../testing/en-pack';
import { esInstant } from '../../../../../../testing/es-pack';
import { turnInSummary, type TurnInSummaryData } from './turn-in-summary';
import { TurnInSummaryDialogComponent } from './turn-in-summary-dialog.component';

/** Key and params, so a line can be read back without the packs. */
function instant(key: string, params?: Record<string, unknown>): string {
    return params ? `${key} ${JSON.stringify(params)}` : key;
}

const FIND: Mission = {
    id: 'daily-2026-12-17-1',
    kind: 'daily',
    type: 'find-item',
    dungeonId: 'tiny-woods',
    targetFloor: 3,
    client: 'Pichu',
    target: 'oran_berry',
    difficulty: 1,
    reward: { money: 120, rp: 20, item: 'max_elixir' },
};

const OUTLAW: Mission = { ...FIND, id: 'daily-2026-12-17-2', type: 'defeat-outlaw', target: 'Zubat', reward: { money: 80, rp: 10 } };

function docOf(mission: Mission): PmdMissionDoc {
    return {
        id: mission.id,
        boardDate: '2026-12-17',
        missionJson: mission as unknown as Record<string, unknown>,
        status: 'completed',
        progress: {},
        acceptedAt: '2026-12-17T08:00:00.000Z',
    };
}

/** The payout's answer for `itemIds`, named in English. */
function paymentOf(itemIds: string[]): TurnInPaid['payment'] {
    return { itemIds, itemNames: itemIds.map(id => itemNameText(id, enInstant)), crossed: [], egg: null };
}

function paid(mission: Mission, extra: Partial<TurnInPaid> = {}, itemIds: string[] = []): TurnInPaid {
    return {
        kind: 'paid',
        payment: paymentOf(itemIds),
        mission,
        vaultCredited: false,
        bonusItem: null,
        treasure: null,
        dust: null,
        quest: null,
        recruit: null,
        pointsOnly: false,
        rewardLeft: false,
        rpWithheld: false,
        ...extra,
    };
}

describe('turnInSummary (doc 82 §8)', () => {
    it('a paid job: its title, its money and rank points, its items, the Egg and the vault credit; and the total', () => {
        const results: BatchTurnIn[] = [
            {
                doc: docOf(FIND),
                outcome: {
                    ...paid(FIND, { vaultCredited: true }),
                    payment: { ...paymentOf(['max_elixir', 'joy_seed']), crossed: [RANK_TIERS[1]], egg: 'bag' },
                },
            },
            { doc: docOf(OUTLAW), outcome: paid(OUTLAW) },
        ];
        const summary = turnInSummary(results, instant)!;
        expect(summary.rows[0]).toEqual({
            title: 'story.board.mission-title.find-item {"client":"Pichu","item":"Oran Berry"}',
            lines: [
                { text: 'story.turn-in-summary.paid {"money":120,"rp":20}' },
                { text: 'story.turn-in-summary.items {"items":"Max Elixir, Joy Seed"}', itemIds: ['max_elixir', 'joy_seed'] },
                { text: 'story.board.egg.received' },
                { text: `story.board.vault-credit {"poke":${Math.floor(120 * MARKET_CONFIG.postCreditRate)}}` },
            ],
            paid: true,
        });
        expect(summary.rows[1].lines).toEqual([{ text: 'story.turn-in-summary.paid {"money":80,"rp":10}' }]);
        expect(summary.total).toEqual({ money: 200, rp: 30 });
    });

    it("says what the server says the vault was paid, or why it was not (doc 100 §6)", () => {
        const hard: Mission = { ...FIND, difficulty: MARKET_CONFIG.postCreditItemDifficulty as Mission['difficulty'] };
        const line = (mission: Mission, extra: Partial<TurnInPaid>) =>
            turnInSummary([{ doc: docOf(mission), outcome: paid(mission, extra) }], instant)!.rows[0].lines.slice(1);

        expect(line(FIND, { vaultCredited: true, postCredit: { paid: 77, reason: null } })).toEqual([
            { text: 'story.board.vault-credit {"poke":77}' },
        ]);
        expect(line(hard, { vaultCredited: true, postCredit: { paid: 77, reason: null } })).toEqual([
            { text: 'story.board.vault-credit-item {"poke":77}' },
        ]);
        expect(line(FIND, { postCredit: { paid: 0, reason: 'daily-cap' } })).toEqual([
            { text: 'story.board.no-credit.daily-cap' },
        ]);
        expect(line(FIND, { postCredit: { paid: 0, reason: 'some-later-reason' } })).toEqual([]);
    });

    it('says nothing of a rescued Pokémon who will ask to join: it asks after the summary (board-recruit.ts)', () => {
        const rescue: Mission = { ...FIND, id: 'daily-2026-12-17-4', type: 'rescue', target: 'Togepi', reward: { money: 90, rp: 10 } };
        const recruit = { missionId: rescue.id, species: 'Togepi', level: 7 };
        const summary = turnInSummary([{ doc: docOf(rescue), outcome: paid(rescue, { recruit }) }], instant)!;
        expect(summary.rows[0].lines).toEqual([{ text: 'story.turn-in-summary.paid {"money":90,"rp":10}' }]);
    });

    it('a story quest is named by its own title', () => {
        const quest = getStoryQuest('whismur-lost-sibling')!;
        const mission = storyQuestToMission(quest);
        const summary = turnInSummary([{ doc: docOf(mission), outcome: paid(mission, { quest }) }], instant)!;
        expect(summary.rows[0].title).toBe(`story.board.quest-title {"title":"${quest.titleKey}"}`);
    });

    it('an expired job, an unreadable Egg and a failed turn-in each say why, pay nothing and add nothing to the total', () => {
        const summary = turnInSummary(
            [
                { doc: docOf(FIND), outcome: { kind: 'expired' } },
                { doc: docOf(OUTLAW), outcome: { kind: 'egg-unreadable' } },
                { doc: docOf({ ...OUTLAW, id: 'daily-2026-12-17-3' }), outcome: { kind: 'failed' } },
            ],
            instant,
        )!;
        expect(summary.rows.map(row => [row.lines.map(line => line.text), row.paid])).toEqual([
            [['story.turn-in-summary.expired'], false],
            [['story.turn-in-summary.egg-unreadable'], false],
            [['story.turn-in-summary.failed'], false],
        ]);
        expect(summary.total).toEqual({ money: 0, rp: 0 });
    });

    it('nothing to tell is no summary: no job, or only jobs another board already took', () => {
        expect(turnInSummary([], instant)).toBeNull();
        expect(turnInSummary([{ doc: docOf(FIND), outcome: { kind: 'already-turned-in' } }], instant)).toBeNull();
    });

    it('names the job in Spanish for a Spanish player', () => {
        const summary = turnInSummary([{ doc: docOf(FIND), outcome: paid(FIND) }], esInstant)!;
        expect(summary.rows[0].title).toBe('Pichu: «¡Encuentra mi Baya Aranja!»');
    });

    it('every line it says is in the English pack', () => {
        const summary = turnInSummary(
            [
                { doc: docOf(FIND), outcome: paid(FIND, {}, ['max_elixir']) },
                { doc: docOf(OUTLAW), outcome: { kind: 'expired' } },
            ],
            enInstant,
        )!;
        for (const text of [...summary.rows.flatMap(row => [row.title, ...row.lines.map(line => line.text)])]) {
            expect(text).not.toMatch(/story\./);
        }
    });
});

describe('TurnInSummaryDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    function render(data: TurnInSummaryData) {
        const close = vi.fn();
        TestBed.configureTestingModule({
            imports: [TurnInSummaryDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close } },
                { provide: DIALOG_DATA, useValue: data },
                { provide: TranslationService, useValue: { instant } },
            ],
        });
        const fixture = TestBed.createComponent(TurnInSummaryDialogComponent);
        fixture.detectChanges();
        return { root: fixture.nativeElement as HTMLElement, close, fixture };
    }

    const DATA: TurnInSummaryData = {
        rows: [
            { title: 'Help Pichu', lines: [{ text: '120 Poké and 20 rank points' }, { text: '🎁 Max Elixir', itemIds: ['max_elixir'] }], paid: true },
            { title: 'Defeat Zubat', lines: [{ text: 'Expired' }], paid: false },
        ],
        total: { money: 120, rp: 20 },
    };

    it('lists a row a job under the heading, then the total', () => {
        const { root } = render(DATA);
        const heading = root.querySelector('h2')!;
        expect(heading.textContent?.trim()).toBe('story.turn-in-summary.title');
        const list = root.querySelector('ul')!;
        expect(list.getAttribute('aria-labelledby')).toBe(heading.id);
        const rows = [...list.querySelectorAll('li')];
        expect(rows.map(row => [...row.querySelectorAll('span')].map(span => span.textContent?.trim()))).toEqual([
            ['Help Pichu', '120 Poké and 20 rank points', '🎁 Max Elixir'],
            ['Defeat Zubat', 'Expired'],
        ]);
        expect(rows[1].classList).toContain('unpaid');
        expect(root.querySelector('.total')?.textContent?.trim()).toBe('story.turn-in-summary.total {"money":120,"rp":20}');
    });

    it('draws each paid item beside its line, decoratively, and drops a picture that will not load', () => {
        const { root, fixture } = render(DATA);
        const lines = root.querySelectorAll('.job-line');
        expect(lines[0].querySelector('app-item-icon')).toBeNull();
        const icon = lines[1].querySelector('app-item-icon img')!;
        expect(icon.getAttribute('alt')).toBe('');
        icon.dispatchEvent(new Event('error'));
        fixture.detectChanges();
        expect(lines[1].querySelector('app-item-icon img')).toBeNull();
        expect(lines[1].querySelector<HTMLElement>('app-item-icon')!.style.display).toBe('contents');
        expect(lines[1].textContent).toContain('Max Elixir');
    });

    it('opens with focus parked on the heading (no ring), and Continue closes it', () => {
        const { root, close } = render(DATA);
        const heading = root.querySelector('h2')!;
        expect(heading.hasAttribute('cdkFocusInitial')).toBe(true);
        expect(heading.hasAttribute('data-lib-focus-target')).toBe(true);
        expect(heading.getAttribute('tabindex')).toBe('-1');
        const button = root.querySelector<HTMLButtonElement>('button[libGameBtn]:not([data-pmd-frame-close])')!;
        expect(button.textContent?.trim()).toBe('story.turn-in-summary.continue');
        button.click();
        expect(close).toHaveBeenCalledOnce();
    });

    it('says no total when nothing was paid', () => {
        const { root } = render({ rows: [{ title: 'Defeat Zubat', lines: [{ text: 'Expired' }], paid: false }], total: { money: 0, rp: 0 } });
        expect(root.querySelector('.total')).toBeNull();
    });
});
