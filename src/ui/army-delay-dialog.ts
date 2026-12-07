import { planArmyArrival, type DelayArmyOrder, type DelaySchedule } from '../game/movement/delay-schedule';
import { formatLocalArrival, formatWaitingTime, localArrivalCandidates, localArrivalFields } from './army-delay-time';
import { createIcon } from './icons';
import { el } from './shell/dom';
import { bindWindowDrag } from './window-drag';
import './styles/split-army-dialog.css';
import './styles/army-delay-dialog.css';

const MINUTE = 60_000;

export interface DelayArmyRow {
  id: string;
  name: string;
  destination?: string;
  orderSerial?: number;
  reason?: string;
  travelMs?: number;
  currentArrival?: number;
  resumeAt?: number;
}

interface DelayDialogOptions {
  signal: AbortSignal;
  onDismiss?(): void;
  read(): { now: number; fresh: boolean; rows: readonly DelayArmyRow[] };
  submit(armies: readonly DelayArmyOrder[], schedule: DelaySchedule): Promise<{ ok: boolean; reason?: string }>;
}

function button(text: string, style = 'action'): HTMLButtonElement {
  const control = el('button', `ifg-split-dialog__${style}`, text);
  control.type = 'button';
  return control;
}

function labelled(label: string, type: string, className = 'ifg-split-dialog__number') {
  const field = el('input', className);
  field.type = type;
  const wrapper = el('label', 'ifg-delay-dialog__field');
  wrapper.append(el('span', '', label), field);
  return { wrapper, field };
}

