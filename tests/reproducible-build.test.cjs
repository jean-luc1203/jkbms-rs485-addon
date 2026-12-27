'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {test}=require('node:test');
const root=path.join(__dirname,'..'),read=name=>fs.readFileSync(path.join(root,name),'utf8');

test('both Docker recipes consume the same integrity-locked npm graph',()=>{
  const manifest=JSON.parse(read('package.json')),lock=JSON.parse(read('package-lock.json'));
  assert.deepEqual(manifest.dependencies,lock.packages[''].dependencies);
  for(const [name,version] of Object.entries(manifest.dependencies)){
    assert.match(version,/^\d+\.\d+\.\d+$/);
    assert.equal(lock.packages['node_modules/'+name].version,version);
  }
  for(const [name,entry] of Object.entries(lock.packages)){
    if(name&&!entry.inBundle){assert.match(entry.resolved,/^https:\/\/registry\.npmjs\.org\//);assert.match(entry.integrity,/^sha(512|1)-/);}
  }
  for(const file of ['Dockerfile','standalone/Dockerfile']){
    const source=read(file);
    assert.match(source,/COPY package\.json package-lock\.json/);
    assert.match(source,/npm ci\s+\\/);
    assert.doesNotMatch(source,/&& npm install\s+\\/);
  }
  assert.match(read('standalone/Dockerfile'),/^FROM node:24-alpine$/m);
});
