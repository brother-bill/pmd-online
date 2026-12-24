import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneLedgerStageService } from '../../services/story-stage/scene-ledger-stage.service';

/**
 * A Team Log scene ledger replay's banner: which scene is being replayed,
 * that it changes nothing, and Leave replay, which ends it at once and
 * walks the player back to where they stood (`SceneLedgerStageService`).
 * The replay also ends by itself when its scene does. A player's own story
 * standing on a map (doc 90 §1.4, PS-6) is held the same way and shows the
 * same banner, in its own words, with Leave story.
 *
 * Screen space, a sibling of the canvas like the story browser's banner, in
 * the top-left corner so the scene stays clear. It steps aside while a
 * dialog is open (a story box owns the screen then, and is read on as in
 * play). Leave replay is a lib button: Tab and the pad's focus walk reach it
 * with the gold ring, and Enter, Space or a tap press it.
 *
 * Magnified the chat widget's way (ui-scale.config.ts, the overlay's
 * siblings): ONE font size off `--ui-magnification` on the host, every other
 * length in `em` off it. The 24px button floor stays real px: it is a floor
 * on the rendered target (WCAG 2.5.8).
 */
/** A player's story on a map stage: the banner's line in each phase. */
const STORY_LINES = {
    staging: 'story.playerStories.player.mapStage.staging',
    playing: 'story.playerStories.player.mapStage.playing',
    returning: 'story.playerStories.player.mapStage.returning',
} as const;

@Component({
    selector: 'app-scene-replay-banner',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        @if (status(); as replay) {
            @if (!dialogs.hasOpenDialogs()) {
                <div class="banner" role="status" data-testid="scene-replay-banner" [attr.data-phase]="replay.phase">
                    <span class="text">{{ line() }}</span>
                    @if (replay.phase !== 'returning') {
                        <button type="button" libGameBtn variant="secondary" class="action" data-testid="scene-replay-leave" (click)="stage.leave()">
                            {{ t(replay.story ? 'story.playerStories.player.mapStage.leave' : 'story.ledger.replay.leave') }}
                        </button>
                    }
                </div>
            }
        }
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .banner {
                position: fixed;
                top: max(8px, 0.4em);
                /* Beside the chat where that has this corner (HUD_DOCK_TOP_START_VAR). */
                left: max(8px, 0.4em, calc(var(--hud-dock-top-start, 0px) + 8px));
                z-index: var(--pmd-z-banner);
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 0.65em;
                max-width: min(32em, calc(100vw - 16px - var(--hud-dock-top-start, 0px)));
                padding: 0.5em 0.85em;
                border: max(1px, 0.08em) solid var(--pmd-info);
                border-radius: 0.5em;
                background: var(--pmd-panel-bg);
                color: #fff;
                font-family: var(--font-family-base);
            }

            .text {
                flex: 1 1 auto;
                font-size: 1.1em;
                line-height: 1.3;
                white-space: normal;
            }

            .action {
                flex: 0 0 auto;
                font-size: 1em;
                line-height: 1;
                min-height: 24px;
            }
        `,
    ],
})
export class SceneReplayBannerComponent {
    protected readonly stage = inject(SceneLedgerStageService);
    protected readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);

    protected readonly status = this.stage.status;

    /** "Replaying: Team Alakazam passes through · nothing here is kept", or the phase's own line. */
    protected readonly line = computed(() => {
        const replay = this.status();
        if (!replay) return '';
        if (replay.story) return this.t(STORY_LINES[replay.phase]);
        const title = this.t(replay.titleKey);
        if (replay.phase === 'staging') return this.t('story.ledger.replay.staging', { title });
        if (replay.phase === 'returning') return this.t('story.ledger.replay.returning');
        return this.t('story.ledger.replay.playing', { title });
    });

    protected t(key: string, params?: Record<string, string>): string {
        const value: unknown = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
