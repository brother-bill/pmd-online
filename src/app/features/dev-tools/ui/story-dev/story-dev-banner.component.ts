import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { STORY_DEV_REFUSALS, StoryDevService } from '../../services/story-dev/story-dev.service';
import { openStoryDevPanel } from '../../services/open-story-dev-panel';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { Scenes } from '../../../../shared/enums/scenes';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * Where the banner's collapsed state is kept: per viewer, in this browser
 * only. Storage can be missing or throw (private window, blocked site
 * data), so both ends fail soft to "expanded".
 */
export const STORY_DEV_BANNER_COLLAPSED_KEY = 'pmd-story-dev-banner-collapsed';

function readCollapsed(): boolean {
    try {
        return globalThis.localStorage?.getItem(STORY_DEV_BANNER_COLLAPSED_KEY) === '1';
    } catch {
        return false;
    }
}

function writeCollapsed(collapsed: boolean): void {
    try {
        if (collapsed) globalThis.localStorage?.setItem(STORY_DEV_BANNER_COLLAPSED_KEY, '1');
        else globalThis.localStorage?.removeItem(STORY_DEV_BANNER_COLLAPSED_KEY);
    } catch {
        /* Storage blocked: the choice lasts for this page only. */
    }
}

/** A neighbouring point of the line, as the banner's Back / Next name it. */
interface Neighbour {
    index: number;
    /** The button's text: the chapter ('A1-5'), or the title for a boss/clear row. */
    short: string;
    /** The whole name, for the accessible label. */
    label: string;
    /** A boss point, with a post-battle scene to play (`StoryPointRow.bossOutro`, R78). */
    outro: boolean;
}

