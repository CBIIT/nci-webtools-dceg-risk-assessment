// How the calculator form behaves before anything is sent to the server.
const { test, expect } = require('./support/fixtures');
const { radio, openCalculator, answerEligibility, fillForm, clickFormButton } = require('./support/calculator');

const REQUIRED_MESSAGE = '* This is required';

// A complete, valid set of answers
const ANSWERS = { race: 'White', age: '40', age_period: '1', childbirth_age: '1', relatives: '1', biopsy: '0' };

// Fail the test if the form is posted
async function forbidCalculation(page) {
  const posts = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/calculate')) posts.push(request.url());
  });
  return posts;
}

function optionTexts(select) {
  return select.locator('option').allTextContents();
}

test.beforeEach(async ({ page }) => {
  await openCalculator(page);
});

test.describe('when the page opens', () => {
  test('the form is shown, the results are not, and the first step is active', async ({ page }) => {
    await expect(page.locator('#main')).toBeVisible();
    await expect(page.locator('#results')).toBeHidden();
    await expect(page.locator('#form-steps li.active')).toHaveCount(1);
    await expect(page.locator('#form-steps li').first()).toHaveClass(/active/);
  });

  test('nothing is answered', async ({ page }) => {
    await expect(page.locator('#riskForm input[type=radio]:checked')).toHaveCount(0);
    await expect(page.locator('#riskForm [role=radio][aria-checked=true]')).toHaveCount(0);
    for (const id of ['#age', '#race', '#childbirth_age']) {
      await expect(page.locator(id)).toHaveValue('');
    }
  });

  test('the sub-race question is hidden and the biopsy follow-ups are off', async ({ page }) => {
    await expect(page.locator('#subRaceContainer')).toBeHidden();
    await expect(page.locator('#sub_race')).toBeDisabled();
    for (const name of ['biopsy_result', 'biopsy_ah']) {
      for (const input of await page.locator(`input[name="${name}"]`).all()) {
        await expect(input).toBeDisabled();
      }
    }
  });

  test('ages 35 to 85 are offered', async ({ page }) => {
    const ages = (await optionTexts(page.locator('#age'))).slice(1);
    expect(ages).toEqual(Array.from({ length: 51 }, (_, index) => String(35 + index)));
  });
});

test.describe('race and sub-race', () => {
  test('Hispanic asks where the patient was born', async ({ page }) => {
    await page.locator('#race').selectOption('Hispanic');

    await expect(page.locator('#subRaceContainer')).toBeVisible();
    await expect(page.locator('#sub_race')).toBeEnabled();
    await expect(page.locator('label[for=sub_race]')).toHaveText('Where was the patient born?');
    expect(await optionTexts(page.locator('#sub_race'))).toEqual(['Select', 'In the US', 'Outside the US']);
    await page.locator('#sub_race').selectOption({ label: 'Outside the US' });
    await expect(page.locator('#sub_race')).toHaveValue('Foreign Hispanic');
  });

  test('Asian American asks for the ancestry', async ({ page }) => {
    await page.locator('#race').selectOption('Asian');

    await expect(page.locator('#subRaceContainer')).toBeVisible();
    await expect(page.locator('#sub_race')).toBeEnabled();
    await expect(page.locator('label[for=sub_race]')).toHaveText("What is the patient's ancestry/ethnic background?");
    expect(await optionTexts(page.locator('#sub_race'))).toEqual([
      'Select', 'Chinese', 'Filipino', 'Hawaiian', 'Pacific Islander', 'Japanese', 'Other Asian',
    ]);
    await page.locator('#sub_race').selectOption({ label: 'Pacific Islander' });
    await expect(page.locator('#sub_race')).toHaveValue('Islander');
  });

  for (const label of ['White', 'Black/African American', 'American Indian or Alaskan Native', 'Unknown']) {
    test(`${label} hides the sub-race question again`, async ({ page }) => {
      await page.locator('#race').selectOption('Asian');
      await page.locator('#sub_race').selectOption('Chinese');

      await page.locator('#race').selectOption({ label });

      await expect(page.locator('#subRaceContainer')).toBeHidden();
      await expect(page.locator('#sub_race')).toBeDisabled();
      await expect(page.locator('#sub_race')).toHaveValue('');
    });
  }

  test('American Indian or Alaskan Native and Unknown are both sent as "Other"', async ({ page }) => {
    await page.locator('#race').selectOption({ label: 'American Indian or Alaskan Native' });
    await expect(page.locator('#race')).toHaveValue('Other');
    await page.locator('#race').selectOption({ label: 'Unknown' });
    await expect(page.locator('#race')).toHaveValue('Other');
  });
});

