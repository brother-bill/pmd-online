import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ES_PACK } from '../../../../testing/es-pack';
import { AssetService } from '../../../core/services/asset.service';
import { PortraitLoaderService } from '../../lib/portraits/portrait-loader.service';
import { portraitOf, speciesPortrait } from '../../lib/portraits/species-portrait';
import {
    PmdTradeSummaryComponent,
    TRADE_SUMMARY_ITEM_GLYPH,
    TRADE_SUMMARY_TONE_GLYPH,
} from './trade-summary.component';
import type {
    TradeSummaryLine,
    TradeSummaryStatus,
    TradeSummaryStep,
    TradeSummaryTone,
} from './trade-summary.component';

/** The English pack, so the wording asserted is the wording shipped. */
const EN = JSON.parse(
    readFileSync(
        ['public/i18n', 'apps/pmd-online/public/i18n']
            .map(base => join(process.cwd(), base, 'en.json'))
            .find(existsSync)!,
        'utf8',
    ),
) as Record<string, unknown>;

/** A portrait set for every dex number, answered from memory: no network. */
function standInPortraits() {
    return {
        getManifest: vi.fn(async (dexId: string) => ({
            id: dexId,
            default_variant: '0000',
            variants: {
                '0000': { id: '0000', path: '0000', traits: ['Normal'] },
                '0000/0001': { id: '0000/0001', path: '0000/0001', traits: ['Normal'] },
            },
        })),
        preloadTraits: vi.fn(async () => undefined),
        buildImageUrl: vi.fn((dexId: string, v: { path: string }, trait: string) => `stand-in/${dexId}/${v.path}/${trait}.png`),
    };
}

interface Inputs {
    give?: readonly TradeSummaryLine[];
    get?: readonly TradeSummaryLine[];
    with?: string | null;
    status?: TradeSummaryStatus;
    step?: TradeSummaryStep | null;
    emptyGive?: string | null;
    emptyGet?: string | null;
}

