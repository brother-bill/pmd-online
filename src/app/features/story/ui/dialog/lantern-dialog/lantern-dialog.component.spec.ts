import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { LanternWall, LanternWord, StoryLantern } from '@singularity/pmd-contracts';
import { enText } from '../../../../../../testing/en-pack';
import { townsfolkLanterns } from '../../../config/lantern-townsfolk.config';
import { canWriteLantern } from '../../../lib/lantern-wall';
import { LanternWallService, type LanternWriteOutcome } from '../../../services/lantern-wall.service';
import { StoryStateService } from '../../../services/story-state.service';
import { LanternDialogComponent } from './lantern-dialog.component';

/**
 * The lantern wall's panel and picker (doc 92 §2.5): the wall read as text,
 * the once-a-day write, and the picker's two pages, by click and by key.
 */

const trans = {
    instant: (key: string, params?: Record<string, string | number>) => {
        let text: string;
        try {
            text = enText(key);
        } catch {
            return key;
        }
        return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(params?.[name] ?? ''));
    },
};

const TODAY = '2026-12-16';

interface Arrange {
    mode?: 'wall' | 'pick';
    own?: StoryLantern | null;
    server?: LanternWall | null;
}

async function setup(arrange: Arrange = {}) {
    let own = arrange.own ?? null;
    const write = vi.fn(async (word: LanternWord): Promise<LanternWriteOutcome> => {
        if (!canWriteLantern(own, TODAY)) return 'once-a-day';
        own = { word, writtenAt: `${TODAY}T12:00:00.000Z`, dayKey: TODAY };
        return 'written';
    });
    const wall = vi.fn(async () => arrange.server ?? null);
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [LanternDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close } },
            { provide: DIALOG_DATA, useValue: { mode: arrange.mode ?? 'wall' } },
            { provide: TranslationService, useValue: trans },
            {
                provide: LanternWallService,
                useValue: {
                    today: () => TODAY,
                    own: async () => own,
                    townsfolk: async () => townsfolkLanterns({ act2: true, act4: false, savings: null, kecleonDinner: false }),
                    wall,
                    write,
                },
            },
            {
                provide: StoryStateService,
                useValue: { storyParams: async () => ({ nib: 'Nib' }), cast: async () => null },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(LanternDialogComponent);
    fixture.detectChanges();
    await fixture.componentInstance.loaded;
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = (selector: string) => [...el.querySelectorAll(selector)].map(node => node.textContent?.replace(/\s+/g, ' ').trim());
    const button = (label: string) =>
        [...el.querySelectorAll<HTMLButtonElement>('[pmdDialogFooter] button, .actions button')].find(b => b.textContent?.trim() === label)!;
    const options = () => [...el.querySelectorAll<HTMLButtonElement>('lib-game-menu button')];
    const option = (label: string) => options().find(b => b.textContent?.includes(label))!;
    const settle = async () => {
        await new Promise(resolve => setTimeout(resolve));
        fixture.detectChanges();
    };
    return { fixture, el, text, button, options, option, settle, write, wall, close };
}

