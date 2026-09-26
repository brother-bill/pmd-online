# Co-op mission plan — synchronized escorts

## Behavior decided

A party now negotiates one owner-aware mission plan before a normal dungeon
run. Every connected member contributes the accepted missions in that dungeon;
equal mission ids produce one physical objective with multiple owners. Rescue,
delivery, outlaw and escort jobs are compatible. When distinct story missions conflict, the run starter
must choose one in the accessible story choice before entry. Only a local
accepted mission document can receive completion or rewards, so a plan cannot
grant an unaccepted quest.

Rescue, delivery, outlaw and escort completion is floor-host ordered. The event journal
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

This evidence describes this app’s current behavior, not the historical PMD
games. Same-floor delivery-item placement is not guaranteed here. This slice
preserves the carry-the-item rule; whether delivery jobs should instead supply
their requested item is a separate gameplay decision.

## Deliberate next slices

The escort protocol and floor-scene integration now share identity, movement,
HP, defeat, and survivor carry state. Find-item remains excluded from the
shared plan because it still needs owner-safe pickup/transfer semantics:

- Find-item objectives currently stage a real bag-persisted floor item only on
  a client that accepted the mission (`mayStageMissionItem`, the MP-1 trust
  gate). A shared quest-item instance needs owner-safe pickup/transfer semantics
  before it can be spawned identically for non-owners.
Escort movement and vital snapshots are independent from the local personal
party. Floor rebuilds carry only living escort records, and arrival on the
mission floor is host-ordered through the existing mission-completion ledger.
