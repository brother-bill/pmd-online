import {
    ChangeDetectionStrategy,
    Component,
    type ElementRef,
    afterRenderEffect,
    inject,
    input,
    output,
    viewChild,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { ColosseumHudStore } from '../../../../core/services/colosseum/colosseum-hud.store';
import { PmdScrollShellComponent } from '../../scrollbar/pmd-scroll-shell.component';
import { PmdDialogScrollDirective } from '../../dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { colosseumT } from './colosseum-hud.model';
import type { ColosseumLogLine } from './colosseum-log.model';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The battle log (owner 2026-10-26): every move, hit, miss, knock-out and
 * kit heal of the bout, by turn, in a scroll region the d-pad and the arrow
 * keys scroll (the lib's scroll shell: its bar is the keyboard stop). It
 * stays after the bout ends, until the next one starts. One press away:
 * the top bar's Log button, L, or the pad's X.
 *
 * Lines are keys and params (`colosseum-log.model.ts`), resolved here, so a
 * language switch re-reads the scrollback. While the reader is at the
 * bottom the newest line stays in view; scrolled up, it is left alone.
 */
@Component({
    selector: 'app-colosseum-log-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdScrollShellComponent, PmdDialogScrollDirective],
    template: `
        <div class="head">
            <h2 id="colosseum-log-title" class="title">{{ t('story.colosseum.log.title') }}</h2>
            <button type="button" libGameBtn variant="secondary" data-testid="colosseum-log-close" (click)="closed.emit()">
                {{ t('story.colosseum.kit.close') }} ({{ hotkey() }})
            </button>
        </div>
        <p class="lede">{{ t('story.colosseum.log.lede') }}</p>
        <app-pmd-scroll-shell class="body-shell">
            <div #body class="body" appPmdDialogScroll aria-labelledby="colosseum-log-title" data-testid="colosseum-log" (scroll)="onScroll(body)">
                @if (store.log().length === 0) {
                    <p class="empty">{{ t('story.colosseum.log.empty') }}</p>
                }
                <ol class="lines" aria-live="off">
                    @for (line of store.log(); track line.seq) {
                        <li class="line" [class]="'line ' + line.kind" [attr.data-side]="line.side ?? null">
                            @if (line.kind === 'turn') {
                                <span class="turn">{{ text(line) }}</span>
                            } @else {
                                @if (line.side) {
                                    <span class="chip" [class]="'chip ' + line.side">{{ sideInitial(line.side) }}</span>
                                }
                                <span class="text">{{ text(line) }}</span>
                                @for (tag of line.tags ?? []; track tag) {
                                    <span class="tag" [class]="'tag ' + tag">{{ tagLabel(tag) }}</span>
                                }
                            }
                        </li>
                    }
                </ol>
            </div>
        </app-pmd-scroll-shell>
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                gap: 10px;
                min-height: 0;
            }
            .head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 16px;
            }
            .title {
                margin: 0;
                font-weight: normal;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 0.625;
                color: var(--pmd-gold, #f8d030);
            }
            .lede,
            .empty {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.3;
                color: #c9d4e8;
            }
            .body-shell {
                flex: 1 1 auto;
                min-height: 0;
            }
            .body {
                overflow-y: auto;
                min-height: 0;
                padding: 2px 6px 12px 0;
            }
            .lines {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }
            .line {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 6px;
            }
            .line.turn {
                margin-top: 8px;
                padding-bottom: 2px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.18);
            }
            .turn {
                color: var(--pmd-gold, #f8d030);
                font-size: calc(11px * var(--ui-font-scale, 1));
            }
            .line.faint .text,
            .line.ko .text {
                color: #ffb0a6;
            }
            .line.regen .text,
            .line.healed .text,
            .line.kit .text {
                color: #9be7b0;
            }
            .line.hopBell .text,
            .line.hopClaim .text,
            .line.hopRelease .text {
                color: var(--pmd-gold, #f8d030);
            }
            .line.endWin .text,
            .line.endDraw .text,
            .line.endLimit .text {
                color: var(--pmd-gold, #f8d030);
            }
            .chip {
                flex: none;
                min-width: 1.4em;
                padding: 1px 4px;
                border-radius: 3px;
                text-align: center;
                color: #fff;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }
            .chip.red {
                background: #b8322a;
            }
            .chip.blue {
                background: #2d5fc4;
            }
            .tag {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 1px 4px;
                border-radius: 3px;
                border: 1px solid currentColor;
            }
            .tag.crit {
                color: var(--pmd-gold, #f8d030);
            }
            .tag.super {
                color: #ff9a6b;
            }
            .tag.weak {
                color: #a9b4c8;
            }
        `,
    ],
})
export class ColosseumLogPanelComponent {
    readonly hotkey = input('L');
    readonly closed = output<void>();

    protected readonly store = inject(ColosseumHudStore);
    private readonly trans = inject(TranslationService);
    protected readonly t = colosseumT(this.trans);
    private readonly body = viewChild<ElementRef<HTMLElement>>('body');

    constructor() {
        // Follow the newest line while the reader is at (or near) the
        // bottom; `pinned` is read off the reader's own scrolling, before
        // the new lines grow the list.
        let lastCount = -1;
        afterRenderEffect(() => {
            const count = this.store.log().length;
            const el = this.body()?.nativeElement;
            if (!el || count === lastCount) return;
            const first = lastCount < 0;
            lastCount = count;
            if (this.pinned || first) el.scrollTop = el.scrollHeight;
        });
    }

    private pinned = true;

    protected onScroll(el: HTMLElement): void {
        this.pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    }

    protected tagLabel(tag: NonNullable<ColosseumLogLine['tags']>[number]): string {
        return this.t(`story.colosseum.log.tag.${tag}`);
    }

    protected sideInitial(side: 'red' | 'blue'): string {
        return this.t(`story.colosseum.side.${side}`);
    }

    protected text(line: ColosseumLogLine): string {
        const params = { ...line.params };
        if (typeof params['side'] === 'string') params['side'] = this.t(`story.colosseum.side.${params['side']}`);
        if (line.kind === 'kitEvent') return this.t(`story.colosseum.kitEvent.${String(params['effect'])}`, params);
        return this.t(`story.colosseum.log.${line.kind}`, params);
    }
}
