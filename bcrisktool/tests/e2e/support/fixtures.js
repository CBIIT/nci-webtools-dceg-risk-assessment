// Shared set-up for every browser test. Tests import "test" and "expect" from here.
const { test: base, expect } = require('@playwright/test');
const { MCR } = require('monocart-coverage-reports');
const coverageOptions = require('./coverage-options');

const test = base.extend({
  // Errors thrown by scripts on the page, for tests that want to assert there were none
  pageErrors: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await use(errors);
  },

  page: async ({ page, context, baseURL }, use) => {
    // Nothing outside the local server is loaded: no analytics, no CDN.
    // Set on the context so that it also covers windows the page opens.
    const localOrigin = new URL(baseURL).origin;
    await context.route(
      (url) => url.origin !== localOrigin,
      (route) => route.abort()
    );

    await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await use(page);
    const coverage = await page.coverage.stopJSCoverage();
    await MCR(coverageOptions).add(coverage);
  },
});

module.exports = { test, expect };
