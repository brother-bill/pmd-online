import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import {
    ChangeDetectionStrategy,
    Component,
    HostListener,
    inject,
    isDevMode,
    signal,
} from '@angular/core';
import {
    ASSET_BASE_OVERRIDE_KEY,
    AssetService,
} from '../../../../core/services/asset.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { StoryStateService } from '../../../../core/services/story/story-state.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { getDungeonByIndex } from '../../../config/dungeon-registry';
import { DebugAssetMapComponent } from './debug-asset-map.component';
import { DebugAssetGalleryComponent } from './debug-asset-gallery.component';
import { AssetGalleryService } from '../../../../core/services/gallery/asset-gallery.service';

/**
 * F3 debug menu (user request): one-click resets for story progression,
 * dungeon progression and team levels, plus small conveniences — the
 * button UI over the same operations `__pmdTestApi` exposes. Available in
 * dev builds always and in prod with ?debug (the test-api gate). Most
 * resets take effect on the NEXT scene entry; the Reload button is the
 * honest "apply now".
 */
@Component({
    selector: 'app-debug-menu',
    standalone: true,
    imports: [DebugAssetMapComponent, DebugAssetGalleryComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (open()) {
            <div class="debug-panel" role="dialog" aria-label="Debug menu">
                <div class="debug-title">
                    DEBUG <span class="hint">{{ inputDevice.choose('(F3 to close)', '') }}</span>
                </div>

                @if (assetOverride(); as base) {
                    <div class="debug-override" role="status">
                        assets → {{ base }}
                        <button class="debug-link" (click)="clearAssetOverride()">
                            clear &amp; reload
                        </button>
                    </div>
                }

                <div class="debug-section">Story</div>
                <button class="debug-btn" (click)="run('Story reset (all)', resetStoryAll)">
                    Reset story — everything
                </button>
                <button class="debug-btn" (click)="run('Story reset (Act 1)', resetStoryAct1)">
                    Reset story — Act 1 only
                </button>

                <div class="debug-section">Progression</div>
                <button class="debug-btn" (click)="run('Dungeon progress reset', resetProgress)">
                    Reset dungeon progression
                </button>
                <button class="debug-btn" (click)="run('Cleared next dungeon', clearNextDungeon)">
                    Mark next dungeon cleared
                </button>

                <div class="debug-section">Team</div>
                <button class="debug-btn" (click)="run('Team reset to Lv 5', resetLevels)">
                    Reset team levels to 5
                </button>
                <button class="debug-btn" (click)="run('+1,000 Poké', addMoney)">
                    +1,000 Poké
                </button>

                <div class="debug-section">Assets</div>
                <button class="debug-btn" (click)="toggleAssetMap()">
                    {{ assetMapOpen() ? 'Close asset map' : 'Asset map (items / music / …)' }}
                </button>
                <!-- The map's moving half (doc 30 §4): every sheet PLAYED in
                     the hub at game scale, which a table of <img> cannot do. -->
                <button class="debug-btn" (click)="toggleGallery()">
                    {{ gallery.open() ? 'Close asset gallery' : 'Asset gallery (play any sheet)' }}
                </button>

                <div class="debug-section">Session</div>
                <button class="debug-btn" (click)="reload()">Reload page (apply resets)</button>
                <button
                    class="debug-btn danger"
                    (click)="wipeArmed() ? run('Save wiped', wipeSave) : wipeArmed.set(true)">
                    {{ wipeArmed() ? 'Click again to WIPE SAVE' : 'Wipe save (dev only)' }}
                </button>

                @if (status(); as s) {
                    <div class="debug-status" role="status">{{ s }}</div>
                }
            </div>
            @if (assetMapOpen()) {
                <app-debug-asset-map (closed)="assetMapOpen.set(false)" />
            }
        }
        <!-- OUTSIDE the F3 block on purpose. The gallery gates the square's
             own input while it is up (the walker must not run off while the
             owner types in the filter box), so it has to be closed by its own
             Close button — tucking it inside @if (open()) would let F3 hide
             it with the gate still on. It is also the one panel worth keeping
             open with the menu dismissed. -->
        @if (enabled && gallery.open()) {
            <app-debug-asset-gallery />
        }
    `,
    styles: [
        `
            :host {
                position: fixed;
                top: 0;
                left: 0;
                z-index: 10000;
            }

            .debug-panel {
                position: fixed;
                top: 12px;
                left: 12px;
                width: 240px;
                background: rgba(10, 14, 26, 0.94);
                border: 2px solid #4a5a7a;
                border-radius: 6px;
                padding: 10px;
                font-family: monospace;
                font-size: 12px;
                color: #d8e0f0;
                display: flex;
                flex-direction: column;
                gap: 4px;
                pointer-events: auto;
            }

            .debug-title {
                font-weight: bold;
                color: #ffd76a;
                margin-bottom: 2px;
            }

            .hint {
                font-weight: normal;
                color: #8892a8;
            }

            /* The asset-base override is invisible once the URL is gone —
               and a forgotten one means judging the WRONG assets, so it is
               stated in the header, not buried in a section. */
            .debug-override {
                border: 1px solid #7a6a3a;
                background: #2a2412;
                border-radius: 4px;
                padding: 4px 6px;
                color: #ffd76a;
                word-break: break-all;
            }

            .debug-link {
                display: block;
                margin-top: 2px;
                background: none;
                border: none;
                padding: 0;
                color: #9fc8ff;
                font: inherit;
                text-decoration: underline;
                cursor: pointer;
            }

            .debug-link:focus {
                outline: 2px solid var(--pmd-gold);
                outline-offset: -3px;
            }

            .debug-section {
                margin-top: 6px;
                color: #8892a8;
                text-transform: uppercase;
                font-size: 10px;
                letter-spacing: 0.08em;
            }

            .debug-btn {
                background: #1c2438;
                border: 1px solid #3a4a6a;
                border-radius: 4px;
                color: inherit;
                font: inherit;
                text-align: left;
                padding: 5px 8px;
                cursor: pointer;
            }

            .debug-btn:hover {
                background: #263352;
            }

            /* Same indicator as the dialogs, but this overlay is neither a CDK
               pane nor an app-pmd-dialog-frame, so it states it itself.
               Matches the canonical rule in styles.scss: :focus (a pad move
               is not a modality :focus-visible models) and a NEGATIVE offset
               (the menu's own scroll region clips anything drawn outside the
               border box). */
            .debug-btn:focus {
                outline: 2px solid var(--pmd-gold);
                outline-offset: -3px;
            }

            .debug-btn.danger {
                border-color: #7a3a3a;
                color: #ff9a9a;
            }

            .debug-btn.danger:hover {
                background: #402030;
            }

            .debug-status {
                margin-top: 6px;
                color: #9fe8a8;
                min-height: 1.2em;
            }
        `,
    ],
})
export class DebugMenuComponent {
    protected readonly inputDevice = inject(InputDeviceService);
    private readonly assets = inject(AssetService);
    private readonly save = inject(SaveService);
    private readonly progress = inject(ProgressService);
    private readonly storyState = inject(StoryStateService);
    private readonly db = inject(DatabaseService);
    protected readonly gallery = inject(AssetGalleryService);

    /** Same opt-in gate as __pmdTestApi / the floor-skip hotkeys. */
    protected readonly enabled =
        isDevMode() || new URLSearchParams(window.location.search).has('debug');

    protected readonly open = signal(false);
    protected readonly status = signal<string | null>(null);
    protected readonly wipeArmed = signal(false);
    protected readonly assetMapOpen = signal(false);

    /** The staging base in force (doc 30 §3.4), or null for the real CDN. */
    protected readonly assetOverride = signal(this.assets.getBaseOverride());

    /**
     * The two asset panels share the column to the right of this menu, so
     * only one of them is up at a time — two overlapping fixed panels is
     * the bug, not a layout to solve.
     */
    protected toggleAssetMap(): void {
        const next = !this.assetMapOpen();
        this.assetMapOpen.set(next);
        if (next) this.gallery.setOpen(false);
    }

    protected toggleGallery(): void {
        const next = !this.gallery.open();
        this.gallery.setOpen(next);
        if (next) this.assetMapOpen.set(false);
    }

    /**
     * Drop the override and reload. The base is read once at boot, so
     * nothing short of a reload can put this client back on the CDN.
     */
    protected clearAssetOverride(): void {
        try {
            window.localStorage.removeItem(ASSET_BASE_OVERRIDE_KEY);
        } catch {
            /* storage disabled — the reload below still drops a ?assets= URL */
        }
        const url = new URL(window.location.href);
        url.searchParams.delete('assets');
        window.location.replace(url.toString());
    }

    @HostListener('document:keydown.F3', ['$event'])
    onToggle(event: Event): void {
        if (!this.enabled) return;
        event.preventDefault(); // browser default F3 = find
        this.open.update(v => !v);
        this.wipeArmed.set(false);
        this.status.set(null);
    }

    /** Run one action; report success/failure inline (actions may override the label). */
    protected async run(label: string, action: () => Promise<void | string>): Promise<void> {
        this.wipeArmed.set(false);
        try {
            const detail = await action();
            this.status.set(`✔ ${detail ?? label} — applies on next scene entry`);
        } catch (error) {
            console.error('[Debug menu]', label, error);
            this.status.set(`✖ ${label} failed (see console)`);
        }
    }

    protected readonly resetStoryAll = async (): Promise<void> => {
        await this.storyState.resetStory();
    };

    protected readonly resetStoryAct1 = async (): Promise<void> => {
        await this.storyState.resetStory('act1');
    };

    protected readonly resetProgress = async (): Promise<void> => {
        await this.progress.reset();
    };

    /** Advance the story-gating progression one dungeon without playing it. */
    protected readonly clearNextDungeon = async (): Promise<string> => {
        const index = this.progress.highestUnlockedIndex();
        const def = getDungeonByIndex(index);
        if (!def) throw new Error(`No dungeon at index ${index}`);
        await this.progress.markCleared(def.index, def.id);
        return `Cleared ${def.displayName} (d${def.index})`;
    };

    /** Back to the starting level — the "fresh game" team state. */
    protected readonly resetLevels = async (): Promise<void> => {
        const roster = await this.save.getRoster();
        for (const entry of roster) {
            await this.save.updateRosterEntry(entry.id, { level: 5, xp: 0 });
        }
    };

    protected readonly addMoney = async (): Promise<void> => {
        await this.save.earnMoney(1000);
    };

    protected readonly wipeSave = async (): Promise<void> => {
        await this.db.clearDatabase();
        window.location.reload();
    };

    protected reload(): void {
        window.location.reload();
    }
}
