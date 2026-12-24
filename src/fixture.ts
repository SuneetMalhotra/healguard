import type { Fixtures } from '@playwright/test';
import { HealGuard, GuardOptions } from './guard';

/**
 * Playwright Test fixture. Usage:
 *
 *   import { test as base } from '@playwright/test';
 *   import { healguardFixtures } from 'healguard';
 *   export const test = base.extend(healguardFixtures());
 *
 *   test('save settings', async ({ page, healguard }) => {
 *     const save = await healguard.resolve('settings.save', [
 *       page.locator('#save-btn'),                      // original selector
 *       page.locator('[data-testid="save"]'),           // fallback / healer output
 *     ]);
 *     await save.click();
 *   });
 *
 * One HealGuard is shared per worker; the baseline and report are written
 * when the worker finishes.
 */
export function healguardFixtures(opts: GuardOptions = {}): Fixtures<{}, { healguard: HealGuard }> {
  return {
    healguard: [
      async ({}, use) => {
        const workerIndex = process.env.TEST_WORKER_INDEX ?? '0';
        const g = new HealGuard({
          ...opts,
          reportFile: opts.reportFile ?? `.healguard/report.worker-${workerIndex}.json`,
        });
        await use(g);
        g.flush();
      },
      { scope: 'worker' },
    ],
  };
}
