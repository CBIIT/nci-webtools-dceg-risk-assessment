// What the results page shows after a calculation, and the ways back from it.
const { devices } = require('@playwright/test');
const { test, expect } = require('./support/fixtures');
const {
  GOLDEN, radio, openCalculator, acknowledgeRaceNotice, fillForm, calculate, postedFields, expectedSentences,
} = require('./support/calculator');

const GREEN = '#2DC799';
const RED = '#BB0E3D';
const BLUE = '#40A5C1';
const GREY = '#EFEFEF';

const MALE = GOLDEN.cases.find((entry) => entry.form.gender === 'Male' && entry.form.cigarettes === '1' && entry.form.race === 'White');
const FEMALE = GOLDEN.cases.find((entry) => entry.form.gender === 'Female' && entry.form.hormones);
const SMOKER = GOLDEN.cases.find((entry) => entry.form.gender === 'Male' && entry.form.smoke_quit);

function compare(patient, average) {
  if (patient < average) return 'lower';
  return patient > average ? 'higher' : 'equal';
}

// From the cases recorded from the live site: the first one for each sex and
// race, and the first one for each combination of lower / higher / equal to average.
function pickCases() {
  const picked = new Map();
  const seen = new Set();
  for (const [index, entry] of GOLDEN.cases.entries()) {
    const { form, result } = entry;
    const keys = [
      `${form.gender} ${form.race || 'Hispanic'}`,
      `${compare(result.risk, result.average5YearRisk)}/${compare(result.patientLifetimeRisk, result.averageLifetimeRisk)}`,
    ];
    if (keys.some((key) => !seen.has(key))) {
      keys.forEach((key) => seen.add(key));
      picked.set(index, entry);
    }
  }
  return [...picked.entries()].map(([index, entry]) => ({ index, ...entry }));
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

// The answers column of the list, keyed by the start of each question
async function answers(page) {
  return Object.fromEntries((await tableRows(page)).map(([question, answer]) => [question, answer]));
}

function colourFor(patient, average) {
  return { lower: GREEN, higher: RED, equal: BLUE }[compare(patient, average)];
}

// A chart is a pie of two slices: the risk in colour, the rest in grey
async function expectChart(page, id, colour) {
  const slices = page.locator(`${id} svg path`);
  await expect(page.locator(`${id} svg`)).toHaveCount(1);
  await expect(slices).toHaveCount(2);
  await expect(slices.nth(0)).toHaveAttribute('fill', colour);
  await expect(slices.nth(1)).toHaveAttribute('fill', GREY);
}

async function expectResult(page, result) {
  await expect(page.locator('#Risk1')).toHaveText(`${result.risk}%`);
  await expect(page.locator('#Risk2')).toHaveText(`${result.average5YearRisk}%`);
  await expect(page.locator('#Risk5')).toHaveText(`${result.patientLifetimeRisk}%`);
  await expect(page.locator('#Risk6')).toHaveText(`${result.averageLifetimeRisk}%`);
  const sentences = expectedSentences(result);
  await expect(page.locator('#results_text_5_years')).toHaveText(sentences.fiveYear);
  await expect(page.locator('#results_text_lifetime')).toHaveText(sentences.lifetime);
}

test.describe('results recorded from the live site', () => {
  for (const { index, form, result } of pickCases()) {
    const who = `${form.gender}, ${form.race || 'Hispanic'}, age ${form.age}`;
    const outcome = `${compare(result.risk, result.average5YearRisk)}/${compare(result.patientLifetimeRisk, result.averageLifetimeRisk)}`;

    test(`case ${index}: ${who} (${outcome})`, async ({ page }) => {
      const request = await showResults(page, form);

      // The browser sent exactly the answers that were given, and nothing for
      // the questions that were off
      expect(postedFields(request)).toEqual(form);

      await expectResult(page, result);

      // Green when the patient is below the average, red when above, blue when equal
      await expectChart(page, '#pieChart1', colourFor(result.risk, result.average5YearRisk));
      await expectChart(page, '#pieChart2', BLUE);
      await expectChart(page, '#pieChart5', colourFor(result.patientLifetimeRisk, result.averageLifetimeRisk));
      await expectChart(page, '#pieChart6', BLUE);

      // The same four numbers, without the % sign, go in the table used for printing
      await expect(page.locator('#print1')).toHaveText(String(result.risk));
      await expect(page.locator('#print2')).toHaveText(String(result.average5YearRisk));
      await expect(page.locator('#print5')).toHaveText(String(result.patientLifetimeRisk));
      await expect(page.locator('#print6')).toHaveText(String(result.averageLifetimeRisk));
    });
  }
});

test.describe('the list of answers', () => {
  test('a woman: her questions are listed and the cigarette questions are not', async ({ page }) => {
    await showResults(page, FEMALE.form);

    const rows = await tableRows(page);
    expect(rows[0]).toEqual(['Questions:', 'Answers:']);
    expect(rows.slice(1).map(([question]) => question.split(/[?,]| such as/)[0])).toEqual([
      '1. Is the patient Hispanic or Latino',
      '2. To which of the following does the patient identify',
      "3. What is the patient's age",
      '4. What is the patient’s sex',
      "5. What is the patient's height and weight without shoes",
      '6. In the last month',
      'a. In the last month',
      '7. In the last year',
      'a. During those months',
      '8. In the last year',
      'a. During those months',
      '9. During the past 10 years',
      'a. In the past 10 years',
      '10. During the past 30 days',
      '11. During the past 30 days',
      '12. Does the patient still have periods',
      'a. When did the patient have her last period',
      '1. During the past two years',
      '13. Does the patient have any immediate relatives (mother',
      'a. How many of these relatives had cancer of the colon or rectum (cancer of the lower intestine)',
    ]);
    expect(rows.slice(1).map(([, answer]) => answer)).toEqual([
      'No', 'White', '50', 'Female', "5' 8'' and 160 lbs", '5-6 servings/week', 'More than 5 cups', '11',
      '2 - 3 hours/week', '8', '2 - 3 hours/week', 'Yes', 'No', 'Yes', 'Yes', 'No', '2 or more years ago', 'No',
      'Yes', '1',
    ]);
  });

  test('a man: the cigarette questions are listed and the period questions are not', async ({ page }) => {
    await showResults(page, SMOKER.form);

    const rows = await tableRows(page);
    const questions = rows.map(([question]) => question);
    expect(rows).toHaveLength(23);
    expect(questions.some((question) => question.includes('still have periods'))).toBe(false);
    expect(questions.some((question) => question.includes('female hormones'))).toBe(false);
    expect(rows.slice(-5).map(([question, answer]) => [question.split(/[?(]/)[0].trim(), answer])).toEqual([
      ['13. Has the patient smoked 100 or more cigarettes in his lifetime', 'Yes'],
      ['a. How old was the patient when he started smoking cigarettes on a regular basis', '45'],
      ['1. Does the patient currently smoke cigarettes', 'No'],
      ['a. How old was the patient when he quit smoking cigarettes completely', '45'],
      ['2. When the patient was smoking regularly, how many cigarettes did he smoke per day', '0 cigarettes a day'],
    ]);
  });

  test('a question that was off is listed as "n/a"', async ({ page }) => {
    await showResults(page, MALE.form);

    const rows = await tableRows(page);
    expect(rows[16][1]).toBe('No');    // family history
    expect(rows[17][1]).toBe('n/a');   // how many relatives
    expect(rows[18][1]).toBe('No');    // 100 cigarettes
    expect(rows.slice(19).map(([, answer]) => answer)).toEqual(['n/a', 'n/a', 'n/a', 'n/a']);
  });

  test('a Hispanic patient has "n/a" for the race', async ({ page }) => {
    await showResults(page, SMOKER.form);

    const rows = await tableRows(page);
    expect(rows[1]).toEqual(['1. Is the patient Hispanic or Latino?', 'Yes']);
    expect(rows[2]).toEqual(['2. To which of the following does the patient identify', 'n/a']);
  });

  test('height and weight are given in one line', async ({ page }) => {
    await showResults(page, MALE.form);

    const listed = await answers(page);
    expect(listed["5. What is the patient's height and weight without shoes?"]).toBe("6' 0'' and 184 lbs");
  });
});

test.describe('leaving the results', () => {
  test('Edit Responses returns to the form with the answers kept', async ({ page }) => {
    await showResults(page, FEMALE.form);

    await page.locator('#returnToCalculateButton').click();

    await expect(page.locator('#main')).toBeVisible();
    await expect(page.locator('#form-steps')).toBeVisible();
    await expect(page.locator('#results')).toBeHidden();
    await expect(page.locator('#age')).toHaveValue('50');
    await expect(page.locator('#weight')).toHaveValue('160');
    await expect(page.locator('#WhiteRace')).toBeChecked();
    await expect(page.locator('#femaleGender')).toBeChecked();
    await expect(page.locator('#last_period')).toHaveValue('2');
    await expect(page.locator('#hormonesNo')).toBeChecked();
    await expect(page.locator('#periodLabel')).toBeVisible();
    await expect(page.locator('#cigarette-section')).toBeHidden();
  });

  test('recalculating after a change shows the new result once', async ({ page }) => {
    await showResults(page, FEMALE.form);
    const before = await page.locator('#Risk5').textContent();

    await page.locator('#returnToCalculateButton').click();
    await radio(page, 'polyp', '0').click();
    await radio(page, 'family_count', '1').click();
    await calculate(page);
    await expect(page.locator('#results')).toBeVisible();

    await expect(page.locator('#Risk5')).not.toHaveText(before);
    // Nothing from the first calculation is left behind or repeated
    const rows = await tableRows(page);
    expect(rows).toHaveLength(21);
    expect(rows[13][1]).toBe('Yes');
    expect(rows[20][1]).toBe('2 or more');
    for (const id of ['#pieChart1', '#pieChart2', '#pieChart5', '#pieChart6']) {
      await expect(page.locator(`${id} svg`)).toHaveCount(1);
    }
  });

  test('changing the sex before recalculating swaps the questions that are listed', async ({ page }) => {
    await showResults(page, MALE.form);
    await page.locator('#returnToCalculateButton').click();

    await radio(page, 'gender', 'Female').click();
    await radio(page, 'period', '0').click();
    const request = await calculate(page);
    await expect(page.locator('#results')).toBeVisible();

    const sent = postedFields(request);
    expect(sent.gender).toBe('Female');
    expect(sent.period).toBe('0');
    // The answers to the questions asked only of men are not sent
    for (const name of ['cigarettes', 'smoke_age', 'smoke_now', 'smoke_quit', 'cigarettes_num']) {
      expect(sent).not.toHaveProperty(name);
    }
    const questions = (await tableRows(page)).map(([question]) => question);
    expect(questions.some((question) => question.includes('still have periods'))).toBe(true);
    expect(questions.some((question) => question.includes('100 or more cigarettes'))).toBe(false);
  });

  test('changing the sex from female to male leaves out the answers asked only of women', async ({ page }) => {
    await showResults(page, FEMALE.form);
    await page.locator('#returnToCalculateButton').click();

    await radio(page, 'gender', 'Male').click();
    await radio(page, 'cigarettes', '1').click();
    const request = await calculate(page);
    await expect(page.locator('#results')).toBeVisible();

    const sent = postedFields(request);
    expect(sent.gender).toBe('Male');
    expect(sent.cigarettes).toBe('1');
    for (const name of ['period', 'last_period', 'hormones']) {
      expect(sent).not.toHaveProperty(name);
    }
  });

  test('Start A New Assessment opens an empty form', async ({ page }) => {
    await showResults(page, MALE.form);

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
        status: 500,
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
    await expectChart(page, '#pieChart5', colourFor(result.patientLifetimeRisk, result.averageLifetimeRisk));

    await page.locator('#returnToCalculateButton').click();
    await expect(page.locator('#main')).toBeVisible();
    await expect(page.locator('#age')).toHaveValue(form.age);
  });

  test('the header and form steps stay fixed while scrolling', async ({ page }) => {
    await openCalculator(page);

    await expect(page.locator('header')).toHaveClass(/fixed/);
    await expect(page.locator('#form-steps')).toHaveClass(/fixed/);

    await page.locator('#family_cancer').scrollIntoViewIfNeeded();
    await expect(page.locator('#form-steps')).toBeInViewport();
    await expect(page.locator('#form-steps li.active')).toHaveCount(1);
  });

  test('a race notice still appears', async ({ page }) => {
    await openCalculator(page);
    await radio(page, 'hispanic', '0').click();

    await acknowledgeRaceNotice(page);
    await expect(page.locator('#hispanicYes')).toBeChecked();
  });

  test('a range notice still appears', async ({ page }) => {
    await openCalculator(page);
    await page.locator('#height_ft').fill('9');
    await page.locator('#height_ft').blur();

    await expect(page.locator('#feetModal')).toBeVisible();
    await page.locator('#foot-notice').click();
    await expect(page.locator('#feetModal')).toBeHidden();
  });
});
