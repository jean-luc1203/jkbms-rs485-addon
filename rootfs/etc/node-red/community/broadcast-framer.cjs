'use strict';
// Community receive-only Broadcast framer, extracted from the original Node-RED
// function. Original code copyright Simply Home Energy / Jean-Luc Martinelli;
// see LICENSE. This deliberately preserves legacy delimiter, minimum length and
// tail-retention decisions; strict frame integrity remains in the next node.
const {modbusCrc16} = require('./protocol-integrity.cjs');

function normalizeToBuffer(value) {
    if (Buffer.isBuffer(value)) {
        return value;
    }
    if (value && value.type === "Buffer" && Array.isArray(value.data)) {
        return Buffer.from(value.data);
    }
    if (Array.isArray(value)) {
        return Buffer.from(value);
    }
    return null;
}

// Legacy callers pass a byte count; the shared CRC primitive uses an end index.
function modbusCRC(buffer, start, length) {
    return modbusCrc16(buffer, start, start + length);
}

function isModbusPollStrict(buffer, pos) {
    if (buffer.length - pos < 11) return false;

    const addr = buffer[pos];
    const func = buffer[pos + 1];
    const regH = buffer[pos + 2];
    const regL = buffer[pos + 3];
    const qtyH = buffer[pos + 4];
    const qtyL = buffer[pos + 5];
    const byteCount = buffer[pos + 6];
    const dataH = buffer[pos + 7];
    const dataL = buffer[pos + 8];
    const crcLo = buffer[pos + 9];
    const crcHi = buffer[pos + 10];

    if (!(addr >= 1 && addr <= 15)) return false;
    if (func !== 0x10) return false;
    if (regH !== 0x16) return false;
    if (!(regL === 0x20 || regL === 0x1e)) return false;
    if (qtyH !== 0x00 || qtyL !== 0x01) return false;
    if (byteCount !== 0x02) return false;
    if (dataH !== 0x00 || dataL !== 0x00) return false;

    const crc = modbusCRC(buffer, pos, 9);
    return (crcLo === (crc & 0xFF)) && (crcHi === ((crc >> 8) & 0xFF));
}

// --------------------------------------------------
// Header JK-BMS
// --------------------------------------------------
function isJKHeader(buffer, pos) {
    return (
        buffer.length - pos >= 4 &&
        buffer[pos] === 0x55 &&
        buffer[pos + 1] === 0xAA &&
        buffer[pos + 2] === 0xEB &&
        buffer[pos + 3] === 0x90
    );
}

// Input is the already concatenated byte buffer. Return all state changes and
// diagnostics separately so only the adapter touches Node-RED context/logs.
function scanBroadcast(buf, lastModbusSlave) {
    const frames = [];
    const pollSlaves = [];
    let issue166ShortHeaders = 0;
    let issue166Trims = 0;
    let issue166TrimmedBytes = 0;
    let trimWarning = null;
    const MIN_JK_REPLY = 180;
    const MAX_BUFFER = 16384;

    let i = 0;

    while (i < buf.length) {

        // 1) Poll Modbus valide
        if (isModbusPollStrict(buf, i)) {
            const frame = buf.slice(i, i + 11);
            const slave = frame[0];
            lastModbusSlave = slave;
            pollSlaves.push(slave);

            frames.push({
                topic: "broadcast/modbus_poll",
                payload: frame,
                hex: frame.toString("hex"),
                slave,
                reg: (frame[2] << 8) | frame[3]
            });

            i += 11;
            continue;
        }

        // 2) Reply JK-BMS
        if (isJKHeader(buf, i)) {
            let next = -1;

            for (let j = i + 4; j < buf.length; j++) {
                if (isJKHeader(buf, j) || isModbusPollStrict(buf, j)) {
                    next = j;
                    break;
                }
            }

            // pas encore de fin trouvée -> attendre plus de données
            if (next === -1) {
                break;
            }

            const frame = buf.slice(i, next);

            if (frame.length >= MIN_JK_REPLY) {
                frames.push({
                    topic: "broadcast/jkbms_reply",
                    payload: frame,
                    hex: frame.toString("hex"),
                    slave: lastModbusSlave
                });
                i = next;
                continue;
            } else {
                // faux header ou fragment trop court
                issue166ShortHeaders++;
                i += 1;
                continue;
            }
        }

        i++;
    }

    // Garder le reliquat
    buf = buf.slice(i);

    // Sécurité
    if (buf.length > MAX_BUFFER) {
        issue166Trims++;
        issue166TrimmedBytes += buf.length - 4096;
        trimWarning = `RS485 buffer too large (${buf.length}), trimming`;
        buf = buf.slice(-4096);
    }
    return {buf, frames, pollSlaves, issue166ShortHeaders, issue166Trims,
        issue166TrimmedBytes, trimWarning};
}

// Inline the very same tested functions at build time, without an extra
// dependency in Node-RED or modifications to the original graph and routes.
function inlineBroadcastFramer() {
    return [modbusCrc16, normalizeToBuffer, modbusCRC, isModbusPollStrict,
        isJKHeader, scanBroadcast].map(fn => fn.toString()).join('\n') + '\n';
}
module.exports = {normalizeToBuffer, scanBroadcast, inlineBroadcastFramer};
