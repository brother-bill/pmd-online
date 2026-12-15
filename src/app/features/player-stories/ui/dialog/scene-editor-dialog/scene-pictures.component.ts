import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, InjectionToken, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { SCENE_PACK_LIMITS, type ScenePack, type ScenePackImageSlot, type ScenePackText } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { PICTURE_MIME, browserPictureCodec, importPicture, type PictureCodec } from '../../../lib/picture-import';
import { addImageSlot, emptyText, imageSlotUses, removeImageSlot, typedText, updateImageSlot } from '../../../lib/pack-editing';
import { PlayerImageStore, imagesNoPackUses, type ImagePut, type SlotPictureSource, type StoredImageInfo } from '../../../services/player-image.store';
import { PlayerStoryStore } from '../../../services/player-story.store';
import { SceneEditorSession } from '../../../services/scene-editor-session';

/** The editor's keys (doc 90 §4.6): the Pictures tab's live under `pictures`. */
const K = 'story.playerStories.editor';

/** The codec the importer decodes and re-encodes with: the browser's, unless a spec provides its own (jsdom has none). */
export const PICTURE_CODEC = new InjectionToken<PictureCodec>('PICTURE_CODEC', { providedIn: 'root', factory: () => browserPictureCodec });

/** What a slot shows on this device: its thumbnail and where the picture came from, or that it is missing. */
interface SlotView {
    readonly url: string | null;
    /** `loading` until the store has been asked. */
    readonly source: SlotPictureSource | 'missing' | 'loading';
}

/** What the next picked file is for: a new slot, a new picture for a slot, or this device's own for a slot it lacks. */
type FileTarget = { readonly kind: 'add' } | { readonly kind: 'replace'; readonly slot: string } | { readonly kind: 'bind'; readonly slot: string };

/**
 * The scene editor's Pictures tab (doc 90 §6, PS-11): the player's own
 * pictures in this story, each a slot with its words.
 *
 * - **Add a picture** opens the browser's file picker. The file is read,
 *   checked and re-encoded by `importPicture` (4 MiB, the four raster
 *   types, no SVG, nothing joined to the picture, EXIF dropped), stored by
 *   `PlayerImageStore` and named by a new slot, whose words the player then
 *   writes: until they do, Check lists the slot.
 * - **A slot whose picture this device lacks** (a story made elsewhere)
 *   says so, "Picture missing: pick one for this slot". The picture picked
 *   for it is bound to the slot by the pack's id (`PlayerImageStore.bind`),
 *   so the pack, and its hash, stay as they arrived.
 * - **Over the store's limit**, the tab lists the pictures no story uses,
 *   to delete.
 *
 * The pictures never leave the device: an export or a party carries the
 * slot and its words only (doc 90 §6, owner Q1).
 */
