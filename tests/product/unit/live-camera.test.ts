import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLiveCamera, onAnyCameraFrame } from '@/shared/liveCamera';

describe('live camera ownership', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('paints every move but settles once motion rests', () => {
    const camera = createLiveCamera({ x: 0, y: 0, zoom: 1 }, 100);
    const frames: number[] = [];
    let settledCount = 0;
    camera.onFrame((next) => frames.push(next.zoom));
    camera.subscribeSettled(() => { settledCount += 1; });

    for (let step = 1; step <= 20; step += 1) camera.move({ x: step, y: 0, zoom: 1 + step / 10 });

    expect(frames).toHaveLength(20);
    expect(camera.read().zoom).toBeCloseTo(3);
    expect(camera.readSettled().zoom).toBe(1);
    expect(camera.isMoving()).toBe(true);
    expect(settledCount).toBe(0);

    vi.advanceTimersByTime(99);
    expect(settledCount).toBe(0);
    vi.advanceTimersByTime(1);
    expect(settledCount).toBe(1);
    expect(camera.readSettled()).toEqual(camera.read());
    expect(camera.isMoving()).toBe(false);
  });

  it('settles at once when a move asks for it, and ignores moves that change nothing', () => {
    const camera = createLiveCamera({ x: 0, y: 0, zoom: 1 }, 100);
    const frames = vi.fn();
    const settled = vi.fn();
    camera.onFrame(frames);
    camera.subscribeSettled(settled);

    camera.move({ x: 0, y: 0, zoom: 1 });
    expect(frames).not.toHaveBeenCalled();
    expect(settled).not.toHaveBeenCalled();

    camera.move({ x: 4, y: 2, zoom: 2 }, { settle: true });
    expect(settled).toHaveBeenCalledTimes(1);
    expect(camera.readSettled()).toEqual({ x: 4, y: 2, zoom: 2 });
    vi.advanceTimersByTime(500);
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('tells screen-space followers about every camera frame', () => {
    const camera = createLiveCamera({ x: 0, y: 0, zoom: 1 }, 100);
    const follower = vi.fn();
    const stop = onAnyCameraFrame(follower);
    camera.move({ x: 1, y: 0, zoom: 1 });
    camera.move({ x: 2, y: 0, zoom: 1 });
    stop();
    camera.move({ x: 3, y: 0, zoom: 1 });
    expect(follower).toHaveBeenCalledTimes(2);
  });
});
