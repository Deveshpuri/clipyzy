/**
 * Split maths for the desktop app.
 *
 * Re-exports `shared/segments.js`, which the Android app and the server also use. Kept as
 * a file here so `desktop/lib/segments` stays a stable import path and `pkg` resolves it
 * the same way it always did.
 */
'use strict';

module.exports = require('../../shared/segments');
