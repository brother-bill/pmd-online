import { ChangeDetectionStrategy, Component, HostListener, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';

export interface StoryTextData {
    /** Dialogue boxes shown one at a time; advance with click/Space/Enter. */
    lines: string[];
}

/**
 * PMD-style scripted dialogue box (doc 03 §1 boss interactions, reusable
 * for story quests). Blocks until the last line is advanced.
 */
@Component({
    selector: 'app-story-text-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div
            class="story-box"
            role="dialog"
            aria-live="polite"
            tabindex="0"
            (click)="advance()"
            (keydown.enter)="advance()"
            (keydown.space)="advance()">
            <p class="story-line">{{ currentLine() }}</p>
            <span class="advance-hint" aria-hidden="true">▼</span>
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .story-box {
                min-width: 420px;
                max-width: 640px;
                background: rgba(16, 24, 48, 0.95);
                border: 3px solid #f8f8f8;
                border-radius: 8px;
                padding: 16px 20px 20px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
                font-size: calc(16px * var(--ui-font-scale, 1));
                cursor: pointer;
                position: relative;
                image-rendering: pixelated;
            }

            .story-line {
                margin: 0;
                line-height: 1.5;
            }

            .advance-hint {
                position: absolute;
                right: 12px;
                bottom: 6px;
                animation: bob 0.8s ease-in-out infinite;
            }

            @keyframes bob {
                0%,
                100% {
                    transform: translateY(0);
                }
                50% {
                    transform: translateY(3px);
                }
            }
        `,
    ],
})
export class StoryTextDialogComponent {
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly data = inject<StoryTextData>(DIALOG_DATA);

    private readonly index = signal(0);
    protected readonly currentLine = signal(this.data.lines[0] ?? '');

    @HostListener('document:keydown.enter')
    @HostListener('document:keydown.space')
    onKey(): void {
        this.advance();
    }

    protected advance(): void {
        const next = this.index() + 1;
        if (next >= this.data.lines.length) {
            this.dialogRef.close();
            return;
        }
        this.index.set(next);
        this.currentLine.set(this.data.lines[next]);
    }
}
