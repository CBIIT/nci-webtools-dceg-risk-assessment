// What the results page shows after a calculation, and the ways back from it.
const { devices } = require('@playwright/test');
const { test, expect } = require('./support/fixtures');
const {
  GOLDEN, radio, openCalculator, acknowledgeRaceNotice, fillForm, calculate, postedFields, expectedSentence,
} = require('./support/calculator');

const RED = '#BB0E3D';
const GREY = '#EFEFEF';

const first = (test) => GOLDEN.cases.find(test);
const MALE = first((entry) => entry.form.gender === 'Male' && entry.form.race === '0');
const FEMALE = first((entry) => entry.form.gender === 'Female' && entry.form.race === '0');
const OTHER_RACE = first((entry) => entry.form.gender === 'Female' && entry.form.race === '1');

// From the cases recorded from the live site: the first one for each sex and
// region, the lowest and the highest risk, and one patient of another race.
function pickCases() {
  const picked = new Map();
  const seen = new Set();
  for (const [index, entry] of GOLDEN.cases.entries()) {
    const key = `${entry.form.gender} ${entry.form.region}`;
    if (!seen.has(key)) {
      seen.add(key);
      picked.set(index, entry);
    }
  }
  const byRisk = [...GOLDEN.cases.entries()].sort(([, one], [, other]) => one.result.risk - other.result.risk);
  for (const [index, entry] of [byRisk[0], byRisk.at(-1), [GOLDEN.cases.indexOf(OTHER_RACE), OTHER_RACE]]) {
    picked.set(index, entry);
  }
  return [...picked.entries()].sort(([one], [other]) => one - other).map(([index, entry]) => ({ index, ...entry }));
}

async function completeForm(page, form) {
  await openCalculator(page);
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
    // The page puts invisible soft hyphens in some long words; they are dropped here
    rows.map((row) => [...row.children].map((cell) => cell.innerText.replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim()))
  );
}

// The chart is a pie of two slices: the risk in red, the rest in grey
async function expectChart(page) {
  const slices = page.locator('#Pie_chart svg path');
  await expect(page.locator('#Pie_chart svg')).toHaveCount(1);
  await expect(slices).toHaveCount(2);
  await expect(slices.nth(0)).toHaveAttribute('fill', RED);
  await expect(slices.nth(1)).toHaveAttribute('fill', GREY);
}

async function expectResult(page, result) {
  await expect(page.locator('#Risk1')).toHaveText(`${result.risk}%`);
  await expect(page.locator('#results_text')).toHaveText(expectedSentence(result));
}

test.describe('results recorded from the live site', () => {
  for (const { index, form, result } of pickCases()) {
    const who = `${form.gender}, ${form.region}, age ${form.age}, risk ${result.risk}%`;

    test(`case ${index}: ${who}`, async ({ page }) => {
      const request = await showResults(page, form);

      // The browser sent exactly the answers that were given, and nothing for
      // the questions the other sex is asked
      expect(postedFields(request)).toEqual(form);

      await expectResult(page, result);
      await expectChart(page);
    });
  }
});

test.describe('the wording of the result', () => {
  test('names men, the region and the figure per thousand', async ({ page }) => {
    await showResults(page, MALE.form);

    const text = page.locator('#results_text');
    await expect(text).toContainText(`out of 1,000 white men with these characteristics living in the ${MALE.result.regionKey} region`);
    await expect(text).toContainText(`${MALE.result.ratio} will be expected to develop melanoma in the next 5 years.`);
  });

  test('names women for a female patient', async ({ page }) => {
    await showResults(page, FEMALE.form);
    await expect(page.locator('#results_text')).toContainText('out of 1,000 white women with these characteristics');
  });

  for (const [region, wording] of [['north', 'northern'], ['central', 'central'], ['south', 'southern']]) {
    test(`a patient in the ${region} is described as living in the ${wording} region`, async ({ page }) => {
      const entry = first((candidate) => candidate.form.region === region && candidate.form.race === '0');
      await showResults(page, entry.form);
      await expect(page.locator('#results_text')).toContainText(`living in the ${wording} region`);
    });
  }

  test('a patient of another race is still compared with white patients', async ({ page }) => {
    // Recorded as the page behaves today: the race answer changes neither the
    // figure nor the sentence, which goes on to speak of "white women".
    await showResults(page, OTHER_RACE.form);

    await expectResult(page, OTHER_RACE.result);
    await expect(page.locator('#results_text')).toContainText('out of 1,000 white women');
  });

  test('the reminders above the result are shown', async ({ page }) => {
    await showResults(page, MALE.form);

    const reminders = page.locator('#results_home .resultsPageContent li');
    await expect(reminders.first()).toContainText('these predictions do not allow one to say precisely which patient will develop melanoma');
    await expect(page.getByRole('heading', { name: 'Personalized Risk of Developing Melanoma Cancer' })).toBeVisible();
    await expect(page.locator('.results_header')).toHaveText("Patient's 5-Year Absolute Risk of Developing Melanoma");
  });
});

