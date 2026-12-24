import { readFileSync } from 'fs';
import { join } from 'path';
import { test as base } from '@playwright/test';
import { healguardFixtures } from 'healguard';

export { expect } from '@playwright/test';

/** Opens the demo app. APP_VERSION picks the release: v1 (default) or v2. */
export const test = base.extend(healguardFixtures()).extend({
  page: async ({ page }, use) => {
    await page.setContent(readFileSync(join(__dirname, 'app', `${process.env.APP_VERSION ?? 'v1'}.html`), 'utf8'));
    await use(page);
  },
});
