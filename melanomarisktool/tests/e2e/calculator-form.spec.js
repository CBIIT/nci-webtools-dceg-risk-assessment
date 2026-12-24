// How the calculator form behaves before anything is sent to the server.
const { test, expect } = require('./support/fixtures');
const { GOLDEN, radio, openCalculator, acknowledgeRaceNotice, fillForm, clickFormButton } = require('./support/calculator');

const REQUIRED_MESSAGE = '* This is required';

const MALE = GOLDEN.cases.find((entry) => entry.form.gender === 'Male' && entry.form.race === '0').form;
const FEMALE = GOLDEN.cases.find((entry) => entry.form.gender === 'Female' && entry.form.race === '0').form;

const FOR_MEN = ['sunburn', 'big-moles', 'damage'];
const FOR_WOMEN = ['tan'];
const FOR_BOTH = ['complexion', 'small-moles', 'freckling'];

// Record any attempt to post the form
function watchCalculations(page) {
  const posts = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/calculate')) posts.push(request.url());
  });
  return posts;
}

async function expectRadiosOff(page, name, off = true) {
  for (const input of await page.locator(`input[name="${name}"]`).all()) {
    await (off ? expect(input).toBeDisabled() : expect(input).toBeEnabled());
  }
}

// The text of the answers to a question, without the invisible soft hyphens
async function answerTexts(page, name) {
  const texts = await page.locator(`input[name="${name}"] + [role=radio]`).allInnerTexts();
  return texts.map((text) => text.replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim());
}

// Everything up to and including the patient's sex
async function answerDemographics(page, gender) {
  await radio(page, 'race', '0').click();
  await page.locator('#age').selectOption('40');
  await radio(page, 'region', 'central').click();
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
    await expect(page.locator('#age')).toHaveValue('');
  });

  test('only the Demographics section is shown', async ({ page }) => {
    await expect(page.locator('#demo-section')).toBeVisible();
    for (const id of ['#skin', '#skin-section', '#physical', '#physical-section']) {
      await expect(page.locator(id)).toBeHidden();
    }
    for (const name of [...FOR_BOTH, ...FOR_MEN, ...FOR_WOMEN]) {
      await expectRadiosOff(page, name);
    }
  });

  test('the steps for the hidden sections cannot be used yet', async ({ page }) => {
    for (const id of ['#step2_number', '#step2_name', '#step3_number', '#step3_name']) {
      await expect(page.locator(id)).toHaveAttribute('aria-disabled', 'true');
      await expect(page.locator(id)).toHaveAttribute('href', '');
    }
  });

  test('ages 20 to 70 are offered', async ({ page }) => {
    const ages = (await page.locator('#age option').allTextContents()).slice(1);
    expect(ages).toEqual(Array.from({ length: 51 }, (_, index) => String(20 + index)));
  });
});

test.describe('race', () => {
  test('"No" to non-Hispanic white shows a notice and turns the form off while it is open', async ({ page }) => {
    await radio(page, 'race', '1').click();

    await expect(page.locator('#raceModal')).toBeVisible();
    await expect(page.locator('#raceModal')).toContainText('Data on non-whites are sparse');
    await expect(page.locator('#age')).toBeDisabled();
    await expect(page.locator('#calculate')).toBeDisabled();
    await expect(page.locator('#map')).toHaveClass(/image_disabled/);
    await expect(page.locator('#state-listing')).toHaveClass(/disabled/);
  });

  test('after the notice the form is on again and the answer is kept', async ({ page }) => {
    await radio(page, 'race', '1').click();
    await acknowledgeRaceNotice(page);

    await expect(page.locator('#notNonHispanicWhiteRadioButton')).toBeChecked();
    await expect(page.locator('#age')).toBeEnabled();
    await expect(page.locator('#calculate')).toBeEnabled();
    await expect(page.locator('#map')).not.toHaveClass(/image_disabled/);
    await expect(page.locator('#state-listing')).not.toHaveClass(/disabled/);
  });

  test('"Yes" shows no notice', async ({ page }) => {
    await radio(page, 'race', '0').click();

    await expect(page.locator('#nonHispanicWhiteRace')).toBeChecked();
    // The notice opens half a second after the click
    await page.waitForTimeout(800);
    await expect(page.locator('#raceModal')).toBeHidden();
    await expect(page.locator('#age')).toBeEnabled();
  });

  test('the sections that are still hidden stay off after the notice', async ({ page }) => {
    await radio(page, 'race', '1').click();
    await acknowledgeRaceNotice(page);

    await expect(page.locator('#skin-section')).toBeHidden();
    await expect(page.locator('#physical-section')).toBeHidden();
  });
});

