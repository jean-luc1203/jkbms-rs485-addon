'use strict';
// These tests establish reuse boundaries for the separate experimental
// Multi-Pack project. They do NOT add pack support to Legacy, connect a real
// bus or change production behavior. All messages and clocks are synthetic.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const {readEffectiveCommunityFlow}=require('./helpers/effective-flow.cjs');
const {jkSum8,modbusCrc16,issue1668CheckReply,issue1667DataAddress}=require('../rootfs/etc/node-red/community/protocol-integrity.cjs');
const {evaluateBroadcastWatchdog}=require('../rootfs/etc/node-red/community/broadcast-watchdog.cjs');
const own=readEffectiveCommunityFlow();
const T=1700000000000;
const framer='3328d11cbeec411c',router='86a0f48a516a10b6';
function frame(type,id,marker,length=308) {
    const b=Buffer.alloc(length,0x24);
    b.set([0x55,0xaa,0xeb,0x90,type]);b[20]=marker;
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
function runtime(nodes,globals={}) {
    const states={flow:new Map(),context:new Map(),global:new Map(Object.entries(globals))};
    const wrap=type=>({get:key=>states[type].get(key),set:(key,value)=>states[type].set(key,value)});
    // No Node-RED service, send, MQTT, device, timer, or network APIs.
    const node={warn(){},log(){},error(){},debug(){},status(){}};
    let now=T;
    const run=id=>{
        const fn=new Function('msg','Buffer','node','flow','context','global','Date',
            nodes.find(x=>x.id===id).func);
        return msg=>fn(msg,Buffer,node,wrap('flow'),wrap('context'),wrap('global'),{now:()=>now});
    };
    return {run,states,setTime:t=>{now=T+t;}};
}
function outputs(value) {
    if(Array.isArray(value))return value.flatMap(outputs);
    return value?[value]:[];
}
function session() {
    const r=runtime(own),read=r.run(framer),decode=r.run(router),received=[];
    return {r,received,feed(chunk) {
        for(const m of outputs(read({payload:chunk}))) received.push(...outputs(decode(m)));
    }};
}
test('five independent Legacy sessions preserve framing, identity, buffer and pending state when interleaved',()=>{
    const streams=Array.from({length:5},(_,i)=>Buffer.concat([poll(i+1),
        frame(2,2,i+10),frame(1,2,i+20),frame(2,2,i+30,300),frame(1,2,i+40),poll(15-i)]));
    const chunks=streams.map((stream,i)=>{
        const list=[];for(let p=0;p<stream.length;p+=13+i*3)list.push(stream.subarray(p,p+13+i*3));
        return list;
    });
    const isolated=streams.map(()=>session()),interleaved=streams.map(()=>session());
    chunks.forEach((ls,i)=>ls.forEach(c=>isolated[i].feed(c)));
    for(let n=0;n<Math.max(...chunks.map(c=>c.length));n++)
        for(let i=0;i<5;i++)if(chunks[i][n])interleaved[i].feed(chunks[i][n]);
    for(let i=0;i<5;i++){
        assert.deepEqual(interleaved[i].received,isolated[i].received);
        assert.deepEqual(interleaved[i].r.states,isolated[i].r.states);
        assert.deepEqual(interleaved[i].received.filter(x=>x.bms_type==='data'||x.bms_type==='setup')
            .map(x=>[x.bms_numero,x.payload[20]]),
            [[2,i+10],[2,i+20],[2,i+30],[2,i+40]]);
    }
    // A native 300-byte DATA response lacks an independent address. Legacy
    // pairing behavior must NOT be blindly shared with a Multi-Pack adapter.
    const native=frame(2,2,42,300);
    assert.deepEqual(issue1668CheckReply(native),{ok:true,profile:'jk300',type:2,address:null});
    assert.equal(issue1667DataAddress(native),null);
});
test('watchdog core supports separate state per endpoint; Legacy MQTT IDs are not multi-pack qualified',()=>{
    const states=Array(5).fill(null),last=[0,T,T,T,T],hosts=Array.from({length:5},(_,i)=>'pack-'+i+'.test');
    for(let i=0;i<5;i++)states[i]=evaluateBroadcastWatchdog(hosts[i],502,states[i],last[i],T).state;
    for(let i=1;i<5;i++)last[i]=T+119000;
    const decisions=hosts.map((host,i)=>evaluateBroadcastWatchdog(host,502,states[i],last[i],T+120000));
    assert.deepEqual(decisions.map(x=>!!x.action),[true,false,false,false,false]);
    assert.deepEqual(decisions[0].action,[{action:'close',host:hosts[0],port:502},
        {payload:'reconnect',host:hosts[0],port:502}]);
    for(let i=1;i<5;i++)assert.equal(decisions[i].state,states[i]);
    // Distinct transport state is not sufficient for safe HA integration.
    // The existing Legacy publisher intentionally uses BMS_<id> without pack.
    const mqtt='39f7fd7720e246a1';
    const a=runtime(own).run(mqtt)({payload:{SOC_P:55},bms_numero:2,pack_id:'pack_1'});
    const b=runtime(own).run(mqtt)({payload:{SOC_P:55},bms_numero:2,pack_id:'pack_2'});
    const topics=x=>outputs(x).map(m=>m.topic).filter(Boolean);
    assert(topics(a).length>0);
    assert.deepEqual(topics(a),topics(b)); // current limitation, not a feature
});
function pinned() {
    const bytes=fs.readFileSync(process.env.PINNED_MULTIPACK_FLOW);
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),
        'd9c9c89dcc620d6b1d177866b0ada6e686a4129f041eae7b52f6daed5a437bda');
    return JSON.parse(bytes);
}
const defs=Array.from({length:5},(_,i)=>['pack_'+(i+1),
    {transport:'tcp',host:'pack-'+(i+1)+'.test',port:5001+i,bus_id:'bus-'+(i+1)}]);
