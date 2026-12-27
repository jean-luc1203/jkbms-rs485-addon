// Integration smoke test: execute the REAL Legacy init-nodered script against
// an isolated fake /config tree. No Docker, HAOS, user files, MQTT or BMS needed.
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const digest=value=>createHash('sha256').update(value).digest('hex');

const root=path.join(__dirname,'..');
const initPath=path.join(root,'rootfs/etc/s6-overlay/s6-rc.d/init-nodered/run');
const {readEffectiveCommunityFlow}=require('./helpers/effective-flow.cjs');
const addonConfig=fs.readFileSync(path.join(root,'config.yaml'),'utf8');
const version=addonConfig.match(/^version:\s*(\S+)$/m)?.[1];
const bootSource=fs.readFileSync(initPath,'utf8');

function boot(dir, options={}) {
  const configRoot=path.join(dir,'config');
  const userDir=path.join(configRoot,'smartphoton_jkbms');
  const packaged=path.join(dir,'etc/node-red');
  let script=(options.sourceOverride||bootSource).replace(/^#![^\n]*\n/,'');
  script=script.replace(/\/config\/smartphoton_jkbms(?=[\/'"\s])/g,userDir);
  script=script.replace(/\/etc\/node-red(?=[\/'"\s])/g,packaged);
  script=script.replace(/\bcd \/config \|\|/g,`cd "${configRoot}" ||`);
  const bootstrap=`set -e
bashio::fs.directory_exists() { test -d "$1"; }
bashio::fs.file_exists() { test -f "$1"; }
bashio::addon.version() { printf '%s\\n' "${version}"; }
bashio::log.info() { :; }
bashio::log.warning() { :; }
bashio::exit.nok() { echo "Startup error: $*" >&2; exit 1; }
`;
  const run=spawnSync('bash',['-e','-c',bootstrap+(options.extraBootstrap||'')+script],{
    encoding:'utf8',cwd:root,timeout:30000
  });
  if(options.expectFailure)assert.notEqual(run.status,0,'boot should fail');
  else assert.equal(run.status,0,`Legacy boot failed: ${run.stderr}\n${run.stdout}`);
  return {userDir,stdout:run.stdout,stderr:run.stderr,status:run.status};
}
function makeImage() {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'legacy413-migration-'));
  const packageDir=path.join(dir,'etc/node-red');
  fs.mkdirSync(packageDir,{recursive:true});
  fs.writeFileSync(path.join(packageDir,'flows.json'),JSON.stringify(readEffectiveCommunityFlow()));
  fs.writeFileSync(path.join(packageDir,'settings.js'),'// factory defaults\n');
  fs.mkdirSync(path.join(dir,'config'),{recursive:true});
  return dir;
}
function inspectPatchedFlow(file) {
  const nodes=JSON.parse(fs.readFileSync(file,'utf8'));
  const byId=new Map(nodes.map(n=>[n.id,n]));
  assert(nodes.length>=590);
  assert(byId.get('86a0f48a516a10b6').func.includes('issue1668CheckReply'));
  assert(byId.get('0827976bdeec2605').func.includes("action: 'close'"));
  assert(byId.get('b02adbe3a64e64f2').func.includes('issue16611Identity'));
}
test('RC production startup upgrades existing Legacy 4.1.12 in-place without losing settings/credentials',()=>{
  const dir=makeImage();
  try {
    const userDir=path.join(dir,'config/smartphoton_jkbms');
    fs.mkdirSync(path.join(userDir,'nodes'),{recursive:true});
    fs.writeFileSync(path.join(userDir,'version'),'4.1.12\n');
    fs.writeFileSync(path.join(userDir,'flows.json'),'[{"id":"user-flow-replaced-by-legacy"}]');
    fs.writeFileSync(path.join(userDir,'settings.js'),'// user settings unchanged\n');
    fs.writeFileSync(path.join(userDir,'flows_cred.json'),'{"sensitive":"test-sentinel"}');
    fs.writeFileSync(path.join(userDir,'nodes/local-marker'),'node installed');
    fs.writeFileSync(path.join(userDir,'.config.runtime.json'),'{"saved":true}');
    const one=boot(dir);
    assert(!one.stdout.includes('Issue #166 Legacy patch applied'));
    inspectPatchedFlow(path.join(userDir,'flows.json'));
    assert.equal(fs.readFileSync(path.join(userDir,'settings.js'),'utf8'),'// user settings unchanged\n');
    assert.equal(fs.readFileSync(path.join(userDir,'flows_cred.json'),'utf8'),'{"sensitive":"test-sentinel"}');
    assert.equal(fs.readFileSync(path.join(userDir,'nodes/local-marker'),'utf8'),'node installed');
    assert.equal(fs.readFileSync(path.join(userDir,'.config.runtime.json'),'utf8'),'{"saved":true}');
    assert.equal(fs.readFileSync(path.join(userDir,'flows.backup'),'utf8'),'[{"id":"user-flow-replaced-by-legacy"}]');
    assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),version+'\n');
    const two=boot(dir);
    assert(!two.stdout.includes('Issue #166 Legacy patch applied'));
    inspectPatchedFlow(path.join(userDir,'flows.json'));
    assert.equal(fs.readFileSync(path.join(userDir,'flows_cred.json'),'utf8'),'{"sensitive":"test-sentinel"}');
    assert.equal(fs.readFileSync(path.join(userDir,'settings.js'),'utf8'),'// user settings unchanged\n');
    // Version now records the successful upgrade. Repeated identical boots
    // must not replace the genuinely previous version's useful backup.
    assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),version+'\n');
    assert.equal(fs.readFileSync(path.join(userDir,'flows.backup'),'utf8'),'[{"id":"user-flow-replaced-by-legacy"}]');
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
test('RC production startup handles a fresh install with production namespace',()=>{
  const dir=makeImage();
  try {
    const {userDir,stdout}=boot(dir);
    assert(!stdout.includes('Issue #166 Legacy patch applied'));
    inspectPatchedFlow(path.join(userDir,'flows.json'));
    assert(fs.existsSync(path.join(userDir,'settings.js')));
    assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),version+'\n');
    assert(!fs.existsSync(path.join(userDir,'flows.backup')),'fresh install needs no identical-flow backup');
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
function existingImage() {
  const dir=makeImage(), userDir=path.join(dir,'config/smartphoton_jkbms');
  fs.mkdirSync(path.join(userDir,'nodes'),{recursive:true});
  fs.writeFileSync(path.join(userDir,'version'),'4.1.12\n');
  fs.writeFileSync(path.join(userDir,'flows.json'),'[{"id":"previous","type":"tab"}]');
  fs.writeFileSync(path.join(userDir,'flows.backup'),'older preserved backup');
  fs.writeFileSync(path.join(userDir,'settings.js'),'// existing settings\n');
  fs.writeFileSync(path.join(userDir,'flows_cred.json'),'{}');
  return {dir,userDir,old:'[{"id":"previous","type":"tab"}]'};
}
function noStages(userDir) {
  assert(!fs.readdirSync(userDir).some(n=>/\.staged\./.test(n)),'staged files are cleaned on exit');
}
test('corrupted packaged flow fails before modifying existing flow, backup, marker or credentials',()=>{
  const {dir,userDir,old}=existingImage();
  try {
    for(const bad of ['{broken','[]','[{"id":"not-a-node"}]']) {
      fs.writeFileSync(path.join(dir,'etc/node-red/flows.json'),bad);
      boot(dir,{expectFailure:true});
      assert.equal(fs.readFileSync(path.join(userDir,'flows.json'),'utf8'),old);
      assert.equal(fs.readFileSync(path.join(userDir,'flows.backup'),'utf8'),'older preserved backup');
      assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),'4.1.12\n');
      assert.equal(fs.readFileSync(path.join(userDir,'settings.js'),'utf8'),'// existing settings\n');
      assert.equal(fs.readFileSync(path.join(userDir,'flows_cred.json'),'utf8'),'{}');
      noStages(userDir);
    }
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
test('failed packaged copy and final flow rename leave prior live flow and old version intact',()=>{
  const {dir,userDir,old}=existingImage();
  try {
    boot(dir,{expectFailure:true,extraBootstrap:
      'cp() { case "$*" in *etc/node-red/flows.json*) return 1;; esac; command cp "$@"; }\n'});
    assert.equal(fs.readFileSync(path.join(userDir,'flows.json'),'utf8'),old);
    assert.equal(fs.readFileSync(path.join(userDir,'flows.backup'),'utf8'),'older preserved backup');
    assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),'4.1.12\n');
    noStages(userDir);
    boot(dir,{expectFailure:true,extraBootstrap:
      'cp() { case "$*" in *smartphoton_jkbms/flows.json*) return 1;; esac; command cp "$@"; }\n'});
    assert.equal(fs.readFileSync(path.join(userDir,'flows.json'),'utf8'),old);
    assert.equal(fs.readFileSync(path.join(userDir,'flows.backup'),'utf8'),'older preserved backup');
    assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),'4.1.12\n');
    noStages(userDir);
    boot(dir,{expectFailure:true,extraBootstrap:
      'mv() { case "${@: -1}" in */smartphoton_jkbms/flows.json) return 1;; esac; command mv "$@"; }\n'});
    assert.equal(fs.readFileSync(path.join(userDir,'flows.json'),'utf8'),old);
    assert.equal(fs.readFileSync(path.join(userDir,'flows.backup'),'utf8'),old);
    assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),'4.1.12\n');
    noStages(userDir);
    boot(dir);
    inspectPatchedFlow(path.join(userDir,'flows.json'));
    assert.equal(fs.readFileSync(path.join(userDir,'flows.backup'),'utf8'),old);
    assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),version+'\n');
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
test('failed version rename after installation is recoverable without replacing useful backup',()=>{
  const {dir,userDir,old}=existingImage();
  try {
    boot(dir,{expectFailure:true,extraBootstrap:
      'mv() { case "${@: -1}" in */smartphoton_jkbms/version) return 1;; esac; command mv "$@"; }\n'});
    inspectPatchedFlow(path.join(userDir,'flows.json'));
    assert.equal(fs.readFileSync(path.join(userDir,'flows.backup'),'utf8'),old);
    assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),'4.1.12\n');
    noStages(userDir);
    boot(dir);
    assert.equal(fs.readFileSync(path.join(userDir,'flows.backup'),'utf8'),old);
    assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),version+'\n');
    noStages(userDir);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
