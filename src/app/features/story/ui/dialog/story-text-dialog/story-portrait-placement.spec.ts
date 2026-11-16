import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY } from 'rxjs';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { PortraitVariant } from '../../../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { PortraitLoaderService } from '../../../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { pickPortraitFace } from '../../../../../shared/lib/dungeon/dungeon-player/portrait-face';
import { StoryTextDialogComponent } from './story-text-dialog.component';
import type { StoryTextData } from './story-text-dialog.component';
import type { StoryPortraitRoom } from './story-portrait-placement';
import { STORY_PORTRAIT, placeStoryPortrait } from './story-portrait-placement';
import { FakeMediaMatcher } from '../../../../../../testing/fake-media-matcher';
import { UI_PHONE_LAYOUT_QUERY } from '../../../../../shared/config/ui-scale.config';

/**
 * Owner, 2026-10-05: "on mobile portrait, maybe others too, when a text
 * dialog takes up too much height, the player portrait ends up
 * disappearing." The face floats 96px over a bottom-pinned box; a tall box
 * carried it off the top of the screen.
 *
 * Widths below are the box's content column in design px, as the dialog
 * really lays it out (640px box, 6px border, 20px padding, 18px scroll
 * gutter; `max-width: (100dvw - 64px) / magnification`):
 * - 1280x720, magnification 2: 608 - 12 - 40 - 18 = 538
 * - 390x844 (iPhone 13 Pro portrait), magnification 1.17: 278.6 - 70 = 208.6
 * - the same phone at the 2x UI-scale preference, magnification 2.34: 69
 */
const DESKTOP_720P = 538;
const PHONE_PORTRAIT = 208.6;
const PHONE_PORTRAIT_2X = 69;

function room(over: Partial<StoryPortraitRoom>): StoryPortraitRoom {
    return { clearanceAbove: 100, contentWidth: DESKTOP_720P, labelWidth: 0, ...over };
}

describe('placeStoryPortrait — where the speaker face goes', () => {
    it('keeps today’s placement above the box whenever the face fits there', () => {
        for (const contentWidth of [DESKTOP_720P, PHONE_PORTRAIT, PHONE_PORTRAIT_2X]) {
            expect(placeStoryPortrait(room({ contentWidth, clearanceAbove: 140 }))).toEqual({
                mode: 'above',
                size: STORY_PORTRAIT.size,
            });
        }
        // Exactly touching the safe top still fits.
        expect(placeStoryPortrait(room({ clearanceAbove: 0 })).mode).toBe('above');
    });

    it('docks it inside the box, full size, when it does not fit and the box is wide', () => {
        expect(placeStoryPortrait(room({ clearanceAbove: -1 }))).toEqual({
            mode: 'docked',
            size: 80,
        });
    });

    it('shrinks a docked face before the text column gets too narrow', () => {
        // The portrait phone: 80 would leave 116px of text, so the face drops to 56.
        expect(
            placeStoryPortrait(room({ clearanceAbove: -30, contentWidth: PHONE_PORTRAIT })),
        ).toEqual({ mode: 'docked', size: 56 });
        // Narrower still: 56 leaves 112, so 44.
        expect(placeStoryPortrait(room({ clearanceAbove: -30, contentWidth: 180 }))).toEqual({
            mode: 'docked',
            size: 44,
        });
    });

    it('counts the name label, which sits under the face, in the column it needs', () => {
        // A label wider than the face is the column: shrinking the face under
        // it buys the text nothing, so the first size that fits is kept.
        const placement = placeStoryPortrait(
            room({ clearanceAbove: -30, contentWidth: PHONE_PORTRAIT, labelWidth: 70 }),
        );
        expect(placement).toEqual({ mode: 'docked', size: 56 });
        expect(
            PHONE_PORTRAIT - Math.max(placement.size, 70) - STORY_PORTRAIT.dockGap,
        ).toBeGreaterThanOrEqual(STORY_PORTRAIT.minTextWidth);
    });

    it('stacks it over the text when even the smallest column would starve the line', () => {
        expect(
            placeStoryPortrait(room({ clearanceAbove: -200, contentWidth: PHONE_PORTRAIT_2X })),
        ).toEqual({ mode: 'stacked', size: 44 });
    });

    it('never draws a face under 40px, at any width', () => {
        for (let contentWidth = 0; contentWidth <= 700; contentWidth += 7) {
            for (const labelWidth of [0, 50, 120]) {
                const { size } = placeStoryPortrait(
                    room({ clearanceAbove: -1, contentWidth, labelWidth }),
                );
                expect(size).toBeGreaterThanOrEqual(STORY_PORTRAIT.minSize);
            }
        }
    });

    it('a face already inside stays inside, even where it would now fit above', () => {
        expect(placeStoryPortrait(room({ clearanceAbove: 500 }), 'docked').mode).toBe('docked');
        expect(
            placeStoryPortrait(room({ clearanceAbove: 500, contentWidth: 69 }), 'stacked').mode,
        ).toBe('stacked');
    });
});

/**
 * The wiring: the rule is applied to the DOM, on the line it is decided for,
 * and the speaker's run is what it sticks to. jsdom lays nothing out, so the
 * client rects are stubbed — the dialog at magnification 2, its face's top
 * edge at `faceTop`.
 */
