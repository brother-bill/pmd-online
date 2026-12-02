import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { EMPTY } from 'rxjs';
import { StoryTextDialogComponent } from './story-text-dialog.component';
import type { StoryTextData } from './story-text-dialog.component';
import { TranslationService } from '@singularity/ngx-utils';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { providePmdSoundFx } from '../../../../../shell/pmd-sound-fx.provider';
import { SceneService } from '../../../../../core/services/scene/scene.service';
import { AudioSettingsService } from '../../../../../core/services/audio-settings/audio-settings.service';
import { UI_SFX_ASSETS, UI_SFX_VOLUME, queueUiSfx } from '../../../../../shared/config/ui-sfx.config';

/**
 * The hub's dialogue was silent (playtest, 2026-09-12) while the same text
 * crawl blipped in the dungeon. Both go through THIS component, so the split
 * was never in the UI — `textSpeak` was loaded inside the dungeon scene's
 * `preload()`, and Phaser's audio cache is per game but filled per scene, so
 * every other scene's `sound.play('textSpeak')` threw "Audio key not found in
 * cache". `LibSoundFxService` swallows that (sound must never break the
 * typewriter), which turned a missing asset into plain quiet.
 *
 * So the fake scene below refuses keys it was never handed, exactly like
 * Phaser, and is given ONLY what the preloader queues — i.e. it is the hub,
 * which loads no sounds of its own. A blip that reaches `plays` is a blip the
 * hub can really make.
 */

/** Keys in the game-global audio cache after the preloader runs. */
function preloadedKeys(): Set<string> {
    const keys = new Set<string>();
    queueUiSfx({ audio: (key: string) => keys.add(key) }, path => `https://cdn.test/${path}`);
    return keys;
}

interface Played {
    key: string;
    volume?: number;
}

/** A scene whose sound manager has Phaser's missing-key semantics. */
function hubScene(cache = preloadedKeys()) {
    const plays: Played[] = [];
    const scene = {
        cache: { audio: { exists: (key: string) => cache.has(key) } },
        sound: {
            play(key: string, opts?: { volume?: number }) {
                if (!cache.has(key)) {
                    throw new Error(`Audio key "${key}" not found in cache`);
                }
                plays.push({ key, volume: opts?.volume });
            },
        },
    };
    return { plays, scene };
}

function render(lines: StoryTextData['lines'], cache?: Set<string>) {
    const hub = hubScene(cache);
    TestBed.configureTestingModule({
        imports: [StoryTextDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { lines } satisfies StoryTextData },
            { provide: DialogRef, useValue: { close: vi.fn(), keydownEvents: EMPTY } },
            { provide: PortraitLoaderService, useValue: {} },
            // The box keys its own chrome (the ▼ advance control, the choice
            // group's name); this spec is about sound, so a pass-through
            // keeps it out of ngx-translate's provider graph.
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: SceneService, useValue: { getCurrentScene: () => hub.scene } },
            providePmdSoundFx(),
        ],
    });
    const settings = TestBed.inject(AudioSettingsService);
    const fixture = TestBed.createComponent(StoryTextDialogComponent);
    fixture.detectChanges();
    return { ...hub, fixture, settings };
}

/** Run the crawl to its end (CHAR_MS = 25ms per character). */
function crawl(ms = 2000) {
    vi.advanceTimersByTime(ms);
}

