import { Injectable, inject } from '@angular/core';
import Phaser from 'phaser';
import { AssetService } from '../asset.service';
import { SceneService } from '../scene/scene.service';
import { battleSfxSources } from '../../../shared/config/sfx-sources.config';
import type { AudioSources } from '../../../shared/lib/audio/playable-source';
import { BALANCE } from '../../../shared/config/balance.config';
import { capQueuedFileTimeouts } from '../../boot/boot-file-retry';

/**
 * One-shot battle sound effects from the CDN's PMDODump rip
 * (`sound/battle/DUN_<Move_Name>.ogg`, 759 files — original names kept to
 * preserve the move mapping).
 *
 * SFX are Phaser-scene-scoped on purpose (unlike MusicService): a stray
 * move sound has no business outliving the dungeon scene. Files load on
 * demand; a move without its own file falls back to the generic
 * `DUN_Attack`, and known-missing keys are negative-cached so each 404 is
 * paid once.
 *
 * Every key loads as its Ogg and then its MP3 twin (`battleSfxSources`,
 * PMD-ONLINE-11): Phaser fetches the first one the device can play, so only
 * a browser without Ogg (Safari on iOS before 18.4) asks for the MP3. Until
 * the owner uploads the twins that request is a 404, negative-cached like
 * any other, so the iPhone pays one request per key and stays quiet as before.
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
     * `FANFARE_SOURCES.item`. Same on-demand load, negative cache and
     * scene scoping; `key` is the audio cache key, so it must name the file
     * uniquely (two paths under one key would play whichever loaded first).
     * Several paths are sources in order of preference: Phaser loads the
     * first the device can play.
     */
    async playAsset(key: string, path: string | AudioSources, opts?: { volume?: number }): Promise<void> {
        await this.playKey(key, undefined, opts?.volume, typeof path === 'string' ? [path] : path);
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
        sources?: AudioSources,
    ): Promise<void> {
        const scene = this.sceneService.getCurrentScene();
        if (!scene || !scene.sys?.isActive()) return;

        const resolved = this.missing.has(key) && fallback ? fallback : key;
        const ok = await this.ensureLoaded(
            scene,
            resolved,
            resolved === key ? sources : undefined,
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
        sources: AudioSources = battleSfxSources(key),
    ): Promise<boolean> {
        if (this.missing.has(key)) return Promise.resolve(false);
        if (scene.cache.audio.exists(key)) return Promise.resolve(true);

        const inFlight = this.loading.get(key);
        if (inFlight) return inFlight;

        const promise = new Promise<boolean>(resolve => {
            const load = scene.load;
            let settled = false;
            // `cancelled`: the scene went away mid-load. Nothing is known
            // about the file, so it is neither cached nor marked missing,
            // and the next play on a live scene asks for it again.
            const finish = (outcome: 'settled' | 'cancelled') => {
                if (settled) return;
                settled = true;
                load.off(Phaser.Loader.Events.COMPLETE, onComplete);
                load.off(Phaser.Loader.Events.FILE_LOAD_ERROR, onError);
                scene.events?.off(Phaser.Scenes.Events.SHUTDOWN, onShutdown);
                this.loading.delete(key);
                if (outcome === 'cancelled') {
                    resolve(false);
                    return;
                }
                const exists = scene.cache.audio.exists(key);
                if (!exists) this.missing.add(key);
                resolve(exists);
            };
            const onComplete = () => finish('settled');
            // Only THIS key's failure: another file's error on the same
            // loader used to settle this wait early and mark a sound that
            // was still downloading as missing for the whole session.
            const onError = (file: { key?: string } | undefined) => {
                if (file?.key === key) finish('settled');
            };
            // Phaser's loader drops every listener at shutdown, so a load cut
            // off there never reached COMPLETE and the key stayed "in
            // flight", silent, for the session.
            const onShutdown = () => finish('cancelled');

            load.audio(key, sources.map(path => this.assets.getAssetUrl(path)));
            // A mid-scene load gets no request bound from Phaser (`timeout:
            // 0`). This file shares the scene's loader with whatever the
            // scene loads next, and that loader's COMPLETE waits for every
            // file on it: one hung sound held a dungeon floor's build
            // (`ensureItemTexturesLoaded`) for good (docs/ios-compat-audit.md, F3).
            if (load.list) capQueuedFileTimeouts(load.list, BALANCE.sceneLoading.fileTimeoutMs);
            load.on(Phaser.Loader.Events.COMPLETE, onComplete);
            load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, onError);
            scene.events?.once(Phaser.Scenes.Events.SHUTDOWN, onShutdown);
            load.start();
        });
        this.loading.set(key, promise);
        return promise;
    }
}
