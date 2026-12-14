import { damagePerMinute, formatDamageRate } from './combat-format';
/**
 * Army / unit UI components: the map counter and the selected-stack readout.
 *
 * These render the fog-aware `ArmyStackView` projection that `main.ts` builds
 * from authoritative GameState (see `game/player-view.ts`) — an unidentified
 * contact shows a '?' counter and a strength-unknown readout. `DEMO_ARMY` is a
 * authenticated-debug fixture only, gated by the caller.
 */

import { createIcon, iconMarkup, type IconName } from './icons';
import { roundDisplayedHp, summarizeBattleFronts, topCombatProfileRows, type BattleSidePresentation } from './army-presentation';
import { bindTooltip, type TooltipContent } from './tooltip';
import { createUnitPortrait, UNIT_ROLE_NOTE } from './unit-portraits';
import { createRankInsignia, catalogueLevel } from './rank-insignia';
import { createCountryFlag } from './flags';
import { COMBAT_FRONTAGE } from '../game/combat/constants';
import { UNSUPPORTED_RESERVE_HOURS } from '../game/combat/supply';
import { formatEta } from './shell/dom';
import type { ArmyActivityKind, ArmySelectionView, ArmyStackView, CombatStatus } from './ui-state';
import { formatLocalArrival } from './army-delay-time';

export type { ArmyStackView, CombatStatus } from './ui-state';

const COMBAT_LABEL: Record<CombatStatus, string> = {
  idle: 'Holding',
  moving: 'On the march',
  engaged: 'In combat',
  retreating: 'Withdrawing',
};

/**
 * Compact map counter for a stacked force. Original Ironfronts styling: a
 * stamped brass-cornered charcoal chit, not a NATO symbol. Purely presentational
 * — positioning on the map is the caller's job once armies have world coords.
 */
export function createArmyCounter(army: ArmyStackView): HTMLElement {
  const el = document.createElement('div');
  el.className = 'ifg-counter';
  el.dataset.combat = army.combat;
  el.classList.toggle('is-selected', army.selected);
  el.style.setProperty('--counter-country', army.countryColor);
  el.setAttribute('role', 'img');
  const unidentified = army.identified === false;
  el.classList.toggle('is-unidentified', unidentified);
  el.setAttribute('aria-label', unidentified
    ? `Unidentified ${army.country} force — strength unknown`
    : `${army.name}: ${army.unitCount} units, ${Math.round(army.strength * 100)}% strength, ${COMBAT_LABEL[army.combat]}`);
  el.innerHTML = `
    <span class="ifg-counter__corner ifg-counter__corner--tl"></span>
    <span class="ifg-counter__corner ifg-counter__corner--br"></span>
    <b class="ifg-counter__count">${unidentified ? '?' : army.unitCount}</b>
    ${iconMarkup('note-combat', 'ifg-counter__glyph')}
    <span class="ifg-counter__bar"><i style="width:${unidentified ? 0 : Math.round(army.health * 100)}%"></i></span>
  `;
  return el;
}

/** Detailed selected-stack readout for the contextual panel. */
export function describeArmy(army: ArmyStackView): Array<[string, string]> {
  if (army.identified === false) {
    return [
      ['Force', 'Unidentified'],
      ['Command', army.country],
      ['Troop types', army.contactTypeCount?.toLocaleString() ?? 'Unknown'],
    ];
  }
  return [
    ['Force', army.name],
    ['Command', army.country],
    [army.domain === 'naval' ? (army.transportLevel ? 'Transport ships' : 'Warships') : 'Divisions', String(army.unitCount)],
    ['Strength', `${Math.round(army.strength * 100)}%`],
    ['Readiness', `${Math.round(army.health * 100)}%`],
    ['Status', COMBAT_LABEL[army.combat]],
  ];
}

export type ArmyPanelCommand =
  | 'follow' | 'upgrade' | 'move' | 'attack' | 'repeat-attack' | 'patrol' | 'delay' | 'retreat' | 'split' | 'stop' | 'deselect'
  | 'stance-attack' | 'stance-attack-defend' | 'stance-defend' | 'stance-defend-retreat' | 'stance-retreat';

const STANCE_OPTIONS: ReadonlyArray<{ command: ArmyPanelCommand; icon: IconName; label: string; description: string }> = [
  { command: 'stance-attack', icon: 'stance-attack', label: 'Attack', description: 'Hits harder; never digs in; retreats later.' },
  { command: 'stance-attack-defend', icon: 'stance-attack-defend', label: 'Balanced', description: 'No bonus or penalty either way — the default posture.' },
  { command: 'stance-defend', icon: 'stance-defend', label: 'Defend', description: 'Takes less damage, digs in faster, and retreats later.' },
  { command: 'stance-defend-retreat', icon: 'stance-defend-retreat', label: 'Defensive', description: 'Takes slightly less damage and retreats earlier.' },
  { command: 'stance-retreat', icon: 'stance-retreat', label: 'Cautious', description: 'Retreats earlier but breaks off from combat sooner.' },
];

