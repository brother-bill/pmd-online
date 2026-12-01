import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dialogDirs, dialogLabel } from '../../../../../testing/dialog-dirs';
import { join } from 'node:path';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../../testing/en-pack';
import { PmdDialogFrameComponent } from './pmd-dialog-frame.component';

/**
 * Who gets the height (playtest 2026-09-12: "usually scrollable lists are
 * only showing 1 item in this space which is really bad").
 *
 * The frame is a flex column of three regions, and the rule is that the
 * BODY is the one that grows while the chrome yields. jsdom has no layout,
 * so — exactly as `dialog-scroll-ownership.spec.ts` does for the scroll
 * contract — this proves the structure that makes the rule true rather
 * than measuring pixels:
 *
 * 1. Head and foot are real frame-owned regions. Projected chrome lands
 *    inside them, in frame order, and an unused region has nothing in it,
 *    so it collapses without an `:empty` rule anyone has to remember.
 * 2. Those regions are content-sized (`flex-basis: auto`), never shrink
 *    below their content (`flex-shrink: 0`), and are CAPPED. The cap is
 *    what turns "the body should get the space" from a hope into
 *    arithmetic: 30dvh + 30dvh of chrome against the frame's own 92dvh
 *    leaves the body ~32dvh whatever a consumer projects. Each region has
 *    its own cap rule, so the foot's can come down alone (#3392).
 * 3. The body keeps the zero flex-basis that makes it take all of the rest.
 * 4. Inside a dialog the header X is a fourth child, after the foot and in
 *    neither chrome region: it is positioned over the corner, so it costs
 *    the body nothing.
 *
 * The measured before/after that motivated this is in the job handoff; the
 * short version is Kangaskhan storage on a landscape phone, where a 91px
 * footer sat over a 122px body and the vault list showed no rows at all.
 *
 * Why the foot's cap is still 30dvh after the footer sweep. The tallest state
 * of each footer, measured 2026-11-04 on the e2e build at 2560x1440 and at
 * 844x390, in English unless named:
 *
 * | dialog, state                                       | 2560x1440 | 844x390 |
 * |-----------------------------------------------------|-----------|---------|
 * | visit, signed out in an account home, notice up     | 21.5dvh   | 29.9dvh |
 * | the same in Spanish                                 | 22.4dvh   | 31dvh   |
 * | the same in Japanese                                | 36dvh     | 50dvh   |
 * | Kecleon shops, Refresh's notice up                  | 14.4dvh   | 19.9dvh |
 * | Kangaskhan storage                                  | 9.3dvh    | 12.8dvh |
 * | Play Yard, chess in play (15dvh in Japanese, phone) | 8.1dvh    | 11.2dvh |
 * | Spinda's lobby, seated at the table                 | 7.6dvh    | 10.5dvh |
 *
 * The visit dialog's English footer on the phone is the figure that sets
 * the cap: 29.9dvh, plus a margin, comes out above 30dvh, which the cap must
 * never pass. Spanish and Japanese are already clipped there, Go home
 * included. So the foot's figure below stays at 30dvh until that footer
 * shrinks.
 */

/** The foot's cap, in dvh. Lower it when the footers allow it; never raise it. */
const FOOT_CAP_DVH = 30;

// Specs are bundled for the browser but execute in Node, so reach process
// via globalThis — a bare `process` fails the bundle step.
const APP_ROOT = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const DIALOG_DIR = join(APP_ROOT, 'src/app/shared/components/dialog');

const FRAME_SOURCE = readFileSync(
    join(DIALOG_DIR, 'pmd-dialog-frame/pmd-dialog-frame.component.ts'),
    'utf8',
);

/** All dialog component sources, recursively. */
function dialogComponentFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) out.push(...dialogComponentFiles(full));
        else if (entry.endsWith('.component.ts')) out.push(full);
    }
    return out;
}

