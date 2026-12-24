import { defineConfig } from '@playwright/test';

export default defineConfig({ testDir: 'tests', reporter: 'line', outputDir: '.healguard/test-results' });
