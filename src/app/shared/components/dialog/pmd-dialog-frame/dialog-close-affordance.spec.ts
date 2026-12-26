import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../../../testing/app-sources';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { InteractivityChecker } from '@angular/cdk/a11y';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { UI_TEXT } from '../../../../core/services/i18n/ui-text';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { enInstant, enText } from '../../../../../testing/en-pack';
import { PmdDialogFrameComponent } from './pmd-dialog-frame.component';

/**
 * The header X (#3392 step 1): one Close per dialog, drawn by the frame.
 *
 * What it promises, and what each test below holds it to:
 * - it exists only where there is a dialog to close, and only while that
 *   dialog may be closed (`disableClose`, `closable`);
 * - it is named by `dialog_frame.close`, not by a glyph;
 * - it is the LAST thing in the frame, so the CDK's first-tabbable
 *   autofocus never lands on it;
 * - a press closes, unless the dialog has switched `disableClose` on since;
 * - Escape still closes, and the d-pad walk never stands on it.
 *
 * `explicitClose` (#6130) is the one opt-in exception: in a dialog opened
 * with `disableClose` the X still shows and still closes, and it is a stop
 * in the d-pad walk because B closes nothing there; Escape, B and the
 * backdrop stay off.
 */

@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame title="Party" [closable]="closable()" [explicitClose]="explicitClose()">
            <button type="button" class="body-btn">Create a party</button>
            <button type="button" class="foot-btn" pmdDialogFooter>Join</button>
        </app-pmd-dialog-frame>
    `,
})
class FramedDialogComponent {
    readonly closable = input(true);
    readonly explicitClose = input(false);
}

/** The same dialog with the explicit X (`explicitClose`), for `DialogService.open`. */
@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame title="Expeditions" [explicitClose]="true">
            <button type="button" class="body-btn">Recall</button>
            <button type="button" class="foot-btn" pmdDialogFooter>Wait</button>
        </app-pmd-dialog-frame>
    `,
})
class ExplicitCloseDialogComponent {}

// Specs are bundled for the browser but execute in Node, so reach process
// via globalThis — a bare `process` fails the bundle step.
const APP_ROOT = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const FRAME_SOURCE = readFileSync(
    join(APP_ROOT, 'src/app/shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component.ts'),
    'utf8',
);

/**
 * The frames whose header row is EMPTY on purpose, because no X ever shows
 * there: each is opened with `disableClose`, and `openedIn` is the file that
 * says so (the audit below reads it there). A frame binding a literal
 * `[closable]="false"` needs no entry. Nothing else goes on this list: a
 * closable dialog titles itself in the header.
 */
const NO_X_FRAMES: Record<string, { component: string; openedIn: string }> = {
    'src/app/features/dungeon/ui/dialog/dungeon-defeat-dialog/dungeon-defeat-dialog.component.ts': {
        component: 'DungeonDefeatDialogComponent',
        openedIn: 'src/app/features/dungeon/ui/hud/dungeon-result-overlay.component.ts',
    },
    'src/app/features/multiplayer/ui/dialog/spar-result-dialog/spar-result-dialog.component.ts': {
        component: 'SparResultDialogComponent',
        openedIn: 'src/app/features/dungeon/scenes/dungeon.scene.ts',
    },
    'src/app/shared/components/dialog/save-database-failure-dialog/save-database-failure-dialog.component.ts': {
        component: 'SaveDatabaseFailureDialogComponent',
        openedIn: 'src/app/core/services/database/save-database-failure-host.service.ts',
    },
    'src/app/shared/components/dialog/save-conflict-dialog/save-conflict-dialog.component.ts': {
        component: 'SaveConflictDialogComponent',
        openedIn: 'src/app/core/services/sync/save-conflict-host.service.ts',
    },
    'src/app/shared/components/dialog/foreign-save-dialog/foreign-save-dialog.component.ts': {
        component: 'ForeignSaveDialogComponent',
        openedIn: 'src/app/core/services/sync/save-conflict-host.service.ts',
    },
};

/** Every non-spec component source (and template file) under src/app. */
function templateSources(dir: string): readonly string[] {
    return appSourceFiles(dir, { extensions: ['.ts', '.html'] });
}

interface FrameUse {
    /** The opening tag's attributes. */
    readonly attrs: string;
    /** Whether a DIRECT child of the frame, outside any control-flow block, is `pmdDialogHeader`. */
    readonly projectsHeader: boolean;
}

const VOID_ELEMENTS = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr']);

