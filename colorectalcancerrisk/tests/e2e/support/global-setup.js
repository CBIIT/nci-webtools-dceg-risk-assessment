// Start every run with an empty coverage cache
const { MCR } = require('monocart-coverage-reports');
const coverageOptions = require('./coverage-options');

module.exports = async () => {
  MCR(coverageOptions).cleanCache();
};