export function supplyTooltip(supply: NonNullable<ArmyStackView['supply']>, speed = 1): TooltipContent {
  const percent = supply.capacity > 0 ? Math.max(0, Math.min(100, supply.current / supply.capacity * 100)) : 100;
  const support = supply.capacity * supply.refillMultiplier;
  const declining = supply.connected && supply.current > support;
  const rate = !supply.connected ? -supply.depletionPerHour
    : declining ? -supply.capacity / UNSUPPORTED_RESERVE_HOURS * (1 - supply.refillMultiplier)
      : supply.current < support ? supply.capacity * supply.refillMultiplier : 0;
  return {
    title: `Supply ${Math.round(supply.current)} / ${Math.round(supply.capacity)} (${Math.round(percent)}%)`,
    description: supply.connected
      ? declining ? 'Connected, but unpaid upkeep is gradually reducing the reserve.'
        : 'Connected to a supply route. Paid upkeep over the supply interval supports this reserve.'
      : 'Disconnected from supply. The reserve is being consumed.',
    children: [
      { label: rate >= 0 ? 'Refill' : 'Consumption', value: `${rate >= 0 ? '+' : ''}${Number((rate * speed).toFixed(1))} /h` },
      { label: 'Supported reserve', value: `${Math.round(supply.refillMultiplier * 100)}%` },
      { label: 'Country shortfalls', value: supply.shortfalls.length
        ? supply.shortfalls.join(', ') : 'None' },
      { label: 'Effectiveness', value: `${Math.round(supply.effectiveness * 100)}%`, content: {
        title: 'Low supply effects',
        description: 'Combat output, movement speed and vision use this multiplier.',
      } },
      { label: 'Damage taken', value: `${Math.round(100 / supply.effectiveness)}%` },
      { label: 'Low supply thresholds', value: '75% / 50% / 25% / empty', content: {
        title: 'Supply penalties',
        description: 'Below 75%: 90% effectiveness; below 50%: 75%; below 25%: 60%; empty: 40%.',
      } },
    ],
  };
}

const ACTIVITY_ICON: Record<ArmyActivityKind, IconName> = {
  holding: 'cmd-stop', moving: 'cmd-move', embarking: 'activity-embark',
  atSea: 'activity-embark', disembarking: 'activity-disembark', combat: 'note-combat',
  retreating: 'cmd-retreat', delayed: 'cmd-delay',
};

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K, className?: string, text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function formatActivityDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--:--';
  const total = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(total / 3_600);
  const minutes = Math.floor(total % 3_600 / 60);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Keep the compact operational clock live without rebuilding portrait cards. */
function startActivityClock(
  host: HTMLElement, time: HTMLElement, fills: readonly HTMLElement[],
  remainingSeconds: number | undefined, durationSeconds: number | undefined,
  initialProgress: number, sampledAtEpochMs: number,
): void {
  if (remainingSeconds === undefined) return;
  let timer = 0;
  const update = (): void => {
    if (!host.isConnected || host.closest('[hidden]')) { window.clearInterval(timer); return; }
    const elapsed = Math.max(0, (Date.now() - sampledAtEpochMs) / 1_000);
    const remaining = Math.max(0, remainingSeconds - elapsed);
    time.textContent = formatActivityDuration(remaining);
    if (durationSeconds && durationSeconds > 0) {
      const width = `${Math.min(100, Math.max(0, (initialProgress + elapsed / durationSeconds) * 100))}%`;
      for (const fill of fills) fill.style.width = width;
    }
    if (remaining <= 0) window.clearInterval(timer);
  };
  timer = window.setInterval(update, 1_000);
  update();
}

