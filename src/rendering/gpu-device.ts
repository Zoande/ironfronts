const GPU_START_TIMEOUT_MS = 4_000;

/** The browser can expose navigator.gpu without a usable adapter or device.
 * An explicit high-performance hint may wake a laptop's discrete GPU, so the
 * default leaves selection to the OS/browser. Power-saving graphics presets
 * can opt into a low-power adapter, with automatic fallback if unavailable. */
export async function requestWebGpuDevice(gpu: GPU, preference?: GPUPowerPreference): Promise<GPUDevice> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(new Error('WebGPU device initialization timed out'));
    }, GPU_START_TIMEOUT_MS);
  });
  const request = async (): Promise<GPUDevice> => {
    const adapter = (await (preference ? gpu.requestAdapter({ powerPreference: preference }) : gpu.requestAdapter()))
      ?? (timedOut || !preference ? null : await gpu.requestAdapter())
      ?? (timedOut ? null : await gpu.requestAdapter({ forceFallbackAdapter: true }));
    if (!adapter || timedOut) throw new Error('No compatible WebGPU adapter was found');
    const device = await (adapter.features.has('timestamp-query')
      ? adapter.requestDevice({ requiredFeatures: ['timestamp-query'] }).catch((error: unknown) => {
        if (timedOut) throw error;
        return adapter.requestDevice();
      })
      : adapter.requestDevice());
    if (timedOut) device.destroy();
    return device;
  };
  try {
    return await Promise.race([request(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
