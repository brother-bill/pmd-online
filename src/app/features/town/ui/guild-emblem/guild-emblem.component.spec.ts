import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GUILD_EMBLEM_COLORS, GUILD_EMBLEM_SHAPES, GUILD_EMBLEM_SYMBOLS, type GuildEmblem } from '@singularity/pmd-contracts';
import {
    GUILD_EMBLEM_COLOR_FILLS,
    GUILD_EMBLEM_SHAPE_PATHS,
    GUILD_EMBLEM_SYMBOL_PATHS,
} from '../../config/guild-emblem-art';
import { enText } from '../../../../../testing/en-pack';
import { GuildEmblemComponent } from './guild-emblem.component';
import { GuildEmblemSheetService } from './guild-emblem-sheet.service';
import { emblemLabel, guildLabel } from './guild-emblem-text';

/**
 * A guild's emblem is drawn from part ids, never an uploaded image (doc 87
 * §6, `GuildEmblemSchema`): the pixel art once its strips load, the vector
 * stand-in until then.
 */

const text = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
};

function render(emblem: GuildEmblem, label = '') {
    TestBed.configureTestingModule({ imports: [GuildEmblemComponent] });
    const fixture = TestBed.createComponent(GuildEmblemComponent);
    fixture.componentRef.setInput('emblem', emblem);
    fixture.componentRef.setInput('label', label);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

describe('the guild emblem', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('has art for every part the contract lists, and nothing it does not', () => {
        expect(Object.keys(GUILD_EMBLEM_SHAPE_PATHS).sort()).toEqual([...GUILD_EMBLEM_SHAPES].sort());
        expect(Object.keys(GUILD_EMBLEM_SYMBOL_PATHS).sort()).toEqual([...GUILD_EMBLEM_SYMBOLS].sort());
        expect(Object.keys(GUILD_EMBLEM_COLOR_FILLS).sort()).toEqual([...GUILD_EMBLEM_COLORS].sort());
        for (const path of [...Object.values(GUILD_EMBLEM_SHAPE_PATHS), ...Object.values(GUILD_EMBLEM_SYMBOL_PATHS)]) {
            expect(path).toMatch(/^M[\d.\s MLHVCQAZ-]+Z$/);
        }
        for (const fill of Object.values(GUILD_EMBLEM_COLOR_FILLS)) expect(fill).toMatch(/^#[0-9a-f]{6}$/);
        // Twelve colors, twelve different swatches.
        expect(new Set(Object.values(GUILD_EMBLEM_COLOR_FILLS)).size).toBe(GUILD_EMBLEM_COLORS.length);
    });

    it('draws the shape in the primary color and the symbol in the secondary', () => {
        const el = render({ shape: 'hexagon', symbol: 'bolt', primary: 'teal', secondary: 'ivory' });
        const [shape, symbol] = [...el.querySelectorAll('path')];
        expect(shape!.getAttribute('d')).toBe(GUILD_EMBLEM_SHAPE_PATHS.hexagon);
        expect(shape!.getAttribute('fill')).toBe(GUILD_EMBLEM_COLOR_FILLS.teal);
        expect(symbol!.getAttribute('d')).toBe(GUILD_EMBLEM_SYMBOL_PATHS.bolt);
        expect(symbol!.getAttribute('fill')).toBe(GUILD_EMBLEM_COLOR_FILLS.ivory);
        // Both outlined, so a symbol the shape's own color still shows.
        expect(shape!.getAttribute('stroke')).toBe(symbol!.getAttribute('stroke'));
    });

    it('carries the symbol to the frame middle in the vector stand-in too', () => {
        const star = render({ shape: 'star', symbol: 'moon', primary: 'teal', secondary: 'ivory' });
        expect(star.querySelectorAll('path')[1]!.getAttribute('transform')).toBe('translate(0 3)');
        TestBed.resetTestingModule();
        const pennant = render({ shape: 'pennant', symbol: 'moon', primary: 'teal', secondary: 'ivory' });
        expect(pennant.querySelectorAll('path')[1]!.getAttribute('transform')).toBe('translate(0 -4)');
        TestBed.resetTestingModule();
        const circle = render({ shape: 'circle', symbol: 'moon', primary: 'teal', secondary: 'ivory' });
        expect(circle.querySelectorAll('path')[1]!.hasAttribute('transform')).toBe(false);
    });

    it('draws the pixel art once the strips are ready, the symbol offset on its frame, under the same name', () => {
        const asked: unknown[][] = [];
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: GuildEmblemSheetService,
                    useValue: {
                        ready: signal(true),
                        part: (...args: unknown[]) => {
                            asked.push(args);
                            return `data:image/png;base64,${args.join('-')}`;
                        },
                    },
                },
            ],
        });
        const el = render({ shape: 'pennant', symbol: 'compass', primary: 'navy', secondary: 'gold' }, 'Emblem');
        const svg = el.querySelector('svg')!;
        // No box measured in jsdom: the small art.
        expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
        expect(svg.getAttribute('aria-label')).toBe('Emblem');
        expect(el.querySelectorAll('path')).toHaveLength(0);
        const [shape, symbol] = [...el.querySelectorAll('image')];
        expect(shape!.getAttribute('href')).toBe('data:image/png;base64,shapes-5-24-navy');
        expect(symbol!.getAttribute('href')).toBe('data:image/png;base64,symbols-11-24-gold');
        expect(shape!.getAttribute('y')).toBe('0');
        expect(symbol!.getAttribute('y')).toBe('-1');
        expect(asked).toEqual([['shapes', 5, 24, 'navy'], ['symbols', 11, 24, 'gold']]);
    });

    it('keeps the vector stand-in when a part cannot be drawn', () => {
        TestBed.configureTestingModule({
            providers: [{ provide: GuildEmblemSheetService, useValue: { ready: signal(true), part: () => null } }],
        });
        const el = render({ shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' });
        expect(el.querySelectorAll('image')).toHaveLength(0);
        expect(el.querySelectorAll('path')).toHaveLength(2);
    });

    it('is a named picture with a label, and decoration without one', () => {
        const named = render({ shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' }, 'Emblem');
        expect(named.querySelector('svg')!.getAttribute('role')).toBe('img');
        expect(named.querySelector('svg')!.getAttribute('aria-label')).toBe('Emblem');
        TestBed.resetTestingModule();
        const plain = render({ shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' });
        expect(plain.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
        expect(plain.querySelector('svg')!.hasAttribute('role')).toBe(false);
    });

    it('spells the emblem and the guild out in words', () => {
        expect(emblemLabel(text, { shape: 'star', symbol: 'moon', primary: 'violet', secondary: 'ivory' })).toBe('Emblem: Star in Violet, Moon in Ivory');
        expect(guildLabel(text, { name: 'Lamp Bearers', tag: 'LAMP' })).toBe('Lamp Bearers [LAMP]');
    });
});
