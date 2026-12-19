'use strict';

const fs = require('fs');

// Atomically refuse any existing directory entry, including dangling links.
module.exports = function writeNew(path, data) {
  fs.writeFileSync(path, data, {flag:'wx', mode:0o600});
};
