import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PmdDialogLists, type PmdDialogList } from '../../cursor-list/pmd-dialog-lists';
import { FootPager } from './foot-pager';

/**
 * Where a dialog's page rail stands (owner, 2026-12-22), over boxes given a
 * size by hand: jsdom lays nothing out. The body holds a list's column with
 * the rail under the list; the footer holds one line of the dialog's own.
 */
const RAIL_PX = 20;

function build() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [PmdDialogLists] });
    const lists = TestBed.inject(PmdDialogLists);
    const root = document.createElement('div');
    root.innerHTML = `
        <div class="body"><section class="column"><ul></ul><div class="rail"><button>next</button></div><p class="after"></p></section></div>
        <div class="foot"><p class="own">words</p></div>`;
    document.body.append(root);
    const find = (selector: string) => root.querySelector<HTMLElement>(selector)!;
    const rail = find('.rail');
    const foot = find('.foot');
    const column = find('.column');
    const layout = { cap: '100px', own: 30, columnShown: true };
    Object.defineProperty(rail, 'offsetHeight', { get: () => RAIL_PX });
    Object.defineProperty(foot, 'scrollHeight', { configurable: true, get: () => (find('.own') ? layout.own : 0) + (foot.contains(rail) ? RAIL_PX : 0) });
    column.getClientRects = () => (layout.columnShown ? [new DOMRect(0, 0, 10, 10)] : []) as unknown as DOMRectList;
    const open = signal(true);
    const shown = signal(true);
    const pager = new FootPager(foot, lists, open);
    const unregister = lists.registerRail({ element: rail, shown });
    const place = () => {
        foot.style.maxHeight = layout.cap;
        pager.place();
    };
    return { lists, root, rail, foot, column, layout, open, shown, pager, unregister, place, find };
}

describe('FootPager', () => {
    let view: ReturnType<typeof build>;
    beforeEach(() => (view = build()));
    afterEach(() => {
        view.pager.destroy();
        view.root.remove();
    });
    const inFoot = () => view.foot.contains(view.rail);

    it('stands the one rail above the footer’s own row, the same element, focus kept', () => {
        view.find('button').focus();
        view.place();
        expect(view.foot.firstElementChild).toBe(view.rail);
        expect(view.root.querySelectorAll('.rail')).toHaveLength(1);
        expect(document.activeElement).toBe(view.find('button'));
        expect(view.lists.footPager()).toBe(true);
        // Asked again, nothing moves.
        view.place();
        expect(view.foot.firstElementChild).toBe(view.rail);
    });

    it('leaves it under its list when the footer has no room for both, and puts it back there', () => {
        view.layout.own = 85;
        view.place();
        expect(inFoot()).toBe(false);
        view.layout.own = 80;
        view.place();
        expect(inFoot()).toBe(true);
        view.layout.own = 81;
        view.place();
        expect(view.rail.nextElementSibling).toBe(view.find('.after'));
        expect(view.rail.previousElementSibling!.tagName).toBe('UL');
        expect(view.lists.footPager()).toBe(false);
    });

    it.each<[string, () => void]>([
        ['a footer that comes and goes, or is a scroll away', () => view.open.set(false)],
        ['a rail with one page', () => view.shown.set(false)],
        ['a list whose column is hidden', () => (view.layout.columnShown = false)],
        ['a dialog with no footer', () => view.find('.own').remove()],
        ['two rails', () => void view.lists.registerRail({ element: document.createElement('div'), shown: signal(true) })],
        ['two lists, which share the frame’s own pager', () => {
            view.lists.register({} as PmdDialogList);
            view.lists.register({} as PmdDialogList);
        }],
    ])('stays home for %s', (_what, arrange) => {
        view.place();
        expect(inFoot()).toBe(true);
        arrange();
        view.place();
        expect(inFoot()).toBe(false);
        expect(view.column.contains(view.rail)).toBe(true);
    });

    it('once in, what the two really take is what counts: they share a row', () => {
        view.place();
        Object.defineProperty(view.foot, 'scrollHeight', { configurable: true, get: () => 30 });
        view.layout.cap = '40px';
        view.place();
        expect(inFoot()).toBe(true);
    });

    it('has all the room there is where the footer has no cap (a phone’s filled screen)', () => {
        view.layout.cap = 'none';
        view.layout.own = 5000;
        view.place();
        expect(inFoot()).toBe(true);
    });

    it('takes a rail out of the footer when its list goes', () => {
        view.place();
        view.column.remove();
        view.unregister();
        view.place();
        expect(view.root.querySelector('.rail')).toBeNull();
        expect(view.lists.footPager()).toBe(false);
    });

    it('leaves a rail the dialog projected into its footer alone', () => {
        view.find('.own').append(view.rail);
        view.open.set(false);
        view.place();
        expect(view.rail.parentElement).toBe(view.find('.own'));
        expect(view.lists.footPager()).toBe(true);
    });
});