describe('PmdTradeSummaryComponent', () => {
    let portraits: ReturnType<typeof standInPortraits>;

    beforeEach(() => {
        portraits = standInPortraits();
        TestBed.configureTestingModule({
            imports: [PmdTradeSummaryComponent, TranslateModule.forRoot()],
            providers: [
                { provide: PortraitLoaderService, useValue: portraits },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `cdn/${path}` } },
            ],
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', EN);
        translate.use('en');
    });

    function render(inputs: Inputs = {}) {
        const fixture = TestBed.createComponent(PmdTradeSummaryComponent);
        const ref = fixture.componentRef;
        ref.setInput('status', inputs.status ?? { text: 'Pick what to offer', tone: 'idle' });
        for (const key of ['give', 'get', 'with', 'step', 'emptyGive', 'emptyGet'] as const) {
            if (key in inputs) ref.setInput(key, inputs[key]);
        }
        fixture.detectChanges();
        return { fixture, el: fixture.nativeElement as HTMLElement };
    }

    const text = (node: Element | null) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const cell = (el: HTMLElement, field: string) => el.querySelector(`dl[data-field="${field}"]`)!;
    /** Each line of a cell as it reads: its words, not the art beside them (which is aria-hidden). */
    const lines = (el: HTMLElement, field: string) =>
        [...cell(el, field).querySelectorAll('dd')].map(dd => text(dd.querySelector('.label') ?? dd));

    it('is one section named by its visually hidden heading', () => {
        const { el } = render();
        const sections = el.querySelectorAll('section');
        expect(sections).toHaveLength(1);
        const heading = sections[0].querySelector('h3')!;
        expect(heading.classList).toContain('sr-only');
        expect(text(heading)).toBe('Trade summary');
        expect(sections[0].getAttribute('aria-labelledby')).toBe(heading.id);
    });

    it('names the items in Spanish, and follows a language switch while it is up', () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('es', ES_PACK as Record<string, string>);
        const { fixture, el } = render({
            give: [{ kind: 'item', itemId: 'oran_berry', qty: 3 }],
            get: [{ kind: 'item', itemId: 'tm_ice_beam', qty: 1 }],
        });
        expect(lines(el, 'give')).toEqual(['Oran Berry ×3']);
        translate.use('es');
        fixture.detectChanges();
        expect(lines(el, 'give')).toEqual(['Baya Aranja ×3']);
        expect(lines(el, 'get')).toEqual(['MT Ice Beam ×1']);
    });

    it('gives two summaries different heading ids', () => {
        const a = render().el.querySelector('h3')!.id;
        const b = render().el.querySelector('h3')!.id;
        expect(a).not.toBe(b);
    });

    it('lays out four cells, each a dl named by its dt', () => {
        const { el } = render();
        const dls = [...el.querySelectorAll('dl')];
        expect(dls.map(dl => dl.getAttribute('data-field'))).toEqual(['give', 'get', 'with', 'status']);
        expect(dls.map(dl => text(dl.querySelector('dt')))).toEqual(['You give', 'You get', 'With', 'Status']);
    });

    it('labels an item line with its registry name and count, over its icon', () => {
        const { el } = render({ give: [{ kind: 'item', itemId: 'oran_berry', qty: 3 }] });
        expect(lines(el, 'give')).toEqual(['Oran Berry ×3']);
        const dd = cell(el, 'give').querySelector('dd')!;
        expect(dd.getAttribute('data-kind')).toBe('item');
        expect(dd.querySelector('app-item-icon')).not.toBeNull();
        expect(dd.querySelector('.art')!.getAttribute('aria-hidden')).toBe('true');
    });

    it('draws the glyph, never a "?", for an item with no icon', () => {
        const { el } = render({ give: [{ kind: 'item', itemId: 'no_such_item', qty: 1 }] });
        const dd = cell(el, 'give').querySelector('dd')!;
        expect(dd.querySelector('app-item-icon')).toBeNull();
        expect(text(dd.querySelector('.glyph'))).toBe(TRADE_SUMMARY_ITEM_GLYPH);
        expect(text(dd)).not.toContain('?');
        // An id the registry does not know is named as itself rather than blank.
        expect(text(dd.querySelector('.label'))).toBe('no_such_item ×1');
    });

    it('swaps to the glyph when every icon link fails', () => {
        const { fixture, el } = render({ get: [{ kind: 'item', itemId: 'oran_berry', qty: 1 }] });
        const img = cell(el, 'get').querySelector('app-item-icon img')!;
        img.dispatchEvent(new Event('error'));
        fixture.detectChanges();
        const dd = cell(el, 'get').querySelector('dd')!;
        expect(dd.querySelector('app-item-icon')).toBeNull();
        expect(text(dd.querySelector('.glyph'))).toBe(TRADE_SUMMARY_ITEM_GLYPH);
    });

    it('labels a Pokémon line with its level, and without one when it is not known', () => {
        const { el } = render({
            get: [
                { kind: 'pokemon', species: 'Eevee', level: 12, portrait: speciesPortrait('Eevee') },
                { kind: 'pokemon', species: 'Pikachu', level: null, portrait: speciesPortrait('Pikachu') },
            ],
        });
        expect(lines(el, 'get')).toEqual(['Eevee, Lv. 12', 'Pikachu']);
        // The level is in the words, so the face carries no badge saying it again.
        expect(cell(el, 'get').querySelector('app-pokemon-icon .level')).toBeNull();
    });

    it("draws a Pokémon's portrait from the stand-in loader, by dex number", async () => {
        const { fixture, el } = render({ give: [{ kind: 'pokemon', species: 'Eevee', level: 5, portrait: speciesPortrait('Eevee') }] });
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(cell(el, 'give').querySelector('app-pokemon-icon img')).not.toBeNull();
        });
        expect(portraits.getManifest).toHaveBeenCalledWith('0133');
        const img = cell(el, 'give').querySelector('app-pokemon-icon img')!;
        expect(img.getAttribute('src')).toBe('stand-in/0133/0000/Normal.png');
    });

    it("draws a shiny Pokémon with its own shiny portrait, the ✨ beside it (owner 2026-12-10)", async () => {
        const portrait = portraitOf({ species: 'Eevee', shiny: true });
        const { fixture, el } = render({ give: [{ kind: 'pokemon', species: 'Eevee', level: 5, portrait }] });
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(cell(el, 'give').querySelector('app-pokemon-icon img')).not.toBeNull();
        });
        const img = cell(el, 'give').querySelector('app-pokemon-icon img')!;
        expect(img.getAttribute('src')).toBe('stand-in/0133/0000/0001/Normal.png');
        expect(cell(el, 'give').querySelector('app-pokemon-icon .shiny')).not.toBeNull();
    });

    it('labels Poké with the coin, the coin hidden from a reader', () => {
        const { el } = render({ give: [{ kind: 'poke', amount: 500 }] });
        const dd = cell(el, 'give').querySelector('dd')!;
        expect(dd.getAttribute('data-kind')).toBe('poke');
        expect(text(dd)).toBe('💰 500 Poké');
        expect(dd.querySelector('.coin')!.getAttribute('aria-hidden')).toBe('true');
    });

    it("labels a count line with the caller's words", () => {
        const { el } = render({ get: [{ kind: 'count', label: '3 more items' }] });
        expect(lines(el, 'get')).toEqual(['3 more items']);
        expect(cell(el, 'get').querySelector('dd')!.getAttribute('data-kind')).toBe('count');
    });

    it('reads an authored line for each empty side', () => {
        const { el } = render();
        expect(lines(el, 'give')).toEqual(['Nothing yet. Pick something from the list']);
        expect(lines(el, 'get')).toEqual(['Nothing yet. What you get shows here']);
    });

    it("reads the caller's own empty lines when given", () => {
        const { el } = render({ emptyGive: 'Nothing on the counter', emptyGet: 'Waiting for an offer' });
        expect(lines(el, 'give')).toEqual(['Nothing on the counter']);
        expect(lines(el, 'get')).toEqual(['Waiting for an offer']);
    });

    it('names the counterparty, or says there is none yet', () => {
        expect(lines(render({ with: 'Swalot' }).el, 'with')).toEqual(['Swalot']);
        expect(lines(render({ with: null }).el, 'with')).toEqual(['No one yet']);
    });

    it.each<TradeSummaryTone>(['idle', 'waiting', 'ready', 'done', 'refused'])(
        'says the %s status in words, with its glyph beside them',
        tone => {
            const { el } = render({ status: { text: `The trade is ${tone}`, tone } });
            const dd = cell(el, 'status').querySelector('dd')!;
            expect(dd.getAttribute('data-tone')).toBe(tone);
            expect(text(dd.querySelector('.status-text'))).toBe(`The trade is ${tone}`);
            const glyph = dd.querySelector('.tone-glyph');
            if (TRADE_SUMMARY_TONE_GLYPH[tone]) {
                expect(text(glyph)).toBe(TRADE_SUMMARY_TONE_GLYPH[tone]);
                expect(glyph!.getAttribute('aria-hidden')).toBe('true');
            } else {
                expect(glyph).toBeNull();
            }
        },
    );

    it('shows the step line only when given one', () => {
        expect(render().el.querySelector('[data-field="step"]')).toBeNull();
        const { el } = render({ step: { index: 2, total: 3, name: 'Choose what you give' } });
        expect(text(el.querySelector('[data-field="step"]'))).toBe('Step 2 of 3: Choose what you give');
    });

    it('holds nothing that takes focus or a press', () => {
        const { el } = render({
            give: [{ kind: 'item', itemId: 'oran_berry', qty: 1 }, { kind: 'poke', amount: 10 }],
            get: [{ kind: 'pokemon', species: 'Eevee', level: 3, portrait: speciesPortrait('Eevee') }],
            with: 'Swalot',
        });
        expect(el.querySelectorAll('button, a, input, select, textarea, [tabindex]')).toHaveLength(0);
    });
});
