import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChildren } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { PmdNameFieldComponent } from '../../../../../shared/components/name-field/name-field.component';
import { NICKNAME_MAX_LENGTH, NICKNAME_REFUSAL_KEYS, checkNickname } from '../../../../../shared/lib/team/pokemon-nickname';
import type { StoryNameRole, StoryNames } from '../../../../story/lib/story-names';
import { StoryStateService } from '../../../../story/services/story-state.service';

const ROLES = ['player', 'partner'] as const satisfies readonly StoryNameRole[];

/** Each field's label. Literal keys, for `validate:story-keys` and `i18n-keys.spec.ts`. */
const LABEL_KEYS: Readonly<Record<StoryNameRole, string>> = {
    player: 'story.settings.storyNames.player',
    partner: 'story.settings.storyNames.partner',
};

/**
 * Settings → Story (owner 2027-01-02): what every story scene calls the
 * player's character and their Partner, whoever leads the team
 * (`story-names.ts`). This save's, and no other player ever sees them.
 *
 * One native form, the nickname dialog's rules (`checkNickname`) and field
 * (`PmdNameFieldComponent`: a labelled input, a refusal tied to it, A or the
 * Keyboard button for the pad's on-screen keys, a phone's own keyboard).
 * Enter in either field, Save, and the keys' last key all save both names;
 * a refused one says why under its field and takes focus, and nothing is
 * written. A field holds only a name the player gave; the default is its
 * placeholder, so emptying it is the way back, and "Use the default names"
 * is that for both in one press. What was saved is said in a live region.
 *
 * A save with no hero and Partner yet has no names: it says when it will.
 */
@Component({
    selector: 'app-story-settings-section',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdNameFieldComponent],
    template: `
        <h2 class="title">{{ t('story.settings.storyNames.title') }}</h2>
        @if (names(); as now) {
        <p class="body">{{ t('story.settings.storyNames.hint') }}</p>
        <form class="form" novalidate (submit)="onSubmit($event)">
            @for (role of roles; track role) {
            <app-pmd-name-field
                [fieldId]="'story-name-' + role"
                [label]="t(labelKeys[role])"
                [max]="max"
                [placeholder]="now[role].byDefault"
                [hint]="hint(role, now)"
                [error]="refusal(role)"
                [busy]="saving()"
                [sendLabel]="t('story.settings.storyNames.save')"
                [text]="drafts()[role]"
                (textChange)="setDraft(role, $event)"
                (send)="onSubmit()" />
            }
            <div class="actions">
                <button type="submit" libGameBtn variant="secondary" class="save" [attr.aria-busy]="saving() || null">
                    {{ t('story.settings.storyNames.save') }}
                </button>
                <button type="button" libGameBtn variant="secondary" class="use-default" (click)="useDefaults()">
                    {{ t('story.settings.storyNames.useDefault') }}
                </button>
            </div>
        </form>
        } @else if (loaded()) {
        <p class="body">{{ t('story.settings.storyNames.none') }}</p>
        }
        <p class="body" role="status" aria-live="polite" aria-atomic="true">{{ notice() }}</p>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .title {
                margin: 0 0 14px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 12px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .form {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                margin: 6px 0 12px;
            }
        `,
    ],
})
export class StorySettingsSectionComponent {
    protected readonly t = injectText();
    private readonly story = inject(StoryStateService);
    private readonly sync = inject(SyncService);
    private readonly crashReports = inject(CrashReportService);

    protected readonly roles = ROLES;
    protected readonly labelKeys = LABEL_KEYS;
    protected readonly max = NICKNAME_MAX_LENGTH;

    /** The names as saved; null until read, and on a save that has none yet. */
    protected readonly names = signal<StoryNames | null>(null);
    protected readonly loaded = signal(false);
    protected readonly drafts = signal<Readonly<Record<StoryNameRole, string>>>({ player: '', partner: '' });
    protected readonly saving = signal(false);
    protected readonly notice = signal('');
    /** The fields typed in, or all of them once Save was pressed: from there a refusal is shown. */
    private readonly touched = signal<readonly StoryNameRole[]>([]);

    private readonly fields = viewChildren(PmdNameFieldComponent);
    private readonly checks = computed(() => ({
        player: checkNickname(this.drafts().player),
        partner: checkNickname(this.drafts().partner),
    }));

    constructor() {
        void this.read().catch(this.crashReports.reportRejection('StorySettings.read'));
    }

    /** Under a field: how many letters are in it, and what emptying it does. */
    protected hint(role: StoryNameRole, now: StoryNames): string {
        const count = this.t('story.nickname.count', { n: this.drafts()[role].trim().length, max: this.max });
        return `${count} · ${this.t('story.settings.storyNames.empty', { name: now[role].byDefault })}`;
    }

    protected refusal(role: StoryNameRole): string {
        const check = this.checks()[role];
        if (check.ok || !this.touched().includes(role)) return '';
        return this.t(NICKNAME_REFUSAL_KEYS[check.reason], { max: this.max });
    }

    protected setDraft(role: StoryNameRole, value: string): void {
        this.drafts.update(drafts => ({ ...drafts, [role]: value }));
        this.touched.update(roles => (roles.includes(role) ? roles : [...roles, role]));
        this.notice.set('');
    }

    /** Enter, Save, or the on-screen keyboard's last key. */
    protected onSubmit(event?: Event): void {
        event?.preventDefault();
        void this.submit();
    }

    /** Both back to the default. */
    protected useDefaults(): void {
        this.drafts.set({ player: '', partner: '' });
        void this.submit();
    }

    private async submit(): Promise<void> {
        if (this.saving()) return;
        this.touched.set(ROLES);
        this.notice.set('');
        const checks = this.checks();
        const refused = ROLES.findIndex(role => !checks[role].ok);
        if (refused >= 0) {
            for (const field of this.fields()) field.closeKeys();
            this.fields()[refused]?.focus();
            return;
        }
        this.saving.set(true);
        try {
            const { player, partner } = this.drafts();
            await this.story.setStoryNames({ player, partner });
            this.sync.markDirty();
            await this.read();
            const now = this.names();
            if (now) this.notice.set(this.t('story.settings.storyNames.saved', { player: now.player.name, partner: now.partner.name }));
        } catch (error) {
            this.notice.set(this.t('story.settings.storyNames.saveFailed'));
            this.crashReports.reportRejection('StorySettings.setStoryNames')(error);
        } finally {
            this.saving.set(false);
        }
    }

    private async read(): Promise<void> {
        const now = await this.story.storyNames();
        this.names.set(now);
        this.drafts.set({ player: now?.player.own ?? '', partner: now?.partner.own ?? '' });
        this.touched.set([]);
        this.loaded.set(true);
    }
}
