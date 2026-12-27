'use strict';
// Run only when explicitly selected (CI sets this after npm ci). Real
// locked tcp-client2 + Node-RED, synthetic wire on 127.0.0.1 only.
// No load of production flows, MQTT, HA API, BMS commands or remote hosts.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const {spawn}=require('node:child_process');
const {readEffectiveCommunityFlow}=require('./helpers/effective-flow.cjs');
const {jkSum8,modbusCrc16}=require('../rootfs/etc/node-red/community/protocol-integrity.cjs');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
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
test('locked Node-RED status boundary prevents stale frame and pending DATA across real loopback reconnections',
    {skip:process.env.RUN_PINNED_TCP_LOOPBACK!=='1',timeout:60000},async()=>{
        const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'gaszu-loopback-'));
        const sockets=[],server=net.createServer(s=>{sockets.push(s);s.on('error',()=>{});});
        let child,log='',lines='',exited=false;const records=[];
        const wait=async(pred,msg,ms=12000)=>{
            const until=Date.now()+ms;
            while(Date.now()<until){if(exited)throw Error('Local Node-RED exited before '+msg+'\n'+log.slice(-3000));
                if(pred())return;await sleep(50);}
            throw Error(msg+'\n'+log.slice(-3000));
        };
        try {
            await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
            const port=server.address().port,tab='gaszu_loopback_test';
            const ids=['ca2e41c5da775228','d3ea31d9a994c96c','gaszu_bcast_tcp_status',
                '3328d11cbeec411c','86a0f48a516a10b6'];
            const all=readEffectiveCommunityFlow();
            const selected=ids.map(id=>structuredClone(all.find(x=>x.id===id)));
            for(const n of selected){n.z=tab;delete n.g;}
            selected[0].wires=[[ids[1]]];selected[1].wires=[[ids[3]]]; // status has real scope/wire
            selected[3].wires=[[ids[4]]];selected[4].wires=[['sink']];
            const inject=(id,wires,repeat='',delay=0.2)=>({id,type:'inject',z:tab,
                props:[{p:'payload'}],repeat,once:true,onceDelay:delay,payloadType:'date',wires:[wires]});
            const fn=(id,func,wires)=>({id,type:'function',z:tab,func,outputs:1,wires:[wires]});
            const config=fn('bootstrap',
                `global.set("bms_broadcasting",true);global.set("use_gateway",true);global.set("gateway_ip","127.0.0.1");global.set("gateway_port",${port});return {action:"connect",host:"127.0.0.1",port:${port}};`,
                [ids[0]]);
            const sink=fn('sink',
                'if (msg.bms_type==="data"||msg.bms_type==="setup") node.warn("GASZU_TEST "+JSON.stringify({kind:msg.bms_type,id:msg.bms_numero,marker:msg.payload[20]})); else if(msg.bms_type==="requete")node.warn("GASZU_TEST "+JSON.stringify({kind:"poll",id:msg.bms_adresse}));return null;',[]);
            const monitor=fn('monitor','const b=flow.get("rs485_buffer"); const state={kind:"monitor",tail:b?.length||0,epoch:flow.get("gaszu_broadcast_tcp_epoch")||0};const value=JSON.stringify(state);if(context.get("last")!==value){context.set("last",value);node.warn("GASZU_TEST "+value);}return null;',[]);
            fs.writeFileSync(path.join(dir,'flows.json'),JSON.stringify([{id:tab,type:'tab',label:'Synthetic local loopback'},
                inject('start',['bootstrap']),config,inject('probe',['monitor'],'0.1'),monitor,...selected,sink]));
            fs.symlinkSync(path.join(root,'node_modules'),path.join(dir,'node_modules'),'dir');
            fs.copyFileSync(path.join(root,'package.json'),path.join(dir,'package.json'));
            // Port 0 asks the local HTTP server to choose an ephemeral port.
            fs.writeFileSync(path.join(dir,'settings.js'),
                "module.exports={uiHost:'127.0.0.1',uiPort:0,disableEditor:true,flowFile:'flows.json',credentialSecret:false,logging:{console:{level:'info',metrics:false,audit:false}}};");
            child=spawn(process.execPath,[path.join(root,'node_modules/node-red/red.js'),'--userDir',dir,
                '--settings',path.join(dir,'settings.js'),'flows.json'],{cwd:root,stdio:['ignore','pipe','pipe']});
            child.on('exit',()=>{exited=true;});
            for(const io of [child.stdout,child.stderr])io.on('data',data=>{
                log=(log+data.toString()).slice(-40000);lines+=data.toString();
                const split=lines.split('\n');lines=split.pop();
                for(const line of split){const m=line.match(/GASZU_TEST (\{.*\})/);if(m)records.push(JSON.parse(m[1]));}
            });
            await wait(()=>sockets.length>=1,'first local TCP connection');
            sockets[0].write(Buffer.concat([poll(7),frame(2,2,11)]));
            await wait(()=>records.some(r=>r.kind==='monitor'&&r.tail===308&&r.epoch>=1),'first session retained frame');
            const firstEpoch=records.find(r=>r.kind==='monitor'&&r.tail===308).epoch;
            sockets[0].end();
            await wait(()=>sockets.length>=2,'automatic second TCP connection');
            await wait(()=>records.some(r=>r.kind==='monitor'&&r.tail===0&&r.epoch>firstEpoch),
                'actual tcp-client2 status reset retained frame');
            sockets[1].write(Buffer.concat([frame(2,2,22),poll(3)]));
            await wait(()=>records.some(r=>r.kind==='data'&&r.marker===22),'second session data');
            sockets[1].write(Buffer.concat([frame(2,2,31,300),poll(5)]));
            await wait(()=>records.some(r=>r.kind==='poll'&&r.id===5),'second session pending DATA');
            sockets[1].end();
            await wait(()=>sockets.length>=3,'automatic third TCP connection');
            sockets[2].write(Buffer.concat([frame(1,4,34),poll(4)]));
            await wait(()=>records.some(r=>r.kind==='setup'&&r.marker===34),'third session SETUP');
            await sleep(200);
            assert.deepEqual(records.filter(r=>r.kind==='data'||r.kind==='setup'),
                [{kind:'data',id:2,marker:22},{kind:'setup',id:4,marker:34}]);
            assert(!/\[error\].*function:/i.test(log),'Function node error');
        } finally {
            if(child&&!exited){child.kill('SIGTERM');await Promise.race([
                new Promise(resolve=>child.once('exit',resolve)),sleep(3000)]);if(!exited)child.kill('SIGKILL');}
            for(const s of sockets)s.destroy();server.close();fs.rmSync(dir,{recursive:true,force:true});
        }
});
