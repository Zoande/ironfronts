# Air warfare

Airborne formations occupy a separate combat domain. Surface weapons can fire on grounded aircraft and airplane trucks. Neither can capture territory. Dedicated anti-air guns can fire at detected hostile aircraft while stationary, including from fleets. In mixed cruiser fleets, air defense takes priority over surface fire during the same step. Cruisers require Phase II and approach detected submarines to ordinary naval contact range unless another ship in the stack can bombard them. Destroyers remain the fleet's submarine detector.

| Level I | HP | Speed | Surface damage per game hour (soft/light/heavy/ship/sub) | Anti-air range | Air damage per game hour | Funds | Metal | Oil | Manpower |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Anti-Air | 90 | 65 | 5 / 5 / 20 / 0 / 0 | 130 | 150 | 1,200 | 160 | 20 | 30 |
| Cruiser | 450 | 115 | 90 / 75 / 70 / 150 / 125 | 110 | 180 | 3,800 | 450 | 135 | 65 |

Anti-Air trains at Ordnance Workshops. Cruisers build at Shipyards. Both research branches reach Level VIII. These models are procedural placeholders.

## Aircraft and bases

Aircraft completing production wait grounded at their own Airbase. Airbases are available in any owned province from Phase II. Facility research caps Airbase upgrades at III. Airbases offer unrestricted parking capacity. Fighter and Medium Bomber research is available from Phase II. Heavy Bomber research begins in Phase III. Each aircraft branch reaches Level VIII.

| Airbase level | Work hours | Funds | Stone | Metal | Training rate | Refuel time at 6× Combat |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| I | 7 | 2,500 | 500 | 200 | 1× | 20 min |
| II | 21 | 5,000 | 1,000 | 450 | 1.5× | 12 min |
| III | 56 | 10,000 | 2,500 | 1,000 | 2× | 8 min |

| Level I | HP | Speed | Radius | Attack per pass (soft/light/heavy/ship/sub/aircraft) | Funds | Metal | Oil | Manpower |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| Light Fighter | 100 | 800 | 700 | 65 / 40 / 15 / 15 / 0 / 90 | 1,800 | 180 | 100 | 20 |
| Medium Bomber | 160 | 650 | 950 | 200 / 180 / 140 / 100 / 30 / 50 | 3,200 | 350 | 200 | 30 |
| Heavy Bomber | 230 | 500 | 1,300 | 100 / 220 / 300 / 250 / 20 / 35 | 5,000 | 550 | 350 | 45 |

Move flies a wing directly to an owned operational airbase within its assigned base's radius. Flight uses the Movement multiplier. Refuelling uses the Combat multiplier, with surface control of the airbase reassessed throughout flight. Stop returns an airborne wing. An order given during refuelling starts after preparation finishes. Flight orders warn about ceasefire crossings. Actual crossings use the formation center and can breach the treaty. Neutral overflight requires no passage agreement.

Move uses an Airplane Truck for ordinary land destinations and owned airbases outside flight range. The truck preserves the aircraft groups, moves at 100 on roads, and uses the ordinary ground and transport route rules. Aircraft in a truck cannot launch or capture. Aircraft trucks can merge with ground formations at the same exact position with matching orders. When the formation stops at an owned Airbase center or completes an order to that center's road access, its aircraft detach at the Airbase as a wing and refuel. Passing through leaves the aircraft on their trucks.

## Attack passes

Attack selects a detected hostile formation. An aircraft wing approaches to 15 world units, exchanges one simultaneous pass, then returns to its assigned airbase to refuel. Repeat orders persist across a save and start another pass after refuelling if the target is still eligible. Simultaneous reciprocal attacks exchange one pass total. A defending wing otherwise keeps its flight. Air attacks never join or create a surface combat front. Ordinary air defense and dedicated ranged air defense both apply when an air-defense formation is attacked. A defending land formation receives its Fort bonus to ordinary return fire while at the province center under the same rules as surface combat.

## Patrols

Patrol assigns a 100-unit circle that must fit wholly within the wing's operational radius. Once the wing reaches the center, it stays on station indefinitely and pays the airborne oil rate. Every detected hostile formation inside the circle independently exchanges fire each Combat hour. The patrol attack and ordinary defensive response each use 25% of their single-pass profile. Dedicated ranged air defense applies at its full rate. An Anti-Air formation tracks one detected hostile air formation at a time. Attack can set a manual priority while stationary. The battery falls back to the nearest eligible wing if the selected target leaves range or detection. Ordinary return fire applies independently against each formation that attacks the battery. Reciprocal patrols apply a single exchange per pair. Neutral and allied formations remain unaffected.

## Loss of an airbase

A wing in flight diverts to the nearest owned operational airbase it can reach from its current position. If all bases are out of range, an emergency landing removes a deterministic 30–80% of original maximum HP. A nearby land or coastal road is required for survivors to become trucks. Grounded aircraft evacuate as trucks without crash damage and try to reach friendly territory along legal roads.

## Initial balance review

At 6× Combat, one Level I Anti-Air gun delivers up to 15 HP per real minute to a single wing. A full-strength Level I Light Fighter flying straight through a 260-unit Anti-Air diameter at 30× Movement spends about 39 seconds inside it, taking about 10 HP from the dedicated gun before any return fire. A fighter sitting in range on patrol has much longer exposure. A Cruiser delivers up to 18 HP per real minute to a single wing and gives up its surface bombardment for the step while firing at aircraft.

A Level I Medium Bomber deals up to 200 HP per direct pass against unarmored targets. With a Level I Airbase's 20-minute refuel cycle, repeated attacks can average at most 10 HP per real minute before any flight time. Its patrol deals up to 5 HP per real minute to each unarmored formation in its circle. The first balance check should compare repeat strikes with patrols over two or more formations, especially as players upgrade airbases and combine Anti-Air with the formations they want to protect.
