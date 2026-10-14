# District biome adapters

`BiomeRenderer(scene, spec, dependencies, options)` mounts one visit. Supply the
**same `ZoneAmbienceBudget` instance as water**, the district's live lighting and
reduced-motion getters, and a visit validity getter tied to the visit generation.
Destroy the previous renderer before restarting a visit. `ready` never rejects;
missing decoration preserves the painting and reports a diagnostic issue.

The adapter reads bg metadata/frames from `SheetLoaderService`; the visit owner
must initialise its bg manifest first. Sheet textures belong to that loader, so
teardown releases visit reservations without evicting art another consumer uses.
Generated dot/ring and masked surface textures belong exclusively to this adapter.
Sleep/pause suspends its clock; wake/resume samples live preferences and lighting.
An optional live `alwaysDaytime` getter also suppresses nocturnal fireflies.

Rescue Team groups take precedence over tags. Source rows without a Rescue Team
group use tags; an unknown group produces no additional atmosphere. The sidecar's
`biome` overrides both, including `false` to disable everything. The glowing
seafloor cave's explicit pulse applies only to inferred atmosphere.

Sheets are sparse actor sprites, cropped to painting bounds and scaled inversely
to camera zoom. Motes reuse a fixed pool whose size is limited by density, lifetime
and the shared budget. No gameplay randomness, emitters, tweens or weather types
are involved. Reduced motion freezes frame cycling and drift, and retains a dim,
static distribution. Surface caustics/pulse are baked through authored water
polygons (including holes), registered as lighting surfaces, and omitted when no
water mask exists or the bounded atlas cannot fit. Scene integration and sidecar
authoring live outside this module.
