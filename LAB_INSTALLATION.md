# HAOS LAB channel — 4.1.15-rc2 — not a stable release

Git repository URL for Home Assistant: `https://github.com/jean-luc1203/jkbms-rs485-addon#lab-legacy-4.1.15`.

This channel contains the exact RC2 production-candidate flows.json from c241df9a8004d8032876f530a1847ab1d20a2696 (blob c8a889f7b1296baf62e4ad89224a550b258ae4ed; SHA-256 5ac0426a59b7949f7260927a27dea80b3d0370dc724982fdf359db7c21eb29a3). No external flow patching. Includes the #202 watchdog recovery, #166/#192 consolidation, fragmented JK/Modbus prefix fix and #205 npm 12 native serial binding packaging fix.

Isolation: distinct slug and app name, addon_config mapped to private /config, independent /data, telemetry disabled by default, dashboard synchronization disabled. MQTT state/Discovery topics and TCP/USB/CAN transport are intentionally unchanged: **stop the stable add-on before starting LAB**. Do not start both at once. Port 1891 is unchanged. Preserve the existing LAB license, configuration and identity. Do not delete retained MQTT topics. Back up HAOS and preserve your stable app. Do not perform forced network outages remotely or modify BMS DIP switches when off-site. To revert, stop LAB and start stable after verifying its configuration and relevant automations; RC1.1 source remains at 9a38bc06c08bc3ef1d35f2425c665de44b53dc2f.

Upgrade the existing LAB add-on from RC1.1 using the same repository URL, only after the LAB commit's CI succeeds. Keep its current settings. The development RC2 qualified all five CI jobs in run 51980203505, including both architectures and both distribution modes. Physical RC2 HAOS validation is still pending. Production Home Assistant dashboard integration must be tested separately on an authorized installation.

For the first field comparison, monitor 5–10 minutes, then leave communication_debug enabled for a longer run. Verify version, license, MQTT, both BMS identities, framing/integrity counters and absence of unexplained disconnections. No forced interruption, writes to BMS or DIP changes are required.
