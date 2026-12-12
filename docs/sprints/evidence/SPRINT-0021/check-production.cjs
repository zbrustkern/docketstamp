// Read-only hosted production UX checks.
require('./check-inline.cjs')({ staging: false }).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
