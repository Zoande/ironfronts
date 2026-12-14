import type { PerformanceMonitor } from './performance-monitor';

export interface WorldFrame {
  encoder: GPUCommandEncoder;
  pass: GPURenderPassEncoder;
  timestampQuerySet?: GPUQuerySet;
}

export function beginWorldFrame(
  device: GPUDevice,
  context: GPUCanvasContext,
  depthTexture: GPUTexture,
  clearColor: [number, number, number],
  timestampQuerySet?: GPUQuerySet,
  beforeWorld?: (encoder: GPUCommandEncoder) => void,
  destination?: GPUTextureView,
): WorldFrame {
  const encoder = device.createCommandEncoder({ label: 'world frame' });
  beforeWorld?.(encoder);
  const passDescriptor: GPURenderPassDescriptor = {
    label: 'world render pass',
    colorAttachments: [{
      view: destination ?? context.getCurrentTexture().createView(),
      clearValue: { r: clearColor[0], g: clearColor[1], b: clearColor[2], a: 1 },
      loadOp: 'clear',
      storeOp: 'store',
    }],
    depthStencilAttachment: {
      view: depthTexture.createView(),
      depthClearValue: 1,
      depthLoadOp: 'clear',
      depthStoreOp: 'store',
    },
  };
  if (timestampQuerySet) {
    passDescriptor.timestampWrites = {
      querySet: timestampQuerySet,
      beginningOfPassWriteIndex: 0,
      endOfPassWriteIndex: destination ? undefined : 1,
    };
  }
  return { encoder, pass: encoder.beginRenderPass(passDescriptor), timestampQuerySet };
}

export function submitWorldFrame(
  device: GPUDevice,
  frame: WorldFrame,
  timestampQuerySet?: GPUQuerySet,
  resolveBuffer?: GPUBuffer,
  readBuffer?: GPUBuffer,
): void {
  frame.pass.end();
  if (timestampQuerySet && resolveBuffer && readBuffer) {
    frame.encoder.resolveQuerySet(timestampQuerySet, 0, 2, resolveBuffer, 0);
    frame.encoder.copyBufferToBuffer(resolveBuffer, 0, readBuffer, 0, 16);
  }
  device.queue.submit([frame.encoder.finish()]);
}

/** Owns command submission and optional timestamp readback for a GPU device. */
export class FrameSubmission {
  private readonly querySet?: GPUQuerySet;
  private readonly resolveBuffer?: GPUBuffer;
  private readonly readBuffer?: GPUBuffer;
  private readPending = false;
  private pending = 0;

  // A slow driver can accept commands faster than it presents them. Keep
  // one frame rendering and at most one waiting. Never block camera input
  // on a promise, and never submit a backlog of obsolete camera positions.
  get saturated(): boolean { return this.pending >= 2; }

  private readonly retired = () => { this.pending--; };
  private countdown = 0;
  private epoch = 0;
  private disposed = false;

  constructor(
    private readonly device: GPUDevice,
    timingSupported: boolean,
    private readonly monitor: PerformanceMonitor,
  ) {
    if (!timingSupported) return;
    this.querySet = device.createQuerySet({ type: 'timestamp', count: 2 });
    this.resolveBuffer = device.createBuffer({
      label: 'GPU frame timestamp resolve', size: 16,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    this.readBuffer = device.createBuffer({
      label: 'GPU frame timestamp readback', size: 16,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
  }

  begin(context: GPUCanvasContext, depth: GPUTexture, color: [number, number, number],
    beforeWorld?: (encoder: GPUCommandEncoder) => void, destination?: GPUTextureView): WorldFrame {
    const querySet = this.querySet && !this.readPending && this.countdown++ % 4 === 0 ? this.querySet : undefined;
    return beginWorldFrame(this.device, context, depth, color, querySet, beforeWorld, destination);
  }

  submit(frame: WorldFrame): void {
    submitWorldFrame(this.device, frame, frame.timestampQuerySet, this.resolveBuffer, this.readBuffer);
    this.pending++;
    // A lost device also settles these fences. Its replacement owns a
    // separate FrameSubmission, so late retirements cannot debit it.
    void this.device.queue.onSubmittedWorkDone().then(this.retired, this.retired);
    if (frame.timestampQuerySet) void this.readTiming();
  }

  resetSamples(): void { this.epoch += 1; }

  dispose(): void {
    this.disposed = true;
    this.resetSamples();
    this.querySet?.destroy();
    this.resolveBuffer?.destroy();
    this.readBuffer?.destroy();
  }

  private async readTiming(): Promise<void> {
    const buffer = this.readBuffer;
    if (!buffer || this.readPending) return;
    this.readPending = true;
    const epoch = this.epoch;
    try {
      await buffer.mapAsync(GPUMapMode.READ);
      if (epoch === this.epoch) {
        const timestamps = new BigUint64Array(buffer.getMappedRange());
        this.monitor.recordGpu(Number(timestamps[1] - timestamps[0]) / 1_000_000);
      }
    } catch (error) {
      if (!this.disposed && epoch === this.epoch) console.warn('GPU timestamp readback failed', error);
    } finally {
      if (buffer.mapState === 'mapped') buffer.unmap();
      this.readPending = false;
    }
  }
}
