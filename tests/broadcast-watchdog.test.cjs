'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const {readEffectiveCommunityFlow}=require('./helpers/effective-flow.cjs');
const {evaluateBroadcastWatchdog,delayedBroadcastConnect}=require('../rootfs/etc/node-red/community/broadcast-watchdog.cjs');
const nodes=readEffectiveCommunityFlow();
const watchdog='0827976bdeec2605', reconnect='32876ca350d40cd8';
const T=1700000000000;
function runtime(flowNodes=nodes) {
    const maps={flow:new Map(),context:new Map(),global:new Map()};
    const store=k=>({get:x=>maps[k].get(x),set:(x,v)=>maps[k].set(x,v)});
    const logs=[];
    const node={warn:x=>logs.push(x),log:x=>logs.push(x)};
    let now=T;
    const run=(id,field='func')=>{
        const f=new Function('msg','Buffer','node','flow','context','global','Date',
            flowNodes.find(n=>n.id===id)[field]);
        return msg=>f(msg,Buffer,node,store('flow'),store('context'),store('global'),{now:()=>now});
    };
    const call=run(watchdog), connect=run(reconnect), init=run(watchdog,'initialize');
    for(const [k,v] of Object.entries({bms_broadcasting:true,use_gateway:true,
        gateway_ip:'gateway.test',gateway_port:502}))maps.global.set(k,v);
    return {maps,logs,call,connect,init,setTime:t=>{now=T+t;},now:()=>now};
}
const expectedRetry=(host='gateway.test',port=502)=>
    [{action:'close',host,port},{payload:'reconnect',host,port}];
