import { signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ColosseumPlacementStore } from '../../services/colosseum-placement.store';
import { openFormation } from '../../lib/colosseum-formation';
import { frontColumn } from '../../lib/colosseum-sim';
import { ColosseumPlacementComponent } from './colosseum-placement.component';
import { TestBed } from '@angular/core/testing';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { ColosseumHudStore } from '../../services/colosseum-hud.store';
import { driveInputDevice } from '../../../../../testing/input-device-drive';

/**
 * The placement overlay's input (doc 64 v2 §2.1): the menu is a column of the
 * lib's `libGameBtn` buttons in its strong focus scope, and Move fighters
 * hands the arrows to the arena's grid until Escape gives them back. Start
 * seals unpriced. On the Final the menu offers the bet, behind a confirm.
 * The formation logic is `colosseum-formation.spec.ts`; the outcome, the
 * store's spec.
 */

const pit = { w: 18, h: 12 };
const mounted: HTMLElement[] = [];

async function setup(opts: { finalBet?: number; confirm?: boolean; items?: boolean; upright?: boolean } = {}) {
    const upright = signal(opts.upright ?? false);
    await TestBed.configureTestingModule({
        imports: [ColosseumPlacementComponent],
        providers: [
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: TouchDeviceService, useValue: { isPortraitTouch: upright } },
        ],
    }).compileComponents();
    const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockResolvedValue(opts.confirm ?? true);
    const store = TestBed.inject(ColosseumPlacementStore);
    const fixture = TestBed.createComponent(ColosseumPlacementComponent);
    document.body.appendChild(fixture.nativeElement);
    mounted.push(fixture.nativeElement);
    const outcome = store.open(openFormation('red', 3, pit), ['Rattata Lv10', 'Pidgey Lv10', 'Zubat Lv10'], {
        finalBet: opts.finalBet ?? null,
        ...(opts.items ? { items: true } : {}),
    });
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const items = () => [...document.querySelectorAll<HTMLButtonElement>('.placement-menu button')];
    /** A key pressed where the focus is, as a browser sends it. */
    const key = (k: string) => {
        const target = document.activeElement ?? document.body;
        target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
        target.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true }));
    };
    return { store, fixture, el, items, key, outcome, confirm, upright };
}