/**
 * Each `<app-pmd-dialog-frame>` in a template, read with just enough of a
 * parser to tell a header that projects from one that does not: the slot
 * selects only the frame's top-level nodes, so a `pmdDialogHeader` nested in
 * a wrapper `<div>` (or an `@if` with siblings) lands in the BODY and leaves
 * the header row to the X alone. Interpolations and quoted attribute values
 * are blanked first, so the only braces left are control-flow blocks.
 */
function frameUses(template: string): FrameUse[] {
    const text = template
        .replace(/<!--[\s\S]*?-->/g, m => ' '.repeat(m.length))
        .replace(/\{\{[\s\S]*?\}\}/g, m => ' '.repeat(m.length))
        .replace(/"[^"]*"/g, m => `"${' '.repeat(m.length - 2)}"`);
    const uses: FrameUse[] = [];
    const open = /<app-pmd-dialog-frame\b([^>]*)>/g;
    for (let m = open.exec(text); m; m = open.exec(text)) {
        const attrs = template.slice(m.index, m.index + m[0].length);
        const token = /<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>|([{}])/g;
        token.lastIndex = m.index + m[0].length;
        let depth = 0;
        let blocks = 0;
        let projectsHeader = false;
        for (let t = token.exec(text); t; t = token.exec(text)) {
            if (t[5] === '{') blocks++;
            else if (t[5] === '}') blocks--;
            else if (t[1]) {
                if (depth === 0 && t[2] === 'app-pmd-dialog-frame') break;
                depth--;
            } else {
                if (depth === 0 && blocks === 0 && /\bpmdDialogHeader\b/.test(t[3])) projectsHeader = true;
                if (!t[4] && !VOID_ELEMENTS.has(t[2].toLowerCase())) depth++;
            }
        }
        uses.push({ attrs, projectsHeader });
    }
    return uses;
}

function inlineTemplates(source: string, file: string): string[] {
    if (file.endsWith('.html')) return [source];
    return [...source.matchAll(/template:\s*`([\s\S]*?)`/g)].map(m => m[1]);
}

const translation = [
    { provide: TranslationService, useValue: { instant: enInstant } },
    { provide: UI_TEXT, useValue: enInstant },
];

function closeButton(root: ParentNode = document): HTMLButtonElement | null {
    return root.querySelector<HTMLButtonElement>('[data-pmd-frame-close]');
}

