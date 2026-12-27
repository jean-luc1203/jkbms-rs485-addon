'use strict';
// The version manifest pins the exact generated community graph, independently
// of the legacy input checksum and the upstream Premium patch at a later step.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const manifest=require('../community-versions.json');
const generator=path.join(root,'rootfs/etc/node-red/issue166-apply.cjs');
const source=path.join(root,'rootfs/etc/node-red/flows.json');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('common generated artifact is version-locked and byte-identical across output paths',()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gaszu-flow-integrity-'));
    try {
        assert.equal(hash(fs.readFileSync(source)),manifest.generated_flow.source_sha256);
        for(const name of ['ha','standalone']) {
            const out=path.join(dir,name+'.json');
            const r=spawnSync(process.execPath,[generator,source,out,'--manifest',
                path.join(root,'community-versions.json')],{encoding:'utf8'});
            assert.equal(r.status,0,r.stderr);
            assert(r.stdout.includes('Verified community generated-flow SHA-256: '+manifest.generated_flow.sha256));
            const bytes=fs.readFileSync(out);
            assert.equal(hash(bytes),manifest.generated_flow.sha256);
            assert.equal(JSON.parse(bytes).length,manifest.generated_flow.node_count);
        }
        assert.deepEqual(fs.readFileSync(path.join(dir,'ha.json')),
            fs.readFileSync(path.join(dir,'standalone.json')));
    } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
test('stale or malformed output manifest fails closed before touching the destination',()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gaszu-flow-reject-'));
    try {
        const out=path.join(dir,'existing.json'),v=path.join(dir,'manifest.json');
        fs.writeFileSync(out,'existing verified output');
        const record=manifest.generated_flow;
        for(const [label,m] of [
            ['wrong digest',{...manifest,generated_flow:{...record,sha256:'0'.repeat(64)}}],
            ['wrong source',{...manifest,generated_flow:{...record,source_sha256:'0'.repeat(64)}}],
            ['wrong count',{...manifest,generated_flow:{...record,node_count:record.node_count-1}}],
            ['invalid digest',{...manifest,generated_flow:{...record,sha256:'bad'}}],
            ['missing record',{...manifest,generated_flow:undefined}],
            ['wrong schema',{...manifest,schema:999}]
        ]) {
            fs.writeFileSync(v,JSON.stringify(m));
            const r=spawnSync(process.execPath,[generator,source,out,'--manifest',v],{encoding:'utf8'});
            assert.notEqual(r.status,0,label);
            assert.equal(fs.readFileSync(out,'utf8'),'existing verified output',label);
            assert(!fs.existsSync(out+'.issue166.tmp'),label);
        }
        fs.writeFileSync(v,'{invalid');
        for(const args of [['--manifest',v],['--manifest'],['--unknown',v],['--manifest',v,'extra']]){
            const r=spawnSync(process.execPath,[generator,source,out,...args],{encoding:'utf8'});
            assert.notEqual(r.status,0);
            assert.equal(fs.readFileSync(out,'utf8'),'existing verified output');
        }
    } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
test('both production image builds and CI generation require the same manifest before packaging',()=>{
    const ha=read('Dockerfile'),standalone=read('standalone/Dockerfile');
    assert(ha.includes('COPY community-versions.json /tmp/community-versions.json'));
    assert(ha.includes('/tmp/flows-community.json --manifest /tmp/community-versions.json'));
    assert(ha.indexOf('--manifest /tmp/community-versions.json')<ha.indexOf('RUN node /opt/issue192_patch.cjs'));
    assert(ha.includes('&& rm /tmp/community-versions.json'));
    assert(standalone.includes('COPY community-versions.json /tmp/jkbms-build/community-versions.json'));
    assert(standalone.includes('/data/flows.json --manifest /tmp/jkbms-build/community-versions.json'));
    assert(standalone.includes('&& rm -rf /tmp/jkbms-build'));
    assert(JSON.parse(read('package.json')).scripts['build:flow'].includes('--manifest community-versions.json'));
    assert(read('.github/workflows/ci.yml').includes('npm run build:flow'));
});
