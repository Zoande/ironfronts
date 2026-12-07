import type { CommanderProfile } from '@ironfronts/protocol';
import { el } from './shell/dom';
import './styles/commander-progress.css';

const integers = new Intl.NumberFormat();

export function createCommanderProgress() {
  const element = el('div', 'ifg-commander-progress');
  const level = el('strong', 'ifg-commander-progress__level');
  const track = el('progress', 'ifg-commander-progress__track');
  const amount = el('span', 'ifg-commander-progress__amount');
  track.setAttribute('aria-label', 'Commander XP to next level');
  element.append(level, track, amount);

  function render(profile: CommanderProfile | null): void {
    level.textContent = profile ? `Level ${integers.format(profile.level)}` : 'Level —';
    track.hidden = !profile;
    amount.textContent = profile
      ? `${integers.format(profile.xpIntoLevel)} / ${integers.format(profile.xpForNextLevel)} XP`
      : 'XP unavailable';
    if (profile) {
      track.max = profile.xpForNextLevel;
      track.value = profile.xpIntoLevel;
      track.setAttribute('aria-valuetext', `${amount.textContent} toward level ${integers.format(profile.level + 1)}`);
    }
  }
  return { element, render };
}