test.describe('the list of answers', () => {
  test('a man: his ten questions with the answers given', async ({ page }) => {
    await showResults(page, MALE.form);

    expect(await tableRows(page)).toEqual([
      ['Questions:', 'Answers:'],
      ["1. What is the patient's race?", 'Non-Hispanic white'],
      ["2. What is the patient's age?", '20'],
      ['3. Does the patient live in the Northern, Central, or Southern United States?', 'Northern'],
      ["4. What is the patient's sex?", 'Male'],
      ["5. Is the patient's complexion light, medium, or dark?", 'Medium'],
      ['6. Does the patient have a history of blistering sunburn (one or more)?', 'Yes'],
      ["7. How many moles larger than 5mm in diameter are on the patient's back?", 'Two or more'],
      ["8. How many moles less than or equal to 5mm in diameter are on the patient's back?", 'Seven to sixteen'],
      ["9. How extensive is the freckling on the patient's back and shoulders?", 'Severe Freckling'],
      ['10. Does the patient have severe solar damage on the shoulders?', 'No'],
    ]);
  });

  test('a woman: her eight questions, with the small-mole answer in the wording for women', async ({ page }) => {
    await showResults(page, OTHER_RACE.form);

    const rows = await tableRows(page);
    expect(rows).toHaveLength(9);
    expect(rows.map(([, answer]) => answer)).toEqual([
      'Answers:', 'Other', '69', 'Central', 'Female', 'Dark', 'Moderately tanned', 'Five to eleven', 'Absent',
    ]);
    expect(rows[6][0]).toContain('6. Ask the patient: After repeated and prolonged exposure to sunlight');
    const questions = rows.map(([question]) => question).join(' ');
    for (const forMen of ['blistering sunburn', 'larger than 5mm', 'solar damage']) {
      expect(questions).not.toContain(forMen);
    }
  });
});

test.describe('leaving the results', () => {
  test('Edit Responses returns to the form with the answers kept', async ({ page }) => {
    await showResults(page, MALE.form);

    await page.locator('#returnToCalculateButton').click();

    await expect(page.locator('#main')).toBeVisible();
    await expect(page.locator('#form-steps')).toBeVisible();
    await expect(page.locator('#results')).toBeHidden();
    await expect(page.locator('#age')).toHaveValue(MALE.form.age);
    await expect(page.locator('#northern')).toBeChecked();
    await expect(page.locator('#maleGender')).toBeChecked();
    await expect(page.locator('#sunburnYes')).toBeChecked();
    await expect(page.locator('#severeFrecklingAnswer')).toBeChecked();
    await expect(page.locator('#skin-section')).toBeVisible();
    await expect(page.locator('#physical-section')).toBeVisible();
  });

  test('recalculating after a change shows the new result once', async ({ page }) => {
    await showResults(page, MALE.form);
    await expectResult(page, MALE.result);

    await page.locator('#returnToCalculateButton').click();
    await page.locator('#age').selectOption('65');
    await radio(page, 'region', 'south').click();
    await radio(page, 'damage', '0').click();
    await calculate(page);
    await expect(page.locator('#results')).toBeVisible();

    await expect(page.locator('#Risk1')).not.toHaveText(`${MALE.result.risk}%`);
    await expect(page.locator('#results_text')).toContainText('living in the southern region');
    // Nothing from the first calculation is left behind or repeated
    const rows = await tableRows(page);
    expect(rows).toHaveLength(11);
    expect(rows[2][1]).toBe('65');
    expect(rows[3][1]).toBe('Southern');
    expect(rows[10][1]).toBe('Yes');
    await expectChart(page);
  });

  test('changing the sex before recalculating swaps the questions that are sent and listed', async ({ page }) => {
    await showResults(page, MALE.form);
    await page.locator('#returnToCalculateButton').click();

    await radio(page, 'gender', 'Female').click();
    await radio(page, 'tan', '3').click();
    const request = await calculate(page);
    await expect(page.locator('#results')).toBeVisible();

    const sent = postedFields(request);
    expect(Object.keys(sent).sort()).toEqual(['age', 'complexion', 'freckling', 'gender', 'race', 'region', 'small-moles', 'tan']);
    expect(sent.gender).toBe('Female');
    await expect(page.locator('#results_text')).toContainText('white women');
    const rows = await tableRows(page);
    expect(rows).toHaveLength(9);
    expect(rows[6][1]).toBe('No tan at all');
    // The same small-mole answer, now in the wording for women
    expect(rows[7][1]).toBe('Five to eleven');
  });

  test('Start A New Assessment opens an empty form', async ({ page }) => {
    await showResults(page, MALE.form);

    await page.locator('#startOverButton').click();

    await expect(page).toHaveURL(/\/calculator\.html$/);
    await expect(page.locator('#main')).toBeVisible();
    await expect(page.locator('#results')).toBeHidden();
    await expect(page.locator('#age')).toHaveValue('');
    await expect(page.locator('#riskForm input[type=radio]:checked')).toHaveCount(0);
    await expect(page.locator('#skin-section')).toBeHidden();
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
    await showResults(page, MALE.form);

    await page.locator('#printTop').click();
    expect(await printCalls(page)).toBe(1);
    await page.locator('#printBottom').click();
    expect(await printCalls(page)).toBe(2);
  });

  test('Enter on a print button prints', async ({ page }) => {
    await showResults(page, MALE.form);

    await page.locator('#printBottom').focus();
    await page.keyboard.press('Enter');

    expect(await printCalls(page)).toBeGreaterThanOrEqual(1);
  });
});

