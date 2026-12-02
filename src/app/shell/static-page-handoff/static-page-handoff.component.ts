import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Meta, Title } from '@angular/platform-browser';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { AppUpdateService } from '../../core/services/app-update/app-update.service';

/** sessionStorage key prefix for the one reload a path gets (`<prefix><pathname>`). */
export const STATIC_PAGE_HANDOFF_GUARD = 'pmd-static-page-handoff:';

/**
 * What the game shows at a static page's path (#5123, `static-page-paths.ts`),
 * where it never should have been asked. Two ways to get here:
 *
 * - **A worker from before the static pages** still answers `/about/`,
 *   `/guide/`, `/wiki/<page>/` and the language trees with the cached game.
 *   This asks `AppUpdateService` to bring the tab onto the newest version
 *   (whose `navigationUrls` exclude those paths) and reloads ONCE, and that
 *   navigation reaches nginx and the real page. The reload is guarded per
 *   path in sessionStorage, so it can never loop: the second arrival at the
 *   same path in this tab shows the page below instead.
 * - **A path nginx has no file for** falls back to `index.html` with a 200.
 *   With no worker controlling the page (a crawler, a first visit) there is
 *   nothing to hand over to, so it is a short "page not found" with links to
 *   the static wiki's contents and to Play, and `noindex`, so a soft 404 does
 *   not reach search results.
 *
 * A lazy chunk (`loadComponent`), never on the boot path. Full-page links
 * (`href`), not router links: neither destination is this route's to draw.
 */
@Component({
    selector: 'app-static-page-handoff',
    imports: [LibGameButtonDirective, TranslatePipe],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (notFound()) {
            <main class="page" aria-labelledby="static-page-not-found-title">
                <h1 id="static-page-not-found-title">{{ 'static_page.not_found.title' | translate }}</h1>
                <p>{{ 'static_page.not_found.body' | translate }}</p>
                <nav class="links" [attr.aria-label]="'static_page.not_found.links' | translate">
                    <a libGameBtn href="/wiki/contents/">{{ 'static_page.not_found.wiki' | translate }}</a>
                    <a libGameBtn variant="secondary" href="/">{{ 'static_page.not_found.play' | translate }}</a>
                </nav>
            </main>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                position: fixed;
                inset: 0;
                overflow: auto;
                background: #101a28;
                color: #edf1f6;
                font: 1rem / 1.65 system-ui, sans-serif;
            }

            .page {
                box-sizing: border-box;
                max-width: 40rem;
                margin: auto;
                padding: max(2rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right))
                    max(2rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
            }

            h1 {
                font-size: 2rem;
                line-height: 1.2;
                margin: 2rem 0 1rem;
                color: var(--pmd-gold);
            }

            p {
                margin: 0 0 1.5rem;
            }

            .links {
                display: flex;
                flex-wrap: wrap;
                gap: 1rem;
            }

            .links a {
                min-height: 44px;
                font-size: 1rem;
                line-height: 1.2;
            }
        `,
    ],
})
export class StaticPageHandoffComponent implements OnInit {
    private readonly updates = inject(AppUpdateService);
    private readonly document = inject(DOCUMENT);
    private readonly meta = inject(Meta);
    private readonly title = inject(Title);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);

    /** True once there is nothing to hand over to, or the path's one reload is spent. */
    protected readonly notFound = signal(false);

    constructor() {
        // Never an indexable page, whichever way it ends.
        this.meta.updateTag({ name: 'robots', content: 'noindex' });
        const previousTitle = this.title.getTitle();
        this.destroyRef.onDestroy(() => {
            this.meta.removeTag('name="robots"');
            this.title.setTitle(previousTitle);
        });
    }

    ngOnInit(): void {
        void this.handOff();
    }

    private async handOff(): Promise<void> {
        const guard = this.guardKey();
        const storage = this.sessionStorage();
        // No storage means no guard, and a reload without one could loop.
        if (!storage || this.readGuard(storage, guard)) return this.showNotFound();
        if (!(await this.updates.activateLatestVersion())) return this.showNotFound();
        if (!this.writeGuard(storage, guard)) return this.showNotFound();
        await this.updates.reload();
    }

    private showNotFound(): void {
        this.notFound.set(true);
        this.translate
            .stream('static_page.not_found.document_title')
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((text: unknown) => this.title.setTitle(String(text)));
    }

    private guardKey(): string {
        return `${STATIC_PAGE_HANDOFF_GUARD}${this.document.location.pathname}`;
    }

    private sessionStorage(): Storage | null {
        try {
            return this.document.defaultView?.sessionStorage ?? null;
        } catch {
            return null;
        }
    }

    private readGuard(storage: Storage, key: string): boolean {
        try {
            return storage.getItem(key) !== null;
        } catch {
            return true;
        }
    }

    private writeGuard(storage: Storage, key: string): boolean {
        try {
            storage.setItem(key, '1');
            return storage.getItem(key) !== null;
        } catch {
            return false;
        }
    }
}
