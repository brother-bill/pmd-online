import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { portraitOf, speciesPortrait } from '../../lib/portraits/species-portrait';
import type { SpeciesArtStatus } from '../../lib/portraits/species-portrait';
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
