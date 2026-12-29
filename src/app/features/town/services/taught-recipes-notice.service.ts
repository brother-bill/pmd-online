import { DOCUMENT, Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { CraftingService } from '../../../core/services/craft-bench/crafting.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { craftOutputName } from '../../../shared/lib/craft-resolver/craft-output-name';
import { documentLocale } from '../../../shared/lib/util/intl-locale';

/**
 * The square's word for a recipe the story or a rank taught (doc 53 §3.3,
 * §15): one notice naming every new one, never a dialog. It also covers a
 * rank reached with no ceremony (a first clear's points) and a save that was
 * past a beat before its recipe existed.
 */
@Injectable({ providedIn: 'root' })
export class TaughtRecipesNoticeService {
    private readonly crafting = inject(CraftingService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);
    private readonly document = inject(DOCUMENT);

    /** Recipes learned without a word (`hold`, or a notice in the way), for the next notice. */
    private readonly held = new Set<string>();
    /** The last notice this service showed, and the recipes on it. */
    private last: { noticeId: number; recipeIds: readonly string[] } | null = null;

    /**
     * Recipes somebody else's `learnTaught` learned and did not name: the
     * rank-up ceremony names its own tier's alone, and `learnTaught` reports a
     * recipe as new only once.
     */
    hold(recipeIds: readonly string[]): void {
        for (const id of recipeIds) this.held.add(id);
    }

    /**
     * Learn what the story and the ranks have taught, and show one notice if
     * any of it is new. True when it did.
     *
     * One screen notice is up at a time. While another service's is, nothing
     * is learned either, so the recipes are still new on the next call. Over
     * its own (a beat that taught another a moment later) it shows one
     * notice with both.
     *
     * Learning is a write, long on a busy computer, and another service's
     * notice can come up during it. That one stays, since it may be said
     * only once, and the recipes just learned are held for the next call.
     */
    async noticeIfTaught(): Promise<boolean> {
        if (this.othersShown()) return false;
        this.hold(await this.crafting.learnTaught());
        if (this.othersShown()) return false;
        const fresh = new Set(this.held);
        if (fresh.size === 0) return false;
        this.held.clear();
        const recipeIds = [...new Set([...this.ownShown(), ...fresh])];
        const names = recipeIds.map(id => craftOutputName(id, (key, params) => this.t(key, params)));
        const notice = this.notices.show({
            text: this.t('story.crafting.taught.learned', { names: this.listText(names) }),
            dismissLabel: this.t('story.crafting.taught.dismiss'),
        });
        this.last = { noticeId: notice.id, recipeIds };
        return true;
    }

    /** Another service's notice is up, which this one would cut short. */
    private othersShown(): boolean {
        return this.notices.shown() && this.ownShown().length === 0;
    }

    /** The recipes on this service's own notice while it is up; none otherwise. */
    private ownShown(): readonly string[] {
        const current = this.notices.current();
        return current && current.id === this.last?.noticeId ? this.last.recipeIds : [];
    }

    /** `names` as a short list in the active pack's language ("a, b, c"). */
    private listText(names: readonly string[]): string {
        return new Intl.ListFormat(documentLocale(this.document), { type: 'unit', style: 'short' }).format(names);
    }

    private t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
