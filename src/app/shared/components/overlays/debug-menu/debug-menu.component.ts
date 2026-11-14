import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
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
import { ProgressionService } from '../../../../core/services/progression/progression.service';
import { StoryStateService } from '../../../../core/services/story/story-state.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { HomeDeedsService } from '../../../../core/services/home/home-deeds.service';
import { GardenService } from '../../../../core/services/home/garden.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { BALANCE } from '../../../config/balance.config';
import { WATERING_CAN_ID } from '../../../config/item-registry';
import { DUNGEON_REGISTRY } from '../../../config/dungeon-registry';
import { FURNITURE_REGISTRY } from '../../../config/furniture-registry';
import { SWATCH_LIST } from '../../../config/swatch-registry';
import { HOME_TIERS, PLOT_GRANT_BEAT } from '../../../config/home.config';
import { RANK_TIERS } from '../../../config/rank.config';
import { poolUsage } from '../../../lib/items/storage-pools';
import { DebugAssetMapComponent } from './debug-asset-map.component';
import { DebugAssetGalleryComponent } from './debug-asset-gallery.component';
import { DebugZoneBrowserComponent } from './debug-zone-browser.component';
import { DebugGardenPanelComponent } from './debug-garden-panel.component';
import { zoneDevToolsOpen } from '../../../../core/scenes/zone/enter-zone';
import { AssetGalleryService } from '../../../../core/services/gallery/asset-gallery.service';
import { environment } from '../../../../../environments/environment';
import {
    captureRenderGraph,
    compactRenderGraph,
    renderGraphNodeCount,
} from '../../../lib/rendering/render-graph';
import { DebugToolsService } from '../../../../core/services/debug-tools/debug-tools.service';
import { LibGameButtonDirective, copyText } from '@singularity/ngx-ui';
import { TranslatePipe } from '@ngx-translate/core';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { openSpriteViewer } from '../../../../core/services/sprite-viewer/open-sprite-viewer';

/**
 * F3 debug menu (user request): one-click resets for story progression,
 * dungeon progression and team levels, plus small conveniences — the
 * button UI over the same operations `__pmdTestApi` exposes. Available in
 * dev builds always, in the `e2e` build via `environment.debugHooks`, and in
 * prod with ?debug (the test-api gate). Most resets take effect on the NEXT
 * scene entry; the Reload button is the honest "apply now".
 *
 * It also goes the OTHER way (owner request 2026-09-20): a fresh local save
 * cannot reach base building at all — the plot is a story grant, the rooms
 * are bank-priced deeds and the palette is whatever furniture you own — so
 * there is a "Base building" block that fast-forwards to that state, plus
 * levels / money / rank / clears for getting to late-game content without
 * playing to it. Every one of those writes through the SAME service method
 * the earned path uses; none of them reach into RxDB directly, and none of
 * them delete player data.
 */