test.describe('region', () => {
  for (const [value, id] of [['north', '#northern'], ['central', '#central'], ['south', '#south']]) {
    test(`"${value}" can be chosen`, async ({ page }) => {
      await radio(page, 'region', value).click();
      await expect(page.locator(id)).toBeChecked();
      await expect(page.locator('input[name=region]:checked')).toHaveCount(1);
    });
  }

  test('the map is shown beside the question', async ({ page }) => {
    await expect(page.locator('#map')).toBeVisible();
    await expect(page.locator('#map')).toHaveAttribute('alt', /three distinct areas/);
  });

  test('"View state listings by area" lists the states of each region', async ({ page }) => {
    await page.locator('#state-listing').click();

    const listing = page.locator('#mapModal');
    await expect(listing).toBeVisible();
    await expect(listing).toContainText('Northern United States: Washington, Oregon, Montana');
    await expect(listing).toContainText('Central United States: Northern California, Idaho');
    await expect(listing).toContainText('Southern United States: Southern California, Nevada');

    await listing.locator('button.close').click();
    await expect(listing).toBeHidden();
    await expect(page.locator('#age')).toBeEnabled();
  });

  test('Enter on the state listing link opens it and turns the form off meanwhile', async ({ page }) => {
    await page.locator('#state-listing').focus();
    await page.keyboard.press('Enter');

    await expect(page.locator('#mapModal')).toBeVisible();
    await expect(page.locator('#age')).toBeDisabled();

    await page.locator('#mapModal button.close').click();
    await expect(page.locator('#mapModal')).toBeHidden();
    await expect(page.locator('#age')).toBeEnabled();
    await expect(page.locator('#state-listing')).toBeFocused();
  });
});

