'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const flows=JSON.parse(fs.readFileSync(path.join(__dirname,'../rootfs/etc/node-red/flows.json'),'utf8'));
const byId=new Map(flows.map(n=>[n.id,n]));
const wd=byId.get('0827976bdeec2605'),reset=byId.get('83178e5db35c9862'),reconnect=byId.get('32876ca350d40cd8');
function map(){
  const m=new Map();
  return {get:k=>m.get(k),set:(k,v)=>m.set(k,v)};
}
function fixture(){
  let now=1000000;
  const global=map(),flow=map(),context=map(),warnings=[];
  const clock={now:()=>now},node={warn:s=>warnings.push(s)};
  const run=(source,msg={})=>new Function('msg','global','flow','context','node','Date',source)(msg,global,flow,context,node,clock);
  global.set('use_gateway',true);global.set('bms_broadcasting',true);
  global.set('gateway_ip','127.0.0.1');global.set('gateway_port',4196);
  run(wd.initialize);
  return {global,flow,context,warnings,now:()=>now,jump:t=>now=t,advance:ms=>now+=ms,
    tick:()=>run(wd.func),receive:()=>run(reset.func),connect:msg=>run(reconnect.func,msg),initialize:()=>run(wd.initialize)};
}
function actions(f,out){
  assert.deepEqual(out[0],{action:'close',host:'127.0.0.1',port:4196});
  assert.deepEqual(f.connect(out[1]),{action:'connect',host:'127.0.0.1',port:4196});
}
test('Issue #202: 14-hour silent TCP link retries 420 times without fabricating data',()=>{
  const f=fixture();f.receive();const last=f.flow.get('lastDataTs');let attempts=0;
  for(let i=1;i<=14*3600/30;i++){
    f.advance(30000);const out=f.tick();
    if(i%4===0){actions(f,out);attempts++;}
    else assert.equal(out,null);
    assert.equal(f.flow.get('lastDataTs'),last);
  }
  assert.equal(attempts,420);assert.equal(f.warnings.length,420);
});
test('Issue #202: an unreachable gateway at first startup also retries',()=>{
  const f=fixture();assert.equal(f.tick(),null);f.advance(119999);assert.equal(f.tick(),null);
  f.advance(1);actions(f,f.tick());assert.equal(f.flow.get('lastDataTs'),0);
  f.advance(120000);actions(f,f.tick());assert.equal(f.flow.get('lastDataTs'),0);
});
test('Issue #202: successful reconnect clears the timeout naturally, then another outage recovers',()=>{
  const f=fixture();f.receive();f.advance(120000);actions(f,f.tick());
  f.advance(2000);f.receive();
  for(let i=0;i<20;i++){f.advance(30000);assert.equal(f.tick(),null);f.receive();}
  f.advance(119999);assert.equal(f.tick(),null);
  f.advance(1);actions(f,f.tick());f.advance(2000);f.receive();assert.equal(f.tick(),null);
  assert.equal(f.warnings.length,2);
});
test('Issue #202: reset after Node-RED restart does not reuse persisted retry state',()=>{
  const f=fixture();f.receive();f.advance(120000);actions(f,f.tick());
  f.initialize();assert.equal(f.tick(),null);f.advance(119999);assert.equal(f.tick(),null);
  f.advance(1);actions(f,f.tick());
});
test('Issue #202: invalid endpoint and non-Broadcast transport do not emit reconnect actions',()=>{
  for(const [key,value] of [['gateway_ip',''],['gateway_port',0],['gateway_port',65536],['gateway_port',undefined],['use_gateway',false],['bms_broadcasting',false]]){
    const f=fixture();f.receive();f.global.set(key,value);f.advance(9999999);assert.equal(f.tick(),null);
  }
});
test('Issue #202: delayed reconnect is suppressed when mode or endpoint changes',()=>{
  for(const [key,value] of [['use_gateway',false],['bms_broadcasting',false],['gateway_ip','127.0.0.2'],['gateway_port',4197]]){
    const f=fixture();f.receive();f.advance(120000);const out=f.tick();
    f.global.set(key,value);assert.equal(f.connect(out[1]),null);
  }
});
test('Issue #202: clock rollback does not permanently inhibit retries',()=>{
  const f=fixture();f.receive();f.advance(120000);actions(f,f.tick());
  f.jump(500000);assert.equal(f.tick(),null);f.advance(120000);actions(f,f.tick());
});
test('all packaged Function nodes compile and all wire IDs resolve',()=>{
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  for(const n of flows){
    for(const id of (n.wires||[]).flat())assert(byId.has(id),n.id+' references missing '+id);
    if(n.type==='function'){
      for(const prop of ['func','initialize','finalize']){
        try{new AsyncFunction('msg','node','context','flow','global','env',n[prop]||'');}
        catch(e){assert.fail(n.id+' '+n.name+' '+prop+' '+e.message);}
      }
    }
  }
});
