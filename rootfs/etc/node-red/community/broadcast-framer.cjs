'use strict';
// Community receive-only Broadcast framer, extracted from the original Node-RED
// function. Original code copyright Simply Home Energy / Jean-Luc Martinelli;
// see LICENSE. Preserve legacy complete-frame delimiter/minimum length rules;
// retain valid incomplete delimiter suffixes across receive calls.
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

// A complete or partial poll must match the same byte layout. For an
// incomplete CRC, check the low byte as soon as it arrives; never accept an
// incomplete candidate as a frame, and never relax complete-frame validation.
function matchesPollPrefix(buffer, pos, count) {
    for (let i = 0; i < Math.min(count, 9); i++) {
        const value = buffer[pos + i];
        switch (i) {
            case 0: if (value < 1 || value > 15) return false; break;
            case 1: if (value !== 0x10) return false; break;
            case 2: if (value !== 0x16) return false; break;
            case 3: if (value !== 0x20 && value !== 0x1e) return false; break;
            case 4: case 7: case 8: if (value !== 0) return false; break;
            case 5: if (value !== 1) return false; break;
            case 6: if (value !== 2) return false; break;
        }
    }
    if (count > 9) {
        const crc = modbusCRC(buffer, pos, 9);
        if (buffer[pos + 9] !== (crc & 0xFF)) return false;
        if (count > 10 && buffer[pos + 10] !== ((crc >> 8) & 0xFF)) return false;
    }
    return true;
}
function isModbusPollStrict(buffer, pos) {
    return buffer.length - pos >= 11 && matchesPollPrefix(buffer, pos, 11);
}
function matchesJKPrefix(buffer, pos, count) {
    return buffer[pos] === 0x55 &&
        (count < 2 || buffer[pos + 1] === 0xAA) &&
        (count < 3 || buffer[pos + 2] === 0xEB) &&
        (count < 4 || buffer[pos + 3] === 0x90);
}
function isJKHeader(buffer, pos) {
    return buffer.length - pos >= 4 && matchesJKPrefix(buffer, pos, 4);
}
// TCP may split any byte of either delimiter. Keep only a suffix that can
// still become a genuine delimiter: at most 3 JK bytes or 10 poll bytes.
// Any invalid continuation is discarded by the same scanner on the next call.
function isIncompleteDelimiter(buffer, pos) {
    const count = buffer.length - pos;
    return (count > 0 && count < 4 && matchesJKPrefix(buffer, pos, count)) ||
        (count > 0 && count < 11 && matchesPollPrefix(buffer, pos, count));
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

        // Only a possible delimiter at the end of the received chunk is
        // retained. All complete frames and ordinary noise follow old rules.
        if (isIncompleteDelimiter(buf, i)) break;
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
    return [modbusCrc16, normalizeToBuffer, modbusCRC, matchesPollPrefix,
        isModbusPollStrict, matchesJKPrefix, isJKHeader, isIncompleteDelimiter,
        scanBroadcast].map(fn => fn.toString()).join('\n') + '\n';
}
module.exports = {normalizeToBuffer, scanBroadcast, inlineBroadcastFramer};
