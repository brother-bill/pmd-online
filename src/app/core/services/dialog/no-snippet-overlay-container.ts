import { Injectable, type Provider } from '@angular/core';
import { OverlayContainer } from '@angular/cdk/overlay';

/**
 * CDK's overlay container, the one `<div class="cdk-overlay-container">`
 * every dialog, sheet and menu pane mounts in, marked `data-nosnippet`.
 *
 * A search engine's renderer that catches a dialog up (the save recovery
 * dialog a failed database open raises during boot, say) would otherwise
 * read its words as the page's, and quote them as the site's snippet, the
 * way Google quoted the slow-boot notice (owner 2026-11-29). Nothing in the
 * container is the site's description; index.html's static block is.
 */
@Injectable()
export class NoSnippetOverlayContainer extends OverlayContainer {
    protected override _createContainer(): void {
        super._createContainer();
        this._containerElement?.setAttribute('data-nosnippet', '');
    }
}

/** The app's overlay container: CDK's, marked `data-nosnippet`. */
export function provideNoSnippetOverlayContainer(): Provider {
    return { provide: OverlayContainer, useClass: NoSnippetOverlayContainer };
}
