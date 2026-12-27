'use strict';
// The two untouched #166 snippets are old-behavior oracles. Reinsert their
// exact old bodies in the generated decoder to compare end-to-end.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {
    jkSum8,modbusCrc16,issue1667DataAddress,pairingAckAddress,
    inlineBroadcastRoutingIdentity
}=require('../rootfs/etc/node-red/community/protocol-integrity.cjs');
const {readEffectiveCommunityFlow}=require('./helpers/effective-flow.cjs');
const root=path.join(__dirname,'../rootfs/etc/node-red');
const direct=fs.readFileSync(path.join(root,'issue166-direct-routing-snippet.js'),'utf8');
const pairing=fs.readFileSync(path.join(root,'issue166-pairing-snippet.js'),'utf8');
const directOld=direct.slice(direct.indexOf('function issue1667DataAddress(b166) {'),
    direct.indexOf('// Bounded, passive-style routing statistics'));
const pairingOld=pairing.slice(pairing.indexOf('const address166 = (b166, expectedKind166) => {'),
    pairing.indexOf('        const dataAddress166 = kind166 === "data" ?'));
const oldDirect=new Function('Buffer',directOld+'\nreturn issue1667DataAddress;')(Buffer);
const oldPairing=new Function('Buffer',pairingOld+'\nreturn address166;')(Buffer);
const actual=readEffectiveCommunityFlow().find(n=>n.id==='86a0f48a516a10b6').func;
const inline=inlineBroadcastRoutingIdentity();
const pairingAnchor='const address166 = pairingAckAddress;\n';
assert.equal(actual.split(inline).length,2);
assert.equal(actual.split(pairingAnchor).length,2);
const previous=actual.replace(inline,directOld).replace(pairingAnchor,pairingOld);
if(process.env.PREVIOUS_EFFECTIVE_FLOW) {
    const real=require(process.env.PREVIOUS_EFFECTIVE_FLOW).find(n=>n.id==='86a0f48a516a10b6').func;
    assert.equal(previous,real);
}
function frame(type,id,length=308) {
    const b=Buffer.alloc(length,0x24);
    b.set([0x55,0xaa,0xeb,0x90,type]);
    if(type===1 && length>=274)b.writeUInt32LE(id>>>0,270);
    if(length>=300)b[299]=jkSum8(b,0,299);
    if(length===308) {
        b.set([id,0x10,0x16,type===1?0x1e:0x20,0,1],300);
        b.writeUInt16LE(modbusCrc16(b,300,306),306);
    }
    return b;
}
test('legacy ACK-only direct routing and body-verified pairing identity have exact original verdicts',()=>{
    let comparisons=0;
    function compare(b) {
        assert.equal(issue1667DataAddress(b),oldDirect(b));
        assert.equal(pairingAckAddress(b,'data'),oldPairing(b,'data'));
        assert.equal(pairingAckAddress(b,'setup'),oldPairing(b,'setup'));
        comparisons+=3;
    }
    for(const id of Array.from({length:17},(_,i)=>i).concat([255])) {
        for(const type of [1,2]) {
            const b=frame(type,id);
            compare(b);
            for(let offset=0;offset<b.length;offset++) {
                const modified=Buffer.from(b);modified[offset]^=0x80;compare(modified);
            }
            // Recompute trailer for invalid shapes/ranges: a valid CRC does
            // not make invalid protocol fields trustworthy.
            for(let offset=300;offset<306;offset++) {
                const modified=Buffer.from(b);modified[offset]^=0x80;
                modified.writeUInt16LE(modbusCrc16(modified,300,306),306);compare(modified);
            }
        }
    }
    for(const b of [null,undefined,{},[],[0x55],frame(1,2,300),frame(2,2,310),frame(2,0,299)])compare(b);
    assert.equal(comparisons,34044);
    // Standalone direct resolver intentionally ignores JK body checksum;
    // generated strict decoder checks it first. Passive observer checks both.
    const badBody=frame(2,7);badBody[10]^=1;
    assert.equal(issue1667DataAddress(badBody),7);
    assert.equal(pairingAckAddress(badBody,'data'),null);
    const mismatch=frame(1,7);mismatch.writeUInt32LE(6,270);
    mismatch[299]=jkSum8(mismatch,0,299);
    assert.equal(pairingAckAddress(mismatch,'setup'),7);
});
function runner(source) {
    const states={flow:new Map(),context:new Map(),global:new Map()};
    const wrap=kind=>({get:k=>states[kind].get(k),set:(k,v)=>states[kind].set(k,v)});
    const logs=[];
    const node=Object.fromEntries(['log','warn','error','debug'].map(k=>[k,(...args)=>logs.push([k,...args])]));
    let now=1700000000000;
    const clock={now:()=>now};
    const run=new Function('msg','Buffer','node','flow','context','global','Date',source);
    return {states,logs,call(msg,t=0) {now+=t;return run(msg,Buffer,node,wrap('flow'),wrap('context'),wrap('global'),clock);}};
}
test('generated decoder preserves exact routing, pending-data, diagnostics and logs through multi-BMS sequences',()=>{
    const old=runner(previous),next=runner(actual);
    let comparisons=0;
    function compare(b,slave,t=0,topic='broadcast/jkbms_reply') {
        const a=old.call({payload:{topic,payload:Buffer.from(b),slave}},t);
        const n=next.call({payload:{topic,payload:Buffer.from(b),slave}},t);
        assert.deepEqual(n,a);
        assert.deepEqual(next.states,old.states);
        assert.deepEqual(next.logs,old.logs);
        comparisons++;
        return n;
    }
    for(const r of [old,next])r.states.global.set('communication_debug',true);
    for(let id=0;id<=15;id++) {
        compare(frame(1,id),id);
        assert.equal(compare(frame(2,id),15-id).bms_numero,id);
        compare(frame(2,id,300),id,100);
        compare(frame(1,id),id,12000);
        compare(frame(2,id,300),id,100);
        compare(frame(1,id),id,12001);
        compare(frame(2,id,300),id,100);
        compare(frame(2,id),id,100);
        compare(frame(2,id,300),id,100);
        const corrupt=frame(2,id);corrupt[299]^=1;
        assert.equal(compare(corrupt,id),null);
        compare(frame(1,id),id,100);
        const mismatch=frame(1,id);mismatch.writeUInt32LE((id+1)%16,270);
        mismatch[299]=jkSum8(mismatch,0,299);
        assert.equal(compare(mismatch,id),null);
        compare(frame(2,id,310),id,100);
    }
    for(const r of [old,next])r.states.context.set('jkbms_pending_data',{
        payload:{type:'Buffer',data:[...frame(2,3,300)]}
    });
    compare(frame(1,3),3);
    compare(frame(2,3,300),3,200);
    compare(frame(1,3),3,-100);
    compare(Buffer.from([3,0x10,0x16,0x20,0,1,2,0,0,0,0]),3,0,'broadcast/modbus_poll');
    assert.equal(comparisons,212);
});
