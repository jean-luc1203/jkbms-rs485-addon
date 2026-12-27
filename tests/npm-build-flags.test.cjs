'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

for (const file of ['Dockerfile', 'standalone/Dockerfile']) {
  test(file + ' uses npm-12-compatible install and native rebuild flags', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.doesNotMatch(source, /--(?:unsafe-perm|build-from-source)\b/);
    assert.match(source, /&& npm install\s+\\/);
    assert.match(source, /&& npm_config_build_from_source=true npm rebuild @serialport\/bindings-cpp\s+\\/);
    assert.ok(source.indexOf('npm rebuild @serialport/bindings-cpp') < source.indexOf('apk del --no-cache --purge .build-dependencies'));
  });
}
