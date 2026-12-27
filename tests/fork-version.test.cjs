'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('fork version agrees with release history and preserves integration identity', () => {
  const config = read('config.yaml');
  const version = config.match(/^version:\s+(\S+)$/m)?.[1];
  assert.match(version, /^\d+\.\d+\.\d+-gaszu\.\d+$/);
  assert.ok(read('CHANGELOG.md').startsWith('## ' + version + ' '));
  assert.ok(read('README.md').includes('Current version: ' + version));
  assert.match(config, /^slug: "smartphoton_jkbms"$/m);
  assert.match(config, /^  "1891\/tcp": 1891$/m);
  assert.equal(JSON.parse(read('repository.json')).url, 'https://github.com/gaszu/jkbms-rs485-addon/');
});
