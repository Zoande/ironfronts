import { writeFileSync } from 'node:fs';
import { collection } from './catalog.ts';
import { chassis, measureGear } from './measure.ts';
import { carve } from './workshop.ts';

const table = collection.filter(chassis).map(d =>
  '  ' + JSON.stringify(d.id) + ': ' + JSON.stringify(measureGear(carve(d, 0))));
writeFileSync(new URL('./axles.json', import.meta.url), '{\n' + table.join(',\n') + '\n}\n');
