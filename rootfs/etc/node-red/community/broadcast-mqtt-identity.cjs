'use strict';
// Community #166 identifier contract, extracted from the four Broadcast
// DATA/SETUP/alarm paths. Original code copyright Simply Home Energy /
// Jean-Luc Martinelli; see LICENSE. This does not authenticate a frame; the
// existing protocol gate and validation filters retain that responsibility.
// Do not reuse for Active Polling: the latter requires a verified reply ID
// of 1..15 and explicitly checks for conflicts with the parsed message.
function parseBroadcastMqttId(raw) {
    // Preserve the upstream type checks, regex and master alias exactly.
    // Avoid generic numeric coercion (null, bare whitespace, hex, objects).
    const id = (typeof raw === "string" && raw.toLowerCase() === "master")
        ? 0 : (typeof raw === "number" ||
            (typeof raw === "string" && /^(0|[1-9]|1[0-5])$/.test(raw)))
            ? Number(raw) : NaN;
    return Number.isInteger(id) && id >= 0 && id <= 15 ? id : null;
}

// Inline the tested pure function at build time; Node-RED Function nodes
// remain self-contained without new runtime modules or context settings.
function inlineBroadcastMqttIdentity() {
    return parseBroadcastMqttId.toString() + '\n';
}
module.exports = {parseBroadcastMqttId, inlineBroadcastMqttIdentity};
