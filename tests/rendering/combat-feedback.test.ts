import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const selection = readFileSync(path.join(root, 'src/app/selection.ts'), 'utf8');
const main = readFileSync(path.join(root, 'src/app/army-presentation.ts'), 'utf8');
const feedback = readFileSync(path.join(root, 'src/app/combat-feedback.ts'), 'utf8');
const notifications = readFileSync(path.join(root, 'src/ui/notifications.ts'), 'utf8');

describe('attack-order feedback', () => {
  it('lets armed attack mode pass contact-only army targets to the server', () => {
    const branch = selection.slice(selection.indexOf("(targetingMode === 'attack' || targetingMode === 'repeat-attack') && selectedArmyId"), selection.indexOf("targetingMode === 'retreat'", selection.indexOf("(targetingMode === 'attack' || targetingMode === 'repeat-attack') && selectedArmyId")));
    expect(branch).toContain("session.orderAttackArmy(selectedArmyId, targetArmyId, acknowledgeAttack, undefined, targetingMode === 'repeat-attack')");
    expect(branch).not.toContain("pickedTarget.contact !== 'visible'");
    expect(branch).not.toContain('Only a force in direct view can be attacked');
  });

  it('acknowledges an attack on server-accept (after any war confirm), not optimistically', () => {
    const start = selection.indexOf("(targetingMode === 'attack' || targetingMode === 'repeat-attack') && selectedArmyId");
    const branch = selection.slice(start, selection.indexOf("targetingMode === 'retreat'", start));
    // The reticle / cue / toast live in one closure...
    expect(branch).toContain('const acknowledgeAttack = ()');
    expect(branch).toContain('flashAttackTarget(clientX, clientY)');
    expect(branch).toMatch(/pushNotification\('information', 'Attack order issued'/);
    expect(branch).toContain("audio.playUiCue('confirm')");
    // ...that is handed to the order as its onAccepted callback, never called
    // from the synchronous (optimistic) path.
    expect(branch).toContain("session.orderAttackArmy(selectedArmyId, targetArmyId, acknowledgeAttack, undefined, targetingMode === 'repeat-attack')");
    expect(branch).toMatch(/session\.orderAttackProvince\([\s\S]*provinceId, ground\[0\], ground\[1\], acknowledgeAttack/);
    expect(branch).not.toMatch(/}\s*else\s*{\s*\n\s*flashAttackTarget/);
  });

  it('threads onAccepted through the war-confirmation re-send', () => {
    const remote = readFileSync(path.join(root, 'src/client/remote-session.ts'), 'utf8');
    expect(remote).toContain('onAccepted?: () => void');
    expect(remote).toContain('onAccepted?.(armyId);');
    // re-send after respond(true) keeps the same callback
    expect(remote).toContain('this.send(confirmedCommand, onAccepted, onRejected);');
  });

  it('rate-limits the under-attack alert so simultaneous battles cannot stack it', () => {
    const fn = feedback.slice(feedback.indexOf('function maybePlayCombatAlert'), feedback.indexOf('function drainSessionEvents'));
    expect(fn).toMatch(/now - lastCombatAlertAt < 3_000/);
    expect(fn).toContain('audio.playCombatAlert()');
  });

  it('locates an "under attack" toast on a friendly engaged stack for click-to-focus', () => {
    const block = feedback.slice(feedback.indexOf("// Locate the fight on one of the player's engaged stacks"));
    expect(block.slice(0, 700)).toMatch(/a\.own && a\.status === 'engaged'/);
    expect(block.slice(0, 700)).toMatch(/focus: \{ x: spot\.x, z: spot\.z \}/);
    expect(block.slice(0, 700)).toContain('maybePlayCombatAlert()');
  });

  it('spawns pooled world-space effects from the same combat events (LOD-gated)', () => {
    const block = feedback.slice(feedback.indexOf('const fxDensity = effectDensityForDistance'),
      feedback.indexOf('for (const cap of session.pendingCaptures'));
    expect(block).not.toContain("combatEffects.spawnVolley(");
    expect(block).toContain('showArmyDestruction(last.records,last.designs,last.poses)');
    expect(block).toContain('EFFECT_KIND.explosion');
    expect(block).toContain("ev.kind === 'bombardment'");
    // markers reconcile off engaged armies, not per event
    expect(feedback).toContain('combatEffects.syncBattles([...seen.values()])');
    // per-frame repack + upload lives in onStats
    expect(main).toContain('combatEffects.collect(');
    expect(main).toContain('renderer.setCombatEffects(packed.floats, packed.count)');
  });
});

describe('locatable notification', () => {
  it('a toast with a focus point is clickable and re-centres the camera', () => {
    expect(notifications).toContain('focusWorld?: (x: number, z: number) => void');
    expect(notifications).toContain("item.classList.add('is-locatable')");
    expect(notifications).toContain('focusWorld(x, z)');
    // The dedicated "under attack" icon is used for a located combat alert.
    expect(notifications).toMatch(/notification\.kind === 'combat' && notification\.focus \? 'note-attacked'/);
  });
});

describe('combat huddle (visual-only positioning)', () => {
  it('groups engaged fleets by their authoritative front id and offsets only their displayed positions', () => {
    const start = main.indexOf('const battleAnchors =');
    const block = main.slice(start, main.indexOf('const destination =', start));
    expect(block).toMatch(/Object\.values\(session\.state\.armies\)\s*\.filter\(\(a\) => a\.status === 'engaged' && a\.composition\?\.domain === 'naval'\)/);
    expect(block).toContain('frontIds: (a.battleFronts ?? []).map((f) => f.id)');
    expect(block).toContain('buildBattleAnchors(groupEngagedByFront(');
    expect(block).toContain("army.status === 'engaged' ? battleAnchors.get(army.id) : undefined");
    expect(block).toContain('combatHuddleOffset({ x: army.x, z: army.z }, battleAnchor, undefined, undefined, worldWidth)');
    // The offset is added to a fresh object (armyMotionRaw spread), never assigned back onto army.x/z.
    expect(block).toMatch(/const armyMotion = huddle[\s\S]{0,160}\.\.\.armyMotionRaw,\s*x: armyMotionRaw\.x \+ huddle\.x,\s*z: armyMotionRaw\.z \+ huddle\.z,\s*targetX: armyMotionRaw\.targetX \+ huddle\.x,\s*targetZ: armyMotionRaw\.targetZ \+ huddle\.z,/);
    expect(block).not.toMatch(/army\.x\s*=/);
    expect(block).not.toMatch(/army\.z\s*=/);
  });

  it('never reassigns session.state.armies coordinates in army presentation', () => {
    // The huddle offset must be a pure render-layer transform: grep the whole
    // file for any write to an army's authoritative x/z (armyMotion/huddle
    // locals are fine; session.state.armies entries must never be mutated).
    expect(main).not.toMatch(/session\.state\.armies\[[^\]]+\]\.x\s*=/);
    expect(main).not.toMatch(/\barmy\.x\s*=\s*(?!==)/);
    expect(main).not.toMatch(/\barmy\.z\s*=\s*(?!==)/);
  });
});

describe('continuous battle FX attached to visible models', () => {
  it('gates muzzle shots on visibility, an identified opponent, and the skeletal animation clock', () => {
    const start = main.indexOf('function spawnOngoingBattleFx');
    const block = main.slice(start, main.indexOf('const feedback =', start));
    expect(block).toContain('effectDensityForDistance(lastCombatCameraDistance)');
    expect(block).toContain('renderer.isWorldPointVisible(visual.x,visual.z,40)');
    expect(block).toContain('const clock=nowSeconds-mount*.20');
    expect(block).toContain('nextLandShot(clock-.12,visual.phase,visual.kind)');
    expect(block).toContain('landMuzzlePosition(');
    expect(block).toContain('landCombatVisuals.get(visual.targetKey)');
    expect(block).toContain('combatEffects.spawnWeaponShot(');
    expect(block).not.toContain('spawnVolley(');
    expect(block).not.toContain('provinceBuildings');
  });

  it('is wired into the 400ms HUD timer alongside syncCombatMarkers', () => {
    const session = readFileSync(path.join(root, 'src/app/session-presentation.ts'), 'utf8');
    const timerStart = session.indexOf('const hudTimer = window.setInterval(');
    const timerBlock = session.slice(timerStart, session.indexOf('}, 400);', timerStart));
    expect(timerBlock).toContain('presentation.syncCombatMarkers();');
    expect(timerBlock).toContain('presentation.spawnOngoingBattleFx();');
  });
});
