import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { EMPTY } from 'rxjs';
import { enNode } from '../../../../../testing/en-pack';
import { AssetService } from '../../../../core/services/asset.service';
import { AppEvents, EventBus } from '../../../events';
import type { PokemonLoaderService } from '../../../lib/dungeon/dungeon-player/pokemon-loader.service';
import type { PokemonVariant } from '../../../lib/dungeon/dungeon-player/pokemon-sprite-manager';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { DungeonLoaderService } from '../../../lib/dungeon/dungeon-renderer/dungeon-loader.service';
import type { DialogPokemonSelectorData } from './pokemon-selector-dialog.component';
import { DialogPokemonSelectorComponent } from './pokemon-selector-dialog.component';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The Angular half of the ?debug Pokémon selector. The live preview it
 * drives is the dungeon's own player sprite, reached through the EventBus,
 * so nothing here needs a canvas: the sprite loader and the scene are
 * stand-ins, and what is asserted is what the dialog SAYS on the bus.
 */

const translations = {
    instant(key: string, params?: Record<string, unknown>) {
        const value = enNode(key);
        if (typeof value !== 'string') return key;
        return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
    },
};

const VARIANTS: PokemonVariant[] = [
    { id: '0000', name: '0000', path: 'sprite/0025' },
    { id: '0000/0001', name: 'Shiny', path: 'sprite/0025/0000/0001' },
];

function fakeManager() {
    return {
        getAvailableVariants: () => VARIANTS,
        getCurrentVariant: () => VARIANTS[0],
        getAnimationNames: () => ['Walk', 'Attack'],
        switchVariant: vi.fn(async () => undefined),
    };
}

