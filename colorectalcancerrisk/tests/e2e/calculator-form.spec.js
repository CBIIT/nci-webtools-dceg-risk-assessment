// How the calculator form behaves before anything is sent to the server.
const { test, expect } = require('./support/fixtures');
const { GOLDEN, radio, openCalculator, acknowledgeRaceNotice, typeNumber, fillForm, clickFormButton } = require('./support/calculator');

const REQUIRED_MESSAGE = '* This is required';

const MALE = GOLDEN.cases.find((entry) => entry.form.gender === 'Male' && entry.form.smoke_quit).form;
const FEMALE = GOLDEN.cases.find((entry) => entry.form.gender === 'Female' && entry.form.hormones).form;

// Record any attempt to post the form
function watchCalculations(page) {
  const posts = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/calculate')) posts.push(request.url());
  });
  return posts;
}

function optionTexts(select) {
  return select.locator('option').allTextContents();
}

async function expectRadiosOff(page, name, off = true) {
  for (const input of await page.locator(`input[name="${name}"]`).all()) {
    await (off ? expect(input).toBeDisabled() : expect(input).toBeEnabled());
  }
}

// A height or weight box that can be typed in
function expectBoxOn(page, selector) {
  return expect(page.locator(selector)).toBeEnabled();
}

async function chooseSex(page, gender) {
  await radio(page, 'hispanic', '1').click();
  await radio(page, 'gender', gender).click();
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
    for (const id of ['#age', '#veg_servings', '#moderate_months', '#vigorous_months', '#height_ft', '#height_in', '#weight']) {
      await expect(page.locator(id)).toHaveValue('');
    }
  });

  test('the questions that depend on another answer are off', async ({ page }) => {
    for (const id of ['#veg_amount', '#moderate_hours', '#vigorous_hours']) {
      await expect(page.locator(id)).toBeDisabled();
    }
    await expectRadiosOff(page, 'polyp');
    await expectRadiosOff(page, 'family_count');
  });

  test('the questions for one sex only are hidden until the sex is known', async ({ page }) => {
    await expect(page.locator('#periodLabel')).toBeHidden();
    await expect(page.locator('#cigarette-section')).toBeHidden();
    await expect(page.locator('#different')).toHaveClass(/maleOnlyStep/);
  });

  test('ages 45 to 85 are offered', async ({ page }) => {
    const ages = (await optionTexts(page.locator('#age'))).slice(1);
    expect(ages).toEqual(Array.from({ length: 41 }, (_, index) => String(45 + index)));
  });
});

