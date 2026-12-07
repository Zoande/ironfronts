# Game design notes

These pages describe campaign pacing and selected unit/system behavior. Authoritative rules and current values live in `src/game` and `packages/game-core`; tests and code take precedence if a value changes.

- [Army orders, selection, and scheduling](army-orders.md)
- [Campaign pacing and opening economy](campaign-pacing.md)
- [Naval units, concealment, and refits](naval-units-and-refits.md)
- [Unit balance table](unit-balance.csv)

The table covers every level of each trainable unit and transport. Militia cap at Level IV and Armored Cars cap at Level V. Damage, return fire, movement, and upkeep are base rates for their respective simulation clocks. At the live defaults, multiply those rates by 6× for combat, 30× for movement, and 3× for resources before applying game modifiers. Level VIII trainable units have 6× the attack and return fire of Level I, at 4× the material and funds cost and 1.3× the manpower cost. Training columns show wall-clock hours at the default 2× and each facility level. Transport hulls form automatically when troops embark, so their production cost and training time are blank. Shared research is paid once per branch and level.