describe('dialog chrome budget', () => {
    // Both slots filled. NOT behind an `@if` — projection only sees
    // top-level nodes, so a footer inside a control-flow block silently
    // lands in the body instead (the constraint the dungeon gate's confirm
    // panel is written around).
    @Component({
        standalone: true,
        imports: [PmdDialogFrameComponent],
        template: `
            <app-pmd-dialog-frame title="Kangaskhan Storage">
                <div class="tabs" pmdDialogHeader>tabs</div>
                <p class="content">body</p>
                <div class="hint" pmdDialogFooter>hint</div>
                <button class="leave" type="button" pmdDialogFooter>Leave</button>
            </app-pmd-dialog-frame>
        `,
    })
    class HostComponent {}

    /** A dialog that is all body — neither slot used, no title. */
    @Component({
        standalone: true,
        imports: [PmdDialogFrameComponent],
        template: `
            <app-pmd-dialog-frame>
                <p class="content">body</p>
            </app-pmd-dialog-frame>
        `,
    })
    class BareHostComponent {}

    function render(host: typeof HostComponent | typeof BareHostComponent = HostComponent) {
        const fixture = TestBed.createComponent(host);
        fixture.detectChanges();
        const frame: HTMLElement =
            fixture.nativeElement.querySelector('app-pmd-dialog-frame');
        return {
            frame,
            head: frame.querySelector<HTMLElement>('.frame-head')!,
            shell: frame.querySelector<HTMLElement>('.frame-body-shell')!,
            body: frame.querySelector<HTMLElement>('.frame-body')!,
            foot: frame.querySelector<HTMLElement>('.frame-foot')!,
            close: frame.querySelector<HTMLElement>('[data-pmd-frame-close]'),
        };
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [HostComponent, BareHostComponent],
            // Inside a dialog, as every consumer is, so the X renders too.
            providers: [
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: TranslationService, useValue: { instant: enInstant } },
            ],
        }).compileComponents();
    });

    it('projects chrome into frame-owned regions, head then body then foot, then the X', () => {
        const { frame, head, shell, body, foot, close } = render();
        expect(close).not.toBeNull();
        const band = frame.querySelector<HTMLElement>('.frame-head-band')!;
        expect(band.getAttribute('aria-hidden')).toBe('true');
        // The column (and its shell) wrap the three regions: no boxes off a
        // phone (display: contents), the one scroller on one (fill mode).
        const column = frame.querySelector<HTMLElement>('.frame-column')!;
        expect(Array.from(frame.children)).toEqual([frame.querySelector('.frame-column-shell'), close]);
        expect(Array.from(column.children)).toEqual([head, band, shell, foot]);
        expect(shell.contains(body)).toBe(true);
        // The title the frame renders itself and the projected header share
        // one region…
        expect(head.querySelector('.frame-title')!.textContent).toContain('Kangaskhan');
        expect(head.querySelector('.tabs')).not.toBeNull();
        // …the body holds only the default slot…
        expect(body.querySelector('.content')).not.toBeNull();
        expect(body.querySelector('.hint')).toBeNull();
        // …and every footer node lands in the foot, not just the first.
        expect(foot.querySelector('.hint')).not.toBeNull();
        expect(foot.querySelector('.leave')).not.toBeNull();
        // The X is in neither chrome region: it is placed in the header
        // row's own grid column, so it takes no space from the head's content.
        expect(head.contains(close)).toBe(false);
        expect(foot.contains(close)).toBe(false);
        expect(FRAME_SOURCE).toMatch(/\.frame-close\s*\{[^}]*grid-area:\s*close;/);
    });

    it('an unused region holds nothing at all, so it collapses on its own', () => {
        const { head, foot } = render(BareHostComponent);
        expect(head.childElementCount).toBe(0);
        expect(foot.childElementCount).toBe(0);
    });

    it('sizes the chrome regions to their content, never below it, and clips them', () => {
        // Source-level, because jsdom resolves neither dvh nor the cascade
        // into a used height. The pair that matters is the refusal to shrink
        // here and the caps in the next test: either one alone re-opens the
        // bug.
        const shared = /\.frame-head,\s*\.frame-foot\s*\{([^}]*)\}/.exec(FRAME_SOURCE);
        expect(shared, 'the chrome regions must share one rule for their layout').not.toBeNull();
        const body = shared![1];
        expect(body).toMatch(/flex:\s*0\s+0\s+auto/);
        // The caps are not in it: each region has its own.
        expect(body).not.toMatch(/max-height/);
        // The cap has to clip rather than paint over the body — with a clip
        // margin, or it would shave the focus ring off footer buttons.
        expect(body).toMatch(/overflow:\s*clip/);
        expect(body).toMatch(/overflow-clip-margin:/);
    });

    it('caps the head at 30dvh and the foot at its own measured figure, so the body cannot be squeezed to nothing', () => {
        // One rule per region. A rule of its own follows the previous rule's
        // brace or a comment, which the shared selector list's second line
        // and the closable head's padding rule do not.
        const cap = (region: string): number => {
            const rule = new RegExp(`(?:\\}|\\*/)\\s*\\.${region}\\s*\\{([^}]*)\\}`).exec(FRAME_SOURCE);
            expect(rule, `.${region} must have its own cap rule`).not.toBeNull();
            const max = /max-height:\s*var\(\s*--pmd-dialog-chrome-max,\s*calc\((\d+(?:\.\d+)?)dvh\s*\*\s*var\(--ui-dialog-zoom-inv/.exec(
                rule![1],
            );
            expect(max, `.${region}'s cap must be dvh times the zoom correction`).not.toBeNull();
            return Number(max![1]);
        };
        expect(cap('frame-head')).toBe(30);
        expect(cap('frame-foot')).toBe(FOOT_CAP_DVH);
        // Tighter or the same, never looser: past 30dvh the body's ~32dvh
        // floor goes.
        expect(FOOT_CAP_DVH).toBeLessThanOrEqual(30);
    });

    it('leaves the body as the flex child that grows', () => {
        expect(FRAME_SOURCE).toMatch(/\.frame-body\s*\{[^}]*flex:\s*1;/);
        expect(FRAME_SOURCE).toMatch(/:host\s*\{[^}]*max-height:\s*calc\(var\(--pmd-dialog-room-h, 92dvh\)/);
        // The frame is a grid now (the X's header column): the body's row is
        // the flexible one, and the max-height still clamps it.
        expect(FRAME_SOURCE).toMatch(/grid-template-rows:\s*auto minmax\(0, 1fr\) auto;/);
    });

    it('draws the modern panel by default and the ornate 9-slice only when asked', () => {
        const { frame } = render();
        expect(frame.classList.contains('classic')).toBe(false);
        // Modern: a chrome-sized hairline and radius, no border-image.
        const host = /:host \{([\s\S]*?)\n {12}\}/.exec(FRAME_SOURCE)![1];
        expect(host).toMatch(/--pmd-frame-edge: calc\(1px \* var\(--ui-chrome, 1\)\);/);
        expect(host).toMatch(/--pmd-frame-radius: calc\(12px \* var\(--ui-chrome, 1\)\);/);
        expect(host).not.toMatch(/border-image/);
        // Classic keeps the main menu's 9-slice.
        expect(FRAME_SOURCE).toMatch(/:host\(\.classic\) \{[^}]*border-image: var\(--pmd-menu-border\);/);
    });

    describe('size="full"', () => {
        // A dialog whose content is a workspace (the Play Yard board) asks
        // for the caps instead of sizing to its content. Same shape as the
        // scroll modifiers: an input, a host class, a :host() rule.
        @Component({
            standalone: true,
            imports: [PmdDialogFrameComponent],
            template: `
                <app-pmd-dialog-frame [size]="size">
                    <p class="content">board</p>
                </app-pmd-dialog-frame>
            `,
        })
        class SizedHostComponent {
            size: 'auto' | 'full' = 'auto';
        }

        function renderSized(size: 'auto' | 'full') {
            const fixture = TestBed.createComponent(SizedHostComponent);
            fixture.componentInstance.size = size;
            fixture.detectChanges();
            return fixture.nativeElement.querySelector(
                'app-pmd-dialog-frame',
            ) as HTMLElement;
        }

        beforeEach(async () => {
            await TestBed.configureTestingModule({
                imports: [SizedHostComponent],
            }).compileComponents();
        });

        it('is off by default and marks the frame when asked for', () => {
            expect(renderSized('auto').classList.contains('size-full')).toBe(false);
            expect(renderSized('full').classList.contains('size-full')).toBe(true);
        });

        it('claims the frame’s OWN caps, zoom correction and all', () => {
            // Source-level for the same reason as the cap test above. What
            // matters is that the full size is written as the SAME two
            // expressions the caps are: a hard-coded 96dvw here, which
            // ignores the overlay gutter and a notch (or one
            // missing the --ui-dialog-zoom-inv factor, which is wrong at
            // every magnification but 1) could disagree with the cap it is
            // supposed to be reaching.
            const rule = /:host\(\.size-full\)\s*\{([^}]*)\}/.exec(FRAME_SOURCE);
            expect(rule, 'size="full" must be a :host() rule like the scroll modes').not.toBeNull();
            const declarations = rule![1];
            expect(declarations).toMatch(
                /width:\s*calc\(var\(--pmd-dialog-room-w, 96dvw\)\s*\*\s*var\(--ui-dialog-zoom-inv/,
            );
            expect(declarations).toMatch(
                /height:\s*calc\(var\(--pmd-dialog-room-h, 92dvh\)\s*\*\s*var\(--ui-dialog-zoom-inv/,
            );
            // …and it cuts the panel padding: that padding is the other
            // half of "not much space to work with".
            // (The frame's padding is its two tokens; a full frame restates
            // them, in chrome px like the base's 12 and 16.)
            const padY = /--pmd-frame-pad-y:\s*calc\((\d+)px \* var\(--ui-chrome, 1\)\)/.exec(declarations);
            const padX = /--pmd-dialog-pad-x:\s*calc\((\d+)px \* var\(--ui-chrome, 1\)\)/.exec(declarations);
            expect(padY, 'size="full" must state its own padding').not.toBeNull();
            expect(padX, 'size="full" must state its own padding').not.toBeNull();
            expect(Number(padY![1])).toBeLessThan(12);
            expect(Number(padX![1])).toBeLessThan(16);
        });
    });

    it('keeps the list of dialogs that raise the cap EMPTY', () => {
        // The escape hatch was for a header that is a control panel rather
        // than a caption — clipping a filter puts it out of reach, which is
        // worse than a short list. `team-management-dialog` was its one
        // user and is no longer: uncapping its chrome did not make the
        // filters reachable, it left the roster body at 28 device px on a
        // 1920x1080 desktop and at 0 on a landscape phone (probe,
        // 2026-09-14). The header was the thing to shrink, and the filters
        // now fold into the body behind a disclosure.
        //
        // So the expected list is empty, and this is the test a future
        // consumer has to argue with. Raising the cap is not forbidden —
        // it is a judgement that belongs in the consumer's stylesheet with
        // the reason next to it — but "my header is full of controls" is
        // the argument that already lost, and the answer to it is to put
        // the controls somewhere the body can scroll.
        const users = dialogDirs(APP_ROOT).flatMap(dialogComponentFiles)
            .filter(file => readFileSync(file, 'utf8').includes('--pmd-dialog-chrome-max:'))
            .map(file => dialogLabel(APP_ROOT, file));
        expect(users).toEqual([]);
    });
});
