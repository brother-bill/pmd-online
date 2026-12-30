# The Landing at night, with the lantern moon on its shore

**The owner's place, 2026-12-27:** the Landing's west shore, at the water's
edge, on the free grass between the left hedge and the Wingull who watches the
tide. Since 2026-12-30 the whole Landing is lit the way the square is. The
moon's sheet is not uploaded, so until it is, the wall drawn in code stands in
its place.

Every picture is the running game. Yours is the lantern with the blue ribbon,
and the white one is the blank lantern.

## The whole Landing

[By day](landing-day.png) · [At dusk](landing-dusk.png) · [By night](landing-night.png)

## Close up, by night

[A Charmander beside the moon](close-night.png)

## The square at the same hour

[By night](square-night.png), both at ten in the evening.

## The second festival

[Told at one in the afternoon](festival-act4.png), in the Landing's own night.

## Making them again

`pnpm run e2e:build`, `pnpm run e2e:serve`, then
`node scripts/capture-lantern-wall.cjs http://localhost:4201 <outDir>`, and once
more with `--square --hours=night` for the square.