describe('story dialogue typing SFX — the hub speaks like everywhere else', () => {
    beforeEach(() => {
        localStorage.clear();
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('blips per revealed character in a scene holding only the preloaded cache', () => {
        const { plays, fixture } = render(['Hello there, traveller!']);

        crawl();
        fixture.detectChanges();

        expect(plays.length).toBeGreaterThan(1);
        expect(plays.every(p => p.key === 'textSpeak')).toBe(true);
        expect(plays[0].volume).toBe(UI_SFX_VOLUME.textSpeak);
    });

    it('plays the same key the dungeon plays — the crawl needs no scene-local load', () => {
        // The regression in one line: the crawl's key must be one the
        // preloader puts in the cache, not one a single scene loads.
        expect(preloadedKeys().has('textSpeak')).toBe(true);
    });

    it('never blips faster than one per typed character', () => {
        const text = 'Six words is all it takes';
        const { plays, fixture } = render([text]);

        crawl();
        fixture.detectChanges();

        expect(plays.length).toBeLessThanOrEqual(text.length);
    });

    it('is silent while the master volume is off', () => {
        const { plays, settings, fixture } = render(['Hello there, traveller!']);
        settings.setMaster(0);

        crawl();
        fixture.detectChanges();

        expect(plays).toEqual([]);
    });

    it('is silent while the SFX volume is off', () => {
        const { plays, settings, fixture } = render(['Hello there, traveller!']);
        settings.setSfx(0);

        crawl();
        fixture.detectChanges();

        expect(plays).toEqual([]);
    });

    it('speaks again when the player turns the volume back up', () => {
        const { plays, settings, fixture } = render(['First line.', 'Second line.']);
        settings.setSfx(0);
        crawl();
        expect(plays).toEqual([]);

        settings.setSfx(1);
        // Advance to the next line the way a player does — click the box
        (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.story-box')!.click();
        crawl();
        fixture.detectChanges();

        expect(plays.length).toBeGreaterThan(0);
    });

    it('confirms a choice pick at the confirm level, same key', () => {
        const { plays, fixture } = render([
            {
                text: 'Will you take it?',
                choice: { id: 'gift', options: [{ key: 'take', label: 'Yes' }] },
            },
            'Then it is yours.',
        ]);

        crawl();
        fixture.detectChanges();
        const duringCrawl = plays.length;
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
            '.choice-option',
        )!.click();

        const confirm = plays[duringCrawl];
        expect(confirm.key).toBe('textSpeak');
        expect(confirm.volume).toBe(UI_SFX_VOLUME.textConfirm);
    });
});

/**
 * The structural half of the fix: one loader, in the preloader. A UI blip
 * queued inside any other scene's `preload()` is audible only in that scene,
 * which is how this bug is written — so it fails here instead of in a
 * playtest.
 */
describe('UI blips are loaded once, game-globally', () => {
    const SRC = join(import.meta.dirname, '../../../../..');

    function sourceFiles(dir: string): string[] {
        return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) return sourceFiles(full);
            return entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')
                ? [full]
                : [];
        });
    }

    it('no scene loads a UI blip into its own preload', () => {
        const offenders = sourceFiles(SRC).flatMap(file => {
            const source = readFileSync(file, 'utf8');
            return Object.keys(UI_SFX_ASSETS)
                .filter(key => source.includes(`load.audio('${key}'`))
                .map(key => `${file.replace(`${SRC}/`, '')}: ${key}`);
        });

        expect(
            offenders,
            'queue UI blips through queueUiSfx() in the preloader — a per-scene ' +
                'load.audio() is silent in every other scene',
        ).toEqual([]);
    });

    it('the preloader is the one place that queues them', () => {
        const preloader = readFileSync(
            join(SRC, 'shell/scenes/preloader/preloader.scene.ts'),
            'utf8',
        );
        expect(preloader).toContain('queueUiSfx(');
    });

    it('queues every key in the table, resolved through the asset service', () => {
        const queued: Record<string, string | string[]> = {};
        queueUiSfx(
            { audio: (key: string, url: string | string[]) => (queued[key] = url) },
            path => `https://cdn.test/${path}`,
        );

        // Every source, in order: Phaser loads the first the device plays.
        expect(queued).toEqual(
            Object.fromEntries(
                Object.entries(UI_SFX_ASSETS).map(([key, sources]) => [
                    key,
                    sources.map(path => `https://cdn.test/${path}`),
                ]),
            ),
        );
    });
});
