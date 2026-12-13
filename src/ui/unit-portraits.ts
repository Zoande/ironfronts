import { designFor } from '../../unit-art/collection/catalog';

// The painted family cards and vector art remain usable on older asset hosts.
const raw = import.meta.glob('./assets/units/*.svg', {
  eager: true, query: '?raw', import: 'default',
}) as Record<string, string>;

const portrait = (stem: string): string => raw[`./assets/units/${stem}.svg`];

const rasterUrls = import.meta.glob('./assets/units/*.png', {
  eager: true, query: '?url', import: 'default',
}) as Record<string, string>;

const rasterPortrait = (stem: string): string | undefined => rasterUrls[`./assets/units/${stem}.png`];
export const unitFamilyId = (typeId: string): string => typeId.replace(/-l[2-8]$/, '');
const portraitFamily = (typeId: string): string => {
  const family = unitFamilyId(typeId);
  if (family === 'light-fighter') return 'fighter';
  if (family === 'medium-bomber' || family === 'heavy-bomber') return 'bomber';
  return family === 'heavy-tank' ? 'medium-tank' : family;
};

/** One-line role note per unit family, shown in the portrait-card tooltip. */
export const UNIT_ROLE_NOTE: Readonly<Record<string, string>> = {
  militia: 'Territorial infantry. Camouflage equals technology level. Armored cars with sufficient reveal level can detect it. Firing temporarily reveals its position.',
  'light-fighter': 'Fast interceptor with light ground attack capability.',
  'medium-bomber': 'Tactical aircraft for unarmored and light targets.',
  'heavy-bomber': 'Long-range bomber for heavy armor.',
  'naval-bomber': 'Maritime strike aircraft for ships and detected submarines.',
  'anti-air': 'Ranged anti-air gun. Fires at airborne enemies while stationary.',
  cruiser: 'Surface warship specializing in fleet air defense.',
  battleship: 'Heavy surface ship with ranged artillery. Strong against destroyers, vulnerable to submarines.',
  destroyer: 'Fast surface escort: reveal level equals technology level. Detects submarines within its vision radius and counters them with depth charges.',
  submarine: 'Concealed torpedo vessel. Holds fire until ordered to attack and returns fire when attacked. Firing temporarily reveals its position.',
  transport: 'Convoy carrying land troops. Hull strength and defensive firepower scale with Transport Ships research.',
  infantry: 'Cheap line infantry — slow, cheap to replace, holds ground and digs in.',
  'armored-car': 'Fast recon — wide view range, light gun, screens the advance.',
  'light-tank': 'Fast armour — strong against infantry and light targets, mid cost.',
  'heavy-tank': 'Slow breakthrough armour with high durability and strong anti-armour fire.',
  'medium-tank': 'Frontline armour — expensive, slower, heavy hitter against anything.',
  artillery: 'Ranged support — fires without closing, fragile if caught in the open.',
};

export function unitPortraitMarkup(typeId: string): string {
  return portrait(portraitFamily(typeId)) ?? portrait('_fallback');
}

function portraitFrame(label: string): HTMLElement {
  const frame = document.createElement('span');
  frame.className = 'ifg-army-unit__portrait';
  frame.setAttribute('role', 'img');
  frame.setAttribute('aria-label', label);
  return frame;
}

/** Only use ids from the unit or facility catalogues. Request one exact level
 * per visible card, never preload the rest of the model collection. */
export function study(model: string, label: string, fallback: () => HTMLElement): HTMLElement {
  const frame = portraitFrame(label);
  frame.dataset.model = model;
  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  img.addEventListener('error', () => {
    delete frame.dataset.model;
    frame.replaceChildren(fallback());
  }, { once: true });
  img.src = `${import.meta.env.BASE_URL}models/cards/${model}.webp`;
  frame.append(img);
  return frame;
}

export function createUnitPortrait(typeId: string, label: string): HTMLElement {
  const design = designFor(typeId);
  return design ? study(design.id, label, () => paintedPortrait(design.family, label))
    : paintedPortrait(typeId, label);
}

function paintedPortrait(typeId: string, label: string): HTMLElement {
  const frame = portraitFrame(label);
  const raster = rasterPortrait(unitFamilyId(typeId)) ?? rasterPortrait(portraitFamily(typeId));
  if (raster) {
    const img = document.createElement('img');
    img.src = raster;
    img.alt = '';
    frame.dataset.raster = 'true';
    frame.append(img);
  } else {
    frame.innerHTML = unitPortraitMarkup(typeId);
  }
  return frame;
}