test('recover on cold no-data start, retry rate-limited without inventing traffic',()=>{
    const r=runtime();
    r.maps.flow.set('battery-status','preserved');
    r.maps.flow.set('lastDataTs',T-1000000);
    r.maps.context.set('issue202_retry',{stale:true});
    r.init({});
    assert.equal(r.maps.flow.get('lastDataTs'),0);
    assert.equal(r.maps.flow.get('battery-status'),'preserved');
    assert.equal(r.maps.context.get('issue202_retry'),null);
    assert.equal(r.call({}),null);
    r.setTime(119999);assert.equal(r.call({}),null);
    r.setTime(120000);assert.deepEqual(r.call({}),expectedRetry());
    r.setTime(120001);assert.equal(r.call({}),null);
    r.setTime(239999);assert.equal(r.call({}),null);
    r.setTime(240000);assert.deepEqual(r.call({}),expectedRetry());
    assert.equal(r.maps.flow.get('lastDataTs'),0);
    assert.equal(r.logs.length,2);
});
test('recent traffic suppresses reconnect; actual timestamp remains unchanged through repeated outage',()=>{
    const r=runtime();
    r.maps.flow.set('lastDataTs',T);
    assert.equal(r.call({}),null);
    r.setTime(120000);assert.deepEqual(r.call({}),expectedRetry());
    assert.equal(r.maps.flow.get('lastDataTs'),T);
    r.setTime(180000);r.maps.flow.set('lastDataTs',r.now());
    r.setTime(240000);assert.equal(r.call({}),null);
    r.setTime(299999);assert.equal(r.call({}),null);
    r.setTime(300000);assert.deepEqual(r.call({}),expectedRetry());
    r.setTime(420000);assert.deepEqual(r.call({}),expectedRetry());
    assert.equal(r.maps.flow.get('lastDataTs'),T+180000);
});
test('mode/endpoint guards, delayed connect and clock rollback preserve unrelated state',()=>{
    const r=runtime();r.maps.flow.set('lastDataTs',T-136000);
    const retry=r.call({});
    assert.deepEqual(retry,expectedRetry());
    assert.deepEqual(r.connect(retry[1]),{action:'connect',host:'gateway.test',port:502});
    for(const key of ['bms_broadcasting','use_gateway']) {
        r.maps.global.set(key,false);assert.equal(r.connect(retry[1]),null);
        assert.equal(r.call({}),null);
        assert.equal(r.maps.context.get('issue202_retry'),null);
        r.maps.global.set(key,true);
    }
    assert.equal(r.connect({payload:'other',host:'gateway.test',port:502}),null);
    assert.equal(r.connect({payload:'reconnect'}),null);
    r.call({});
    r.maps.global.set('gateway_ip','another.test');
    assert.equal(r.connect(retry[1]),null);
    assert.equal(r.call({}),null);
    r.setTime(119999);assert.equal(r.call({}),null);
    r.setTime(120000);assert.deepEqual(r.call({}),expectedRetry('another.test'));
    for(const bad of [0,65536,1.5,'502',undefined]) {
        r.maps.global.set('gateway_port',bad);assert.equal(r.call({}),null);
        assert.equal(r.maps.context.get('issue202_retry'),null);
    }
    r.maps.global.set('gateway_port',502);
    r.maps.global.set('gateway_ip',' ');assert.equal(r.call({}),null);
    r.maps.global.set('gateway_ip','another.test');
    r.maps.flow.set('lastDataTs',T+999999);
    r.setTime(10);assert.equal(r.call({}),null);
    r.setTime(5);assert.equal(r.call({}),null); // backwards clock rearms
    assert.equal(r.maps.flow.get('lastDataTs'),T+999999);
    assert.deepEqual(evaluateBroadcastWatchdog('gateway.test',502,null,0,T),
        {state:{host:'gateway.test',port:502,startedAt:T,lastAttemptAt:0},action:null});
    assert.equal(delayedBroadcastConnect(retry[1],true,false,'gateway.test',502),null);
});
// Optional, locally supplied pinned upstream source oracle. Never fetch
// network data during the suite or copy the upstream flow into this repo.
test('generated watchdog matches pinned upstream RC2 on deterministic lifecycle scenarios',
    {skip:!process.env.PINNED_RC2_FLOW},()=>{
        const bytes=fs.readFileSync(process.env.PINNED_RC2_FLOW);
        assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),
            '5ac0426a59b7949f7260927a27dea80b3d0370dc724982fdf359db7c21eb29a3');
        const rc2=JSON.parse(bytes);
        const a=runtime(),b=runtime(rc2);
        let count=0;
        function both(operation) {
            assert.deepEqual(operation(a),operation(b));
            assert.deepEqual(a.maps,b.maps);
            assert.deepEqual(a.logs,b.logs);
            count++;
        }
        both(r=>r.init({}));
        for(const t of [0,119999,120000,120001,239999,240000])both(r=>{r.setTime(t);return r.call({});});
        both(r=>{r.maps.flow.set('lastDataTs',r.now());return r.call({});});
        both(r=>{r.setTime(360000);return r.call({});});
        both(r=>r.connect(expectedRetry()[1]));
        both(r=>{r.maps.global.set('gateway_ip','another.test');return r.connect(expectedRetry()[1]);});
        both(r=>r.call({}));
        both(r=>{r.setTime(480000);return r.call({});});
        both(r=>{r.maps.global.set('gateway_port',0);return r.call({});});
        both(r=>{r.maps.global.set('gateway_port',502);r.maps.global.set('use_gateway',false);return r.call({});});
        both(r=>{r.maps.global.set('use_gateway',true);r.setTime(1);return r.call({});});
        assert.equal(count,16);
});
test('pinned RC2 and fork produce identical framing and routing on all splits of synthetic mixed stream',
    {skip:!process.env.PINNED_RC2_FLOW},()=>{
        const bytes=fs.readFileSync(process.env.PINNED_RC2_FLOW);
        assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),
            '5ac0426a59b7949f7260927a27dea80b3d0370dc724982fdf359db7c21eb29a3');
        const rc2=JSON.parse(bytes);
        const {jkSum8,modbusCrc16}=require('../rootfs/etc/node-red/community/protocol-integrity.cjs');
        function frame(type,id,length=308){
            const b=Buffer.alloc(length,0x24);b.set([0x55,0xaa,0xeb,0x90,type]);
            if(type===1)b.writeUInt32LE(id,270);
            b[299]=jkSum8(b,0,299);
            if(length===308){
                b.set([id,0x10,0x16,type===1?0x1e:0x20,0,1],300);
                b.writeUInt16LE(modbusCrc16(b,300,306),306);
            }
            return b;
        }
        function poll(id,reg=0x20){
            const b=Buffer.from([id,0x10,0x16,reg,0,1,2,0,0,0,0]);
            b.writeUInt16LE(modbusCrc16(b,0,9),9);return b;
        }
        const corrupt=frame(2,2);corrupt[50]^=1;
        const wrongAck=frame(1,4);wrongAck.writeUInt32LE(3,270);wrongAck[299]=jkSum8(wrongAck,0,299);
        const stream=Buffer.concat([poll(1,0x1e),frame(2,1),frame(1,1),poll(15),
            frame(2,15),frame(1,15),corrupt,wrongAck,frame(2,3,300),frame(1,3),poll(14)]);
        function replay(flowNodes,chunks) {
            const states={flow:new Map(),context:new Map(),global:new Map()};
            const store=k=>({get:x=>states[k].get(x),set:(x,v)=>states[k].set(x,v)});
            const node={warn(){},log(){},error(){},debug(){}};
            const run=id=>{
                const fn=new Function('msg','Buffer','node','flow','context','global','Date',
                    flowNodes.find(n=>n.id===id).func);
                return msg=>fn(msg,Buffer,node,store('flow'),store('context'),store('global'),{now:()=>T});
            };
            const framer=run('3328d11cbeec411c'), route=run('86a0f48a516a10b6');
            const frames=[],routed=[];
            for(const payload of chunks)for(const x of framer({payload})?.[0]||[]){
                frames.push(x);routed.push(route(x));
            }
            return {frames,routed,tail:states.flow.get('rs485_buffer'),
                slave:states.flow.get('last_modbus_slave_broadcast')};
        }
        let count=0;
        for(let i=0;i<=stream.length;i++){
            const chunks=[stream.subarray(0,i),stream.subarray(i)];
            assert.deepEqual(replay(nodes,chunks),replay(rc2,chunks));count++;
        }
        const bytewise=[...stream].map(x=>Buffer.from([x]));
        assert.deepEqual(replay(nodes,bytewise),replay(rc2,bytewise));count++;
        assert.equal(count,2491);
});
