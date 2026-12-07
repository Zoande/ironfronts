# Campaign balance review

The first change I recommend is correcting combat frontage. In the current simulation, adding transports to a battleship escort cuts its outgoing fire by 45%. After that, I would adjust militia training and playtest a slower late-game surface damage curve. The new aircraft curve and Naval Bomber are live on development. The other changes below are proposals.

Benchmarks use the default Combat 6×, Training 2× and Resources 3× settings. Land and sea duels start with full health and supply. Land duels start in contact on open terrain unless specified. Naval duels start in contact with both sides ordered to attack. Air tests include ordinary return fire, any dedicated air defense on the target, and a return to base between sorties. These are isolated engine runs. Reinforcements, prolonged resource shortages, evasion and player reactions can change live outcomes.

## What the simulation shows

| Scenario | Result |
| --- | --- |
| Three battleships firing on battleships | 39.0 HP per real minute on their own, 21.4 with seven transports in the fleet |
| One Level I Infantry against one Level I Infantry on open terrain | 15.38 minutes to eliminate one side |
| One Level VIII Infantry against one Level VIII Infantry on open terrain | 5.43 minutes |
| Ten Infantry against ten Infantry on open terrain | 41.73 minutes at Level I, 14.75 at Level VIII |
| One Level I Infantry attacking one Level I Militia | 9.59 minutes, Infantry wins with about 66 HP |
| One Level I Infantry attacking two same-cost Level I Militia | 13.96 minutes, Militia win with 82 combined HP |
| One Level VIII Infantry attacking one Level VIII Infantry at an urban Fort V center | Defender wins in 1.77 minutes with 173 of 212 HP |
| Five Level VIII Artillery shelling ten Level VIII Infantry at an urban Fort V center from 100 units away | Garrison falls in 4.23 minutes, attacking guns take zero damage |
| Same siege with five Level VIII Artillery added to the garrison | The guns on both sides are lost and the 2,120 HP infantry garrison survives intact |
| Level I naval counters at contact | Destroyer defeats a detected Submarine in 12.11 minutes, Submarine defeats Battleship in 19.82, and Battleship defeats Destroyer in 14.17 |
| Level VIII Medium Bomber against Level VIII Infantry | Three direct passes. The target starts at 212 HP and falls to about 124, 38 and zero |
| Level VIII Naval Bomber against one same-level vessel | Two passes against a detected Submarine, three against a Destroyer, five against a Cruiser and seven against a Battleship |

The Cruiser leaves the Naval Bomber at about 148 of 360 HP after five passes. The Battleship leaves it at about 239 HP after seven. Test mixed cruiser screens and fighter cover next, including wings travelling near the limit of their operational radius. Solo vessel results give each fleet role a baseline for those tests.

## 1. Fix frontage before retuning the roster

The engine sorts up to ten firing units by expected contribution and divides their combined output by the square root of the number selected. Low-output transports or support troops can occupy firing slots and increase that penalty even when their added fire is negligible. The same effect can penalize a mixed army on land or in the air.

Choose the number of firing units that gives the highest effective output against the current target. Evaluate the top one, top two and so on up to ten under the existing frontage formula. Units outside the firing line still contribute their HP and can take losses. Three battleships should contribute at least their original output when transports join them. Ten identical guns should keep their current coordination factor. Confirm both conditions before drawing conclusions about individual warships.

## 2. Give ground fights a longer response window

- **Militia.** Train Level I in **7 minutes 30 seconds** at Barracks I, up from 5 minutes. Infantry takes 15 minutes. Militia cost half as much and have 95% of equivalent Infantry's unarmored defensive damage. The training change lowers their theoretical defensive output per queue minute from 2.85× to 1.90× Infantry before frontage, casualties and upkeep. Keep the existing defensive profile, camouflage and Level IV cap.
- **Late surface damage.** Trial a **5× Level VIII surface firepower peak** for ordinary land and naval weapons, down from 6×, with the adjustment concentrated in VI–VIII. Preserve HP, the 4× material cost and roughly 30% manpower increase. The equal 10v10 Infantry benchmark would move from about 14.8 to 17.7 minutes if the damage change were applied on its own. Run equal-budget and equal-time matches alongside equal-count fights before choosing the final curve.
- **Forts and artillery.** Keep the center-only Fort V bonus for the first playtest. Direct assault against a finished urban fort takes heavy losses, and artillery can clear an undefended siege lane in minutes. Show artillery range and counter-battery exposure when setting a siege order. Revisit the top fort tiers after testing defender artillery, attacker screens and air support in combination.
- **Armor and reconnaissance.** Keep armor as a specialised investment for this pass. A full-strength Level VIII Heavy Tank wins the head-to-head against a Medium Tank in 3.62 minutes, with about 302 HP left. A Level I Heavy Tank costs about 48% more at market reference prices and consumes 50% more oil. Test armored breakthroughs at equal cost after the frontage fix, with Infantry screens, artillery support and routes that let lighter vehicles exploit speed. Keep Armored Cars capped at V and use scouting and reveal performance to judge their value.

