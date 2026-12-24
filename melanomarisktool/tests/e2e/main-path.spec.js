// The main path through the tool: answer every question, calculate, read the results.
const { test, expect } = require('./support/fixtures');
const { GOLDEN, openCalculator, fillForm, calculate, postedFields, expectedSentence } = require('./support/calculator');

// The first recorded case for each sex
const CASES = ['Male', 'Female'].map((gender) => GOLDEN.cases.find((entry) => entry.form.gender === gender));

for (const { form, result } of CASES) {
  test(`a completed form for a ${form.gender.toLowerCase()} patient shows the result recorded from the live site`, async ({ page, pageErrors }) => {
    await openCalculator(page);
    await expect(page.locator('#results')).toBeHidden();

    await fillForm(page, form);
    const request = await calculate(page);

    expect(postedFields(request)).toEqual(form);
    await expect(page.locator('#results')).toBeVisible();
    await expect(page.locator('#main')).toBeHidden();
    await expect(page.locator('#Risk1')).toHaveText(`${result.risk}%`);
    await expect(page.locator('#results_text')).toHaveText(expectedSentence(result));
    await expect(page.locator('#Pie_chart svg')).toHaveCount(1);

    // The analytics scripts are blocked, so the only acceptable script error is
    // the page calling into the analytics library that was not loaded.
    expect(pageErrors.filter((message) => !message.includes('_satellite'))).toEqual([]);
  });
}
