import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { PIT_NAME } from '../../../../../shared/config/pit-config';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { registerByDate } from '../../../../../shared/lib/registry/register-by-date';
import { enInstant, enText } from '../../../../../../testing/en-pack';
import { registerListWorld } from '../../../../../../testing/register-list-services';
import { useRecruitReceipts } from '../../../../../../testing/recruit-receipts-switch';
import { RecruitRegisterPaneComponent } from './recruit-register-pane.component';

/**
 * The list of who can be registered (doc 28 §3.1.17), in both its places,
 * over the real services. jsdom has no layout, so the measured list shows its
 * fallback window; what it looks like is the pictures' to show.
 */
useRecruitReceipts(true);

async function setup({ inDialog = false, ids = ['a', 'b', 'c'], online = true, signedIn = true, places = 8, before = () => undefined as void, more = async (_page: ReturnType<ReturnType<typeof registerListWorld>['page']>) => undefined as void } = {}) {
    const world = registerListWorld();
    world.register.state.places = places;
    if (!signedIn) world.account.id = null;
    const s = world.page([
        { provide: ONLINE_FEATURES, useValue: online },
        { provide: TranslationService, useValue: { instant: enInstant } },
        { provide: PortraitLoaderService, useValue: { getManifest: async () => null, preloadTraits: async () => undefined, buildImageUrl: () => '' } },
    ]);
    if (signedIn) await s.joins(...ids);
    await more(s);
    before();
    if (inDialog) await s.open.refresh();
    const fixture = TestBed.createComponent(RecruitRegisterPaneComponent);
    fixture.componentRef.setInput('inDialog', inDialog);
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    const host = fixture.nativeElement as HTMLElement;
    const text = (selector: string) => host.querySelector(selector)?.textContent?.trim() ?? null;
    await fixture.whenStable();
    if (online && signedIn) await vi.waitFor(() => { fixture.detectChanges(); expect(s.open.state()).not.toBe('reading'); });
    fixture.detectChanges();
    return {
        ...world, ...s, fixture, host, text, closed,
        rows: () => [...host.querySelectorAll<HTMLButtonElement>('button.pick')],
        press: async (button: HTMLButtonElement) => { button.click(); await fixture.whenStable(); fixture.detectChanges(); },
        button: (label: string) => [...host.querySelectorAll<HTMLButtonElement>('.actions button')].find(b => b.textContent!.trim() === label)!,
    };
}

