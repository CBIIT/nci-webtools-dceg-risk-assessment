// What the results page shows after a calculation, and the ways back from it.
const { devices } = require('@playwright/test');
const { test, expect } = require('./support/fixtures');
const {
  GOLDEN, radio, openCalculator, answerEligibility, fillForm, calculate, postedFields, percent,
} = require('./support/calculator');

const RED = '#BB0E3D';
const TEAL = '#3b8998';
const BLUE = '#1f66c1';

const ANSWERS = { race: 'White', age: '40', age_period: '1', childbirth_age: '1', relatives: '1', biopsy: '0' };

// From the cases recorded from the live site: the first one for each race group,
// and the first one for each combination of higher / lower / equal to average.
function pickCases() {
  const picked = new Map();
  const comparison = (text) => text.split(' ')[2];
  for (const [index, entry] of GOLDEN.cases.entries()) {
    const race = entry.form.sub_race || entry.form.race;
    const colours = `${comparison(entry.result.patientColorPresented5Year)}/${comparison(entry.result.patientColorPresentedLifetime)}`;
    for (const key of [`race ${race}`, `colours ${colours}`]) {
      if (![...picked.values()].some((item) => item.keys.has(key))) {
        const item = picked.get(index) || { ...entry, keys: new Set() };
        item.keys.add(key);
        picked.set(index, item);
      }
    }
  }
  return [...picked.entries()].map(([index, item]) => ({ index, form: item.form, result: item.result }));
}

async function completeForm(page, form) {
  await openCalculator(page);
  await answerEligibility(page);
  await fillForm(page, form);
}

async function showResults(page, form) {
  await completeForm(page, form);
  const request = await calculate(page);
  await expect(page.locator('#results')).toBeVisible();
  return request;
}

function tableRows(page) {
  return page.locator('#InputParameters tbody tr').evaluateAll((rows) =>
    rows.map((row) => [...row.children].map((cell) => cell.innerText.replace(/\s+/g, ' ').trim()))
  );
}

async function expectChart(page, id, value, colour) {
  const chart = page.locator(`${id} svg`);
  await expect(chart.locator('text')).toHaveText(percent(value));
  await expect(chart.locator('text')).toHaveAttribute('fill', colour);
  // The coloured arc: the second of the three circles
  await expect(chart.locator('circle').nth(1)).toHaveAttribute('stroke', colour);
}

test.describe('results recorded from the live site', () => {
  for (const { index, form, result } of pickCases()) {
    const who = `${form.sub_race || form.race}, age ${form.age}`;

    test(`case ${index}: ${who}`, async ({ page }) => {
      const request = await showResults(page, form);

      // The browser sent exactly the answers that were given
      const { cancerAndRadiationHistory, geneticMakeup, ...sent } = postedFields(request);
      expect(sent).toEqual(form);
      expect([cancerAndRadiationHistory, geneticMakeup]).toEqual(['1', '1']);

      await expect(page.locator('#fiveYearTitle')).toHaveText(
        `5-Year Risk of Developing Breast Cancer: ${percent(result.risk)}`
      );
      await expect(page.locator('#lifetimeTitle')).toHaveText(
        `Lifetime Risk of Developing Breast Cancer: ${percent(result.lifetime_patient_risk)}`
      );
      await expect(page.locator('#results_text1')).toHaveText(result.message);
      await expect(page.locator('#results_text2')).toHaveText(result.lifetime_message);

      // The patient's chart is red only when her risk is above the average
      const fiveYearColour = result.risk > result.averageFiveRisk ? RED : TEAL;
      const lifetimeColour = result.lifetime_patient_risk > result.lifetime_average_risk ? RED : TEAL;
      await expectChart(page, '#pieChart1', result.risk, fiveYearColour);
      await expectChart(page, '#pieChart2', result.averageFiveRisk, BLUE);
      await expectChart(page, '#pieChart3', result.lifetime_patient_risk, lifetimeColour);
      await expectChart(page, '#pieChart4', result.lifetime_average_risk, BLUE);
    });
  }
});

