import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import type { Withdrawal } from '@singularity/pmd-contracts';
import type { WithdrawalDelivery } from '../../../../services/vault-withdrawal.service';
import { enText } from '../../../../../../../testing/en-pack';
import { emptyVault, flush, marketStub, render, tab, withdrawalsStub } from '../../../../../../../testing/trade-post-harness';

/**
 * The Vault counter (doc 24 §5): the one-way door. A Withdraw hands the
 * claimed withdrawal to the door and says what landed; a refused one says
 * what the Post said.
 */
describe('Trade Post: the Vault counter', () => {
    afterEach(() => vi.restoreAllMocks());

    describe('a refused write says what the Post said', () => {
        async function withdrawWallet(refusal: unknown) {
            const withdrawPoke = vi.fn().mockResolvedValue(null);
            const fixture = await render(
                marketStub({
                    signedIn: true,
                    vault: async () => ({ data: { ...emptyVault, wallet: 250 }, source: 'server' }),
                    withdrawPoke,
                    refusal: signal(refusal),
                }),
                true,
            );
            const element = fixture.nativeElement as HTMLElement;
            tab(element, 'vault').click();
            await flush(fixture);
            element.querySelector<HTMLButtonElement>('.pane .rows button')!.click();
            await flush(fixture);
            expect(withdrawPoke).toHaveBeenCalledWith(250);
            return element.querySelector('.notice')!.textContent!.trim();
        }

        it('quotes the refusal code’s own line', async () => {
            const notice = await withdrawWallet({
                status: 400,
                code: 'insufficient-wallet',
                raw: 'insufficient-wallet',
            });
            expect(notice).toBe(enText('story.market.refusal.insufficient-wallet'));
        });

        it('keeps the counter’s own line when nothing came back to quote', async () => {
            expect(await withdrawWallet(null)).toBe(enText('story.market.withdraw.fail'));
        });
    });

    describe('withdrawal phase two (doc 24 §3.5)', () => {
        const claimedPoke: Withdrawal = {
            id: 88,
            kind: 'poke',
            payload: { kind: 'poke', poke: 250 },
            status: 'claimed',
            claimedAt: '2026-09-23T00:00:00.000Z',
            ackedAt: null,
        };

        async function withdrawWallet(withdrawals: ReturnType<typeof withdrawalsStub>) {
            const fixture = await render(
                marketStub({
                    signedIn: true,
                    vault: async () => ({ data: { ...emptyVault, wallet: 250 }, source: 'server' }),
                    withdrawPoke: async () => claimedPoke,
                }),
                true,
                withdrawals,
            );
            const element = fixture.nativeElement as HTMLElement;
            tab(element, 'vault').click();
            await flush(fixture);
            element.querySelector<HTMLButtonElement>('.pane .rows button')!.click();
            await flush(fixture);
            return element.querySelector('.notice')!.textContent!.trim();
        }

        const landed = (ack: WithdrawalDelivery['ack']) =>
            vi.fn(
                async (withdrawal: Withdrawal): Promise<WithdrawalDelivery> => ({
                    withdrawal,
                    outcome: { applied: true, kind: 'poke', amount: 250, bankMoney: 250 },
                    ack,
                }),
            );

        it('hands the claimed withdrawal to the door and says it landed', async () => {
            const deliver = landed({ acked: true });
            const notice = await withdrawWallet(withdrawalsStub({ deliver }));
            expect(deliver).toHaveBeenCalledWith(claimedPoke);
            expect(notice).toBe(
                enText('story.market.withdraw.ok.poke').replace('{{amount}}', '250'),
            );
        });

        it('says a coded ack refusal AFTER the goods landed, never instead of it', async () => {
            const deliver = landed({
                acked: false,
                refusal: { status: 404, code: 'withdrawal-gone', raw: 'withdrawal-gone' },
            });
            const notice = await withdrawWallet(withdrawalsStub({ deliver }));
            expect(notice).toBe(
                `${enText('story.market.withdraw.ok.poke').replace('{{amount}}', '250')} ${enText(
                    'story.market.refusal.withdrawal-gone',
                )}`,
            );
        });

        it('keeps quiet about an ack that simply never came back — recovery finishes it', async () => {
            const deliver = landed({ acked: false, refusal: null });
            const notice = await withdrawWallet(withdrawalsStub({ deliver }));
            expect(notice).toBe(
                enText('story.market.withdraw.ok.poke').replace('{{amount}}', '250'),
            );
        });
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

        it('folds the wallet into the vault list instead of railing it alone', async () => {
            const element = await openTab('story.market.tabs.vault');
            expect(element.querySelectorAll('.pane')).toHaveLength(1);
            expect(element.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);
        });
    });
});
