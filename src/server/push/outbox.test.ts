import { expect, it } from 'vitest';
import { transition } from './outbox';
it('bounds exponential retries, honors Retry-After and never schedules past expiry', () => {
  expect(transition({ outcome: 'retry' }, 1, 120000, 0).availableAt).toEqual(new Date(10000));
  expect(transition({ outcome: 'retry' }, 2, 120000, 0).availableAt).toEqual(new Date(20000));
  expect(transition({ outcome: 'retry', retryMs: 50000 }, 2, 120000, 0).availableAt).toEqual(new Date(50000));
  expect(transition({ outcome: 'retry' }, 4, 120000, 0).state).toBe('failed');
  expect(transition({ outcome: 'retry' }, 1, 8000, 0).state).toBe('expired');
});
