import Phaser, { Scene } from 'phaser';
import type { PreloaderScene } from '../index';
import { Scenes } from '../../../shared/enums/scenes';
import type { AssetService } from '../../services/asset.service';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    BOOT_WORDMARK_INLINE_KEY,
    BOOT_WORDMARK_KEY,
    bootWordmarkPath,
} from '../../../shared/config/title-registry';
import { MENU_BORDER_KEY, MENU_BORDER_PATH } from '../../../shared/config/menu-border.config';
import { renderScaleOf } from '../../../shared/lib/canvas-text/device-pixel-canvas';
import { bootSplashWordmark } from '../../boot/boot-splash';

/**
 * What the loading screen itself is drawn with (doc 40 §1.1), loaded before
 * it exists: the wordmark and the menus' frame. The pre-boot splash is still
 * up while this runs, showing the same mark, so this wait costs nothing to
 * look at — and each load is bounded (`bootArtTimeoutMs`), because a stalled
 * fetch here would hold the splash with no bar under it. Its loads are on
 * `scripts/validate-boot-assets.ts`'s list, which fails CI when the CDN
 * lacks one; a new load here goes on that list too.
 */
// constructor -> init -> preload -> create -> update -> shutdown -> destroy
export class BootScene extends Scene {
    constructor(private preloader: PreloaderScene, private assetService: AssetService) {
        super(Scenes.Boot);
    }

    init() {
        this.scene.add(Scenes.Preloader, this.preloader);
    }

    preload() {
        // The splash's own copy, already decoded with the page: a texture
        // now, no fetch, so the loading screen has its mark even if the CDN
        // copy below never arrives (not uploaded yet, or timed out).
        const inline = typeof document === 'undefined' ? null : bootSplashWordmark(document);
        if (inline && !this.textures.exists(BOOT_WORDMARK_INLINE_KEY)) {
            this.textures.addImage(BOOT_WORDMARK_INLINE_KEY, inline);
        }

        // 'blob' is what an image file asks for anyway; the timeout is the point.
        const xhr = Phaser.Loader.XHRSettings('blob', true, '', '', BALANCE.titleSequence.bootArtTimeoutMs);
        this.load.image(
            BOOT_WORDMARK_KEY,
            this.assetService.getAssetUrl(bootWordmarkPath(this.devicePixels())),
            xhr,
        );
        this.load.image(MENU_BORDER_KEY, this.assetService.getAssetUrl(MENU_BORDER_PATH), xhr);
    }

    create() {
        this.scene.start(Scenes.Preloader);
    }

    /**
     * Device px per design px. The canvas's measured render scale once it has
     * one; before its first resize observation, the same number worked out
     * from the window (FIT scale × devicePixelRatio).
     */
    private devicePixels(): number {
        const measured = renderScaleOf(this.game).x;
        if (measured !== 1 || typeof window === 'undefined') return measured;
        const fit = Math.min(window.innerWidth / this.scale.width, window.innerHeight / this.scale.height);
        return fit * (window.devicePixelRatio || 1);
    }
}