/**
 * The story browser's dev-slot banner (Dev tools → Story → Story
 * browser): up for as long as the real save is parked, so nobody forgets
 * they are playing a throwaway copy. It names the point the slot was put
 * at and carries the ways on: the panel, the previous point, replay this
 * one (and, on a boss point, play its outro: R78), the next one (so A1-5, A1-6, A1-7 can be watched back to back
 * without reopening Settings), out of a dungeon, and Restore.
 *
 * It is also where a travel reports (owner, 2026-11-01: "it teleports me to
 * the hub world rooms and nothing happens"). While one runs, the banner is
 * one strip: what is under way, for how long, and Cancel. When it did not
 * land, the strip says what did not come up and offers Retry. When it has
 * landed, the strip says what the point is waiting for, or why nothing will
 * fire from here (`story-dev-arrival.ts`). And the last write's what-changed
 * readout stays under it, so a jump's effect is visible in the world.
 *
 * Screen space, a sibling of the canvas like the map preview's banner, in
 * the top-left corner so the scene being watched stays clear. It steps aside while a dialog is open (the panel, a
 * story box), which owns the screen then. Every control is a lib button, so
 * Tab reaches each with the gold ring, and the pad's focus walk does too.
 *
 * Magnified the chat widget's way (ui-scale.config.ts, the overlay's
 * siblings): ONE font size off `--ui-magnification` on the host, every other
 * length in `em` off it, so the four stacked banners (rejoin, transfer,
 * map preview, this) keep their rows at any magnification. The 24px button
 * floor stays real px: it is a floor on the rendered target (WCAG 2.5.8).
 *
 * Hide / Show dev panel folds it to one chip in the same corner (owner
 * 2026-11-04), remembered per viewer in localStorage. No shortcut: the
 * banner family has none, and the free keys belong to the game.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-story-dev-banner',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (dev.active() && !dialogs.hasOpenDialogs()) {
            <div class="banner" [class.collapsed]="collapsed()" role="status" data-testid="story-dev-banner">
                <div class="head">
                    @if (!collapsed()) {
                        <span class="text">Dev save slot · your real save is parked{{ label() ? ' · ' + label() : '' }}</span>
                    }
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="action toggle"
                        data-testid="story-dev-banner-toggle"
                        aria-controls="story-dev-banner-body"
                        [attr.aria-expanded]="!collapsed()"
                        [attr.aria-label]="collapsed() ? null : 'Hide dev panel'"
                        (click)="toggle()">
                        {{ collapsed() ? (progressText() ? 'Show dev panel · working' : 'Show dev panel') : 'Hide' }}
                    </button>
                </div>
                <div class="body" id="story-dev-banner-body" data-testid="story-dev-banner-body" [hidden]="collapsed()">
                @if (progressText(); as working) {
                    <span class="strip" data-testid="story-dev-banner-progress">{{ working }}</span>
                    <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-cancel" (click)="dev.cancel()">Cancel</button>
                } @else {
                    @if (dev.outcome(); as outcome) {
                        <span class="strip warn" data-testid="story-dev-banner-outcome">{{ outcome.label }} did not land: {{ refusals[outcome.refusal] }}</span>
                        <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-retry" (click)="retry()">Retry</button>
                    } @else if (dev.arrival(); as arrival) {
                        <span class="strip" [class.warn]="!arrival.canFire" data-testid="story-dev-banner-arrival">{{ arrival.text }}</span>
                    }
                    <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-panel" (click)="panel()">Panel</button>
                    @if (prev(); as p) {
                        <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-back" [attr.aria-label]="'Back to ' + p.label" (click)="jumpTo(p.index)">Back: {{ p.short }}</button>
                    }
                    @if (here(); as h) {
                        <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-replay" [attr.aria-label]="'Replay ' + h.label" (click)="jumpTo(h.index)">Replay</button>
                        @if (h.outro) {
                            <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-outro" [attr.aria-label]="'Play the outro of ' + h.label" (click)="playOutro(h.index)">Play the outro</button>
                        }
                    }
                    @if (next(); as n) {
                        <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-next" [attr.aria-label]="'Next: ' + n.label" (click)="jumpTo(n.index)">Next: {{ n.short }}</button>
                    }
                    @if (inDungeon()) {
                        <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-square" (click)="toSquare()">Back to square</button>
                    }
                    <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-restore" (click)="restore()">Restore real save</button>
                    @if (dev.lastChange(); as change) {
                        <details class="change" data-testid="story-dev-banner-change">
                            <summary>What changed · {{ change.label }}</summary>
                            <ul class="change-lines">
                                @for (line of change.lines; track $index) {
                                    <li>{{ line }}</li>
                                }
                            </ul>
                        </details>
                    }
                }
                </div>
            </div>
        }
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            /* The top-left corner, out of the way (owner playtest
               2026-11-04: centred a third of the way down, it sat over the
               leader and every scene played around them). The top-centre
               rows stay the rejoin, transfer and map preview banners'. */
            .banner {
                position: fixed;
                top: max(8px, 0.4em);
                /* Beside the chat where that has this corner (HUD_DOCK_TOP_START_VAR). */
                left: max(8px, 0.4em, calc(var(--hud-dock-top-start, 0px) + 8px));
                z-index: var(--pmd-z-banner);
                display: flex;
                flex-direction: column;
                align-items: stretch;
                gap: 0.5em;
                max-width: min(40em, calc(100vw - 16px - var(--hud-dock-top-start, 0px)));
                padding: 0.5em 0.85em;
                border: max(1px, 0.08em) solid var(--pmd-warn);
                border-radius: 0.5em;
                background: var(--pmd-panel-bg);
                color: #fff;
                font-family: var(--font-family-base);
            }

            /* Collapsed (owner 2026-11-04: "so it isn't taking up as much
               space all the time so I can properly see all the scenes"):
               one chip in the same corner, still warn-bordered so the
               parked save is never forgotten. */
            .banner.collapsed {
                padding: 0.25em;
            }

            .head {
                display: flex;
                align-items: center;
                gap: 0.65em;
            }

            .head > .text {
                flex: 1 1 auto;
            }

            .body {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 0.65em;
            }

            .body[hidden] {
                display: none;
            }

            .text,
            .strip,
            .change {
                font-size: 1.1em;
                line-height: 1.3;
                white-space: normal;
            }

            .strip {
                flex-basis: 100%;
                color: var(--pmd-info);
            }

            .strip.warn {
                color: var(--pmd-warn);
            }

            .action {
                flex: 0 0 auto;
                font-size: 1em;
                line-height: 1;
                min-height: 24px;
            }

            .change {
                flex-basis: 100%;
            }

            .change > summary {
                cursor: pointer;
                color: var(--pmd-gold);
            }

            .change-lines {
                margin: 0.15em 0 0;
                padding-left: 1.4em;
            }
        `,
    ],
})
export class StoryDevBannerComponent {
    protected readonly dev = inject(StoryDevService);
    protected readonly dialogs = inject(DialogService);
    private readonly scenes = inject(SceneService);

    protected readonly refusals = STORY_DEV_REFUSALS;

    /** Folded to its chip: the viewer's choice, kept across reloads. */
    protected readonly collapsed = signal(readCollapsed());

    protected toggle(): void {
        const next = !this.collapsed();
        this.collapsed.set(next);
        writeCollapsed(next);
    }

    private readonly points = computed(() => (this.dev.active() ? this.dev.points() : []));

    protected readonly atEnd = computed(() => (this.dev.point() ?? 0) >= this.points().length);

    protected readonly label = computed(() => {
        const index = this.dev.point();
        if (index === null) {
            const quest = this.dev.quest();
            return quest ? `quest "${this.dev.questTitle(quest)}"` : '';
        }
        if (this.atEnd()) return 'whole line played';
        return this.neighbour(index)?.label ?? '';
    });

    /** What is under way, with the seconds, or null. */
    protected readonly progressText = computed(() => {
        const progress = this.dev.progress();
        if (!progress) return null;
        return `${progress.label}… (${Math.floor(this.dev.elapsedMs() / 1000)}s)`;
    });

    /** The point before the one the slot stands at, if the line has one. */
    protected readonly prev = computed(() => {
        const index = this.dev.point();
        if (index === null) return null;
        return this.neighbour(Math.min(index, this.points().length) - 1);
    });

    /** The point the slot stands at, when it is a point of the line (not its end). */
    protected readonly here = computed(() => {
        const index = this.dev.point();
        return index === null || this.atEnd() ? null : this.neighbour(index);
    });

    /** The point after, if the line has one. */
    protected readonly next = computed(() => {
        const index = this.dev.point();
        return index === null ? null : this.neighbour(index + 1);
    });

    protected readonly inDungeon = computed(() => this.scenes.currentScene()?.scene.key === Scenes.Dungeon);

    private neighbour(index: number): Neighbour | null {
        const row = this.points()[index];
        if (!row) return null;
        return {
            index,
            short: row.group === 'dungeons' ? row.title : row.chapter,
            label: `point ${index + 1}: ${row.chapter} ${row.title}`,
            outro: row.bossOutro === true,
        };
    }

    protected panel(): void {
        void openStoryDevPanel(this.dialogs, { tab: 'story' });
    }

    /** Play a point of the line: how it ends is this banner's strip. */
    protected async jumpTo(index: number): Promise<void> {
        this.dialogs.closeAll();
        await this.dev.jumpTo(index, { travel: true });
    }

    /** A boss point's post-battle scene, from the same save each press (R78). */
    protected async playOutro(index: number): Promise<void> {
        this.dialogs.closeAll();
        await this.dev.playBossOutro(index);
    }

    protected async retry(): Promise<void> {
        this.dialogs.closeAll();
        await this.dev.retry();
    }

    protected async toSquare(): Promise<void> {
        await this.dev.leaveDungeonIfIn();
    }

    protected async restore(): Promise<void> {
        this.dialogs.closeAll();
        await this.dev.restoreRealSave();
    }
}
