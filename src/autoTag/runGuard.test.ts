import { describe, expect, it } from 'vitest';
import { RunGuard } from './runGuard';

describe('runGuard', () => {
  it('orders same-turn claims by floor, independently per chat', async () => {
    const runs = new RunGuard();
    const later = runs.claim('story', 4);
    const pending = later.ready();
    const earlier = runs.claim('story', 3);
    const other = runs.claim('elsewhere', 4);
    expect(await earlier.ready()).toBe(true);
    expect(await other.ready()).toBe(true);
    expect(later.owns()).toBe(true);
    earlier.finish();
    expect(await pending).toBe(true);
    later.finish();
    other.finish();
  });
  it('does not wait for obsolete transport and never revives old owners', async () => {
    const runs = new RunGuard();
    const cancelled = runs.claim('a', 1);
    await cancelled.ready();
    const queued = runs.claim('a', 2);
    const ready = queued.ready();
    await Promise.resolve();
    const winner = runs.claim('a', 1);
    expect(await winner.ready()).toBe(true);
    winner.finish();
    expect(await ready).toBe(true);
    expect(cancelled.owns()).toBe(false);
    cancelled.finish();
    expect(queued.owns()).toBe(true);
    queued.finish();
  });
  it('cannot pass an outstanding host save even if another request supersedes it', async () => {
    const guard = new RunGuard();
    const old = guard.claim('a', 2);
    await old.ready();
    old.saving();
    const next = guard.claim('a', 2);
    let started = false;
    const ready = next.ready().then(value => { started = value; });
    await Promise.resolve();
    await Promise.resolve();
    expect(old.owns()).toBe(false);
    expect(started).toBe(false);
    old.finish();
    await ready;
    expect(started).toBe(true);
    next.finish();
  });
  it('cancels a swipe suffix immediately including a job still waiting for the prefix', async () => {
    const guard = new RunGuard();
    const first = guard.claim('a', 1);
    await first.ready();
    const later = guard.claim('a', 3);
    const ready = later.ready();
    await Promise.resolve();
    guard.cancel('a', 2);
    expect(await ready).toBe(false);
    expect(first.owns()).toBe(true);
    first.finish();
    later.finish();
  });
});
