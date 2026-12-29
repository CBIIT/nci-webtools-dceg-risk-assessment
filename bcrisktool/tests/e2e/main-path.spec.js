// The main path through the tool: answer every question, calculate, read the results.
const { test, expect } = require('./support/fixtures');
const { GOLDEN, openCalculator, answerEligibility, fillForm, calculate, percent } = require('./support/calculator');

test('a completed form shows the results recorded from the live site', async ({ page, pageErrors }) => {
  const { form, result } = GOLDEN.cases[0];

  await openCalculator(page);
  await expect(page.locator('#results')).toBeHidden();

  await answerEligibility(page);
  await fillForm(page, form);
  await calculate(page);

  await expect(page.locator('#results')).toBeVisible();
  await expect(page.locator('#main')).toBeHidden();

  await expect(page.locator('#fiveYearTitle')).toHaveText(
    `5-Year Risk of Developing Breast Cancer: ${percent(result.risk)}`
  );
  await expect(page.locator('#lifetimeTitle')).toHaveText(
    `Lifetime Risk of Developing Breast Cancer: ${percent(result.lifetime_patient_risk)}`
  );
  await expect(page.locator('#results_text1')).toHaveText(result.message);
  await expect(page.locator('#results_text2')).toHaveText(result.lifetime_message);

  // Four charts: patient and average, for the 5-year and the lifetime risk
  await expect(page.locator('#pieChart1 svg text')).toHaveText(percent(result.risk));
  await expect(page.locator('#pieChart2 svg text')).toHaveText(percent(result.averageFiveRisk));
  await expect(page.locator('#pieChart3 svg text')).toHaveText(percent(result.lifetime_patient_risk));
  await expect(page.locator('#pieChart4 svg text')).toHaveText(percent(result.lifetime_average_risk));

  // The analytics scripts are blocked, so the only acceptable script error is
  // the page calling into the analytics library that was not loaded.
  expect(pageErrors.filter((message) => !message.includes('_satellite'))).toEqual([]);
});
