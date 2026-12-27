'use strict';
// Synthetic connection boundary test executes the actual generated Function
// nodes with simulated tcp-client2 statuses. No external socket/device/HA.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readEffectiveCommunityFlow}=require('./helpers/effective-flow.cjs');
const {jkSum8,modbusCrc16}=require('../rootfs/etc/node-red/community/protocol-integrity.cjs');
const {isBroadcastTcpBoundary,isBroadcastTcpConnected}=require('../rootfs/etc/node-red/community/broadcast-session.cjs');
const nodes=readEffectiveCommunityFlow();
const framer='3328d11cbeec411c',router='86a0f48a516a10b6',ingress='d3ea31d9a994c96c';
const tcp='ca2e41c5da775228',statusNode='gaszu_bcast_tcp_status';
const T=1700000000000;
const epoch='_gaszu_broadcast_tcp_epoch';
function frame(type,id,marker,length=308) {
    const b=Buffer.alloc(length,0x24);b.set([0x55,0xaa,0xeb,0x90,type]);b[20]=marker;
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
    b.writeUInt16LE(modbusCrc16(b,0,9),9);return b;
}
function flat(value) {return Array.isArray(value)?value.flatMap(flat):value?[value]:[];}
function runtime(flowNodes=nodes) {
    const flow=new Map(),global=new Map([['bms_broadcasting',true],['use_gateway',true]]);
    // Node contexts are isolated in the real Node-RED graph.
    const contexts=new Map(),logs=[];
    const wrap=m=>({get:k=>m.get(k),set:(k,v)=>m.set(k,v)});
    const node={warn:x=>logs.push(x),log:x=>logs.push(x),error:x=>logs.push(x)};
    let now=T;
    const run=id=>{
        const fn=new Function('msg','Buffer','node','flow','context','global','Date',
            flowNodes.find(n=>n.id===id).func);
        const context=new Map();contexts.set(id,context);
        return msg=>fn(msg,Buffer,node,wrap(flow),wrap(context),wrap(global),{now:()=>now});
    };
    const tag=run(ingress),parse=run(framer),route=run(router);
    const feed=b=>{const tagged=tag({payload:b});return tagged?flat(parse(tagged)):[];};
    const decode=b=>feed(b).flatMap(m=>flat(route(m)));
    return {flow,global,contexts,logs,tag,parse,route,feed,decode,setTime:t=>{now=T+t;}};
}
function boundary(fill='yellow',text='Connecting to gateway.test:502',shape='dot',source=tcp) {
    return {status:{fill,text,shape,source:{id:source}}};
}
function identity(messages) {
    return messages.filter(x=>x.bms_type==='setup'||x.bms_type==='data')
        .map(x=>[x.bms_type,x.bms_numero,x.payload[20]]);
}
test('scoped TCP session status node and classification handle retry start/close but not ordinary data or unrelated mode',()=>{
    const s=nodes.find(n=>n.id===statusNode);
    assert.deepEqual(s.scope,[tcp]);assert.deepEqual(s.wires,[[framer]]);
    assert.equal(s.z,nodes.find(n=>n.id===tcp).z);
    for(const input of [boundary(),boundary('blue','closed','ring'),
        boundary('red','Maximum retries reached for gateway.test:502.','ring')])
        assert.equal(isBroadcastTcpBoundary(input.status),true);
    for(const input of [boundary('green','Connected to gateway.test:502'),boundary('yellow','Connecting to gateway.test:502','ring'),
        boundary('yellow','Connecting to gateway.test:502','dot','other')])
        assert.equal(isBroadcastTcpBoundary(input.status),false);
    assert.equal(isBroadcastTcpConnected(boundary('green','Connected to gateway.test:502').status),true);
    assert.equal(isBroadcastTcpConnected(boundary('green','Connected to gateway.test:502','dot','other').status),false);
    for(const key of ['bms_broadcasting','use_gateway']) {
        const r=runtime();r.global.set(key,false);
        const tail=frame(2,2,10);r.flow.set('rs485_buffer',tail);
        assert.equal(r.parse(boundary()),null);
        assert.deepEqual(r.flow.get('rs485_buffer'),tail);
        assert.equal(r.flow.get('gaszu_broadcast_tcp_epoch'),undefined);
        assert.equal(r.tag({payload:poll(1)})[epoch],undefined);
    }
});
test('new socket boundary drops complete retained old DATA and poll identity, conserves framing bytes',()=>{
    const r=runtime();r.parse(boundary());
    assert.equal(r.tag({payload:poll(7)}),null);
    r.parse(boundary('green','Connected to gateway.test:502'));
    r.decode(poll(7));assert.equal(r.decode(frame(2,2,11)).length,0);
    assert.equal(r.flow.get('rs485_buffer').length,308);
    assert.equal(r.flow.get('last_modbus_slave_broadcast'),7);
    // Green is informational, not another boundary.
    r.parse(boundary('green','Connected to gateway.test:502'));
    assert.equal(r.flow.get('rs485_buffer').length,308);
    r.parse(boundary());
    assert.equal(r.flow.get('rs485_buffer').length,0);
    assert.equal(r.flow.get('last_modbus_slave_broadcast'),undefined);
    assert.equal(r.tag({payload:frame(2,2,99)}),null);
    r.parse(boundary('green','Connected to gateway.test:502'));
    const got=r.decode(Buffer.concat([frame(2,2,22),poll(3)]));
    assert.deepEqual(identity(got),[['data',2,22]]);
    assert.equal(got[0].bms_adresse,'master');
    assert.equal(got[0][epoch],undefined);
    const stats=r.flow.get('issue166_framing_passive');
    assert.equal(stats.discarded_bytes,308);
    assert.equal(stats.accounting_errors,0);
    assert.equal(stats.input_bytes,stats.emitted_bytes+stats.discarded_bytes+stats.buffer_retained);
    assert(stats.last_events.some(x=>x.session_reset===true));
});
test('pending DATA and queued framed/raw messages cannot cross observed TCP connection boundary',()=>{
    const r=runtime();r.parse(boundary());
    r.parse(boundary('green','Connected to gateway.test:502'));
    assert.deepEqual(identity(r.decode(Buffer.concat([frame(2,2,31,300),poll(2)]))),[]);
    const prior=r.contexts.get(router).get('jkbms_pending_data');
    assert.equal(prior[epoch],1);
    const queuedRaw=r.tag({payload:frame(2,2,32)});
    const queued=r.feed(Buffer.concat([frame(2,2,33),poll(2)]))[0];
    assert.equal(queued[epoch],1);
    r.setTime(3000);r.parse(boundary('blue','closed','ring'));r.parse(boundary());
    assert.equal(r.route(queued),null);
    assert.equal(r.parse(queuedRaw),null);
    assert.equal(r.tag({payload:frame(2,2,99)}),null);
    r.parse(boundary('green','Connected to gateway.test:502'));
    const got=r.decode(Buffer.concat([frame(1,4,34),poll(4)]));
    assert.deepEqual(identity(got),[['setup',4,34]]);
    assert.equal(r.contexts.get(router).get('jkbms_pending_data'),null);
    // Same-session 300-byte compatibility remains unchanged; epoch is
    // strictly internal and not included in decoded MQTT-facing messages.
    r.decode(Buffer.concat([frame(2,4,41,300),poll(4)]));
    const same=r.decode(Buffer.concat([frame(1,4,42),poll(4)]));
    assert.deepEqual(identity(same),[['data',4,41],['setup',4,42]]);
    assert(same.every(m=>m[epoch]===undefined));
});
test('first TCP data after upgrade rejects old untagged retained bytes while untagged serial behavior stays unchanged',()=>{
    const r=runtime();r.flow.set('rs485_buffer',frame(2,2,50));
    const now=r.decode(Buffer.concat([frame(2,2,51),poll(2)]));
    assert.deepEqual(identity(now),[['data',2,51]]);
    const serial=runtime();
    serial.global.set('use_gateway',false);
    assert.equal(serial.parse({payload:frame(2,2,52)}),null);
    const out=flat(serial.parse({payload:poll(2)})).flatMap(m=>flat(serial.route(m)));
    assert.deepEqual(identity(out),[['data',2,52]]);
    assert(out.every(m=>m[epoch]===undefined));
});
test('previous effective flow reproduces stale retained and pending output across an unobserved TCP reconnect',
    {skip:!process.env.PREVIOUS_SESSION_EFFECTIVE_FLOW},()=>{
        const old=runtime(require(process.env.PREVIOUS_SESSION_EFFECTIVE_FLOW));
        old.decode(frame(2,2,11));
        const stale=old.decode(Buffer.concat([frame(2,2,22),poll(3)]));
        assert.deepEqual(identity(stale),[['data',2,11],['data',2,22]]);
        const fresh=runtime(require(process.env.PREVIOUS_SESSION_EFFECTIVE_FLOW));
        fresh.decode(Buffer.concat([frame(2,2,31,300),poll(2)]));
        fresh.setTime(3000);
        const mispaired=fresh.decode(Buffer.concat([frame(1,4,34),poll(4)]));
        assert.deepEqual(identity(mispaired),[['data',4,31],['setup',4,34]]);
});
