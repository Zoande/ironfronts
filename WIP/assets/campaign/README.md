# Ironfronts · Campaign in progress

[Before and after](compare/README.md) · [Unit collection](../collection/README.md) · [Original art direction](../../campaign-art/README.md) · [Collection checklist](../../campaign-art/roster.md) · [Capture tool](../../../scripts/qa/campaign/capture.mjs)

These are in-engine captures of World at War on the development branch. The capture tool supplies a small test projection of known buildings at real province sites. It hides the HUD and uses a fixed camera, afternoon light and the High preset. The images here were rendered in Chromium with WebGPU on SwiftShader.

## The waterfront

![Twin gantries and a loading crane at the level five shipyard](shipyard.jpg)

The slipway opens onto the water at province 409. Look for the clock face, the handcart and the timbers at the end of the slip.

## Construction at one address

| Work in progress | Completed plant |
| --- | --- |
| ![A fourth tier in progress at the plant](progress.jpg) | ![The completed fifth tier](tankPlant.jpg) |

Both cameras look at the same plot in province 860. The active order adds foundations, a steel frame and cladding in sequence. The gate stays on the same road. A queued order by itself never occupies the site.

## The airfield and the city

![Airframe sheds and the service runway](aircraftFactory.jpg)

![City industry, with a water tower above the tiled roofs](industry.jpg)

![Coastal earthworks and an enclosed courtyard](fort.jpg)

The aircraft factory in province 860, the works in 28 and a fort in 2869. The buildings use the same meshes for the near view, cast shadows and the illustrated Canvas atlas. Each completed facility has three distance meshes. The 48 completed tiers and their three work stages produce 576 meshes in total.
