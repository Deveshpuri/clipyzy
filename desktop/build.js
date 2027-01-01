/**
 * Packages the desktop app and stops it opening a console window.
 *
 *   npm run build                      -> dist/SplitVideo-free.exe
 *   npm run build -- dist/Other.exe    -> another name
 *   npm run build -- --console         -> keep the console, for debugging
 *
 * An existing file is never overwritten.
 */
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const keepConsole = args.includes('--console');
const output = path.resolve(__dirname, args.find((a) => !a.startsWith('--')) || 'dist/SplitVideo-free.exe');

if (fs.existsSync(output)) {
  console.error(`${output} already exists. Move it, or pass another name.`);
  process.exit(1);
}

execFileSync(
  process.execPath,
  [require.resolve('@yao-pkg/pkg/lib-es5/bin.js'), '.', '--targets', 'node18-win-x64', '--output', output],
  { cwd: __dirname, stdio: 'inherit' }
);

if (!keepConsole) {
  // A Windows executable records whether it wants a console in its PE header:
  // subsystem 3 = console, 2 = windowed. Only that field is changed.
  const fd = fs.openSync(output, 'r+');
  const header = Buffer.alloc(4096);
  fs.readSync(fd, header, 0, header.length, 0);
  const pe = header.readUInt32LE(0x3c);
  const at = pe + 24 + 68;
  if (header.toString('latin1', pe, pe + 2) !== 'PE' || header.readUInt16LE(at) !== 3) {
    throw new Error('Unexpected executable header; left as a console app.');
  }
  fs.writeSync(fd, Buffer.from([2, 0]), 0, 2, at);
  fs.closeSync(fd);
}

console.log(`Built ${output}`);
