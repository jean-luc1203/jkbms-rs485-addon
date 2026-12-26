// Execute the actual init-nodered launcher in an isolated fake HAOS filesystem.
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const root=path.join(__dirname,'..');
const originalPath=path.join(root,'rootfs/etc/node-red/flows.json');
const expected=fs.readFileSync(originalPath);
const version=fs.readFileSync(path.join(root,'config.yaml'),'utf8').match(/^version:\s*(\S+)$/m)[1];
const bootSource=fs.readFileSync(path.join(root,'rootfs/etc/s6-overlay/s6-rc.d/init-nodered/run'),'utf8');
function boot(dir,expectSuccess=true) {
  const configRoot=path.join(dir,'config'),userDir=path.join(configRoot,'smartphoton_jkbms');
  const packaged=path.join(dir,'etc/node-red');
  let script=bootSource.replace(/^#![^\n]*\n/,'')
    .replaceAll('/config/smartphoton_jkbms',userDir)
    .replaceAll('/etc/node-red',packaged)
    .replaceAll('/config/package.json',path.join(configRoot,'package.json'))
    .replace(/\bcd \/config \|\|/g,`cd "${configRoot}" ||`);
  const bootstrap=`set -e
bashio::fs.directory_exists() { test -d "$1"; }
bashio::fs.file_exists() { test -f "$1"; }
bashio::addon.version() { printf '%s\\n' "${version}"; }
bashio::log.info() { :; }
bashio::log.warning() { :; }
bashio::exit.nok() { echo "Startup error: $*" >&2; exit 1; }
`;
  const run=spawnSync('bash',['-e','-c',bootstrap+script],{encoding:'utf8',cwd:root,timeout:30000});
  if(expectSuccess)assert.equal(run.status,0,`Legacy boot failed: ${run.stderr}\n${run.stdout}`);
  else assert.notEqual(run.status,0,'failed copy must prevent Node-RED startup');
  return userDir;
}
function makeImage() {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'legacy415-migration-'));
  const packageDir=path.join(dir,'etc/node-red');
  fs.mkdirSync(packageDir,{recursive:true});
  fs.copyFileSync(originalPath,path.join(packageDir,'flows.json'));
  fs.writeFileSync(path.join(packageDir,'settings.js'),'// factory defaults\n');
  fs.mkdirSync(path.join(dir,'config'),{recursive:true});
  return dir;
}
function inspect(userDir){
  assert.deepEqual(fs.readFileSync(path.join(userDir,'flows.json')),expected,'runtime flow must be byte-identical to packaged flow');
  assert.equal(fs.readFileSync(path.join(userDir,'version'),'utf8'),version+'\n');
}
for(const oldVersion of ['4.1.12','4.1.13','4.1.14']){
  test('upgrade '+oldVersion+' retains old flow and settings/credentials across repeated restarts',()=>{
    const dir=makeImage();
    try{
      const u=path.join(dir,'config/smartphoton_jkbms');
      fs.mkdirSync(path.join(u,'nodes'),{recursive:true});
      const files={'settings.js':'// user settings unchanged\n','flows_cred.json':'{"sensitive":"test-sentinel"}','nodes/local-marker':'node installed','.config.runtime.json':'{"saved":true}'};
      for(const [name,value] of Object.entries(files))fs.writeFileSync(path.join(u,name),value);
      const oldFlow='[{"id":"previous-'+oldVersion+'"}]';
      fs.writeFileSync(path.join(u,'flows.json'),oldFlow);
      fs.writeFileSync(path.join(u,'version'),oldVersion+'\n');
      for(let restart=0;restart<3;restart++){
        inspect(boot(dir));
        assert.equal(fs.readFileSync(path.join(u,'flows.backup'),'utf8'),oldFlow);
        for(const [name,value] of Object.entries(files))assert.equal(fs.readFileSync(path.join(u,name),'utf8'),value);
      }
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
  });
}
test('fresh install and restart require no runtime patches',()=>{
  const dir=makeImage();
  try{
    const u=boot(dir);inspect(u);inspect(boot(dir));
    assert.equal(fs.readFileSync(path.join(u,'settings.js'),'utf8'),'// factory defaults\n');
    assert(!fs.existsSync(path.join(u,'flows.backup')));
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('failed staging preserves old flow and version marker',()=>{
  const dir=makeImage();
  try{
    const u=path.join(dir,'config/smartphoton_jkbms');
    fs.mkdirSync(u,{recursive:true});
    fs.writeFileSync(path.join(u,'version'),'4.1.14\n');
    fs.writeFileSync(path.join(u,'flows.json'),'previous');
    fs.unlinkSync(path.join(dir,'etc/node-red/flows.json'));
    boot(dir,false);
    assert.equal(fs.readFileSync(path.join(u,'flows.json'),'utf8'),'previous');
    assert.equal(fs.readFileSync(path.join(u,'version'),'utf8'),'4.1.14\n');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
