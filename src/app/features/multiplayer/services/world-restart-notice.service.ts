import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { ScreenNoticeService, type ScreenNoticeRequest } from '../../../core/services/screen-notice/screen-notice.service';
import { PartySessionService } from './party-session.service';

/** A translator: a key and its params to the active pack's words. */
export type RestartNoticeTranslate = (key: string, params?: Record<string, string | number>) => string;

/** The world's name when `welcome` has not given one yet (the first world, doc 50 §4). */
const FALLBACK_WORLD = 'Zosma';

/**
 * Whole seconds the line says for `ms`: rounded UP (it is "at least"), and
 * never below 1, so a notice with no time left still reads "in 1 second"
 * rather than "in 0 seconds".
 */
export function restartNoticeSeconds(ms: number): number {
    return Math.max(1, Math.ceil(ms / 1000));
}

/**
 * The relay's restart notice as a screen notice: "Zosma restarts in 30
 * seconds; you will be reconnected." and OK.
 */
export function worldRestartNotice(t: RestartNoticeTranslate, ms: number, world: string | null): ScreenNoticeRequest {
    const count = restartNoticeSeconds(ms);
    const key = count === 1 ? 'story.zosma.restart_notice.line.one' : 'story.zosma.restart_notice.line.other';
    return {
        text: t(key, { world: world ?? FALLBACK_WORLD, count }),
        dismissLabel: t('story.zosma.restart_notice.dismiss'),
    };
}

/**
 * Zosma's restart notice in town (doc 50 §1): before a deploy ends every
 * session, the relay says `{ t: 'notice', kind: 'restart', ms }`, and the
 * player standing in town reads "Zosma restarts in 30 seconds; you will be
 * reconnected" instead of watching the world simply vanish. The reconnect
 * itself is `WorldRoom`'s restart window; the Zosma row says "restarting…"
 * meanwhile.
 *
 * Shown through `ScreenNoticeService`, the one non-modal line over the game:
 * a polite status region (announced as it arrives), dismissed by its button,
 * Escape or the pad's START, and held while the pointer or focus is in it.
 * `PartySessionService` hands over only notices heard in town.
 *
 * Built by `PhaserGameComponent` at boot, like `PartyInviteService`: a notice
 * can land before anything else has asked for this service.
 */
@Injectable({ providedIn: 'root' })
export class WorldRestartNoticeService {
    private readonly session = inject(PartySessionService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);
    private started = false;

    /** Start listening. Idempotent; building this service arms nothing. */
    start(): void {
        if (this.started) return;
        this.started = true;
        this.session.onWorldRestartNotice = ({ ms, world }) => {
            const t: RestartNoticeTranslate = (key, params) => String(this.trans.instant(key, params));
            this.notices.show(worldRestartNotice(t, ms, world));
        };
    }
}
