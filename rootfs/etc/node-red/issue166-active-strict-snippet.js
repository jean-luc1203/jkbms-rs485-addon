// ISSUE166 DEV166.11 — strict per-response Active Polling identity.
// Injected directly before each original JK validator or alarm decoder.
// No global polling address is used to assign a response identity.
//
// JK-BMS READ/SETUP/STATIC replies: exactly 308 bytes; body checksum is
// JK sum8 bytes 0..298 vs byte299, and Modbus ACK CRC16 bytes 300..305
// vs 306..307. The ACK's address and register are separately checked.
// FC03 alarms: 9-byte response, CRC16 bytes 0..6 vs 7..8.
// The pure protocol gate is emitted by community/protocol-integrity.cjs.
function issue16611GateStats(kind, verdict) {
    const key = 'issue16611_active_gate';
    let state = flow.get(key);
    if (!state || state.schema !== 1) {
        state = {schema:1,since:Date.now(),seen:0,accepted:0,
            rejected:0,by_kind:{},reasons:{},by_address:{},
            recent_rejections:[],last_report_ts:0};
    }
    state.seen++;
    if (!state.by_kind[kind]) {
        state.by_kind[kind] = {seen:0,accepted:0,rejected:0};
    }
    state.by_kind[kind].seen++;
    if (verdict.ok) {
        state.accepted++;
        state.by_kind[kind].accepted++;
        state.by_address[String(verdict.address)] =
            (state.by_address[String(verdict.address)] || 0) + 1;
    } else {
        state.rejected++;
        state.by_kind[kind].rejected++;
        state.reasons[verdict.reason] =
            (state.reasons[verdict.reason] || 0) + 1;
        state.recent_rejections.push({
            ts:Date.now(),kind:kind,reason:verdict.reason
        });
        if (state.recent_rejections.length > 8)
            state.recent_rejections.shift();
        const rejectNow166 = Date.now();
        if (!state.last_reject_warn_ts ||
            rejectNow166 - state.last_reject_warn_ts >= 60000) {
            node.warn('ISSUE16611_REJECT ' + JSON.stringify({
                kind:kind, reason:verdict.reason, rejected_total:state.rejected
            }));
            state.last_reject_warn_ts = rejectNow166;
        }
    }
    const now = Date.now();
    if (global.get('communication_debug') === true &&
        (!state.last_report_ts || now-state.last_report_ts>=60000)) {
        node.log('ISSUE16611_ACTIVE_GATE ' + JSON.stringify({
            seen:state.seen,accepted:state.accepted,
            rejected:state.rejected,by_kind:state.by_kind,
            reasons:state.reasons,by_address:state.by_address,
            recent_rejections:state.recent_rejections.slice(-4)
        }));
        state.last_report_ts = now;
    }
    flow.set(key,state);
}
if (global.get('bms_broadcasting') === false &&
    ('__KIND16611__' !== 'alarm' ||
     msg.topic === 'Trame-Alarmes-BMS')) {
    const kind16611 = '__KIND16611__';
    const verdict16611 = issue16611Identity(
        msg.payload,kind16611,msg.diag_slave_id
    );
    issue16611GateStats(kind16611,verdict16611);
    if (!verdict16611.ok) return null;
    // Explicitly attach the verified identity to the SAME msg which is
    // forwarded through the buffer-parser. Publishers may only use this ID.
    msg._issue16611_reply_bms = verdict16611.address;
    msg.bms_numero = verdict16611.address;
}
