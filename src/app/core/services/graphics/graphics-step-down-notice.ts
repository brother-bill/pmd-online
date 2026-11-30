import type { ScreenNoticeRequest } from '../screen-notice/screen-notice.service';
import type { GraphicsStepDown } from './graphics-settings.service';

/** A translator: a key and its params to the active pack's words. */
export type StepDownTranslate = (key: string, params?: Record<string, string | number>) => string;

/**
 * Auto's step down (#3531) as a screen notice: "This 3D view was running
 * slowly, so Auto lowered the video quality to High…" and OK. Every 3D view
 * that runs Auto (the camp, Whiscash Pond's lake) shows it through
 * `ScreenNoticeService` with these words, said once on this device
 * (`GraphicsStepDown.tell`), so it is placed clear of the chat and the HUD
 * in one place instead of in each view's own corner (owner 2026-11-30).
 */
export function graphicsStepDownNotice(t: StepDownTranslate, preset: GraphicsStepDown['preset']): ScreenNoticeRequest {
    return {
        text: t('story.settings.video.stepDown.line', { preset: t(`story.settings.video.preset.${preset}.name`) }),
        dismissLabel: t('story.settings.video.stepDown.dismiss'),
    };
}