test.describe('when the server fails', () => {
  test('an error message is shown and the form is still there', async ({ page }) => {
    await completeForm(page, MALE.form);
    await page.route('**/calculate', (route) =>
      route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ errorType: 'message', message: 'An internal error occurred.', success: false }),
      })
    );

    await calculate(page);

    await expect(page.locator('#systemError')).toBeVisible();
    await expect(page.locator('#systemError')).toContainText('Risk calculation unavailable');
    await expect(page.locator('#systemError')).toContainText('Your entries are still on this page. Please try again later.');
    await expect(page.locator('#results')).toBeHidden();
    await expect(page.locator('#main')).toBeVisible();

    await page.locator('#okButtonAdminIssue').click();
    await expect(page.locator('#systemError')).toBeHidden();
    await expect(page.locator('#age')).toHaveValue(MALE.form.age);
    await expect(page.locator('#calculate')).toBeEnabled();
  });

  test('a lost connection shows its own message, and a calculation works once it is back', async ({ page }) => {
    await completeForm(page, MALE.form);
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
    await expectResult(page, MALE.result);
  });
});

test.describe('on a phone', () => {
  // The pages decide "mobile" from the browser's user agent, so a phone profile is needed
  const { defaultBrowserType, ...phone } = devices['Pixel 7'];
  test.use(phone);

  test('the form can be completed and shows the recorded result', async ({ page }) => {
    const { form, result } = FEMALE;

    await showResults(page, form);

    expect(await page.evaluate(() => isMobile())).toBe(true);
    await expectResult(page, result);
    await expectChart(page);

    await page.locator('#returnToCalculateButton').click();
    await expect(page.locator('#main')).toBeVisible();
    await expect(page.locator('#age')).toHaveValue(form.age);
  });

  test('the header and form steps stay fixed while scrolling', async ({ page }) => {
    await openCalculator(page);

    await expect(page.locator('header')).toHaveClass(/fixed/);
    await expect(page.locator('#form-steps')).toHaveClass(/fixed/);

    await page.locator('#gender').scrollIntoViewIfNeeded();
    await expect(page.locator('#form-steps')).toBeInViewport();
    await expect(page.locator('#form-steps li.active')).toHaveCount(1);
  });

  test('the race notice still appears', async ({ page }) => {
    await openCalculator(page);
    await radio(page, 'race', '1').click();

    await acknowledgeRaceNotice(page);
    await expect(page.locator('#notNonHispanicWhiteRadioButton')).toBeChecked();
  });

  test('a picture can be enlarged and closed', async ({ page }) => {
    await completeForm(page, MALE.form);
    await page.locator('#solar-damage').locator('xpath=..').getByText('Enlarge').click();

    await expect(page.locator('#pictureModal')).toBeVisible();
    await expect(page.locator('#pictureModal #text')).toHaveText('Severe Solar Damage');
    await page.locator('#pictureModal button.close').click();
    await expect(page.locator('#pictureModal')).toBeHidden();
    await expect(page.locator('#age')).toBeEnabled();
  });

  test('the state listing can be opened and closed', async ({ page }) => {
    await openCalculator(page);
    await page.locator('#state-listing').click();

    await expect(page.locator('#mapModal')).toBeVisible();
    await page.locator('#mapModal button.close').click();
    await expect(page.locator('#mapModal')).toBeHidden();
  });
});