/** Populate the large centered selected-army command overlay. */
export function renderSelectedArmyPanel(
  host: HTMLElement,
  army: ArmySelectionView,
  onCommand: (command: ArmyPanelCommand) => void,
  onInspectUnit?: (typeId: string) => void,
  onRename?: (name: string) => void,
  onOpenDiplomacy?: (countryId: number) => void,
): void {
  const group = 'armyIds' in army ? army : undefined;
  const armyId = 'id' in army ? army.id : undefined;
  const selectionKey = group ? JSON.stringify(group.armyIds) : armyId;
  const sameArmy = host.dataset.selectionKey === selectionKey;
  const reportScroll = sameArmy ? host.querySelector<HTMLElement>('.ifg-army-panel__report')?.scrollTop ?? 0 : 0;
  const unitScroll = sameArmy ? host.querySelector<HTMLElement>('.ifg-army-panel__units')?.scrollTop ?? 0 : 0;
  const bodyScroll = sameArmy ? host.querySelector<HTMLElement>('.ifg-army-panel__body')?.scrollTop ?? 0 : 0;
  if (armyId) host.dataset.armyId = armyId;
  else delete host.dataset.armyId;
  host.dataset.selectionKey = selectionKey ?? '';
  host.dataset.combat = army.combat;
  const header = node('header', 'ifg-army-panel__header');
  header.dataset.windowDragHandle = '';
  const identity = node('span', 'ifg-army-panel__identity');
  const nameLabel = node('strong', 'ifg-army-panel__name', army.name);
  identity.append(nameLabel);
  host.classList.toggle('is-following',!!army.following && !group);
  host.classList.toggle('is-targeting',!!army.targetingMode);
  if(!group && army.identified!==false && !army.targetingMode) {
    const follow=node('button','ifg-army-panel__follow');
    follow.type='button';
    const title=army.following?'Stop following':'Follow army';
    follow.setAttribute('aria-label',title);
    follow.setAttribute('aria-pressed',String(!!army.following));
    follow.setAttribute('aria-keyshortcuts','F');
    follow.append(createIcon('focus'),node('span',undefined,army.following?'Following':'Follow'));
    bindTooltip(follow,()=>({title:title+' (F)',description:army.following
      ? 'Orbit or zoom to adjust the view. Pan the map to release the camera.'
      : 'Keep this force in view on the road, in the air or at sea.'}));
    follow.addEventListener('click',()=>onCommand('follow'));
    identity.append(follow);
  }
  const battle = army.combat === 'engaged' ? summarizeBattleFronts(army.battleFronts) : null;
  const bombardmentRate = army.combat === 'idle' ? army.artillery?.outgoingDamagePerGameHour : undefined;
  const bombarding = bombardmentRate !== undefined;
  const activityKind = army.activityKind ?? (army.combat === 'engaged' ? 'combat'
    : army.combat === 'retreating' ? 'retreating' : army.combat === 'moving' ? 'moving' : 'holding');
  const headerActivity = node('section', `ifg-army-panel__header-activity is-${activityKind}`);
  headerActivity.append(createIcon(ACTIVITY_ICON[activityKind], 'ifg-army-panel__activity-icon'));
  const operation = node('span', 'ifg-army-panel__operation');
  operation.append(node('small', undefined, 'Activity'), node('strong', undefined, army.activity));
  const operationTrack = node('span', 'ifg-army-panel__operation-track');
  const operationFill = node('i');
  const initialActivityProgress = Math.min(1, Math.max(0, army.activityProgress ?? 0));
  operationFill.style.width = `${initialActivityProgress * 100}%`;
  operationTrack.append(operationFill);
  if (!group) operation.append(operationTrack);
  const liveFills = [operationFill];
  if (!group && (activityKind === 'embarking' || activityKind === 'disembarking')) {
    const navalTrack = node('span', 'ifg-army-panel__naval-track');
    const navalFill = node('i');
    navalFill.style.width = `${initialActivityProgress * 100}%`;
    navalTrack.append(navalFill);
    operation.append(navalTrack);
    liveFills.push(navalFill);
  }
  const activityTime = node('time', 'ifg-army-panel__activity-time',
    formatActivityDuration(army.activityRemainingSeconds ?? Number.NaN));
  const timing = node('span', 'ifg-army-panel__activity-timing');
  timing.append(activityTime);
  const arrival = army.delayedArrivalEpochMs === undefined ? undefined : formatLocalArrival(army.delayedArrivalEpochMs);
  if (army.delayedArrivalEpochMs !== undefined) {
    const eta = node('time', 'ifg-army-panel__delayed-arrival', `ETA ${formatLocalArrival(army.delayedArrivalEpochMs, true)}`);
    eta.dateTime = new Date(army.delayedArrivalEpochMs).toISOString();
    timing.append(eta);
  }
  headerActivity.append(operation, timing);
  bindTooltip(headerActivity, () => ({
    title: army.activity,
    description: arrival
      ? `${group ? 'Shared estimated arrival' : 'Estimated arrival'} ${arrival} (local time).${group ? '' : ' The countdown shows when movement resumes.'}`
      : group ? 'Each selected army follows its own orders.' : activityKind === 'combat'
      ? 'Predicted time until the first active front resolves.'
      : activityKind === 'embarking' || activityKind === 'disembarking'
        ? 'Time remaining to the final destination; the blue line tracks the 30-minute port phase.'
        : 'Authoritative time remaining to the final order destination.',
  }));
  const headerMetric = (label: string, icon: IconName, value: string): HTMLElement => {
    const item = node('span');
    item.append(createIcon(icon, 'ifg-army-stat__icon'), node('small', undefined, label), node('b', undefined, value));
    return item;
  };
  const compositionStats = node('span', 'ifg-army-panel__header-stats');
  compositionStats.append(
    headerMetric('Speed', 'stat-speed', army.identified === false || army.speed === undefined ? '--' : `${Math.round(army.speed).toLocaleString()}/h`),
    headerMetric(group?.shipCount && group.troopCount ? 'Troops / Ships'
      : group?.shipCount || army.domain === 'naval' ? 'Ships' : 'Troops', 'stat-troops',
    group?.shipCount && group.troopCount ? `${group.troopCount} / ${group.shipCount}`
      : army.identified === false ? '--' : String(army.unitCount)),
  );
  const close = node('button', 'ifg-army-panel__close');
  close.type = 'button';
  close.title = group ? 'Deselect armies' : 'Deselect army';
  close.setAttribute('aria-label', close.title);
  close.append(createIcon('close'));
  close.addEventListener('click', () => onCommand('deselect'));
  const health = node('section', 'ifg-army-panel__health');
  const healthEyebrow = node('small', 'ifg-army-panel__eyebrow');
  healthEyebrow.append(createIcon('stat-health', 'ifg-army-panel__eyebrow-icon'), document.createTextNode('Health'));
  health.append(healthEyebrow);
  if (army.identified === false) {
    health.append(node('b', 'ifg-army-panel__health-value', '--'), node('span', 'ifg-army-panel__unknown', 'Unknown strength'));
  } else {
    const healthPercent = Math.round(army.health * 100);
    const healthNumbers = node('div', 'ifg-army-panel__health-numbers');
    healthNumbers.append(
      node('b', 'ifg-army-panel__health-value', `${healthPercent}%`),
      node('span', 'ifg-army-panel__health-hp', army.hp === undefined || army.maxHp === undefined
        ? '-- / -- HP' : `${roundDisplayedHp(army.hp)} / ${roundDisplayedHp(army.maxHp)} HP`),
    );
    health.append(healthNumbers);
    const healthTrack = node('span', 'ifg-army-panel__health-track');
    const healthFill = node('i', 'ifg-army-panel__health-fill');
    healthFill.style.width = `${healthPercent}%`;
    healthTrack.append(healthFill);
    const captionParts: string[] = [];
    if (army.own && army.inSupply === false) captionParts.push('out of supply');
    health.append(healthTrack);
    if (captionParts.length) {
      const captionEl = node('span', 'ifg-army-panel__health-caption', captionParts.join(' · '));
      if (army.own && army.inSupply === false) captionEl.classList.add('is-warning');
      health.append(captionEl);
    }
  }

  const stats = node('section', 'ifg-army-panel__stats');
  const combatSpeed = army.combatSpeed ?? 1;
  const perPass = army.domain === 'air' || (army.airMode === 'grounded' && army.activity !== 'Refuelling');
  const unitLabel = perPass ? 'per pass' : 'per real minute';
  const title = perPass ? 'Combat Profile Per Pass' : group ? 'Base Combat Profile Per Minute' : 'Combat Profile Per Minute';
  const profileTitle = node('small', 'ifg-army-panel__eyebrow', title);
  if (group) bindTooltip(profileTitle, () => ({ title: 'Combined base firepower', description: 'Actual damage depends on each army’s combat and target.' }));
  stats.append(profileTitle);
  const statTable = node('table', 'ifg-army-panel__stat-table');
  const statHead = node('thead');
  const headingRow = node('tr');
  const statHeading = (label: string, icon: IconName, description: string): HTMLElement => {
    const heading = node('th');
    heading.append(createIcon(icon, 'ifg-army-stat__icon'));
    bindTooltip(heading, () => ({ title: label, description }));
    return heading;
  };
  headingRow.append(statHeading('Target class', 'stat-troops', 'Damage against each target class.'),
    node('th', undefined, 'Attack'), node('th', undefined, 'Defence'));
  statHead.append(headingRow);
  const statBody = node('tbody');
  for (const { label, attack, defense } of topCombatProfileRows(army)) {
    const row = node('tr'); row.append(node('th', undefined, label));
    for (const base of [attack, defense]) {
      const value = base === undefined || perPass ? base : damagePerMinute(base, combatSpeed);
      const cell = node('td', undefined, value === undefined ? '--' : formatDamageRate(value));
      if (value !== undefined) bindTooltip(cell, () => ({ title: `${value.toLocaleString(undefined, { maximumSignificantDigits: 6 })} damage ${unitLabel}` }));
      row.append(cell);
    }
    statBody.append(row);
  }
  statTable.append(statHead, statBody);
  stats.append(statTable);
  if (army.airDefensePerPass) {
    stats.append(node('small', 'ifg-army-panel__eyebrow', `Air return fire ${formatDamageRate(army.airDefensePerPass)} per pass`));
  }
  if (army.antiAirRange) stats.append(node('small', 'ifg-army-panel__eyebrow', `Anti-Air range ${army.antiAirRange}`));
  const headerStances = node('div', 'ifg-army-panel__stances');
  headerStances.setAttribute('role', 'group');
  headerStances.setAttribute('aria-label', 'Combat stance');
  if (army.own) {
    if (group?.mixedStance) headerStances.append(node('span', 'ifg-army-panel__mixed-stance', 'Mixed stances'));
    for (const option of STANCE_OPTIONS) {
      const btn = node('button', 'ifg-army-panel__stance');
      btn.type = 'button';
      const active = !group?.mixedStance && (army.stance ?? 'attack-defend') === option.command.slice('stance-'.length);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.disabled = Boolean(group && !group.canSetStance);
      btn.setAttribute('aria-label', option.label);
      btn.append(createIcon(option.icon, 'ifg-army-panel__stance-icon'));
      bindTooltip(btn, () => ({ title: option.label, description: option.description }));
      btn.addEventListener('click', () => onCommand(option.command));
      headerStances.append(btn);
    }
  }
  const headerControls = node('span', 'ifg-army-panel__header-controls');
  const diplomacyCountryId = army.diplomacyCountryId;
  headerControls.append(createCountryFlag(army.country, army.countryColor, 'command', army.ownerUsername,
    diplomacyCountryId !== undefined && onOpenDiplomacy
      ? { label: 'Open diplomacy with', onClick: () => onOpenDiplomacy(diplomacyCountryId) } : undefined));
  if (army.supply) {
    const supplyBar = node('span', 'ifg-army-panel__supply-bar');
    supplyBar.setAttribute('role', 'img');
    const supply = army.supply;
    const percent = supply.capacity > 0 ? Math.max(0, Math.min(100, supply.current / supply.capacity * 100)) : 100;
    supplyBar.setAttribute('aria-label', `Supply ${Math.round(percent)}%${supply.connected ? ', connected' : ', disconnected'}`);
    const fill = node('i', 'ifg-army-panel__supply-segment');
    fill.style.width = `${percent}%`;
    fill.style.backgroundColor = percent >= 75 ? '#6d9b8d' : percent >= 25 ? '#d6a24f' : '#dc6e50';
    supplyBar.append(fill);
    bindTooltip(supplyBar, () => supplyTooltip(supply, army.resourceSpeed));
    const supplyDisplay = node('span', 'ifg-army-panel__supply-display');
    supplyDisplay.append(createIcon('supply', 'ifg-army-panel__supply-icon'), supplyBar);
    headerControls.append(supplyDisplay);
  } else if (group) {
    headerControls.append(node('span', 'ifg-army-panel__mixed-stance', 'Supply —'));
  }
  headerControls.append(headerStances);
  header.append(headerActivity, identity, headerControls, close);
  const summary = node('div', 'ifg-army-panel__summary');
  summary.append(health, stats);

  const commands = node('div', 'ifg-army-panel__commands ifg-army-panel__commands--primary');
  commands.dataset.windowDragToolbar = '';
  // Narrow layouts show the label below each icon.
  interface CommandTip { description?: string; disabledReason?: string; }
  const command = (
    label: string, icon: IconName, key: ArmyPanelCommand,
    enabled: boolean, active = false, tip: CommandTip = {},
  ): HTMLButtonElement => {
    const button = node('button', 'ifg-army-panel__command');
    button.type = 'button';
    button.disabled = !enabled;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-label', label);
    button.append(createIcon(icon, 'ifg-army-panel__command-icon'), node('span', 'ifg-army-panel__command-label', label));
    bindTooltip(button, () => ({
      title: label,
      description: tip.description,
      disabledReason: enabled ? undefined : (tip.disabledReason ?? `${label} is unavailable right now.`),
    }));
    if (enabled) button.addEventListener('click', () => onCommand(key));
    return button;
  };
  if (army.own) {
    // Why Retreat is unavailable, so the player understands it before clicking.
    const retreatHint = army.combat === 'engaged'
      ? (army.legalRetreatExits?.length
        ? 'Break contact and withdraw along a friendly road.'
        : 'No open line of retreat — the stack is encircled.')
      : army.combat === 'retreating'
        ? 'The stack is already withdrawing.'
        : 'Retreat opens once the stack is locked in close combat.';
    const moveActive = army.targetingMode === 'move';
    const attackActive = army.targetingMode === 'attack';
    const retreatActive = army.targetingMode === 'retreat';
    const splitActive = army.targetingMode === 'split';
    commands.append(
      command('Move', 'cmd-move', 'move', army.canMove === true, moveActive, {
        description: 'Move this army to a chosen destination in your territory or discovered ground.',
        disabledReason: army.moveDisabledReason,
      }),
      command('Attack', 'cmd-attack', 'attack', army.canAttack === true, attackActive, {
        description: 'Advance to contact against a visible hostile force or province.',
        disabledReason: 'No visible hostile target in range.',
      }),
      ...(!group && army.airMode && army.airMode !== 'truck' ? [
        command('Repeat attack', 'cmd-attack', 'repeat-attack', army.canAttack === true, army.targetingMode === 'repeat-attack', {
          description: 'Attack this target again after each refuelling stop.',
        }),
        command('Patrol', 'mode-political', 'patrol', army.canAttack === true, army.targetingMode === 'patrol', {
          description: 'Patrol a 100-unit radius continuously. Keep the entire patrol within range of the airbase.',
        }),
      ] : []),
      ...(!army.airMode ? [command('Delay', 'cmd-delay', 'delay', army.canDelay === true, army.delayActive === true, {
        description: 'Delay movement or synchronize the arrival of selected armies.',
        disabledReason: army.delayDisabledReason,
      })] : []),
      command('Retreat', 'cmd-retreat', 'retreat', army.canRetreat === true, retreatActive, {
        description: 'Choose a friendly destination away from the enemy line.',
        disabledReason: group ? 'Select a single army to issue a retreat order.' : retreatHint,
      }),
      command('Split', 'cmd-split', 'split', army.canSplit === true, splitActive, {
        description: 'Divide this force into two separate formations.',
        disabledReason: group ? 'Select a single army to split it.' : army.delayActive
          ? 'Remove the movement delay before splitting this army.' : 'This force is too small to divide.',
      }),
      command(army.airMode === 'airborne' ? 'Return' : 'Stop', 'cmd-stop', 'stop', army.canStop === true, false, {
        description: army.airMode === 'airborne' ? 'Cancel the mission and return to the airbase.' : 'Cancel the current movement or order and hold position.',
        disabledReason: 'No active order to cancel.',
      }),
      command('Upgrade', 'cmd-upgrade', 'upgrade', army.canUpgrade ?? (army.upgradeQuote?.canStart === true && !army.upgrading), false, {
        description: 'Choose troops to refit and review the cost and time.',
        disabledReason: group ? 'No selected army can upgrade right now.' : army.upgradeQuote?.reason,
      }),
    );
  }

  const composition = node('section', 'ifg-army-panel__composition');
  if (army.airHome && army.airMode !== 'truck') {
    composition.append(node('small', 'ifg-army-panel__eyebrow', `Airbase ${army.airHome} · Range ${army.airRange ?? '—'}`));
  }
  if (army.airRepeat) composition.append(node('small', 'ifg-army-panel__eyebrow', 'Repeats after refuelling'));
  const compositionHeader = node('header', 'ifg-army-panel__composition-header');
  compositionHeader.append(node('small', 'ifg-army-panel__eyebrow', 'Composition'), compositionStats);
  composition.append(compositionHeader);
  const unitRow = node('div', 'ifg-army-panel__units');
  if (army.identified === false) {
    const intel = node('span', 'ifg-army-panel__intel');
    const glyph = node('b', 'ifg-army-panel__intel-glyph', '?');
    glyph.setAttribute('aria-hidden', 'true');
    const count = army.contactTypeCount;
    intel.append(glyph, node('span', undefined, count === undefined ? 'Composition unknown'
      : `${count.toLocaleString()} troop ${count === 1 ? 'type' : 'types'}`));
    unitRow.append(intel);
  } else if (!army.groups?.length) {
    unitRow.append(node('span', 'ifg-army-panel__intel', 'No troops'));
  } else {
    // Portrait-card strip — the drawing carries the identity, the name is
    // secondary, and the numbers / role move onto the hover tooltip. Tightens
    // to a denser grid once the stack fields more than four unit families.
    unitRow.classList.toggle('is-dense', army.groups.length > 4);
    const convoy = army.domain === 'naval' && army.transportLevel;
    const convoyType = convoy ? convoy > 1 ? `transport-l${convoy}` : 'transport' : undefined;
    const displayedGroups = convoyType ? [...army.groups.filter(group => !group.cargo), {
      typeId: convoyType,
      label: `Convoy Level ${convoy}`, count: army.transportShipCount ?? army.unitCount,
      health: army.transportHealth ?? army.health,
      visualTypeId: undefined,
    }] : army.groups;
    for (const group of displayedGroups) {
      const health = Math.round(group.health * 100);
      const unit = node('article', 'ifg-army-unit');
      unit.dataset.unitType = group.typeId;
      if (onInspectUnit) {
        unit.tabIndex = 0; unit.setAttribute('role', 'button');
        unit.addEventListener('click', () => onInspectUnit(group.typeId));
        unit.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onInspectUnit(group.typeId); } });
      }
      const visual = node('span', 'ifg-army-unit__visual');
      visual.append(createUnitPortrait(group.visualTypeId ?? group.typeId, group.label));
      const level = catalogueLevel(group.typeId);
      if (level > 1) visual.append(createRankInsignia(level, 'ifg-army-unit__rank'));
      visual.append(node('b', 'ifg-army-unit__count', `×${group.count}`));
      const details = node('span', 'ifg-army-unit__details');
      details.append(node('strong', undefined, group.label));
      if (group.typeId === convoyType) details.append(node('small', undefined,
        `Cargo: ${army.groups.filter(item => item.cargo).map(item => `${item.count} × ${item.label}`).join(', ')}`));
      const condition = node('span', 'ifg-army-unit__condition');
      condition.dataset.state = health >= 66 ? 'ok' : health >= 33 ? 'worn' : 'spent';
      const conditionFill = node('i');
      conditionFill.style.width = `${health}%`;
      condition.append(conditionFill);
      unit.append(visual, details, condition);
      bindTooltip(unit, () => ({
        title: group.label,
        description: UNIT_ROLE_NOTE[group.typeId.replace(/-l[2-8]$/, '')],
        status: `${group.count} strong · ${health}% condition`,
      }));
      unitRow.append(unit);
    }
  }
  composition.append(unitRow);

  const report = node('section', 'ifg-army-panel__report');

  const activity = node('div', 'ifg-army-panel__activity');
  {
    activity.classList.add('ifg-army-panel__activity--combat');
    const battleHeader = node('div', `ifg-battle__header${battle || bombarding ? '' : ' is-inactive'}`);
    const battleTitle = node('span');
    battleTitle.append(
      node('small', 'ifg-army-panel__eyebrow', 'Combat overview'),
      node('strong', undefined, battle
        ? battle.role === 'mixed' ? 'Contested battle' : battle.role === 'attack' ? 'Offensive' : 'Defensive line'
        : group ? 'Individual army reports' : bombarding ? 'Bombarding' : 'Not engaged'),
    );
    battleHeader.append(
      battleTitle,
      node('span', 'ifg-battle__front-count', battle
        ? `${battle.frontCount} ${battle.frontCount === 1 ? 'front' : 'fronts'}`
        : group ? '—' : bombarding ? 'Ranged fire' : 'No active front'),
    );

    const battleSides = node('div', 'ifg-battle__sides');
      const appendSide = (
        label: string, side: Pick<BattleSidePresentation, 'hp' | 'baselineHp' | 'healthPercent'> | null,
        tone: 'friendly' | 'enemy', unknownHp = '---',
    ): void => {
      const row = node('article', `ifg-battle-side ifg-battle-side--${tone}${side ? '' : ' is-inactive'}`);
      const sideHeader = node('div', 'ifg-battle-side__header');
      sideHeader.append(
        node('strong', undefined, label),
        node('b', undefined, side ? `${roundDisplayedHp(side.hp)} / ${roundDisplayedHp(side.baselineHp)} HP` : unknownHp),
      );
      const healthTrack = node('span', 'ifg-battle-side__health');
      healthTrack.setAttribute('role', 'progressbar');
      healthTrack.setAttribute('aria-label', `${label} health`);
      healthTrack.setAttribute('aria-valuemin', '0');
      healthTrack.setAttribute('aria-valuemax', '100');
      if (side) healthTrack.setAttribute('aria-valuenow', String(side.healthPercent));
      const healthFill = node('i');
      healthFill.style.width = `${side?.healthPercent ?? 0}%`;
      healthTrack.append(healthFill);
      row.append(sideHeader, healthTrack);
      battleSides.append(row);
    };
    const friendlySide = battle?.friendly ?? (army.identified === false || army.hp === undefined || army.maxHp === undefined
      ? null : {
        hp: army.hp, baselineHp: army.maxHp,
        healthPercent: Math.round(army.health * 100),
      });
    const targetHealth = bombarding ? army.artillery?.targetHealth : undefined;
    const enemySide = battle?.enemy ?? (targetHealth ? {
      hp: targetHealth.hp,
      baselineHp: targetHealth.maxHp,
      healthPercent: targetHealth.maxHp > 0 ? Math.round(100 * targetHealth.hp / targetHealth.maxHp) : 0,
    } : null);
    appendSide(army.own ? 'Your forces' : 'Selected forces', friendlySide, army.own ? 'friendly' : 'enemy');
    appendSide(army.own ? 'Enemy forces' : 'Opposing forces', enemySide, army.own ? 'enemy' : 'friendly',
      bombarding ? '??' : '---');

    activity.append(battleHeader, battleSides);
    const fronts = army.battleFronts ?? [];
    const frontageUsed = fronts.length
      ? fronts.reduce((sum, front) => sum + front.friendlyModifiers.frontageUsed, 0)
      : Math.min(COMBAT_FRONTAGE, army.unitCount);
    const frontageLimit = fronts.length ? COMBAT_FRONTAGE * fronts.length : COMBAT_FRONTAGE;
    const battleStats = node('div', 'ifg-battle__stats');
    const stat = (icon: IconName, label: string, value: string, description: string): void => {
      const item = node('span', 'ifg-battle__stat');
      item.tabIndex = 0;
      item.setAttribute('role', 'img');
      item.setAttribute('aria-label', `${label}: ${value}`);
      item.append(createIcon(icon), node('b', undefined, value));
      bindTooltip(item, () => ({ title: label, description, status: value }));
      battleStats.append(item);
    };
    const outgoing = battle?.outgoingDamagePerGameHour ?? bombardmentRate;
    const incoming = battle?.incomingDamagePerGameHour ?? (bombarding ? 0 : undefined);
    const rateText = (rate: number | undefined): string => rate === undefined
      ? '---' : `${formatDamageRate(damagePerMinute(rate, combatSpeed))}/min`;
    stat('stat-attack', 'Outgoing damage', rateText(outgoing),
      bombarding ? 'HP dealt to the targeted force per real minute.' : 'HP dealt to enemy forces per real minute during this battle.');
    stat('stat-defence', 'Incoming damage', rateText(incoming),
      bombarding ? 'Incoming damage per real minute from this bombardment.'
        : 'HP your forces are expected to lose per real minute during this battle.');
    stat('stat-speed', 'Estimated resolution', battle?.estimatedRealSeconds == null ? '---' : formatEta(battle.estimatedRealSeconds),
      'Estimated time remaining at the current combat speed.');
    stat('stat-health', 'Friendly losses', battle ? String(roundDisplayedHp(battle.friendlyCasualties)) : '---',
      'Friendly HP lost since this battle began.');
    stat('note-attacked', 'Enemy losses', battle ? String(roundDisplayedHp(battle.enemyCasualties)) : '---',
      'Enemy HP lost since this battle began.');
    stat('stat-troops', 'Frontage', group ? '---' : `${frontageUsed}/${frontageLimit}`,
      battle ? 'Troops committed across active fronts versus their frontage limit.' : 'Potential frontage if this army enters combat.');
    activity.append(battleStats);
  }
  if (!bombarding && army.artillery?.targetArmyId) {
    activity.append(node('span', undefined,
      `${army.artillery.manualTarget ? 'Selected' : 'Automatic'} ${army.domain === 'naval' && army.artillery.range <= 26 ? 'naval engagement' : 'continuous bombardment'}: ${army.artillery.targetArmyId}`));
  }
  report.append(activity);

  const body = node('div', 'ifg-army-panel__body');
  const center = node('div', 'ifg-army-panel__center');
  center.append(composition);
  body.append(summary, center, report);
  host.replaceChildren(commands, header, body);
  report.scrollTop = reportScroll;
  unitRow.scrollTop = unitScroll;
  body.scrollTop = bodyScroll;
  if (group) return;
  const nameStyle = getComputedStyle(nameLabel);
  const nameCanvas = document.createElement('canvas');
  const nameContext = nameCanvas.getContext('2d');
  if (nameContext) nameContext.font = nameStyle.font;
  const sample = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const averageGlyphWidth = nameContext ? nameContext.measureText(sample).width / sample.length : 9;
  const letterSpacing = Number.parseFloat(nameStyle.letterSpacing) || 0;
  const availableNameWidth = Math.max(1, identity.clientWidth - 8);
  const maxNameLength = Math.max(1, Math.min(24,
    Math.floor(availableNameWidth / (averageGlyphWidth + letterSpacing))));
  const fitsName = (value: string): boolean => !nameContext
    || nameContext.measureText(value).width + Math.max(0, value.length - 1) * letterSpacing <= availableNameWidth;
  let visibleName = army.name.slice(0, maxNameLength);
  while (visibleName.length > 1 && !fitsName(visibleName)) visibleName = visibleName.slice(0, -1);
  nameLabel.textContent = visibleName;
  if (army.own && onRename) {
    nameLabel.tabIndex = 0;
    nameLabel.setAttribute('role', 'button');
    nameLabel.setAttribute('aria-label', `Rename ${army.name}`);
    nameLabel.title = 'Click to rename army';
    const edit = (): void => {
      const input = node('input', 'ifg-army-panel__name-input');
      input.type = 'text';
      input.setAttribute('aria-label', 'Army name');
      input.maxLength = maxNameLength;
      const initialValue = visibleName;
      input.value = initialValue;
      input.addEventListener('input', () => {
        while (input.value.length > 1 && !fitsName(input.value)) input.value = input.value.slice(0, -1);
      });
      let cancelled = false;
      const finish = (): void => {
        const next = input.value.trim();
        input.replaceWith(nameLabel);
        if (!cancelled && next && next !== initialValue) {
          visibleName = next;
          nameLabel.textContent = next;
          onRename(next);
        }
      };
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
        if (event.key === 'Escape') { event.preventDefault(); cancelled = true; input.blur(); }
        event.stopPropagation();
      });
      input.addEventListener('blur', finish, { once: true });
      nameLabel.replaceWith(input);
      input.focus(); input.select();
    };
    nameLabel.addEventListener('click', edit);
    nameLabel.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); edit(); }
    });
  }
  startActivityClock(headerActivity, activityTime, liveFills, army.activityRemainingSeconds,
    army.activityDurationSeconds, initialActivityProgress, army.activitySampledAtEpochMs ?? Date.now());
}

