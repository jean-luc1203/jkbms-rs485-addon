'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseCapture,replayCapture}=require('./helpers/broadcast-capture-replay.cjs');
const {jkSum8,modbusCrc16}=require('../rootfs/etc/node-red/community/protocol-integrity.cjs');
function frame(type,id,length=308) {
    const b=Buffer.alloc(length);
    b.set([0x55,0xaa,0xeb,0x90,type]);
    if(type===1)b.writeUInt32LE(id,270);
    b[299]=jkSum8(b,0,299);
    if(length===308) {
        b.set([id,0x10,0x16,type===1?0x1e:0x20,0,1],300);
        b.writeUInt16LE(modbusCrc16(b,300,306),306);
    }
    return b;
}
function poll(id) {
    const b=Buffer.from([id,0x10,0x16,0x20,0,1,2,0,0,0,0]);
    b.writeUInt16LE(modbusCrc16(b,0,9),9);
    return b;
}
test('offline replay compares generated adapters and pure helpers on exact archived chunks, reports aggregates only',()=>{
    const bad=frame(2,2);bad[30]^=1;
    const stream=Buffer.concat([poll(1),frame(2,1),frame(1,1),
        poll(2),bad,frame(2,2),frame(1,2),poll(3)]);
    const chunks=[];
    for(let i=0;i<stream.length;i+=7)chunks.push(stream.subarray(i,i+7).toString('hex'));
    const r=replayCapture(parseCapture(chunks));
    assert.deepEqual({status:r.status,polls:r.polls,replies:r.replies,data:r.routedData,setup:r.routedSetup,
        compared:r.compared,mismatches:r.mismatches,accepted:r.accepted308,
        rejected:r.rejected,reasons:r.rejectionReasons,accounting:r.accountingErrors},
        {status:'comparison_matched',polls:3,replies:5,data:2,setup:2,
         compared:8,mismatches:0,accepted:4,rejected:1,reasons:{jk_checksum:1},accounting:0});
    assert.equal(r.retainedBytes,0);
    assert(!JSON.stringify(r).includes('55aaeb90'));
});
test('offline replay distinguishes incomplete or no useful samples, rejects malformed hex',()=>{
    for(const x of [[],[''],['a'],['gg'],['aa bb'],[1],null,{}])
        assert.throws(()=>parseCapture(x));
    const r=replayCapture([frame(2,1)]);
    assert.equal(r.status,'insufficient_data');
    assert.equal(r.retainedBytes,308);
    assert.equal(r.compared,0);
});
test('CLI reports counts only and malformed files cannot echo capture text',()=>{
    const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
    const {spawnSync}=require('node:child_process');
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jkbms-replay-test-'));
    try {
        const input=path.join(dir,'private.capture.json');
        const cli=path.join(__dirname,'helpers/broadcast-capture-replay.cjs');
        const stream=Buffer.concat([poll(1),frame(2,1),frame(1,1),poll(2)]);
        fs.writeFileSync(input,JSON.stringify([stream.toString('hex')]));
        const good=spawnSync(process.execPath,[cli,input],{encoding:'utf8'});
        assert.equal(good.status,0);
        const summary=JSON.parse(good.stdout);
        assert.equal(summary.status,'comparison_matched');
        assert.equal(summary.compared,4);
        assert.equal(good.stderr,'');
        assert(!good.stdout.includes(stream.toString('hex')));
        assert(!good.stdout.includes(input));
        fs.writeFileSync(input,'{private-xyz');
        const bad=spawnSync(process.execPath,[cli,input],{encoding:'utf8'});
        assert.equal(bad.status,1);
        assert(!bad.stderr.includes('private-xyz'));
        assert.equal(bad.stdout,'');
    } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
