import { test as base, expect } from '@playwright/test';
import { healguardFixtures } from 'healguard';

const test = base.extend(healguardFixtures());

test('save profile', async ({ page, healguard }) => {
  await page.goto('https://example.test/settings/profile');
  const save = await healguard.resolve('profile.save', [
    page.locator('#save-btn'),
    page.locator('[data-testid="save-profile"]'),
    page.locator('form .btn-primary'),
  ]);
  await save.click();
  await expect(page.getByText('Saved')).toBeVisible();
});