test.describe('choosing the sex', () => {
  test('Male shows the two sections with the questions for men', async ({ page }) => {
    await answerDemographics(page, 'Male');

    for (const id of ['#skin', '#skin-section', '#physical', '#physical-section']) {
      await expect(page.locator(id)).toBeVisible();
    }
    for (const id of ['#sunburnQuestion', '#large_moles', '#solar-damage-answer']) {
      await expect(page.locator(id)).toBeVisible();
    }
    await expect(page.locator('#tanQuestion')).toBeHidden();
    for (const name of [...FOR_BOTH, ...FOR_MEN]) {
      await expectRadiosOff(page, name, false);
    }
    await expectRadiosOff(page, 'tan');
  });

  test('Female shows the two sections with the question for women', async ({ page }) => {
    await answerDemographics(page, 'Female');

    for (const id of ['#skin', '#skin-section', '#physical', '#physical-section']) {
      await expect(page.locator(id)).toBeVisible();
    }
    await expect(page.locator('#tanQuestion')).toBeVisible();
    for (const id of ['#sunburnQuestion', '#large_moles', '#solar-damage-answer']) {
      await expect(page.locator(id)).toBeHidden();
    }
    for (const name of [...FOR_BOTH, ...FOR_WOMEN]) {
      await expectRadiosOff(page, name, false);
    }
    for (const name of FOR_MEN) {
      await expectRadiosOff(page, name);
    }
  });

  test('the small-mole answers are worded for the sex chosen', async ({ page }) => {
    await answerDemographics(page, 'Male');
    expect(await answerTexts(page, 'small-moles')).toEqual(['Fewer than seven', 'Seven to sixteen', 'Seventeen or more']);

    await radio(page, 'gender', 'Female').click();
    expect(await answerTexts(page, 'small-moles')).toEqual(['Fewer than five', 'Five to eleven', 'Twelve or more']);
  });

  test('the freckling pictures are the ones for the sex chosen', async ({ page }) => {
    await answerDemographics(page, 'Male');
    await expect(page.locator('#mildFreckling')).toHaveAttribute('src', 'rat-commons/images/mild-freckling-enlarge.jpg');
    await expect(page.locator('#moderateFreckling')).toHaveAttribute('src', 'rat-commons/images/moderate-freckling-enlarge.jpg');
    await expect(page.locator('#severeFreckling')).toHaveAttribute('src', 'rat-commons/images/severe-freckling-enlarge.jpg');

    await radio(page, 'gender', 'Female').click();
    await expect(page.locator('#mildFreckling')).toHaveAttribute('src', 'rat-commons/images/few-freckling-female.jpg');
    await expect(page.locator('#moderateFreckling')).toHaveAttribute('src', 'rat-commons/images/moderate-freckling-female.jpg');
    await expect(page.locator('#severeFreckling')).toHaveAttribute('src', 'rat-commons/images/many-freckling-female.jpg');
  });

  test('the pictures load', async ({ page }) => {
    await answerDemographics(page, 'Female');
    for (const id of ['#mildFreckling', '#moderateFreckling', '#severeFreckling', '#map']) {
      await expect.poll(() => page.locator(id).evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
    }
    await radio(page, 'gender', 'Male').click();
    for (const id of ['#mildFreckling', '#moderateFreckling', '#severeFreckling', '#solar-damage']) {
      await expect.poll(() => page.locator(id).evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
    }
  });

  test('the steps for the two new sections can be used', async ({ page }) => {
    await answerDemographics(page, 'Male');

    for (const id of ['#step2_number', '#step2_name', '#step3_number', '#step3_name']) {
      await expect(page.locator(id)).toHaveAttribute('aria-disabled', 'false');
    }
    await expect(page.locator('#step2_number')).toHaveAttribute('href', '#skin-section');
    await expect(page.locator('#step3_number')).toHaveAttribute('href', '#physical-section');
  });

  test('changing the sex swaps the questions and only the new ones are sent', async ({ page }) => {
    await fillForm(page, MALE);
    await radio(page, 'gender', 'Female').click();

    await expect(page.locator('#tanQuestion')).toBeVisible();
    await expect(page.locator('#sunburnQuestion')).toBeHidden();
    for (const name of FOR_MEN) {
      await expectRadiosOff(page, name);
    }
    await expectRadiosOff(page, 'tan', false);
    // The answers both sexes are asked are kept
    await expect(page.locator(`input[name="complexion"][value="${MALE.complexion}"]`)).toBeChecked();
    await expect(page.locator(`input[name="freckling"][value="${MALE.freckling}"]`)).toBeChecked();
  });
});

test.describe('pictures', () => {
  test.beforeEach(async ({ page }) => {
    await answerDemographics(page, 'Male');
  });

  const PICTURES = [
    ['#mildFreckling', 'Mild Freckling', 'mild-freckling-enlarge.jpg'],
    ['#moderateFreckling', 'Moderate Freckling', 'moderate-freckling-enlarge.jpg'],
    ['#severeFreckling', 'Severe Freckling', 'severe-freckling-enlarge.jpg'],
    ['#solar-damage', 'Severe Solar Damage', 'solar-damage-enlarge.jpg'],
  ];

  for (const [image, title, file] of PICTURES) {
    test(`"Enlarge" under ${title} opens the picture with its title`, async ({ page }) => {
      await page.locator(image).locator('xpath=..').getByText('Enlarge').click();

      await expect(page.locator('#pictureModal')).toBeVisible();
      await expect(page.locator('#pictureModal #text')).toHaveText(title);
      await expect(page.locator('#pictureModal #image')).toHaveAttribute('src', new RegExp(`${file}$`));
      await expect(page.locator('#age')).toBeDisabled();

      await page.locator('#pictureModal button.close').click();
      await expect(page.locator('#pictureModal')).toBeHidden();
      await expect(page.locator('#age')).toBeEnabled();
      await expectRadiosOff(page, 'tan');
      await expectRadiosOff(page, 'damage', false);
    });
  }

  test('clicking a freckling picture does not choose its answer', async ({ page }) => {
    // Recorded as the page behaves today: the pictures have a click handler left
    // from an earlier layout that finds nothing to click. Answers are chosen with
    // the options under the pictures.
    await page.locator('#moderateFreckling').click();
    await expect(page.locator('input[name=freckling]:checked')).toHaveCount(0);

    await radio(page, 'freckling', '2').click();
    await expect(page.locator('#moderateFrecklingAnswer')).toBeChecked();
  });

  test('Enter on a freckling answer with a picture opens that picture', async ({ page }) => {
    await page.locator('#mildFrecklingAnswer + [role=radio]').focus();
    await page.keyboard.press('Enter');

    await expect(page.locator('#pictureModal')).toBeVisible();
    await expect(page.locator('#pictureModal #text')).toHaveText('Mild Freckling');

    await page.locator('#pictureModal button.close').click();
    await expect(page.locator('#pictureModal')).toBeHidden();
    await expect(page.locator('#mildFrecklingAnswer + [role=radio]')).toBeFocused();
  });
});

test.describe('keyboard use of the radio groups', () => {
  test('Space and the arrow keys work in an ordinary group', async ({ page }) => {
    const group = page.locator('[aria-labelledby=location] [role=radio]');
    await group.nth(0).focus();
    await page.keyboard.press('Space');
    await expect(page.locator('#northern')).toBeChecked();

    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#central')).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#south')).toBeChecked();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#northern')).toBeChecked();
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('#south')).toBeChecked();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#central')).toBeChecked();

    await expect(page.locator('[aria-labelledby=location] [role=radio][aria-checked=true]')).toHaveCount(1);
    await expect(group.nth(1)).toHaveAttribute('tabindex', '0');
  });

  test('the arrow keys move through the freckling answers and wrap around', async ({ page }) => {
    await answerDemographics(page, 'Female');
    const answer = (id) => page.locator(`#${id} + [role=radio]`);

    await answer('absentFrecklingAnswer').focus();
    await page.keyboard.press('Space');
    await expect(page.locator('#absentFrecklingAnswer')).toBeChecked();

    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#mildFrecklingAnswer')).toBeChecked();
    await expect(answer('mildFrecklingAnswer')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#moderateFrecklingAnswer')).toBeChecked();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#severeFrecklingAnswer')).toBeChecked();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#absentFrecklingAnswer')).toBeChecked();
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('#severeFrecklingAnswer')).toBeChecked();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#moderateFrecklingAnswer')).toBeChecked();

    await expect(page.locator('#newFrecklePictures [role=radio][aria-checked=true]')).toHaveCount(1);
    await expect(answer('moderateFrecklingAnswer')).toHaveAttribute('tabindex', '0');
  });

  test('keys do nothing on a question that is off', async ({ page }) => {
    // A question that is off is hidden and cannot take focus, so the key is sent straight to the answer
    const pressSpaceOn = (locator) =>
      locator.evaluate((element) => $(element).trigger($.Event('keydown', { which: 32, keyCode: 32 })));
    const first = page.locator('#sunburnYes + [role=radio]');

    await answerDemographics(page, 'Female');
    await expect(page.locator('#sunburnYes')).toBeDisabled();
    await pressSpaceOn(first);
    await expect(first).not.toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#sunburnYes')).not.toBeChecked();

    // The same key selects the answer once the question is on, so the check above is a real one
    await radio(page, 'gender', 'Male').click();
    await expect(page.locator('#sunburnYes')).toBeEnabled();
    await pressSpaceOn(first);
    await expect(first).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#sunburnYes')).toBeChecked();
  });
});

test.describe('required answers', () => {
  test('Calculate on an empty form marks the first question and sends nothing', async ({ page }) => {
    const posts = watchCalculations(page);

    await clickFormButton(page, '#calculate');

    const alerts = page.locator('#riskForm [role=alert]');
    await expect(alerts).toHaveCount(1);
    await expect(alerts).toContainText(REQUIRED_MESSAGE);
    await expect(page.locator('#riskForm .borderError [name="race"]').first()).toBeAttached();
    await expect(page.locator('#results')).toBeHidden();
    expect(posts).toEqual([]);
  });

  test('answering the marked question clears its message', async ({ page }) => {
    await clickFormButton(page, '#calculate');
    await expect(page.locator('#riskForm .borderError')).toHaveCount(1);

    await radio(page, 'race', '0').click();

    await expect(page.locator('#riskForm .borderError [name="race"]')).toHaveCount(0);
  });

  for (const [title, gender, names] of [
    ['a man', 'Male', ['complexion', 'sunburn', 'big-moles', 'small-moles', 'freckling', 'damage']],
    ['a woman', 'Female', ['complexion', 'tan', 'small-moles', 'freckling']],
  ]) {
    test(`each unanswered question for ${title} is marked in turn`, async ({ page }) => {
      const posts = watchCalculations(page);
      await answerDemographics(page, gender);

      for (const name of names) {
        await clickFormButton(page, '#calculate');
        const marked = page.locator('#riskForm .borderError');
        await expect(marked).toHaveCount(1);
        await expect(marked.locator(`[name="${name}"]`).first()).toBeAttached();
        await expect(marked.locator('[role=alert]')).toContainText(REQUIRED_MESSAGE);
        await radio(page, name, '0').click();
      }
      expect(posts).toEqual([]);

      // With the last question answered the form is sent
      const sending = page.waitForRequest((request) => request.url().endsWith('/calculate'));
      await clickFormButton(page, '#calculate');
      await sending;
      await expect(page.locator('#results')).toBeVisible();
    });
  }

  test('the age and the region are required too', async ({ page }) => {
    const posts = watchCalculations(page);
    await radio(page, 'race', '0').click();

    await clickFormButton(page, '#calculate');
    await expect(page.locator('#riskForm .borderError #age')).toBeAttached();

    await page.locator('#age').selectOption('33');
    await clickFormButton(page, '#calculate');
    await expect(page.locator('#riskForm .borderError [name="region"]').first()).toBeAttached();

    await radio(page, 'region', 'south').click();
    await clickFormButton(page, '#calculate');
    await expect(page.locator('#riskForm .borderError [name="gender"]').first()).toBeAttached();
    expect(posts).toEqual([]);
  });
});

test.describe('reset', () => {
  test('clears every answer and hides the two later sections', async ({ page }) => {
    await fillForm(page, MALE);

    await clickFormButton(page, '#reset');

    await expect(page.locator('#riskForm input[type=radio]:checked')).toHaveCount(0);
    await expect(page.locator('#riskForm [role=radio][aria-checked=true]')).toHaveCount(0);
    await expect(page.locator('#age')).toHaveValue('');
    for (const id of ['#skin', '#skin-section', '#physical', '#physical-section']) {
      await expect(page.locator(id)).toBeHidden();
    }
    await expect(page.locator('#form-steps li').first()).toHaveClass(/active/);
    for (const id of ['#step2_number', '#step2_name', '#step3_number', '#step3_name']) {
      await expect(page.locator(id)).toHaveAttribute('aria-disabled', 'true');
    }
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('clears the required message of an unanswered question', async ({ page }) => {
    await clickFormButton(page, '#calculate');
    await expect(page.locator('#riskForm .borderError')).toHaveCount(1);
    await expect(page.locator('#riskForm [role=alert]')).toContainText(REQUIRED_MESSAGE);

    await clickFormButton(page, '#reset');

    await expect(page.locator('#riskForm .borderError')).toHaveCount(0);
    await expect(page.locator('#riskForm [role=alert]:visible')).toHaveCount(0);

    // The marking comes back when Calculate is clicked on the empty form again
    await clickFormButton(page, '#calculate');
    await expect(page.locator('#riskForm .borderError')).toHaveCount(1);
  });

  test('the form can be filled in again afterwards', async ({ page }) => {
    await fillForm(page, MALE);
    await clickFormButton(page, '#reset');

    await fillForm(page, FEMALE);

    await expect(page.locator('#tanQuestion')).toBeVisible();
    await expect(page.locator('#sunburnQuestion')).toBeHidden();
    await expect(page.locator(`input[name="tan"][value="${FEMALE.tan}"]`)).toBeChecked();
  });
});

test.describe('form steps', () => {
  test('there is one step for each section', async ({ page }) => {
    await expect(page.locator('#form-steps li')).toHaveCount(3);
    await expect(page.locator('#form-steps a.step-node')).toHaveText(['1', '2', '3']);
    await expect(page.locator('#riskForm h2.sectionTitle')).toHaveText([
      'Demographics', 'Skin Characteristics', 'Physical Exam',
    ]);
  });

  test('clicking a step makes it active and scrolls to its section', async ({ page }) => {
    await answerDemographics(page, 'Male');

    await page.locator('#step3_name').click();

    await expect(page.locator('#form-steps li').nth(2)).toHaveClass(/active/);
    await expect(page.locator('#form-steps li.active')).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBeGreaterThan(0);
    await expect(page.locator('#physical')).toBeInViewport();
  });

  test('clicking the first step goes back to the top', async ({ page }) => {
    await answerDemographics(page, 'Male');
    await page.locator('#step3_number').click();
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBeGreaterThan(0);

    await page.locator('#form-steps a.step-node').nth(0).click();

    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBe(0);
    await expect(page.locator('#form-steps li').first()).toHaveClass(/active/);
  });

  test('scrolling through the form moves the active step', async ({ page }) => {
    await answerDemographics(page, 'Male');
    await page.locator('#solar-damage-answer').scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 4000);

    await expect(page.locator('#form-steps li').first()).not.toHaveClass(/active/);
    await expect(page.locator('#form-steps li.active')).toHaveCount(1);
  });
});
