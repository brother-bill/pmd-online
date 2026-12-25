import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { HomeTerrainService } from '../../../services/home-terrain.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { usePacks } from '../../../../../shared/config/pack-assets';
import { CAMPS, CAMP_IDS } from '../../../../../shared/config/terrain-registry';
import { campYardLimit } from '../../../../../shared/config/home/yard-plots.config';
import { FRIEND_AREA_SLUGS } from '../../../../../shared/lib/camp-housing/camps.config';
import type { BaseTerrainId } from '../../../../../shared/config/terrain-registry';
import type { PlacedItem, RoomLayout } from '../../../../../shared/lib/home-layout/placement';
import EN from '../../../../../../../public/i18n/en.json';
import ES from '../../../../../../../public/i18n/es.json';
import JA from '../../../../../../../public/i18n/ja.json';
import { TerrainPickerDialogComponent } from './terrain-picker-dialog.component';

/** A key resolved against a real pack, or the key itself when it is missing. */
function translated(locale: object, key: string): string {
    let node: unknown = locale;
    for (const part of key.split('.')) {
        if (node === null || typeof node !== 'object') return key;
        node = Reflect.get(node, part);
    }
    return typeof node === 'string' ? node : key;
}

interface Options {
    price?: number;
    moved?: boolean;
    welcome?: 'first' | 'again';
    canPay?: boolean;
    locale?: object;
    current?: BaseTerrainId;
    choose?: (id: string) => Promise<unknown>;
    /** The saved yard `savedYard()` answers; a bare 15×15 by default. */
    yard?: Pick<RoomLayout, 'w' | 'h' | 'placed'>;
}

function configure({
    price = 0,
    moved,
    welcome,
    canPay = true,
    locale,
    current = 'forest',
    choose: chooseImpl,
    yard = { w: 15, h: 15, placed: [] },
}: Options = {}) {
    const choose = vi.fn().mockImplementation(chooseImpl ?? (async (id: string) => id));
    const spendMoney = vi.fn().mockResolvedValue(canPay);
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: DIALOG_DATA, useValue: { price, moved, welcome } },
            { provide: DialogRef, useValue: { close } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, string>) =>
                        locale ? translated(locale, key) : params ? `${key} ${JSON.stringify(params)}` : key,
                },
            },
            // The service's real list: `options()` reads no state.
            {
                provide: HomeTerrainService,
                useValue: {
                    terrain: () => current,
                    options: () => HomeTerrainService.prototype.options(),
                    choose,
                    savedYard: () => Promise.resolve(yard),
                },
            },
            { provide: SaveService, useValue: { spendMoney } },
            // Only the rendered cases reach these: the frame and the lists.
            { provide: DialogService, useValue: { walkFocus: vi.fn(), inputPane: () => null } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: vi.fn(),
                    unregisterAction: vi.fn(),
                    buttonEvents: () => new Subject(),
                },
            },
        ],
    });
    return { choose, spendMoney, close };
}

/** The component without a view: rows and `pick` only. */
function setup(options: Options = {}) {
    const spies = configure(options);
    const component = TestBed.runInInjectionContext(() => new TerrainPickerDialogComponent());
    return { component, ...spies };
}

