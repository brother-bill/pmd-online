import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterRenderEffect,
    inject,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslationService } from '@singularity/ngx-utils';
import { ColosseumHudStore } from '../services/colosseum-hud.store';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { COLOSSEUM_CONSUMABLES, isConsumableId } from '../lib/colosseum-consumables';
import { LogAnnouncer, composeAnnouncement } from './colosseum-log-announcer';
import { PmdScrollShellComponent } from '../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PmdDialogScrollDirective } from '../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { colosseumT, sideName } from './colosseum-hud.model';
import type { ColosseumLogLine } from './colosseum-log.model';
import type { ColosseumSide } from '../lib/colosseum-types';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The battle log (owner 2026-10-26): every move, hit, miss, knock-out and
 * kit heal of the bout, by turn, in a scroll region the d-pad and the arrow
 * keys scroll (the lib's scroll shell: its bar is the keyboard stop). It
 * stays after the bout ends, until the next one starts. One press away:
 * the top bar's Log button, L, or the pad's X.
 *
 * Lines are keys and params (`colosseum-log.model.ts`), resolved here, so a
 * language switch re-reads the scrollback.
 *
 * Lines arrive as their blows land (`LogPacer`, owner 2026-10-27), and each
 * one that arrives while the panel is open slides in, the newest lit
 * briefly; under reduced motion it is simply there, the newest marked. While
 * the reader is at the bottom the newest line stays in view; scrolled up,
 * the list is left alone and a button under it counts the lines below and
 * jumps to them. A screen reader hears new lines through the CDK's polite
 * region, throttled (`LogAnnouncer`), for as long as the panel is open.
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
                <ol class="lines" aria-live="off" [class.still]="ui.reduceMotion()">
                    @for (line of store.log(); track line.seq; let last = $last) {
                        <li class="line"
                            [class]="'line ' + line.kind"
                            [class.enter]="!before.has(line)"
                            [class.newest]="last"
                            [attr.data-side]="line.side ?? null">
                            @if (line.kind === 'turn') {
                                <span class="turn">{{ text(line) }}</span>
                            } @else {
                                @if (line.side) {
                                    <span class="chip" [class]="'chip ' + line.side">{{ sideLabel(line.side) }}</span>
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
        @if (unseen() > 0) {
            <button type="button" libGameBtn variant="secondary" class="jump" data-testid="colosseum-log-jump" (click)="jumpToNewest($event)">
                {{ t('story.colosseum.log.newLines', { n: unseen() }) }}
            </button>
        }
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
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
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
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }
            .line {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 6px;
                padding: 1px 4px;
                border-radius: 3px;
            }
            /* A line that lands while the panel is open: a short rise and
               fade, and a gold wash that ebbs, so the newest reads at a
               glance. Reduced motion (the game's setting or the OS's): no
               animation, the newest line keeps a still wash instead. */
            .line.enter {
                animation:
                    colosseum-log-in 200ms ease-out both,
                    colosseum-log-lit 1400ms ease-out;
            }
            .still .line.enter {
                animation: none;
            }
            .still .line.newest {
                background-color: rgba(248, 208, 48, 0.16);
            }
            @media (prefers-reduced-motion: reduce) {
                .line.enter {
                    animation: none;
                }
                .line.newest {
                    background-color: rgba(248, 208, 48, 0.16);
                }
            }
            @keyframes colosseum-log-in {
                from {
                    opacity: 0;
                    transform: translateY(calc(8px * var(--ui-motion-shift, 1)));
                }
                to {
                    opacity: 1;
                    transform: none;
                }
            }
            @keyframes colosseum-log-lit {
                from {
                    background-color: rgba(248, 208, 48, 0.3);
                }
                to {
                    background-color: rgba(248, 208, 48, 0);
                }
            }
            .jump {
                flex: none;
                align-self: center;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
            }
            .line.turn {
                margin-top: 8px;
                padding-bottom: 2px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.18);
            }
            .turn {
                color: var(--pmd-gold, #f8d030);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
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
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }
            .chip.red {
                background: #b8322a;
            }
            .chip.blue {
                background: #2d5fc4;
            }
            .tag {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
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
    protected readonly ui = inject(UiSettingsService);
    private readonly trans = inject(TranslationService);
    protected readonly t = colosseumT(this.trans);
    private readonly body = viewChild<ElementRef<HTMLElement>>('body');
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    /** The lines already in the log when the panel opened: they do not animate. */
    protected readonly before: ReadonlySet<ColosseumLogLine> = new Set(this.store.log());
    /** Lines that arrived below while the reader was scrolled up. */
    protected readonly unseen = signal(0);

    constructor() {
        const live = inject(LiveAnnouncer);
        const P = BALANCE.colosseumPresenter;
        const announcer = new LogAnnouncer(
            message => void live.announce(message, 'polite'),
            texts => composeAnnouncement(texts, P.logAnnounceLines, n => this.t('story.colosseum.log.more', { n })),
            P.logAnnounceMs,
        );
        inject(DestroyRef).onDestroy(() => announcer.dispose());

        // Follow the newest line while the reader is at (or near) the
        // bottom; `pinned` is read off the reader's own scrolling, before
        // the new lines grow the list. Arrivals are counted from the last
        // line seen, not the length, which stops growing at the store's cap.
        let lastLine: ColosseumLogLine | undefined;
        let first = true;
        afterRenderEffect(() => {
            const lines = this.store.log();
            const el = this.body()?.nativeElement;
            const newest = lines[lines.length - 1];
            if (!el || newest === lastLine) return;
            const from = lastLine ? lines.lastIndexOf(lastLine) + 1 : 0;
            const added = lines.slice(first ? lines.length : from);
            lastLine = newest;
            if (this.pinned || first) {
                el.scrollTop = el.scrollHeight;
                this.unseen.set(0);
            } else {
                this.unseen.update(n => n + added.length);
            }
            first = false;
            announcer.push(added.filter(line => line.kind !== 'turn').map(line => this.spoken(line)));
        });
    }

    private pinned = true;

    protected onScroll(el: HTMLElement): void {
        this.pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        if (this.pinned) this.unseen.set(0);
    }

    /** The "new lines" button: down to the newest, and follow again. */
    protected jumpToNewest(event: Event): void {
        const el = this.body()?.nativeElement;
        if (el) el.scrollTop = el.scrollHeight;
        this.pinned = true;
        this.unseen.set(0);
        // The button goes with its count: its focus moves to the log's
        // scrollbar (the list's keyboard stop), or Close when it has none.
        if (event.currentTarget !== this.host.nativeElement.ownerDocument.activeElement) return;
        const host = this.host.nativeElement;
        const next = host.querySelector<HTMLElement>('[data-pmd-scrollbar-control]') ?? host.querySelector<HTMLElement>('[data-testid="colosseum-log-close"]');
        next?.focus({ preventScroll: true });
    }

    /** A line as a screen reader hears it: its text, then its tags. */
    private spoken(line: ColosseumLogLine): string {
        return [this.text(line), ...(line.tags ?? []).map(tag => this.tagLabel(tag))].join(' ');
    }

    protected tagLabel(tag: NonNullable<ColosseumLogLine['tags']>[number]): string {
        return this.t(`story.colosseum.log.tag.${tag}`);
    }

    protected sideLabel(side: ColosseumSide): string {
        return sideName(this.t, side, this.store.backed());
    }

    protected text(line: ColosseumLogLine): string {
        const params = { ...line.params };
        if (line.kind === 'kitEvent') return this.t(`story.colosseum.kitEvent.${String(params['effect'])}`, params);
        if (line.kind === 'item' && isConsumableId(params['item'])) params['item'] = this.t(COLOSSEUM_CONSUMABLES[params['item']].name);
        if (line.kind === 'endWin' && line.side) {
            const backed = this.store.backed();
            if (backed) return this.t(line.side === backed ? 'story.colosseum.log.endWinArmy' : 'story.colosseum.log.endWinOpponent');
            params['side'] = this.sideLabel(line.side);
        }
        return this.t(`story.colosseum.log.${line.kind}`, params);
    }
}