test.describe('ethnicity and race', () => {
  const NOTICES = {
    hispanic: 'If your patient is Hispanic/Latino, this tool can still estimate his/her risk',
    Black: 'If your patient is black/African American, this tool can still estimate his/her risk',
    Asian: 'If your patient is Asian American/Pacific Islander, this tool can still estimate his/her risk',
  };

  test('Hispanic shows a notice and turns the form off while it is open', async ({ page }) => {
    await radio(page, 'hispanic', '0').click();

    await expect(page.locator('#raceModal')).toBeVisible();
    await expect(page.locator('#raceModalParagraph1')).toContainText(NOTICES.hispanic);
    await expect(page.locator('#raceModalParagraph1')).toContainText('the results may be less accurate');
    await expect(page.locator('#age')).toBeDisabled();
    await expect(page.locator('#height_ft')).toBeDisabled();
    await expect(page.locator('#calculate')).toBeDisabled();
  });

  test('after the Hispanic notice the form is on again and the race question is off', async ({ page }) => {
    await radio(page, 'hispanic', '0').click();
    await acknowledgeRaceNotice(page);

    await expect(page.locator('#hispanicYes')).toBeChecked();
    await expect(page.locator('#age')).toBeEnabled();
    await expectBoxOn(page, '#height_ft');
    await expect(page.locator('#calculate')).toBeEnabled();
    await expectRadiosOff(page, 'race');
    await expect(page.locator('#race')).toHaveAttribute('aria-disabled', 'true');
  });

  test('changing the answer to "No" turns the race question back on', async ({ page }) => {
    await radio(page, 'hispanic', '0').click();
    await acknowledgeRaceNotice(page);

    await radio(page, 'hispanic', '1').click();

    await expect(page.locator('#raceModal')).toBeHidden();
    await expectRadiosOff(page, 'race', false);
    await expect(page.locator('#hispanicNo')).toBeChecked();
  });

  for (const [race, input] of [['Black', '#BlackRace'], ['Asian', '#AsianRace']]) {
    test(`${race} shows its own notice and keeps the answer`, async ({ page }) => {
      await radio(page, 'hispanic', '1').click();
      await radio(page, 'race', race).click();

      await expect(page.locator('#raceModal')).toBeVisible();
      await expect(page.locator('#raceModalParagraph1')).toContainText(NOTICES[race]);
      await expect(page.locator('#age')).toBeDisabled();

      await page.locator('#raceOkButton').click();

      await expect(page.locator('#raceModal')).toBeHidden();
      await expect(page.locator(input)).toBeChecked();
      await expect(page.locator('#age')).toBeEnabled();
      await expectRadiosOff(page, 'race', false);
    });
  }

  test('White shows no notice', async ({ page }) => {
    await radio(page, 'hispanic', '1').click();
    await radio(page, 'race', 'White').click();

    await expect(page.locator('#WhiteRace')).toBeChecked();
    // The notices open half a second after the click
    await page.waitForTimeout(800);
    await expect(page.locator('#raceModal')).toBeHidden();
    await expect(page.locator('#age')).toBeEnabled();
  });

  test('the questions that were off stay off after a notice', async ({ page }) => {
    await radio(page, 'hispanic', '1').click();
    await radio(page, 'race', 'Black').click();
    await acknowledgeRaceNotice(page);

    for (const id of ['#veg_amount', '#moderate_hours', '#vigorous_hours']) {
      await expect(page.locator(id)).toBeDisabled();
    }
    await expectRadiosOff(page, 'polyp');
    await expectRadiosOff(page, 'family_count');
  });

  // Closing a notice turns the whole form back on, then turns off again each
  // question whose parent answer does not call for it.
  for (const [label, value] of [['No', '1'], ["Doesn't know", '2']]) {
    test(`the polyp question stays off after a notice when the exam answer is "${label}"`, async ({ page }) => {
      await radio(page, 'exam', value).click();

      await radio(page, 'hispanic', '0').click();
      await acknowledgeRaceNotice(page);

      await expectRadiosOff(page, 'polyp');
    });
  }

  test('a woman\'s follow-up questions keep their state after a notice', async ({ page }) => {
    await radio(page, 'hispanic', '1').click();
    await radio(page, 'gender', 'Female').click();
    await radio(page, 'period', '1').click();
    await page.locator('#last_period').selectOption('1');

    await radio(page, 'race', 'Asian').click();
    await acknowledgeRaceNotice(page);

    await expect(page.locator('#last_period')).toBeEnabled();
    await expectRadiosOff(page, 'hormones');

    await page.locator('#last_period').selectOption('2');
    await radio(page, 'race', 'Black').click();
    await acknowledgeRaceNotice(page);
    await expectRadiosOff(page, 'hormones', false);

    await radio(page, 'period', '0').click();
    await radio(page, 'race', 'Asian').click();
    await acknowledgeRaceNotice(page);
    await expect(page.locator('#last_period')).toBeDisabled();
    await expectRadiosOff(page, 'hormones');
  });

  test('a man\'s cigarette questions keep their state after a notice', async ({ page }) => {
    await page.locator('#age').selectOption('60');
    await radio(page, 'hispanic', '1').click();
    await radio(page, 'gender', 'Male').click();
    await radio(page, 'cigarettes', '1').click();

    await radio(page, 'race', 'Black').click();
    await acknowledgeRaceNotice(page);

    await expect(page.locator('#firstYearSmoke')).toBeDisabled();
    await expectRadiosOff(page, 'smoke_now');
    await expect(page.locator('#cigarettes_num')).toBeDisabled();

    await radio(page, 'cigarettes', '0').click();
    await page.locator('#firstYearSmoke').selectOption('20');
    await radio(page, 'smoke_now', '1').click();
    await radio(page, 'race', 'Asian').click();
    await acknowledgeRaceNotice(page);

    await expect(page.locator('#firstYearSmoke')).toBeEnabled();
    await expectRadiosOff(page, 'smoke_now', false);
    await expect(page.locator('#cigarettes_num')).toBeEnabled();
    await expect(page.locator('#smoke_quit')).toBeDisabled();
  });

  test('the questions that were on stay on after a notice', async ({ page }) => {
    await page.locator('#veg_servings').selectOption('3.5');
    await page.locator('#vigorous_months').selectOption('4');
    await radio(page, 'exam', '0').click();
    await radio(page, 'family_cancer', '1').click();

    await radio(page, 'hispanic', '0').click();
    await acknowledgeRaceNotice(page);

    await expect(page.locator('#veg_amount')).toBeEnabled();
    await expect(page.locator('#vigorous_hours')).toBeEnabled();
    await expect(page.locator('#moderate_hours')).toBeDisabled();
    await expectRadiosOff(page, 'polyp', false);
    await expectRadiosOff(page, 'family_count', false);
  });
});

