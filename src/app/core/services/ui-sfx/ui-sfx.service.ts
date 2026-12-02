import { Injectable, inject, isDevMode } from '@angular/core';
import type Phaser from 'phaser';
import { AssetService } from '../asset.service';
import { SceneService } from '../scene/scene.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { UI_SFX_ASSETS } from '../../../shared/config/ui-sfx.config';
import { pickPlayableSource, type AudioSupport } from '../../../shared/lib/audio/playable-source';

/** The slice of a Phaser scene a UI blip touches (keeps the guard testable). */
export type UiSfxScene = Pick<Phaser.Scene, 'sound' | 'cache'>;

/** A Web Audio sound manager: the one whose context can decode a fetched file. */
interface DecodingSoundManager {
    context: Pick<BaseAudioContext, 'decodeAudioData'>;
}

function decoderOf(sound: unknown): DecodingSoundManager | null {
    const context = (sound as Partial<DecodingSoundManager> | null)?.context;
    return typeof context?.decodeAudioData === 'function' ? (sound as DecodingSoundManager) : null;
}

/**
 * The device's audio flags, read where Phaser's loader reads them
 * (`game.device.audio`), so the late load fetches the same source the boot
 * would have. A manager with no game (a spec's stand-in) is taken to play
 * the first source, which is what the late load fetched before there were
 * two.
 */
function supportOf(sound: unknown): AudioSupport | null {
    const game = (sound as { game?: { device?: { audio?: unknown } } } | null)?.game;
    const audio = game?.device?.audio;
    return audio && typeof audio === 'object' ? (audio as AudioSupport) : null;
}

function isUiSfxAsset(key: string): key is keyof typeof UI_SFX_ASSETS {
    return Object.prototype.hasOwnProperty.call(UI_SFX_ASSETS, key);
}

/**
 * THE way to play a UI blip (PMD-ONLINE-11, 2026-12-02).
 *
 * Phaser's `sound.play(key)` THROWS when `key` is not in the audio cache
 * ("Audio key "menuClick" not found in cache"). The UI blips are queued once,
 * by the preloader (`queueUiSfx`), and the boot goes on without any of them
 * that still failed after its retries, as it does for every boot file. So a
 * player on a slow or failing link can reach the menus with no blips in the
 * cache, and every raw `sound.play` there is a throw in the middle of a
 * click. The quiz's was after the answer was saved and before the next
 * question was shown, so the quiz could not move on while the file was
 * missing.
 *
 * So a blip plays only when its key is in the cache, and a missing UI key is
 * loaded late, in the background, into the game-global audio cache. The blip
 * that found it missing is dropped, not played on arrival: a click sound
 * heard seconds after the click is noise. The late load is tried at most
 * `BALANCE.uiSfxLateLoad.attempts` times a key per session, so a file that is
 * really gone costs a few requests rather than one per press, and each is
 * bounded by the boot's own per-file timeout.
 *
 * A key outside `UI_SFX_ASSETS` (the café kitchen's) is guarded the same way
 * but never loaded here: its own scene queues it.
 */
@Injectable({ providedIn: 'root' })
export class UiSfxService {
    private readonly assets = inject(AssetService);
    private readonly sceneService = inject(SceneService);

    /** Late loads started, per key, this session. */
    private readonly attempts = new Map<string, number>();
    /** Keys whose late load has not settled yet. */
    private readonly inFlight = new Set<string>();
    private readonly warned = new Set<string>();

    /**
     * Play `key` on `scene` (the current scene when none is given) if it is
     * in the audio cache; otherwise start its late load and play nothing.
     * Never throws. Returns whether a sound was started.
     */
    play(key: string, opts?: { volume?: number }, scene?: UiSfxScene): boolean {
        const target: UiSfxScene | undefined = scene ?? this.sceneService.getCurrentScene();
        if (!target?.sound || !target.cache?.audio) return false;
        if (!target.cache.audio.exists(key)) {
            this.loadLate(target, key);
            return false;
        }
        try {
            target.sound.play(key, opts);
            return true;
        } catch (err) {
            // A sound backend that fails on a key it holds is still never
            // allowed to take the click with it.
            if (isDevMode() && !this.warned.has(key)) {
                this.warned.add(key);
                console.warn(`[UiSfx] "${key}" is in the cache and still failed to play:`, err);
            }
            return false;
        }
    }

    private loadLate(scene: UiSfxScene, key: string): void {
        if (!isUiSfxAsset(key) || this.inFlight.has(key)) return;
        // Web Audio only. Phaser's HTML5 Audio fallback has no decoder to
        // hand a fetched file to, and its no-audio manager plays nothing.
        const decoder = decoderOf(scene.sound);
        if (!decoder) return;
        const sources = UI_SFX_ASSETS[key];
        const support = supportOf(scene.sound);
        // The source Phaser would pick, never one the device cannot decode:
        // an Ogg fetched on an iPhone before iOS 18.4 is a download that
        // `decodeAudioData` then rejects, three times a key.
        const path = support ? pickPlayableSource(sources, support) : sources[0];
        if (!path) return;
        const tried = this.attempts.get(key) ?? 0;
        if (tried >= BALANCE.uiSfxLateLoad.attempts) return;
        this.attempts.set(key, tried + 1);
        this.inFlight.add(key);
        // Its own fetch, not the scene's loader: a stalled blip on a scene's
        // loader would hold that scene's COMPLETE, and with it whatever else
        // the scene was loading, for the whole timeout. The cache is the
        // game's, so the key is there for every scene once it decodes.
        const cache = scene.cache.audio;
        void this.fetchAndDecode(decoder, path)
            .then(buffer => {
                if (!cache.exists(key)) cache.add(key, buffer);
            })
            .catch(() => undefined)
            .finally(() => this.inFlight.delete(key));
    }

    private async fetchAndDecode(decoder: DecodingSoundManager, path: string): Promise<AudioBuffer> {
        const response = await fetch(this.assets.getAssetUrl(path), {
            signal: AbortSignal.timeout(BALANCE.bootWatch.fileTimeoutMs),
        });
        if (!response.ok) throw new Error(`UI blip ${path}: HTTP ${response.status}`);
        return decoder.context.decodeAudioData(await response.arrayBuffer());
    }
}
