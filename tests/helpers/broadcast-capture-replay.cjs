'use strict';
// Offline-only replay of already archived receive chunks. No sockets, MQTT,
// serial access, credentials, or live Node-RED context. Output aggregates only:
// raw payloads, decoded data, identities and timestamps never leave memory.
const fs = require('node:fs');
const {isDeepStrictEqual} = require('node:util');
const {readEffectiveCommunityFlow} = require('./effective-flow.cjs');
const {scanBroadcast} = require('../../rootfs/etc/node-red/community/broadcast-framer.cjs');
const {issue1668CheckReply} = require('../../rootfs/etc/node-red/community/protocol-integrity.cjs');
const framerId = '3328d11cbeec411c';
const routerId = '86a0f48a516a10b6';
const MAX_BYTES = 16 * 1024 * 1024;

function parseCapture(input) {
    if (!Array.isArray(input) || !input.length || input.length > 100000)
        throw new Error('Expected non-empty JSON array of receive chunks (up to 100000)');
    let size = 0;
    return input.map((hex, i) => {
        if(typeof hex !== 'string' || !/^(?:[0-9a-f]{2})+$/i.test(hex))
            throw new Error('Invalid hexadecimal receive chunk at index ' + i);
        size += hex.length / 2;
        if(size > MAX_BYTES) throw new Error('Capture exceeds 16 MiB');
        return Buffer.from(hex, 'hex');
    });
}
function store() {
    const data = new Map();
    return {get:k=>data.get(k),set:(k,v)=>data.set(k,v),data};
}
function runtime(framer, router) {
    const flow=store(), context=store(), global=store();
    const logs=[];
    const node=Object.fromEntries(['warn','log','error','debug'].map(k=>
        [k,(...args)=>logs.push([k,...args])]));
    const clock={now:()=>1700000000000};
    const run = body => {
        const fn = new Function('msg','Buffer','node','flow','context','global','Date',body);
        return msg=>fn(msg,Buffer,node,flow,context,global,clock);
    };
    return {receive:run(framer), route:run(router), flow,context,global,logs};
}
function replayCapture(chunks) {
    const flow = new Map(readEffectiveCommunityFlow().map(n=>[n.id,n]));
    const candidate=runtime(flow.get(framerId).func, flow.get(routerId).func);
    // Differential replay: the generated Node-RED adapter must produce the
    // same ordered frames and retained bytes as the standalone tested scanner.
    // The generated router must record the standalone integrity verdict for
    // each complete JK reply. This does not pretend the unpatched upstream
    // router has the same behavior as the strict #166 gate.
    let tail=Buffer.alloc(0), lastSlave;
    let inputBytes=0, polls=0, replies=0, data=0, setup=0, compared=0, mismatches=0;
    for(const chunk of chunks) {
        inputBytes+=chunk.length;
        const got=(candidate.receive({payload:chunk}) || [[]])[0];
        const expected=scanBroadcast(Buffer.concat([tail,chunk]),lastSlave);
        tail=expected.buf;
        if(expected.pollSlaves.length) lastSlave=expected.pollSlaves.at(-1);
        if(!isDeepStrictEqual(got.map(m=>m.payload),expected.frames) ||
           !isDeepStrictEqual(candidate.flow.get('rs485_buffer'),tail) ||
           candidate.flow.get('last_modbus_slave_broadcast')!==lastSlave) mismatches++;
        for(const message of got) {
            const f=message.payload;
            if(f.topic==='broadcast/modbus_poll') polls++;
            const isReply=f.topic==='broadcast/jkbms_reply';
            const verdict=isReply?issue1668CheckReply(f.payload):null;
            const before=candidate.flow.get('issue1668_integrity_gate')||{};
            const counters={seen:before.seen||0,accepted308:before.accepted_308||0,
                accepted300:before.accepted_300_no_ack||0,rejected:before.rejected||0,
                reason:verdict?.reason ? before.reasons?.[verdict.reason]||0 : 0};
            const actual=candidate.route(message);
            compared++;
            if(isReply) {
                replies++;
                const after=candidate.flow.get('issue1668_integrity_gate')||{};
                if(after.seen!==counters.seen+1 ||
                   after.accepted_308!==counters.accepted308+Number(verdict.profile==='jk308') ||
                   after.accepted_300_no_ack!==counters.accepted300+Number(verdict.profile==='jk300') ||
                   after.rejected!==counters.rejected+Number(!verdict.ok) ||
                   (!verdict.ok && (actual!==null ||
                       after.reasons?.[verdict.reason]!==counters.reason+1))) mismatches++;
            }
            const routes=Array.isArray(actual)?actual.flat():[actual];
            for(const r of routes) {
                if(r?.bms_type==='data') data++;
                if(r?.bms_type==='setup') setup++;
                if((r?.bms_type==='data'||r?.bms_type==='setup') &&
                   (!Number.isInteger(r.bms_numero)||r.bms_numero<0||r.bms_numero>15))
                    mismatches++;
            }
        }
    }
    const integrity=candidate.flow.get('issue1668_integrity_gate') || {};
    const framing=candidate.flow.get('issue166_framing_passive') || {};
    return {source:'caller-supplied archived receive chunks (provenance unverified)',
        chunks:chunks.length,inputBytes,polls,replies,routedData:data,routedSetup:setup,
        compared, mismatches, accepted308:integrity.accepted_308||0,
        accepted300WithoutAck:integrity.accepted_300_no_ack||0,
        rejected:integrity.rejected||0,rejectionReasons:integrity.reasons||{},
        retainedBytes:framing.buffer_retained||0,
        accountingErrors:framing.accounting_errors||0,
        status: mismatches || framing.accounting_errors ? 'mismatch' :
            replies && data && setup ? 'comparison_matched' : 'insufficient_data'};
}
if(require.main===module) {
    try {
        if(process.argv.length!==3) throw new Error('Usage: node tests/helpers/broadcast-capture-replay.cjs <capture.json>');
        const path=process.argv[2];
        if(!fs.statSync(path).isFile() || fs.statSync(path).size > 40 * 1024 * 1024)
            throw new Error('Expected a local regular file up to 40 MiB');
        // Suppress parser error details so malformed input cannot echo bytes.
        let input;
        try { input=JSON.parse(fs.readFileSync(path,'utf8')); }
        catch { throw new Error('Invalid capture JSON'); }
        const report=replayCapture(parseCapture(input));
        console.log(JSON.stringify(report,null,2));
        if(report.status!=='comparison_matched')process.exitCode=1;
    } catch { console.error('Replay failed: use a local JSON file of non-empty even-length hexadecimal chunks.'); process.exitCode=1; }
}
module.exports={parseCapture,replayCapture};