test.describe('height and weight', () => {
  const LIMITS = [
    { field: '#height_ft', modal: '#feetModal', ok: '#foot-notice', low: '2', high: '9', edges: ['3', '8'], text: 'greater than or equal to 3 and less than 9 feet' },
    { field: '#height_in', modal: '#inchesModal', ok: '#inch-notice', low: '-1', high: '12', edges: ['0', '11'], text: 'greater than or equal to 0 and less than 12 inches' },
    { field: '#weight', modal: '#weightModal', ok: '#weight-notice', low: '49', high: '701', edges: ['50', '700'], text: 'greater than or equal to 50 and less than 701 pounds' },
  ];

  for (const limit of LIMITS) {
    for (const value of [limit.low, limit.high]) {
      test(`${value} in ${limit.field} shows the range notice`, async ({ page }) => {
        await page.locator(limit.field).fill(value);
        await page.locator(limit.field).blur();

        await expect(page.locator(limit.modal)).toBeVisible();
        await expect(page.locator(`${limit.modal} .information_text`)).toContainText(limit.text);
        await expect(page.locator('#age')).toBeDisabled();
        await expect(page.locator('#calculate')).toBeDisabled();

        await page.locator(limit.ok).click();

        await expect(page.locator(limit.modal)).toBeHidden();
        await expect(page.locator('#age')).toBeEnabled();
        await expectBoxOn(page, limit.field);
        // The value is left for the user to correct
        await expect(page.locator(limit.field)).toHaveValue(value);
      });
    }

    test(`${limit.edges.join(' and ')} are accepted in ${limit.field}`, async ({ page }) => {
      for (const value of limit.edges) {
        await page.locator(limit.field).fill(value);
        await page.locator(limit.field).blur();
        await page.waitForTimeout(800);
        await expect(page.locator(limit.modal)).toBeHidden();
        await expect(page.locator('#age')).toBeEnabled();
      }
    });
  }

  test('the boxes are not marked as unavailable after a notice has been closed', async ({ page }) => {
    await page.locator('#weight').fill('49');
    await page.locator('#weight').blur();
    await expect(page.locator('#weightModal')).toBeVisible();
    await expect(page.locator('#weight')).toHaveAttribute('aria-disabled', 'true');
    await page.locator('#weight-notice').click();
    await expect(page.locator('#weightModal')).toBeHidden();

    for (const id of ['#height_ft', '#height_in', '#weight']) {
      await expectBoxOn(page, id);
      await expect(page.locator(id)).not.toHaveAttribute('aria-disabled');
    }
    await expect(page.locator('#heightWeightLbsQuestion')).not.toHaveAttribute('aria-disabled', 'true');
    await page.locator('#weight').fill('150');
    await expect(page.locator('#weight')).toHaveValue('150');
  });

  test('the three boxes are one group named by the visible question', async ({ page }) => {
    const group = page.getByRole('group', { name: 'What is the patient\'s height and weight without shoes?' });
    await expect(group).toHaveCount(1);
    for (const id of ['#height_ft', '#height_in', '#weight']) {
      await expect(group.locator(id)).toHaveCount(1);
    }
    await expect(group.locator('input')).toHaveCount(3);
    // Each box keeps its own name
    await expect(group.getByRole('spinbutton', { name: 'height feet' })).toHaveCount(1);
    await expect(group.getByRole('spinbutton', { name: 'height inches' })).toHaveCount(1);
    await expect(group.getByRole('spinbutton', { name: 'weight in pounds' })).toHaveCount(1);
  });

  test('an empty box shows no notice', async ({ page }) => {
    await page.locator('#weight').focus();
    await page.locator('#weight').blur();
    await page.waitForTimeout(800);
    await expect(page.locator('#weightModal')).toBeHidden();
  });
});

