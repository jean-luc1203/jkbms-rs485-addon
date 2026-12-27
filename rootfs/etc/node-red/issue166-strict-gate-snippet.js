// ISSUE #166 — DEV166.8 STRICT BROADCAST REPLY INTEGRITY GATE.
// This gate runs ONLY in the Broadcast decoder; Active Polling is unchanged.
// Accepts the observed 308-byte JK body + 8-byte Modbus ACK profile.
// Also accepts a standalone 300-byte JK body if its checksum is correct;
// the absence of an ACK is recorded explicitly (not a successful CRC).
// Other lengths are rejected in THIS experimental build: 310-byte padded
// variants require independent validation before a general release.
// The Modbus CRC protects the ACK/address, NOT the 300-byte JK body.
// The pure protocol gate is emitted by community/protocol-integrity.cjs.
function issue1668GateRecord(result166) {
    try {
        const key166 = "issue1668_integrity_gate";
        const now166 = Date.now();
        let d166 = flow.get(key166);
        if (!d166 || d166.schema !== 1 || !d166.reasons) {
            d166 = {
                schema:1, since:now166, last_report_ts:0,
                seen:0, accepted_308:0, accepted_300_no_ack:0,
                rejected:0, reasons:{}, recent_rejections:[]
            };
        }
        d166.seen++;
        if (result166.ok) {
            if (result166.profile === "jk308") d166.accepted_308++;
            else if (result166.profile === "jk300") d166.accepted_300_no_ack++;
        } else {
            d166.rejected++;
            const reason166 = result166.reason || "unknown";
            d166.reasons[reason166] = (d166.reasons[reason166] || 0) + 1;
            d166.recent_rejections.push({
                ts:now166, reason:reason166,
                len:result166.len || null, type:result166.type || null
            });
            if (d166.recent_rejections.length > 8) d166.recent_rejections.shift();
            // Retain every rejection in state, but rate-limit operator warnings.
            if (!d166.last_reject_warn_ts ||
                now166 - d166.last_reject_warn_ts >= 60000) {
                node.warn("ISSUE1668_REJECT " + JSON.stringify({
                    reason:reason166, length:result166.len ?? null,
                    type:result166.type ?? null, rejected_total:d166.rejected
                }));
                d166.last_reject_warn_ts = now166;
            }
        }
        flow.set(key166,d166);
        // Summary first frame, then every 60 s; no raw frames or battery data.
        if (global.get('communication_debug') === true &&
            (!d166.last_report_ts || now166 - d166.last_report_ts >= 60000)) {
            node.log("ISSUE1668_INTEGRITY_GATE " + JSON.stringify({
                seen:d166.seen, accepted_308:d166.accepted_308,
                accepted_300_no_ack:d166.accepted_300_no_ack,
                rejected:d166.rejected, reasons:d166.reasons,
                recent_rejections:d166.recent_rejections.slice(-3)
            }));
            d166.last_report_ts = now166;
            flow.set(key166,d166);
        }
    } catch (e166) {
        // Diagnostics must not bypass the strict gate or modify frame routing.
        node.warn("ISSUE1668_INTEGRITY_GATE observer error: " + String(e166));
    }
}