test.describe('biopsy questions', () => {
  async function expectFollowUps(page, enabled) {
    for (const name of ['biopsy_result', 'biopsy_ah']) {
      for (const input of await page.locator(`input[name="${name}"]`).all()) {
        await (enabled ? expect(input).toBeEnabled() : expect(input).toBeDisabled());
      }
      for (const option of await page.locator(`[aria-labelledby=${name}Label] [role=radio]`).all()) {
        await expect(option).toHaveAttribute('aria-disabled', String(!enabled));
      }
    }
  }

  test('"Yes" turns the two follow-up questions on', async ({ page }) => {
    await radio(page, 'biopsy', '1').click();
    await expectFollowUps(page, true);

    await radio(page, 'biopsy_result', '2').click();
    await radio(page, 'biopsy_ah', '1.82').click();
    await expect(page.locator('#breastBiopsiesCountLessThan0')).toBeChecked();
    await expect(page.locator('#hadAhYes')).toBeChecked();
  });

  for (const [label, value] of [['No', '0'], ['Unknown', '99']]) {
    test(`"${label}" turns them off again`, async ({ page }) => {
      await radio(page, 'biopsy', '1').click();
      await expectFollowUps(page, true);

      await radio(page, 'biopsy', value).click();
      await expectFollowUps(page, false);
    });
  }

  test('a follow-up question that is off cannot be answered', async ({ page }) => {
    await radio(page, 'biopsy', '0').click();
    await radio(page, 'biopsy_result', '1').click({ force: true });
    await expect(page.locator('#breastBiopsiesCount1')).not.toBeChecked();
  });
});

test.describe('required answers', () => {
  test('Calculate on an empty form marks the first question and sends nothing', async ({ page }) => {
    const posts = await forbidCalculation(page);

    await clickFormButton(page, '#calculate');

    const alerts = page.locator('#riskForm [role=alert]');
    await expect(alerts).toHaveCount(1);
    await expect(alerts).toContainText(REQUIRED_MESSAGE);
    await expect(page.locator('#questionAndAnswers1')).toHaveClass(/borderError/);
    await expect(page.locator('#results')).toBeHidden();
    expect(posts).toEqual([]);
  });

  test('answering the marked question clears its message', async ({ page }) => {
    await clickFormButton(page, '#calculate');
    await expect(page.locator('#questionAndAnswers1 [role=alert]')).toBeVisible();

    await radio(page, 'cancerAndRadiationHistory', '1').click();

    await expect(page.locator('#questionAndAnswers1 [role=alert]')).toHaveCount(0);
    await expect(page.locator('#questionAndAnswers1')).not.toHaveClass(/borderError/);
  });

  test('each unanswered question is marked in turn', async ({ page }) => {
    const posts = await forbidCalculation(page);
    await answerEligibility(page);

    // Leave one answer out at a time and expect its question to be the one marked
    const steps = [
      ['age', async () => page.locator('#age').selectOption(ANSWERS.age)],
      ['race', async () => page.locator('#race').selectOption(ANSWERS.race)],
      ['biopsy', async () => radio(page, 'biopsy', '1').click()],
      ['biopsy_result', async () => radio(page, 'biopsy_result', '1').click()],
      ['biopsy_ah', async () => radio(page, 'biopsy_ah', '1.0').click()],
      ['age_period', async () => radio(page, 'age_period', ANSWERS.age_period).click()],
      ['childbirth_age', async () => page.locator('#childbirth_age').selectOption(ANSWERS.childbirth_age)],
    ];
    for (const [name, answer] of steps) {
      await clickFormButton(page, '#calculate');
      const marked = page.locator('#riskForm .borderError');
      await expect(marked).toHaveCount(1);
      await expect(marked.locator(`[name="${name}"]`).first()).toBeAttached();
      await expect(marked.locator('[role=alert]')).toContainText(REQUIRED_MESSAGE);
      await answer();
    }
    // Only "relatives" is left
    await clickFormButton(page, '#calculate');
    await expect(page.locator('#riskForm .borderError [name="relatives"]').first()).toBeAttached();
    expect(posts).toEqual([]);
  });

  test('Asian American without an ancestry is not sent', async ({ page }) => {
    const posts = await forbidCalculation(page);
    await answerEligibility(page);
    await fillForm(page, { ...ANSWERS, race: 'Asian' });

    await clickFormButton(page, '#calculate');

    await expect(page.locator('#riskForm .borderError #sub_race')).toBeAttached();
    await expect(page.locator('#results')).toBeHidden();
    expect(posts).toEqual([]);
  });
});

