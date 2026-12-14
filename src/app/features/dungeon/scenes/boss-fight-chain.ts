import type { StoryRunCrewMember } from '../../story/config/story-runs.config';
import type { JointBody } from '../../../shared/lib/sprites/body-joints';
import type { Direction8 } from '../../../shared/types/grid';
import { KeeperChains, type KeeperChainsScene, type KeeperChainState } from './keeper-chains';

/**
 * A story crew member bound by a chain of light for the whole live fight
 * (doc 70 §14 item 8: Chime under the Skyreach bell). The Keeper scene
 * draws the chain in its intro, challenge and outro (`{ chains: 'keeper' }`,
 * `keeper-chains.ts`); this holds the same chain on the live boss body in
 * between, so it never goes missing while the team fights.
 *
 * Mounted by `BossFloor.mountFightChain` once the intro is over, for a
 * crew member whose `StoryRunCrewMember.chain` says so (and on no other
 * arena). The chain runs from a point out of sight (`from`) to the body's
 * joint dots (`EnemyEntity.cinematicJoints`), taut and glowing, there at
 * once rather than reaching out (the intro has just shown it). Dropped when
 * the outro begins, so the outro's own `{ chains }` takes over, and with
 * the floor.
 *
 * A mid-fight rebuild (the leader-faint cascade) builds new boss bodies on
 * a board that keeps this mount, so every frame it checks each bound
 * member's body on the board and binds the new one when the body changed.
 * A body missing from the board (the rebuild's gap, a member fallen and
 * gone) holds nothing until one stands there again.
 *
 * Presentation only, as Giratina's inverted arena is: each client draws
 * its own from its own board, nothing goes on the wire, no RNG is drawn.
 * Under Reduce motion the chain is still (`KeeperChains`).
 */

/** One crew member's chain: the boss body id it binds, and where it comes from. */
export interface BossFightChainLink {
    readonly id: string;
    readonly from: Direction8;
}

/** A body on the board, as this reads it (`EnemyEntity`). */
export interface BossFightChainBody {
    readonly id: string;
    cinematicJoints?(): JointBody | null;
}

/** What the mount reads from the floor, fresh every frame. */
export interface BossFightChainHost {
    /** Every body on this client's board now (the engine's enemies). */
    bodies(): readonly BossFightChainBody[];
    /** The in-game Reduce motion setting, read live. */
    reducedMotion(): boolean;
}

/** What the diagnostics and the specs read: one row per chain held now. */
export interface BossFightChainSnapshot {
    readonly id: string;
    readonly state: Exclude<KeeperChainState, 'release'> | null;
}

/**
 * The chains a story crew fights in: crew slot `i` stands as body
 * `boss-${i}` (`BossFloor.spawnBosses`; a crew never fights in `phases`,
 * so no slot takes a forme id).
 */
export function crewFightChains(crew: readonly StoryRunCrewMember[] | undefined): BossFightChainLink[] {
    const links: BossFightChainLink[] = [];
    crew?.forEach((member, i) => {
        if (member.chain) links.push({ id: `boss-${i}`, from: member.chain.from });
    });
    return links;
}

/** The body on the board under `id`, by a plain loop (it runs every frame). */
function bodyById(bodies: readonly BossFightChainBody[], id: string): BossFightChainBody | undefined {
    for (let i = 0; i < bodies.length; i++) if (bodies[i].id === id) return bodies[i];
    return undefined;
}

export class BossFightChain {
    private readonly chains: KeeperChains;
    /** The body each link is bound to now. */
    private readonly held = new Map<string, BossFightChainBody>();
    private destroyed = false;
    private readonly frame = () => this.hold();
    private readonly dispose = () => this.destroy();

    constructor(
        private readonly scene: KeeperChainsScene,
        private readonly links: readonly BossFightChainLink[],
        private readonly host: BossFightChainHost,
    ) {
        this.chains = new KeeperChains(scene, { reducedMotion: () => host.reducedMotion() });
        // Before `postupdate`, where the chains redraw on the bodies.
        scene.events.on('update', this.frame);
        scene.events.once('shutdown', this.dispose);
        this.hold();
    }

    /** The chains held now, with the state each is easing to. */
    snapshot(): BossFightChainSnapshot[] {
        return this.chains.ids.map(id => ({ id, state: this.chains.stateOf(id) }));
    }

    /** Take the chain down at once (the outro begins, the floor ends). */
    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.scene.events.off('update', this.frame);
        this.scene.events.off('shutdown', this.dispose);
        this.chains.destroy();
        this.held.clear();
    }

    /** Bind each link to its body on the board, if that body is new to it. */
    private hold(): void {
        if (this.destroyed) return;
        const bodies = this.host.bodies();
        for (const link of this.links) {
            const body = bodyById(bodies, link.id);
            if (!body) continue;
            if (this.held.get(link.id) === body && this.chains.bound(link.id)) continue;
            const joints = body.cinematicJoints?.() ?? null;
            if (!joints?.sprite.active) continue;
            this.held.set(link.id, body);
            this.chains.bind(link.id, joints, { offView: link.from }, { state: 'taut', reach: false });
        }
    }
}
