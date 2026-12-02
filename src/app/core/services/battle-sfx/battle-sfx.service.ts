import { Injectable, inject } from '@angular/core';
import Phaser from 'phaser';
import { AssetService } from '../asset.service';
import { SceneService } from '../scene/scene.service';
import { battleSfxPath } from '../../../shared/config/sfx-paths.config';

/**
 * One-shot battle sound effects from the CDN's PMDODump rip, one MP3 each
 * (`sound/battle/DUN_<Move_Name>.mp3`, `battleSfxPath`; original names kept
 * to preserve the move mapping). The rip itself is Ogg (759 files); the 307
 * keys the game can ask for were encoded to MP3 on 2026-12-02, so every
 * browser decodes them, Safari on iOS before 18.4 included.
 * `scripts/audio/battle-sfx-keys.ts` lists them, and a new one is encoded
 * with `scripts/audio/encode-mp3.ts`.
 *
 * SFX are Phaser-scene-scoped on purpose (unlike MusicService): a stray
 * move sound has no business outliving the dungeon scene. Files load on
 * demand; a move without its own file falls back to the generic
 * `DUN_Attack`, and known-missing keys are negative-cached so each 404 is
 * paid once.
 */
@Injectable({ providedIn: 'root' })
export class BattleSfxService {
    private readonly assets = inject(AssetService);
    private readonly sceneService = inject(SceneService);

    private readonly missing = new Set<string>();
    private readonly loading = new Map<string, Promise<boolean>>();

    // Mix level relative to other SFX; Phaser's global sound volume
    // (audio-settings sfxGain = master × sfx) multiplies on top.
    private static readonly VOLUME = 0.4;
    private static readonly FALLBACK = 'DUN_Attack';

    /** Play the SFX for a move by display name (e.g. "Aqua Tail"). */
    playMove(moveName: string): void {
        void this.playKey(this.moveKey(moveName), BattleSfxService.FALLBACK);
    }

    playMiss(): void {
        void this.playKey('DUN_Miss');
    }

    /** Sharp impact accent; DUN_Slash is an existing CDN battle one-shot. */
    playCritical(): void {
        void this.playKey('DUN_Slash', 'DUN_Hit_Neutral');
    }

    /** effectiveness > 1 super, < 1 not-very, 0 immune, 1/undefined neutral. */
    playHit(effectiveness?: number): void {
        let key = 'DUN_Hit_Neutral';
        if (effectiveness === 0) key = 'DUN_Hit_Immune';
        else if (effectiveness !== undefined && effectiveness > 1) key = 'DUN_Hit_Super_Effective';
        else if (effectiveness !== undefined && effectiveness < 1) key = 'DUN_Hit_NVE';
        void this.playKey(key, 'DUN_Hit_Neutral');
    }

    /** Play any raw `sound/battle` key (e.g. "EVT_Roar", "DUN_Transform"). */
    async play(key: string, opts?: { volume?: number }): Promise<void> {
        await this.playKey(key, undefined, opts?.volume);
    }

    /**
     * Fetch a `sound/battle` key ahead of its first play, so a sound that has
     * to land on its moment (a pickup, on the step) is not late by a
     * download the first time. Same cache, same negative cache as `play`.
     */
    preload(key: string): void {
        const scene = this.sceneService.getCurrentScene();
        if (!scene || !scene.sys?.isActive()) return;
        void this.ensureLoaded(scene, key);
    }

    /**
     * Play a one-shot that lives outside `sound/battle` — a fanfare such as
     * `FANFARE_PATHS.item`. Same on-demand load, negative cache and
     * scene scoping; `key` is the audio cache key, so it must name the file
     * uniquely (two paths under one key would play whichever loaded first).
     */
    async playAsset(key: string, path: string, opts?: { volume?: number }): Promise<void> {
        await this.playKey(key, undefined, opts?.volume, path);
    }

    /**
     * Moves the sound rip stores under their pre-Gen-6 one-word spelling —
     * the modern @pkmn display name slugifies to a key that doesn't exist, so
     * these silently fell back to the generic DUN_Attack thud. Verified
     * against the CDN: these are the ONLY two of the 954 dex move names whose
     * file exists under a different spelling.
     */
    private static readonly LEGACY_KEYS: Record<string, string> = {
        'Bubble Beam': 'DUN_BubbleBeam',
        'Conversion 2': 'DUN_Conversion2',
    };

    private moveKey(moveName: string): string {
        const legacy = BattleSfxService.LEGACY_KEYS[moveName];
        if (legacy) return legacy;
        const slug = moveName
            .replace(/[^A-Za-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '');
        return `DUN_${slug}`;
    }

    private async playKey(
        key: string,
        fallback?: string,
        volume?: number,
        path?: string,
    ): Promise<void> {
        const scene = this.sceneService.getCurrentScene();
        if (!scene || !scene.sys?.isActive()) return;

        const resolved = this.missing.has(key) && fallback ? fallback : key;
        const ok = await this.ensureLoaded(
            scene,
            resolved,
            resolved === key ? path : undefined,
        );
        if (!ok) {
            if (fallback && resolved !== fallback) {
                void this.playKey(fallback, undefined, volume);
            }
            return;
        }
        // The scene may have changed while the file loaded
        const live = this.sceneService.getCurrentScene();
        if (live?.cache.audio.exists(resolved)) {
            live.sound.play(resolved, { volume: volume ?? BattleSfxService.VOLUME });
        }
    }

    private ensureLoaded(
        scene: Phaser.Scene,
        key: string,
        path = battleSfxPath(key),
    ): Promise<boolean> {
        if (this.missing.has(key)) return Promise.resolve(false);
        if (scene.cache.audio.exists(key)) return Promise.resolve(true);

        const inFlight = this.loading.get(key);
        if (inFlight) return inFlight;

        const promise = new Promise<boolean>(resolve => {
            scene.load.audio(key, this.assets.getAssetUrl(path));
            const done = () => {
                this.loading.delete(key);
                const exists = scene.cache.audio.exists(key);
                if (!exists) this.missing.add(key);
                resolve(exists);
            };
            scene.load.once(Phaser.Loader.Events.COMPLETE, done);
            scene.load.once(Phaser.Loader.Events.FILE_LOAD_ERROR, done);
            scene.load.start();
        });
        this.loading.set(key, promise);
        return promise;
    }
}
