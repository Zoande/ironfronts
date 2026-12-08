import { createIcon } from '../icons';
import type { QueueItem } from '../ui-state';
import { el, formatEta } from './dom';

export function createProvinceQueue(
  label: string,
  emptyIcon: ReturnType<typeof createIcon>,
  portraitFor: (item: QueueItem) => HTMLElement,
  onCancel: (orderId: string) => void,
  showUpcoming = true,
) {
  const element = el('section', 'ifg-province-queue');
  const heading = el('h3', 'ifg-card__restitle', label);
  const body = el('div', 'ifg-province-queue__body');
  const active = el('div', 'ifg-province-queue__active');
  const portrait = el('span', 'ifg-province-queue__portrait');
  portrait.setAttribute('aria-hidden', 'true');
  portrait.append(emptyIcon);
  const summary = el('div', 'ifg-province-queue__summary');
  const name = el('strong', 'ifg-province-queue__name');
  const eta = el('span', 'ifg-province-queue__eta');
  const bar = el('div', 'ifg-province-queue__progress');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', `${label} progress`);
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  const fill = el('i');
  bar.append(fill);
  summary.append(name, eta, bar);

  const cancel = el('button', 'ifg-province-queue__cancel');
  cancel.type = 'button';
  cancel.append(createIcon('close'));
  let activeOrderId: string | undefined;
  cancel.addEventListener('click', () => {
    if (activeOrderId) onCancel(activeOrderId);
  });
  active.append(portrait, summary, cancel);

  const next = el('div', 'ifg-province-queue__next');
  const previews = el('div', 'ifg-province-queue__previews');
  next.append(el('span', 'ifg-province-queue__next-label', 'Next'), previews);
  body.append(active, next);
  next.hidden = true;
  element.append(heading, body);

  let previewOrders: readonly QueueItem[] = [];

  function render(items: readonly QueueItem[], isOwn: boolean, pending: boolean, known = isOwn): void {
    const current = known ? items[0] : undefined;
    if (current?.orderId !== activeOrderId) {
      activeOrderId = current?.orderId;
      portrait.replaceChildren(current ? portraitFor(current) : emptyIcon);
    }
    active.classList.toggle('is-empty', !current);
    const status = current?.label ?? (known ? 'No active order' : 'Queue unknown');
    if (name.textContent !== status) name.textContent = status;
    name.title = status;
    eta.hidden = bar.hidden = !current;
    cancel.hidden = !current || !isOwn;
    cancel.disabled = pending || !isOwn;
    if (current) {
      const percent = Math.max(0, Math.min(100, Math.round(current.progress * 100)));
      eta.textContent = current.paused ? 'Facility required' : `${formatEta(current.etaSeconds)} left`;
      bar.setAttribute('aria-valuenow', String(percent));
      fill.style.width = `${percent}%`;
      cancel.setAttribute('aria-label', `Cancel ${label.toLowerCase()}: ${current.label}`);
      cancel.title = label === 'Construction'
        ? 'Cancel this order and any later levels of this building'
        : 'Cancel this training order';
    } else {
      eta.textContent = '';
      bar.removeAttribute('aria-valuenow');
      fill.style.width = '0%';
      cancel.removeAttribute('aria-label');
      cancel.removeAttribute('title');
    }

    // At most six thumbnails can fit. CSS clips all full rows after the first.
    if (!showUpcoming) return;
    const upcoming = current ? items.slice(1, 7) : [];
    next.hidden = upcoming.length === 0;
    if (upcoming.length === previewOrders.length
      && upcoming.every((item, index) => item.orderId === previewOrders[index].orderId)) return;
    previewOrders = upcoming;
    previews.replaceChildren(...upcoming.map((item) => {
      const slot = el('span', 'ifg-province-queue__preview');
      slot.title = item.label;
      slot.append(portraitFor(item));
      return slot;
    }));
  }

  return { element, heading, render };
}