test.describe('eligibility stops', () => {
  function changeAnswer(page, name, value) {
    return radio(page, name, value).click();
  }

  const stops = [
    {
      title: 'a history of breast cancer',
      name: 'cancerAndRadiationHistory',
      dialog: '#womanWithCancerDialog',
      ok: '#okButtonCancerHistory',
      yesInput: '#cancerAndRadiationHistoryYes',
      text: 'This tool cannot accurately calculate breast cancer risk for women with a medical history',
    },
    {
      title: 'a BRCA mutation',
      name: 'geneticMakeup',
      dialog: '#hasBRCAMutation',
      ok: '#okButtonMutationBRCA',
      yesInput: '#geneticMakeupYes',
      text: 'Other tools may be more appropriate for women with known mutations',
    },
  ];

  for (const stop of stops) {
    test(`${stop.title} shows the stop message and turns the form off`, async ({ page }) => {
      await radio(page, stop.name, '0').click();

      await expect(page.locator(stop.dialog)).toBeVisible();
      await expect(page.locator(stop.dialog)).toContainText(stop.text);
      await expect(page.locator('#calculate')).toBeDisabled();
      await expect(page.locator('#age')).toBeDisabled();
      await expect(page.locator('#reset')).toBeEnabled();

      await page.locator(stop.ok).click();

      await expect(page.locator(stop.dialog)).toBeHidden();
      // Only the question that caused the stop can be changed
      await expect(page.locator(stop.yesInput)).toBeEnabled();
      await expect(page.locator(stop.yesInput)).toBeChecked();
      // and it is not announced as unavailable to screen readers
      for (const option of await page.locator(`input[name="${stop.name}"] + [role=radio]`).all()) {
        await expect(option).toHaveAttribute('aria-disabled', 'false');
      }
      await expect(page.locator(`#${stop.name}Label`)).toHaveAttribute('aria-disabled', 'false');
      await expect(page.locator('#biopsyLabel')).toHaveAttribute('aria-disabled', 'true');
      await expect(page.locator('#age')).toBeDisabled();
      await expect(page.locator('#calculate')).toBeDisabled();
    });

    test(`changing the answer about ${stop.title} to "No" turns the form back on`, async ({ page }) => {
      await radio(page, stop.name, '0').click();
      await page.locator(stop.ok).click();
      await expect(page.locator(stop.dialog)).toBeHidden();

      await changeAnswer(page, stop.name, '1');

      await expect(page.locator('#age')).toBeEnabled();
      await expect(page.locator('#race')).toBeEnabled();
      await expect(page.locator('#calculate')).toBeEnabled();
      // Questions that depend on other answers stay off
      await expect(page.locator('#sub_race')).toBeDisabled();
      await expect(page.locator('#breastBiopsiesCount1')).toBeDisabled();
    });
  }

  test('an unknown BRCA status does not stop the form', async ({ page }) => {
    await radio(page, 'geneticMakeup', '2').click();
    await expect(page.locator('#hasBRCAMutation')).toBeHidden();
    await expect(page.locator('#age')).toBeEnabled();
    await expect(page.locator('#calculate')).toBeEnabled();
  });

  test('the form comes back with the biopsy follow-ups and sub-race still on', async ({ page }) => {
    await radio(page, 'geneticMakeup', '1').click();
    await fillForm(page, { ...ANSWERS, race: 'Hispanic', sub_race: 'US Hispanic', biopsy: '1', biopsy_result: '1', biopsy_ah: '1.0' });

    await radio(page, 'cancerAndRadiationHistory', '0').click();
    await page.locator('#okButtonCancerHistory').click();
    await expect(page.locator('#womanWithCancerDialog')).toBeHidden();
    await changeAnswer(page, 'cancerAndRadiationHistory', '1');

    await expect(page.locator('#sub_race')).toBeEnabled();
    await expect(page.locator('#sub_race')).toHaveValue('US Hispanic');
    await expect(page.locator('#breastBiopsiesCount1')).toBeEnabled();
    await expect(page.locator('#hadAhUnknown')).toBeEnabled();
  });
});

