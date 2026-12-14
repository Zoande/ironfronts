import { afloat, designFor, isAirframe } from '../../unit-art/collection/catalog';
import type { StudySubject } from '../rendering/turntable';
import { createBuildingPortrait } from './building-portraits';
import { createUnitPortrait } from './unit-portraits';
import { createRankInsignia } from './rank-insignia';
import { el } from './shell/dom';
import { createTurntable, type ViewAngle } from './turntable';

export interface GallerySeries {
  family: string;
  name: string;
  category: string;
  subjects: StudySubject[];
  level: number;
  figures: (subject: StudySubject) => Record<string, string>;
  select: (subject: StudySubject) => void;
}

function viewFor(family: string, facility: boolean, packed: boolean): ViewAngle {
  if (facility) return { yaw: .65, pitch: .538 };
  if (afloat(family)) return { yaw: 1.174, pitch: .367 };
  if (family === 'infantry' || family === 'militia') return { yaw: .44, pitch: .12 };
  if (isAirframe(family) && !packed) return { yaw: .68, pitch: .72 };
  return { yaw: .93, pitch: .345 };
}

function label(tag: 'span' | 'small' | 'strong' | 'b', text: string) {
  const node = el(tag);
  node.textContent = text;
  return node;
}
function action(text: string) {
  const button = el('button', 'ifg-study__action', text);
  button.type = 'button';
  return button;
}

/** All entries are catalogue records. A comparison is local to this open
 * dossier and cannot change a production choice or the selected army. */
export function createModelGallery() {
  const turntable = createTurntable();
  const element = el('section', 'ifg-study');
  const head = el('header', 'ifg-study__head');
  const identity = el('div', 'ifg-study__identity');
  const options = el('div', 'ifg-study__actions');
  const transport = action('Packed');
  const compare = action('Compare');
  options.append(transport, compare);
  head.append(identity, options);
  const strip = el('div', 'ifg-study__levels');
  strip.setAttribute('role','group');
  strip.setAttribute('aria-label','View level');
  const summary = el('div', 'ifg-study__readings');
  const captions = el('div', 'ifg-study__captions');
  captions.setAttribute('aria-live', 'polite');
  element.append(head, turntable.stage, captions, strip, summary);
  let current: GallerySeries | undefined;
  let pinned: number | undefined, packed = false;

  function choose(entry: StudySubject) {
    if (!current) return;
    if (pinned === entry.level) pinned = current.level;
    current.select(entry);
    strip.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true });
  }
  compare.onclick = () => {
    if (!current) return;
    if (pinned !== undefined) {
      pinned = undefined;
      render(current);
    } else {
      pinned = current.level;
      choose(current.subjects.find(row => row.level > current!.level) ?? current.subjects[0]);
    }
    compare.focus({ preventScroll: true });
  };
  transport.onclick = () => {
    if (!current) return;
    packed = !packed;
    render(current, true);
    transport.focus({ preventScroll: true });
  };

  function render(series: GallerySeries, reset = false) {
    const { family, name, category, level, subjects } = series;
    const fresh = current?.family !== family;
    if (fresh) { pinned = undefined; packed = false; }
    current = series;
    const selected = subjects.find(row => row.level === level)!;
    const held = subjects.find(row => row.level === pinned);
    if (!held || held === selected) pinned = undefined;
    const pair = Boolean(pinned);
    const visible = held && pair ? [held,selected] : [selected];
    const appearance = (row: StudySubject) => packed
      ? { ...row, id: designFor(row.id, true)?.id ?? row.id } : row;
    const caption = (row: StudySubject) => `${name} · Level ${row.level}`;
    const card = (row: StudySubject) => row.facility
      ? createBuildingPortrait(row.facility, row.level, caption(row))
      : createUnitPortrait(appearance(row).id, caption(row));

    identity.replaceChildren(label('small', category + (packed ? ' · In transit' : '')),
      label('strong', name));
    transport.hidden = !isAirframe(family);
    transport.setAttribute('aria-pressed', String(packed));
    transport.title = 'Show as road cargo';
    compare.hidden = subjects.length < 2;
    compare.setAttribute('aria-pressed', String(pair));
    compare.title = pair ? 'Return to one model' : 'Pin this level and inspect another';
    turntable.set(visible.map(appearance), visible.map(caption), visible.map(card),
      fresh || reset ? viewFor(family, !!selected.facility, packed) : undefined);
    captions.replaceChildren(...visible.map(row => {
      const field = el('div');
      field.append(createRankInsignia(row.level), label('b', 'Level ' + row.level));
      if (pair) field.append(label('small', row === held ? 'Pinned' : 'Selected'));
      return field;
    }));

    strip.replaceChildren(...subjects.map(row => {
      const button = el('button', 'ifg-study__level');
      button.type = 'button';
      button.classList.toggle('is-held', row.level === pinned);
      button.setAttribute('aria-label', caption(row) + (row.level === pinned ? ', pinned' : ''));
      button.setAttribute('aria-pressed', String(row === selected));
      button.append(card(row), label('b', String(row.level)));
      button.onclick = () => choose(row);
      return button;
    }));
    summary.hidden = !pair;
    summary.replaceChildren();
    if (pair && held) {
      const a = series.figures(held), b = series.figures(selected);
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const row = el('div');
        row.append(label('b', a[key] || '—'), label('small', key), label('b', b[key] || '—'));
        row.classList.toggle('has-change', a[key] !== b[key]);
        summary.append(row);
      }
    }
    return element;
  }
  function close() {
    current = undefined;
    turntable.close();
    strip.replaceChildren();
    summary.replaceChildren();
  }
  return { render, close };
}
