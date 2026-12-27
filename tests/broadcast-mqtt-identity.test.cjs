'use strict';
// The original #166 Function bodies are retained as a differential oracle.
// Compare the generated runtime functions, not a second hand-written MQTT
// implementation, for complete output, message mutations, logs and context.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {readEffectiveCommunityFlow} = require('./helpers/effective-flow.cjs');
const original = require('../rootfs/etc/node-red/issue166-functions.json');
const {parseBroadcastMqttId} = require('../rootfs/etc/node-red/community/broadcast-mqtt-identity.cjs');
const current = new Map(readEffectiveCommunityFlow().map(n => [n.id,n]));
const ids = {
    data:'39f7fd7720e246a1', setup:'2321fa6d9d473fda',
    extract:'74eab2ca3f15f736', alarms:'7d0985c839cd5ee2'
};
const copy = v => structuredClone(v);
function runner(source) {
    const trace = [], stores = {flow:new Map(),context:new Map(),global:new Map()};
    const wrap = kind => ({
        get(key) {
            trace.push([kind,'get',key]);
            return stores[kind].get(key);
        },
        set(key,value) {
            trace.push([kind,'set',key,copy(value)]);
            stores[kind].set(key,value);
        }
    });
    const node = Object.fromEntries(['warn','log','error','debug'].map(method =>
        [method, (...args) => trace.push(['node',method,...args.map(copy)])]));
    const clock = {now:()=>1700000000000};
    const invoke = new Function('msg','Buffer','node','flow','context','global','Date',source);
    return {
        call(msg) {
            const out=invoke(msg,Buffer,node,wrap('flow'),wrap('context'),wrap('global'),clock);
            return {out,msg};
        },
        stores, trace
    };
}
function pair(kind) {
    const id=ids[kind], generated=current.get(id);
    assert(generated?.func.includes('function parseBroadcastMqttId('),kind);
    return [runner(original[id]),runner(generated.func)];
}
function compare(runners, message) {
    // Separate messages because the real Node-RED functions may mutate them.
    const [old,next]=runners;
    const expected=old.call(message()), actual=next.call(message());
    assert.deepEqual(actual,expected);
    assert.deepEqual(next.trace,old.trace);
    assert.deepEqual(next.stores,old.stores);
    return actual.out;
}
function fixture(kind, raw) {
    const payload = {
        data:()=>({SOC_P:55,Cell_1_volt_V:3.2,Cell_2_volt_V:3.3,Heating_B:1,
            dry_status_N:3,Total_runtime_S:3600,charge_status_N:1,charge_status_time_S:90}),
        setup:()=>({BMS_A:'JK',Device_address_N:2,Cell_count_N:16,Cell_RCV_V:3.45}),
        extract:()=>{const b=Buffer.alloc(308);b[166]=0x20;b[168]=0x02;return b;},
        alarms:()=>({error_code:32,errors:['Battery over-voltage protection']})
    }[kind]();
    return {bms_numero:raw,bms_adresse:2,payload};
}
const corpus = [
    ...Array.from({length:25},(_,i)=>i-4).flatMap(n=>[n,String(n),'0'+n]),
    -0,'master','MASTER','MaStEr','master ',' master','2\n','15\r\n',
    '0x02','0b10','2.0','2e0','+2','-0','2abc',' 2','2 ','\t','',
    null,undefined,NaN,Infinity,-Infinity,1.25,1e15,{},[],[2],true,false,
    2n,Symbol('2'),new Number(2),new String('2')
];
test('pure Broadcast identity result exactly matches the original #166 alarm reader',()=>{
    for(const raw of corpus) {
        const old=runner(original[ids.extract]).call(fixture('extract',raw)).out;
        assert.equal(parseBroadcastMqttId(raw),old===null?null:old.bms_numero,String(raw));
    }
});
test('all four generated Broadcast paths preserve exact existing identity and output for every input',()=>{
    for(const kind of Object.keys(ids))for(const raw of corpus) {
        const p=pair(kind);
        const out=compare(p,()=>fixture(kind,raw));
        // Invalid identities should never create flow or global state.
        if(parseBroadcastMqttId(raw)===null) {
            assert.deepEqual(out,kind==='alarms'?[null,null]:null);
            assert.equal(p[1].stores.flow.size,0);
            assert.equal(p[1].stores.global.size,0);
        }
    }
});
test('valid broadcast master and all 15 slave identities preserve distinct MQTT topics and HA discovery IDs',()=>{
    for(const kind of ['data','setup','alarms']) {
        const p=pair(kind);
        const allTopics=new Set();
        for(const raw of ['master',...Array.from({length:15},(_,i)=>i+1)]) {
            const name=raw==='master'?'master':String(raw);
            const out=compare(p,()=>fixture(kind,raw));
            const published=out?.[0];
            assert(Array.isArray(published)&&published.length>0,kind+':'+name);
            const states=published.filter(x=>x.topic.startsWith('BMS_'));
            assert(states.length>0,kind+':'+name);
            assert(states.every(x=>x.topic.startsWith('BMS_'+name+'/')));
            const discovery=published.filter(x=>x.topic.startsWith('homeassistant/'));
            assert(discovery.length>0);
            // Discovery is retained and cannot alias another battery.
            assert(discovery.every(x=>x.retain===true));
            for(const x of discovery) {
                assert(!allTopics.has(x.topic),x.topic);
                allTopics.add(x.topic);
            }
        }
        // Repeated data/setup/alarms with old state must behave identically;
        // the original also supports forced setup discovery republishing.
        for(const raw of [0,2,'MASTER','15']) {
            compare(p,()=>fixture(kind,raw));
        }
        if(kind==='setup'){
            for(const r of p) r.stores.flow.set('forceSetupRepublish_BMS_2',true);
            compare(p,()=>fixture(kind,2));
        }
        compare(p,()=>({...fixture(kind,2),payload:kind==='alarms'?{error_code:0,errors:[]}:{
            ...fixture(kind,2).payload,SOC_P:56,Cell_RCV_V:3.5}}));
    }
});
test('malformed alarm and setup payloads preserve early rejection and diagnostics',()=>{
    for(const kind of ['setup','alarms'])for(const payload of [null,undefined,[],{},17,'not-a-payload']) {
        const p=pair(kind);
        compare(p,()=>({bms_numero:2,payload:copy(payload)}));
    }
    const p=pair('extract');
    compare(p,()=>({bms_numero:'MASTER',bms_adresse:0,payload:Buffer.alloc(20)}));
});
