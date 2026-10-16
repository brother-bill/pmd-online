import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HomeTerrainService } from '../../../../core/services/home/home-terrain.service';
import { SaveService } from '../../../../core/services/save/save.service';
import {
    CAMPS,
    HABITAT_TAGS,
    HOME_ZONES,
    TERRAINS,
    TERRAIN_HABITATS,
    terrainHabitat,
} from '../../../config/terrain-registry';
import type { TerrainHabitat, TerrainId } from '../../../config/terrain-registry';
import { ZONE_REGISTRY } from '../../../config/zone-registry';
import EN from '../../../../../../public/i18n/en.json';
import ES from '../../../../../../public/i18n/es.json';
import JA from '../../../../../../public/i18n/ja.json';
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
    canPay?: boolean;
    locale?: object;
    current?: TerrainId;
    choose?: (id: string) => Promise<unknown>;
}

function configure({ price = 0, canPay = true, locale, current = 'forest', choose: chooseImpl }: Options = {}) {
    const choose = vi.fn().mockImplementation(chooseImpl ?? (async (id: string) => id));
    const spendMoney = vi.fn().mockResolvedValue(canPay);
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: DIALOG_DATA, useValue: { price } },
            { provide: DialogRef, useValue: { close } },
            {
                provide: TranslationService,
                useValue: { instant: (key: string) => (locale ? translated(locale, key) : key) },
            },
            { provide: HomeTerrainService, useValue: { terrain: () => current, options: () => TERRAINS, choose } },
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

/** The component without a view: rows, habitats and `pick` only. */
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

/** The habitat a row SHOULD be under, read straight off the registries. */
function expectedHabitat(id: TerrainId): TerrainHabitat {
    if (CAMPS.some(camp => camp.id === id)) return 'camps';
    return ZONE_REGISTRY.find(zone => zone.slug === id)!.tags[0] as TerrainHabitat;
}

