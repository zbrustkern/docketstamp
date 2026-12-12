// Read-only hosted staging UX checks.
require('./check-inline.cjs')({ staging: true }).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
