import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EmotePreviewComponent } from './emote-preview.component';
import type { EmotePreviewMode } from './emote-preview.component';
import { EmotePreviewArtService } from './emote-preview-art.service';
import type { EmoteSpriteStrip, EmoteStrip } from './emote-preview-art.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { EMOTE_REGISTRY, getEmoteDef } from '../../../../shared/config/emotes/emote-registry';

/**
 * The Wares counter's emote preview (owner playtest 2026-11-21): each kind is
 * drawn as `EmoteStage` will perform it, off a loader stand-in, so what is
 * asserted is the choice of art, its fallback and its motion, not the CDN.
 */
describe('EmotePreviewComponent', () => {
    const strip = (animation: string, frames = 4): EmoteSpriteStrip => ({
        animation,
        url: `cdn/sprites/0025/0000/${animation}-Anim.png`,
        frameW: 40,
        frameH: 56,
        sheetW: 40 * frames,
        sheetH: 56 * 8,
        durations: Array.from({ length: frames }, () => 6),
        // A hop: painted from the top of its tall frame to the feet.
        bounds: { x: 8, y: 0, w: 24, h: 50 },
    });
    const particle: EmoteStrip = {
        url: 'cdn/particle/Emote_Exclaim.None.png',
        frameW: 24,
        frameH: 24,
        sheetW: 24 * 24,
        sheetH: 24,
        durations: Array.from({ length: 24 }, () => 2),
        bounds: { x: 6, y: 1, w: 11, h: 21 },
    };

    let art: {
        spriteStrip: ReturnType<typeof vi.fn>;
        portraitUrl: ReturnType<typeof vi.fn>;
        particle: ReturnType<typeof vi.fn>;
    };
    const reduceMotion = signal(false);
    let animate: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        reduceMotion.set(false);
        art = {
            spriteStrip: vi.fn(async (_speaker: unknown, chain: readonly string[]) => strip(chain[0])),
            portraitUrl: vi.fn(async () => 'cdn/portraits/0025/Happy.png'),
            particle: vi.fn(async () => particle),
        };
        animate = vi.fn(() => ({ cancel: vi.fn() }));
        Object.defineProperty(Element.prototype, 'animate', { value: animate, configurable: true, writable: true });
        TestBed.configureTestingModule({
            imports: [EmotePreviewComponent],
            providers: [
                { provide: EmotePreviewArtService, useValue: art },
                { provide: UiSettingsService, useValue: { reduceMotion } },
            ],
        });
    });

    afterEach(() => {
        delete (Element.prototype as { animate?: unknown }).animate;
    });

    async function render(
        emoteId: string,
        mode: EmotePreviewMode = 'icon',
        speaker: { species: string; shiny?: boolean } | null = { species: 'Pikachu' },
    ): Promise<HTMLElement> {
        const fixture = TestBed.createComponent(EmotePreviewComponent);
        fixture.componentRef.setInput('emoteId', emoteId);
        fixture.componentRef.setInput('mode', mode);
        fixture.componentRef.setInput('speaker', speaker);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it('puts the speaker’s own portrait at the row’s emotion in the bubble', async () => {
        const el = await render('portrait.sad');
        expect(art.portraitUrl).toHaveBeenCalledWith({ species: 'Pikachu' }, 'Sad');
        expect(el.getAttribute('data-emote-art')).toBe('portrait');
        expect(el.querySelector('.bubble img.portrait')!.getAttribute('src')).toBe('cdn/portraits/0025/Happy.png');
        expect(el.querySelector('.glyph')).toBeNull();
    });

    /** Every painted pixel of every frame, inside the strip's view: nothing the box could cut. */
    const uncut = (strips: Element, { bounds }: EmoteStrip) => {
        const [x, y, w, h] = strips.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number);
        expect(x).toBeLessThan(bounds.x);
        expect(y).toBeLessThan(bounds.y);
        expect(x + w).toBeGreaterThan(bounds.x + bounds.w);
        expect(y + h).toBeGreaterThan(bounds.y + bounds.h);
    };

    it('shows no stand-in while the art loads, and the glyph bubble once it has failed', async () => {
        let answer!: (url: string | null) => void;
        art.portraitUrl.mockReturnValue(new Promise(resolve => (answer = resolve)));
        const fixture = TestBed.createComponent(EmotePreviewComponent);
        fixture.componentRef.setInput('emoteId', 'portrait.sad');
        fixture.componentRef.setInput('speaker', { species: 'Pikachu' });
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.getAttribute('data-emote-art')).toBe('loading');
        expect(el.querySelector('.bubble')).toBeNull();

        answer(null);
        await fixture.whenStable();
        fixture.detectChanges();
        expect(el.getAttribute('data-emote-art')).toBe('glyph');
        expect(el.querySelector('.bubble .glyph')!.textContent).toBe(getEmoteDef('portrait.sad')!.glyph);
    });

    it.each(['icon', 'stage'] as const)('plays an animation emote whole on the %s, chain and all, with no bubble', async mode => {
        const el = await render('anim.dance', mode);
        const def = getEmoteDef('anim.dance')!;
        expect(art.spriteStrip).toHaveBeenCalledWith({ species: 'Pikachu' }, [def.anim!.animation, ...def.anim!.degradeTo]);
        expect(el.getAttribute('data-emote-art')).toBe('sprite');
        expect(el.querySelector('.bubble')).toBeNull();
        const body = el.querySelector('.body')!;
        expect(body.querySelector('image')!.getAttribute('href')).toContain('Dance-Anim.png');
        uncut(body, strip('Dance'));
        // One keyframe per frame (and the closing one), stepped, looping.
        expect(animate).toHaveBeenCalledTimes(1);
        const [frames, timing] = animate.mock.calls[0];
        expect(frames).toHaveLength(5);
        expect(timing.iterations).toBe(Infinity);
        // Stepped from frame to frame, and never as a whole: that held the first frame for good.
        expect(timing.easing).toBeUndefined();
        expect((frames as Keyframe[]).slice(0, -1).map(({ easing }) => easing)).toEqual(Array(4).fill('steps(1, end)'));
    });

    it('falls back to the glyph bubble when the body cannot be drawn', async () => {
        art.spriteStrip.mockResolvedValue(null);
        const el = await render('anim.bounce');
        expect(el.getAttribute('data-emote-art')).toBe('glyph');
        expect(el.querySelector('.bubble .glyph')!.textContent).toBe(getEmoteDef('anim.bounce')!.glyph);
    });

    it('stands the speaker’s Idle under a bubble emote on the stage, with a PMD mark beside it', async () => {
        const el = await render('emoji.exclaim', 'stage');
        expect(art.spriteStrip).toHaveBeenCalledWith({ species: 'Pikachu' }, ['Idle']);
        expect(el.querySelector('.overhead .bubble .glyph')!.textContent).toBe('❗');
        expect(art.particle).toHaveBeenCalledWith('Emote_Exclaim.None');
        const mark = el.querySelector('.overhead .particle')!;
        expect(mark.querySelector('image')!.getAttribute('href')).toContain('Emote_Exclaim.None.png');
        uncut(mark, particle);
        // The body's loop and the mark's.
        expect(animate).toHaveBeenCalledTimes(2);
    });

    it.each(EMOTE_REGISTRY.filter(def => def.sheet).map(def => def.id))(
        'plays %s’s own animation on a tile from the start, never its emoji',
        async id => {
            const el = await render(id, 'icon', null);
            expect(el.getAttribute('data-emote-art')).toBe('particle');
            expect(el.querySelector('.glyph')).toBeNull();
            uncut(el.querySelector('.particle')!, particle);
            expect(animate).toHaveBeenCalledTimes(1);
            expect(art.spriteStrip).not.toHaveBeenCalled();
        },
    );

    it('shows a mark’s emoji only when its art does not load', async () => {
        art.particle.mockResolvedValue(null);
        const el = await render('emoji.angry');
        expect(el.getAttribute('data-emote-art')).toBe('glyph');
        expect(el.querySelector('.bubble .glyph')!.textContent).toBe('💢');
    });

    it('stills every loop under reduced motion, on the middle frame', async () => {
        reduceMotion.set(true);
        const el = await render('emoji.exclaim', 'stage');
        expect(animate).not.toHaveBeenCalled();
        expect(el.querySelector<SVGElement>('.particle image')!.style.transform).toBe('translate(-288px, 0px)');
        expect(el.querySelector<SVGElement>('.body image')!.style.transform).toMatch(/^translate\(-?0px, 0px\)$/);
    });

    it('plays under reduced motion once it is asked to', async () => {
        reduceMotion.set(true);
        const fixture = TestBed.createComponent(EmotePreviewComponent);
        for (const [key, value] of Object.entries({ emoteId: 'emoji.exclaim', mode: 'stage', speaker: { species: 'Pikachu' } })) fixture.componentRef.setInput(key, value);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).classList).not.toContain('pops');
        fixture.componentRef.setInput('play', true);
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).classList).toContain('pops');
        expect(animate).toHaveBeenCalledTimes(2);
    });

    it.each([['stage', true], ['icon', false]] as const)('shows the glyph bubble town would where the Pokémon has none of the animations (%s)', async (mode, body) => {
        art.spriteStrip.mockResolvedValue(strip('Idle'));
        const el = await render('anim.dance', mode);
        expect(el.getAttribute('data-emote-art')).toBe('glyph');
        expect(el.querySelector('.bubble .glyph')!.textContent).toBe(getEmoteDef('anim.dance')!.glyph);
        expect(!!el.querySelector('.body')).toBe(body);
    });

    it('waits for the save to name a speaker, and draws nothing in its place', async () => {
        const el = await render('portrait.happy', 'icon', null);
        expect(art.portraitUrl).not.toHaveBeenCalled();
        expect(el.getAttribute('data-emote-art')).toBe('loading');
        expect(el.querySelector('.bubble')).toBeNull();
    });

    it('is decoration to a screen reader: the shop says it in words', async () => {
        const el = await render('portrait.happy');
        expect(el.getAttribute('aria-hidden')).toBe('true');
    });
});
