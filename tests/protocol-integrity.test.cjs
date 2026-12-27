'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const vm=require('node:vm');
const p=require('../rootfs/etc/node-red/community/protocol-integrity.cjs');

function frame(type,id,length=308) {
  const b=Buffer.alloc(length);
  b.set([0x55,0xaa,0xeb,0x90,type]);
  if(type===1&&length>=274)b.writeUInt32LE(id,270);
  if(length>=300)b[299]=p.jkSum8(b,0,299);
  if(length===308){
    b.set([id,0x10,0x16,{1:0x1e,2:0x20,3:0x1c}[type],0,1],300);
    b.writeUInt16LE(p.modbusCrc16(b,300,306),306);
  }
  return b;
}
test('checksum primitives have independent reference vectors',()=>{
  assert.equal(p.modbusCrc16(Buffer.from('123456789'),0,9),0x4b37);
  assert.equal(p.jkSum8(Buffer.from([0xaa,0xbb,0x07]),0,3),0x6c);
  assert.equal(p.modbusCrc16(Buffer.from([0,0x10,0x16,0x1e,0,1]),0,6),0x5664);
});
test('broadcast allows verified 300/308 profiles, rejects malformed length and checksum',()=>{
  for(const id of [0,1,2,15])for(const type of [1,2]){
    assert.equal(p.issue1668CheckReply(frame(type,id,308)).ok,true);
    assert.deepEqual(p.issue1668CheckReply(frame(type,id,300)),{ok:true,profile:'jk300',type,address:null});
    for(const len of [299,307,309,310])assert.equal(p.issue1668CheckReply(frame(type,id,len)).ok,false);
    const bad=frame(type,id);bad[42]^=1;assert.equal(p.issue1668CheckReply(bad).reason,'jk_checksum');
  }
});
test('active gate derives verified reply identity and rejects late wrong request',()=>{
  for(const [type,kind] of [[1,'setup'],[2,'data'],[3,'static']]){
    const b=frame(type,2);
    assert.deepEqual(p.issue16611Identity(b,kind,2),{ok:true,reason:'ok',address:2});
    assert.equal(p.issue16611Identity(b,kind,3).reason,'request_reply_mismatch');
    b[306]^=1;assert.equal(p.issue16611Identity(b,kind,2).reason,'ack_crc16');
  }
});
test('inlined Node-RED functions and direct exports agree over valid and invalid frames',()=>{
  const broadcast=vm.runInNewContext(p.inlineForNodeRed('broadcast')+'\nissue1668CheckReply',{Buffer});
  const active=vm.runInNewContext(p.inlineForNodeRed('active')+'\nissue16611Identity',{Buffer});
  // Compare across VM realms by canonical value, without altering return shapes.
  const j=x=>JSON.stringify(x);
  for(const id of [0,1,2,15,16])for(const type of [1,2,3])for(const len of [300,308,310]){
    const b=frame(type,id,len),kind={1:'setup',2:'data',3:'static'}[type];
    for(const variant of [b,Buffer.from(b)]){
      if(variant!==b)variant[42]^=1;
      assert.equal(j(broadcast(variant)),j(p.issue1668CheckReply(variant)));
      assert.equal(j(active(variant,kind,id)),j(p.issue16611Identity(variant,kind,id)));
    }
  }
  assert.throws(()=>p.inlineForNodeRed('unknown'));
});