The default two research slots and 176 hours to take one full branch from I to VIII already reward specialization. Keep the highest-unlocked-only Train view and the barracks endpoints of 40 hours for Level VIII Infantry at Barracks I and 2 hours 30 minutes at Barracks VIII. Track when countries can refit and replace losses as well as when they finish research. Those timings determine how long a research lead lasts in the field.

## 3. Keep air and naval roles distinct

The four aircraft start at **65 / 90 / 125 / 100 HP** for the Light Fighter, Medium Bomber, Heavy Bomber and Naval Bomber, respectively. All reach 3.6× initial HP, 2.2× damage, 1.32× speed and 1.35× radius at Level VIII. An isolated bomber can need three strikes to remove an infantry unit and still reach targets that ground fire cannot. A detected submarine is vulnerable to air attack, which gives Destroyer screening value on offense as well as defense. Keep those roles for the first balance pass.

Test patrols against one, three and five hostile stacks inside the same radius. A wing currently engages every eligible stack independently, and receives independent return fire from each. If dispersed targets yield too much total damage, trial a shared patrol damage budget. Keep dedicated Anti-Air and Cruiser defense able to track one priority wing at a time, with ordinary defensive return fire available against every aircraft formation that attacks.

## 4. Make warheads a siege option

Once a country can launch, every army in the 95-unit blast radius is immediately destroyed unless protected by a ceasefire. National Missile Site and Ordnance Workshop levels also pool accrual. At Combat 6×, one contributing level takes **28 real hours** per warhead. Eight levels take **3.5 hours** and can fill the three-warhead stockpile in **10.5 hours**. Ordinary workshops can accumulate progress before the launch site exists. That makes industrial expansion translate directly into stock armies disappearing late in a campaign.

Accrue warheads through Missile Sites only and trial a national minimum of **8 real hours per warhead** at default speed. Have a strike remove up to **70% of group maximum HP** at ground zero, tapering to **25%** at the edge, with normal casualty handling. Leave building damage and devastation in the first test so the strike can still open a siege. Check repeated strikes and warning times in a multiplayer exercise before settling on the launch cadence.

## 5. Test import access and keep logistics consequential

At scenario start, **24 of 200** countries on World at War and **9 of 53** on Europe at War have no domestic source of at least one of food, stone, metal or oil. Among starting positions with at least five cities, **68 of 102** globally and **18 of 22** in Europe earn less than the **189 oil per real hour** needed to keep ten Level I Naval Bombers continuously airborne after paying starting upkeep. Reserves, imports and landing between raids can cover the gap. That is a reason to protect fuel routes and choose missions.

A one-hour opening simulation with production, starting upkeep and AI market quotes, without player orders or combat, had only **135 oil** and **244 metal** listed on the whole Europe market at minute five. World at War had **369 oil** and **782 metal** at the same timestamp. A Naval Bomber costs **250 oil and 425 metal** before upkeep. This opening snapshot measures trade depth. Demand after Phase II and sustained wartime imports still need testing.

- **Market.** Run an import stress test with several simultaneous buyers on both maps. Check available lots, time to fill a 250-oil buy, and the premium over the reference price. If a mature book repeatedly runs dry, let the existing AI market maker post more stock when sellers have a genuine surplus. Keep regional specialisation and occupation's 50% material/funds and 25% manpower output rules.
- **Compounding production.** Level V Industry produces 6× the local funds and resource output. Recruitment Office V yields 8× the province's reduced manpower baseline. Compare cumulative unit replacement and output across smaller and larger starts on days 3, 7 and 14 before changing either building curve. Include the effects of occupation and the cost of the upgrades.
- **Supply and healing.** Preserve continuous healing at 15% of maximum HP per real day in owned territory outside combat. At zero supply, surface formations are already down to 40% outgoing fire and take up to 2.5× incoming damage from the supply multiplier. Test how quickly defenders can cut and restore supply routes on both maps. Show where a formation can resupply and how long recovery will take so those rules inform decisions.
- **Diplomacy and AI.** Exercise core returns, province transfers and ceasefires in a match with three or more countries before tuning these rules. Track what happens to supply, reinforcing queues and military commitments when control of a border hub changes. The engine benchmarks here establish combat and opening economic baselines. They leave alliance incentives and nighttime AI response to live campaign tests.

## 6. Put weapons on comparable footing in National Power

The military score adds surface damage per hour to aircraft damage per pass and omits dedicated ranged anti-air. It uses those values alongside HP, while territory already contributes 400 per province plus 800 per city. Use a fixed **20-minute reference engagement at default Combat speed** to compare a typical mix of surface fire and aircraft passes. Give dedicated Anti-Air and Cruiser fire explicit value and calibrate with equal-cost infantry, armor, fleet and air groups. Keep territory and economy weights initially. The reference clock should stay fixed when the debug sliders move.

[Current unit costs, HP, damage, defenses and training by level](unit-balance.csv) · [Aircraft and air defense rules](air-warfare.md) · [Campaign pacing and economy](campaign-pacing.md)
