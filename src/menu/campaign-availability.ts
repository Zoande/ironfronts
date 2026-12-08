import type { GameLobby } from '@ironfronts/protocol';

export const CAMPAIGN_CHOICES = [
  { gameId: 'world-at-war-2', name: 'World at War', buttonId: 'ifm-choose-world' },
  { gameId: 'europe-at-war-1', name: 'Europe at War', buttonId: 'ifm-choose-europe' },
] as const;

export interface CampaignAvailability {
  lobbies: readonly GameLobby[];
  loading: readonly string[];
  unavailable: readonly string[];
}

/** Each campaign becomes usable as soon as its own request finishes. A failed
 * or stalled server never prevents the other theater from opening. */
export function createCampaignLobbyLoader(
  load: (gameId: string, signal: AbortSignal) => Promise<GameLobby>,
  onChange: (availability: CampaignAvailability) => void,
  timeoutMs = 10_000,
): { snapshot(): CampaignAvailability; retryUnavailable(): Promise<void> } {
  const lobbies = new Map<string, GameLobby>();
  const unavailable = new Set<string>();
  const inFlight = new Set<string>();

  const snapshot = (): CampaignAvailability => ({
    lobbies: CAMPAIGN_CHOICES.flatMap(({ gameId }) => lobbies.has(gameId) ? [lobbies.get(gameId)!] : []),
    loading: CAMPAIGN_CHOICES.filter(({ gameId }) => !lobbies.has(gameId) && !unavailable.has(gameId)).map(({ gameId }) => gameId),
    unavailable: CAMPAIGN_CHOICES.filter(({ gameId }) => unavailable.has(gameId)).map(({ gameId }) => gameId),
  });

  async function loadOne(gameId: string): Promise<void> {
    inFlight.add(gameId);
    unavailable.delete(gameId);
    onChange(snapshot());
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const lobby = await Promise.race([
        load(gameId, controller.signal),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error('Campaign request timed out.'));
          }, timeoutMs);
        }),
      ]);
      if (lobby.gameId !== gameId) throw new Error('Campaign response does not match the selected theater.');
      lobbies.set(gameId, lobby);
    } catch {
      unavailable.add(gameId);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      inFlight.delete(gameId);
      onChange(snapshot());
    }
  }

  return {
    snapshot,
    async retryUnavailable() {
      await Promise.all(CAMPAIGN_CHOICES
        .filter(({ gameId }) => !lobbies.has(gameId) && !inFlight.has(gameId))
        .map(({ gameId }) => loadOne(gameId)));
    },
  };
}