describe('dialog frame: the header X', () => {
    afterEach(() => {
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    describe('rendered directly', () => {
        function render(options: { ref?: unknown; closable?: boolean; explicitClose?: boolean }) {
            TestBed.configureTestingModule({
                imports: [FramedDialogComponent],
                providers: [
                    translation,
                    ...(options.ref ? [{ provide: DialogRef, useValue: options.ref }] : []),
                ],
            });
            const fixture = TestBed.createComponent(FramedDialogComponent);
            if (options.closable !== undefined) {
                fixture.componentRef.setInput('closable', options.closable);
            }
            if (options.explicitClose !== undefined) {
                fixture.componentRef.setInput('explicitClose', options.explicitClose);
            }
            fixture.detectChanges();
            const root: HTMLElement = fixture.nativeElement;
            return { fixture, root, frame: root.querySelector<HTMLElement>('app-pmd-dialog-frame')! };
        }

        it('is not drawn outside a dialog (the home editor palette is a bare frame)', () => {
            const { root, frame } = render({});
            expect(closeButton(root)).toBeNull();
            expect(frame.classList.contains('closable')).toBe(false);
        });

        it('is drawn under a DialogRef, even one mocked with no config', () => {
            const { root, frame } = render({ ref: { close: vi.fn() } });
            const x = closeButton(root);
            expect(x).not.toBeNull();
            expect(x!.type).toBe('button');
            expect(x!.classList.contains('lib-game-btn')).toBe(true);
            expect(x!.getAttribute('data-variant')).toBe('ghost');
            // The head makes room for it only while it is there.
            expect(frame.classList.contains('closable')).toBe(true);
        });

        it('is named by dialog_frame.close, and its glyph is decoration', () => {
            const { root } = render({ ref: { close: vi.fn() } });
            const x = closeButton(root)!;
            expect(enText('dialog_frame.close')).toBe('Close');
            expect(x.getAttribute('aria-label')).toBe('Close');
            expect(x.textContent!.trim()).toBe('');
            expect(x.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
        });

        it('is hidden in a dialog opened with disableClose', () => {
            const { root, frame } = render({ ref: { close: vi.fn(), config: { disableClose: true } } });
            expect(closeButton(root)).toBeNull();
            expect(frame.classList.contains('closable')).toBe(false);
        });

        it('is hidden while the consumer says closable=false, and back when it says true', () => {
            const { root, fixture } = render({ ref: { close: vi.fn() }, closable: false });
            expect(closeButton(root)).toBeNull();
            fixture.componentRef.setInput('closable', true);
            fixture.detectChanges();
            expect(closeButton(root)).not.toBeNull();
        });

        it('stands last in the frame, after every control the consumer projects', () => {
            const { root, frame } = render({ ref: { close: vi.fn() } });
            const x = closeButton(root)!;
            expect(frame.lastElementChild).toBe(x);
            const controls = Array.from(frame.querySelectorAll('button'));
            expect(controls.at(-1)).toBe(x);
        });

        it('sits in the header row, top-aligned to its first line, while staying last in the DOM', () => {
            // Source-level: jsdom lays nothing out. The frame is a grid whose
            // head row is [head | close]; the X takes the close area at the
            // TOP of the row, so in a multi-row header (title over tabs) it
            // stays beside the first row, while a one-line head centres
            // itself on the X (owner, 2026-11-03 and 11-04) rather than the
            // X floating over the corner or to the header's middle.
            expect(FRAME_SOURCE).toMatch(/grid-template-areas:\s*'head close'\s*'body body'\s*'foot foot'/);
            expect(FRAME_SOURCE).toMatch(/\.frame-close \{[^}]*grid-area: close;[^}]*align-self: start;/);
            expect(FRAME_SOURCE).toMatch(/\.frame-head \{\s*grid-area: head;\s*align-self: center;/);
            expect(FRAME_SOURCE).not.toMatch(/\.frame-close \{[^}]*position: absolute;/);
            // Sized as chrome, never under the 24 CSS px minimum.
            expect(FRAME_SOURCE).toMatch(
                /--pmd-frame-close-size: max\(var\(--ui-target-min, 24px\), calc\(28px \* var\(--ui-chrome, 1\)\)\);/,
            );
        });

        it('is drawn in a disableClose dialog when the frame asks for an explicit Close', () => {
            const { root, frame } = render({
                ref: { close: vi.fn(), disableClose: true, config: { disableClose: true } },
                explicitClose: true,
            });
            const x = closeButton(root);
            expect(x).not.toBeNull();
            expect(x!.hasAttribute('data-pmd-frame-close-walk')).toBe(true);
            expect(frame.classList.contains('closable')).toBe(true);
            expect(frame.lastElementChild).toBe(x);
        });

        it('closes a disableClose dialog on a press when explicitClose is on', () => {
            const ref = { close: vi.fn(), disableClose: true, config: { disableClose: true } };
            const { root } = render({ ref, explicitClose: true });
            closeButton(root)!.click();
            expect(ref.close).toHaveBeenCalledTimes(1);
            expect(ref.close).toHaveBeenCalledWith();
        });

        it('still yields to closable=false when explicitClose is on', () => {
            const { root } = render({
                ref: { close: vi.fn(), disableClose: true, config: { disableClose: true } },
                closable: false,
                explicitClose: true,
            });
            expect(closeButton(root)).toBeNull();
        });

        it('is no walk stop by default (no data-pmd-frame-close-walk)', () => {
            const { root } = render({ ref: { close: vi.fn() } });
            expect(closeButton(root)!.hasAttribute('data-pmd-frame-close-walk')).toBe(false);
        });

        it('closes on a press', () => {
            const close = vi.fn();
            const { root } = render({ ref: { close } });
            closeButton(root)!.click();
            expect(close).toHaveBeenCalledTimes(1);
        });

        it('does not close once the dialog has switched disableClose on at runtime', () => {
            // DialogRef.close() itself ignores disableClose, so the X asks.
            const ref = { close: vi.fn(), disableClose: false };
            const { root } = render({ ref });
            ref.disableClose = true;
            closeButton(root)!.click();
            expect(ref.close).not.toHaveBeenCalled();
        });
    });

    describe('in a real dialog', () => {
        const padButtons = new Subject<{ action: string; type: 'down' | 'up' }>();
        let service: DialogService;

        beforeEach(() => {
            TestBed.configureTestingModule({
                providers: [
                    translation,
                    {
                        provide: LibGamepadService,
                        useValue: {
                            registerAction: () => undefined,
                            unregisterAction: () => undefined,
                            buttonEvents: () => padButtons.asObservable(),
                        },
                    },
                    { provide: LibSoundFxService, useValue: { play: () => undefined } },
                    // jsdom lays nothing out, so the CDK's checker would call
                    // every control invisible and autofocus would find none.
                    {
                        provide: InteractivityChecker,
                        useValue: {
                            isDisabled: (el: HTMLElement) => (el as HTMLButtonElement).disabled === true,
                            isVisible: () => true,
                            isTabbable: (el: HTMLElement) => el.tagName === 'BUTTON',
                            isFocusable: (el: HTMLElement) => el.tagName === 'BUTTON',
                        },
                    },
                ],
            });
            service = TestBed.inject(DialogService);
        });

        afterEach(() => service.closeAll());

        async function open() {
            const ref = service.open(FramedDialogComponent);
            await settle();
            return ref;
        }

        /** The explicit-X dialog, opened the way #6130 opens it: `disableClose`. */
        async function openExplicit() {
            const ref = service.open(ExplicitCloseDialogComponent, { disableClose: true });
            await settle();
            return ref;
        }

        async function settle(): Promise<void> {
            TestBed.tick();
            await new Promise(resolve => setTimeout(resolve));
            TestBed.tick();
        }

        /** jsdom pins offsetParent to null, which the walk reads as hidden. */
        async function withLayout(body: () => Promise<void>): Promise<void> {
            const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
            Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
                configurable: true,
                get(this: HTMLElement) {
                    return this.parentElement;
                },
            });
            try {
                await body();
            } finally {
                if (original) Object.defineProperty(HTMLElement.prototype, 'offsetParent', original);
                else delete (HTMLElement.prototype as { offsetParent?: unknown }).offsetParent;
            }
        }

        function press(target: Element, key: string): KeyboardEvent {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            return event;
        }

        it('is not where the CDK puts focus on open', async () => {
            await open();
            expect(closeButton()).not.toBeNull();
            expect(document.activeElement).toBe(document.querySelector('.body-btn'));
        });

        it('closes the dialog on a press', async () => {
            const ref = await open();
            const closed = vi.fn();
            ref.closed.subscribe(closed);
            closeButton()!.click();
            expect(closed).toHaveBeenCalledWith(undefined);
        });

        it('leaves Escape closing the dialog as before', async () => {
            const ref = await open();
            const closed = vi.fn();
            ref.closed.subscribe(closed);
            // keyCode too: the CDK's dialog reads keyCode, not key.
            const escape = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true });
            document.querySelector('.body-btn')!.dispatchEvent(escape);
            expect(closed).toHaveBeenCalledTimes(1);
        });

        it("leaves the pad's B closing the dialog as before", async () => {
            // The control for the explicit-X case below: this stub's B does
            // reach the dialog, so a B that closes nothing there means it.
            const ref = await open();
            const closed = vi.fn();
            ref.closed.subscribe(closed);
            padButtons.next({ action: 'pmdDialogCancel', type: 'down' });
            expect(closed).toHaveBeenCalledTimes(1);
        });

        it('is never a stop in the d-pad and arrow walk', async () => {
            await withLayout(async () => {
                await open();
                const body = document.querySelector<HTMLElement>('.body-btn')!;
                const foot = document.querySelector<HTMLElement>('.foot-btn')!;
                foot.focus();
                press(foot, 'ArrowDown');
                expect(document.activeElement).not.toBe(closeButton());
                expect(document.activeElement).toBe(body);
                press(body, 'ArrowUp');
                expect(document.activeElement).not.toBe(closeButton());
            });
        });

        describe('with explicitClose, opened with disableClose', () => {
            it('shows the X, last in the frame, and leaves autofocus where it was', async () => {
                await openExplicit();
                const x = closeButton();
                expect(x).not.toBeNull();
                const frame = document.querySelector('app-pmd-dialog-frame')!;
                expect(frame.lastElementChild).toBe(x);
                expect(document.activeElement).toBe(document.querySelector('.body-btn'));
            });

            it('closes the dialog on a press, with no result', async () => {
                const ref = await openExplicit();
                const closed = vi.fn();
                ref.closed.subscribe(closed);
                closeButton()!.click();
                expect(closed).toHaveBeenCalledTimes(1);
                expect(closed).toHaveBeenCalledWith(undefined);
            });

            it('does not close on Escape', async () => {
                const ref = await openExplicit();
                const closed = vi.fn();
                ref.closed.subscribe(closed);
                const escape = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true });
                document.querySelector('.body-btn')!.dispatchEvent(escape);
                expect(closed).not.toHaveBeenCalled();
                expect(closeButton()).not.toBeNull();
            });

            it("does not close on the pad's B", async () => {
                const ref = await openExplicit();
                const closed = vi.fn();
                ref.closed.subscribe(closed);
                padButtons.next({ action: 'pmdDialogCancel', type: 'down' });
                TestBed.tick();
                expect(closed).not.toHaveBeenCalled();
            });

            it('does not close on a backdrop click', async () => {
                const ref = await openExplicit();
                const closed = vi.fn();
                ref.closed.subscribe(closed);
                const backdrop = document.querySelector<HTMLElement>('.cdk-overlay-backdrop');
                expect(backdrop).not.toBeNull();
                backdrop!.click();
                expect(closed).not.toHaveBeenCalled();
            });

            it('is a stop in the d-pad and arrow walk, after the footer', async () => {
                await withLayout(async () => {
                    await openExplicit();
                    const body = document.querySelector<HTMLElement>('.body-btn')!;
                    const foot = document.querySelector<HTMLElement>('.foot-btn')!;
                    foot.focus();
                    press(foot, 'ArrowDown');
                    expect(document.activeElement).toBe(closeButton());
                    press(closeButton()!, 'ArrowDown');
                    expect(document.activeElement).toBe(body);
                    press(body, 'ArrowUp');
                    expect(document.activeElement).toBe(closeButton());
                });
            });
        });
    });
});

