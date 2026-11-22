import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EmotePreviewComponent } from './emote-preview.component';
import type { EmotePreviewMode } from './emote-preview.component';
import { EmotePreviewArtService } from './emote-preview-art.service';
import type { EmoteParticleStrip, EmoteSpriteStrip } from './emote-preview-art.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { getEmoteDef } from '../../../../shared/config/emotes/emote-registry';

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
        durations: Array.from({ length: frames }, () => 6),
    });
    const particle: EmoteParticleStrip = {
        url: 'cdn/particle/Emote_Exclaim.None.png',
        frameW: 24,
        frameH: 24,
        frames: 24,
        cycleMs: 800,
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
            particle: vi.fn(() => particle),
        };
        animate = vi.fn(() => ({ cancel: vi.fn() }));
        Object.defineProperty(HTMLElement.prototype, 'animate', { value: animate, configurable: true, writable: true });
        TestBed.configureTestingModule({
            imports: [EmotePreviewComponent],
            providers: [
                { provide: EmotePreviewArtService, useValue: art },
                { provide: UiSettingsService, useValue: { reduceMotion } },
            ],
        });
    });

    afterEach(() => {
        delete (HTMLElement.prototype as { animate?: unknown }).animate;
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

    it('shows the glyph bubble while a portrait loads and when it never does, as the scene does', async () => {
        art.portraitUrl.mockResolvedValue(null);
        const el = await render('portrait.sad');
        expect(el.getAttribute('data-emote-art')).toBe('glyph');
        expect(el.querySelector('.bubble .glyph')!.textContent).toBe(getEmoteDef('portrait.sad')!.glyph);
    });

    it('plays an animation emote on the body, chain and all, with no bubble', async () => {
        const el = await render('anim.dance', 'stage');
        const def = getEmoteDef('anim.dance')!;
        expect(art.spriteStrip).toHaveBeenCalledWith({ species: 'Pikachu' }, [def.anim!.animation, ...def.anim!.degradeTo]);
        expect(el.getAttribute('data-emote-art')).toBe('sprite');
        expect(el.querySelector('.bubble')).toBeNull();
        const body = el.querySelector<HTMLElement>('.sprite.body')!;
        expect(body.style.backgroundImage).toContain('Dance-Anim.png');
        expect(body.style.width).toBe('40px');
        // One keyframe per frame (and the closing one), stepped, looping.
        expect(animate).toHaveBeenCalledTimes(1);
        const [frames, timing] = animate.mock.calls[0];
        expect(frames).toHaveLength(5);
        expect(timing).toMatchObject({ iterations: Infinity, easing: 'steps(1, end)' });
    });

    it('draws an animation emote as its middle frame on a tile', async () => {
        const el = await render('anim.bounce');
        const sprite = el.querySelector<HTMLElement>('.frame .sprite')!;
        expect(sprite.style.backgroundPosition).toBe('-80px 0px');
        expect(animate).not.toHaveBeenCalled();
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
        const mark = el.querySelector<HTMLElement>('.overhead .particle')!;
        expect(mark.style.backgroundImage).toContain('Emote_Exclaim.None.png');
        // The body's loop and the mark's.
        expect(animate).toHaveBeenCalledTimes(2);
    });

    it('draws no PMD mark on a tile, and loads no body there for a bubble emote', async () => {
        const el = await render('emoji.exclaim');
        expect(el.querySelector('.particle')).toBeNull();
        expect(art.spriteStrip).not.toHaveBeenCalled();
        expect(el.querySelector('.bubble .glyph')!.textContent).toBe('❗');
    });

    it('stills every loop under reduced motion', async () => {
        reduceMotion.set(true);
        const el = await render('emoji.exclaim', 'stage');
        expect(animate).not.toHaveBeenCalled();
        expect(el.querySelector<HTMLElement>('.particle')!.style.backgroundPosition).toBe('-288px 0px');
    });

    it('loads nothing before the save names a speaker, and draws the glyph bubble', async () => {
        const el = await render('portrait.happy', 'icon', null);
        expect(art.portraitUrl).not.toHaveBeenCalled();
        expect(el.querySelector('.bubble .glyph')).not.toBeNull();
    });

    it('is decoration to a screen reader: the shop says it in words', async () => {
        const el = await render('portrait.happy');
        expect(el.getAttribute('aria-hidden')).toBe('true');
    });
});
