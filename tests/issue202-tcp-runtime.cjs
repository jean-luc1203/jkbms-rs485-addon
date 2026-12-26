// Physical TCP socket integration for the real packaged Node-RED/tcp-client2.
// Run inside the built HAOS image, not against any production system.
// Runtime ~7 minutes: real 120s watchdog and 2s delay, no accelerated timers.
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
  const nodes=JSON.parse(fs.readFileSync('/etc/node-red/flows.json','utf8'));
  const byId=new Map(nodes.map(n=>[n.id,n]));
  const ids=['ca2e41c5da775228','83178e5db35c9862','93d3ab93bb815c8d','0827976bdeec2605','ab2c8f93200ca93a','32876ca350d40cd8'];
  const selected=ids.map(id=>structuredClone(byId.get(id)));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jkbms202-runtime-'));
  const sockets=new Set(),connections=[],closes=[];
  let child,timer,log='',healthy=false;
  const server=net.createServer(socket=>{
    sockets.add(socket);connections.push(Date.now());
    socket.on('error',()=>{});
    socket.on('close',()=>{sockets.delete(socket);closes.push(Date.now());});
    console.log('Gateway accepted connection',connections.length);
    // Connection 1 receives a startup heartbeat then stays SILENT but open.
    // Connection 2 stays silent. Connection 3 resumes regular bytes.
    if(connections.length===1||connections.length>=3)socket.write(Buffer.from([0x55,0xaa,0xeb,0x90]));
    if(connections.length>=3)healthy=true;
  });
  const waitUntil=async(predicate,timeout,msg)=>{
    const end=Date.now()+timeout;
    while(Date.now()<end){
      if(child?.exitCode!==null&&child?.exitCode!==undefined)throw Error('Node-RED exited: '+log.slice(-6000));
      if(predicate())return;
      await sleep(250);
    }
    throw Error(msg+'\n'+log.slice(-6000));
  };
  try{
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    const port=server.address().port,tab='lab202tab';
    for(const n of selected){n.z=tab;delete n.g;}
    selected[0].wires=[[ids[1]]]; // only last-byte timestamp; no production BMS/MQTT nodes
    const initial={id:'lab202start',type:'inject',z:tab,name:'initial connect',props:[{p:'payload'}],repeat:'',once:true,onceDelay:1,payloadType:'date',wires:[['lab202config']]};
    const config={id:'lab202config',type:'function',z:tab,name:'LAB loopback only',func:`global.set('bms_broadcasting',true);global.set('use_gateway',true);global.set('gateway_ip','127.0.0.1');global.set('gateway_port',${port});return {action:'connect',host:'127.0.0.1',port:${port}};`,outputs:1,wires:[[ids[0]]]};
    fs.writeFileSync(path.join(dir,'flows.json'),JSON.stringify([{id:tab,type:'tab',label:'LAB #202 loopback'},initial,config,...selected]));
    fs.symlinkSync('/opt/node_modules',path.join(dir,'node_modules'),'dir');
    fs.copyFileSync('/opt/package.json',path.join(dir,'package.json'));
    fs.writeFileSync(path.join(dir,'settings.js'),"module.exports={uiHost:'127.0.0.1',uiPort:1880,disableEditor:true,flowFile:'flows.json',credentialSecret:false,logging:{console:{level:'info',metrics:false,audit:false}}};");
    child=spawn(process.execPath,['/opt/node_modules/node-red/red.js','--userDir',dir,'--settings',path.join(dir,'settings.js'),'flows.json'],{cwd:'/opt',env:{...process.env,NODE_PATH:'/opt/node_modules'},stdio:['ignore','pipe','pipe']});
    for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{log=(log+data.toString()).slice(-40000);process.stdout.write(data);});
    await waitUntil(()=>connections.length>=1,60000,'initial TCP connect missing');
    timer=setInterval(()=>{if(healthy)for(const s of sockets)if(!s.destroyed)s.write(Buffer.from([0x55,0xaa,0xeb,0x90]));},5000);
    await waitUntil(()=>connections.length>=2,175000,'first watchdog reconnect missing');
    await waitUntil(()=>connections.length>=3,175000,'second watchdog reconnect missing');
    assert(connections[1]-connections[0]>=115000,'premature first reconnect');
    assert(connections[2]-connections[1]>=115000,'premature second reconnect');
    assert(closes.length>=2,'silent old sockets were not closed');
    console.log('PASS two real watchdog close/connect cycles, now feed live bytes for 150s');
    await sleep(150000);
    assert.equal(connections.length,3,'unexpected reconnect while live TCP bytes arrive');
    assert(!/Unrecognized action: disconnect|Connection already exists/.test(log),'unsupported reconnect action');
    assert.equal(child.exitCode,null,'Node-RED crashed');
    console.log('PASS real Node-RED TCP repeat recovery, no restart required');
  }finally{
    clearInterval(timer);
    if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(r=>child.once('exit',r)),sleep(4000)]);if(child.exitCode===null)child.kill('SIGKILL');}
    for(const s of sockets)s.destroy();
    server.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
