// Real packaged TCP client, Broadcast Framer and decoder on loopback only.
// No MQTT broker, HA API, BMS commands, or production endpoints are involved.
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function frame(type,id,marker,ack=id){
  const b=Buffer.alloc(308);
  b.set([0x55,0xaa,0xeb,0x90,type]);b[20]=marker;
  if(type===1)b.writeUInt32LE(id>>>0,270);
  b[299]=b.subarray(0,299).reduce((s,v)=>(s+v)&255,0);
  b.set([ack,0x10,0x16,type===1?0x1e:0x20,0,1],300);
  let crc=0xffff;
  for(let i=300;i<306;i++){crc^=b[i];for(let j=0;j<8;j++)crc=(crc&1)?(crc>>>1)^0xa001:crc>>>1;}
  b.writeUInt16LE(crc,306);return b;
}
async function main(){
  const nodes=JSON.parse(fs.readFileSync('/etc/node-red/flows.json','utf8')),byId=new Map(nodes.map(n=>[n.id,n]));
  const ids=['ca2e41c5da775228','3328d11cbeec411c','86a0f48a516a10b6'];
  const selected=ids.map(id=>structuredClone(byId.get(id)));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jkbms-broadcast-wire-'));
  let child,log='',socket;
  const seen=[];
  let lineBuffer='';
  const server=net.createServer(s=>{socket=s;s.on('error',()=>{});});
  const waitUntil=async(predicate,timeout,msg)=>{
    const end=Date.now()+timeout;
    while(Date.now()<end){if(child?.exitCode!==null&&child?.exitCode!==undefined)throw Error('Node-RED exited: '+log.slice(-6000));if(predicate())return;await sleep(100);}
    throw Error(msg+'\n'+log.slice(-6000));
  };
  const expected=[];
  function makeStream(){
    const frames=[];
    for(const id of [0,1,2,4,15]){
      // Exercise DATA and SETUP arriving independently in the same stream.
      frames.push(frame(2,id,id+10),frame(1,id,id+10));
      expected.push({id,kind:'data',marker:id+10},{id,kind:'setup',marker:id+10});
    }
    const badBody=frame(2,2,90);badBody[88]^=1;
    const badCRC=frame(2,4,91);badCRC[307]^=1;
    const badIdentity=frame(1,16,92,2);
    const wrongAck=frame(1,1,93,4);
    frames.push(badBody,badCRC,badIdentity,wrongAck);
    // A following JK header is required to flush the existing Framer's last frame.
    frames.push(Buffer.from([0x55,0xaa,0xeb,0x90]));
    return Buffer.concat(frames);
  }
  try{
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    const port=server.address().port,tab='lab202broadcast';
    for(const n of selected){n.z=tab;delete n.g;}
    selected[0].wires=[[ids[1]]];selected[1].wires=[[ids[2]]];selected[2].wires=[['lab202sink']];
    const initial={id:'lab202start',type:'inject',z:tab,name:'initial connect',props:[{p:'payload'}],repeat:'',once:true,onceDelay:1,payloadType:'date',wires:[['lab202config']]};
    const config={id:'lab202config',type:'function',z:tab,name:'LAB loopback only',func:`global.set('bms_broadcasting',true);global.set('use_gateway',true);global.set('nb_jkbms',5);global.set('gateway_ip','127.0.0.1');global.set('gateway_port',${port});return {action:'connect',host:'127.0.0.1',port:${port}};`,outputs:1,wires:[[ids[0]]]};
    const sink={id:'lab202sink',type:'function',z:tab,name:'Capture verified BMS identity',func:"if(msg.bms_type==='data'||msg.bms_type==='setup'){node.warn('LAB_FRAME '+JSON.stringify({id:msg.bms_numero,kind:msg.bms_type,marker:msg.payload[20]}));}return null;",outputs:1,wires:[[]]};
    fs.writeFileSync(path.join(dir,'flows.json'),JSON.stringify([{id:tab,type:'tab',label:'LAB #202 broadcast'},initial,config,...selected,sink]));
    fs.symlinkSync('/opt/node_modules',path.join(dir,'node_modules'),'dir');
    fs.copyFileSync('/opt/package.json',path.join(dir,'package.json'));
    fs.writeFileSync(path.join(dir,'settings.js'),"module.exports={uiHost:'127.0.0.1',uiPort:1880,disableEditor:true,flowFile:'flows.json',credentialSecret:false,logging:{console:{level:'info',metrics:false,audit:false}}};");
    child=spawn(process.execPath,['/opt/node_modules/node-red/red.js','--userDir',dir,'--settings',path.join(dir,'settings.js'),'flows.json'],{cwd:'/opt',env:{...process.env,NODE_PATH:'/opt/node_modules'},stdio:['ignore','pipe','pipe']});
    for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{
      log=(log+data.toString()).slice(-40000);process.stdout.write(data);
      lineBuffer+=data.toString();const lines=lineBuffer.split('\n');lineBuffer=lines.pop();
      for(const line of lines){const match=line.match(/LAB_FRAME (\{.*\})/);if(match){try{seen.push(JSON.parse(match[1]));}catch(e){console.error('invalid capture',e);}}}
    });
    await waitUntil(()=>socket,60000,'initial TCP connect missing');
    const wire=makeStream(),sizes=[1,2,3,7,23,41,64,108,159,278,313,376,50,75,19,1024];let i=0;
    for(let offset=0;offset<wire.length;){const n=sizes[i++%sizes.length];socket.write(wire.subarray(offset,offset+n));offset+=n;await sleep(15);}
    await waitUntil(()=>seen.length>=expected.length,10000,'valid frame did not reach decoder');
    await sleep(1000);
    // Compare identity/type/marker one-for-one; no output from any corrupted frame.
    assert.deepEqual(seen,expected);
    assert(!/\[error\].*function:/i.test(log),'Function node error');
    console.log('PASS real TCP -> framer -> integrity gate -> DATA/SETUP: Master 0 and addresses 1,2,4,15; bad body, CRC and identity rejected.');
  }finally{
    if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(r=>child.once('exit',r)),sleep(4000)]);if(child.exitCode===null)child.kill('SIGKILL');}
    if(socket)socket.destroy();server.close();fs.rmSync(dir,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
