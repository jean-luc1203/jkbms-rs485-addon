'use strict';
// Regression oracle: the pristine upstream flow stays immutable. Compare
// its real receive Function with the generated adapter, not a second parser.
const assert = require('node:assert/strict');
const {test} = require('node:test');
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
// The upstream parser is still the oracle for an intact stream; fragmentation
// is now required to yield the same frames, established identity and tail.
function collect(chunks, oracle=generated) {
    const r=runner(oracle), frames=[];
    for (const payload of chunks) {
        const out=r.call(payload);
        if(out) frames.push(...out[0]);
    }
    return {frames, tail:r.state.get('rs485_buffer'),
        slave:r.state.get('last_modbus_slave_broadcast'),
        stats:r.state.get('diag_serial_stats'), framing:r.state.get('issue166_framing_passive')};
}
function assertSameStream(chunks, stream) {
    const actual=collect(chunks);
    const expected=collect([stream],baseline);
    for(const key of ['frames','tail','slave','stats'])
        assert.deepEqual(actual[key],expected[key],key);
    assert.equal(actual.framing.accounting_errors,0);
    assert.equal(actual.framing.input_bytes,
        actual.framing.emitted_bytes+actual.framing.discarded_bytes+actual.framing.buffer_retained);
}
test('every split of a multi-BMS stream gives the same output as an intact upstream stream',()=>{
    const stream=Buffer.concat([poll(1,0x1e),reply(300,1),poll(15),reply(308),reply(5)]);
    for(let i=0;i<=stream.length;i++)
        assertSameStream([stream.subarray(0,i),stream.subarray(i)],stream);
    assertSameStream([...stream].map(v=>Buffer.from([v])),stream);
});
test('mixed lengths, corrupt polls, noise, short candidate and buffer trim match upstream on intact delimiters',()=>{
    const wrong=poll(4);wrong[10]^=1;
    const giant=Buffer.concat([reply(5),Buffer.alloc(17000,0x77)]);
    compare([null,[1,2,0x42],{type:'Buffer',data:[...wrong,0x42]},poll(2),reply(12),
        reply(179),reply(180),reply(290),reply(300),reply(308),reply(310),reply(5),
        giant,reply(5),poll(1),[]]);
});
test('every proper poll prefix is retained, no CRC bypass or artificial frames',()=>{
    for(let addr=1;addr<=15;addr++)for(const reg of [0x1e,0x20]){
        const b=poll(addr,reg);
        for(let i=1;i<11;i++){
            const result=scanBroadcast(b.subarray(0,i),undefined);
            assert.deepEqual(result.buf,b.subarray(0,i));
            assert.equal(result.frames.length,0);
            const next=scanBroadcast(Buffer.concat([result.buf,b.subarray(i)]),undefined);
            assert.deepEqual(next.frames.map(f=>f.payload),[b]);
            assert.deepEqual(next.pollSlaves,[addr]);
        }
        // Any single-byte corruption of the CRC that completes the poll
        // is not emitted (even if some suffix could start a different poll).
        for(const byte of [9,10]){
            const bad=Buffer.from(b);bad[byte]^=0x80;
            const r=scanBroadcast(bad,undefined);
            assert.equal(r.frames.length,0);
        }
    }
});
test('false prefixes resynchronize without retaining ordinary noise',()=>{
    for(const bytes of [[0x55,0xaa,0x01,0x42],[0x55,0x43],
        [0x02,0x10,0x16,0x21,0x42],[0x02,0x10,0x16,0x20,0xff,0x42]]){
        const r=scanBroadcast(Buffer.from(bytes),undefined);
        assert.equal(r.frames.length,0); assert.equal(r.buf.length,0);
    }
    const p=poll(7), j=reply(308), end=reply(5);
    for(const prefix of [Buffer.from([0x55,0xaa]),p.subarray(0,8)]){
        const combined=Buffer.concat([prefix,Buffer.from([0xfe]),p,j,end]);
        assertSameStream([prefix,combined.subarray(prefix.length)],combined);
    }
    for(let i=1;i<=3;i++){
        const partial=j.subarray(0,i);
        assert.deepEqual(scanBroadcast(partial,undefined).buf,partial);
    }
    // No full JK body starts here: retained suffix is bounded by poll size.
    assert.equal(scanBroadcast(Buffer.alloc(20000,0x42),undefined).buf.length,0);
});
test('deterministic multi-call stress runs match intact original stream',()=>{
    let seed=0x6234beef;
    function random(n) {seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;}
    const packets=[], intact=[];
    for(let i=0;i<150;i++){
        const bytes=Buffer.alloc(random(28),0x6a);
        const packet=Buffer.concat([bytes,poll(1+random(15),random(2)?0x20:0x1e),
            reply([180,290,300,308,310][random(5)]),reply(5)]);
        intact.push(packet);
        let at=0;
        while(at<packet.length){const end=at+1+random(100);
            packets.push(packet.subarray(at,end));at=end;}
    }
    assertSameStream(packets,Buffer.concat(intact));
});
