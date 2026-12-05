import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const bootstrap = readFileSync(path.join(process.cwd(), 'src/app/selection.ts'), 'utf8');
const armyTypes = readFileSync(path.join(process.cwd(), 'src/game/units/army.ts'), 'utf8');

describe('map attack targeting and Shift order queue', () => {
  it('lets artillery choose an army at a province centre while other orders retain province targeting', () => {
    const helper = bootstrap.slice(
      bootstrap.indexOf('function attackOrderAt('),
      bootstrap.indexOf('function flashAttackTarget('),
    );
    expect(helper).toMatch(/category === 'artillery'[\s\S]*kind: 'attackArmy'[\s\S]*pickProvinceCenterAt/);
    expect(helper.indexOf('pickProvinceCenterAt')).toBeLessThan(helper.indexOf("if (targetArmyId) return"));
    expect(helper).toContain("kind: 'attackProvince', provinceId: centerProvinceId");
  });

  it('queues typed move, province-attack, and army-attack orders', () => {
    expect(armyTypes).toContain("| { kind: 'move'; x: number; z: number }");
    expect(armyTypes).toContain("| { kind: 'attackProvince'; provinceId: number; x: number; z: number }");
    expect(armyTypes).toContain("| { kind: 'attackArmy'; targetArmyId: string }");
    expect(bootstrap).toContain("lastArmyOrderMode.set(selectedArmyId, 'attack')");
    expect(bootstrap).toContain("import type { ProvinceQueueKind, QueuedArmyOrder } from '@ironfronts/protocol'");
    expect(bootstrap).toContain('session.queueArmyOrder(selectedArmyId, queued)');
    expect(bootstrap).not.toContain('armyWaypointQueues');
  });
});
