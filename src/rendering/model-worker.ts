import { designNumber } from '../../unit-art/collection/catalog';
import { fetchCampaignModel, type ActorSource } from './land-model';

export type ModelRequest = { index: number; cancel?: boolean };
export type ModelResult = { index: number; source?: ActorSource; error?: string };

const pending = new Map<number,AbortController>();

/** Inflate, decode and bake actions away from the render thread. All
 * attribute arrays point inside one binary buffer, transferred once. */
self.onmessage = async (event: MessageEvent<ModelRequest>) => {
  const { index, cancel } = event.data;
  pending.get(index)?.abort();
  if (cancel) return;
  const controller = new AbortController();
  pending.set(index,controller);
  try {
    const design = designNumber(index);
    if (!design) throw Error('Unknown campaign design '+index);
    const source = await fetchCampaignModel(design,controller.signal);
    if (controller.signal.aborted) return;
    const result: ModelResult = { index, source };
    const transfer = [source.lods[0].pos.buffer, source.palettes.matrices.buffer, source.palettes.metadata.buffer];
    self.postMessage(result,{ transfer: transfer as ArrayBuffer[] });
  } catch (error) {
    if (!controller.signal.aborted) self.postMessage({ index, error: String(error) });
  } finally {
    if (pending.get(index)===controller) pending.delete(index);
  }
};