/**
 * SVG marker for a movement / attack order arrow. Styling only — it encodes no
 * game rules and is not placed until a movement system supplies path points.
 */
export function createOrderArrow(kind: 'move' | 'attack'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `ifg-order-arrow ifg-order-arrow--${kind}`);
  svg.setAttribute('viewBox', '0 0 100 24');
  svg.innerHTML = `
    <defs>
      <marker id="ifg-arrowhead-${kind}" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
        <path d="M0,0 L7,3.5 L0,7 Z" />
      </marker>
    </defs>
    <line x1="4" y1="12" x2="86" y2="12" marker-end="url(#ifg-arrowhead-${kind})" />
  `;
  return svg;
}

/** Dev-only demonstration stack for screenshots / component tests. */
export const DEMO_ARMY: ArmyStackView = {
  id: 'demo-1',
  country: 'France',
  countryColor: '#3f6cae',
  name: '1re Armée',
  unitCount: 12,
  strength: 0.82,
  health: 0.67,
  selected: true,
  combat: 'idle',
  activity: 'Holding position',
  moveOrder: null,
  speed: 90,
  attack: { soft: 52, light: 31, heavy: 19 },
  defense: { soft: 44, light: 26, heavy: 14 },
  own: true,
  groups: [
    { typeId: 'infantry', label: 'Infantry', count: 8, health: 0.72 },
    { typeId: 'armored-car', label: 'Armored Car', count: 2, health: 0.61 },
    { typeId: 'artillery', label: 'Artillery', count: 2, health: 0.7 },
  ],
};