const config={multi_pack_enabled:true,bms_broadcasting:true,jkbmsActiveRequested:false,
    jkbms_active_polling_enabled:false,jkbms_pack_defs:Object.fromEntries(defs)};
function packet(payload,pack='pack_1') {
    const index=Number(pack.slice(-1));
    return {payload:{topic:'broadcast/jkbms_reply',payload,pack_id:pack,bus_id:'bus-'+index,
        _transport:'tcp'},pack_id:pack,bus_id:'bus-'+index,_transport:'tcp'};
}
test('pinned experimental Multi-Pack audit reproduces unresolved identity and provenance cases',
    {skip:!process.env.PINNED_MULTIPACK_FLOW},()=>{
        // Reference-only evidence of a deliberately experimental checkpoint.
        // Never mistake these observed failures for a compatibility contract.
        const r=runtime(pinned(),config),decode=r.run(router);
        assert.equal(decode(packet(frame(2,2,11))),null);
        const switched=outputs(decode(packet(frame(1,4,12))));
        assert.deepEqual(switched.map(m=>[m.bms_type,m.bms_numero,m.payload[20]]),
            [['data',4,11],['setup',4,12]]);
        const corrupt=frame(1,2,13);corrupt[307]^=1;
        assert.equal(issue1668CheckReply(corrupt).ok,false);
        assert.equal(outputs(decode(packet(corrupt)))[0].bms_numero,2);
        const conflicting=packet(frame(1,2,14),'pack_2');conflicting.pack_id='pack_1';
        assert.equal(outputs(decode(conflicting))[0].pack_id,'pack_2');
        const noOrigin={payload:{topic:'broadcast/jkbms_reply',payload:frame(1,2,15)}};
        assert.equal(outputs(decode(noOrigin))[0].pack_id,'pack_1');
});
test('pinned Multi-Pack reference emits 308-prefix early and its per-pack retry still stops after one timeout',
    {skip:!process.env.PINNED_MULTIPACK_FLOW},()=>{
        const nodes=pinned(),run=runtime(nodes,config);
        const r=run.run(framer);
        const wire=Buffer.concat([frame(2,2,20),Buffer.from([0x42,0x43])]);
        const msg=payload=>({payload,pack_id:'pack_1',bus_id:'bus-1',_transport:'tcp'});
        assert.equal(outputs(r(msg(wire.subarray(0,308))))[0].payload.payload.length,308);
        // Same 310-byte wire with no chunk boundary is held until the marker.
        const r2=runtime(nodes,config).run(framer);
        assert.equal(r2(msg(wire)),null);
        const final=outputs(r2(msg(Buffer.from([0x55,0xaa,0xeb,0x90]))));
        assert.equal(final[0].payload.payload.length,310);
        assert.equal(issue1668CheckReply(final[0].payload.payload).ok,false);
        const ids=['0827976bdeec2605','282f1551407bb515','66af48c19b32364d',
            'b1ae45ba3d9b5c2a','36e8d8ebac3a4ede'];
        for(let i=0;i<5;i++) {
            const w=runtime(nodes,config),tick=w.run(ids[i]);
            const lastKey=i===0?'lastDataTs':'lastDataTs_pack_'+(i+1);
            w.states.flow.set(lastKey,0);
            assert.equal(tick({}),null);
            w.setTime(130000);assert.equal(tick({}),null);
            w.states.flow.set(lastKey,T);
            const first=tick({});
            assert.equal(first[0].action,'close');
            assert.equal(first[0].pack_id,'pack_'+(i+1));
            assert.equal(w.states.flow.get(lastKey),0);
            w.setTime(260000);assert.equal(tick({}),null);
        }
});
