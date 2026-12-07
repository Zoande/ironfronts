import { chromium } from 'playwright-core';

export async function launchCheckPage(viewport = { width: 1600, height: 1000 }) {
  // CI Linux uses the Playwright-managed Chromium; Windows dev machines
  // retain the default locally installed Chrome unless overridden.
  const executablePath = process.env.IRONFRONTS_BROWSER
    ?? (process.platform === 'win32'
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : chromium.executablePath());
  const headless = process.env.IRONFRONTS_HEADLESS
    ? process.env.IRONFRONTS_HEADLESS !== 'false'
    : process.platform !== 'win32';
  const browser = await chromium.launch({
    executablePath,
    headless,
    args: headless ? [
      '--enable-unsafe-webgpu',
      '--enable-unsafe-swiftshader',
      '--enable-features=Vulkan',
      '--use-angle=swiftshader',
      ...(process.env.IRONFRONTS_VULKAN_SURFACE === 'true' ? [] : ['--disable-vulkan-surface']),
    ] : ['--enable-unsafe-webgpu'],
  });
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`page: ${error.message}`));
  return { browser, page, errors, headless };
}
