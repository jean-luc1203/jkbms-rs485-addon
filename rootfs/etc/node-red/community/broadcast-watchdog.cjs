'use strict';
// Receive-only TCP gateway watchdog, inspired by verified upstream RC2 #202.
// No bytes are sent to the BMS. Only tcp-client2 connection lifecycle actions
// are returned; the existing Node-RED graph applies its unchanged 2s delay.
function validEndpoint(host, port) {
    return typeof host === 'string' && !!host.trim() &&
        Number.isInteger(port) && port >= 1 && port <= 65535;
}
function evaluateBroadcastWatchdog(host, port, state, rawLast, now) {
    const timeout = 120000;
    if (!validEndpoint(host, port)) return {state:null, action:null};
    const last = Number.isFinite(rawLast) && rawLast > 0 && rawLast <= now ? rawLast : 0;
    if (!state || state.host !== host || state.port !== port ||
        !Number.isFinite(state.startedAt) || state.startedAt > now ||
        !Number.isFinite(state.lastAttemptAt) || state.lastAttemptAt > now) {
        // A separate timer allows recovery even BEFORE the first received byte.
        // On endpoint changes, wait a full timeout rather than chasing old data.
        const changed = state && (state.host !== host || state.port !== port);
        state = {host, port, startedAt:changed ? now : (last || now), lastAttemptAt:0};
    }
    const elapsed = now - Math.max(last, state.startedAt);
    if (elapsed < timeout || (state.lastAttemptAt && now - state.lastAttemptAt < timeout))
        return {state,action:null};
    // Do not reset the last received-data timestamp merely because reconnect
    // was requested. Keep retries rate-limited independently of genuine data.
    return {
        state:{...state,lastAttemptAt:now},
        action:[{action: 'close', host, port},{payload:'reconnect',host,port}],
        warning:'ISSUE16612_TCP_WATCHDOG broadcast gateway: no data since ' +
            Math.round(elapsed/1000) + 's; close then reconnect'
    };
}
function delayedBroadcastConnect(msg, broadcasting, gateway, host, port) {
    if (broadcasting !== true || gateway !== true || msg.payload !== 'reconnect' ||
        msg.host !== host || msg.port !== port) return null;
    return {action:'connect',host:msg.host,port:msg.port};
}
function inlineBroadcastWatchdog() {
    return [validEndpoint,evaluateBroadcastWatchdog].map(fn=>fn.toString()).join('\n') + `
if (global.get('bms_broadcasting') !== true ||
    global.get('use_gateway') !== true) {
    context.set('issue202_retry', null);
    return null;
}
const oldState = context.get('issue202_retry');
const decision = evaluateBroadcastWatchdog(global.get('gateway_ip'), global.get('gateway_port'),
    oldState, flow.get('lastDataTs'), Date.now());
if (decision.state !== oldState) context.set('issue202_retry', decision.state);
if (decision.warning) node.warn(decision.warning);
return decision.action;`;
}
function inlineDelayedBroadcastConnect() {
    return delayedBroadcastConnect.toString() + `
return delayedBroadcastConnect(msg,global.get('bms_broadcasting'),
    global.get('use_gateway'),global.get('gateway_ip'),global.get('gateway_port'));`;
}
// Initialization resets only connection-watchdog timing, never BMS state.
const initializeBroadcastWatchdog = "context.set('issue202_retry', null);\nflow.set('lastDataTs', 0);";
module.exports={evaluateBroadcastWatchdog,delayedBroadcastConnect,
    inlineBroadcastWatchdog,inlineDelayedBroadcastConnect,initializeBroadcastWatchdog};