describe('DialogPokemonSelectorComponent', () => {
    let fixture: ComponentFixture<DialogPokemonSelectorComponent>;
    let host: HTMLElement;
    const close = vi.fn();
    const managers = new Map<string, ReturnType<typeof fakeManager>>();

    beforeEach(async () => {
        close.mockClear();
        managers.clear();
        managers.set('0025', fakeManager());
        vi.spyOn(globalThis, 'fetch').mockResolvedValue({
            json: async () => ({ particles: [{ key: 'Spark' }] }),
        } as Response);

        const loader = {
            getLoadedPokemon: (id: string) => {
                const manager = managers.get(id);
                return manager ? { manager } : undefined;
            },
            loadPokemon: vi.fn(async (_scene: unknown, id: string) => {
                const manager = fakeManager();
                managers.set(id, manager);
                return manager;
            }),
        };
        const data: DialogPokemonSelectorData = {
            currentPokemonId: '0025',
            allPokemonList: [
                { id: '0001', name: 'Bulbasaur' },
                { id: '0025', name: 'Pikachu' },
            ],
            loader: loader as unknown as PokemonLoaderService,
            scene: {} as DialogPokemonSelectorData['scene'],
            currentMapName: 'TinyWoods',
        };

        TestBed.configureTestingModule({
            imports: [DialogPokemonSelectorComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: data },
                { provide: DialogRef, useValue: { close } },
                { provide: DungeonLoaderService, useValue: { exists: vi.fn(async () => true) } },
                {
                    provide: PortraitLoaderService,
                    useValue: {
                        getTraitsForVariant: async (id: string) => ({
                            variantId: id,
                            variant: { id, path: `portrait/${id}`, traits: ['Normal', 'Happy'] },
                        }),
                        ensureVariantImages: async () => undefined,
                        buildImageUrl: (id: string, _v: unknown, trait: string) => `${id}/${trait}.png`,
                    },
                },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
                // The frame's cursor rail and scroll shell read the English pack.
                { provide: TranslationService, useValue: translations },
                { provide: TranslateService, useValue: { onLangChange: EMPTY } },
            ],
        });
        fixture = TestBed.createComponent(DialogPokemonSelectorComponent);
        host = fixture.nativeElement;
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    });

    afterEach(() => {
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    const buttons = () => [...host.querySelectorAll<HTMLButtonElement>('button')];
    const named = (text: string) => buttons().find(b => b.textContent?.trim() === text);
    const row = (name: string) =>
        [...host.querySelectorAll<HTMLButtonElement>('.pokemon-item')].find(b =>
            b.textContent?.includes(name),
        )!;

    async function settle() {
        await fixture.whenStable();
        fixture.detectChanges();
    }

    it('renders in the one dialog frame, named for the CDK container', () => {
        const frame = host.querySelector('app-pmd-dialog-frame');
        expect(frame).not.toBeNull();
        expect(frame!.classList.contains('scroll-child')).toBe(true);
        expect(host.querySelector('h2.title')?.textContent).toContain('Pokemon Selector');
        // The details pane is the frame's one scroll region.
        expect(host.querySelector('.pokemon-details[data-pmd-scroll-region]')).not.toBeNull();
    });

    it('builds every button from libGameBtn — none is hand-rolled', () => {
        // This template's own buttons: the cursor rail's chevrons and the
        // shell's scrollbar are local lib wrappers with their own templates.
        const own = buttons().filter(
            b => !b.closest('app-pmd-cursor-rail') && !b.hasAttribute('data-pmd-scrollbar-control'),
        );
        expect(own.length).toBeGreaterThan(5);
        for (const button of own) expect(button.classList).toContain('lib-game-btn');
        expect(named('Apply to Game')?.dataset['variant']).toBe('primary');
        expect(host.querySelector('[aria-label="Close"]')?.getAttribute('data-variant')).toBe(
            'secondary',
        );
    });

    it('uses lib-select, never a native select', () => {
        expect(host.querySelector('select')).toBeNull();
        const selects = host.querySelectorAll('lib-select');
        expect(selects.length).toBe(2);
        const triggers = [...host.querySelectorAll<HTMLInputElement>('.lib-select__trigger')];
        expect(triggers.map(t => t.getAttribute('aria-label'))).toEqual(['Dungeon map', 'Facing']);
        expect(triggers.map(t => t.value)).toEqual(['TinyWoods', 'Down']);
    });

    it('marks the current species, variant and portrait with aria-pressed, not a class', async () => {
        expect(row('Pikachu').getAttribute('aria-pressed')).toBe('true');
        expect(row('Bulbasaur').getAttribute('aria-pressed')).toBe('false');
        expect(named('Base')?.getAttribute('aria-pressed')).toBe('true');
        expect(named('✨ Shiny')?.getAttribute('aria-pressed')).toBe('false');
        expect(host.querySelector('.selected')).toBeNull();

        // Portraits arrive with the first species pick.
        row('Pikachu').click();
        await settle();
        const portraits = [...host.querySelectorAll<HTMLButtonElement>('.portrait-btn')];
        expect(portraits.map(p => p.getAttribute('data-variant'))).toEqual(['card', 'card']);
        expect(portraits.map(p => p.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
        portraits[1].click();
        fixture.detectChanges();
        expect(portraits.map(p => p.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    });

    it('lazy-loads a species that is not loaded yet, then applies it to the game', async () => {
        const changed = vi.fn();
        EventBus.on(AppEvents.POKEMON_CHANGED, changed);

        row('Bulbasaur').click();
        await settle();
        expect(row('Bulbasaur').getAttribute('aria-pressed')).toBe('true');
        expect(host.querySelector('.details-header h3')?.textContent).toContain('Bulbasaur');

        named('Apply to Game')!.click();
        expect(changed).toHaveBeenCalledWith({ pokemonId: '0001', variantId: '0000' });
        // Apply keeps the window open: it is a workbench, not a one-shot pick.
        expect(close).not.toHaveBeenCalled();
    });

    it('switches the variant through the loaded manager and applies the new coat', async () => {
        const changed = vi.fn();
        EventBus.on(AppEvents.POKEMON_CHANGED, changed);

        named('✨ Shiny')!.click();
        await settle();
        expect(managers.get('0025')!.switchVariant).toHaveBeenCalledWith('0000/0001');
        expect(named('✨ Shiny')?.getAttribute('aria-pressed')).toBe('true');

        named('Apply to Game')!.click();
        expect(changed).toHaveBeenCalledWith({ pokemonId: '0025', variantId: '0000/0001' });
    });

    it('chooses a dungeon from the lib-select, checks it, and applies it with the species', async () => {
        const dungeon = vi.fn();
        EventBus.on(AppEvents.DUNGEON_CHANGED, dungeon);
        const trigger = host.querySelector<HTMLInputElement>('.dungeon-select .lib-select__trigger')!;

        trigger.click();
        fixture.detectChanges();
        const option = [...document.querySelectorAll<HTMLElement>('.lib-option')].find(
            o => o.textContent?.trim() === 'BeachCave',
        )!;
        option.click();
        await settle();

        expect(TestBed.inject(DungeonLoaderService).exists).toHaveBeenCalledWith('BeachCave');
        expect(host.querySelector('.dungeon-details h4')?.textContent).toContain('BeachCave');
        expect(host.querySelector('.status .ok')?.textContent).toContain('available');

        named('Apply to Game')!.click();
        expect(dungeon).toHaveBeenCalledWith({ mapName: 'BeachCave' });
    });

    it('narrows the map list with the search field', () => {
        const search = host.querySelector<HTMLInputElement>('.dungeon-search')!;
        search.value = 'woods';
        search.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(fixture.componentInstance.filteredMaps).toEqual(['AppleWoods', 'TinyWoods']);
    });

    it('plays animations and particles in the facing picked from the lib-select', () => {
        const animation = vi.fn();
        const particle = vi.fn();
        EventBus.on(AppEvents.PLAY_ANIMATION, animation);
        EventBus.on(AppEvents.PLAY_PARTICLE, particle);

        const trigger = host.querySelector<HTMLInputElement>('.direction-select .lib-select__trigger')!;
        trigger.click();
        fixture.detectChanges();
        [...document.querySelectorAll<HTMLElement>('.lib-option')]
            .find(o => o.textContent?.trim() === 'Up-Left')!
            .click();
        fixture.detectChanges();
        expect(trigger.value).toBe('Up-Left');

        named('Attack')!.click();
        expect(animation).toHaveBeenLastCalledWith({ animationName: 'Attack', direction: 'up-left' });
        named('Once')!.click();
        expect(particle).toHaveBeenLastCalledWith({ key: 'Spark', mode: 'once', direction: 'up-left' });
    });

    it('closes through its DialogRef', () => {
        (host.querySelector('[aria-label="Close"]') as HTMLButtonElement).click();
        expect(close).toHaveBeenCalledTimes(1);
    });
});
