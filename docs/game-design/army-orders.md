# Army orders, selection, and scheduling

## Select and command armies

Click an army to select it. Shift-click owned armies to add or remove them. A normal click returns to one army. Foreign armies can be inspected individually. Escape or the army panel's close button clears the selection if no targeting action is armed.

A multi-selection combines current and maximum HP, unit counts, and composition. Each army keeps its own position, route, speed, and orders. Move and Attack use the same clicked destination or target, with legality and routing checked for each army. Stop, stance changes, and Upgrade apply to eligible armies. Split, manual Retreat, and renaming require a single army.

## Routes and queued orders

Choose Move or Attack and left-click to issue the order. Shift-click in targeting mode to queue the order and keep targeting armed. A province capture requires reaching its center within a narrow tolerance. Close combat begins when opposing armies make contact. Naval and ranged weapons have their own targeting rules.

An army can store 32 pending orders. Its solid route shows the active path and dashed routes show queued intent where the target is visible. Invalid additions leave the active order and queue intact. A queued order that loses its target, becomes unreachable, or requires a new war stops the queue with a reason when it reaches the front. A successful immediate order replaces the previous route and queue. Stop clears both.

Aircraft orders scheduled during refuelling appear in the activity readout and can be cancelled with Stop. Shift orders append behind active flights, refuelling and existing pending missions. An indefinite patrol continues holding its follow-up queue until that mission ends; Shift does not replace the patrol. Use an immediate order to replace it, or Stop to return and clear future orders.

Compatible formations merge using the [formation merging rules](formation-merging.md): the largest original input supplies the stance, while the oldest custom name takes precedence over automatic names.

## Delay and synchronize arrival

Delay schedules a real-time wait on an active order to a fixed destination. An army waits at its current position and resumes its existing route at normal speed. Use the delay fields or enter an arrival date and time in your local timezone. The current estimate includes any existing wait.

For a group, the eligible army with the longest remaining travel determines the earliest synchronized arrival. A zero additional delay schedules that arrival. Each faster army waits for the difference between its own travel time and the target arrival. Destinations may differ. The server calculates the schedule once at confirmation. Later changes to speed, supply, combat, or routing can change the arrival. If any army would have to wait longer than 24 real hours, the schedule is rejected.

Delay supports fixed land movement, fixed attacks, and eligible orders for native fleets. A moving target, close combat, retreat, refit, or timed transport transition can make an order ineligible. A schedule replaces the previous wait. Resume now clears the wait and retains the route and queue. A Shift-queued waypoint keeps the current wait, while an immediate replacement or Stop clears it. Remove a wait before splitting.

Waits persist through disconnection and save/restore. They use server wall time independently of simulation speed. A delayed army still supplies vision, consumes resources, and can be attacked. If caught in combat, its timer keeps running and normal combat rules determine when the order can resume.
