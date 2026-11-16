import { Injectable } from '@angular/core';
import type { BossArenaBackdropObservation } from '../../../features/dungeon/lib/boss/boss-arena-backdrop';
import type { TurnEngine } from '../../../features/dungeon/lib/turn-system/turn-engine';

/** A boss floor's ambience, as `__pmdTestApi.bossArenaAmbience()` reads it. */
export type BossArenaAmbienceReader = () => BossArenaBackdropObservation | null;

/**
 * What the game reports to `__pmdTestApi` while it plays. `TestApiService`
 * implements it, and it is attached here only once the test API's gate has
 * opened and its chunk has loaded (`DebugToolsService.installTestApi`).
 */
export interface TestApiHookSink {
    registerTurnEngine(engine: TurnEngine | undefined): void;
    registerBossArenaAmbienceReader(reader: BossArenaAmbienceReader | undefined): void;
    noteParticleResolved(key: string, resolved: string[], usedFallback: boolean): void;
}

/**
 * The game's side of `__pmdTestApi` (audit PMD-06): the few calls a scene
 * makes into it, kept small enough to stay on the boot path while the test
 * API itself (`test-api.service.ts`, ~4,800 lines) is a lazy chunk that a
 * player's build never downloads.
 *
 * Until a sink is attached it only REMEMBERS the live turn engine and the
 * boss-arena reader, and drops particle notes, so a player pays nothing per
 * rendered particle. Attaching replays what it remembers, so a test API that
 * loads mid-run (an admin's grant lands a round trip after boot) still sees
 * the floor that is already playing.
 */
@Injectable({ providedIn: 'root' })
export class TestApiHooks implements TestApiHookSink {
    private turnEngine?: TurnEngine;
    private bossArenaAmbienceReader?: BossArenaAmbienceReader;
    private sink?: TestApiHookSink;

    /** Whether the test API is attached (its gate opened and its chunk loaded). */
    get attached(): boolean {
        return this.sink !== undefined;
    }

    /** Hand every later report to `sink`, after replaying the live state. */
    attach(sink: TestApiHookSink): void {
        if (this.sink === sink) return;
        this.sink = sink;
        if (this.turnEngine) sink.registerTurnEngine(this.turnEngine);
        if (this.bossArenaAmbienceReader) sink.registerBossArenaAmbienceReader(this.bossArenaAmbienceReader);
    }

    /** The dungeon scene's live engine: set on each floor's start, cleared at its end. */
    registerTurnEngine(engine: TurnEngine | undefined): void {
        this.turnEngine = engine;
        this.sink?.registerTurnEngine(engine);
    }

    registerBossArenaAmbienceReader(reader: BossArenaAmbienceReader | undefined): void {
        this.bossArenaAmbienceReader = reader;
        this.sink?.registerBossArenaAmbienceReader(reader);
    }

    /** What a PLAY_PARTICLE resolved to; dropped unless the test API is attached. */
    noteParticleResolved(key: string, resolved: string[], usedFallback: boolean): void {
        this.sink?.noteParticleResolved(key, resolved, usedFallback);
    }
}
