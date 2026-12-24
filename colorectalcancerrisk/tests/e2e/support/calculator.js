// Helpers for driving the calculator page the way a user does.
const fs = require('fs');
const path = require('path');
const { expect } = require('@playwright/test');

// The cases recorded from the live site; shared with the backend tests
const GOLDEN = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'golden_calculate.json'), 'utf8')
);

// The radio buttons are drawn by a styled element that follows each hidden input
function radio(page, name, value) {
  return page.locator(`input[name="${name}"][value="${value}"] + [role=radio]`).first();
}

async function openCalculator(page) {
  await page.goto('/calculator.html');
  await page.locator('#riskForm').waitFor();
}

// Choosing Hispanic, Black or Asian opens a notice that has to be acknowledged
async function acknowledgeRaceNotice(page) {
  await page.locator('#raceModal').waitFor({ state: 'visible' });
  await page.locator('#raceOkButton').click();
  await page.locator('#raceModal').waitFor({ state: 'hidden' });
}

async function chooseRace(page, form) {
  await radio(page, 'hispanic', form.hispanic).click();
  if (form.hispanic === '0') {
    await acknowledgeRaceNotice(page);
    return;
  }
  await radio(page, 'race', form.race).click();
  if (form.race !== 'White') {
    await acknowledgeRaceNotice(page);
  }
}

async function typeNumber(page, selector, value) {
  const box = page.locator(selector);
  await box.fill(value);
  await box.blur();
}

async function selectIfGiven(page, selector, value) {
  if (value !== undefined) {
    await page.locator(selector).selectOption(value);
  }
}

async function clickIfGiven(page, name, value) {
  if (value !== undefined) {
    await radio(page, name, value).click();
  }
}

// Fill in the form from the field values the server receives. A field that is
// not in the form is a question the page has turned off, so it is skipped.
async function fillForm(page, form) {
  await chooseRace(page, form);
  await page.locator('#age').selectOption(form.age);
  await radio(page, 'gender', form.gender).click();
  await typeNumber(page, '#height_ft', form.height_ft);
  await typeNumber(page, '#height_in', form.height_in);
  await typeNumber(page, '#weight', form.weight);

  await page.locator('#veg_servings').selectOption(form.veg_servings);
  await selectIfGiven(page, '#veg_amount', form.veg_amount);
  await page.locator('#moderate_months').selectOption(form.moderate_months);
  await selectIfGiven(page, '#moderate_hours', form.moderate_hours);
  await page.locator('#vigorous_months').selectOption(form.vigorous_months);
  await selectIfGiven(page, '#vigorous_hours', form.vigorous_hours);

  await radio(page, 'exam', form.exam).click();
  await clickIfGiven(page, 'polyp', form.polyp);
  await radio(page, 'aspirin', form.aspirin).click();
  await radio(page, 'non_aspirin', form.non_aspirin).click();

  await clickIfGiven(page, 'period', form.period);
  await selectIfGiven(page, '#last_period', form.last_period);
  await clickIfGiven(page, 'hormones', form.hormones);

  await radio(page, 'family_cancer', form.family_cancer).click();
  await clickIfGiven(page, 'family_count', form.family_count);

  await clickIfGiven(page, 'cigarettes', form.cigarettes);
  await selectIfGiven(page, '#firstYearSmoke', form.smoke_age);
  await clickIfGiven(page, 'smoke_now', form.smoke_now);
  await selectIfGiven(page, '#smoke_quit', form.smoke_quit);
  await selectIfGiven(page, '#cigarettes_num', form.cigarettes_num);
}

// Scrolling down pins the step bar to the top of the window, and everything below it moves up
// by the bar's height. Bring the button into view and wait for that move before clicking, so
// the click lands on the button and not on where it used to be.
async function clickFormButton(page, selector) {
  const button = page.locator(selector);
  await button.scrollIntoViewIfNeeded();
  await page.waitForFunction(
    () => window.scrollY === 0 || document.querySelector('#form-steps').classList.contains('fixed'),
  );
  await button.click();
}

// Click Calculate and hand back the request the browser sent
async function calculate(page) {
  const [request] = await Promise.all([
    page.waitForRequest((candidate) => candidate.url().endsWith('/calculate') && candidate.method() === 'POST'),
    clickFormButton(page, '#calculate'),
  ]);
  return request;
}

// The fields in a posted form, as an object (the browser sends multipart form data)
function postedFields(request) {
  const fields = {};
  const pattern = /name="([^"]+)"\r\n\r\n([^\r]*)\r\n/g;
  for (const [, name, value] of request.postData().matchAll(pattern)) {
    fields[name] = value;
  }
  return fields;
}

// How the page words the comparison of the patient with the average
function comparison(patient, average) {
  if (patient < average) return 'presented in green since it is lower than';
  if (patient > average) return 'presented in red since it is higher than';
  return 'presented in blue since it is the same as';
}

// The two sentences the results page builds from the four numbers
function expectedSentences(result) {
  const start = "Based on the information provided, the patient's estimated risk for developing colorectal cancer over ";
  const end = 'for a patient of the same age, gender, and race/ethnicity from the general US population.';
  return {
    fiveYear:
      `${start}the next 5 years is ${result.risk}%, ${comparison(result.risk, result.average5YearRisk)} ` +
      `the average risk of ${result.average5YearRisk}% (presented in blue) ${end}`,
    lifetime:
      `${start}their lifetime (to age 90) is ${result.patientLifetimeRisk}%, ` +
      `${comparison(result.patientLifetimeRisk, result.averageLifetimeRisk)} ` +
      `the average risk of ${result.averageLifetimeRisk}% (presented in blue) ${end}`,
  };
}

module.exports = {
  GOLDEN, radio, openCalculator, acknowledgeRaceNotice, chooseRace, typeNumber, fillForm, clickFormButton, calculate, postedFields,
  comparison, expectedSentences,
};