/** Ceiling for the debug level jumps (the series' own cap). */
const MAX_TEAM_LEVEL = 100;
/** Watering cans the garden kit hands over — enough not to think about it. */
const GARDEN_KIT_CANS = 3;
@Component({
    selector: 'app-debug-menu',
    standalone: true,
    imports: [
        DebugAssetMapComponent,
        DebugAssetGalleryComponent,
        DebugZoneBrowserComponent,
        DebugGardenPanelComponent,
        LibGameButtonDirective,
        TranslatePipe,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(document:keydown.F3)': 'onToggle($event)',
        '(keydown)': 'keepKeys($event)',
    },
    template: `
        @if (open()) {
            <div class="debug-panel" role="dialog" aria-label="Debug menu">
                <div class="debug-title">
                    DEBUG <span class="hint">{{ inputDevice.choose('(F3 to close)', '') }}</span>
                </div>

                @if (assetOverride(); as base) {
                    <div class="debug-override" role="status">
                        assets → {{ base }}
                        <button type="button" class="debug-link" (click)="clearAssetOverride()">
                            clear &amp; reload
                        </button>
                    </div>
                }

                <div class="debug-section">Story</div>
                <button type="button" class="debug-btn" (click)="run('Story reset (all)', resetStoryAll)">
                    Reset story — everything
                </button>
                <button type="button" class="debug-btn" (click)="run('Story reset (Act 1)', resetStoryAct1)">
                    Reset story — Act 1 only
                </button>
                <button type="button" class="debug-btn" (click)="run('Missions reset', resetMissions)">
                    Reset missions — every accepted job
                </button>

                <div class="debug-section">Progression</div>
                <button type="button" class="debug-btn" (click)="run('Dungeon progress reset', resetProgress)">
                    Reset dungeon progression
                </button>
                <button type="button" class="debug-btn" (click)="run('Cleared next dungeon', clearNextDungeon)">
                    Mark next dungeon cleared
                </button>
                <button type="button" class="debug-btn" (click)="run('All dungeons cleared', clearAllDungeons)">
                    Mark every dungeon cleared
                </button>
                <button type="button" class="debug-btn" (click)="run('Rank maxed', maxRank)">
                    Rank up to {{ topRank.name }}
                </button>

                <div class="debug-section">Team</div>
                <button type="button" class="debug-btn" (click)="run('Team reset to Lv 5', resetLevels)">
                    Reset team levels to 5
                </button>
                <button type="button" class="debug-btn" (click)="run('Team +10 levels', levelUp10)">
                    Team +10 levels
                </button>
                <button type="button" class="debug-btn" (click)="run('Team set to Lv 50', setLevel50)">
                    Set team to Lv 50
                </button>
                <button type="button" class="debug-btn" (click)="run('Team rested', restTeam)">
                    Rest team (full PP)
                </button>
                <button type="button" class="debug-btn" (click)="run('+1,000 Poké', addMoney)">
                    +1,000 Poké
                </button>
                <button type="button" class="debug-btn" (click)="run('+100,000 Poké', addBigMoney)">
                    +100,000 Poké
                </button>

                <div class="debug-section">Base building</div>
                <button type="button" class="debug-btn" (click)="run('Plot granted', unlockPlot)">
                    Unlock the plot (campsite)
                </button>
                <button type="button" class="debug-btn" (click)="run('Deeds bought', buyAllDeeds)">
                    Buy every home deed (→ yard)
                </button>
                <button type="button" class="debug-btn" (click)="run('Furniture granted', grantFurniture)">
                    Grant every furniture piece
                </button>
                <button type="button" class="debug-btn" (click)="run('Swatches granted', grantSwatches)">
                    Grant starter wall / floor swatches
                </button>

                <div class="debug-section">Garden</div>
                <button type="button" class="debug-btn" (click)="run('Garden kit granted', grantGardenKit)">
                    Grant flower beds + watering can
                </button>
                <button type="button" class="debug-btn" (click)="run('Starter garden planted', plantGarden)">
                    Plant a starter garden (needs the plot open)
                </button>
                <button type="button" class="debug-btn" (click)="run('Garden day advanced', advanceGardenDay)">
                    Advance the garden one day
                </button>
                <button type="button" class="debug-btn" (click)="run('Night slept', sleepNight)">
                    Sleep a night (once per real day)
                </button>
                <!-- Live controls + readout (owner 2026-11-04): applies at once,
                     in the 2D plot and the 3D camp alike. -->
                <div class="debug-section">Garden (live)</div>
                <app-debug-garden-panel />

                <div class="debug-section">Assets</div>
                <button type="button" class="debug-btn" (click)="toggleAssetMap()">
                    {{ assetMapOpen() ? 'Close asset map' : 'Asset map (items / music / …)' }}
                </button>
                <!-- The map's moving half (doc 30 §4): every sheet PLAYED in
                     the hub at game scale, which a table of <img> cannot do. -->
                <button type="button" class="debug-btn" (click)="toggleGallery()">
                    {{ gallery.open() ? 'Close asset gallery' : 'Asset gallery (play any sheet)' }}
                </button>
                <!-- Any species, any animation, through the game's own
                     sprite code (owner request 2026-11-14). A CDK dialog, so
                     the menu closes as it opens. -->
                @if (debugTools.canUseSpriteViewer()) {
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="debug-lib-btn"
                        data-testid="debug-open-sprite-viewer"
                        (click)="openSpriteViewer()">
                        {{ 'spriteViewer.openFromMenu' | translate }}
                    </button>
                }
                <!-- Dev and e2e builds only: NOT the admin-under-?debug path
                     that opens the rest of this menu in production. -->
                @if (zoneBrowserAllowed) {
                    <button type="button" class="debug-btn" (click)="toggleZoneBrowser()">
                        {{ zoneBrowserOpen() ? 'Close zone browser' : 'Zone browser (paintings + maps)' }}
                    </button>
                }

                <!-- Doc 47 P4-7: one frame's render-node tree, the same
                     capture as __pmdTestApi.renderGraph(), with repeated
                     siblings folded. Too long for a 240px panel, so it goes
                     to the console and the clipboard and the status line
                     says how big it was, and whether the clipboard took it. -->
                <div class="debug-section">Renderer</div>
                <button type="button" class="debug-btn" (click)="dumpRenderGraph()">
                    Render graph (next frame → console)
                </button>

                <div class="debug-section">Session</div>
                <button type="button" class="debug-btn" (click)="reload()">Reload page (apply resets)</button>
                <button type="button"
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
            <!-- Deferred so its 452-row table and map code stay out of the
                 main chunk; the gate is checked again here, not just on the
                 button. -->
            @if (zoneBrowserAllowed && zoneBrowserOpen()) {
                @defer (on immediate) {
                    <app-debug-zone-browser (closed)="zoneBrowserOpen.set(false)" />
                }
            }
        }
        <!-- OUTSIDE the F3 block on purpose. The gallery gates the square's
             own input while it is up (the walker must not run off while the
             owner types in the filter box), so it has to be closed by its own
             Close button — tucking it inside @if (open()) would let F3 hide
             it with the gate still on. It is also the one panel worth keeping
             open with the menu dismissed. -->
        @if (enabled() && gallery.open()) {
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
                /* 1152px tall on a 1280x720 page (measured 2026-09-27):
                   without a scroll region the Renderer and Session buttons
                   sat off the bottom, out of reach of a pointer. The host
                   is a sibling of .overlay-wrapper, not inside it, so this
                   is real screen px and the viewport is the bound. */
                max-height: calc(100dvh - 24px);
                overflow-y: auto;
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

            .debug-btn.danger {
                border-color: #7a3a3a;
                color: #ff9a9a;
            }

            .debug-btn.danger:hover {
                background: #402030;
            }

            /* The one ngx-ui button in this panel keeps the panel's size. */
            .debug-lib-btn {
                font: inherit;
                text-align: left;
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
    private readonly progression = inject(ProgressionService);
    private readonly storyState = inject(StoryStateService);
    private readonly db = inject(DatabaseService);
    private readonly deeds = inject(HomeDeedsService);
    protected readonly gallery = inject(AssetGalleryService);
    private readonly garden = inject(GardenService);
    private readonly scenes = inject(SceneService);
    protected readonly debugTools = inject(DebugToolsService);
    private readonly dialogs = inject(DialogService);

    /** Top of the rank ladder — named on the button so the two never drift. */
    protected readonly topRank = RANK_TIERS[RANK_TIERS.length - 1];

    /**
     * The debug-tools gate (an admin under `?debug`), plus the two build
     * flags that open the menu with no `?debug` at all: a dev build and the
     * e2e build's `debugHooks`. Both are false in a production build by
     * construction (`environment.spec.ts`), so there it is the gate alone.
     * Computed, because the admin grant lands a round trip after boot.
     */
    protected readonly enabled = computed(
        () => isDevMode() || environment.debugHooks || this.debugTools.canUseDebugTools(),
    );

    protected readonly open = signal(false);
    protected readonly status = signal<string | null>(null);
    protected readonly wipeArmed = signal(false);
    protected readonly assetMapOpen = signal(false);
    protected readonly zoneBrowserOpen = signal(false);

    /**
     * The zone browser's own gate (`zoneDevToolsOpen`): a dev build or the
     * e2e build's `debugHooks`, and never `canUseDebugTools()` alone — an
     * admin under `?debug` in production gets the menu but not this panel.
     */
    protected readonly zoneBrowserAllowed = zoneDevToolsOpen();

    /** The staging base in force (doc 30 §3.4), or null for the real CDN. */
    protected readonly assetOverride = signal(this.assets.getBaseOverride());

    /**
     * The two asset panels and the zone browser share the column to the
     * right of this menu, so only one of them is up at a time — two
     * overlapping fixed panels is the bug, not a layout to solve.
     */
    protected toggleAssetMap(): void {
        const next = !this.assetMapOpen();
        this.assetMapOpen.set(next);
        if (next) {
            this.gallery.setOpen(false);
            this.zoneBrowserOpen.set(false);
        }
    }

    protected toggleGallery(): void {
        const next = !this.gallery.open();
        this.gallery.setOpen(next);
        if (next) {
            this.assetMapOpen.set(false);
            this.zoneBrowserOpen.set(false);
        }
    }

    protected toggleZoneBrowser(): void {
        const next = !this.zoneBrowserOpen();
        this.zoneBrowserOpen.set(next);
        if (next) {
            this.assetMapOpen.set(false);
            this.gallery.setOpen(false);
        }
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

    /**
     * Record the next frame's render graph and hand it over. Not `run()`:
     * that one's status promises "applies on next scene entry", and this
     * changes nothing.
     */
    protected async dumpRenderGraph(): Promise<void> {
        this.wipeArmed.set(false);
        const game = this.scenes.getCurrentScene()?.game;
        if (!game) {
            this.status.set('✖ Render graph: no scene yet');
            return;
        }
        try {
            const graph = await captureRenderGraph(game);
            const compact = compactRenderGraph(graph);
            console.info(`[Debug menu] render graph, one frame:\n${compact}`);
            const copied = await copyText(compact, document);
            this.status.set(
                `✔ Render graph: ${renderGraphNodeCount(graph)} nodes in ` +
                    `${renderGraphNodeCount(compact)} lines — in the console` +
                    (copied ? ' and on the clipboard' : ' (the clipboard refused)'),
            );
        } catch (error) {
            this.status.set(`✖ Render graph: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    /** F3 → Sprite viewer: the menu steps aside for the dialog. */
    protected openSpriteViewer(): void {
        this.wipeArmed.set(false);
        this.open.set(false);
        void openSpriteViewer(this.dialogs, this.debugTools);
    }

    onToggle(event: Event): void {
        if (!this.enabled()) return;
        event.preventDefault(); // browser default F3 = find
        this.open.update(v => !v);
        this.wipeArmed.set(false);
        this.status.set(null);
    }

    /**
     * Keys pressed INSIDE the menu are the menu's (owner 2026-11-04, testing
     * the garden over the 3D camp): Tab moves between its buttons instead of
     * opening the town menu (a document listener), and SPACE / ENTER / the
     * arrows do not also reach the walker (Phaser listens on the window).
     * F3 and Escape go on, so the menu still closes. The 3D camera's own
     * keys are heard in the capture phase and are not affected.
     */
    protected keepKeys(event: KeyboardEvent): void {
        if (event.key === 'F3' || event.key === 'Escape') return;
        event.stopPropagation();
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

    /** Clears a stuck board (2026-09-23) without touching the rest of the save. */
    protected readonly resetMissions = async (): Promise<string> => {
        const removed = await this.save.resetMissions();
        return `Missions reset (${removed} removed)`;
    };

    protected readonly resetProgress = async (): Promise<void> => {
        await this.progress.reset();
        await this.progression.refresh();
    };

    /**
     * Advance the progression one dungeon without playing it.
     *
     * "Next" is the lowest-index dungeon that is OPEN and not yet cleared —
     * not `getDungeonByIndex(highestUnlockedIndex)`, which was the chain's
     * definition and stopped being a definition when the web landed (doc 21
     * §3.3: `index` is an id, and `highestUnlockedIndex` is now a permissive
     * bound that may well name a dungeon in a region you have not reached).
     */
    protected readonly clearNextDungeon = async (): Promise<string> => {
        await this.progression.refresh();
        const def = DUNGEON_REGISTRY.find(
            d => this.progress.isUnlocked(d.id) && !this.progress.isCleared(d.id),
        );
        if (!def) throw new Error('Every open dungeon is already cleared');
        await this.progression.recordClear(def);
        return `Cleared ${def.displayName} (d${def.index})`;
    };

    /** Every dungeon cleared at once — also opens the Wares swatch shelf,
     *  which gates on the cleared set (`unlockedSwatches`, doc 22 §5.3). */
    protected readonly clearAllDungeons = async (): Promise<string> => {
        for (const def of DUNGEON_REGISTRY) {
            await this.progress.markCleared(def.index, def.id);
        }
        await this.progression.refresh();
        return `Cleared all ${DUNGEON_REGISTRY.length} dungeons`;
    };

    /**
     * Jump to the top rank tier. This is the debug menu's answer to the
     * storage cap as much as to the badge: rank decides `bagSlots` and
     * `storageCap` (rank.config), so a Normal-rank save has 64 storage
     * slots and cannot hold the furniture catalogue below. Several town
     * features gate on a rank tier too (town-features.ts).
     *
     * Goes through `awardRp`, not a profile patch, so the crossed tiers'
     * money lands and their prize items are QUEUED in the grant ledger the
     * way an earned rank-up queues them — they arrive at the next hub entry.
     */
    protected readonly maxRank = async (): Promise<string> => {
        const profile = await this.save.getProfile();
        const gap = Math.max(0, this.topRank.rpNeeded - profile.rankPoints);
        const { newRp, crossed } = await this.save.awardRp(gap);
        return `Rank ${this.topRank.name} — ${newRp} RP, ${crossed.length} tier(s) crossed`;
    };

    /** Back to the starting level — the "fresh game" team state. */
    protected readonly resetLevels = async (): Promise<void> => {
        const roster = await this.save.getRoster();
        for (const entry of roster) {
            await this.save.updateRosterEntry(entry.id, { level: 5, xp: 0 });
        }
    };

    protected readonly levelUp10 = (): Promise<string> => this.setTeamLevels(l => l + 10);

    protected readonly setLevel50 = (): Promise<string> => this.setTeamLevels(() => 50);

    /**
     * Re-level the whole roster, storage members included — the base and the
     * team are the same save, and a debug jump that skipped the bench would
     * be a trap the next time one is swapped in.
     *
     * `xp: 0` matches `resetLevels`: xp is progress WITHIN the level, so
     * carrying it across a jump means nothing. Stored movesets are left
     * alone; an entry with an empty `moves` array (how the roster is seeded)
     * derives a level-appropriate kit at dungeon entry, so it follows the
     * new level by itself.
     */
    private async setTeamLevels(next: (level: number) => number): Promise<string> {
        const roster = await this.save.getRoster();
        let changed = 0;
        for (const entry of roster) {
            const level = Math.max(1, Math.min(MAX_TEAM_LEVEL, Math.round(next(entry.level))));
            if (level === entry.level) continue;
            await this.save.updateRosterEntry(entry.id, { level, xp: 0 });
            changed++;
        }
        return `Leveled ${changed}/${roster.length} team member(s)`;
    }

    /**
     * Full PP for everyone. `pp` is parallel to `moves` and an ABSENT entry
     * reads as the move's max, so an empty array is "fully rested" for any
     * moveset — it cannot go stale against a kit that changes with level.
     */
    protected readonly restTeam = async (): Promise<string> => {
        const roster = await this.save.getRoster();
        for (const entry of roster) {
            await this.save.updateRosterEntry(entry.id, { pp: [] });
        }
        return `Rested ${roster.length} team member(s)`;
    };

    protected readonly addMoney = async (): Promise<void> => {
        await this.save.earnMoney(1000);
    };

    /** Enough to actually buy something — deeds alone cost 77,500. */
    protected readonly addBigMoney = async (): Promise<void> => {
        await this.save.earnMoney(100000);
    };

    // ─── base building (doc 22) ───

    /**
     * Hand over the west-road plot without Persian's cutscene (doc 22 §2).
     *
     * The scene does exactly two things — mark `square.plot` and stamp home
     * tier 0 — and `HomeDeedsService.healGrantedPlot()` is already the
     * second of them (it exists to repair saves that got the beat without
     * the tier). So this marks the beat and lets the heal do the stamping,
     * rather than writing `pmdHome` from here. Idempotent both times.
     */
    protected readonly unlockPlot = async (): Promise<string> => {
        await this.storyState.markBeat(PLOT_GRANT_BEAT);
        const granted = await this.deeds.healGrantedPlot();
        const tier = await this.deeds.ownedTier();
        return granted ? 'Plot granted (campsite, tier 0)' : `Plot already granted (tier ${tier})`;
    };

    /**
     * Walk the whole deed ladder — campsite → cabin → house → extension →
     * yard — so the editor has real rooms to decorate.
     *
     * Deeds are paid from the BANK (doc 22 §9), so the vault is topped up
     * first and every purchase still goes through `HomeDeedsService.buy`:
     * the gate check, `growHomeRooms` and the refund-on-failure all live
     * behind it, and reproducing them here would be a second implementation
     * of the one thing that must not disagree with itself.
     */
    protected readonly buyAllDeeds = async (): Promise<string> => {
        await this.unlockPlot();
        const owed = HOME_TIERS.reduce((sum, tier) => sum + tier.loanPoke, 0);
        const banked = (await this.save.getProfile()).bankMoney ?? 0;
        const short = Math.max(0, owed - banked);
        if (short > 0) {
            await this.save.earnMoney(short);
            await this.save.depositMoney(short);
        }
        const bought: number[] = [];
        // Bounded rather than `while (true)`: a `buy` that reported success
        // without advancing the tier would otherwise spin forever.
        for (let step = 0; step < HOME_TIERS.length; step++) {
            const next = await this.deeds.nextTier();
            if (!next) break;
            const result = await this.deeds.buy(next.tier);
            if (!result.ok) {
                return `Stopped at tier ${next.tier} (${result.reason}) — bought ${bought.length}`;
            }
            bought.push(next.tier);
        }
        return `Home at tier ${await this.deeds.ownedTier()} — bought ${bought.length} deed(s)`;
    };

    /**
     * One of every furniture row (doc 22 §5.1), which is what the base
     * editor's palette is built from (`HomeEditorStore.refreshCatalogue`
     * reads storage + bag and keeps the ids `FURNITURE_REGISTRY` knows).
     */
    protected readonly grantFurniture = (): Promise<string> =>
        this.grantEach(Object.keys(FURNITURE_REGISTRY), 'furniture');

    /**
     * A bounded starter set of wallpapers and floors, not the catalogue:
     * `SWATCH_LIST` is two per dungeon atlas over 104 dungeons, and the
     * storeroom holds 64 at Normal rank. Wall + floor for the first four
     * dungeons covers the static (`atlas`) shape, and every `sheet` row is
     * included because those are the handful of ANIMATED swatches (doc 31
     * §2.2, D3) and there is no other cheap way to see one.
     */
    protected readonly grantSwatches = (): Promise<string> => {
        const early = new Set(DUNGEON_REGISTRY.slice(0, 4).map(d => d.id));
        const ids = SWATCH_LIST.filter(
            s => s.art.kind === 'sheet' || early.has(s.dungeonId),
        ).map(s => s.id);
        return this.grantEach(ids, 'swatches');
    };

    /**
     * Put one of each id somewhere the base editor's placement debit can
     * actually REACH: usable storage under the rank cap first, the bag
     * second. This is `HomeEditorStore.returnToInventory`'s routing, and
     * deliberately not `bankToStorage` — that path's over-cap surplus lands
     * in the withdraw-only `lockedQty` bin, which neither
     * `consumeFromStorage` nor `removeFromBag` can touch, so a "granted"
     * piece would list in the palette and then refuse to place. That is the
     * bug fixed on 2026-09-20; handing it back through a debug button would
     * be reintroducing it under a friendlier name.
     *
     * Room is made BEFORE granting, not apologised for after. Each id counts
     * toward its own limit (doc 57): furniture is home storage's, whose
     * campsite number already holds the 97-row catalogue, but anything that
     * counts toward Kangaskhan's limit is held to the rank (64 at Normal,
     * rank.config). That cap IS the rank, so when the ids would overflow it
     * the rank goes up — and the status line says it did, because a button
     * that silently promotes your team is worse than one that refuses.
     * Nothing is deleted to make room, and any refusal that still happens is
     * COUNTED and reported rather than swallowed.
     */
    private async grantEach(itemIds: readonly string[], label: string): Promise<string> {
        const [storage, caps] = await Promise.all([this.save.getStorage(), this.save.getStorageCaps()]);
        const wanted = [...storage, ...itemIds.map(itemId => ({ itemId, qty: 1 }))];
        let note = '';
        if (poolUsage(wanted, 'kangaskhan') > caps.kangaskhan) {
            await this.maxRank();
            note = `, rank → ${this.topRank.name} for room`;
        }
        let stored = 0;
        let bagged = 0;
        let refused = 0;
        for (const itemId of itemIds) {
            if (await this.save.storeGranted(itemId, 1)) stored++;
            else if (await this.save.addToBag(itemId, 1, { enforceCap: true })) bagged++;
            else refused++;
        }
        const parts = [`${stored} → storage`];
        if (bagged > 0) parts.push(`${bagged} → bag`);
        if (refused > 0) parts.push(`${refused} REFUSED (no room)`);
        return `Granted ${label}: ${parts.join(', ')}${note}`;
    }

    // ─── the garden (doc 31 §2.1) ───

    /**
     * Flowers to plant and the can to water them with (owner request
     * 2026-09-20: "not sure if I'm seeing watering mechanics").
     *
     * "Grant every furniture piece" above already includes the ten beds —
     * they are furniture rows — but NOT the watering can, which is a bag
     * ITEM and the one gate `GardenService.water` actually checks. So a
     * tester who pressed every button in the Base-building block still got
     * "this wants a watering can" at the flower. This grants both, plus a
     * handful of cans so losing one to a bag sort is not the end of it.
     *
     * The two rows granted here are the ones the starter garden plants, so
     * the palette can extend a planted bed rather than starting a third
     * species nothing can cross with.
     */
    protected readonly grantGardenKit = async (): Promise<string> => {
        const beds = BALANCE.debugStarterGarden.map(row => row.furnitureId);
        const granted = await this.grantEach([...new Set(beds)], 'flower beds');
        const cans = await this.save.addToBag(WATERING_CAN_ID, GARDEN_KIT_CANS, {
            enforceCap: true,
        });
        return `${granted}; watering can ×${GARDEN_KIT_CANS} ${cans ? '→ bag' : 'REFUSED (bag full)'}`;
    };

    /**
     * Put six beds in the yard without the editor.
     *
     * Goes through the live PlotScene, not through `HomeEditorStore` from
     * here: the scene owns the yard's geometry (which cells the terrain
     * refuses, where the house stands) and the redraw, and a placement
     * written behind its back would sit in the save without appearing until
     * the next scene entry. The honest failure — "you are not on the plot" —
     * is better than a button that writes something nobody can see.
     */
    protected readonly plantGarden = async (): Promise<string> => {
        const scene = this.scenes.getCurrentScene() as unknown as {
            debugPlantGarden?: () => Promise<{ planted: number; reason?: string }>;
        } | undefined;
        if (!scene?.debugPlantGarden) {
            return 'Not on the plot — walk the west road first, then press this';
        }
        const result = await scene.debugPlantGarden();
        if (result.planted === 0) return `Planted nothing (${result.reason ?? 'unknown'})`;
        return `Planted ${result.planted} bed(s) — water them, then advance a day`;
    };

    /**
     * Turn the garden's day over.
     *
     * Prefers the scene's hook, which rolls AND redraws, so the beds you
     * just watered visibly grow; falls back to the service off the plot, for
     * setting a garden up before walking to it. Never touches the real daily
     * clock — it moves the garden's own pointer, which is what
     * `GardenService.debugAdvanceDay` is for.
     */
    protected readonly advanceGardenDay = async (): Promise<string> => {
        const scene = this.scenes.getCurrentScene() as unknown as {
            debugAdvanceGardenDay?: () => Promise<{ dayKey: string | null }>;
        } | undefined;
        if (scene?.debugAdvanceGardenDay) {
            const state = await scene.debugAdvanceGardenDay();
            return `Garden day → ${state.dayKey ?? '?'} (yard redrawn)`;
        }
        const report = await this.garden.debugAdvanceDay();
        return `Garden day → ${report.dayKey} (off the plot — redraws on entry)`;
    };

    /**
     * A night in the bed, without the bed. Idempotent within one real day
     * (doc 31 §2.3: one night to a day), which is exactly why the button
     * above exists beside it.
     */
    protected readonly sleepNight = async (): Promise<string> => {
        const scene = this.scenes.getCurrentScene() as unknown as {
            debugSleep?: () => Promise<{ dayKey: string | null }>;
        } | undefined;
        if (scene?.debugSleep) {
            const state = await scene.debugSleep();
            return `Slept — garden at ${state.dayKey ?? '?'}`;
        }
        const report = await this.garden.rollForSleep();
        return `Slept — garden at ${report.dayKey}`;
    };

    protected readonly wipeSave = async (): Promise<void> => {
        await this.db.clearDatabase();
        window.location.reload();
    };

    protected reload(): void {
        window.location.reload();
    }
}
