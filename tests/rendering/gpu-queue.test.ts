import { describe, expect, it, vi } from 'vitest';
import { FrameSubmission, type WorldFrame } from '../../src/rendering/renderer-frame';
import type { PerformanceMonitor } from '../../src/rendering/performance-monitor';

function workload() {
  const submitted: Array<{ finish: () => void; lose: () => void }> = [];
  const queue = {
    submit: vi.fn(),
    onSubmittedWorkDone: () => new Promise<void>((finish, lose) => submitted.push({ finish, lose })),
  };
  const submission = new FrameSubmission({ queue } as unknown as GPUDevice, false, {} as PerformanceMonitor);
  const draw = () => submission.submit({
    encoder: { finish: vi.fn() }, pass: { end: vi.fn() },
  } as unknown as WorldFrame);
  return { submission, submitted, draw };
}

describe('WebGPU frame queue', () => {
  it('lets CPU and GPU overlap but limits queue latency to one waiting picture', async () => {
    const { submission, submitted, draw } = workload();
    draw();
    expect(submission.saturated).toBe(false);
    draw();
    expect(submission.saturated).toBe(true);
    submission.resetSamples();
    expect(submission.saturated).toBe(true);
    submitted[0].finish();
    await Promise.resolve();
    expect(submission.saturated).toBe(false);
    draw();
    expect(submission.saturated).toBe(true);
    submitted[1].finish();
    submitted[2].finish();
    await Promise.resolve();
    expect(submission.saturated).toBe(false);
  });

  it('retires failed fences on their own device after a renderer change', async () => {
    const old = workload(), current = workload();
    old.draw();
    old.draw();
    old.submission.dispose();
    current.draw();
    current.draw();
    old.submitted[0].lose();
    old.submitted[1].finish();
    await Promise.resolve();
    expect(old.submission.saturated).toBe(false);
    expect(current.submission.saturated).toBe(true);
    current.submitted[0].lose();
    current.submitted[1].lose();
    await Promise.resolve();
    expect(current.submission.saturated).toBe(false);
  });
});