/** The component rendered, its first-render focus settled. */
async function render(options: Options = {}) {
    const spies = configure(options);
    const fixture = TestBed.createComponent(TerrainPickerDialogComponent);
    document.body.appendChild(fixture.nativeElement);
    await settle(fixture);
    await settle(fixture);
    return { fixture, host: fixture.nativeElement as HTMLElement, ...spies };
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

async function press(fixture: ComponentFixture<unknown>, key: string): Promise<void> {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await settle(fixture);
}

function groundList(host: HTMLElement): HTMLElement {
    return host.querySelector<HTMLElement>('ul.rows')!;
}

function focusedCardName(): string | undefined {
    return document.activeElement?.querySelector('.card-name')?.firstChild?.textContent?.trim();
}

afterEach(() => {
    document.body.replaceChildren();
});

describe('the terrain picker offers the four camps (owner 2026-11-05)', () => {
    it('lists exactly the four camps, in registry order, and no home zone', () => {
        const { component } = setup();
        expect(component.rows().map(row => row.id)).toEqual([...CAMP_IDS]);
        expect(component.rows()).toHaveLength(4);
        for (const row of component.rows()) expect(FRIEND_AREA_SLUGS as readonly string[]).not.toContain(row.id);
    });

    it('renders one card per camp in a single list', async () => {
        const { host } = await render();
        expect(host.querySelectorAll('ul')).toHaveLength(1);
        expect(groundList(host).getAttribute('aria-label')).toBe('story.home.terrain.list');
        // The list is windowed, so jsdom may draw fewer cards than it holds:
        // every card drawn is the next camp, and each says it is one of four.
        const rows = Array.from(groundList(host).querySelectorAll('li.row'));
        expect(rows.length).toBeGreaterThan(0);
        const names = rows.map(row => row.querySelector('.card-name')?.firstChild?.textContent?.trim());
        expect(names).toEqual(CAMPS.slice(0, rows.length).map(camp => camp.nameKey));
        for (const row of rows) expect(row.getAttribute('aria-setsize')).toBe('4');
    });

    it('says why it is asking, and asks nothing for it, on the free re-pick an old ground is owed', async () => {
        const { component, choose, spendMoney, close } = setup({ moved: true, price: 500, current: 'spring' });
        expect(component.price).toBe(0);
        expect(component.notice()).toBe(
            `story.home.terrain.intro.moved ${JSON.stringify({ camp: 'story.home.terrain.spring.name' })}`,
        );
        const forest = component.rows().find(row => row.id === 'forest')!;
        await component.pick(forest);
        expect(spendMoney).not.toHaveBeenCalled();
        expect(choose).toHaveBeenCalledExactlyOnceWith('forest');
        expect(close).toHaveBeenCalledExactlyOnceWith('forest');
    });
});

function pot(instanceId: string, x: number, y: number): PlacedItem {
    return { instanceId, furnitureId: 'pot', x, y, rot: 0, layer: 'object' };
}

describe('a camp that holds a smaller yard (#6142)', () => {
    // A 19×19 yard on the Forest, which holds it: Forest, Cliff
    // and Cave Stop hold the 19×19 and the Spring 17×17 (#6142). The smaller
    // square hides the two corner pots and keeps the middle one.
    const grand = { w: 19, h: 19, placed: [pot('pot-1', 0, 0), pot('pot-2', 9, 10), pot('pot-3', 18, 18)] };
    const holdsGrand = (id: BaseTerrainId) => campYardLimit(id).id === 'grand';

    it('says so on every other camp that holds less, with both sizes and the pieces it would hide', async () => {
        const { component } = setup({ yard: grand });
        await Promise.resolve();
        const forest = component.rows().find(row => row.id === 'forest')!;
        // The camp the base stands on is not a move: it says nothing.
        expect(forest.yard).toBe('');
        for (const row of component.rows().filter(candidate => candidate.id !== 'forest')) {
            // A camp that holds the 19×19 too is no smaller: it says nothing.
            const side = String(campYardLimit(row.id).w);
            expect(row.yard, row.id).toBe(holdsGrand(row.id) ? '' :
                `story.home.terrain.yard-smaller ${JSON.stringify({ lw: side, lh: side, w: '19', h: '19', hidden: '2' })}`);
        }
        expect(component.rows().filter(row => holdsGrand(row.id)).length).toBeGreaterThan(0);
        expect(component.rows().find(row => row.id === 'spring')!.yard).toContain('"lw":"17"');
        expect(component.yardLines()).toBe(true);
    });

    it('says nothing, and draws no line, where every camp holds the yard', async () => {
        const { host } = await render();
        expect(host.querySelector('.card-yard')).toBeNull();
        expect(host.textContent).not.toContain('story.home.terrain.yard-smaller');
    });

    it('puts the note in a smaller camp\'s card, as words in its accessible name, and the line on every card', async () => {
        const { host } = await render({ yard: grand });
        const cards = Array.from(groundList(host).querySelectorAll<HTMLButtonElement>('button.card'));
        expect(cards.length).toBeGreaterThan(1);
        for (const card of cards) {
            const line = card.querySelector('.card-yard');
            expect(line).not.toBeNull();
            const smaller = card.textContent!.includes('story.home.terrain.yard-smaller');
            const grandCard = CAMPS.some(camp => holdsGrand(camp.id) && card.textContent!.includes(camp.nameKey));
            if (card.getAttribute('aria-current') === 'true' || grandCard) expect(line!.textContent).toBe('\u00a0');
            else expect(smaller).toBe(true);
        }
    });

    it.each([['en', EN], ['es', ES], ['ja', JA]] as const)('%s carries every size and the count', (_language, locale) => {
        const line = translated(locale, 'story.home.terrain.yard-smaller');
        for (const hole of ['{{lw}}', '{{lh}}', '{{w}}', '{{h}}', '{{hidden}}']) expect(line, hole).toContain(hole);
    });
});

describe('the window every save meets once (owner 2026-12-25)', () => {
    it('is free, and says what a later move costs', async () => {
        const { component, choose, spendMoney } = setup({ welcome: 'first', price: 500, locale: EN });
        expect(component.price).toBe(0);
        expect(component.title).toBe(EN.story.home.terrain['title-welcome']);
        expect(component.intro()).toBe(EN.story.home.terrain.intro.first);
        expect(component.notice()).toBe(EN.story.home.terrain.later);
        await component.pick(component.rows().find(row => row.id === 'cliff')!);
        expect(spendMoney).not.toHaveBeenCalled();
        expect(choose).toHaveBeenCalledExactlyOnceWith('cliff');
    });

    it('tells a player who already lives here that their home comes along', () => {
        expect(setup({ welcome: 'again' }).component.intro()).toBe('story.home.terrain.intro.again');
    });

    it('names the price as the shop does', () => {
        const { component } = setup({ welcome: 'first' });
        expect(component.notice()).toContain(BALANCE.terrainRepickPrice.toLocaleString('en-US'));
    });

    it('takes the camp the base stands on as a pick', async () => {
        const { fixture, choose, close } = await render({ welcome: 'again', current: 'cavestop' });
        const here = document.activeElement as HTMLButtonElement;
        expect(here.getAttribute('aria-current')).toBe('true');
        expect(here.getAttribute('aria-disabled')).toBeNull();
        here.click();
        await settle(fixture);
        expect(choose).toHaveBeenCalledExactlyOnceWith('cavestop');
        expect(close).toHaveBeenCalledExactlyOnceWith('cavestop');
    });

    it('shows each camp in its season, and words alone where a picture does not load', async () => {
        usePacks();
        try {
            const { fixture, host } = await render({ welcome: 'first' });
            const pictures = () => Array.from(host.querySelectorAll<HTMLImageElement>('img.card-picture'));
            const before = pictures().length;
            expect(before).toBeGreaterThan(0);
            expect(pictures()[0].src).toMatch(/season\/camps\/forest_(spring|summer|autumn|winter)\.webp$/);
            expect(pictures().every(picture => picture.alt === '')).toBe(true);
            pictures()[0].dispatchEvent(new Event('error'));
            await settle(fixture);
            expect(pictures()).toHaveLength(before - 1);
        } finally {
            usePacks(false);
        }
    });
});

describe('the terrain picker keyboard', () => {
    it('opens with the current ground focused, marked current and disabled', async () => {
        const { host } = await render({ current: 'cliff' });
        const focused = document.activeElement as HTMLButtonElement;
        expect(groundList(host).contains(focused)).toBe(true);
        expect(focusedCardName()).toBe('story.home.terrain.cliff.name');
        expect(focused.getAttribute('aria-current')).toBe('true');
        expect(focused.getAttribute('aria-disabled')).toBe('true');
        expect(host.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
    });

    it('walks the camps with the arrows and takes Home/End', async () => {
        const { fixture } = await render({ current: 'forest' });
        expect(focusedCardName()).toBe(CAMPS[0].nameKey);
        await press(fixture, 'ArrowDown');
        expect(focusedCardName()).toBe(CAMPS[1].nameKey);
        await press(fixture, 'End');
        expect(focusedCardName()).toBe(CAMPS[CAMPS.length - 1].nameKey);
        await press(fixture, 'Home');
        expect(focusedCardName()).toBe(CAMPS[0].nameKey);
    });

    it('Enter on a camp picks it', async () => {
        const { fixture, choose, close } = await render({ current: 'forest' });
        await press(fixture, 'End');
        const last = CAMPS[CAMPS.length - 1].id;
        // A button's Enter IS its click; jsdom does not synthesise it.
        (document.activeElement as HTMLButtonElement).click();
        await settle(fixture);
        expect(choose).toHaveBeenCalledExactlyOnceWith(last);
        expect(close).toHaveBeenCalledExactlyOnceWith(last);
    });

    it('a tap on the current ground does nothing', async () => {
        const { fixture, choose, close, spendMoney } = await render({ current: 'cavestop', price: 500 });
        (document.activeElement as HTMLButtonElement).click();
        await settle(fixture);
        expect(spendMoney).not.toHaveBeenCalled();
        expect(choose).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
    });
});

describe('the terrain picker pick', () => {
    function spring(component: TerrainPickerDialogComponent) {
        return component.rows().find(row => row.id === 'spring')!;
    }

    it('allows the deed\'s first pick for free', async () => {
        const { component, choose, spendMoney, close } = setup();
        await component.pick(spring(component));
        expect(spendMoney).not.toHaveBeenCalled();
        expect(choose).toHaveBeenCalledExactlyOnceWith('spring');
        expect(close).toHaveBeenCalledExactlyOnceWith('spring');
    });

    it('takes the price at Wares, then moves the base', async () => {
        const { component, choose, spendMoney, close } = setup({ price: 500 });
        expect(component.notice()).toBe(`story.home.terrain.intro.paid ${JSON.stringify({ price: '500' })}`);
        await component.pick(spring(component));
        expect(spendMoney).toHaveBeenCalledExactlyOnceWith(500);
        expect(choose).toHaveBeenCalledExactlyOnceWith('spring');
        expect(spendMoney.mock.invocationCallOrder[0]).toBeLessThan(choose.mock.invocationCallOrder[0]);
        expect(close).toHaveBeenCalledExactlyOnceWith('spring');
    });

    it('says too poor and moves nothing when the money is short', async () => {
        const { component, choose, close } = setup({ price: 500, canPay: false });
        await component.pick(spring(component));
        expect(choose).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
        expect(component.notice()).toBe('story.home.terrain.too-poor');
    });

    it('says failed and stays open when the save refuses the move', async () => {
        const { component, close } = setup({ choose: () => Promise.reject(new Error('no write')) });
        await component.pick(spring(component));
        expect(close).not.toHaveBeenCalled();
        expect(component.notice()).toBe('story.home.terrain.failed');
        expect(component.busy()).toBe(false);
    });

    it('disables every ground while a move is in flight', async () => {
        let release!: () => void;
        const { fixture, host, choose } = await render({
            current: 'forest',
            choose: () => new Promise<void>(resolve => (release = resolve)),
        });
        const component = fixture.componentInstance;
        const move = component.pick(component.rows().find(row => !row.current)!);
        await settle(fixture);
        const cards = Array.from(groundList(host).querySelectorAll<HTMLButtonElement>('button.card'));
        expect(cards.length).toBeGreaterThan(0);
        expect(cards.every(card => card.disabled)).toBe(true);
        await component.pick(component.rows()[1]);
        expect(choose).toHaveBeenCalledTimes(1);
        release();
        await move;
    });
});

describe.each([['en', EN], ['es', ES], ['ja', JA]] as const)('the %s picker', (_language, locale) => {
    it('names the list and the free re-pick', () => {
        for (const key of [
            'story.home.terrain.list', 'story.home.terrain.intro.moved', 'story.home.terrain.title-welcome',
            'story.home.terrain.intro.first', 'story.home.terrain.intro.again', 'story.home.terrain.later',
        ]) {
            expect(translated(locale, key), key).not.toBe(key);
        }
        expect(translated(locale, 'story.home.terrain.intro.moved')).toContain('{{camp}}');
    });

    it.each(CAMPS.map(terrain => [terrain.id, terrain] as const))(
        '%s has a translated name and blurb, a truthful pond note and is selectable',
        async (id, terrain) => {
            const { component, choose, close } = setup({ locale, current: id === 'forest' ? 'cliff' : 'forest' });
            const row = component.rows().find(candidate => candidate.id === id)!;
            expect(row.name).toBe(translated(locale, terrain.nameKey));
            expect(row.name).not.toBe(terrain.nameKey);
            expect(row.blurb).toBe(translated(locale, terrain.blurbKey));
            expect(row.blurb).not.toBe(terrain.blurbKey);
            // A wet camp keeps its pond, so the note is the blank placeholder.
            expect(row.water).toBe(
                terrain.water ? '\u00a0' : translated(locale, 'story.home.terrain.pond-elsewhere'),
            );
            expect(row.current).toBe(false);
            await component.pick(row);
            expect(choose).toHaveBeenCalledExactlyOnceWith(id);
            expect(close).toHaveBeenCalledExactlyOnceWith(id);
        },
    );
});
