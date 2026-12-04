import { test } from '@playwright/test';
import { collectErrors, expect, hook, openApp } from './helpers';

test('GPU and CPU compositors match pixel for pixel for every blend mode', async ({ page }) => {
  const errors = collectErrors(page);
  await openApp(page);
  const result = await hook(page, (h) => h.compareCompositors());
  expect(result.all).toBeUndefined();
  expect(Object.keys(result)).toHaveLength(19);
  for (const [mode, diff] of Object.entries(result)) expect(diff, mode).toBe(0);
  expect(errors).toEqual([]);
});
