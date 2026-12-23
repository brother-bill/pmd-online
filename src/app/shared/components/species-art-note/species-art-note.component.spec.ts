import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { portraitOf, speciesPortrait } from '../../lib/portraits/species-portrait';
import type { PortraitPokemon, SpeciesArtStatus } from '../../lib/portraits/species-portrait';
import { SpriteManifestService } from '../../lib/sprites/sprite-manifest.service';
import { SpeciesArtNoteComponent } from './species-art-note.component';
import { SpeciesArtCache } from './species-art-cache';

/** The English pack, so the wording asserted is the wording shipped. */
const EN = JSON.parse(
    readFileSync(
        ['public/i18n', 'apps/pmd-online/public/i18n']
            .map(base => join(process.cwd(), base, 'en.json'))
            .find(existsSync)!,
        'utf8',
    ),
) as { speciesArt: Record<string, string> };

/** The one line that says what art a Pokémon has (owner, 2026-10-20). */
describe('SpeciesArtNoteComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [SpeciesArtNoteComponent],
            providers: [
                {
                    provide: TranslateService,
                    useValue: { instant: (key: string) => EN.speciesArt[key.replace('speciesArt.', '')] ?? key },
                },
            ],
        });
    });

    function render(status: SpeciesArtStatus | null): HTMLElement {
        const fixture = TestBed.createComponent(SpeciesArtNoteComponent);
        fixture.componentRef.setInput('status', status);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it.each([
        ['full', 'Full art'],
        ['portrait-only', 'Portrait only: appears as a Substitute in dungeons until SpriteCollab adds its sprites'],
        ['none', 'No art yet: portrait and sprites missing'],
    ] as const)('says %s in words', (status, text) => {
        const el = render(status);
        expect(el.textContent!.trim()).toBe(text);
        expect(el.querySelector('[data-art]')!.getAttribute('data-art')).toBe(status);
    });

    it('renders nothing until the status is known', () => {
        expect(render(null).textContent!.trim()).toBe('');
    });

    describe('a shiny whose sprite has not been drawn (owner, 2026-12-22)', () => {
        const LINE = 'Its shiny sprite has not been drawn yet, so it walks in its usual colors.';
        /** `sprites/<id>/manifest.json`, variant names only, as the CDN has them (2026-12-22). */
        const SPRITES: Record<string, Record<string, string>> = {
            '1007': { '0000': '0000' },
            '0025': { '0000': '0000', '0000/0001': 'Shiny' },
        };
        let fetchMock: ReturnType<typeof vi.fn>;

        beforeEach(() => {
            fetchMock = vi.fn(async (url: string) => {
                const variants = SPRITES[/sprites\/(\d{4})\/manifest\.json$/.exec(url)?.[1] ?? ''];
                return {
                    ok: !!variants,
                    json: async () => ({
                        default_variant: '0000',
                        variants: Object.fromEntries(
                            Object.entries(variants).map(([id, name]) => [id, { animations: {}, metadata: { id, name, path: id } }]),
                        ),
                    }),
                };
            });
            vi.stubGlobal('fetch', fetchMock);
        });
        afterEach(() => vi.unstubAllGlobals());

        async function noteFor(pokemon: PortraitPokemon, status: SpeciesArtStatus = 'full') {
            const fixture = TestBed.createComponent(SpeciesArtNoteComponent);
            const show = async (next: PortraitPokemon) => {
                fixture.componentRef.setInput('status', status);
                fixture.componentRef.setInput('subject', portraitOf(next));
                fixture.detectChanges();
                await new Promise(resolve => setTimeout(resolve, 0));
                fixture.detectChanges();
                return (fixture.nativeElement as HTMLElement).textContent!.trim();
            };
            return { show, text: await show(pokemon) };
        }

        it('says so for a shiny Koraidon, whose manifest has no shiny', async () => {
            expect((await noteFor({ species: 'Koraidon', shiny: true })).text).toBe(LINE);
        });

        it('says "Full art" once the manifest has the shiny', async () => {
            vi.spyOn(TestBed.inject(SpriteManifestService), 'get').mockResolvedValue({
                id: '1007',
                name: 'Koraidon',
                default_variant: '0000',
                variants: {
                    '0000': { animations: {}, metadata: { id: '0000', name: '0000', path: '0000' } },
                    '0000/0001': { animations: {}, metadata: { id: '0000/0001', name: 'Shiny', path: '0000/0001' } },
                },
            });
            expect((await noteFor({ species: 'Koraidon', shiny: true })).text).toBe('Full art');
        });

        it('follows the cursor from one Pokémon to the next, one request each', async () => {
            const note = await noteFor({ species: 'Koraidon', shiny: true });
            expect(await note.show({ species: 'Pikachu', shiny: true })).toBe('Full art');
            expect(await note.show({ species: 'Koraidon', shiny: true })).toBe(LINE);
            expect(await note.show({ species: 'Koraidon' })).toBe('Full art');
            expect(fetchMock).toHaveBeenCalledTimes(2);
        });

        it('asks nothing for a plain Pokémon, or for one with no sprite at all', async () => {
            expect((await noteFor({ species: 'Koraidon' })).text).toBe('Full art');
            expect((await noteFor({ species: 'Koraidon', shiny: true }, 'portrait-only')).text).toContain('Portrait only');
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('keeps "Full art" when the manifest does not load', async () => {
            fetchMock.mockRejectedValue(new Error('offline'));
            expect((await noteFor({ species: 'Koraidon', shiny: true })).text).toBe('Full art');
        });
    });
});

describe('SpeciesArtCache', () => {
    const manifest = {
        id: '0931',
        default_variant: '0000',
        variants: {
            '0000': { id: '0000', path: '0000', traits: ['Normal'] },
            '0000/0001': { id: '0000/0001', path: '0000_0001', traits: ['Normal'] },
        },
    };
    const source = () => ({
        getManifest: vi.fn(async () => manifest),
        preloadTraits: vi.fn(async () => undefined),
        buildImageUrl: vi.fn((id: string, v: { path: string }, trait: string) => `${id}/${v.path}/${trait}`),
    });

    it('keys each species by coat, and asks once per species and coat', async () => {
        const portraits = source();
        const cache = new SpeciesArtCache(portraits);
        await cache.load([
            speciesPortrait('Squawkabilly'),
            portraitOf({ species: 'Squawkabilly' }),
            portraitOf({ species: 'Squawkabilly', shiny: true }),
        ]);
        await cache.load([speciesPortrait('Squawkabilly')]);

        expect(portraits.getManifest).toHaveBeenCalledTimes(2);
        expect(cache.url(speciesPortrait('Squawkabilly'))).toBe('0931/0000/Normal');
        expect(cache.url(portraitOf({ species: 'Squawkabilly', shiny: true }))).toBe('0931/0000_0001/Normal');
        expect(cache.status(speciesPortrait('Squawkabilly'))).toBe('portrait-only');
        expect(cache.status(speciesPortrait('Pikachu'))).toBeNull();
    });
});
