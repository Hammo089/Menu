import { test, expect } from '@playwright/test';
test('Halloween and Christmas previews display their own festive props', async ({ page }) => {
  await page.goto('/admin');
  await page.getByRole('button', { name: 'الشكل والهوية', exact: true }).click();
  await page.getByRole('button', { name: 'معاينة الهالوين', exact: true }).click();
  await expect(page.locator('.holiday-effect')).toHaveAttribute('data-holiday', 'halloween');
  await expect(page.locator('.halloween-pumpkin')).toHaveCount(2);
  await expect(page.locator('.halloween-bat-flight')).toHaveCount(3);
  await page.getByRole('button', { name: 'إغلاق', exact: true }).click();
  await page.getByRole('button', { name: 'معاينة عيد الميلاد', exact: true }).first().click();
  await expect(page.locator('.christmas-santa')).toBeVisible();
  await expect(page.locator('.christmas-tree')).toBeVisible();
});
test('weather preview responds to a cold Grenoble forecast and a hot forecast', async ({
  page,
}) => {
  let hot = false;
  await page.route('**/api/weather', (r) =>
    r.fulfill({
      json: {
        temperature: hot ? 29 : 7,
        symbol: hot ? 'clearsky_day' : 'rain',
        forecastAt: new Date().toISOString(),
        fetchedAt: new Date().toISOString(),
        source: 'MET Norway',
      },
    }),
  );
  await page.goto('/admin');
  await page.getByRole('button', { name: 'الشكل والهوية', exact: true }).click();
  await page.getByLabel('الموسم', { exact: true }).selectOption('weather');
  await expect(page.locator('.season-preview .season-effect')).toHaveClass(/winter/);
  await expect(page.locator('.season-preview .winter-coffee')).toBeVisible();
  hot = true;
  await page.getByLabel('الموسم', { exact: true }).selectOption('none');
  await page.getByLabel('الموسم', { exact: true }).selectOption('weather');
  await expect(page.locator('.season-preview .season-effect')).toHaveClass(/summer/);
  await expect(page.locator('.season-preview .summer-parasol')).toHaveCount(3);
  await expect(page.locator('.season-preview .summer-ice')).toBeVisible();
});
test('holiday controls preview a celebration and save calendar choices in the draft', async ({
  page,
}) => {
  await page.goto('/admin');
  await page.getByRole('button', { name: 'الشكل والهوية', exact: true }).click();
  await page.getByRole('button', { name: 'معاينة رمضان', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('.holiday-effect')).toHaveAttribute('data-holiday', 'ramadan');
  await page.getByRole('button', { name: 'إغلاق', exact: true }).click();
  await page.getByLabel('وضع الأعياد').selectOption('christmas');
  await page.getByLabel('حجم زينة الأعياد').fill('80');
  await page.getByLabel('حجم بابا نويل').fill('45');
  await page.getByLabel('التقويم المسيحي').selectOption('both');
  await page.getByLabel('تصحيح التواريخ الهجرية').selectOption('1');
  await expect(page.getByText('تعديلات غير منشورة', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'نشر التعديلات', exact: true })).toBeDisabled();
});
test('customer menu contains all original products, supports search, and fits a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.product-card')).toHaveCount(52);
  await page.getByRole('textbox', { name: 'Rechercher un produit' }).fill('Syrian');
  await expect(page.locator('.product-card')).toHaveCount(2);
  await expect(page.locator('.product-card').first()).toContainText('4,00');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.locator('.product-card').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('TV keeps original artwork and persists device orientation and rotation', async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 1920 });
  await page.goto('/tv');
  const stage = page.locator('.tv-stage');
  await expect(stage).toHaveAttribute('data-orientation', 'portrait');
  await expect(page.locator('svg [data-product][data-field="name"]')).toHaveCount(52);
  await expect(page.locator('svg [data-product="hot-1"][data-field="price"]')).toContainText(
    '1.80€',
  );
  await page
    .getByRole('button', { name: 'إعدادات الشاشة / Réglages de l’écran', exact: true })
    .click();
  await page.getByLabel('اتجاه الشاشة / Orientation').selectOption('landscape');
  await page.getByLabel('تدوير / Rotation').selectOption('90');
  await expect(stage).toHaveAttribute('data-orientation', 'landscape');
  await expect(stage).toHaveAttribute('data-rotation', '90');
  await page.reload();
  await expect(stage).toHaveAttribute('data-orientation', 'landscape');
  await expect(stage).toHaveAttribute('data-rotation', '90');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth),
  ).toBe(true);
});
test('admin preview edits drafts, switches languages, and previews center advertisements', async ({
  page,
}) => {
  await page.goto('/admin');
  await expect(
    page.getByText('معاينة فقط — اربط Supabase لتفعيل الحفظ وتسجيل الدخول.'),
  ).toBeVisible();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'المنتجات والأسعار', exact: true })
    .click();
  await page
    .locator('.admin-product-row')
    .first()
    .getByRole('button', { name: 'تعديل', exact: true })
    .click();
  await page.getByLabel('السعر باليورو').fill('2.20');
  await page.getByRole('button', { name: 'حفظ في المسودة', exact: true }).click();
  await expect(page.locator('.admin-product-row').first()).toContainText('2,20');
  await expect(page.getByRole('button', { name: 'نشر التعديلات', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'الإعلانات', exact: true }).click();
  await page.getByRole('button', { name: 'جرّب الإعلان', exact: true }).click();
  await expect(page.locator('.promotion-card')).toBeVisible();
  await page.getByRole('button', { name: 'Fermer / إغلاق' }).click();
  await page.getByRole('button', { name: 'FR', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Produits & prix', exact: true })).toBeVisible();
});
test('TV reflows added and hidden products without dropping the price or breaking SVG', async ({
  page,
}) => {
  await page.goto('/tv');
  const result = await page.evaluate(async () => {
    const { renderTvSvg } = await import('/src/TVMenu.tsx');
    const { initialMenu } = await import('/src/lib.ts');
    const next = structuredClone(initialMenu);
    next.products[0].available = false;
    next.products.push({
      id: 'new-coffee',
      categoryId: 'hot',
      name: 'Nouveau café',
      priceCents: 450,
      image: '/images/coffee.jpg',
      available: true,
      order: 99,
    });
    const output = renderTvSvg(next);
    return {
      output,
      invalid: new DOMParser()
        .parseFromString(output, 'image/svg+xml')
        .querySelectorAll('parsererror').length,
    };
  });
  expect(result.invalid).toBe(0);
  expect(result.output).toContain('Nouveau café');
  expect(result.output).toContain('4.50€');
  expect(result.output).not.toContain('>Espresso<');
});
test('advertisement starts after its interval, disappears after five seconds, and rotates products', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/tv');
  await page.waitForSelector('.tv-stage');
  await page.evaluate(async () => {
    const { mountAdFixture } = await import('/tests/browser/ads-fixture.tsx');
    mountAdFixture();
  });
  await page.waitForTimeout(100);
  await page.clock.fastForward(59000);
  await expect(page.locator('#ad-timing-fixture .promotion-card')).toHaveCount(0);
  await page.clock.fastForward(1000);
  await expect(page.locator('#ad-timing-fixture .promotion-card h2')).toHaveText('Espresso');
  await page.clock.fastForward(5000);
  await expect(page.locator('#ad-timing-fixture .promotion-card')).toHaveCount(0);
  await page.clock.fastForward(55000);
  await expect(page.locator('#ad-timing-fixture .promotion-card h2')).toHaveText('Ristretto');
});