test.describe('questions that depend on another answer', () => {
  const SELECTS = [
    { title: 'how much vegetables', parent: '#veg_servings', child: '#veg_amount', on: '1.5', off: '0' },
    { title: 'hours of moderate activity', parent: '#moderate_months', child: '#moderate_hours', on: '3', off: '0' },
    { title: 'hours of vigorous activity', parent: '#vigorous_months', child: '#vigorous_hours', on: '12', off: '0' },
  ];

  for (const { title, parent, child, on, off } of SELECTS) {
    test(`${title} is asked only when ${parent} is not zero`, async ({ page }) => {
      await page.locator(parent).selectOption(on);
      await expect(page.locator(child)).toBeEnabled();

      await page.locator(parent).selectOption(off);
      await expect(page.locator(child)).toBeDisabled();

      await page.locator(parent).selectOption(on);
      await expect(page.locator(child)).toBeEnabled();
    });
  }

  test('the polyp question is asked only after an exam', async ({ page }) => {
    await radio(page, 'exam', '0').click();
    await expectRadiosOff(page, 'polyp', false);
    await radio(page, 'polyp', '0').click();
    await expect(page.locator('#polypYes')).toBeChecked();

    for (const value of ['1', '2']) {
      await radio(page, 'exam', value).click();
      await expectRadiosOff(page, 'polyp');
      await expect(page.locator('#polyp')).toHaveAttribute('aria-disabled', 'true');
      await radio(page, 'exam', '0').click();
      await expectRadiosOff(page, 'polyp', false);
    }
  });

  test('the number of relatives is asked only when there is a family history', async ({ page }) => {
    await radio(page, 'family_cancer', '1').click();
    await expectRadiosOff(page, 'family_count', false);
    await radio(page, 'family_count', '1').click();
    await expect(page.locator('#familyCountNo')).toBeChecked();

    await page.locator('#familyCancerNo + [role=radio]').click();
    await expectRadiosOff(page, 'family_count');
    await page.locator('#familyCancerYes + [role=radio]').click();
    await expectRadiosOff(page, 'family_count', false);
    await page.locator('#familyCancerUnknown + [role=radio]').click();
    await expectRadiosOff(page, 'family_count');
  });

  test('a question that is off cannot be answered', async ({ page }) => {
    await radio(page, 'exam', '1').click();
    await radio(page, 'polyp', '0').click({ force: true });
    await expect(page.locator('#polypYes')).not.toBeChecked();
  });
});

