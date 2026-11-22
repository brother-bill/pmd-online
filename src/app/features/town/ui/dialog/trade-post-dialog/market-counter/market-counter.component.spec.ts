import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enText } from '../../../../../../../testing/en-pack';
import { flush, marketStub, render, tab } from '../../../../../../../testing/trade-post-harness';

/**
 * The Market counter (doc 24 §5): a sortable data table with a keyset
 * pager, rendered inside the Post. The accessibility contract asserted here
 * is the table's: announced sort order, a caption, and no rail.
 */
describe('Trade Post: the Market counter', () => {
    let host: HTMLElement;

    afterEach(() => vi.restoreAllMocks());

    beforeEach(async () => {
        const fixture = await render(marketStub());
        host = fixture.nativeElement as HTMLElement;
    });

    it('fetches only the market page on pagination and ignores repeated selection of its tab', async () => {
        const browse = vi.fn().mockResolvedValue({
            data: { items: [], nextCursor: 'next-page', hasMore: true }, source: 'server',
        });
        const vault = vi.fn();
        const imports = vi.fn();
        const parcels = vi.fn();
        const myListings = vi.fn();
        const fixture = await render(marketStub({ browse, vault, imports, parcels, myListings }));
        const element = fixture.nativeElement as HTMLElement;
        tab(element, 'market').click();
        await flush(fixture);
        expect(browse).toHaveBeenCalledTimes(1);
        element.querySelector<HTMLButtonElement>('.pager button:last-of-type')!.click();
        await flush(fixture);
        expect(browse).toHaveBeenCalledTimes(2);
        expect(browse.mock.calls[1][0]).toMatchObject({ cursor: 'next-page' });
        for (const read of [vault, imports, parcels, myListings]) expect(read).not.toHaveBeenCalled();
    });

    it('announces sort state on the sortable headers, not by colour', () => {
        const sortable = [...host.querySelectorAll('th[aria-sort]')];
        expect(sortable.length).toBeGreaterThan(0);
        // Default sort is 'newest': the Listed column is sorted, the rest not
        const states = sortable.map(th => th.getAttribute('aria-sort'));
        expect(states).toContain('ascending');
        expect(states).toContain('none');
        // The sorted header's own label carries the direction glyph, so the
        // state survives without colour or an icon font.
        const sortedHeader = sortable.find(th => th.getAttribute('aria-sort') === 'ascending')!;
        expect(sortedHeader.textContent).toContain('▲');
        // …and its accessible name says it in words.
        const button = sortedHeader.querySelector('button')!;
        expect(button.getAttribute('aria-label')).toContain(
            enText('story.market.sort.ascending'),
        );
    });

    it('gives the market table a caption so the grid is not an unlabelled slab', () => {
        expect(host.querySelector('caption')?.textContent?.trim()).toBe(
            enText('story.market.table.caption'),
        );
    });

    /**
     * The Market is a sortable data TABLE with a keyset pager, and the
     * Parcels desk has rows carrying two controls — doc 29 §7a's grid
     * case. Both keep the frame's body scroll, which is what the bound
     * `[scroll]` is for.
     */
    it('leaves the Market counter scrolling, with no rail', async () => {
        const fixture = await render(marketStub());
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('table.grid')).not.toBeNull();
        expect(element.querySelector('app-pmd-cursor-rail')).toBeNull();
        const frame = element.querySelector('app-pmd-dialog-frame')!;
        expect(frame.classList.contains('scroll-none')).toBe(false);
    });
});
