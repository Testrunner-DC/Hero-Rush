export async function openSettings(page, touch = false) {
  const gear = page.locator("[data-settings-toggle]");
  if (await gear.getAttribute("aria-expanded") !== "true") {
    if (touch) await gear.tap();
    else await gear.click();
  }
  await page.locator(".hra-quick-panel").waitFor();
}

export async function quickSetting(page, selector, touch = false) {
  await openSettings(page, touch);
  const button = page.locator(".hra-quick-panel").locator(selector);
  if (touch) await button.tap();
  else await button.click();
  await page.keyboard.press("Escape");
}