function habitatList(host: HTMLElement): HTMLElement {
    return host.querySelector<HTMLElement>('ul.habitats')!;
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

describe('terrainHabitat, the first zone tag', () => {
    it.each(CAMPS.map(camp => [camp.id] as const))('camp %s files under Camps', id => {
        expect(terrainHabitat(id)).toBe('camps');
    });

    it.each(HOME_ZONES.map(zone => [zone.id, ZONE_REGISTRY.find(row => row.slug === zone.id)!.tags] as const))(
        'home zone %s files under its first tag of %j',
        (id, tags) => {
            expect(HABITAT_TAGS).toContain(tags[0]);
            expect(terrainHabitat(id)).toBe(tags[0]);
        },
    );

    it('lists Camps first, then every habitat tag once', () => {
        expect(TERRAIN_HABITATS[0]).toBe('camps');
        expect(new Set(TERRAIN_HABITATS).size).toBe(TERRAIN_HABITATS.length);
        expect(TERRAIN_HABITATS.slice(1)).toEqual([...HABITAT_TAGS]);
    });
});

describe('the terrain picker habitats', () => {
    it('opens on the current ground\'s habitat', () => {
        expect(setup({ current: 'mt-cleft' }).component.habitat()).toBe('mountain');
        TestBed.resetTestingModule();
        expect(setup({ current: 'forest' }).component.habitat()).toBe('camps');
    });

    it('offers only habitats that hold a ground, in TERRAIN_HABITATS order, each counted', () => {
        const { component } = setup();
        const habitats = component.habitats();
        const offered = TERRAIN_HABITATS.filter(id => TERRAINS.some(terrain => expectedHabitat(terrain.id) === id));
        expect(habitats.map(row => row.id)).toEqual(offered);
        for (const row of habitats) {
            expect(row.count).toBe(TERRAINS.filter(terrain => expectedHabitat(terrain.id) === row.id).length);
            expect(row.count).toBeGreaterThan(0);
        }
        expect(habitats.reduce((sum, row) => sum + row.count, 0)).toBe(TERRAINS.length);
    });

    it.each(TERRAINS.map(terrain => [terrain.id] as const))(
        '%s appears exactly once, under its habitat',
        async id => {
            const { fixture, host } = await render();
            const component = fixture.componentInstance;
            const seen: TerrainHabitat[] = [];
            // Walk the habitat list from the top with the keyboard and read
            // the right list at each stop.
            habitatList(host).querySelector<HTMLButtonElement>('button')!.focus();
            await press(fixture, 'Home');
            for (let step = 0; step < component.habitats().length; step++) {
                if (component.grounds().some(row => row.id === id)) seen.push(component.habitat());
                for (const row of component.grounds()) expect(row.habitat).toBe(component.habitat());
                await press(fixture, 'ArrowDown');
            }
            expect(seen).toEqual([expectedHabitat(id)]);
        },
    );
});

describe('the terrain picker keyboard', () => {
    it('opens with the current ground focused, marked current and disabled', async () => {
        const { host } = await render({ current: 'mt-cleft' });
        expect(groundList(host).getAttribute('aria-label')).toBe('story.home.terrain.habitats.mountain');
        expect(habitatList(host).getAttribute('aria-label')).toBe('story.home.terrain.habitat-list');
        const focused = document.activeElement as HTMLButtonElement;
        expect(groundList(host).contains(focused)).toBe(true);
        expect(focusedCardName()).toBe('story.home.terrain.mt-cleft.name');
        expect(focused.getAttribute('aria-current')).toBe('true');
        expect(focused.getAttribute('aria-disabled')).toBe('true');
        expect(host.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
        // The habitat it stands in is the left list's cursor row.
        const active = habitatList(host).querySelector('.pmd-cursor-active button');
        expect(active?.getAttribute('aria-label')).toBe('story.home.terrain.habitat-count');
        expect(active?.querySelector('.habitat-name')?.textContent?.trim()).toBe('story.home.terrain.habitats.mountain');
    });

    it('switches lists with Left/Right, keeping each cursor', async () => {
        const { fixture, host } = await render({ current: 'forest' });
        const component = fixture.componentInstance;
        await press(fixture, 'ArrowLeft');
        expect(habitatList(host).contains(document.activeElement)).toBe(true);
        expect(component.habitat()).toBe('camps');
        await press(fixture, 'ArrowDown');
        const second = component.habitats()[1].id;
        expect(component.habitat()).toBe(second);
        await press(fixture, 'ArrowRight');
        expect(groundList(host).contains(document.activeElement)).toBe(true);
        expect(component.grounds().every(row => row.habitat === second)).toBe(true);
        expect(focusedCardName()).toBe(component.grounds()[0].name);
        await press(fixture, 'ArrowLeft');
        expect(habitatList(host).contains(document.activeElement)).toBe(true);
        expect(component.habitat()).toBe(second);
    });

    it('takes Home/End in both lists', async () => {
        const { fixture } = await render({ current: 'forest' });
        const component = fixture.componentInstance;
        await press(fixture, 'End');
        expect(focusedCardName()).toBe(component.grounds()[component.grounds().length - 1].name);
        await press(fixture, 'Home');
        expect(focusedCardName()).toBe(component.grounds()[0].name);
        await press(fixture, 'ArrowLeft');
        await press(fixture, 'End');
        expect(component.habitat()).toBe(component.habitats()[component.habitats().length - 1].id);
        await press(fixture, 'Home');
        expect(component.habitat()).toBe('camps');
    });

    it('Enter on a habitat carries focus to its grounds, and Enter on a ground picks it', async () => {
        const { fixture, host, choose, close } = await render({ current: 'forest' });
        const component = fixture.componentInstance;
        await press(fixture, 'ArrowLeft');
        await press(fixture, 'End');
        const last = component.habitat();
        // A button's Enter IS its click; jsdom does not synthesise it.
        (document.activeElement as HTMLButtonElement).click();
        await settle(fixture);
        expect(groundList(host).contains(document.activeElement)).toBe(true);
        const ground = component.grounds()[0];
        expect(ground.habitat).toBe(last);
        (document.activeElement as HTMLButtonElement).click();
        await settle(fixture);
        expect(choose).toHaveBeenCalledExactlyOnceWith(ground.id);
        expect(close).toHaveBeenCalledExactlyOnceWith(ground.id);
    });

    it('a tap on the current ground does nothing', async () => {
        const { fixture, choose, close, spendMoney } = await render({ current: 'safari', price: 500 });
        (document.activeElement as HTMLButtonElement).click();
        await settle(fixture);
        expect(spendMoney).not.toHaveBeenCalled();
        expect(choose).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
    });
});

describe('the terrain picker pick', () => {
    function safari(component: TerrainPickerDialogComponent) {
        return component.rows().find(row => row.id === 'safari')!;
    }

    it('allows the deed\'s first pick for free', async () => {
        const { component, choose, spendMoney, close } = setup();
        await component.pick(safari(component));
        expect(spendMoney).not.toHaveBeenCalled();
        expect(choose).toHaveBeenCalledExactlyOnceWith('safari');
        expect(close).toHaveBeenCalledExactlyOnceWith('safari');
    });

    it('takes the price at Wares, then moves the base', async () => {
        const { component, choose, spendMoney, close } = setup({ price: 500 });
        expect(component.notice()).toBe('story.home.terrain.intro.paid');
        await component.pick(safari(component));
        expect(spendMoney).toHaveBeenCalledExactlyOnceWith(500);
        expect(choose).toHaveBeenCalledExactlyOnceWith('safari');
        expect(spendMoney.mock.invocationCallOrder[0]).toBeLessThan(choose.mock.invocationCallOrder[0]);
        expect(close).toHaveBeenCalledExactlyOnceWith('safari');
    });

    it('says too poor and moves nothing when the money is short', async () => {
        const { component, choose, close } = setup({ price: 500, canPay: false });
        await component.pick(safari(component));
        expect(choose).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
        expect(component.notice()).toBe('story.home.terrain.too-poor');
    });

    it('says failed and stays open when the save refuses the move', async () => {
        const { component, close } = setup({ choose: () => Promise.reject(new Error('no write')) });
        await component.pick(safari(component));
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
        const move = component.pick(component.grounds().find(row => !row.current)!);
        await settle(fixture);
        const cards = Array.from(groundList(host).querySelectorAll<HTMLButtonElement>('button.card'));
        expect(cards.length).toBeGreaterThan(0);
        expect(cards.every(card => card.disabled)).toBe(true);
        await component.pick(component.grounds()[1]);
        expect(choose).toHaveBeenCalledTimes(1);
        release();
        await move;
    });
});

describe.each([['en', EN], ['es', ES], ['ja', JA]] as const)('the %s picker', (_language, locale) => {
    it.each(TERRAIN_HABITATS.map(id => [id] as const))('names the %s habitat', id => {
        const key = id === 'camps' ? 'story.home.terrain.groups.camps' : `story.home.terrain.habitats.${id}`;
        expect(translated(locale, key)).not.toBe(key);
    });

    it.each(HOME_ZONES.map(terrain => [terrain.id, terrain] as const))(
        '%s has a translated name and blurb, a truthful pond note and is selectable',
        async (id, terrain) => {
            const { component, choose, close } = setup({ locale });
            const row = component.rows().find(candidate => candidate.id === id)!;
            expect(row.name).toBe(translated(locale, terrain.nameKey));
            expect(row.name).not.toBe(terrain.nameKey);
            expect(row.blurb).toBe(translated(locale, terrain.blurbKey));
            expect(row.blurb).not.toBe(terrain.blurbKey);
            // A wet home keeps its pond, so the note is the blank placeholder.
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