function setText(node: HTMLElement, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

export function showArmyDelayDialog({ read, submit, signal, onDismiss }: DelayDialogOptions): void {
  if (signal.aborted) return;
  const initial = read();
  const group = initial.rows.length > 1;
  const dialog = el('dialog', 'ifg-split-dialog ifg-delay-dialog');
  dialog.setAttribute('aria-labelledby', 'ifg-delay-title');
  const header = el('header', 'ifg-split-dialog__header');
  const title = el('h2', '', 'Delay movement');
  title.id = 'ifg-delay-title';
  title.prepend(createIcon('cmd-delay'));
  const selection = el('small');
  const close = button('', 'close');
  close.setAttribute('aria-label', 'Close Delay movement');
  close.append(createIcon('close'));
  header.append(title, selection, close);

  const preview = el('section', 'ifg-split-dialog__preview ifg-delay-dialog__preview');
  const baseline = el('output');
  const arrival = el('output', 'ifg-delay-dialog__arrival');
  const remaining = el('output', 'ifg-delay-dialog__remaining');
  const baselineBlock = el('div');
  baselineBlock.append(el('small', '', group ? 'Earliest synchronized arrival' : 'Current estimated arrival'), baseline);
  const arrivalBlock = el('div');
  arrivalBlock.append(el('small', '', 'Estimated arrival with delay'), arrival, remaining);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  preview.append(baselineBlock, arrivalBlock, el('small', 'ifg-delay-dialog__timezone', `Local time · ${timezone}`));

  const controls = el('section', 'ifg-delay-dialog__controls');
  const hours = labelled('Hours', 'number');
  const minutes = labelled('Minutes', 'number');
  hours.field.min = minutes.field.min = '0';
  hours.field.max = '24';
  minutes.field.max = '59';
  const date = labelled('Date', 'date');
  const time = labelled('Time (24h)', 'text');
  time.field.placeholder = 'HH:mm';
  time.field.maxLength = 5;
  const slider = el('input', 'ifg-split-dialog__slider');
  slider.type = 'range';
  slider.min = '0';
  slider.step = '1';
  slider.setAttribute('aria-label', 'Additional delay in minutes');
  const min = el('span', '', '0m');
  const max = el('span');
  const limits = el('div', 'ifg-delay-dialog__limits');
  limits.append(min, max);
  const offsetControls = el('fieldset');
  const offsetFields = el('div', 'ifg-delay-dialog__fields');
  offsetFields.append(hours.wrapper, minutes.wrapper);
  offsetControls.append(el('legend', '', 'Additional delay'), offsetFields, slider, limits);
  const exactControls = el('fieldset');
  const exactFields = el('div', 'ifg-delay-dialog__fields ifg-delay-dialog__fields--exact');
  exactFields.append(date.wrapper, time.wrapper);
  const occurrence = el('select', 'ifg-split-dialog__number');
  occurrence.setAttribute('aria-label', 'Occurrence of the local clock time');
  occurrence.hidden = true;
  exactControls.append(el('legend', '', 'Exact arrival time'), exactFields, occurrence);
  controls.append(offsetControls, exactControls);

  const details = el('section', 'ifg-delay-dialog__details');
  const legend = el('div', 'ifg-delay-dialog__legend');
  legend.append(el('span', 'is-wait', 'Waiting'), el('span', 'is-travel', 'Travel'),
    el('span', 'is-arrival', group ? 'Shared arrival' : 'Arrival'));
  const roster = el('div', 'ifg-delay-dialog__roster');
  roster.tabIndex = 0;
  roster.setAttribute('aria-label', 'Army travel and waiting times');
  const rowViews = initial.rows.map(row => {
    const root = el('div', 'ifg-delay-dialog__army');
    const identity = el('div', 'ifg-delay-dialog__identity');
    const name = el('strong', '', row.name);
    const destination = el('small');
    identity.append(name, destination);
    const graphic = el('div', 'ifg-delay-dialog__logistics');
    const labels = el('div', 'ifg-delay-dialog__labels');
    const waiting = el('span', 'is-wait');
    const travel = el('span');
    labels.append(waiting, travel);
    const track = el('div', 'ifg-delay-dialog__track');
    track.setAttribute('aria-hidden', 'true');
    const waitFill = el('i', 'is-wait');
    const travelFill = el('i', 'is-travel');
    track.append(waitFill, travelFill, el('i', 'is-arrival'));
    graphic.append(labels, track);
    root.append(identity, graphic);
    roster.append(root);
    return { root, name, destination, graphic, waiting, travel, waitFill };
  });
  details.append(legend, roster);

  const footer = el('footer', 'ifg-split-dialog__footer');
  const validation = el('p', 'ifg-split-dialog__status');
  validation.setAttribute('role', 'status');
  const cancel = button('Cancel');
  const resume = button('Resume now');
  resume.title = 'Remove existing waits and resume movement.';
  const confirm = button('');
  const confirmText = el('span');
  confirm.append(createIcon('cmd-delay'), confirmText);
  footer.append(validation, cancel, resume, confirm);
  let mode: 'offset' | 'arrival' = 'offset';
  let offset = group ? 0 : Math.max(0, Math.floor(((initial.rows[0]?.resumeAt ?? initial.now) - initial.now) / MINUTE));
  let exact = Number.NaN;
  let inputError = '';
  let serverError = '';
  let sending = false;
  let closed = false;
  let timer = 0;

  function refresh() {
    const { rows, fresh, now } = read();
    const eligible = rows.filter(row => row.orderSerial !== undefined && row.travelMs !== undefined && !row.reason);
    const runningWaits = eligible.filter(row => (row.resumeAt ?? 0) > now);
    const schedule = mode === 'offset' ? { kind: 'offset' as const, waitMs: offset * MINUTE }
      : { kind: 'arrival' as const, arrivalEpochMs: exact };
    const plan = planArmyArrival(now, eligible.map(row => row.travelMs!), schedule);
    const target = plan.error ? Number.NaN : plan.arrival;
    const validTarget = Number.isFinite(target);
    const newWait = eligible.some(row => target > now + row.travelMs!);
    const reason = !fresh ? 'Waiting for an update from the game server.'
      : inputError || plan.error || (!group && !newWait && !runningWaits.length ? 'Choose a later arrival or enter a wait.' : '');
    const label = group ? `${rows.length} armies selected` : rows[0]?.name ?? 'Army unavailable';
    setText(selection, eligible.length < rows.length ? `${label} · ${eligible.length} eligible` : label);
    setText(baseline, formatLocalArrival(group ? plan.earliest : eligible[0]?.currentArrival ?? Number.NaN));
    setText(arrival, formatLocalArrival(target));
    setText(remaining, validTarget ? `${formatWaitingTime(target - now)} from now` : '');
    const maxMinutes = Math.max(0, Math.floor((eligible.length ? plan.maxOffset : 0) / MINUTE));
    slider.max = String(maxMinutes);
    slider.disabled = maxMinutes === 0;
    setText(max, `Max ${formatWaitingTime(maxMinutes * MINUTE)}`);
    const linkedMinutes = mode === 'offset' ? offset : Math.max(0, Math.floor((exact - plan.earliest) / MINUTE));
    slider.value = String(Number.isFinite(linkedMinutes) ? linkedMinutes : 0);
    if (mode === 'arrival' || !inputError) {
      if (document.activeElement !== hours.field || mode === 'arrival') {
        hours.field.value = Number.isFinite(linkedMinutes) ? String(Math.floor(linkedMinutes / 60)) : '';
      }
      if (document.activeElement !== minutes.field || mode === 'arrival') {
        minutes.field.value = Number.isFinite(linkedMinutes) ? String(linkedMinutes % 60) : '';
      }
    }
    if (mode === 'offset') {
      date.field.value = validTarget ? localArrivalFields(target).day : '';
      time.field.value = validTarget ? localArrivalFields(target).time : '';
    }
    for (const [index, row] of rows.entries()) {
      const { root, name, destination, graphic, waiting, travel, waitFill } = rowViews[index];
      setText(name, row.name);
      setText(destination, row.reason ?? row.destination ?? 'Movement destination');
      root.classList.toggle('is-unavailable', Boolean(row.reason));
      graphic.hidden = row.travelMs === undefined || Boolean(row.reason);
      const travelMs = row.travelMs ?? 0;
      const waitMs = validTarget ? Math.max(0, target - now - travelMs) : 0;
      setText(waiting, `Wait ${validTarget ? formatWaitingTime(waitMs) : '—'}`);
      setText(travel, `Travel ${formatWaitingTime(travelMs)}`);
      waitFill.style.width = `${(waitMs / Math.max(1, waitMs + travelMs)) * 100}%`;
    }
    legend.hidden = eligible.length === 0;
    const message = sending ? 'Sending to the game server…' : reason || serverError;
    setText(validation, message);
    validation.hidden = !message;
    confirm.disabled = sending || Boolean(reason);
    setText(confirmText, group && (mode === 'offset' ? offset === 0 : target === plan.earliest)
      ? 'Synchronize arrival' : 'Confirm delay');
    resume.hidden = runningWaits.length === 0;
    resume.disabled = sending || !fresh;
    setText(cancel, sending ? 'Cancel remaining' : 'Cancel');
    return { rows: eligible, runningWaits, schedule };
  }

  function commit(remove: boolean): void {
    const { rows, runningWaits, schedule } = refresh();
    if (closed || (remove ? resume.disabled || resume.hidden : confirm.disabled)) return;
    const orders = (remove ? runningWaits : rows).map(row => ({ armyId: row.id, orderSerial: row.orderSerial! }));
    sending = true;
    refresh();
    void submit(orders, remove ? { kind: 'resume' } : schedule).then(result => {
      if (closed) return;
      sending = false;
      if (result.ok) dismiss();
      else { serverError = result.reason ?? 'The server could not schedule the delay.'; refresh(); }
    });
  }

  function updateOffset(): void {
    mode = 'offset';
    serverError = '';
    occurrence.hidden = true;
    const h = Number(hours.field.value);
    const m = Number(minutes.field.value);
    inputError = hours.field.validity.badInput || minutes.field.validity.badInput
      || !Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 24 || m < 0 || m > 59
      ? 'Enter 0–24 whole hours and 0–59 minutes.' : '';
    if (!inputError) offset = h * 60 + m;
    refresh();
  }

  function updateExact(): void {
    mode = 'arrival';
    serverError = '';
    const candidates = localArrivalCandidates(date.field.value, time.field.value);
    occurrence.hidden = candidates.length < 2;
    occurrence.replaceChildren();
    for (const epoch of candidates) {
      const option = el('option', '', formatLocalArrival(epoch));
      option.value = String(epoch);
      occurrence.append(option);
    }
    const now = read().now;
    exact = candidates.find(epoch => epoch >= now) ?? candidates[0] ?? Number.NaN;
    occurrence.value = String(exact);
    inputError = candidates.length ? '' : 'Enter a valid local date and time in HH:mm format.';
    refresh();
  }

  function dismiss(): void {
    if (closed) return;
    closed = true;
    window.clearInterval(timer);
    signal.removeEventListener('abort', dismiss);
    dialog.close();
    dialog.remove();
    onDismiss?.();
  }

  for (const input of [hours.field, minutes.field]) input.addEventListener('input', updateOffset);
  for (const input of [date.field, time.field]) input.addEventListener('input', updateExact);
  slider.addEventListener('input', () => {
    mode = 'offset';
    offset = Number(slider.value);
    inputError = serverError = '';
    occurrence.hidden = true;
    refresh();
  });
  occurrence.addEventListener('change', () => { exact = Number(occurrence.value); serverError = ''; refresh(); });
  confirm.addEventListener('click', () => commit(false));
  resume.addEventListener('click', () => commit(true));
  close.addEventListener('click', dismiss);
  cancel.addEventListener('click', dismiss);
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  signal.addEventListener('abort', dismiss, { once: true });
  dialog.append(header, preview, controls, details, footer);
  bindWindowDrag(dialog, header);
  document.body.append(dialog);
  dialog.showModal();
  refresh();
  timer = window.setInterval(refresh, 250);
}