test.describe('questions for women', () => {
  test.beforeEach(async ({ page }) => {
    await chooseSex(page, 'Female');
  });

  test('the period questions are shown and the cigarette section is not', async ({ page }) => {
    await expect(page.locator('#periodLabel')).toBeVisible();
    await expect(page.locator('#cigarette-section')).toBeHidden();
    await expect(page.locator('#different')).toHaveClass(/maleOnlyStep/);
    await expect(page.locator('#last_period')).toBeDisabled();
    await expectRadiosOff(page, 'hormones');
  });

  test('"No" to still having periods asks when the last one was', async ({ page }) => {
    await radio(page, 'period', '1').click();
    await expect(page.locator('#last_period')).toBeEnabled();
    await expectRadiosOff(page, 'hormones');
  });

  test('hormones are asked only when the last period was two or more years ago', async ({ page }) => {
    await radio(page, 'period', '1').click();

    await page.locator('#last_period').selectOption('2');
    await expectRadiosOff(page, 'hormones', false);

    for (const value of ['0', '1']) {
      await page.locator('#last_period').selectOption(value);
      await expectRadiosOff(page, 'hormones');
    }
  });

  test('"Yes" to still having periods turns the follow-ups off again', async ({ page }) => {
    await radio(page, 'period', '1').click();
    await page.locator('#last_period').selectOption('2');
    await radio(page, 'hormones', '0').click();

    await radio(page, 'period', '0').click();

    await expect(page.locator('#last_period')).toBeDisabled();
    await expectRadiosOff(page, 'hormones');
  });

  test('changing to male swaps the sections', async ({ page }) => {
    await radio(page, 'gender', 'Male').click();

    await expect(page.locator('#periodLabel')).toBeHidden();
    await expect(page.locator('#cigarette-section')).toBeVisible();
    await expect(page.locator('#different')).not.toHaveClass(/maleOnlyStep/);
  });
});

