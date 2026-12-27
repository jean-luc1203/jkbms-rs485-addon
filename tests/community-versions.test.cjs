'use strict';
// Fail the build if a community source changes without tracking its revision.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.join(__dirname,'..');
const manifest=require('../community-versions.json');
test('unreleased community stage records all runtime modules and exact content fingerprints',()=>{
    assert.equal(manifest.schema,1);
    assert(Number.isInteger(manifest.development_stage)&&manifest.development_stage>=6);
    assert.match(manifest.status,/unreleased development candidate/);
    const dir='rootfs/etc/node-red/community';
    for(const name of fs.readdirSync(path.join(root,dir)).filter(x=>x.endsWith('.cjs')))
        assert(manifest.files[dir+'/'+name],name);
    assert(manifest.files['rootfs/etc/node-red/issue166-apply.cjs']);
    for(const [file,revision] of Object.entries(manifest.files)) {
        assert(Number.isInteger(revision.last_changed_stage)&&revision.last_changed_stage>0);
        assert(revision.last_changed_stage<=manifest.development_stage);
        assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex'),
            revision.sha256,'Update stage and checksum for '+file);
    }
});
