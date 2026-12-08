# Air warfare

Airborne formations occupy a separate combat domain. Surface weapons can fire on grounded aircraft and airplane trucks. Neither can capture territory. Dedicated anti-air guns can fire at detected hostile aircraft while stationary, including from fleets. In mixed cruiser fleets, air defense takes priority over surface fire during the same step. Cruisers approach detected submarines to ordinary naval contact range unless another ship in the stack can bombard them. Destroyers remain the fleet's submarine detector.

| Level I | HP | Speed | Surface damage per game hour (soft/light/heavy/ship/sub) | Anti-air range | Air damage per game hour | Funds | Metal | Oil | Manpower |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Anti-Air | 90 | 65 | 5 / 5 / 20 / 0 / 0 | 130 | 150 | 1,200 | 160 | 20 | 30 |
| Cruiser | 450 | 115 | 90 / 75 / 70 / 150 / 125 | 110 | 180 | 3,800 | 450 | 135 | 65 |

Anti-Air trains at Ordnance Workshops. Cruisers build at Shipyards. Both research branches reach Level VI. These models are procedural placeholders.

## Aircraft and bases

Airbases can be built in owned provinces outside cities. They support landing, takeoff, refuelling, and aircraft refits. All three Airbase levels are available without research.

| Airbase level | Work hours | Funds | Stone | Metal | Refuel time at 6× Combat |
| --- | ---: | ---: | ---: | ---: | ---: |
| I | 7 | 2,500 | 500 | 200 | 20 min |
| II | 21 | 5,000 | 1,000 | 450 | 12 min |
| III | 56 | 10,000 | 2,500 | 1,000 | 8 min |

Aircraft Factories can be built in owned cities. New aircraft complete production at the factory runway, which provides Level I Airbase service at every factory level. Factories have five levels available without research and use the same production multipliers as Barracks. Aircraft research advances one level at a time. Medium Bombers reach Level IV. Light Fighters, Heavy Bombers, and Naval Bombers reach Level VIII.

| Aircraft Factory level | Work hours | Funds | Stone | Metal | Production rate |
| --- | ---: | ---: | ---: | ---: | ---: |
| I | 7 | 2,500 | 500 | 200 | 1× |
| II | 28 | 7,500 | 1,300 | 650 | 2× |
| III | 64 | 15,000 | 3,000 | 1,500 | 4× |
| IV | 112 | 24,000 | 5,000 | 3,000 | 10× |
| V | 175 | 42,000 | 8,500 | 5,500 | 16× |

On save restore, city airbases and their construction orders become same-level factories. Active building research is cancelled and refunded. Rural airbases keep their levels, and paid rural aircraft orders are refunded.

| Level I | HP | Speed | Radius | Attack per pass (soft/light/heavy/ship/sub/aircraft) | Funds | Metal | Oil | Manpower |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| Light Fighter | 65 | 800 | 700 | 22 / 14 / 6 / 6 / 0 / 42 | 1,800 | 180 | 100 | 20 |
| Medium Bomber | 90 | 650 | 950 | 40 / 38 / 26 / 18 / 4 / 18 | 3,200 | 350 | 200 | 30 |
| Heavy Bomber | 125 | 500 | 1,300 | 28 / 80 / 110 / 65 / 5 / 12 | 5,000 | 550 | 350 | 45 |
| Naval Bomber | 100 | 600 | 1,100 | 12 / 10 / 6 / 135 / 95 / 14 | 3,600 | 425 | 250 | 32 |

At Level VIII, Light Fighters, Heavy Bombers, and Naval Bombers reach 3.6× starting HP, 2.2× damage, 1.32× speed, 1.35× radius, and 8× training work. Level IV Medium Bombers reach 2× starting HP and 1.45× damage. Light Fighter reveal starts at Level II and stays one level below the aircraft. A fighter moved by truck uses truck vision. Dedicated ranged air defense reaches 2.3× at Level VI. Existing campaigns preserve aircraft health and training progress as percentages when loaded. The Naval Bomber uses the Medium Bomber's campaign model and has its own strategic counter and unit portrait. Its anti-submarine weapons require a detected target.

Move flies a wing directly to an owned operational airbase within its assigned base's radius. Flight uses the Movement multiplier. Refuelling uses the Combat multiplier, with surface control of the airbase reassessed throughout flight. Stop returns an airborne wing. An order given during refuelling starts after preparation finishes. Flight orders warn about ceasefire crossings. Actual crossings use the formation center and can breach the treaty. Neutral overflight requires no passage agreement.

Move uses an Airplane Truck for ordinary land destinations and owned airfields outside flight range. The truck preserves the aircraft groups, moves at 100 on roads, and uses the ordinary ground and transport route rules. Aircraft in a truck cannot launch or capture. Aircraft trucks can merge with ground formations at the same exact position with matching orders. When the formation stops at the center of an owned Airbase or Aircraft Factory, or completes an order to that center's road access, its aircraft detach as a wing and refuel. Passing through leaves the aircraft on their trucks.

## Attack passes

Attack selects a detected hostile formation. An aircraft wing approaches to 15 world units, exchanges one simultaneous pass, then returns to its assigned airbase to refuel. Repeat orders persist across a save and start another pass after refuelling if the target is still eligible. Simultaneous reciprocal attacks exchange one pass total. A defending wing otherwise keeps its flight. Air attacks never join or create a surface combat front. Ordinary air defense and dedicated ranged air defense both apply when an air-defense formation is attacked. A defending land formation receives its Fort bonus to ordinary return fire while at the province center under the same rules as surface combat.

## Patrols

Patrol assigns a 100-unit circle that must fit wholly within the wing's operational radius. Once the wing reaches the center, it stays on station indefinitely and pays the airborne oil rate. Every detected hostile formation inside the circle independently exchanges fire each Combat hour. The patrol attack and ordinary defensive response use 15% of their single-pass profile. Fighters deal 25% of their aircraft damage when patrolling against airborne targets. Dedicated ranged air defense applies at its full rate. An Anti-Air formation tracks one detected hostile air formation at a time. Attack can set a manual priority while stationary. The battery falls back to the nearest eligible wing if the selected target leaves range or detection. Ordinary return fire applies independently against each formation that attacks the battery. Reciprocal patrols apply a single exchange per pair. Neutral and allied formations remain unaffected.

## Loss of an airbase

A wing in flight diverts to the nearest owned operational airbase it can reach from its current position. If all bases are out of range, an emergency landing removes a deterministic 30–80% of original maximum HP. A nearby land or coastal road is required for survivors to become trucks. Grounded aircraft evacuate as trucks without crash damage and try to reach friendly territory along legal roads.

## Example matchups

At default speed, a Level VI Anti-Air battery deals up to 34.5 HP per real minute to a single wing. A Level VI Cruiser deals up to 41.4 HP per real minute. This dedicated fire and each target's ordinary return fire both apply when the aircraft attacks the formation carrying those guns.

A Level IV Medium Bomber deals 58 HP on its first direct pass against a supplied, full-health Level VII Infantry unit. Four sorties destroy that 196 HP unit after accounting for return fire and before healing. Its patrol starts at 0.87 HP per real minute against each unarmored target in range.