test.describe('questions for men', () => {
  test.beforeEach(async ({ page }) => {
    await page.locator('#age').selectOption('60');
    await chooseSex(page, 'Male');
  });

  async function expectSmokingFollowUps(page, { startAge, smokeNow, quit, number }) {
    await (startAge ? expect(page.locator('#firstYearSmoke')).toBeEnabled() : expect(page.locator('#firstYearSmoke')).toBeDisabled());
    await expectRadiosOff(page, 'smoke_now', !smokeNow);
    await (quit ? expect(page.locator('#smoke_quit')).toBeEnabled() : expect(page.locator('#smoke_quit')).toBeDisabled());
    await (number ? expect(page.locator('#cigarettes_num')).toBeEnabled() : expect(page.locator('#cigarettes_num')).toBeDisabled());
  }

  test('the cigarette section is shown, with its follow-ups off', async ({ page }) => {
    await expect(page.locator('#cigarette-section')).toBeVisible();
    await expect(page.locator('#periodLabel')).toBeHidden();
    await expect(page.locator('#form-steps li:visible')).toHaveCount(5);
    await expectSmokingFollowUps(page, { startAge: false, smokeNow: false, quit: false, number: false });
  });

  test('"Yes" to 100 cigarettes asks for the starting age only', async ({ page }) => {
    await radio(page, 'cigarettes', '0').click();
    await expectSmokingFollowUps(page, { startAge: true, smokeNow: false, quit: false, number: false });
  });

  test('a starting age turns on the remaining questions', async ({ page }) => {
    await radio(page, 'cigarettes', '0').click();
    await page.locator('#firstYearSmoke').selectOption('20');
    await expectSmokingFollowUps(page, { startAge: true, smokeNow: true, quit: false, number: true });

    await radio(page, 'smoke_now', '0').click();
    await expectSmokingFollowUps(page, { startAge: true, smokeNow: true, quit: true, number: true });

    await radio(page, 'smoke_now', '1').click();
    await expectSmokingFollowUps(page, { startAge: true, smokeNow: true, quit: false, number: true });
  });

  test('"Never smoked cigarettes regularly" turns the remaining questions off', async ({ page }) => {
    await radio(page, 'cigarettes', '0').click();
    await page.locator('#firstYearSmoke').selectOption('20');
    await radio(page, 'smoke_now', '0').click();

    await page.locator('#firstYearSmoke').selectOption('0');

    await expectSmokingFollowUps(page, { startAge: true, smokeNow: false, quit: false, number: false });
  });

  for (const [label, value] of [['No', '1'], ["Don't know", '2']]) {
    test(`"${label}" to 100 cigarettes turns every follow-up off`, async ({ page }) => {
      await radio(page, 'cigarettes', '0').click();
      await page.locator('#firstYearSmoke').selectOption('20');
      await radio(page, 'smoke_now', '0').click();

      await radio(page, 'cigarettes', value).click();

      await expectSmokingFollowUps(page, { startAge: false, smokeNow: false, quit: false, number: false });
    });
  }

  test('the starting ages offered stop at the patient\'s age', async ({ page }) => {
    const ages = await optionTexts(page.locator('#firstYearSmoke'));
    expect(ages.at(-1)).toBe('60');
    expect(ages.slice(2)).toEqual(Array.from({ length: 49 }, (_, index) => String(12 + index)));

    await page.locator('#age').selectOption('47');
    expect((await optionTexts(page.locator('#firstYearSmoke'))).at(-1)).toBe('49');

    await page.locator('#age').selectOption('85');
    expect((await optionTexts(page.locator('#firstYearSmoke'))).at(-1)).toBe('85');
  });

  test('the quitting ages offered run from the starting age to the patient\'s age', async ({ page }) => {
    await radio(page, 'cigarettes', '0').click();
    await page.locator('#firstYearSmoke').selectOption('30');
    await radio(page, 'smoke_now', '0').click();

    expect(await optionTexts(page.locator('#smoke_quit'))).toEqual([
      'Select', ...Array.from({ length: 31 }, (_, index) => String(30 + index)),
    ]);

    await page.locator('#firstYearSmoke').selectOption('55');
    expect(await optionTexts(page.locator('#smoke_quit'))).toEqual(['Select', '55', '56', '57', '58', '59', '60']);
  });

  test('changing to female swaps the sections', async ({ page }) => {
    await radio(page, 'gender', 'Female').click();

    await expect(page.locator('#cigarette-section')).toBeHidden();
    await expect(page.locator('#periodLabel')).toBeVisible();
    await expect(page.locator('#form-steps li:visible')).toHaveCount(4);
  });
});