describe('dialog frame: a header row never holds only the X', () => {
    /*
     * Hub UI audit 2026-11-06: the Persian Bank, Play Together, the Quiz
     * Tent's confirm and four more titled themselves in the BODY, so the
     * frame drew a header band holding nothing but the X (~70px on a
     * phone, which pushed the bank's deeds below the fold on a landscape
     * one) and the title sat under it. A closable frame passes `title` or
     * projects its heading as a top-level `[pmdDialogHeader]` child.
     */
    const uses = templateSources(join(APP_ROOT, 'src/app')).flatMap(file => {
        const source = appSourceText(file);
        if (!source.includes('<app-pmd-dialog-frame')) return [];
        const name = relative(APP_ROOT, file);
        return inlineTemplates(source, file).flatMap(t => frameUses(t).map(use => ({ file: name, ...use })));
    });

    it('finds the frames it audits', () => {
        // A parser that found nothing would pass everything.
        expect(uses.length).toBeGreaterThan(60);
        expect(uses.filter(use => use.projectsHeader).length).toBeGreaterThan(40);
    });

    it('titles every closable frame in its header', () => {
        const xOnly = uses
            .filter(use => !use.projectsHeader)
            .filter(use => !/(?:^|\s)\[?title\]?=/.test(use.attrs))
            .filter(use => !/\[closable\]="false"/.test(use.attrs))
            // A place walked into never shows an X, whatever closes it (the frame's own rule).
            .filter(use => !/size\]?="[^"]*\bplace\b/.test(use.attrs))
            .filter(use => !(use.file in NO_X_FRAMES))
            .map(use => use.file);
        expect(xOnly, 'pass `title`, or move the heading into a top-level [pmdDialogHeader] child').toEqual([]);
    });

    it('lists only frames that really have no X, and that still exist', () => {
        for (const [file, { component, openedIn }] of Object.entries(NO_X_FRAMES)) {
            const own = uses.filter(use => use.file === file);
            expect(own.length, `${file} no longer draws a frame`).toBeGreaterThan(0);
            expect(
                own.every(use => !use.projectsHeader && !/(?:^|\s)\[?title\]?=/.test(use.attrs)),
                `${file} has a header now; take it off NO_X_FRAMES`,
            ).toBe(true);
            const opener = readFileSync(join(APP_ROOT, openedIn), 'utf8');
            expect(
                new RegExp(`${component},\\s*\\{[^}]*disableClose:\\s*true`).test(opener),
                `${openedIn} must open ${component} with disableClose, or it shows an X over an empty header`,
            ).toBe(true);
        }
    });

    it('reads a nested or block-wrapped heading as NOT projected', () => {
        const nested = frameUses(`
            <app-pmd-dialog-frame label="x">
                <div class="content"><h2 class="title" pmdDialogHeader>T</h2></div>
            </app-pmd-dialog-frame>`);
        const blocked = frameUses(`
            <app-pmd-dialog-frame label="x">
                @if (a) { <h2 pmdDialogHeader>{{ t('a') }}</h2> <p>b</p> }
            </app-pmd-dialog-frame>`);
        const direct = frameUses(`
            @switch (k) { @case ('a') {
            <app-pmd-dialog-frame [label]="t('x')">
                <input class="i" /><h2 class="title" pmdDialogHeader>{{ t('x') }}</h2>
                @if (n) { <p>{{ n }}</p> }
            </app-pmd-dialog-frame>
            } }`);
        expect(nested.map(u => u.projectsHeader)).toEqual([false]);
        expect(blocked.map(u => u.projectsHeader)).toEqual([false]);
        expect(direct.map(u => u.projectsHeader)).toEqual([true]);
    });
});