test('same-version formatting drift restores canonical bytes without rotating backup; actual edit is preserved',()=>{
  const {dir,userDir,old}=existingImage();
  try {
    boot(dir);
    const packaged=fs.readFileSync(path.join(dir,'etc/node-red/flows.json'),'utf8');
    fs.writeFileSync(path.join(userDir,'flows.json'),JSON.stringify(JSON.parse(packaged),null,2));
    boot(dir);
    assert.equal(fs.readFileSync(path.join(userDir,'flows.backup'),'utf8'),old);
    assert.equal(digest(fs.readFileSync(path.join(userDir,'flows.json'))),digest(packaged));
    const modified='[{"id":"user-edited","type":"tab"}]';
    fs.writeFileSync(path.join(userDir,'flows.json'),modified);
    boot(dir);
    assert.equal(fs.readFileSync(path.join(userDir,'flows.backup'),'utf8'),modified);
    assert.equal(digest(fs.readFileSync(path.join(userDir,'flows.json'))),digest(packaged));
    assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),version+'\n');
    noStages(userDir);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
test('previous effective startup reproduces double rotation destroying previous flow backup and leaving version stale',
  {skip:!process.env.PREVIOUS_STARTUP_SCRIPT},()=>{
  const {dir,userDir}=existingImage();
  try {
    boot(dir,{sourceOverride:fs.readFileSync(process.env.PREVIOUS_STARTUP_SCRIPT,'utf8')});
    // A previous valid backup is replaced by the just-installed package.
    assert.equal(digest(fs.readFileSync(path.join(userDir,'flows.backup'))),
      digest(fs.readFileSync(path.join(dir,'etc/node-red/flows.json'))));
    assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),'4.1.12\n');
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