test.describe('required answers', () => {
  test('Calculate on an empty form marks the first question and sends nothing', async ({ page }) => {
    const posts = watchCalculations(page);

    await clickFormButton(page, '#calculate');

    const alerts = page.locator('#riskForm [role=alert]');
    await expect(alerts).toHaveCount(1);
    await expect(alerts).toContainText(REQUIRED_MESSAGE);
    await expect(page.locator('#riskForm .borderError [name="hispanic"]').first()).toBeAttached();
    await expect(page.locator('#results')).toBeHidden();
    expect(posts).toEqual([]);
  });

  test('answering the marked question clears its message', async ({ page }) => {
    await clickFormButton(page, '#calculate');
    await expect(page.locator('#riskForm .borderError')).toHaveCount(1);

    await radio(page, 'hispanic', '1').click();

    await expect(page.locator('#riskForm .borderError [name="hispanic"]')).toHaveCount(0);
  });

  for (const [title, form] of [['a man', MALE], ['a woman', FEMALE]]) {
    test(`each question left out for ${title} is marked and nothing is sent`, async ({ page }) => {
      const posts = watchCalculations(page);
      await fillForm(page, form);

      // The questions answered with a drop-down list: clear one at a time
      const selects = ['age', 'veg_servings', 'moderate_months', 'vigorous_months'];
      for (const name of selects) {
        const select = page.locator(`#riskForm select[name="${name}"]`);
        const answer = await select.inputValue();
        await select.selectOption('');

        await clickFormButton(page, '#calculate');

        const marked = page.locator('#riskForm .borderError');
        await expect(marked).toHaveCount(1);
        await expect(marked.locator(`[name="${name}"]`)).toBeAttached();
        await expect(marked.locator('[role=alert]')).toContainText(REQUIRED_MESSAGE);
        await select.selectOption(answer);
        await expect(page.locator('#riskForm .borderError')).toHaveCount(0);
      }
      await expect(page.locator('#results')).toBeHidden();
      expect(posts).toEqual([]);
    });
  }

  test('a missing weight is marked and nothing is sent', async ({ page }) => {
    const posts = watchCalculations(page);
    await fillForm(page, FEMALE);
    await page.locator('#weight').fill('');

    await clickFormButton(page, '#calculate');

    await expect(page.locator('#riskForm .borderError #weight')).toBeAttached();
    await expect(page.locator('#riskForm .borderError [role=alert]')).toContainText(REQUIRED_MESSAGE);
    expect(posts).toEqual([]);
  });

  test('a man who has smoked must give a starting age', async ({ page }) => {
    const posts = watchCalculations(page);
    await fillForm(page, { ...MALE, smoke_age: undefined, smoke_now: undefined, smoke_quit: undefined, cigarettes_num: undefined });

    await clickFormButton(page, '#calculate');

    await expect(page.locator('#riskForm .borderError #firstYearSmoke')).toBeAttached();
    expect(posts).toEqual([]);
  });

  test('a woman without periods must say when the last one was', async ({ page }) => {
    const posts = watchCalculations(page);
    await fillForm(page, { ...FEMALE, last_period: undefined, hormones: undefined });

    await clickFormButton(page, '#calculate');

    await expect(page.locator('#riskForm .borderError #last_period')).toBeAttached();
    expect(posts).toEqual([]);
  });
});

