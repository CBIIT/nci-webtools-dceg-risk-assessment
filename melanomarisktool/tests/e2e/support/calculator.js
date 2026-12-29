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

// Answering that the patient is not non-Hispanic white opens a notice that has
// to be acknowledged
async function acknowledgeRaceNotice(page) {
  await page.locator('#raceModal').waitFor({ state: 'visible' });
  await page.locator('#okButtonRace').click();
  await page.locator('#raceModal').waitFor({ state: 'hidden' });
}

async function chooseRace(page, value) {
  await radio(page, 'race', value).click();
  if (value === '1') {
    await acknowledgeRaceNotice(page);
  }
}

// The questions in the order they appear on the page
const QUESTIONS = ['region', 'gender', 'complexion', 'sunburn', 'tan', 'big-moles', 'small-moles', 'freckling', 'damage'];

// Fill in the form from the field values the server receives. A field that is
// not in the form is a question the other sex is asked, so it is skipped.
async function fillForm(page, form) {
  await chooseRace(page, form.race);
  await page.locator('#age').selectOption(form.age);
  for (const name of QUESTIONS) {
    if (form[name] !== undefined) {
      await radio(page, name, form[name]).click();
    }
  }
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

// The sentence the results page builds from the result
function expectedSentence(result) {
  const people = result.gender === 'male' ? 'men' : 'women';
  return (
    "Based on the information provided, the patient's estimated risk for developing melanoma over the next 5 years " +
    `is ${result.risk}%. A risk of ${result.risk}% means that out of 1,000 white ${people} with these characteristics ` +
    `living in the ${result.regionKey} region, ${result.ratio} will be expected to develop melanoma in the next 5 years.`
  );
}

module.exports = {
  GOLDEN, radio, openCalculator, acknowledgeRaceNotice, chooseRace, fillForm, clickFormButton, calculate, postedFields, expectedSentence,
};
