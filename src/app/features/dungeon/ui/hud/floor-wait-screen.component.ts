import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    type ElementRef,
    afterRenderEffect,
    computed,
    effect,
    inject,
    untracked,
    viewChild,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { logLine, translateLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import { SCREEN_NOTICE_AVOID_ATTR } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { DungeonTurnStore } from '../../lib/turn-system';
import { FloorWaitService, type FloorWaitWay } from '../../services/floor-wait/floor-wait.service';
import { FLOOR_WAIT_TEXT_MIN_PX, fitFloorWait } from './floor-wait-fit';
import { HudAnnouncerService } from './hud-announcer.service';

const TITLE_KEYS: Readonly<Record<FloorWaitWay, string>> = {
    pitfall: 'dungeon.floor-wait.title-pitfall',
    stairs: 'dungeon.floor-wait.title-stairs',
};

/** HP and Belly, the floor pill and the chat's resting log: they give way last. */
const LAST_FOLDS = 'app-dungeon-vitals, app-dungeon-floor-pill, app-chat-widget, app-hud-dock';

/** What opens over the waiting screen for a moment, and is not placed around. */
const OPENS_OVER = 'app-dungeon-ground-menu, app-dungeon-move-wheel, app-dungeon-item-wheel';

/**
 * The waiting screen of a player who fell through a Pitfall or took the
 * stairs before their team (owner 2026-12-31): the floor goes dark, and a
 * panel says what happened and who the party waits for.
 *
 * Only the picture is covered. It is drawn under the rest of the HUD, the
 * chat and the touch buttons, holds nothing to press and takes no key, so
 * the menu, the map and the chat work as they did. No motion. The panel
 * stands clear of them (`fitFloorWait`); where there is no such spot, the
 * party cards, the map and the requests fold until the wait is over, and on
 * a phone on its side with the largest text HP and the resting log do too.
 *
 * A screen reader hears it once, through the HUD's one live region, as it
 * comes up; the seconds are not read out one by one.
 */
@Component({
    selector: 'app-floor-wait-screen',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (shown(); as wait) {
            <div #dark class="dark" data-testid="floor-wait">
                <section #panel class="panel" aria-labelledby="floor-wait-title">
                    <h2 id="floor-wait-title" class="heading">{{ t(titleKeys[wait.way]) }}</h2>
                    <p>{{ t('dungeon.floor-wait.body') }}</p>
                    @if (names(); as names) {
                        <p class="names">{{ names }}</p>
                    }
                    @for (line of choosing(); track line) {
                        <p>{{ line }}</p>
                    }
                    @if (wait.seconds !== null) {
                        <p class="clock">{{ t('story.dungeon.stairs.vote', { seconds: wait.seconds }) }}</p>
                    }
                </section>
            </div>
        }
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* Design space (inside .overlay-wrapper): raw 1920x1080 px,
               font sizes times --ui-font-scale. */
            .dark {
                position: absolute;
                inset: 0;
                background: #05070f;
                /* Nothing under it can be seen, so nothing there is clicked */
                pointer-events: auto;
            }

            /* Every length in em, so the panel is as big as its text */
            .panel {
                @include chrome.panel-frame;
                position: absolute;
                display: flex;
                flex-direction: column;
                gap: 0.4em;
                box-sizing: border-box;
                width: max-content;
                max-width: min(940px, calc(100% - 32px));
                padding: 0.7em 1.2em;
                text-align: center;
                font-size: calc(15px * var(--ui-font-scale, 1) * var(--wait-text, 1));
                line-height: chrome.$line-height;
                overflow-wrap: anywhere;
            }

            .heading,
            p {
                margin: 0;
            }

            .heading {
                color: var(--pmd-gold);
                font-size: 1.35em;
                font-weight: normal;
                line-height: chrome.$line-height;
            }

            .names {
                color: var(--dhud-gem);
            }
        `,
    ],
})
export class FloorWaitScreenComponent {
    private readonly store = inject(DungeonTurnStore);
    private readonly trans = inject(TranslationService);
    private readonly announcer = inject(HudAnnouncerService);
    private readonly service = inject(FloorWaitService);
    private readonly wait = this.service.wait;
    private readonly dark = viewChild<ElementRef<HTMLElement>>('dark');
    private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
    /** What the last placement was made for: the same again is not measured twice. */
    private placedFor = '';
    private frame = 0;

    protected readonly titleKeys = TITLE_KEYS;
    /** A scripted scene is the news while it plays. */
    protected readonly shown = computed(() => (this.store.cutsceneActive() ? null : this.wait()));

    /** "Still up there: Ana, Bo", or nothing once everybody is down. */
    protected readonly names = computed(() => {
        const [first, ...rest] = this.shown()?.names ?? [];
        if (first === undefined) return '';
        const names = rest.reduce<string | LogLine>((a, b) => logLine('dungeon.log.party.move-wait-names', { a, b }), first);
        return this.line(logLine('dungeon.floor-wait.up', { names }));
    });

    protected readonly choosing = computed(() => (this.shown()?.choosing ?? []).map(line => this.line(line)));

    private readonly way = computed(() => this.shown()?.way ?? null);

    constructor() {
        effect(() => {
            const way = this.way();
            if (way === null) return;
            untracked(() => this.announcer.announce(
                [this.t(TITLE_KEYS[way]), this.t('dungeon.floor-wait.body'), this.names()].filter(Boolean).join(' '),
                { urgent: true },
            ));
        });
        // Before the first paint, and each frame after: the bar, the log and
        // the touch buttons may come, go or grow meanwhile.
        afterRenderEffect(() => {
            cancelAnimationFrame(this.frame);
            if (this.shown() === null) {
                this.placedFor = '';
                this.service.fold.set(0);
            } else untracked(() => this.keepPlaced());
        });
        inject(DestroyRef).onDestroy(() => {
            cancelAnimationFrame(this.frame);
            this.service.fold.set(0);
        });
    }

    private keepPlaced(): void {
        this.place();
        this.frame = requestAnimationFrame(() => this.keepPlaced());
    }

    private place(): void {
        const dark = this.dark()?.nativeElement;
        const panel = this.panel()?.nativeElement;
        if (!dark || !panel) return;
        const rects = (selector: string, last = false) => [...dark.ownerDocument.querySelectorAll(selector)]
            .filter(element => !element.closest(OPENS_OVER))
            .filter(element => (element.closest(LAST_FOLDS) !== null) === last)
            .map(element => element.getBoundingClientRect())
            .filter(({ width, height }) => width > 0 && height > 0);
        const stays = rects(`[${SCREEN_NOTICE_AVOID_ATTR}]`);
        const folds = [
            rects(`[data-hud-obstacle]:not([${SCREEN_NOTICE_AVOID_ATTR}])`),
            rects(`[${SCREEN_NOTICE_AVOID_ATTR}], app-dungeon-floor-pill`, true),
        ] as const;
        const box = dark.getBoundingClientRect();
        const { fontSize } = getComputedStyle(dark);
        const now = JSON.stringify([box, stays, folds, fontSize, panel.textContent]);
        if (now === this.placedFor) return;
        this.placedFor = now;

        // CSS px to a design px
        const scale = box.width / (dark.clientWidth || 1) || 1;
        const setText = (text: number) => panel.style.setProperty('--wait-text', String(text));
        setText(1);
        const usual = Number.parseFloat(getComputedStyle(panel).fontSize) * scale;
        const { left, top, text, fold } = fitFloorWait({
            box,
            sizeAt: size => {
                setText(size);
                const { width, height } = panel.getBoundingClientRect();
                return { width, height };
            },
            minText: usual > 0 ? FLOOR_WAIT_TEXT_MIN_PX / usual : 1,
            stays,
            folds,
        });
        setText(text);
        panel.style.left = `${left / scale}px`;
        panel.style.top = `${top / scale}px`;
        this.service.fold.set(fold);
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    private line(line: LogLine): string {
        return translateLine(line, (key, params) => this.t(key, params));
    }
}
