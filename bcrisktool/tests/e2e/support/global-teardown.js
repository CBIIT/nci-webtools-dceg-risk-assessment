// Merge the coverage every test added, write the reports, and apply the limit
const { MCR } = require('monocart-coverage-reports');
const coverageOptions = require('./coverage-options');

// The lowest acceptable coverage, in percent, over all counted files.
// Branches, functions and lines are reported but have no limit: part of the
// shared rat-commons code is only used by the other tools or by other browsers.
const MINIMUM = { statements: 80 };

// The limit only makes sense for a run of every test, so it fails the run in CI
// (or with E2E_ENFORCE_COVERAGE=1). Elsewhere, where one file is often run on
// its own, it is printed as a warning.
const ENFORCE = Boolean(process.env.CI || process.env.E2E_ENFORCE_COVERAGE);

module.exports = async () => {
  const results = await MCR(coverageOptions).generate();
  if (!results) {
    throw new Error('No JavaScript coverage was collected.');
  }
  const failures = Object.entries(MINIMUM)
    .filter(([measure, minimum]) => results.summary[measure].pct < minimum)
    .map(([measure, minimum]) => `${measure} ${results.summary[measure].pct}% is under the required ${minimum}%`);
  if (failures.length > 0) {
    const message = `JavaScript coverage is too low: ${failures.join('; ')}`;
    if (ENFORCE) {
      throw new Error(message);
    }
    console.warn(`Warning: ${message} (not enforced outside CI)`);
  }
};