test.describe('the list of answers', () => {
  test('shows every question with the answer that was given', async ({ page }) => {
    await showResults(page, {
      race: 'Hispanic', sub_race: 'US Hispanic', age: '40', age_period: '1', childbirth_age: '98',
      relatives: '2', biopsy: '1', biopsy_result: '2', biopsy_ah: '.93',
    });

    const rows = await tableRows(page);
    expect(rows.map(([question]) => question.split(' Assessments for')[0])).toEqual([
      '1. Medical history of breast cancer',
      '2. Genetic risk for breast cancer',
      '3. Patient age',
      '4. Race and ethnicity',
      'a. Patient origin',
      '5. Breast biopsy with benign diagnosis',
      'a. Number of biopsies with benign diagnosis',
      'b. Breast biopsy with atypical hyperplasia',
      '6. Age at first menstrual period',
      '7. Age at first live birth',
      '8. First-degree relatives with breast cancer',
    ]);
    expect(rows.map(([, answer]) => answer)).toEqual([
      'No', 'No', '40', 'Hispanic', 'In the US', 'Yes', '2 or more', 'No', '12 to 13', 'No Births', 'More than one',
    ]);
  });

  test('leaves out the questions that did not apply', async ({ page }) => {
    await showResults(page, ANSWERS);

    expect(await tableRows(page)).toEqual([
      ['1. Medical history of breast cancer', 'No'],
      ['2. Genetic risk for breast cancer', 'No'],
      ['3. Patient age', '40'],
      ['4. Race and ethnicity', 'White'],
      ['5. Breast biopsy with benign diagnosis', 'No'],
      ['6. Age at first menstrual period', '12 to 13'],
      ['7. Age at first live birth', '20-24'],
      ['8. First-degree relatives with breast cancer', 'One'],
    ]);
  });

  test('an Asian American ancestry is listed under the race', async ({ page }) => {
    await showResults(page, { ...ANSWERS, race: 'Asian', sub_race: 'Islander' });

    const rows = await tableRows(page);
    expect(rows[3]).toEqual(['4. Race and ethnicity', 'Asian American (includes Native Hawaiian)']);
    expect(rows[4]).toEqual(['a. Ancestry/ethnic background', 'Pacific Islander']);
  });
});

test.describe('notes that depend on the race', () => {
  const addedNotes = (page) => page.locator('#results_home ul.resultsPageContent > li[data-dynamicallyAdded]');
  const raceRow = (page) => page.locator('#InputParameters tbody tr').nth(3);

  test('Hispanic adds a note about uncertainty', async ({ page }) => {
    await showResults(page, { ...ANSWERS, race: 'Hispanic', sub_race: 'Foreign Hispanic' });

    await expect(addedNotes(page)).toHaveCount(1);
    await expect(addedNotes(page)).toContainText('Assessments for Hispanas/Latinas are subject to greater uncertainty');
    await expect(raceRow(page)).toContainText('Assessments for Hispanics are subject to greater uncertainty');
  });

  test('American Indian or Alaskan Native adds a note that White data is used', async ({ page }) => {
    await completeForm(page, ANSWERS);
    await page.locator('#race').selectOption({ label: 'American Indian or Alaskan Native' });
    await calculate(page);

    await expect(addedNotes(page)).toHaveCount(1);
    await expect(addedNotes(page)).toContainText('American Indian/Alaska Native women are based on data for white women');
    await expect(raceRow(page)).toContainText('American Indian/Alaska Native women are based on data for White women');
    await expect(raceRow(page).locator('td.answers')).toHaveText('American Indian or Alaskan Native');
  });

  test('Unknown says so beside the race only', async ({ page }) => {
    await completeForm(page, ANSWERS);
    await page.locator('#race').selectOption({ label: 'Unknown' });
    await calculate(page);

    await expect(addedNotes(page)).toHaveCount(0);
    await expect(raceRow(page)).toContainText('Risk estimates for Unknown race/ethnicity are based on data for White women.');
    await expect(raceRow(page).locator('td.answers')).toHaveText('Unknown');
  });

  test('White adds nothing', async ({ page }) => {
    await showResults(page, ANSWERS);

    await expect(addedNotes(page)).toHaveCount(0);
    await expect(raceRow(page).locator('td.questions')).toHaveText('4.Race and ethnicity');
  });
});

test.describe('leaving the results', () => {
  test('Edit Responses returns to the form with the answers kept', async ({ page }) => {
    await showResults(page, { ...ANSWERS, race: 'Hispanic', sub_race: 'US Hispanic' });

    await page.locator('#returnToCalculateButton').click();

    await expect(page.locator('#main')).toBeVisible();
    await expect(page.locator('#form-steps')).toBeVisible();
    await expect(page.locator('#results')).toBeHidden();
    await expect(page.locator('#age')).toHaveValue('40');
    await expect(page.locator('#race')).toHaveValue('Hispanic');
    await expect(page.locator('#sub_race')).toHaveValue('US Hispanic');
    await expect(page.locator('#age12To13')).toBeChecked();
    await expect(page.locator('#relativesOne')).toBeChecked();
    await expect(page.locator('#biopsyAnswerNo')).toBeChecked();
  });

  test('recalculating after a change shows the new result once', async ({ page }) => {
    await showResults(page, { ...ANSWERS, race: 'Hispanic', sub_race: 'US Hispanic' });
    const firstTitle = await page.locator('#fiveYearTitle').textContent();

    await page.locator('#returnToCalculateButton').click();
    await radio(page, 'biopsy', '1').click();
    await radio(page, 'biopsy_result', '2').click();
    await radio(page, 'biopsy_ah', '1.82').click();
    await calculate(page);
    await expect(page.locator('#results')).toBeVisible();

    await expect(page.locator('#fiveYearTitle')).not.toHaveText(firstTitle);
    // Nothing from the first calculation is left behind or repeated
    const rows = await tableRows(page);
    expect(rows).toHaveLength(11);
    expect(rows[5]).toEqual(['5. Breast biopsy with benign diagnosis', 'Yes']);
    expect(rows[7]).toEqual(['b. Breast biopsy with atypical hyperplasia', 'Yes']);
    await expect(page.locator('#results_home ul.resultsPageContent > li[data-dynamicallyAdded]')).toHaveCount(1);
    await expect(page.locator('#pieChart1 svg')).toHaveCount(1);
  });

  test('Start A New Assessment opens an empty form', async ({ page }) => {
    await showResults(page, ANSWERS);

    await page.locator('#startOverButton').click();

    await expect(page).toHaveURL(/\/calculator\.html$/);
    await expect(page.locator('#main')).toBeVisible();
    await expect(page.locator('#results')).toBeHidden();
    await expect(page.locator('#age')).toHaveValue('');
    await expect(page.locator('#riskForm input[type=radio]:checked')).toHaveCount(0);
  });
});