describe('the story box applies the placement', () => {
    const variant: PortraitVariant = { id: '0000', path: '0000', traits: ['Normal'] };
    const BIDOOF = { dexNo: 399, name: 'Bidoof' };
    const HERO = { dexNo: 1, name: 'Bulbasaur' };
    const geometry = { faceTop: 200 };

    function rect(top: number, width: number, height: number): DOMRect {
        return {
            x: 0,
            y: top,
            top,
            left: 0,
            right: width,
            bottom: top + height,
            width,
            height,
            toJSON: () => ({}),
        };
    }

    function stubLayout(): void {
        const zoom = 2;
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
            this: Element,
        ) {
            const el = this as HTMLElement;
            if (el.classList.contains('portrait')) {
                const size =
                    parseFloat(
                        el.closest<HTMLElement>('.story-body')!.style.getPropertyValue(
                            '--story-portrait-size',
                        ),
                    ) || STORY_PORTRAIT.size;
                return rect(0, size * zoom, size * zoom);
            }
            if (el.classList.contains('portrait-frame')) return rect(geometry.faceTop, 0, 0);
            if (el.classList.contains('story-body')) return rect(400, DESKTOP_720P * zoom, 100);
            if (el.classList.contains('frame-body')) return rect(400, DESKTOP_720P * zoom, 100);
            return rect(0, 0, 0);
        });
    }

    function render(lines: StoryTextData['lines'], media = new FakeMediaMatcher()) {
        TestBed.configureTestingModule({
            imports: [StoryTextDialogComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: { lines } satisfies StoryTextData },
                { provide: DialogRef, useValue: { close: () => undefined, keydownEvents: EMPTY } },
                {
                    provide: PortraitLoaderService,
                    useValue: {
                        peekFace: (_id: string, _coat: unknown, emotion?: string) =>
                pickPortraitFace({ id: '', default_variant: '0000', variants: { '0000': variant } }, undefined, emotion),
                        isImageCached: () => true,
                        buildImageUrl: () => 'blob:face',
                        getFace: async (_id: string, _coat: unknown, emotion?: string) =>
                pickPortraitFace({ id: '', default_variant: '0000', variants: { '0000': variant } }, undefined, emotion),
                        preloadTraits: async () => undefined,
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                media.provider(),
            ],
        });
        const fixture = TestBed.createComponent(StoryTextDialogComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const body = (): HTMLElement => host.querySelector<HTMLElement>('.story-body')!;
        return {
            host,
            fixture,
            mode(): string {
                if (body().classList.contains('portrait-compact')) return 'compact';
                if (body().classList.contains('portrait-docked')) return 'docked';
                if (body().classList.contains('portrait-stacked')) return 'stacked';
                return 'above';
            },
            size(): string {
                return body().style.getPropertyValue('--story-portrait-size');
            },
            /** Skip the crawl, then advance. */
            readLine(): void {
                for (let i = 0; i < 2; i++) {
                    host.querySelector<HTMLElement>('.story-box')!.click();
                    fixture.detectChanges();
                }
            },
        };
    }

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
        geometry.faceTop = 200;
    });

    it('docks on the line whose face would leave the screen, and holds for that speaker', () => {
        stubLayout();
        const box = render([
            { text: 'A short line.', speaker: BIDOOF },
            { text: 'A long line that would lift the face away.', speaker: BIDOOF },
            { text: 'Short again.', speaker: BIDOOF },
            { text: 'Someone new.', speaker: HERO },
        ]);
        expect(box.mode()).toBe('above');
        expect(box.size()).toBe('');

        geometry.faceTop = -20;
        box.readLine();
        expect(box.mode()).toBe('docked');
        expect(box.size()).toBe('80px');

        // The same speaker's next line would fit above again — and the face
        // stays docked rather than hopping out and back.
        geometry.faceTop = 200;
        box.readLine();
        expect(box.mode()).toBe('docked');

        // A new speaker is a new run: judged afresh, and it fits.
        box.readLine();
        expect(box.mode()).toBe('above');
        expect(box.size()).toBe('');
    });

    it('is the compact box on a phone: one line, the face docked small from the first line', () => {
        stubLayout();
        const media = new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: true });
        // A face that fits above with room to spare: a phone docks it anyway.
        geometry.faceTop = 500;
        const box = render(
            [
                { text: 'A short line.', speaker: BIDOOF },
                { text: 'Someone new.', speaker: HERO },
            ],
            media,
        );
        expect(box.host.querySelector('.story-box')!.classList).toContain('compact');
        expect(box.mode()).toBe('compact');
        expect(box.size()).toBe(`${STORY_PORTRAIT.compactSize}px`);
        // A new speaker is no new judgement on a phone.
        box.readLine();
        expect(box.mode()).toBe('compact');

        // Turned into something that is not a phone: the box is judged afresh.
        media.set(UI_PHONE_LAYOUT_QUERY, false);
        box.fixture.detectChanges();
        expect(box.host.querySelector('.story-box')!.classList).not.toContain('compact');
        expect(box.mode()).toBe('above');
        expect(box.size()).toBe('');
    });

    it('keeps the typed text the only text in the box while it reserves the whole line', () => {
        stubLayout();
        const box = render([{ text: 'Find the [item]Oran Berry[/item] for me!', speaker: BIDOOF }]);
        const sizer = box.host.querySelector<HTMLElement>('.story-line-sizer')!;
        expect(sizer.getAttribute('data-text')).toBe('Find the Oran Berry for me!');
        expect(sizer.getAttribute('aria-hidden')).toBe('true');
        // Nothing has typed yet: the reserved line is not text anyone reads.
        expect(box.host.textContent).not.toContain('Oran Berry');
    });
});
