# Base growth

The existing Persian Bank deed ladder is the progression: 3,500 banked Poké
buys an 8×6 cabin, 9,000 expands the main room to 12×8, 20,000 adds an 8×6
back room, and 45,000 expands the yard. Sizes include the back-wall row.
Prices, room sizes and slot caps remain in `balance.config.ts`. This preserves
already purchased tiers and avoids a second expansion currency or money counter.
Wares continues selling furniture; Persian sells the space to put it in.

The local EoS reference (`docs/faq/dungeon.txt`, Landslide Cave requirements
and the Recycle Lists section) describes Project P unlocks at Spinda's café,
including progression after three recycles. It supports staged, keeper-mediated
unlocks; it does not specify a paid home-floor ladder. This game's existing
bank deeds supply that design and its prices.

## Save compatibility

No database schema, new top-level field, or server migration is needed.
`pmdHome.rooms` already stores free-form `{ id, w, h, placed, wallpaper, floor }`
records. `growHomeRooms` upgrades those existing records:

- Add missing rooms granted by the owned tier, including the yard.
- Grow smaller stored dimensions to the tier's dimensions, never shrink.
- Shift interior furniture horizontally by the change in the door column.
  Keep vertical coordinates unchanged: wall art stays on row zero, surface
  items stay on their hosts, and the old entrance opens onto the added floor.
- Shift yard placements with the yard centre so their world positions stay
  fixed while the owned radius grows.
- Preserve instance IDs, rotations, flower state, swatches and unknown fields.

`SaveService.getHome` persists the upgrade under its existing home write lock.
Stored dimensions make this idempotent, including old saves where a deed changed
only the tier. Missing dimensions use the owned tier's shape without translating
coordinates. A new deed writes tier and upgraded rooms together. Duplicate buys
are rejected under the same lock; a failed room write refunds the bank debit.
Bank and home are separate RxDB documents, so this compensation covers rejected
writes, not process termination between the two writes.

Editor hydration and snapshot building use the same upgrade function and retain
the resulting dimensions. Placement bounds, wall and door rules, room drawing,
physics bounds, colliders, camera bounds and resident placement all read the
resulting room. The existing live host tick sends changed snapshots even when
an owner buys a deed at the bank; public snapshots are marked for publishing.

## Room access

At the threshold, the normal interaction opens a room/outside chooser when the
home has multiple interior rooms. Keyboard, gamepad and touch use the existing
interaction and dialog navigation. Selecting a room restages its drawing and
physics and spawns at its entrance. Visitors select a local view of the received
snapshot; they never enter the placement editor or write the owner's save.

This implements the existing one-back-room extension, not arbitrary extra
rooms, corridors, or additional floors. Those would need new tier and layout
designs. Browser e2e and manual screen-reader checks remain deploy/review checks;
the fleet job runs unit tests, typechecks, lint and the story-key validator.