test.describe('printing', () => {
  test.beforeEach(async ({ page }) => {
    // Count the calls in place of opening the print dialog
    await page.addInitScript(() => {
      window.printCalls = 0;
      window.print = () => { window.printCalls += 1; };
    });
  });

  const printCalls = (page) => page.evaluate(() => window.printCalls);

  test('both print buttons print the results', async ({ page }) => {
    await showResults(page, ANSWERS);

    await page.locator('#printTop').click();
    expect(await printCalls(page)).toBe(1);
    await page.locator('#printBottom').click();
    expect(await printCalls(page)).toBe(2);
  });

  test('Enter on a print button prints', async ({ page }) => {
    await showResults(page, ANSWERS);

    await page.locator('#printBottom').focus();
    await page.keyboard.press('Enter');

    expect(await printCalls(page)).toBeGreaterThanOrEqual(1);
  });
});

test.describe('when the server fails', () => {
  test('an error message is shown and the form is still there', async ({ page }) => {
    await completeForm(page, ANSWERS);
    await page.route('**/calculate', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ errorType: 'message', message: 'An internal error occurred.', success: false }),
      })
    );

    await calculate(page);

    await expect(page.locator('#systemError')).toBeVisible();
    await expect(page.locator('#systemError')).toContainText('Risk calculation unavailable');
    await expect(page.locator('#systemError')).toContainText('Your entries are still on this page. Please try again later.');
    await expect(page.locator('#offlineError')).toBeHidden();
    await expect(page.locator('#results')).toBeHidden();
    await expect(page.locator('#main')).toBeVisible();

    await page.locator('#okButtonAdminIssue').click();
    await expect(page.locator('#systemError')).toBeHidden();
    await expect(page.locator('#age')).toHaveValue('40');
    await expect(page.locator('#calculate')).toBeEnabled();
  });

  test('a lost connection shows its own message, and a calculation works once it is back', async ({ page }) => {
    await completeForm(page, ANSWERS);
    await page.route('**/calculate', (route) => route.abort(), { times: 1 });

    await calculate(page);
    await expect(page.locator('#offlineError')).toBeVisible();
    await expect(page.locator('#offlineError')).toContainText('No internet connection');
    await expect(page.locator('#offlineError')).toContainText('You appear to be offline. Please check your connection and try again.');
    await expect(page.locator('#systemError')).toBeHidden();
    await expect(page.locator('#results')).toBeHidden();
    await page.locator('#okButtonOffline').click();
    await expect(page.locator('#offlineError')).toBeHidden();

    await calculate(page);
    await expect(page.locator('#results')).toBeVisible();
    await expect(page.locator('#fiveYearTitle')).toContainText('%');
  });
});

test.describe('on a phone', () => {
  // The pages decide "mobile" from the browser's user agent, so a phone profile is needed
  const { defaultBrowserType, ...phone } = devices['Pixel 7'];
  test.use(phone);

  test('the form can be completed and shows the recorded result', async ({ page }) => {
    const { form, result } = GOLDEN.cases[1];

    await showResults(page, form);

    expect(await page.evaluate(() => isMobile())).toBe(true);
    await expect(page.locator('#fiveYearTitle')).toHaveText(
      `5-Year Risk of Developing Breast Cancer: ${percent(result.risk)}`
    );
    await expect(page.locator('#results_text2')).toHaveText(result.lifetime_message);
    await expect(page.locator('#pieChart3 svg text')).toHaveText(percent(result.lifetime_patient_risk));

    await page.locator('#returnToCalculateButton').click();
    await expect(page.locator('#main')).toBeVisible();
    await expect(page.locator('#age')).toHaveValue(form.age);
  });

  test('the header and form steps stay fixed while scrolling', async ({ page }) => {
    await openCalculator(page);

    await expect(page.locator('header')).toHaveClass(/fixed/);
    await expect(page.locator('#form-steps')).toHaveClass(/fixed/);

    await page.locator('#relativesLabel').scrollIntoViewIfNeeded();
    await expect(page.locator('#form-steps')).toBeInViewport();
    await expect(page.locator('#form-steps li.active')).toHaveCount(1);
  });

  test('a stop message still appears', async ({ page }) => {
    await openCalculator(page);
    await radio(page, 'cancerAndRadiationHistory', '0').click();

    await expect(page.locator('#womanWithCancerDialog')).toBeVisible();
    await page.locator('#okButtonCancerHistory').click();
    await expect(page.locator('#womanWithCancerDialog')).toBeHidden();
  });
});
