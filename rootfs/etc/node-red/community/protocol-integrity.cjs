'use strict';
// Community protocol primitives and strict gates extracted from the upstream
// #166 implementation. No Node-RED globals, I/O, settings or licensing logic.
// Build-time inlining keeps the existing runtime Function nodes self-contained.
// Original code copyright Simply Home Energy / Jean-Luc Martinelli; see LICENSE.
//
// The JK sum8 covers the reply body; Modbus CRC16 covers only the ACK/alarm.
// Ranges are half-open [first,end); callers validate lengths before reading.
function jkSum8(buf, first, end) {
    let sum = 0;
    for (let i = first; i < end; i++) sum = (sum + buf[i]) & 255;
    return sum;
}
function modbusCrc16(buf, first, end) {
    let crc = 0xFFFF;
    for (let i = first; i < end; i++) {
        crc ^= buf[i];
        for (let j = 0; j < 8; j++) {
            crc = (crc & 1) ? ((crc >>> 1) ^ 0xA001) : (crc >>> 1);
        }
    }
    return crc & 0xFFFF;
}

// Identity-only helper: a standard 308-byte reply has an independent
// ACK trailer. This function intentionally does NOT validate the JK body
// checksum or the SETUP payload address; callers keep their existing policy.
function broadcastAckAddress(frame, type) {
    if (!Buffer.isBuffer(frame) || frame.length !== 308 ||
        frame[0] !== 0x55 || frame[1] !== 0xAA ||
        frame[2] !== 0xEB || frame[3] !== 0x90 || frame[4] !== type)
        return null;
    const reg = type === 2 ? 0x20 : 0x1E;
    if (frame[301] !== 0x10 || frame[302] !== 0x16 ||
        frame[303] !== reg || frame[304] !== 0 ||
        frame[305] !== 1 || frame[300] > 15) return null;
    if (modbusCrc16(frame, 300, 306) !== (frame[306] | (frame[307] << 8)))
        return null;
    return frame[300];
}
// Direct DATA routing runs only AFTER the strict body+ACK gate. Keep its
// legacy standalone ACK-only identity verdict unchanged.
function issue1667DataAddress(frame) {
    return broadcastAckAddress(frame, 2);
}
// The passive pairing observer uses its own body-validity check for pending
// DATA and SETUP messages, including restored context from earlier runs.
// Do not substitute the strict SETUP gate: the observer records mismatches.
function pairingAckAddress(frame, expectedKind) {
    const id = broadcastAckAddress(frame, expectedKind === "data" ? 2 : 1);
    if (id === null || jkSum8(frame, 0, 299) !== frame[299]) return null;
    return id;
}
function inlineBroadcastRoutingIdentity() {
    // Shared CRC/sum primitives are already inlined by the strict gate in
    // this same Function node. Declarations are hoisted before use.
    return [broadcastAckAddress, issue1667DataAddress, pairingAckAddress]
        .map(fn => fn.toString()).join('\n') + '\n';
}

function issue1668CheckReply(b166) {
    if (!Buffer.isBuffer(b166)) return {ok:false,reason:"not_buffer"};
    if (b166.length !== 308 && b166.length !== 300) {
        return {ok:false,reason:"unsupported_length",len:b166.length};
    }
    if (b166[0] !== 0x55 || b166[1] !== 0xAA ||
        b166[2] !== 0xEB || b166[3] !== 0x90) {
        return {ok:false,reason:"jk_header",len:b166.length};
    }
    const type166 = b166[4];
    if (type166 !== 1 && type166 !== 2) {
        return {ok:false,reason:"jk_type",len:b166.length};
    }
    const sum166 = jkSum8(b166, 0, 299);
    if (sum166 !== b166[299]) {
        return {ok:false,reason:"jk_checksum",len:b166.length,type:type166};
    }
    if (b166.length === 300) {
        // Native 300-byte JK reply: NO ACK, therefore CRC is unavailable.
        return {ok:true,profile:"jk300",type:type166,address:null};
    }
    if (b166[301] !== 0x10 || b166[302] !== 0x16 ||
        b166[304] !== 0 || b166[305] !== 1) {
        return {ok:false,reason:"ack_shape",len:308,type:type166};
    }
    if (b166[303] !== (type166 === 1 ? 0x1E : 0x20)) {
        return {ok:false,reason:"ack_register",len:308,type:type166};
    }
    if (b166[300] > 15) {
        return {ok:false,reason:"ack_address",len:308,type:type166};
    }
    const crc166 = modbusCrc16(b166, 300, 306);
    if ((crc166 & 0xFFFF) !== (b166[306] | (b166[307] << 8))) {
        return {ok:false,reason:"ack_crc",len:308,type:type166};
    }
    if (type166 === 1) {
        const setupAddress166 = b166.readUInt32LE(270);
        if (setupAddress166 > 15) {
            return {ok:false,reason:"setup_address",len:308,type:type166};
        }
        if (setupAddress166 !== b166[300]) {
            return {ok:false,reason:"setup_ack_mismatch",len:308,type:type166};
        }
    }
    return {ok:true,profile:"jk308",type:type166,address:b166[300]};
}

