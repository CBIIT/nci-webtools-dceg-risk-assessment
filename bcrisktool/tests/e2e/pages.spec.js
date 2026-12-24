// The Home and About pages, and the parts every page shares: header, menu and footer.
const { devices } = require('@playwright/test');
const { test, expect } = require('./support/fixtures');

const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY));

// With analytics blocked, the pages' own call into the analytics library fails; nothing else may
const unexpected = (errors) => errors.filter((message) => !message.includes('_satellite'));

test.describe('Home page', () => {
  test('opens at / and shows the introduction', async ({ page, pageErrors }) => {
    await page.goto('/');

    await expect(page).toHaveURL(/\/index\.html$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Breast Cancer Risk Assessment Tool: Online Calculator (The Gail Model)'
    );
    await expect(page.getByRole('heading', { name: 'Calculator Limitations' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Resources on Breast Cancer Risk' })).toBeVisible();
    await expect(page.locator('#footer')).toContainText('National Cancer Institute');
    expect(unexpected(pageErrors)).toEqual([]);
  });

  test('"Calculate Patient Risk" opens the calculator', async ({ page }) => {
    await page.goto('/index.html');
    await page.locator('#AssessPatientRisk').click();

    await expect(page).toHaveURL(/\/calculator\.html$/);
    await expect(page.locator('#riskForm')).toBeVisible();
  });

  test('the header links lead to the calculator and the About page', async ({ page }) => {
    await page.goto('/index.html');
    await page.locator('#main-nav').getByRole('link', { name: 'About the Calculator' }).click();
    await expect(page).toHaveURL(/\/about\.html$/);

    await page.locator('#main-nav').getByRole('link', { name: 'Risk Calculator' }).click();
    await expect(page).toHaveURL(/\/calculator\.html$/);

    await page.goto('/about.html');
    await page.locator('#toolHomeLink').click();
    await expect(page).toHaveURL(/\/index\.html$/);
  });

  test('the glossary term opens its definition in a small window', async ({ page }) => {
    // Record the request for a window in place of opening one
    await page.addInitScript(() => {
      window.openedWindows = [];
      window.open = (...args) => { window.openedWindows.push(args); };
    });
    await page.goto('/index.html');

    await page.locator('.definition', { hasText: 'invasive breast cancer' }).click();

    expect(await page.evaluate(() => window.openedWindows)).toEqual([
      [
        'https://www.cancer.gov/common/popUps/popDefinition.aspx?id=CDR0000537695&version=Patient&language=English',
        '_blank',
        'width=355,height=450',
      ],
    ]);
  });

  test('"Skip to main content" scrolls past the logo', async ({ page }) => {
    await page.goto('/index.html');
    await page.setViewportSize({ width: 1280, height: 300 });
    const target = await page.evaluate(() => Math.round($('#toolTitle').position().top));
    expect(target).toBeGreaterThan(0);

    await page.locator('#skipContentHome').focus();
    await page.keyboard.press('Enter');

    await expect.poll(() => scrollY(page), { timeout: 5000 }).toBe(target);
  });

  test('a link near the bottom edge is scrolled into view when it gets focus', async ({ page }) => {
    await page.goto('/index.html');
    await page.setViewportSize({ width: 1280, height: 400 });
    expect(await scrollY(page)).toBe(0);

    await page.locator('#BreastCancerHealth').focus();

    await expect.poll(() => scrollY(page), { timeout: 5000 }).toBeGreaterThan(0);
    await expect(page.locator('#BreastCancerHealth')).toBeInViewport();
  });
});

test.describe('About page', () => {
  test('shows its sections and marks About as the current page', async ({ page, pageErrors }) => {
    await page.goto('/about.html');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'About the Breast Cancer Risk Assessment Calculator (The Gail Model)'
    );
    for (const id of ['#mainAboutTitle', '#TestingTheModel', '#OtherRiskAssessmentTools', '#DownloadTheSourceCode']) {
      await expect(page.locator(id)).toBeVisible();
    }
    await expect(page.locator('#jumpTitle a')).toHaveText([
      'The Gail Model', 'Testing the Model', 'Other Risk Assessment Tools', 'Download the Source Code',
    ]);
    await expect(page.locator('#main-nav li.active')).toHaveText('About the Calculator');
    expect(unexpected(pageErrors)).toEqual([]);
  });

  test('a link to a section opens the page at that section', async ({ page }) => {
    await page.goto('/about.html#OtherRiskAssessmentTools');

    await expect(page.locator('#OtherRiskAssessmentTools')).toBeInViewport();
    expect(await scrollY(page)).toBeGreaterThan(0);
  });

  test('the "On this page" links jump to their sections', async ({ page }) => {
    await page.goto('/about.html');
    await page.locator('#jumpTitle').getByRole('link', { name: 'Download the Source Code' }).click();

    await expect(page).toHaveURL(/#DownloadTheSourceCode$/);
    await expect(page.locator('#DownloadTheSourceCode')).toBeInViewport();
  });
});

test.describe('footer', () => {
  test('shows the version and date the server reports', async ({ page }) => {
    await page.route('**/api/version-info', (route) =>
      route.fulfill({ json: { lastUpdated: '2026-01-02', version: '9.8.7' } })
    );
    await page.goto('/index.html');

    await expect(page.locator('#lastUpdatedDate')).toHaveText('2026-01-02');
    await expect(page.locator('#releaseVersionNumber')).toHaveText('9.8.7');
  });

  test('the page still works when the version cannot be read', async ({ page, pageErrors }) => {
    await page.route('**/api/version-info', (route) => route.abort());
    await page.goto('/index.html');

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('#footer')).toContainText('National Cancer Institute');
    await expect(page.locator('#lastUpdatedDate')).toHaveText('');
    expect(unexpected(pageErrors)).toEqual([]);
  });

  for (const path of ['/index.html', '/about.html', '/calculator.html']) {
    test(`"Back To Top" appears after scrolling ${path} and returns to the top`, async ({ page }) => {
      await page.goto(path);
      await page.setViewportSize({ width: 1280, height: 500 });
      const button = page.locator('.usa-footer__return-to-top');

      await page.mouse.wheel(0, 50);
      await expect.poll(() => scrollY(page)).toBeGreaterThan(0);
      await expect(button).toBeHidden();

      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(button).toBeVisible();

      await button.locator('a').click();
      await expect.poll(() => scrollY(page), { timeout: 5000 }).toBe(0);
      await expect(button).toBeHidden();
    });
  }
});

test.describe('menu on a narrow window', () => {
  test.use({ viewport: { width: 700, height: 800 } });

  const menuWidth = (page) => page.evaluate(() => Math.round($('#side_nav').width()));

  test('the menu button opens and closes the side menu', async ({ page }) => {
    await page.goto('/index.html');
    expect(await menuWidth(page)).toBe(0);

    await page.locator('#toolTitle button.navbar-toggle').click();
    await expect.poll(() => menuWidth(page)).toBeGreaterThan(300);
    await expect(page.locator('#side_nav').getByRole('link', { name: 'Risk Calculator' })).toBeVisible();

    await page.locator('#side_nav button.navbar-toggle').click();
    await expect.poll(() => menuWidth(page)).toBe(0);
  });

  test('the side menu leads to the other pages', async ({ page }) => {
    await page.goto('/index.html');
    await page.locator('#toolTitle button.navbar-toggle').click();
    await page.locator('#side_nav').getByRole('link', { name: 'About Calculator' }).click();

    await expect(page).toHaveURL(/\/about\.html$/);
    await expect(page.locator('#side_nav li.active')).toHaveText('About the Calculator');
  });

  test('widening the window closes the side menu', async ({ page }) => {
    await page.goto('/index.html');
    await page.locator('#toolTitle button.navbar-toggle').click();
    await expect.poll(() => menuWidth(page)).toBeGreaterThan(300);

    await page.setViewportSize({ width: 1280, height: 800 });

    await expect(page.locator('#side_nav')).toBeHidden();
  });
});

test.describe('on a phone', () => {
  const { defaultBrowserType, ...phone } = devices['Pixel 7'];
  test.use(phone);

  test('the Home page header hides while scrolling and returns at the top', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('header')).toHaveCSS('visibility', 'visible');

    await page.evaluate(() => window.scrollTo(0, 600));
    await expect(page.locator('header')).toHaveCSS('visibility', 'hidden');

    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('header')).toHaveCSS('visibility', 'visible');
  });

  test('the About page "On this page" links scroll to their sections', async ({ page }) => {
    await page.goto('/about.html');
    await page.locator('#jumpTitle').getByRole('link', { name: 'Other Risk Assessment Tools' }).click();

    await expect.poll(() => scrollY(page), { timeout: 6000 }).toBeGreaterThan(100);
    await expect(page.locator('#OtherRiskAssessmentTools')).toBeInViewport();
  });

  test('the menu button opens the side menu', async ({ page }) => {
    await page.goto('/index.html');
    await page.locator('#toolTitle button.navbar-toggle').click();

    await expect(page.locator('#side_nav').getByRole('link', { name: 'Risk Calculator' })).toBeVisible();
  });
});