describe('ColosseumPlacementComponent', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        for (const el of mounted.splice(0)) el.remove();
    });

    it('offers Start, Move, Reset and Back as lib game buttons in the strong focus scope, Start first and focused', async () => {
        const { items, el } = await setup();
        await new Promise(r => setTimeout(r));
        expect(el.querySelector('[data-testid="colosseum-placement"]')?.classList).toContain('lib-game-focus-strong');
        expect(items().every(b => b.classList.contains('lib-game-btn'))).toBe(true);
        expect(document.activeElement).toBe(items()[0]);
        expect(items().map(b => b.textContent?.trim())).toEqual([
            'story.colosseum.place.start',
            'story.colosseum.place.move',
            'story.colosseum.place.reset',
            'story.colosseum.place.back',
        ]);
        expect(el.querySelector('[role="status"]')?.textContent).toContain('story.colosseum.place.tile');
    });

    it('with a seed or an orb in the pouch, offers one at the bell as a toggle that Start seals (doc 64 §4.3 S5)', async () => {
        const { items, el, fixture, outcome } = await setup({ items: true });
        const item = () => items().find(b => b.dataset['testid'] === 'colosseum-place-item')!;
        expect(items().map(b => b.dataset['testid'])).toEqual([
            'colosseum-place-start',
            'colosseum-place-move',
            'colosseum-place-reset',
            'colosseum-place-item',
            'colosseum-place-back',
        ]);
        expect(item().textContent?.trim()).toBe('story.colosseum.items.bellOffer');
        expect(item().getAttribute('aria-pressed')).toBe('false');
        item().click();
        fixture.detectChanges();
        expect(item().getAttribute('aria-pressed')).toBe('true');
        expect(item().textContent?.trim()).toBe('story.colosseum.items.bellDrop');
        expect(el.querySelector('[data-testid="colosseum-placement-item"]')?.textContent).toContain('story.colosseum.items.bellTaken');
        items()[0]!.click();
        await expect(outcome).resolves.toEqual({ tiles: undefined, finalBet: false, useItem: true });
    });

    it('offers no item at the bell with an empty pouch', async () => {
        const { items } = await setup();
        expect(items().some(b => b.dataset['testid'] === 'colosseum-place-item')).toBe(false);
    });

    it('Start resolves the default layout', async () => {
        const { items, outcome } = await setup();
        items()[0]!.click();
        await expect(outcome).resolves.toEqual({ tiles: undefined, finalBet: false });
    });

    it('Move hands the arrows to the grid, Enter moves a fighter, Escape returns to the menu', async () => {
        const { items, key, store, fixture, outcome } = await setup();
        items()[1]!.click();
        fixture.detectChanges();
        expect(store.mode()).toBe('grid');
        const start = store.edit()!.cursor;
        key('Enter');
        key('ArrowLeft');
        key('ArrowLeft');
        key('Enter');
        expect(store.edit()!.tiles[0]).toEqual({ x: frontColumn(pit, 'red') - 2, y: start.y });
        key('Escape');
        fixture.detectChanges();
        expect(store.mode()).toBe('menu');
        store.confirm();
        expect((await outcome)?.tiles?.[0]).toEqual({ x: frontColumn(pit, 'red') - 2, y: start.y });
    });

    it('Start on a moved formation seals it at once: no price, no quote', async () => {
        const { items, store, el, outcome } = await setup();
        store.click(store.edit()!.tiles[0]!);
        store.click({ x: frontColumn(pit, 'red') - 1, y: 0 });
        items()[0]!.click();
        expect((await outcome)?.tiles?.[0]).toEqual({ x: frontColumn(pit, 'red') - 1, y: 0 });
        expect(el.querySelector('[data-testid="colosseum-placement-bet"]')).toBeNull();
    });

    it('offers no bet before the Final', async () => {
        const { items } = await setup();
        expect(items().some(b => b.dataset['testid'] === 'colosseum-place-bet')).toBe(false);
    });

    it('on the Final the bet is a toggle behind a confirm, and Start seals it', async () => {
        const { items, store, fixture, el, outcome, confirm } = await setup({ finalBet: 2700 });
        const bet = () => items().find(b => b.dataset['testid'] === 'colosseum-place-bet')!;
        expect(items().map(b => b.dataset['testid'])).toEqual([
            'colosseum-place-start',
            'colosseum-place-move',
            'colosseum-place-reset',
            'colosseum-place-bet',
            'colosseum-place-back',
        ]);
        expect(bet().getAttribute('aria-pressed')).toBe('false');
        expect(el.querySelector('[data-testid="colosseum-placement-bet"]')?.textContent).toContain('story.colosseum.finalBet.lede');
        bet().click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(store.betTaken()).toBe(true);
        expect(bet().getAttribute('aria-pressed')).toBe('true');
        expect(bet().textContent?.trim()).toBe('story.colosseum.finalBet.drop');
        items()[0]!.click();
        await expect(outcome).resolves.toEqual({ tiles: undefined, finalBet: true });
    });

    it('a declined confirm leaves the bet off, and leaving a taken bet asks nothing', async () => {
        const declined = await setup({ finalBet: 2700, confirm: false });
        declined.items().find(b => b.dataset['testid'] === 'colosseum-place-bet')!.click();
        await declined.fixture.whenStable();
        expect(declined.store.betTaken()).toBe(false);
        declined.store.setBet(true);
        declined.fixture.detectChanges();
        declined.items().find(b => b.dataset['testid'] === 'colosseum-place-bet')!.click();
        expect(declined.store.betTaken()).toBe(false);
        expect(declined.confirm).toHaveBeenCalledTimes(1);
    });

    it('Escape on the menu is Back', async () => {
        const { items, outcome } = await setup();
        items()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await expect(outcome).resolves.toBeNull();
    });

    it('the arrows leave the grid alone while the menu has them', async () => {
        const { key, store } = await setup();
        const before = store.edit();
        key('ArrowLeft');
        key('Enter');
        expect(store.edit()).toBe(before);
    });
    it('the grid keys line follows the device the player last USED, not the pad that is plugged in', async () => {
        const { items, el, fixture } = await setup();
        const drive = driveInputDevice();
        // A controller beside the mouse: connected, idle. The mouse moved last.
        drive.idlePad();
        drive.mouseMove();
        items()[1]!.click();
        fixture.detectChanges();
        const keys = () => el.querySelector('[data-testid="colosseum-placement-keys"]')?.textContent?.trim();
        expect(keys()).toBe('story.colosseum.place.gridKeys');
        drive.padEdge();
        fixture.detectChanges();
        expect(keys()).toBe('story.colosseum.place.gridPad');
        drive.keyDown();
        fixture.detectChanges();
        expect(keys()).toBe('story.colosseum.place.gridKeys');
    });

    describe('on a phone held upright, a sheet under the canvas (doc 64 polish, finding 1)', () => {
        const sheet = () => document.querySelector<HTMLElement>('.pmd-band-sheet-pane [data-testid="colosseum-placement"]');
        const inSheet = (id: string) => sheet()!.querySelector<HTMLElement>(`[data-testid="${id}"]`);

        it('holds the menu, Start focused, and steps behind an open Kit or Log', async () => {
            const { el, items, fixture } = await setup({ upright: true });
            await new Promise(r => setTimeout(r));
            expect(el.querySelector('[data-testid="colosseum-placement"]')).toBeNull();
            expect(sheet()!.contains(items()[0]!)).toBe(true);
            expect(document.activeElement).toBe(items()[0]);
            const hud = TestBed.inject(ColosseumHudStore);
            hud.togglePanel('kit');
            fixture.detectChanges();
            expect(sheet()!.classList).toContain('away');
        });

        it('the grid leaves the stick and the buttons clear, and Back does what B does: the fighter down, then the menu', async () => {
            const { items, store, key, fixture } = await setup({ upright: true });
            items()[1]!.click();
            fixture.detectChanges();
            expect(sheet()!.classList).toContain('short');
            expect(items()).toHaveLength(0);
            const back = () => inSheet('colosseum-place-grid-back')!;
            // The press never takes the focus, so the arrows stay the grid's.
            const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
            back().dispatchEvent(press);
            expect(press.defaultPrevented).toBe(true);
            key('Enter');
            expect(store.edit()!.held).not.toBeNull();
            back().click();
            expect(store.edit()!.held).toBeNull();
            expect(store.mode()).toBe('grid');
            back().click();
            fixture.detectChanges();
            await new Promise(r => setTimeout(r));
            expect(store.mode()).toBe('menu');
            expect(sheet()!.classList).not.toContain('short');
            expect(document.activeElement).toBe(items()[0]);
        });

        it('a finger reads the pad\'s line there, since the stick and A are what it has', async () => {
            const { items, fixture } = await setup({ upright: true });
            const drive = driveInputDevice();
            drive.touch();
            items()[1]!.click();
            fixture.detectChanges();
            expect(inSheet('colosseum-placement-keys')?.textContent?.trim()).toBe('story.colosseum.place.gridPad');
        });

        it('turning the phone moves it, with the focus on Start', async () => {
            const { el, items, fixture, upright } = await setup({ upright: true });
            upright.set(false);
            fixture.detectChanges();
            await new Promise(r => setTimeout(r));
            expect(sheet()).toBeNull();
            expect(el.contains(items()[0]!)).toBe(true);
            expect(document.activeElement).toBe(items()[0]);
        });
    });
});