@Component({
    selector: 'app-scene-pictures',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        @if (pack(); as pack) {
            <p class="note">{{ t(K + '.pictures.hint') }}</p>
            <p class="note">{{ t(K + '.pictures.types') }}</p>
            <button type="button" libGameBtn class="wide" data-field="pictureAdd"
                [disabled]="busy() || pack.images.length >= slotLimit || !images.available"
                (click)="pickFile({ kind: 'add' })">{{ t(K + '.pictures.add') }}</button>
            @if (pack.images.length >= slotLimit) {
                <p class="note">{{ t(K + '.pictures.full', { n: '' + slotLimit }) }}</p>
            }
            <input #file type="file" class="file-input" tabindex="-1" aria-hidden="true" [attr.accept]="accept"
                data-testid="scene-pictures-file" (change)="fileChosen($event)" />
            <p class="note notice" role="status" data-testid="scene-pictures-notice">{{ notice() }}</p>

            <ul class="picture-list">
                @for (slot of pack.images; track slot.id; let i = $index) {
                    @let view = viewOf(slot);
                    <li class="picture" [attr.data-picture]="slot.id" [attr.data-source]="view.source">
                        <h4 class="picture-head">{{ t(K + '.pictures.slot', { n: '' + (i + 1) }) }}</h4>
                        <div class="picture-body">
                            @if (view.url) {
                                <img class="thumb" [src]="view.url" alt="" [attr.width]="thumbWidth" [attr.height]="thumbHeight" />
                            } @else {
                                <span class="thumb missing" aria-hidden="true"></span>
                            }
                            <div class="picture-facts">
                                <p class="note" [class.warn]="view.source === 'missing'">{{ t(K + '.pictures.source.' + view.source) }}</p>
                                <p class="note">{{ t(K + '.pictures.size', { width: '' + slot.width, height: '' + slot.height }) }}</p>
                                <p class="note">{{ usesWords(pack, slot) }}</p>
                            </div>
                        </div>
                        <label class="field-label" [for]="'scene-picture-alt-' + i">{{ t(K + '.pictures.alt') }}</label>
                        <textarea class="text-field" rows="2" [id]="'scene-picture-alt-' + i" [attr.data-field]="'pictureAlt' + i"
                            [value]="plain(slot.alt)" [attr.lang]="textLang(pack, slot.alt)" [attr.placeholder]="keyWords(slot.alt)"
                            [attr.maxlength]="lineChars" (input)="writeAlt(slot.id, $event)" (blur)="session.seal()"></textarea>
                        <div class="actions">
                            @switch (view.source) {
                                @case ('own') {
                                    <button type="button" libGameBtn variant="secondary" [attr.data-field]="'pictureReplace' + i" [disabled]="busy()"
                                        (click)="pickFile({ kind: 'replace', slot: slot.id })">{{ t(K + '.pictures.replace') }}</button>
                                }
                                @case ('bound') {
                                    <button type="button" libGameBtn variant="secondary" [attr.data-field]="'pictureBind' + i" [disabled]="busy()"
                                        (click)="pickFile({ kind: 'bind', slot: slot.id })">{{ t(K + '.pictures.pickAnother') }}</button>
                                    <button type="button" libGameBtn variant="secondary" [attr.data-field]="'pictureUnbind' + i" [disabled]="busy()"
                                        (click)="unbind(slot.id, i)">{{ t(K + '.pictures.unbind') }}</button>
                                }
                                @case ('missing') {
                                    <button type="button" libGameBtn variant="secondary" [attr.data-field]="'pictureBind' + i" [disabled]="busy() || !images.available"
                                        (click)="pickFile({ kind: 'bind', slot: slot.id })">{{ t(K + '.pictures.pick') }}</button>
                                }
                            }
                            <button type="button" libGameBtn variant="secondary" [attr.data-field]="'pictureRemove' + i" [disabled]="busy()"
                                (click)="remove(slot.id)">{{ t(K + '.pictures.remove') }}</button>
                        </div>
                    </li>
                } @empty {
                    <li class="note">{{ t(K + '.pictures.empty') }}</li>
                }
            </ul>

            @if (unused(); as unused) {
                <section class="unused" data-testid="scene-pictures-unused" [attr.aria-labelledby]="'scene-pictures-unused-head'">
                    <h4 class="picture-head" id="scene-pictures-unused-head">{{ t(K + '.pictures.unusedTitle') }}</h4>
                    @if (usage(); as usage) {
                        <p class="note">{{ t(K + '.pictures.usage', usage) }}</p>
                    }
                    @if (unreadableStories()) {
                        <p class="note warn" data-testid="scene-pictures-unreadable">{{ t(K + '.pictures.unreadableStories') }}</p>
                    }
                    <ul class="picture-list">
                        @for (image of unused; track image.hash; let i = $index) {
                            <li class="unused-row" [attr.data-unused]="image.hash">
                                @if (unusedUrls()[image.hash]; as url) {
                                    <img class="thumb small" [src]="url" alt="" [attr.width]="thumbWidth / 2" [attr.height]="thumbHeight / 2" />
                                }
                                <span class="note">{{ t(K + '.pictures.unusedRow', { n: '' + (i + 1), width: '' + image.width, height: '' + image.height }) }}</span>
                                <button type="button" libGameBtn variant="secondary" [attr.data-field]="'pictureDelete' + i" [disabled]="busy()"
                                    (click)="deleteUnused(image.hash, i)">{{ t(K + '.pictures.delete') }}</button>
                            </li>
                        } @empty {
                            <li class="note">{{ t(K + '.pictures.unusedNone') }}</li>
                        }
                    </ul>
                </section>
            }
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            :host > * {
                flex-shrink: 0;
            }

            .file-input {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip-path: inset(50%);
                opacity: 0;
            }

            .picture-list {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 10px;
            }

            .picture {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .picture-head {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
                color: var(--pmd-gold);
            }

            .picture-body,
            .unused-row {
                display: flex;
                align-items: center;
                gap: 8px;
            }

            .picture-facts {
                display: flex;
                flex-direction: column;
                gap: 2px;
                min-width: 0;
            }

            .thumb {
                flex: 0 0 auto;
                width: 160px;
                height: 90px;
                object-fit: contain;
                background: rgba(0, 0, 0, 0.6);
                image-rendering: pixelated;
            }

            .thumb.small {
                width: 80px;
                height: 45px;
            }

            /* A missing picture is drawn as the stage draws it: an empty painting frame. */
            .thumb.missing {
                box-sizing: border-box;
                border: 2px solid var(--pmd-gold);
                opacity: 0.6;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
            }

            .field-label {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                opacity: 0.85;
            }

            .text-field {
                box-sizing: border-box;
                width: 100%;
                color: inherit;
                background: rgba(0, 0, 0, 0.45);
                border: 1px solid rgba(255, 255, 255, 0.5);
                font: inherit;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.35;
                padding: 6px 8px;
                resize: vertical;
            }

            .note {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.5;
                opacity: 0.85;
            }

            .note.warn {
                color: var(--pmd-warn);
                opacity: 1;
            }

            .notice:empty {
                display: none;
            }

            .wide {
                width: 100%;
            }

            .unused {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            /* A portrait phone's floor: rows of 44px and text of 14px or more (doc 90 §4.5). */
            :host-context(app-scene-editor.phone) .note,
            :host-context(app-scene-editor.phone) .field-label,
            :host-context(app-scene-editor.phone) .text-field {
                font-size: max(14px, calc(14px * var(--ui-font-scale, 1)));
            }

            :host-context(app-scene-editor.phone) button {
                min-height: 44px;
            }
        `,
    ],
})
export class ScenePicturesComponent {
    protected readonly K = K;
    protected readonly session = inject(SceneEditorSession);
    protected readonly images = inject(PlayerImageStore);
    private readonly stories = inject(PlayerStoryStore);
    private readonly trans = inject(TranslationService);
    private readonly crashReports = inject(CrashReportService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    private readonly codec = inject(PICTURE_CODEC);
    private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('file');

    protected readonly pack = this.session.pack;
    protected readonly busy = signal(false);
    protected readonly notice = signal('');
    /** Each slot's picture on this device, by slot id; refreshed when a slot's hash or a binding changes. */
    private readonly views = signal<Readonly<Record<string, SlotView & { readonly hash: string }>>>({});
    /** Bumped after a binding changes, so the views are read again. */
    private readonly bindingsRevision = signal(0);
    /** Pictures no story uses, listed after the store refused one for its limit; null while not shown. */
    protected readonly unused = signal<readonly StoredImageInfo[] | null>(null);
    protected readonly unusedUrls = signal<Readonly<Record<string, string>>>({});
    protected readonly usage = signal<Record<string, string> | null>(null);
    /** Whether a stored story this build cannot read (a newer build's) was left out of the count, so a listed picture may be its. */
    protected readonly unreadableStories = signal(false);

    protected readonly slotLimit = SCENE_PACK_LIMITS.images;
    protected readonly lineChars = SCENE_PACK_LIMITS.lineChars;
    protected readonly thumbWidth = 160;
    protected readonly thumbHeight = 90;
    protected readonly accept = Object.values(PICTURE_MIME).join(',');

    private target: FileTarget = { kind: 'add' };
    private readonly urls = new Set<string>();

    /** Which slot hashes the views were read for, so an edit to a slot's words reads nothing again. */
    private readonly slotKeys = computed(() => (this.pack()?.images ?? []).map(slot => `${slot.id}:${slot.hash}`).join('|'));

    constructor() {
        effect(() => {
            this.slotKeys();
            this.bindingsRevision();
            // Untracked whole: the read sets `views`, and runs to its end at once for a pack with no pictures.
            untracked(() => {
                const pack = this.pack();
                if (pack) void this.readViews(pack).catch(this.crashReports.reportRejection('player-stories/pictures-read'));
            });
        });
        inject(DestroyRef).onDestroy(() => {
            for (const url of this.urls) URL.revokeObjectURL(url);
            this.urls.clear();
        });
    }

    protected viewOf(slot: ScenePackImageSlot): SlotView {
        const view = this.views()[slot.id];
        return view && view.hash === slot.hash ? view : { url: null, source: 'loading' };
    }

    protected usesWords(pack: ScenePack, slot: ScenePackImageSlot): string {
        const uses = imageSlotUses(pack, slot.id);
        return uses === 0 ? this.t(`${K}.pictures.unusedInStory`) : this.t(`${K}.pictures.uses`, { n: String(uses) });
    }

    protected plain(text: ScenePackText): string {
        return 'text' in text ? text.text : '';
    }

    protected keyWords(text: ScenePackText): string | null {
        return 'key' in text ? this.t(text.key) : null;
    }

    protected textLang(pack: ScenePack, text: ScenePackText): string | null {
        return 'text' in text ? (text.lang ?? pack.lang) : null;
    }

    protected writeAlt(slotId: string, event: Event): void {
        const value = (event.target as HTMLTextAreaElement).value;
        this.session.apply(pack => updateImageSlot(pack, slotId, { alt: typedText(value, pack.lang) }), `pictureAlt:${slotId}`);
    }

    // ── picking a file ────────────────────────────────────────────────────

    protected pickFile(target: FileTarget): void {
        const input = this.fileInput()?.nativeElement;
        if (!input || this.busy()) return;
        this.target = target;
        input.click();
    }

    /**
     * A file was picked: import it (`importPicture`), store it, then do what
     * the button that opened the picker was for. Every refusal is said in
     * words, and focus goes back to that button (or to the new slot's words).
     */
    protected async fileChosen(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        // Cleared at once, so picking the same file again is a change too.
        input.value = '';
        const target = this.target;
        if (!file || this.busy()) return;
        this.busy.set(true);
        this.notice.set(this.t(`${K}.pictures.working`));
        try {
            await this.take(file, target);
        } finally {
            this.busy.set(false);
        }
    }

    private async take(file: Blob, target: FileTarget): Promise<void> {
        const imported = await importPicture(file, this.codec);
        if (!imported.ok) {
            this.say(`${K}.pictures.refused.${imported.reason}`, this.fieldOf(target));
            return;
        }
        const put = await this.images.put(imported.png);
        if (!put.ok) {
            await this.refusedByStore(put, target);
            return;
        }
        const picture = { hash: put.hash, width: put.width, height: put.height };
        switch (target.kind) {
            case 'add': {
                let added: string | null = null;
                this.session.seal();
                this.session.apply(pack => {
                    const next = addImageSlot(pack, picture, emptyText(pack.lang));
                    added = next?.id ?? null;
                    return next?.pack ?? null;
                });
                this.session.seal();
                const index = this.pack()?.images.findIndex(slot => slot.id === added) ?? -1;
                this.say(`${K}.pictures.added`, index >= 0 ? `pictureAlt${index}` : 'pictureAdd');
                return;
            }
            case 'replace':
                this.session.seal();
                this.session.apply(pack => updateImageSlot(pack, target.slot, picture));
                this.session.seal();
                this.say(`${K}.pictures.replaced`, this.fieldOf(target));
                return;
            case 'bind': {
                const pack = this.pack();
                if (!pack) return;
                const bound = await this.images.bind(pack.id, target.slot, put.hash);
                this.bindingsRevision.update(n => n + 1);
                this.say(bound.ok ? `${K}.pictures.bound` : `${K}.pictures.store.${bound.reason}`, this.fieldOf(target));
                return;
            }
        }
    }

    private async refusedByStore(put: Extract<ImagePut, { ok: false }>, target: FileTarget): Promise<void> {
        if (put.reason === 'quota') {
            await this.listUnused();
            this.say(`${K}.pictures.store.quota`, 'pictureDelete0');
            return;
        }
        // `notPng` and `tooBig` cannot follow a re-encode; said as a picture this device could not open.
        const reason = put.reason === 'notPng' || put.reason === 'tooBig' ? 'refused.undecodable' : `store.${put.reason}`;
        this.say(`${K}.pictures.${reason}`, this.fieldOf(target));
    }

    // ── slots ─────────────────────────────────────────────────────────────

    protected async unbind(slotId: string, index: number): Promise<void> {
        const pack = this.pack();
        if (!pack) return;
        await this.images.unbind(pack.id, slotId);
        this.bindingsRevision.update(n => n + 1);
        this.say(`${K}.pictures.unbound`, `pictureBind${index}`);
    }

    /** Remove a slot from the story (one undo step). Its picture stays on the device until it is deleted as unused. */
    protected remove(slotId: string): void {
        this.session.seal();
        this.session.apply(pack => removeImageSlot(pack, slotId));
        this.session.seal();
        this.say(`${K}.pictures.removed`, 'pictureAdd');
    }

    // ── pictures no story uses ──────────────────────────────────────────

    /** List what no stored story, nor this draft, nor a binding of a stored story, uses (doc 90 §6 step 6). */
    private async listUnused(): Promise<void> {
        const [listing, stored, bindings, usage] = await Promise.all([this.images.list(), this.stories.list(), this.images.bindings(), this.images.usage()]);
        const draft = this.pack();
        const packs = [...stored.packs.map(entry => entry.pack).filter(pack => pack.id !== draft?.id), ...(draft ? [draft] : [])];
        const unused = imagesNoPackUses(listing.images, packs, bindings);
        const urls: Record<string, string> = {};
        for (const image of unused) {
            const read = await this.images.get(image.hash);
            if (read.ok) urls[image.hash] = this.urlOf(read.image.blob);
        }
        this.unusedUrls.set(urls);
        this.unused.set(unused);
        this.unreadableStories.set(stored.unreadable.length > 0);
        const mb = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1);
        this.usage.set({ used: mb(usage.usedBytes), limit: mb(usage.limitBytes) });
    }

    protected async deleteUnused(hash: string, index: number): Promise<void> {
        this.busy.set(true);
        try {
            await this.images.delete(hash);
            await this.listUnused();
        } finally {
            this.busy.set(false);
        }
        const left = this.unused()?.length ?? 0;
        this.say(`${K}.pictures.deleted`, left > 0 ? `pictureDelete${Math.min(index, left - 1)}` : 'pictureAdd');
    }

    // ── reading ───────────────────────────────────────────────────────────

    private async readViews(pack: ScenePack): Promise<void> {
        const next: Record<string, SlotView & { hash: string }> = {};
        for (const slot of pack.images) {
            const read = await this.images.forSlot(pack.id, slot);
            next[slot.id] = read.ok ? { hash: slot.hash, url: this.urlOf(read.image.blob), source: read.source } : { hash: slot.hash, url: null, source: 'missing' };
        }
        const before = this.views();
        this.views.set(next);
        const kept = new Set([...Object.values(next).map(view => view.url), ...Object.values(this.unusedUrls())]);
        for (const view of Object.values(before)) {
            if (view.url && !kept.has(view.url)) {
                URL.revokeObjectURL(view.url);
                this.urls.delete(view.url);
            }
        }
    }

    private urlOf(blob: Blob): string {
        if (typeof URL.createObjectURL !== 'function') return '';
        const url = URL.createObjectURL(blob);
        this.urls.add(url);
        return url;
    }

    // ── words and focus ───────────────────────────────────────────────────

    private fieldOf(target: FileTarget): string {
        const index = target.kind === 'add' ? -1 : (this.pack()?.images.findIndex(slot => slot.id === target.slot) ?? -1);
        if (index < 0) return 'pictureAdd';
        return target.kind === 'replace' ? `pictureReplace${index}` : `pictureBind${index}`;
    }

    private say(key: string, focus: string): void {
        this.notice.set(this.t(key));
        afterNextRender(() => {
            const root = this.host.nativeElement;
            (root.querySelector<HTMLElement>(`[data-field="${focus}"]:not(:disabled)`) ?? root.querySelector<HTMLElement>('[data-field="pictureAdd"]'))?.focus();
        }, { injector: this.injector });
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value: unknown = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
