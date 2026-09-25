# Co-op mission plan — first slice

## Behavior decided

A party now negotiates one owner-aware mission plan before a normal dungeon
run. Every connected member contributes the accepted missions in that dungeon;
equal mission ids produce one physical objective with multiple owners. Rescue,
delivery and outlaw jobs are compatible. When distinct story missions conflict, the run starter
must choose one in the accessible story choice before entry. Only a local
accepted mission document can receive completion or rewards, so a plan cannot
grant an unaccepted quest.

Rescue, delivery and outlaw completion is floor-host ordered. The event journal
and snapshot retain the completion, so every peer removes the client and a late
joiner removes an already-finished client after adopting the floor. The owner’s
save write remains local and idempotent.

## Delivery item placement evidence

No delivery distribution was changed in this slice. The current design is
explicit that the recipient spawns on `Mission.targetFloor`, while the requested
item must be carried in the run bag:

- `deliver-quest.spec.ts` builds the real `beasts-north-wind` story delivery,
  stages its recipient on the target floor, and verifies that giving spends
  exactly one carried seed.
- The same spec’s “item left in storage” cases prove storage is not a dungeon
  source: withdrawing to the bag allows delivery; leaving it home only adds the
  warning.
- `run-missions.ts#deliveryItemsLeftHome` documents the invariant: the run bag
  moves into the dungeon and run-end loot rules are written against it, while
  Kangaskhan storage stays in the hub.
- `tile-interaction-handler.ts#resolveDelivery` re-checks and removes one loose
  bag item at interaction time. It never looks for a floor item beside the
  recipient.

The recollection that “item and recipient were on the same floor” can still be
true by coincidence when the ordinary dungeon loot table rolls that item. It is
not a delivery guarantee in the implemented data/runtime, and making it one
would duplicate an item the player may already have carried. The established
carry-the-item rule is therefore preserved.

## Deliberate next slices

This first slice excludes the two entity models that remain local from the
shared plan rather than advertising objectives some peers cannot stage:

- Find-item objectives currently stage a real bag-persisted floor item only on
  a client that accepted the mission (`mayStageMissionItem`, the MP-1 trust
  gate). A shared quest-item instance needs owner-safe pickup/transfer semantics
  before it can be spawned identically for non-owners.
- Escorts are local ally entities and are intentionally disabled in multiplayer.
  They need an authoritative escort identity, movement/HP snapshot fields and
  floor-transition carry state before guest interaction can be honest.

Those are separate architecture slices, not host-only exceptions in this one.
