// Settings for the JavaScript coverage report (monocart-coverage-reports)
const path = require('path');

module.exports = {
  name: 'BCRAT front-end coverage',
  outputDir: path.join(__dirname, '..', '..', '..', 'reports', 'e2e-coverage'),
  reports: ['v8', 'console-details', 'lcovonly', 'json-summary'],
  // Count our own scripts only: not the vendor libraries, not scripts written inside the pages
  entryFilter: (entry) => {
    const { pathname } = new URL(entry.url);
    return pathname === '/specificRat.js' || pathname.startsWith('/rat-commons/js/');
  },
};
