import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { MARKET_CONFIG, type Mission } from '@singularity/pmd-contracts';
import type { PmdMissionDoc } from '../../../../../core/services/database/database.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { RANK_TIERS } from '../../../../../shared/config/rank.config';
import { getStoryQuest, storyQuestToMission } from '../../../../story/config/story-quests';
import type { BatchTurnIn, TurnInPaid } from '../../../services/mission-turn-in/mission-turn-in.service';
import { enInstant } from '../../../../../../testing/en-pack';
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

function paid(mission: Mission, extra: Partial<TurnInPaid> = {}, itemNames: string[] = []): TurnInPaid {
    return {
        kind: 'paid',
        payment: { itemNames, crossed: [], egg: null, recruit: null },
        mission,
        vaultCredited: false,
        bonusItem: null,
        treasure: null,
        quest: null,
        pointsOnly: false,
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
                    ...paid(FIND, { vaultCredited: true }, ['Max Elixir', 'Gold Ribbon']),
                    payment: { itemNames: ['Max Elixir', 'Gold Ribbon'], crossed: [RANK_TIERS[1]], egg: 'bag', recruit: null },
                },
            },
            { doc: docOf(OUTLAW), outcome: paid(OUTLAW) },
        ];
        const summary = turnInSummary(results, instant)!;
        expect(summary.rows[0]).toEqual({
            title: 'story.board.mission-title.find-item {"client":"Pichu","item":"Oran Berry"}',
            lines: [
                'story.turn-in-summary.paid {"money":120,"rp":20}',
                'story.turn-in-summary.items {"items":"Max Elixir, Gold Ribbon"}',
                'story.board.egg.received',
                `story.board.vault-credit {"poke":${Math.floor(120 * MARKET_CONFIG.postCreditRate)}}`,
            ],
            paid: true,
        });
        expect(summary.rows[1].lines).toEqual(['story.turn-in-summary.paid {"money":80,"rp":10}']);
        expect(summary.total).toEqual({ money: 200, rp: 30 });
    });

    it('a rescued Pokémon who joined, or could not for a full roster, is its own line, in English too', () => {
        const rescue: Mission = { ...FIND, id: 'daily-2026-12-17-4', type: 'rescue', target: 'Togepi', reward: { money: 90, rp: 10 } };
        const joined = turnInSummary(
            [{ doc: docOf(rescue), outcome: { ...paid(rescue), payment: { itemNames: [], crossed: [], egg: null, recruit: { species: 'Togepi', joined: true } } } }],
            instant,
        )!;
        expect(joined.rows[0].lines).toEqual([
            'story.turn-in-summary.paid {"money":90,"rp":10}',
            'story.board.recruit.joined {"species":"Togepi"}',
        ]);
        const full = turnInSummary(
            [{ doc: docOf(rescue), outcome: { ...paid(rescue), payment: { itemNames: [], crossed: [], egg: null, recruit: { species: 'Togepi', joined: false } } } }],
            (key, params) => enInstant(key, params),
        )!;
        expect(full.rows[0].lines[1]).toBe(`Togepi wanted to join your team, but your roster is full (${BALANCE.rosterCap} Pokémon).`);
        expect(enInstant('story.board.recruit.joined', { species: 'Togepi' })).toContain('Togepi');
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
        expect(summary.rows.map(row => [row.lines, row.paid])).toEqual([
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

    it('every line it says is in the English pack', () => {
        const summary = turnInSummary(
            [
                { doc: docOf(FIND), outcome: paid(FIND, {}, ['Max Elixir']) },
                { doc: docOf(OUTLAW), outcome: { kind: 'expired' } },
            ],
            enInstant,
        )!;
        for (const text of [...summary.rows.flatMap(row => [row.title, ...row.lines])]) {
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
        return { root: fixture.nativeElement as HTMLElement, close };
    }

    const DATA: TurnInSummaryData = {
        rows: [
            { title: 'Help Pichu', lines: ['120 Poké and 20 rank points', '🎁 Max Elixir'], paid: true },
            { title: 'Defeat Zubat', lines: ['Expired'], paid: false },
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
        const { root } = render({ rows: [{ title: 'Defeat Zubat', lines: ['Expired'], paid: false }], total: { money: 0, rp: 0 } });
        expect(root.querySelector('.total')).toBeNull();
    });
});
