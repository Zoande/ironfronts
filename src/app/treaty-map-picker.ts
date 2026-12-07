import type { RemoteGameSession } from '../client/remote-session';
import type { TerritorialTreatyArticle } from '../game/treaty-rules';
import type { MapMode, WorldRenderer } from '../renderer';
import type { TreatyTerritoryPicker } from '../ui/treaty-dialog';

export function createTreatyMapPicker(
  renderer: Pick<WorldRenderer, 'getCountries' | 'provinceIdAt' | 'provinceName' | 'setCoreTerritoryView' | 'startingProvinceOwner'>,
  session: Pick<RemoteGameSession, 'state' | 'fresh'>,
  mapMode: () => MapMode,
  setMapMode: (mode: MapMode) => void,
  campaignSignal: AbortSignal,
) {
  let select: ((x: number, y: number) => void) | undefined;
  let previewCore: ((provinceId: number | undefined) => void) | undefined;
  const countryName = (id: number) => renderer.getCountries().find(country => country.id === id)?.name ?? `Country ${id}`;
  const name = (article: TerritorialTreatyArticle): string => article.kind === 'countryTransfer'
    ? countryName(article.countryId) : renderer.provinceName(article.provinceId) ?? `Province ${article.provinceId}`;

  const pick: TreatyTerritoryPicker['pick'] = (kind, giver, dialogSignal) => {
    const signal = AbortSignal.any([campaignSignal, dialogSignal]);
    if (select || signal.aborted) return Promise.resolve(null);
    const previousMode = mapMode();
    const pickingCountry = kind === 'countryTransfer';
    const panel = document.createElement('aside');
    panel.className = 'ifg-treaty-map-prompt';
    panel.setAttribute('aria-label', 'Select territory for treaty');
    const copy = document.createElement('div');
    const prompt = document.createElement('strong');
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    prompt.textContent = pickingCountry
      ? `Select a country’s starting territory held by ${countryName(giver)}`
      : `Select a province held by ${countryName(giver)}`;
    status.textContent = pickingCountry ? 'Starting borders are shown on the political map.' : 'Click the province on the map.';
    copy.append(prompt, status);
    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'ifg-treaty-button';
    cancelButton.textContent = 'Cancel';
    panel.append(copy, cancelButton);

    document.body.classList.add('ifg-treaty-map-picking');
    document.body.append(panel);
    if (pickingCountry) {
      setMapMode('political');
      renderer.setCoreTerritoryView(true);
    }
    cancelButton.focus({ preventScroll: true });

    return new Promise<TerritorialTreatyArticle | null>(resolve => {
      const events = new AbortController();
      const finish = (article: TerritorialTreatyArticle | null): void => {
        events.abort();
        select = undefined;
        previewCore = undefined;
        panel.remove();
        document.body.classList.remove('ifg-treaty-map-picking');
        if (pickingCountry) {
          renderer.setCoreTerritoryView(false);
          setMapMode(previousMode);
        }
        resolve(article);
      };
      if (pickingCountry) previewCore = (provinceId) => {
        const core = provinceId === undefined ? 0 : renderer.startingProvinceOwner(provinceId);
        status.textContent = core ? `${countryName(core)}’s starting territory` : 'Starting borders are shown on the political map.';
      };
      select = (x, y) => {
        if (!session.fresh) {
          status.textContent = 'Waiting for an update from the game server.';
          return;
        }
        const provinceId = renderer.provinceIdAt(x, y);
        if (!pickingCountry) {
          if (provinceId >= 0 && session.state.provinceOwners[provinceId] === giver) {
            finish({ kind: 'provinceTransfer', provinceId });
          } else status.textContent = `Choose a province held by ${countryName(giver)}.`;
          return;
        }
        const countryId = provinceId < 0 ? 0 : renderer.startingProvinceOwner(provinceId);
        if (!countryId) {
          status.textContent = 'Choose a country inside its starting borders.';
          return;
        }
        const provinceIds = Object.keys(session.state.provinceOwners).map(Number)
          .filter(id => session.state.provinceOwners[id] === giver && renderer.startingProvinceOwner(id) === countryId);
        if (provinceIds.length) finish({ kind: 'countryTransfer', countryId, provinceIds });
        else status.textContent = `${countryName(giver)} holds none of ${countryName(countryId)}’s starting provinces.`;
      };
      const cancel = (): void => finish(null);
      cancelButton.addEventListener('click', cancel, { signal: events.signal });
      signal.addEventListener('abort', cancel, { once: true, signal: events.signal });
      window.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        cancel();
      }, { capture: true, signal: events.signal });
    });
  };

  return {
    pick, name,
    hover(provinceId: number | undefined): boolean {
      if (!previewCore) return false;
      previewCore(provinceId);
      return true;
    },
    mapClick(x: number, y: number): boolean {
      if (!select) return false;
      select(x, y);
      return true;
    },
  };
}
