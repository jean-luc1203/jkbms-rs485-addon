'use strict';
// Regression oracle: the pristine upstream flow stays immutable. Compare
// its real receive Function with the generated adapter, not a second parser.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const {readEffectiveCommunityFlow} = require('./helpers/effective-flow.cjs');
const {modbusCrc16} = require('../rootfs/etc/node-red/community/protocol-integrity.cjs');
const {normalizeToBuffer,scanBroadcast} = require('../rootfs/etc/node-red/community/broadcast-framer.cjs');
const framerId = '3328d11cbeec411c';
const baseline = require('../rootfs/etc/node-red/flows.json').find(n => n.id === framerId);
const generated = readEffectiveCommunityFlow().find(n => n.id === framerId);

function runner(source) {
    const state = new Map(), writes = [], logs = [], warnings = [];
    const flow = {get:k=>state.get(k),set(k,v){state.set(k,v);writes.push(k);}};
    const node = {warn:x=>warnings.push(x),log:x=>logs.push(x)};
    const clock = {now:()=>1700000000000};
    const global = {get:()=>true};
    const invoke = new Function('msg','Buffer','node','flow','global','Date',source.func);
    return {call:payload=>invoke({payload},Buffer,node,flow,global,clock),
        state,writes,logs,warnings};
}
function poll(addr, reg=0x20) {
    const b = Buffer.from([addr,0x10,0x16,reg,0,1,2,0,0,0,0]);
    b.writeUInt16LE(modbusCrc16(b,0,9),9);
    return b;
}
function reply(n, type=2) {
    const b = Buffer.alloc(n);
    b.set([0x55,0xaa,0xeb,0x90,type]);
    return b;
}
function compare(chunks, oracle=baseline, full=false) {
    const old = runner(oracle), next = runner(generated);
    for (const payload of chunks) {
        assert.deepEqual(next.call(payload),old.call(payload));
        assert.deepEqual(next.warnings,old.warnings);
        // All original context keys and writes must retain identical values,
        // order and semantics. New telemetry is not a second parser.
        for (const [k,v] of old.state) assert.deepEqual(next.state.get(k),v,k);
        assert.deepEqual(next.writes.filter(k=>old.state.has(k)),old.writes);
        if (full) {
            assert.deepEqual(next.state,old.state);
            assert.deepEqual(next.logs,old.logs);
        }
    }
}

test('direct scanner normalizes the three existing payload forms and retains tail',()=>{
    const p=poll(3), r=reply(308);
    for(const v of [p,[...p],{type:'Buffer',data:[...p]}])
        assert.deepEqual(normalizeToBuffer(v),p);
    assert.equal(normalizeToBuffer('invalid'),null);
    const out=scanBroadcast(Buffer.concat([p,r,reply(5)]),undefined);
    assert.deepEqual(out.pollSlaves,[3]);
    assert.deepEqual(out.frames.map(f=>[f.topic,f.slave,f.payload.length]),
        [['broadcast/modbus_poll',3,11],['broadcast/jkbms_reply',3,308]]);
    assert.deepEqual(out.buf,reply(5));
});
test('every split of a multi-BMS stream retains original framing semantics',()=>{
    const stream=Buffer.concat([poll(1,0x1e),reply(300,1),poll(15),reply(308),reply(5)]);
    for(let i=0;i<=stream.length;i++)
        compare([stream.subarray(0,i),stream.subarray(i)]);
});
test('mixed lengths, corrupt polls, noise, short candidate and buffer trim match upstream',()=>{
    const wrong=poll(4);wrong[10]^=1;
    const giant=Buffer.concat([reply(5),Buffer.alloc(17000,0x77)]);
    compare([null,[1,2,3],{type:'Buffer',data:[...wrong]},poll(2),reply(12),
        reply(179),reply(180),reply(290),reply(300),reply(308),reply(310),reply(5),
        giant,reply(5),poll(1),[]]);
});
test('deterministic multi-call stress runs preserve all original outputs and state',()=>{
    let seed=0x6234beef;
    function random(n) {seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;}
    const packets=[];
    for(let i=0;i<150;i++){
        const bytes=Buffer.alloc(random(28),0x6a);
        const packet=Buffer.concat([bytes,poll(1+random(15),random(2)?0x20:0x1e),
            reply([180,290,300,308,310][random(5)]),reply(5)]);
        let at=0;
        while(at<packet.length){const end=at+1+random(100);
            packets.push(packet.subarray(at,end));at=end;}
    }
    compare(packets);
    // Local developers can also supply the preceding generated flow to
    // verify every diagnostic counter and trace, not just legacy keys.
    if(process.env.PREVIOUS_EFFECTIVE_FLOW){
        const previous=JSON.parse(fs.readFileSync(process.env.PREVIOUS_EFFECTIVE_FLOW,'utf8'))
            .find(n=>n.id===framerId);
        compare(packets,previous,true);
    }
});
