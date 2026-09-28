import { inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DistrictScene } from './district.scene';
import type { DistrictPropSet } from './district-props';
import { ambientNpcPlacements, facingFor, mountMapDecorations } from './district-props';
import { DISTRICT_DEPTHS, addPaintingFrame, sortMonByFeet } from './district-plumbing';
import type { MountedAnimLayer } from './district-anim-layer';
import { mountAnimLayer } from './district-anim-layer';
import type { DistrictStationDef } from './district-stations';
import type { SouthStationKey } from './landing-stations';
import {
    PIER_DECK,
    SOUTH_DESCRIPTOR,
    SOUTH_SEA_PROPS,
    SOUTH_STATIONS,
    pierPlankFrame,
} from './landing-stations';
import { belowTextureKey } from './district-descriptor';
import { ChatService } from '../../services/chat/chat.service';
import { FishingService } from '../../services/fishing/fishing.service';
import { PondOverlayService } from '../../services/fishing/pond-overlay.service';
import { BattleSfxService } from '../../services/battle-sfx/battle-sfx.service';
import { FeatureGateService } from '../../services/town/feature-gate.service';
import { SheetLoaderService } from '../../../shared/lib/dungeon/sheets/sheet-loader.service';
import { PMDAnimationDriver } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { HUB_STATION_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { BALANCE } from '../../../shared/config/balance.config';
import { createSpeechBubble } from '../../../shared/lib/canvas-text/speech-bubble';
import { CutsceneDirector } from '../../../shared/lib/dungeon/cutscene/cutscene-director';
import type { DueStoryBeat } from '../../../shared/lib/story/story-director';
import { LuminousSpringDialogComponent } from '../../../shared/components/dialog/luminous-spring-dialog/luminous-spring-dialog.component';
import { TradePostDialogComponent } from '../../../shared/components/dialog/trade-post-dialog/trade-post-dialog.component';
import {
    POND_CUTSCENE_DEX_NOS,
    playPondUnlock,
    pondCutsceneAnimations,
} from '../hub-world/pond-cutscene';

/**
 * The Landing — the town's south district (doc 32 §2–§4, H3).
 *
 * Doc 32 §3 sends water, mail and leisure south, onto PMDO's `base_camp`: a
 * beach camp with a ferry dock, palms at the corners, three plinths up the
 * path, and the one thing no other map in town has — real water, a ten-frame
 * sea filling the bottom band (`animLayers`, doc 32 §2). Whiscash's pond is a
 * pier over it now, Manaphy's spring is the centre plinth, and Pelipper sorts
 * the mail where the mail comes ashore.
 *
 * Everything an outdoor map needs — the painting, the colliders, the camera,
 * the walker, the stations, the `[E]` prompt, the exits, presence and ghosts,
 * the story-scene host and the chatter layer — is `DistrictScene`'s. What is
 * in this file is what the Landing IS: three counters, a sea, a pier with its
 * boards laid back on, and the road home.
 */
export class LandingScene extends DistrictScene {
    private readonly chat = inject(ChatService);
    private readonly fishing = inject(FishingService);
    private readonly pond = inject(PondOverlayService);
    private readonly battleSfx = inject(BattleSfxService);
    private readonly featureGates = inject(FeatureGateService);
    private readonly sheetLoader = inject(SheetLoaderService);

    private decorations?: DistrictPropSet;
    private ambientNpcs: { destroy(): void }[] = [];
    private sea?: MountedAnimLayer;
    /**
     * The pond's town-feature row (doc 19 §3.1 row 2), resolved per visit
     * through the read the Charter page renders: the door, the gray tint and
     * the walk-up line all follow it.
     */
    private pondUnlocked = false;
    /** Last fishing phase seen by the update poll — emotes fire on edges. */
    private lastFishingPhase = 'idle';

    constructor() {
        super(SOUTH_DESCRIPTOR);
    }

    protected override onDistrictPreload(): void {
        // icon/objects/bg/beam registries (doc 30 §3), 404-tolerant — the
        // map's own flower beds come from `objects/`.
        this.sheetLoader.preloadManifests(this);
    }

    protected override resetVisitState(): void {
        this.sheetLoader.initFromCache(this);
        this.decorations = undefined;
        this.ambientNpcs = [];
        this.sea = undefined;
        this.lastFishingPhase = 'idle';
    }

    protected override districtStations(): readonly DistrictStationDef[] {
        return SOUTH_STATIONS;
    }

    /**
     * The chat field owns 'e'/space while it has focus (doc 23 §4), and the
     * pond overlay owns input while it is up: neither key should activate
     * the counter behind the player.
     */
    protected override isUiCaptured(): boolean {
        return super.isUiCaptured() || this.chat.inputCaptured() || this.pondBusy();
    }

    /**
     * …and the pond vetoes the Tab menu for the same reason: it owns the
     * keys. The pond lives on THIS map (it moved out of the square), so this
     * is the one town scene where the menu could otherwise open over a cast.
     */
    protected override hubMenuAllowed(): boolean {
        return super.hubMenuAllowed() && !this.pondBusy();
    }

    /** The pond is up, or (a probe's) line is in the water. */
    private pondBusy(): boolean {
        return this.pond.isOpen() || this.fishing.active();
    }

    protected override async onDistrictCreate(): Promise<void> {
        // The pond's Gate (doc 27 §1), re-read per visit: a clear or a rank-up
        // since the last one can open it.
        this.pondUnlocked = await this.isPondOpen();
        if (!this.scene.isActive()) return;
        await this.createStations();
        this.createPierDeck();
    }

    protected override async onDistrictReady(): Promise<void> {
        // The column of light the north road out plays (doc 30 §3.3, A5).
        this.installColumnChannel();
        this.mountChatter(this.stationChatterHost(), text =>
            createSpeechBubble(this, text, {
                zoom: this.cameras.main?.zoom ?? SOUTH_DESCRIPTOR.zoom,
                textSizeWorldPx: 8,
                depth: 62,
                maxWidthPx: 130,
                reducedMotion: prefersReducedMotion(),
            }),
        );
        this.installStationInput();
        this.installFishingFeedback();

        // The sea and the scenery LAST and un-awaited: the painting already
        // has frame 0 of the water composited and the camp reads as a camp
        // without a flower in it, so holding the fade-in on two CDN fetches
        // would trade a visible delay for a ripple.
        void this.createSea();
        void this.createSetDressing();
        // …and the arrival's story moment, whose one beat here (the pond's
        // unlock) needs the map staged.
        void this.raiseArrivalMoment();
    }

    /**
     * Arriving on the Landing is a story moment: `hub-enter` at this district
     * (doc 35 §2.1), which is the home the registry gives `square.pond` and
     * `square.post-intro`. Only the pond plays on arrival; Pelipper's
     * introduction is still told at the Trade Post counter, where it always
     * was, so an arrival that is handed it plays nothing.
     */
    private async raiseArrivalMoment(): Promise<void> {
        const due = await this.raiseStoryMoment({ kind: 'hub-enter', where: this.descriptor.key });
        await this.maybePlayPondUnlock(due);
    }

    // ─── the sea (doc 32 §2 `animLayers`) ───

    /**
     * The ten-frame sea, over the bottom band of the beach.
     *
     * This is `animLayers`' first consumer: the map declares the sheet, the
     * region and the rate, and `mountAnimLayer` draws it below the player.
     * Under the reduced-motion opt-out it holds frame 0 — which is the frame
     * the painting already has composited, so the opt-out and an unreachable
     * CDN look identical, and neither leaves a hole.
     */
    private async createSea(): Promise<void> {
        for (const layer of this.map.animLayers) {
            const mounted = await mountAnimLayer(
                this,
                this.assetService,
                this.descriptor.key,
                layer,
                {
                    fps: BALANCE.districtAnimLayerFps,
                    reducedMotion: prefersReducedMotion(),
                    depth: DISTRICT_DEPTHS.animLayer,
                },
            );
            if (!mounted) continue;
            if (!this.scene.isActive()) {
                mounted.destroy();
                return;
            }
            this.sea = mounted;
        }
    }

    /**
     * Lay the pier's missing boards (see `PIER_DECK`).
     *
     * The deck is cut from the painting itself — a strip of the pier's own
     * planks, added as a frame on the map texture — so it cannot drift from
     * the art around it. Above the sea, because the sea carries the same gap;
     * below everything that walks on it.
     *
     * Stacked copies of the slice rather than one `TileSprite`: a tile sprite
     * redraws a non-power-of-two frame into a POT fill canvas, so this 56×8
     * strip would be stretched to 64 wide and stop lining up with the posts
     * it is cut from. Four images at 1:1 have no such opinion.
     */
    private createPierDeck(): void {
        const key = belowTextureKey(this.descriptor);
        const texture = this.textures.get(key);
        // The painting is the whole repair: without it there is nothing to
        // cut a plank from, and the hole is the map's, not ours to invent.
        if (!texture || texture.key === '__MISSING') return;
        // Through `addPaintingFrame`, never `texture.add` — the painting is
        // drawn whole as well, and a raw cut redefines which frame "whole"
        // means from the next visit onward (the 2026-09-21 black Landing).
        const frame = pierPlankFrame(key);
        addPaintingFrame(texture, frame, PIER_DECK.slice);
        const { deck, slice } = PIER_DECK;
        for (let y = deck.y; y < deck.y + deck.h; y += slice.h) {
            this.add
                .image(deck.x, y, key, frame)
                .setOrigin(0, 0)
                .setDepth(DISTRICT_DEPTHS.patch);
        }
    }

    // ─── the stations (doc 32 §3) ───

    /**
     * The pond is a forgotten place until `square.pond` (doc 19): Whiscash is
     * in the mud, gray, and says so on walk-up. Every other counter here is
     * open — the trade post's feature gate was never enforced at the station
     * in the square either, and H3 is a move, not a re-gating.
     */
    protected override stationForgotten(station: DistrictStationDef): boolean {
        return station.key === 'pond' && !this.pondUnlocked;
    }

    protected override async openStation(key: string): Promise<void> {
        switch (key as SouthStationKey) {
            case 'spring':
                this.openSimpleDialog(LuminousSpringDialogComponent);
                return;
            case 'post':
                await this.openTradePost();
                return;
            case 'pond':
                await this.openPondStation();
                return;
        }
    }

    private openSimpleDialog(
        component: Parameters<typeof this.dialogService.open>[0],
        data?: unknown,
    ): void {
        this.dialogBusy = true;
        const ref = this.dialogService.open(component, data === undefined ? undefined : { data });
        void firstValueFrom(ref.closed).then(() => {
            this.dialogBusy = false;
        });
    }

    /** A dialog closed: re-read the pond's Gate, then the labels it colours. */
    protected override onUiClosed(): void {
        super.onUiClosed();
        void this.isPondOpen().then(unlocked => {
            if (!this.scene.isActive() || unlocked === this.pondUnlocked) return;
            this.pondUnlocked = unlocked;
            this.refreshStationTints();
        });
    }

    // ─── Whiscash Pond (doc 27) ───

    /**
     * The pond's door: its town-feature row, through `FeatureGateService` —
     * one predicate for the pier, the Charter page and the square's south
     * signpost. Total: an unreadable save is a shut pond.
     *
     * Once the unlock scene has played the pier stays open for good: the
     * slow path is a fresh rank read and `penalizeRp` can drop below it, but
     * `isFeatureRemembered` reads the `square.pond` beat before either gate.
     */
    private isPondOpen(): Promise<boolean> {
        return this.featureGates.isRemembered('pond');
    }

    /**
     * Has the unlock scene played? NOT the door — the door opens the moment
     * the gate passes, which is exactly when this scene is still due. The
     * beat is the scene's own "already played" guard and it is the beat's
     * only writer (audit 2026-09-11 §F2).
     */
    private async hasPondBeat(): Promise<boolean> {
        try {
            return await this.storyState.hasBeat('square.pond');
        } catch {
            // Unreadable save: shut, never crashed open.
            return false;
        }
    }

    /**
     * A closed line while the pond is forgotten, the full-view lake once it
     * is remembered. The walker is held
     * (`dialogBusy`) until the pond has closed and its lake has let Phaser go.
     */
    private async openPondStation(): Promise<void> {
        if (!this.pondUnlocked) {
            try {
                const script =
                    (await this.buildStoryScript()) ?? (await this.buildLeaderStandInScript());
                if (!script) return;
                const whiscash = script.as({
                    species: 'Whiscash',
                    dexNo: 340,
                    name: this.storyState.speciesName('Whiscash'),
                });
                await this.sayStory([whiscash('story.square.pond.closed')]);
            } catch (error) {
                console.error('[Story] pond closed line failed', error);
            }
            return;
        }
        // Not awaited, as a dialog's `closed` is not: the handler returns
        // once the pond is up (`openDistrictStation` awaits it).
        this.dialogBusy = true;
        void this.pond.open().then(() => {
            this.dialogBusy = false;
        });
    }

    /**
     * The `square.pond` unlock (doc 27 §1), which moved south with the pond.
     *
     * It used to fire on hub entry, staging Whiscash at a station that is no
     * longer in the square — so it fires on arrival HERE instead, which is
     * also where the scene reads best: the elder surfaces at the end of the
     * pier the player is standing on, and the grudge he nods at (Manaphy's
     * spring, "next door") is genuinely next door, 152px up the path.
     *
     * It plays when the pond's DOOR is open and the scene has not played yet
     * — the door being the pond's town-feature row (first graypatch + Tiny
     * Woods cleared, or Bronze rank). That is NOT the gate the campaign
     * registry declares for `square.pond` (the charter + Frosty Forest), so
     * the beat is recorded through the director when this arrival's answer
     * was the pond, and straight onto the save when only the door opened it.
     */
    private async maybePlayPondUnlock(due: DueStoryBeat | null): Promise<void> {
        if (!this.scene.isActive()) return;
        try {
            if (await this.hasPondBeat()) return;
            if (!(await this.isPondOpen())) return;
            const script =
                (await this.buildStoryScript()) ?? (await this.buildLeaderStandInScript());
            if (!script || !this.scene.isActive()) return;

            await this.runStoryScene(
                script,
                POND_CUTSCENE_DEX_NOS,
                () =>
                    playPondUnlock({
                        stage: this.sceneStage!,
                        director: this.sceneDirector!,
                        script,
                        speciesName: species => this.storyState.speciesName(species),
                        say: lines => this.sayStory(lines),
                        pondPoint: this.stationAt('pond') ?? { x: 252, y: 476 },
                        springPoint: this.stationAt('spring'),
                        playerSprite: this.player.sprite,
                        playSfx: key => void this.battleSfx.play(key),
                        restoreCamera: () => this.restoreCameraFollow(),
                    }),
                pondCutsceneAnimations(),
            );
            await this.recordStoryBeat(due, 'square.pond');
            this.pondUnlocked = true;
            this.refreshStationTints();
        } catch (error) {
            // A cutscene failure must never gate the feature behind it.
            console.error('[Story] pond unlock failed', error);
        }
    }

    /**
     * The lake's canvas-side feedback: the
     * bite pops a '!' over the player and the landing a '♪'. And the line is
     * reeled in on the way out — a fishing session must not tick over the
     * scene the player walked into.
     */
    private installFishingFeedback(): void {
        const updateFishingFeedback = () => {
            const phase = this.fishing.phase();
            if (phase === this.lastFishingPhase) return;
            this.lastFishingPhase = phase;
            const sprite = this.player?.sprite;
            if (!sprite) return;
            if (phase === 'bite') {
                void new CutsceneDirector(this, {
                    onExclaim: () => void this.battleSfx.play('EVT_Emote_Exclaim_Surprised'),
                }).emote(sprite, '!');
            } else if (phase === 'landed') {
                void new CutsceneDirector(this).emote(sprite, '♪');
            }
        };
        this.events.on('update', updateFishingFeedback);
        this.events.once('shutdown', () => {
            this.events.off('update', updateFishingFeedback);
            this.fishing.end();
        });
    }

    // ─── Pelipper's Trade Post (doc 24 §5) ───

    /**
     * The first visit reads postal regulation 7-C — the in-world statement of
     * the whole design: the Post only ever handles goods it registered
     * itself, so nothing can be conjured out of a player's pack. After that
     * the counter opens straight away with a standing line.
     */
    private async openTradePost(): Promise<void> {
        const pelipper = {
            species: 'Pelipper',
            dexNo: 279,
            name: this.storyState.speciesName('Pelipper'),
        };
        const say = (key: string) => ({
            text: this.storyText(key),
            speaker: { dexNo: pelipper.dexNo, name: pelipper.name, emotion: 'Normal' },
        });
        this.dialogBusy = true;
        try {
            if (await this.storyState.hasBeat('square.post-intro')) {
                await this.sayStory([say('story.square.post.return.1')]);
            } else {
                await this.sayStory([
                    this.storyText('story.square.post.intro.1'),
                    say('story.square.post.intro.2'),
                    say('story.square.post.intro.3'),
                    say('story.square.post.intro.4'),
                    say('story.square.post.intro.5'),
                ]);
                await this.storyState.markBeat('square.post-intro');
            }
        } finally {
            this.dialogBusy = false;
        }
        this.openSimpleDialog(TradePostDialogComponent);
    }

    // ─── set dressing: the map's own NPCs and decorations (doc 32 §2) ───

    /**
     * Nineteen tropical flower beds and nine neighbours, straight off the map
     * — including the Lapras PMDO parks at the dock, which is the ferry this
     * whole district is named for — plus the two shimmer rings that came
     * south with the pond.
     */
    private async createSetDressing(): Promise<void> {
        const reducedMotion = prefersReducedMotion();
        const alive = () => this.scene.isActive();

        const seaProps = SOUTH_SEA_PROPS.map(prop => ({ ...prop, props: {} }));
        this.decorations = await mountMapDecorations(
            this,
            this.sheetLoader,
            [...this.map.decorations, ...seaProps],
            { reducedMotion, stillAlive: alive },
        );
        if (!alive()) return;
        await this.createAmbientNpcs();
    }

    private async createAmbientNpcs(): Promise<void> {
        const stations = SOUTH_STATIONS.map(station => this.stationPoint(station));
        const placements = ambientNpcPlacements(this.map.npcs, stations, {
            hasSprite: species => getPMDSpriteInfo(species).hasSprite,
            // A townsfolk inside a keeper's own footprint would be drawn over
            // them; the square's ambient rule is the same 24px.
            minStationDistance: 24,
        });
        for (const npc of placements) {
            if (!this.scene.isActive()) return;
            const species = String(npc.props['species']);
            try {
                const info = getPMDSpriteInfo(species);
                // Townsfolk on the beach stand where the map put them —
                // no walk path, so no Walk atlas.
                const manager = await this.pokemonLoader.loadPokemon(this, info.spriteId, info.name, {
                    animations: HUB_STATION_ANIMATIONS,
                });
                if (!manager || !this.scene.isActive()) continue;
                const driver = new PMDAnimationDriver(this, manager);
                const sprites = driver.initSprites(npc.x, npc.y);
                driver.ensureAnimations();
                driver.setIdle(facingFor(npc.props['dir']));
                // The map's own townsfolk stand on it like anything else
                // with feet (W8) — flat at 39 they were in front of the
                // leader from every side, including from south of them.
                sortMonByFeet(sprites.sprite, sprites.shadow);
                this.ambientNpcs.push({
                    destroy: () => {
                        sprites.sprite.destroy();
                        sprites.shadow.destroy();
                    },
                });
            } catch {
                /* one absent neighbour is a quieter town, never an error */
            }
        }
    }

    // ─── ambient chatter (doc 20 §5) ───

    /** The chat panel and the pond both own the screen. */
    protected override chatterBusy(): boolean {
        return this.chat.panelOpen() || this.pondBusy();
    }

    protected override onShutdown(): void {
        this.sea?.destroy();
        this.sea = undefined;
        for (const npc of this.ambientNpcs) npc.destroy();
        this.ambientNpcs = [];
        this.decorations?.destroy();
        this.decorations = undefined;
        super.onShutdown();
    }
}
