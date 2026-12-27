'use strict';
// Exercise the same community generator as both production Dockerfiles.
// Use an isolated temporary output; the reference flow stays immutable.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const source = path.join(root, 'rootfs/etc/node-red/flows.json');
const generator = path.join(root, 'rootfs/etc/node-red/issue166-apply.cjs');
const manifest = path.join(root, 'community-versions.json');
function readEffectiveCommunityFlow() {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'jkbms-community-flow-'));
  const dest=path.join(temp,'flows.json');
  try {
    execFileSync(process.execPath,[generator,source,dest,'--manifest',manifest],{stdio:'pipe'});
    return JSON.parse(fs.readFileSync(dest,'utf8'));
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
}
module.exports={readEffectiveCommunityFlow};
