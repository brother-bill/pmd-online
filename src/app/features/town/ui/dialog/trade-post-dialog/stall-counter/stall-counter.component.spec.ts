import { afterEach, describe, expect, it, vi } from 'vitest';
import { RANK_TIER_RP } from '@singularity/pmd-contracts';
import { enText } from '../../../../../../../testing/en-pack';
import {
    emptyVault,
    flush,
    marketStub,
    render,
    tab,
    transStub,
    withdrawalsStub,
} from '../../../../../../../testing/trade-post-harness';

/**
 * The Sell counter (doc 24 §5): the stall's listings and the vault goods it
 * may list, both windowed under one pager (doc 29 §7b), and the price form.
 */
describe('Trade Post: the Sell counter', () => {
    afterEach(() => vi.restoreAllMocks());

    it('explains, on the Sell tab, why there is nothing to list', async () => {
        const fixture = await render(marketStub({ signedIn: true }));
        const element = fixture.nativeElement as HTMLElement;
        tab(element, 'stall').click();
        await flush(fixture);
        expect(tab(element, 'stall').textContent!.trim()).toBe('Your stall');
        expect(element.textContent).toContain(enText('story.market.list.heading'));
        expect(element.textContent).toContain(enText('story.market.empty.listable'));
    });

    // The count is the Post's own rule (stallSlotsForTier in pmd-contracts),
    // which api-time enforces: a client copy once said 1 at Normal and 12 at
    // Guildmaster while the server allowed 3 and capped at 10.
    it.each([
        { rank: 'Normal', rankPoints: 0, slots: 3 },
        { rank: 'Guildmaster', rankPoints: RANK_TIER_RP[RANK_TIER_RP.length - 1], slots: 10 },
    ])('tells a $rank team it has $slots stall slots, as the Post counts them', async ({ rankPoints, slots }) => {
        const fixture = await render(marketStub({ signedIn: true }), false, withdrawalsStub(), rankPoints);
        const element = fixture.nativeElement as HTMLElement;
        tab(element, 'stall').click();
        await flush(fixture);
        const note = element.querySelector('.note[role="note"]');
        expect(note?.textContent?.trim()).toBe(
            transStub.instant('story.market.list.slots', { open: 0, slots }),
        );
    });

    it('the stall price input is labelled and describes its own bounds', async () => {
        const fixture = await render(
            marketStub({
                signedIn: true,
                vault: async () => ({
                    data: {
                        ...emptyVault,
                        items: [
                            {
                                id: 1,
                                itemId: 'reviver_seed',
                                qty: 1,
                                provenance: {
                                    mint: {
                                        source: 'board' as const,
                                        sourceId: 'mission-1',
                                        dayKey: '2026-09-10',
                                        mintedFor: 7,
                                        at: '2026-09-10T00:00:00.000Z',
                                    },
                                    chain: [],
                                },
                                updatedAt: '2026-09-10T00:00:00.000Z',
                            },
                        ],
                    },
                    source: 'server' as const,
                }),
            }),
        );
        const element = fixture.nativeElement as HTMLElement;
        const stallTab = [...element.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
            t => t.textContent?.includes(enText('story.market.tabs.stall')),
        )!;
        stallTab.click();
        fixture.detectChanges();
        await flush(fixture);

        const pick = [...element.querySelectorAll<HTMLButtonElement>('.row button')].find(
            b => b.textContent?.includes(enText('story.market.list.pick')),
        );
        if (!pick) throw new Error(`no pick button in: ${element.textContent}`);
        pick.click();
        fixture.detectChanges();

        const input = element.querySelector<HTMLInputElement>('#post-price')!;
        expect(input).not.toBeNull();
        expect(element.querySelector(`label[for="post-price"]`)).not.toBeNull();
        const hint = element.querySelector(`#${input.getAttribute('aria-describedby')}`)!;
        expect(hint.textContent).toContain('P');
        // The reference price is quoted where the ask is typed
        expect(hint.textContent).toContain('Kecleon Imports asks');
    });

    describe('cursor windowing', () => {
        async function openTab(label: string) {
            // A signed-in player: a guest gets the sign-in state on this tab.
            const fixture = await render(marketStub({ signedIn: true }));
            const element = fixture.nativeElement as HTMLElement;
            [...element.querySelectorAll<HTMLButtonElement>('.tab')]
                .find(tab => tab.textContent!.trim() === enText(label))!
                .click();
            fixture.detectChanges();
            return element;
        }

        it('windows both Stall lists under one shared pager', async () => {
            const element = await openTab('story.market.tabs.stall');
            expect(element.querySelectorAll('.pane')).toHaveLength(2);
            const rails = Array.from(element.querySelectorAll<HTMLElement>('app-pmd-cursor-rail'))
                .filter(rail => rail.style.display !== 'none');
            expect(rails).toHaveLength(1);
            for (const list of element.querySelectorAll('.pane .rows')) {
                expect(list.getAttribute('role')).toBe('list');
                expect(list.getAttribute('data-pmd-arrow-owner')).not.toBeNull();
            }
            // Nothing to trade in this stub, so each list says so INSIDE
            // itself — an empty state outside the window would be a row the
            // measurement then tried to divide by.
            for (const list of element.querySelectorAll('.pane .rows')) {
                expect(list.querySelectorAll('li.empty-row')).toHaveLength(1);
            }
        });
    });
});
