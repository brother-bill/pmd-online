import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { STORY_DEV_REFUSALS, StoryDevService } from '../../../../core/services/story-dev/story-dev.service';
import type { StoryDevRefusal } from '../../../../core/services/story-dev/story-dev.service';
import { openStoryDevPanel } from '../../../../core/services/story-dev/open-story-dev-panel';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { Scenes } from '../../../enums/scenes';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The story browser's dev-slot banner (Settings → Developer → Story
 * browser): up for as long as the real save is parked, so nobody forgets
 * they are playing a throwaway copy. It names the point the slot was put
 * at and carries the ways on: the panel, replay that point, the next one,
 * out of a dungeon, and Restore. Screen space, a sibling of the canvas like
 * the map preview's banner, and sits just under it. It steps aside while a
 * dialog is open (the panel, a story box), which owns the screen then.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-story-dev-banner',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (dev.active() && !dialogs.hasOpenDialogs()) {
            <div class="banner" role="status" data-testid="story-dev-banner">
                <span class="text">Dev save slot · your real save is parked{{ label() ? ' · ' + label() : '' }}</span>
                <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-panel" (click)="panel()">Panel</button>
                @if (dev.point() !== null && !atEnd()) {
                    <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-replay" [disabled]="dev.busy()" (click)="jump(0)">Replay</button>
                    <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-next" [disabled]="dev.busy()" (click)="jump(1)">Next</button>
                }
                @if (inDungeon()) {
                    <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-square" [disabled]="dev.busy()" (click)="toSquare()">Back to square</button>
                }
                <button type="button" libGameBtn variant="secondary" class="action" data-testid="story-dev-banner-restore" [disabled]="dev.busy()" (click)="restore()">Restore real save</button>
            </div>
        }
    `,
    styles: [
        `
            .banner {
                position: fixed;
                top: 152px;
                left: 50%;
                transform: translateX(-50%);
                z-index: 70;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 8px;
                max-width: min(720px, 92vw);
                padding: 6px 10px;
                border: 1px solid var(--pmd-warn);
                border-radius: 6px;
                background: var(--hud-panel-bg, rgba(12, 14, 24, 0.92));
                color: #fff;
                font-family: var(--font-family-base);
            }

            .text {
                font-size: 13px;
                line-height: 1.3;
                white-space: normal;
            }

            .action {
                flex: 0 0 auto;
                font-size: 12px;
                line-height: 1;
                min-height: 24px;
            }
        `,
    ],
})
export class StoryDevBannerComponent {
    protected readonly dev = inject(StoryDevService);
    protected readonly dialogs = inject(DialogService);
    private readonly scenes = inject(SceneService);

    private readonly points = computed(() => (this.dev.active() ? this.dev.points() : []));

    protected readonly atEnd = computed(() => (this.dev.point() ?? 0) >= this.points().length);

    protected readonly label = computed(() => {
        const index = this.dev.point();
        if (index === null) return '';
        if (this.atEnd()) return 'whole line played';
        const row = this.points()[index];
        return row ? `point ${index + 1}: ${row.chapter} ${row.title}` : '';
    });

    protected readonly inDungeon = computed(() => this.scenes.currentScene()?.scene.key === Scenes.Dungeon);

    protected panel(): void {
        void openStoryDevPanel(this.dialogs, { tab: 'story' });
    }

    protected async jump(delta: number): Promise<void> {
        const index = (this.dev.point() ?? 0) + delta;
        this.dialogs.closeAll();
        await this.refused(await this.dev.jumpTo(Math.min(index, this.points().length - 1), { travel: true }));
    }

    protected async toSquare(): Promise<void> {
        await this.dev.leaveDungeonIfIn();
    }

    protected async restore(): Promise<void> {
        this.dialogs.closeAll();
        await this.dev.restoreRealSave();
    }

    private async refused(refusal: StoryDevRefusal | null): Promise<void> {
        if (refusal) await openStoryDevPanel(this.dialogs, { tab: 'story', status: STORY_DEV_REFUSALS[refusal] });
    }
}