test.describe('reset', () => {
  test('clears every answer and turns the dependent questions off', async ({ page }) => {
    await fillForm(page, MALE);

    await clickFormButton(page, '#reset');

    await expect(page.locator('#riskForm input[type=radio]:checked')).toHaveCount(0);
    await expect(page.locator('#riskForm [role=radio][aria-checked=true]')).toHaveCount(0);
    for (const id of ['#age', '#veg_servings', '#moderate_months', '#vigorous_months', '#height_ft', '#height_in', '#weight']) {
      await expect(page.locator(id)).toHaveValue('');
    }
    for (const id of ['#veg_amount', '#moderate_hours', '#vigorous_hours']) {
      await expect(page.locator(id)).toBeDisabled();
    }
    await expectRadiosOff(page, 'polyp');
    await expectRadiosOff(page, 'family_count');
    await expect(page.locator('#cigarette-section')).toBeHidden();
    await expect(page.locator('#different')).toHaveClass(/maleOnlyStep/);
    await expect(page.locator('#form-steps li').first()).toHaveClass(/active/);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('turns the vegetable amount question off', async ({ page }) => {
    await page.locator('#veg_servings').selectOption('3.5');
    await page.locator('#moderate_months').selectOption('3');
    await expect(page.locator('#veg_amount')).toBeEnabled();

    await clickFormButton(page, '#reset');

    await expect(page.locator('#veg_servings')).toHaveValue('');
    await expect(page.locator('#moderate_hours')).toBeDisabled();
    await expect(page.locator('#veg_amount')).toBeDisabled();
  });

  test('turns the race question back on after a Hispanic answer', async ({ page }) => {
    await radio(page, 'hispanic', '0').click();
    await acknowledgeRaceNotice(page);
    await expectRadiosOff(page, 'race');

    await clickFormButton(page, '#reset');

    await expect(page.locator('#hispanicYes')).not.toBeChecked();
    await expect(page.locator('#WhiteRace')).toBeEnabled();
  });

  test('clears the required messages', async ({ page }) => {
    await clickFormButton(page, '#calculate');
    await expect(page.locator('#riskForm .borderError')).toHaveCount(1);

    await clickFormButton(page, '#reset');

    await expect(page.locator('#riskForm .borderError')).toHaveCount(0);
    await expect(page.locator('#riskForm [role=alert]:visible')).toHaveCount(0);
  });
});

test.describe('keyboard use of the radio groups', () => {
  const group = (page) => page.locator('[aria-labelledby=exam] [role=radio]');

  test('Space chooses the focused answer', async ({ page }) => {
    await group(page).nth(0).focus();
    await page.keyboard.press('Space');

    await expect(group(page).nth(0)).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#colonSigmoidoscopyYes')).toBeChecked();
  });

  test('the arrow keys move the choice and wrap around', async ({ page }) => {
    await group(page).nth(0).focus();

    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#colonSigmoidoscopyNo')).toBeChecked();
    await expect(group(page).nth(1)).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#colonSigmoidoscopyUnknown')).toBeChecked();

    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#colonSigmoidoscopyYes')).toBeChecked();

    await page.keyboard.press('ArrowUp');
    await expect(page.locator('#colonSigmoidoscopyUnknown')).toBeChecked();

    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#colonSigmoidoscopyNo')).toBeChecked();

    await expect(page.locator('[aria-labelledby=exam] [role=radio][aria-checked=true]')).toHaveCount(1);
    await expect(group(page).nth(1)).toHaveAttribute('tabindex', '0');
    await expect(group(page).nth(0)).toHaveAttribute('tabindex', '-1');
  });

  test('keys do nothing on a question that is off', async ({ page }) => {
    await radio(page, 'exam', '1').click();
    const first = page.locator('[aria-labelledby=polyp] [role=radio]').first();
    await first.focus();
    await page.keyboard.press('Space');
    await expect(page.locator('#polypYes')).not.toBeChecked();
  });
});

test.describe('form steps', () => {
  test('there is one step for each section', async ({ page }) => {
    await expect(page.locator('#form-steps li')).toHaveCount(5);
    await expect(page.locator('#form-steps a.step-node')).toHaveText(['1', '2', '3', '4', '5']);
    await expect(page.locator('#riskForm h2.sectionTitle')).toHaveText([
      'Demographics', 'Diet & Physical Activity', 'Medical History', 'Family History', 'Cigarette Usage',
    ]);
  });

  test('the fifth step is shown for men only', async ({ page }) => {
    await expect(page.locator('#form-steps li:visible')).toHaveCount(4);
    await chooseSex(page, 'Male');
    await expect(page.locator('#form-steps li:visible')).toHaveCount(5);
    await radio(page, 'gender', 'Female').click();
    await expect(page.locator('#form-steps li:visible')).toHaveCount(4);
  });

  test('clicking a step makes it active and scrolls to its section', async ({ page }) => {
    await page.locator('#form-steps').getByRole('link', { name: 'Medical History' }).click();

    await expect(page.locator('#form-steps li').nth(2)).toHaveClass(/active/);
    await expect(page.locator('#form-steps li.active')).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBeGreaterThan(0);
    await expect(page.locator('#historySectionTtile')).toBeInViewport();
  });

  test('clicking the first step goes back to the top', async ({ page }) => {
    await page.locator('#form-steps a.step-node').nth(3).click();
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBeGreaterThan(0);

    await page.locator('#form-steps a.step-node').nth(0).click();

    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBe(0);
    await expect(page.locator('#form-steps li').first()).toHaveClass(/active/);
  });

  test('scrolling through the form moves the active step', async ({ page }) => {
    await page.locator('#family_cancer').scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 4000);

    await expect(page.locator('#form-steps li').first()).not.toHaveClass(/active/);
    await expect(page.locator('#form-steps li.active')).toHaveCount(1);
  });
});