describe('the list of who can be registered', () => {
    it('ticks rows and counts them, in the words the player reads', async () => {
        const s = await setup();
        expect(s.text('.tally')).toBe('Register 0 of 3. 8 places left today.');
        await s.press(s.rows()[0]);
        await s.press(s.rows()[2]);
        expect(s.text('.tally')).toBe('Register 2 of 3. 8 places left today.');
        expect(s.rows().map(row => row.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'true']);
        // The tick is drawn too, never colour alone.
        expect(s.rows().map(row => row.querySelector('.tick')!.textContent)).toEqual(['✓', '', '✓']);
        await s.press(s.rows()[0]);
        expect(s.text('.tally')).toBe('Register 1 of 3. 8 places left today.');
    });

    it('a row says who, what level, where and until when, all of it in its name', async () => {
        const s = await setup({ ids: ['a'] });
        const [row] = s.rows();
        const until = registerByDate([...s.register.issued.values()][0].registerBy, 'en');
        expect(row.querySelector('.name')!.textContent).toContain('Whismur');
        expect(row.querySelector('.level')!.textContent).toBe('Lv 4');
        expect(row.querySelector('.place')!.textContent).toBe('Tiny Woods B2F');
        expect(row.querySelector('.until')!.textContent).toBe(until);
        expect(row.getAttribute('aria-label')).toMatch(/^Whismur, (fe)?male · Lv 4 · Tiny Woods B2F · Can be registered until /);
        expect(s.text('.info')).toBe(row.getAttribute('aria-label'));
    });

    it('registers the ticked ones, says who, and keeps the others', async () => {
        const s = await setup();
        await s.press(s.rows()[1]);
        await s.press(s.button('Register'));
        await vi.waitFor(() => { s.fixture.detectChanges(); expect(s.text('.notice')).toBe('Whismur is registered.'); });
        expect(s.rows()).toHaveLength(2);
        expect(s.text('.tally')).toBe('Register 0 of 2. 7 places left today.');
    });

    it('offers no more than today has places for, and says so', async () => {
        const s = await setup({ places: 1 });
        expect(s.text('.tally')).toBe('Register 0 of 3. 1 place left today.');
        await s.press(s.rows()[0]);
        await s.press(s.rows()[1]);
        expect(s.rows().map(row => row.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
        expect(s.text('.notice')).toBe(enText('story.register.list.full'));
    });

    it('ticks no more bosses than have a place, and a shiny one or a wild one all the same', async () => {
        const s = await setup({ ids: ['a'], more: page => page.bosses({ id: 'one' }, { id: 'two' }, { id: 'three' }, { id: 'bright', shiny: true }) });
        const [bright, three, two, one, wild] = s.rows();
        for (const row of [three, two, one]) await s.press(row);
        expect(s.text('.notice')).toBe(enText('story.register.list.no-boss-places'));
        await s.press(bright);
        await s.press(wild);
        expect(s.rows().map(row => row.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true', 'false', 'true']);
        expect(three.getAttribute('aria-label')).toMatch(/^Zapdos, boss · Lv 30 · Mt\. Thunder B\d+F · /);
        expect(bright.getAttribute('aria-label')).toMatch(/^Zapdos, shiny, boss · /);
    });

    it('names the Pit and its floor for a prize, and says a held one has to be claimed first', async () => {
        const cap = BALANCE.rosterCap;
        const balance = BALANCE as { rosterCap: number };
        try {
            balance.rosterCap = 1;
            const s = await setup({ ids: [], more: page => page.prize('prize', 100) });
            const [row] = s.rows();
            expect(row.querySelector('.name')!.textContent).toContain('Rayquaza');
            expect(row.querySelector('.place')!.textContent).toBe(`${PIT_NAME} B100F`);
            expect(row.querySelector('.until')!.textContent).toBe(enText('story.register.list.row.held_short'));
            await s.press(row);
            expect(s.text('.notice')).toBe(enText('story.register.list.row.held'));
            expect(row.getAttribute('aria-pressed')).toBe('false');
        } finally {
            balance.rosterCap = cap;
        }
    });

    it('with nobody ticked the button stays in reach and says what to do', async () => {
        const s = await setup();
        expect(s.button('Register').getAttribute('aria-disabled')).toBe('true');
        await s.press(s.button('Register'));
        expect(s.text('.notice')).toBe(enText('story.register.list.choose'));
        expect(s.register.asked('register')).toEqual([]);
    });

    it('a lost connection keeps the choice, and the row says so', async () => {
        const s = await setup({ ids: ['a'] });
        await s.press(s.rows()[0]);
        s.register.state.online = false;
        await s.press(s.button('Register'));
        await vi.waitFor(() => { s.fixture.detectChanges(); expect(s.text('.notice')).toBe(enText('story.register.list.outcome.waiting')); });
        expect(s.rows()[0].querySelector('.until')!.textContent).toBe('Chosen');
        expect(s.rows()[0].getAttribute('aria-disabled')).toBe('true');
    });

    it('the desk shows one this save does not have, and why; the window after a run leaves it out', async () => {
        for (const inDialog of [false, true]) {
            const s = await setup({ inDialog, ids: ['a', 'b'] });
            await s.save.releaseFromRoster(['a']);
            await s.open.refresh();
            s.fixture.detectChanges();
            expect(s.rows()).toHaveLength(inDialog ? 1 : 2);
            if (inDialog) continue;
            await s.press(s.rows()[1]);
            expect(s.text('.notice')).toBe('This Pokémon is not in this save.');
            expect(s.rows()[1].getAttribute('aria-pressed')).toBe('false');
            expect(s.text('.tally')).toBe('Register 0 of 1. 8 places left today.');
        }
    });

    it('only the window has a way out of its own: Later, then Done', async () => {
        expect((await setup()).button('Later')).toBeUndefined();
        const s = await setup({ inDialog: true });
        await s.press(s.button('Later'));
        expect(s.closed).toHaveBeenCalledOnce();
        await s.press(s.rows()[0]);
        await s.press(s.button('Register'));
        await vi.waitFor(() => { s.fixture.detectChanges(); expect(s.button('Done')).toBeDefined(); });
    });

    it('says why there is no list: no account, no answer, nobody', async () => {
        expect((await setup({ signedIn: false })).text('.note')).toBe(enText('story.register.guest'));
        expect((await setup({ ids: [] })).text('.row.empty')).toBe(enText('story.register.list.empty'));
        const s = await setup({ ids: [] });
        s.register.state.online = false;
        await s.open.refresh();
        s.fixture.detectChanges();
        expect(s.text('.note')).toBe(enText('story.register.list.unheard'));
        s.register.state.online = true;
        await s.press(s.button('Try again'));
        await vi.waitFor(() => { s.fixture.detectChanges(); expect(s.text('.row.empty')).not.toBeNull(); });
    });
});
