import { describe, expect, it } from 'vitest';
import { frameStudies, prepareStudy, type StudySubject } from '../../src/rendering/turntable';

describe('catalogue comparisons', () => {
  const subjects: StudySubject[] = [{ id: 'heavy-tank', level: 1 }, { id: 'heavy-tank-l7', level: 7 }];
  it('keeps both scales and ground planes equal and never crops a rotated pair at default zoom', () => {
    const models = subjects.map(subject => prepareStudy(subject, 0));
    for (const yaw of [0, .6, 1.57, 2.44, 3.14]) for (const pitch of [.08, .5, 1.47]) {
      const poses = frameStudies(models, { key:'', subjects, width: 660, height: 224, yaw, pitch, zoom: 1 });
      expect(poses[0].scale).toBe(poses[1].scale);
      expect(poses[0].y).toBe(poses[1].y);
      let dx = 0, dy = 0;
      models.forEach(({ vertices:v, ground }, k) => {
        const { scale, x, y } = poses[k];
        for (let i=0; i<v.length; i+=7) {
          if (v[i+1] < ground) continue;
          const horizontal = v[i]*Math.cos(yaw)-v[i+2]*Math.sin(yaw);
          const height = v[i+1]*Math.cos(pitch) - (v[i]*Math.sin(yaw)+v[i+2]*Math.cos(yaw))*Math.sin(pitch);
          dx = Math.max(dx, Math.abs(horizontal*scale+x));
          dy = Math.max(dy, Math.abs(height*scale-y));
        }
      });
      expect(dx).toBeLessThan(150);
      expect(dy).toBeLessThan(100);
    }
  });

  it('retains the actual size of each facility and uses the same waterline in both versions', () => {
    for (const lod of [0, 1] as const) {
      expect(prepareStudy({ id:'airbase-t3', facility:'airbase', level:3 }, lod).radius).toBeGreaterThan(26);
      expect(prepareStudy({ id:'destroyer-l3', level:3 }, lod).ground).toBe(-.12);
      expect(prepareStudy({ id:'packed-light-fighter', level:1 }, lod).airborne).toBe(false);
      expect(prepareStudy({ id:'light-fighter', level:1 }, lod).airborne).toBe(true);
    }
  });
});