function issue16611Identity(buffer, kind, requestedId) {
    function reject(reason) { return {ok:false, reason:reason, address:null}; }
    if (!Buffer.isBuffer(buffer)) return reject('not_buffer');
    let address;
    if (kind === 'alarm') {
        if (buffer.length !== 9) return reject('alarm_length');
        if (buffer[1] !== 0x03 || buffer[2] !== 0x04)
            return reject('alarm_fc03_shape');
        if (modbusCrc16(buffer, 0, 7) !== buffer.readUInt16LE(7))
            return reject('alarm_crc16');
        address = buffer[0];
    } else {
        if (buffer.length !== 308) return reject('jk_length');
        const type = kind === 'static' ? 0x03 :
            kind === 'setup' ? 0x01 : 0x02;
        if (buffer[0] !== 0x55 || buffer[1] !== 0xAA ||
            buffer[2] !== 0xEB || buffer[3] !== 0x90 ||
            buffer[4] !== type) return reject('jk_header_type');
        const sum = jkSum8(buffer, 0, 299);
        if (sum !== buffer[299]) return reject('jk_checksum');
        const reg = kind === 'static' ? 0x1C :
            kind === 'setup' ? 0x1E : 0x20;
        if (buffer[301] !== 0x10 || buffer[302] !== 0x16 ||
            buffer[303] !== reg || buffer[304] !== 0 ||
            buffer[305] !== 1) return reject('ack_shape_register');
        if (modbusCrc16(buffer, 300, 306) !==
            buffer.readUInt16LE(306)) return reject('ack_crc16');
        address = buffer[300];
        if (kind === 'setup' && buffer.readUInt32LE(270) !== address)
            return reject('setup_id_vs_ack');
    }
    if (!Number.isInteger(address) || address < 1 || address > 15)
        return reject('address_range');
    // A response can arrive after the polling loop has advanced. Compare
    // to the explicit request identity when Node-RED preserved it, NOT
    // to global slaveAddress-TrameN (which is mutable).
    if (requestedId !== undefined && requestedId !== null &&
        String(requestedId).trim() !== '') {
        const request = Number(requestedId);
        if (!Number.isInteger(request) || request < 1 || request > 15)
            return reject('request_id_invalid');
        if (request !== address) return reject('request_reply_mismatch');
    }
    return {ok:true, reason:'ok', address:address};
}
// Do not introduce any extra runtime dependency or global config. The
// generator inserts the same functions that the isolated tests exercise.
function inlineForNodeRed(mode) {
    const gate = mode === 'broadcast' ? issue1668CheckReply :
        mode === 'active' ? issue16611Identity : null;
    if (!gate) throw new Error('Unsupported community protocol mode: ' + mode);
    return [jkSum8, modbusCrc16, gate].map(fn => fn.toString()).join('\n') + '\n';
}
module.exports = {jkSum8, modbusCrc16, issue1668CheckReply, issue16611Identity, inlineForNodeRed,
    issue1667DataAddress, pairingAckAddress, inlineBroadcastRoutingIdentity};
