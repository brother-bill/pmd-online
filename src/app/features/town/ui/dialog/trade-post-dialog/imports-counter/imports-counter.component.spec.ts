import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE, MARKET } from '../../../../../../shared/config/balance.config';
import { enText } from '../../../../../../../testing/en-pack';
import { flush, marketStub, render, transStub } from '../../../../../../../testing/trade-post-harness';

/**
 * Kecleon Imports (doc 24 §7): the day's stock and the buy-back list, both
 * windowed (doc 29 §7b), and a failed read that never empties a stock the
 * server really served.
 */
describe('Trade Post: the Imports counter', () => {
    afterEach(() => vi.restoreAllMocks());

    it('the Imports counter carries the Kecleon brothers’ standing line', async () => {
        const fixture = await render(marketStub({ signedIn: true }));
        const element = fixture.nativeElement as HTMLElement;
        const importsTab = [...element.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
            t => t.textContent?.includes(enText('story.market.tabs.imports')),
        )!;
        importsTab.click();
        fixture.detectChanges();
        await flush(fixture);
        expect(element.textContent).toContain(enText('story.square.post.kecleon.1'));
        expect(element.textContent).toContain(enText('story.square.post.kecleon.2'));
    });

    describe('cursor windowing', () => {
        it.each(['keyboard', 'rail'])(
            'keeps imports on the partial last page through a failed poll (%s)',
            async navigation => {
                const rows = Array.from({ length: BALANCE.cursorListWindow * 2 + 1 }, (_, i) => ({
                    itemId: `import-${i}`,
                    price: 100,
                    buyback: 50,
                    qtyLeft: 1,
                }));
                const imports = vi.fn().mockResolvedValue({
                    data: { dayKey: '2026-09-17', serverTime: '', rows },
                    source: 'server',
                });
                const interval = vi.spyOn(globalThis, 'setInterval');
                const fixture = await render(marketStub({ signedIn: true, imports }));
                const element = fixture.nativeElement as HTMLElement;
                [...element.querySelectorAll<HTMLButtonElement>('.tab')]
                    .find(tab => tab.textContent!.trim() === enText('story.market.tabs.imports'))!
                    .click();
                await flush(fixture);
                const list = element.querySelector<HTMLElement>('.pane .rows')!;
                const next = element.querySelector<HTMLButtonElement>(
                    '.frame-foot .chev:last-of-type',
                )!;
                const positions = () =>
                    [...list.querySelectorAll('[aria-posinset]')].map(row =>
                        Number(row.getAttribute('aria-posinset')),
                    );
                const page = () =>
                    element.querySelector('.frame-foot .counter')!.textContent!.trim();

                for (let index = 1; index <= 2; index++) {
                    if (navigation === 'keyboard') {
                        list.querySelector<HTMLButtonElement>('[tabindex="0"]')!.focus();
                        document.activeElement!.dispatchEvent(
                            new KeyboardEvent('keydown', {
                                key: 'PageDown', bubbles: true, cancelable: true,
                            }),
                        );
                    } else {
                        next.focus();
                        next.click();
                    }
                    await flush(fixture);
                    expect(page()).toBe(
                        transStub.instant('list_nav.page', { page: index + 1, pages: 3 }),
                    );
                    expect(list.querySelector('.empty-row')).toBeNull();
                }
                expect(next.disabled).toBe(true);
                expect(positions().at(-1)).toBe(rows.length);
                expect(imports).toHaveBeenCalledTimes(1);
                const lastWindow = positions();
                const lastPage = page();

                // MarketService.imports returns local + empty rows on a failed
                // read. The periodic refresh used to replace the list with it.
                imports.mockResolvedValue({
                    data: { dayKey: '', serverTime: '', rows: [] }, source: 'local',
                });
                const poll = interval.mock.calls.find(
                    ([, delay]) => delay === MARKET.pollIntervalMs,
                )![0];
                expect(typeof poll).toBe('function');
                (poll as () => void)();
                await flush(fixture);
                expect(imports).toHaveBeenCalledTimes(2);
                expect(positions()).toEqual(lastWindow);
                expect(page()).toBe(lastPage);
                expect(list.textContent).not.toContain(enText('story.square.post.kecleon.2'));
                expect(element.textContent).toContain(enText('story.square.post.delayed'));

                // An authoritative empty stock still clears the list.
                imports.mockResolvedValue({
                    data: { dayKey: '2026-09-17', serverTime: '', rows: [] }, source: 'server',
                });
                (poll as () => void)();
                await flush(fixture);
                expect(list.textContent).toContain(enText('story.square.post.kecleon.2'));
            },
        );
    });
});