describe('LanternDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it("reads the wall as text: yours first, the town's with their names, the others' with none, and the count", async () => {
        const h = await setup({
            own: { word: 'blue-step', writtenAt: '2026-12-15T12:00:00.000Z', dayKey: '2026-12-15' },
            server: { dayKey: TODAY, lanterns: [{ word: 'warm-kitchen' }], lit: 214, nextRollAt: '' },
        });
        const rows = h.text('.rows li');
        expect(rows[0]).toContain('Yours: the blue step');
        expect(rows).toContain('Munchlax: the last rice ball');
        expect(rows).toContain('Manaphy: MANAPHY');
        expect(rows.at(-1)).toBe('A lantern: a warm kitchen');
        expect(h.text('.lit')).toEqual(['214 lanterns lit this season']);
        expect(h.button('Write a new lantern').disabled).toBe(false);
    });

    it('with no answer from the server, is the town and yours, with no count and no error', async () => {
        const h = await setup({ server: null });
        expect(h.text('.rows li')).toHaveLength(9);
        expect(h.el.querySelector('.lit')).toBeNull();
        expect(h.button('Write your lantern').disabled).toBe(false);
    });

    it('on a day already written, the button is disabled and a line says why', async () => {
        const h = await setup({ own: { word: 'dusk', writtenAt: `${TODAY}T08:00:00.000Z`, dayKey: TODAY } });
        expect(h.button('Write a new lantern').disabled).toBe(true);
        expect(h.text('.once')).toEqual(['Your lantern is lit for tonight. Write another tomorrow.']);
    });

    it('writes from the wall: a heading, then a word; the wall shows it as yours and the dialog closes with it', async () => {
        const h = await setup();
        h.button('Write your lantern').click();
        h.fixture.detectChanges();
        expect(h.options().map(b => b.textContent?.trim())).toEqual([
            'Things kept',
            'Food',
            'Places',
            'Sounds and light',
            'Days',
            'Bonds',
        ]);
        h.option('Places').click();
        h.fixture.detectChanges();
        expect(h.options()).toHaveLength(8);
        h.option('the blue step').click();
        await h.settle();
        expect(h.write).toHaveBeenCalledWith('blue-step');
        expect(h.text('.rows li')[0]).toContain('Yours: the blue step');
        expect(h.text('.notice')).toEqual(['Your lantern is lit: the blue step.']);
        expect(h.button('Write a new lantern').disabled).toBe(true);
        h.button('Close').click();
        expect(h.close).toHaveBeenCalledWith('blue-step');
    });

    it('marks the heading and the word of the current lantern, in words as well as on screen', async () => {
        const h = await setup({ mode: 'pick', own: { word: 'dusk', writtenAt: '2026-12-15T12:00:00.000Z', dayKey: '2026-12-15' } });
        const heading = h.option('Sounds and light');
        expect(heading.textContent).toContain('Your lantern is here');
        expect(heading.getAttribute('aria-label')).toBe('Sounds and light, Your lantern is here');
        heading.click();
        h.fixture.detectChanges();
        const word = h.option('dusk');
        expect(word.getAttribute('aria-label')).toBe('dusk, Your lantern');
        expect(word.textContent).toContain('Your lantern');
    });

    it('from the festival, picking writes and closes with the word', async () => {
        const h = await setup({ mode: 'pick' });
        expect(h.el.querySelector('.rows')).toBeNull();
        h.option('Bonds').click();
        h.fixture.detectChanges();
        h.option('(left blank)').click();
        await h.settle();
        expect(h.write).toHaveBeenCalledWith('blank');
        expect(h.close).toHaveBeenCalledWith('blank');
    });

    it('from the festival, Back from the headings closes and writes nothing', async () => {
        const h = await setup({ mode: 'pick' });
        h.button('Back').click();
        expect(h.close).toHaveBeenCalledWith(null);
        expect(h.write).not.toHaveBeenCalled();
    });

    it('Back steps words → headings → the wall', async () => {
        const h = await setup();
        h.button('Write your lantern').click();
        h.fixture.detectChanges();
        h.option('Food').click();
        h.fixture.detectChanges();
        h.button('Back').click();
        h.fixture.detectChanges();
        expect(h.options().map(b => b.textContent?.trim())[0]).toBe('Things kept');
        h.button('Back').click();
        h.fixture.detectChanges();
        expect(h.el.querySelector('.rows')).not.toBeNull();
        expect(h.close).not.toHaveBeenCalled();
    });

    it('Enter and Space press the footer buttons (keyboard parity)', async () => {
        const h = await setup();
        expect(pressActivationKey(h.button('Write your lantern'), 'Enter')).toBe(true);
        h.fixture.detectChanges();
        expect(h.options().length).toBe(6);
        expect(pressActivationKey(h.button('Close'), ' ')).toBe(true);
        expect(h.close).toHaveBeenCalledWith(null);
    });

    it('reads the server only at the wall, never from the festival offer', async () => {
        const atWall = await setup();
        expect(atWall.wall).toHaveBeenCalledTimes(1);
        TestBed.resetTestingModule();
        const atFestival = await setup({ mode: 'pick' });
        expect(atFestival.wall).not.toHaveBeenCalled();
    });
});
