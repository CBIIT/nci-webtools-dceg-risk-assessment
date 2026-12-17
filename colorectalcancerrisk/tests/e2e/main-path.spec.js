// The main path through the tool: answer every question, calculate, read the results.
const { test, expect } = require('./support/fixtures');
const { GOLDEN, openCalculator, fillForm, calculate, expectedSentences } = require('./support/calculator');

// The first recorded case for each sex
const CASES = ['Male', 'Female'].map((gender) => GOLDEN.cases.find((entry) => entry.form.gender === gender));

for (const { form, result } of CASES) {
  test(`a completed form for a ${form.gender.toLowerCase()} patient shows the results recorded from the live site`, async ({ page, pageErrors }) => {
    await openCalculator(page);
    await expect(page.locator('#results')).toBeHidden();

    await fillForm(page, form);
    await calculate(page);

    await expect(page.locator('#results')).toBeVisible();
    await expect(page.locator('#main')).toBeHidden();

    await expect(page.locator('#Risk1')).toHaveText(`${result.risk}%`);
    await expect(page.locator('#Risk2')).toHaveText(`${result.average5YearRisk}%`);
    await expect(page.locator('#Risk5')).toHaveText(`${result.patientLifetimeRisk}%`);
    await expect(page.locator('#Risk6')).toHaveText(`${result.averageLifetimeRisk}%`);

    const sentences = expectedSentences(result);
    await expect(page.locator('#results_text_5_years')).toHaveText(sentences.fiveYear);
    await expect(page.locator('#results_text_lifetime')).toHaveText(sentences.lifetime);

    // Four charts: patient and average, for the 5-year and the lifetime risk
    for (const id of ['#pieChart1', '#pieChart2', '#pieChart5', '#pieChart6']) {
      await expect(page.locator(`${id} svg`)).toHaveCount(1);
    }

    // The analytics scripts are blocked, so the only acceptable script error is
    // the page calling into the analytics library that was not loaded.
    expect(pageErrors.filter((message) => !message.includes('_satellite'))).toEqual([]);
  });
}