test.describe('reset', () => {
  test('clears every answer and turns the dependent questions off', async ({ page }) => {
    await answerEligibility(page);
    await fillForm(page, { ...ANSWERS, race: 'Asian', sub_race: 'Japanese', biopsy: '1', biopsy_result: '2', biopsy_ah: '.93' });

    await clickFormButton(page, '#reset');

    await expect(page.locator('#riskForm input[type=radio]:checked')).toHaveCount(0);
    await expect(page.locator('#riskForm [role=radio][aria-checked=true]')).toHaveCount(0);
    for (const id of ['#age', '#race', '#childbirth_age', '#sub_race']) {
      await expect(page.locator(id)).toHaveValue('');
    }
    await expect(page.locator('#sub_race')).toBeDisabled();
    await expect(page.locator('#breastBiopsiesCount1')).toBeDisabled();
    await expect(page.locator('#hadAhYes')).toBeDisabled();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('clears the required messages', async ({ page }) => {
    await clickFormButton(page, '#calculate');
    await expect(page.locator('#riskForm .borderError')).toHaveCount(1);

    await clickFormButton(page, '#reset');

    await expect(page.locator('#riskForm .borderError')).toHaveCount(0);
    await expect(page.locator('#riskForm [role=alert]:visible')).toHaveCount(0);
  });

  test('turns the form back on after an eligibility stop', async ({ page }) => {
    await radio(page, 'cancerAndRadiationHistory', '0').click();
    await page.locator('#okButtonCancerHistory').click();
    await expect(page.locator('#age')).toBeDisabled();

    await clickFormButton(page, '#reset');

    await expect(page.locator('#age')).toBeEnabled();
    await expect(page.locator('#calculate')).toBeEnabled();
    await expect(page.locator('#cancerAndRadiationHistoryYes')).not.toBeChecked();
  });
});

test.describe('keyboard use of the radio groups', () => {
  const group = (page) => page.locator('[aria-labelledby=age_periodLabel] [role=radio]');

  test('Space chooses the focused answer', async ({ page }) => {
    await group(page).nth(0).focus();
    await page.keyboard.press('Space');

    await expect(group(page).nth(0)).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#age7To11')).toBeChecked();
  });

  test('the arrow keys move the choice and wrap around', async ({ page }) => {
    await group(page).nth(0).focus();

    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#age12To13')).toBeChecked();
    await expect(group(page).nth(1)).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#ageGt14')).toBeChecked();

    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#age7To11')).toBeChecked();

    await page.keyboard.press('ArrowUp');
    await expect(page.locator('#ageGt14')).toBeChecked();

    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#age12To13')).toBeChecked();

    // Exactly one answer is marked as chosen, and it is the one that can be tabbed to
    await expect(page.locator('[aria-labelledby=age_periodLabel] [role=radio][aria-checked=true]')).toHaveCount(1);
    await expect(group(page).nth(1)).toHaveAttribute('tabindex', '0');
    await expect(group(page).nth(0)).toHaveAttribute('tabindex', '-1');
  });

  test('keys do nothing on a question that is off', async ({ page }) => {
    await radio(page, 'biopsy', '0').click();
    const first = page.locator('[aria-labelledby=biopsy_resultLabel] [role=radio]').first();
    await first.focus();
    await page.keyboard.press('Space');
    await expect(page.locator('#breastBiopsiesCount1')).not.toBeChecked();
  });
});

test.describe('form steps', () => {
  test('there is one step for each section', async ({ page }) => {
    await expect(page.locator('#form-steps li')).toHaveCount(3);
    await expect(page.locator('#form-steps a.step-node')).toHaveText(['1', '2', '3']);
    await expect(page.locator('#riskForm h2.sectionTitle')).toHaveText([
      'Patient Eligibility Reminder', 'Demographics', 'Patient & Family History',
    ]);
  });

  test('clicking a step makes it active and scrolls to its section', async ({ page }) => {
    await page.locator('#form-steps').getByRole('link', { name: 'Patient & Family History' }).click();

    await expect(page.locator('#form-steps li').nth(2)).toHaveClass(/active/);
    await expect(page.locator('#form-steps li.active')).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBeGreaterThan(0);
    await expect(page.locator('#PatientAndFamilyHistorySecitonTitle')).toBeInViewport();
  });

  test('clicking the first step goes back to the top', async ({ page }) => {
    await page.locator('#form-steps a.step-node').nth(2).click();
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBeGreaterThan(0);

    await page.locator('#form-steps a.step-node').nth(0).click();

    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBe(0);
    await expect(page.locator('#form-steps li').first()).toHaveClass(/active/);
  });

  test('scrolling through the form moves the active step', async ({ page }) => {
    await page.locator('#relativesLabel').scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 4000);

    await expect(page.locator('#form-steps li').first()).not.toHaveClass(/active/);
    await expect(page.locator('#form-steps li.active')).toHaveCount(1);
  });
});
