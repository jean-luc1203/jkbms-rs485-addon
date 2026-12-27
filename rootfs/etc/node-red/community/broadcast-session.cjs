'use strict';
// The locked tcp-client2 1.2.0 emits these exact status forms. Buffer
// messages themselves carry no connection ID. Status boundaries prevent
// retained state crossing reconnects; they cannot identify every old-socket
// byte that the underlying node might emit late.
function isBroadcastTcpBoundary(status) {
    if (!status || status.source?.id !== 'ca2e41c5da775228') return false;
    return (status.fill === 'yellow' && status.shape === 'dot' &&
            typeof status.text === 'string' && status.text.startsWith('Connecting to ')) ||
        (status.fill === 'blue' && status.shape === 'ring' && status.text === 'closed') ||
        (status.fill === 'red' && status.shape === 'ring' &&
            typeof status.text === 'string' && status.text.startsWith('Maximum retries reached for '));
}
function isBroadcastTcpConnected(status) {
    return status?.source?.id === 'ca2e41c5da775228' &&
        status.fill === 'green' && status.shape === 'dot' &&
        typeof status.text === 'string' && status.text.startsWith('Connected to ');
}
function currentBroadcastTcpEpoch(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}
function nextBroadcastTcpEpoch(value) {
    return (currentBroadcastTcpEpoch(value) + 1) % Number.MAX_SAFE_INTEGER;
}
function inlineSessionFramer() {
    return [isBroadcastTcpBoundary,isBroadcastTcpConnected,currentBroadcastTcpEpoch,nextBroadcastTcpEpoch]
        .map(fn=>fn.toString()).join('\n') + `
function resetBroadcastTcpTail(epoch) {
    const tail = normalizeToBuffer(flow.get("rs485_buffer")) || Buffer.alloc(0);
    flow.set("rs485_buffer", Buffer.alloc(0));
    // Undefined retains the original no-poll-sender behavior (master fallback).
    flow.set("last_modbus_slave_broadcast", undefined);
    flow.set("gaszu_broadcast_tcp_buffer_epoch", epoch);
    const stats = flow.get("issue166_framing_passive");
    if (stats && stats.schema === 1 && Array.isArray(stats.last_events)) {
        stats.buffer_retained = 0;
        if (tail.length) {
            stats.discarded_bytes += tail.length;
            stats.discard_calls++;
            if (stats.last_events.length >= 8) stats.last_events.shift();
            stats.last_events.push({ts:Date.now(),discarded_bytes:tail.length,
                short_headers:0,trims:0,trim_bytes:0,buffer_retained:0,session_reset:true});
        }
        flow.set("issue166_framing_passive", stats);
    }
}
const tcpEpochKey = "gaszu_broadcast_tcp_epoch";
if (msg.status) {
    if (global.get("bms_broadcasting") === true && global.get("use_gateway") === true) {
        if (isBroadcastTcpBoundary(msg.status)) {
            const epoch = nextBroadcastTcpEpoch(flow.get(tcpEpochKey));
            flow.set(tcpEpochKey, epoch);
            flow.set("gaszu_broadcast_tcp_ready", false);
            resetBroadcastTcpTail(epoch);
        } else if (isBroadcastTcpConnected(msg.status)) {
            flow.set("gaszu_broadcast_tcp_ready", true);
        }
    }
    return null; // status is never a BMS frame
}
const messageTcpEpoch = msg._gaszu_broadcast_tcp_epoch;
if (messageTcpEpoch !== undefined) {
    if (messageTcpEpoch !== currentBroadcastTcpEpoch(flow.get(tcpEpochKey)) ||
        flow.get("gaszu_broadcast_tcp_ready") === false) return null;
    // The first TCP packet after an upgrade may find a retained untagged
    // tail. The source session is unknown; never combine that tail with it.
    if (flow.get("gaszu_broadcast_tcp_buffer_epoch") !== messageTcpEpoch)
        resetBroadcastTcpTail(messageTcpEpoch);
}
`;
}
function inlineTcpIngress() {
    return currentBroadcastTcpEpoch.toString() + `
msg._transport = "tcp";
if (global.get("bms_broadcasting") === true && global.get("use_gateway") === true) {
    // The pinned buffer-mode node can still deliver a chunk while closing.
    // Once a boundary has been observed, wait for the connected status;
    // unknown state is allowed only for compatibility before the first event.
    if (flow.get("gaszu_broadcast_tcp_ready") === false) return null;
    msg._gaszu_broadcast_tcp_epoch = currentBroadcastTcpEpoch(flow.get("gaszu_broadcast_tcp_epoch"));
}
return msg;`;
}
function inlineDecoderSessionCheck() {
    return currentBroadcastTcpEpoch.toString() + `
const incomingTcpEpoch = msg._gaszu_broadcast_tcp_epoch;
if (incomingTcpEpoch !== undefined &&
    incomingTcpEpoch !== currentBroadcastTcpEpoch(flow.get("gaszu_broadcast_tcp_epoch"))) return null;
`;
}
module.exports={isBroadcastTcpBoundary,currentBroadcastTcpEpoch,nextBroadcastTcpEpoch,
    inlineSessionFramer,inlineTcpIngress,inlineDecoderSessionCheck,isBroadcastTcpConnected};
