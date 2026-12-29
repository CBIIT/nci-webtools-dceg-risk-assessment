// Helpers for driving the calculator page the way a user does.
const fs = require('fs');
const path = require('path');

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

// Both eligibility questions answered "No", which is what allows a calculation
async function answerEligibility(page) {
  await radio(page, 'cancerAndRadiationHistory', '1').click();
  await radio(page, 'geneticMakeup', '1').click();
}

// Fill in the rest of the form from the field values the server receives
async function fillForm(page, form) {
  await page.locator('#age').selectOption(form.age);
  await page.locator('#race').selectOption(form.race);
  if (form.sub_race) {
    await page.locator('#sub_race').selectOption(form.sub_race);
  }
  await radio(page, 'biopsy', form.biopsy).click();
  if (form.biopsy === '1') {
    await radio(page, 'biopsy_result', form.biopsy_result).click();
    await radio(page, 'biopsy_ah', form.biopsy_ah).click();
  }
  await radio(page, 'age_period', form.age_period).click();
  await page.locator('#childbirth_age').selectOption(form.childbirth_age);
  await radio(page, 'relatives', form.relatives).click();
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

// Click Calculate and hand back the form fields the browser actually sent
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

// A percentage as the page prints it: 2.0 is shown as "2%"
function percent(value) {
  return `${Number(value)}%`;
}

module.exports = { GOLDEN, radio, openCalculator, answerEligibility, fillForm, clickFormButton, calculate, postedFields, percent };
