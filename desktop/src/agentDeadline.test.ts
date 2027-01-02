import { afterEach, expect, it, vi } from 'vitest';
import { agentDeadline } from './agentDeadline';

afterEach(() => { vi.useRealTimers(); });

it('allows a long active lesson and times out only after ten idle minutes', () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const timer = agentDeadline(controller, 'answer');
  for (let i = 0; i < 12; i++) {
    vi.advanceTimersByTime(120_000);
    timer.progress();
  }
  vi.advanceTimersByTime(599_999);
  expect(controller.signal.aborted).toBe(false);
  vi.advanceTimersByTime(1);
  expect(controller.signal.reason.message).toContain('连续 10 分钟');
  timer.close();
});

it('pauses only the foreground watchdog until the subscription model returns', async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const deadline = agentDeadline(controller, 'answer');
  await deadline.subscription(async () => {
    vi.advanceTimersByTime(3600000);
    deadline.progress();
    vi.advanceTimersByTime(3600000);
    expect(controller.signal.aborted).toBe(false);
  });
  vi.advanceTimersByTime(600000);
  expect(controller.signal.aborted).toBe(true);
  deadline.close();
});

it.each([['title', 30000], ['memory', 120000]] as const)('keeps a fixed budget for %s', (task, duration) => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const timer = agentDeadline(controller, task);
  vi.advanceTimersByTime(duration - 1);
  timer.progress();
  expect(controller.signal.aborted).toBe(false);
  vi.advanceTimersByTime(1);
  expect(controller.signal.aborted).toBe(true);
  timer.close();
});

it('releases the timer on completion and preserves explicit cancellation', () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const timer = agentDeadline(controller, 'answer');
  controller.abort('cancelled');
  timer.progress();
  timer.close();
  expect(vi.getTimerCount()).toBe(0);
  expect(controller.signal.reason).toBe('cancelled');
});