test('TV loyalty QR opens public registration and atmosphere stays behind every menu label', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1080, height: 1920 });
  await page.goto('/tv');
  const qr = page.getByRole('img', { name: 'QR d’inscription à la carte de fidélité Blanco' });
  await expect(qr).toBeVisible();
  await expect(page.locator('.tv-loyalty')).toHaveAttribute(
    'href',
    'http://127.0.0.1:5173/fidelite',
  );
  const decoded = await qr.evaluate(async (image: HTMLImageElement) => {
    const { BrowserQRCodeReader } = await import(
      /* @vite-ignore */ '/node_modules/.vite/deps/@zxing_browser.js'
    );
    return (await new BrowserQRCodeReader().decodeFromImageElement(image)).getText();
  });
  expect(decoded).toBe('http://127.0.0.1:5173/fidelite');
  for (const orientation of ['portrait', 'landscape']) {
    if (orientation === 'landscape') {
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page
        .getByRole('button', { name: 'إعدادات الشاشة / Réglages de l’écran', exact: true })
        .click();
      await page.getByLabel('اتجاه الشاشة / Orientation').selectOption('landscape');
      await page.getByRole('button', { name: 'تم / Terminé' }).click();
    }
    expect(
      await page.evaluate(() => {
        const text = document.querySelector('.tv-text-layer')!;
        const effects = document.querySelector('.tv-atmosphere')!;
        const footer = document.querySelector('.tv-loyalty')!.getBoundingClientRect();
        const labels = [...text.querySelectorAll('text')].map((node) =>
          node.getBoundingClientRect(),
        );
        return (
          Number(getComputedStyle(text).zIndex) > Number(getComputedStyle(effects).zIndex) &&
          labels.every((rect) => rect.bottom < footer.top) &&
          document.querySelectorAll('.tv-artwork:not(.tv-text-layer) text').length === 0
        );
      }),
    ).toBe(true);
    await page.screenshot({ path: `/tmp/blanco-tv-loyalty-${orientation}.png` });
  }
});
test('Christmas props scale with the portrait stage and every menu graphic stays above decorations', async ({
  page,
}) => {
  await page.setViewportSize({ width: 3840, height: 2160 });
  await page.goto('/tv?managed=1&orientation=portrait&rotation=90');
  await expect(page.locator('.tv-atmosphere')).toBeAttached();
  await page.evaluate(async () => {
    const { mountHolidayFixture } = await import('/tests/browser/holiday-fixture.tsx');
    (window as any).__setDecor = mountHolidayFixture(document.querySelector('.tv-atmosphere')!);
  });
  await expect(page.locator('.christmas-santa')).toBeVisible();
  const small = await page
    .locator('.christmas-santa')
    .evaluate((el) => parseFloat(getComputedStyle(el).width));
  const stage = await page
    .locator('.tv-stage')
    .evaluate((el) => parseFloat(getComputedStyle(el).width));
  expect(small / stage).toBeLessThan(0.15);
  await page.evaluate(() => (window as any).__setDecor(120));
  await expect
    .poll(async () =>
      page.locator('.christmas-santa').evaluate((el) => parseFloat(getComputedStyle(el).width)),
    )
    .toBeGreaterThan(small * 1.8);
  const layers = await page.evaluate(() => {
    const front = document.querySelector('.tv-text-layer')!,
      effects = document.querySelector('.tv-atmosphere')!;
    return {
      above: Number(getComputedStyle(front).zIndex) > Number(getComputedStyle(effects).zIndex),
      backgrounds: front.querySelectorAll('path[d="M0 0H794V1123H0Z"]').length,
      graphics: front.querySelectorAll('path').length,
      texts: front.querySelectorAll('text').length,
    };
  });
  expect(layers.above).toBe(true);
  expect(layers.backgrounds).toBe(0);
  expect(layers.graphics).toBeGreaterThan(0);
  expect(layers.texts).toBeGreaterThan(50);
  await page.screenshot({ path: '/tmp/blanco-christmas-portrait.png' });
});
