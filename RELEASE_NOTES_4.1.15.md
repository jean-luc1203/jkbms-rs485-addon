# SmartPhoton JK-BMS Legacy 4.1.15

> **IMPORTANT — FULL HOME ASSISTANT BACKUP BEFORE UPDATING.**
> Preserve your add-on configuration, license and existing data. Do not uninstall the existing add-on or purge retained MQTT discovery topics.

## Corrections

- **[#202](https://github.com/jean-luc1203/jkbms-rs485-addon/issues/202):** restore the validated Legacy identity, integrity, routing and Active Polling protections (#165/#166) directly in `rootfs/etc/node-red/flows.json`, together with the Premium HTML fixes (#192). No runtime or Docker build-time flow patching.
- Recover a silent TCP Broadcasting gateway using the supported close/connect commands and repeat recovery attempts while data are absent, including at initial startup. The watchdog keeps the actual receive timestamp separate from reconnect attempts, and delayed reconnects are guarded by mode and endpoint.
- Preserve incomplete JK header and supported Modbus request prefixes across arbitrary transport chunks. Keep the strict frame length, checksum, CRC and identity checks.
- **[#205](https://github.com/jean-luc1203/jkbms-rs485-addon/issues/205):** correct npm compatibility on HAOS ARM64, including removal of obsolete CLI options and narrowly authorizing the reviewed native serial binding install script. Both HAOS and standalone Docker builds check the native binding.
- Install the canonical flow atomically on HAOS; preserve the previous flow backup across unchanged restarts and only record the installed version after successful installation.

## Compatibility and validation

The production app name, slug, configuration schema, default options, port 1891 and MQTT topics are unchanged. HAOS and standalone images use the same canonical flow.

- The RC2 canonical flow has passed 115 automated tests, including all 307 internal split points of a 308-byte JK frame, supported Modbus poll splits, integrity/identity checks, Premium mappings, and simulated migration from 4.1.12, 4.1.13 and 4.1.14.
- Both AMD64 and native ARM64 HAOS and standalone images passed RC2 CI. Real Node-RED TCP loopback tests confirmed two watchdog reconnect cycles followed by 150 seconds of healthy traffic without another reconnect.
- Field evidence, 27–28 December 2026: RC1.1 ran overnight; RC2 ran for more than eight hours in TCP Broadcasting on two physical JK-BMS units (Master 0 and BMS 2), followed by an uninterrupted 13 h 31 min overnight TCP session (49,010 newly checked JK frames). The LAB license and installation identity were retained through the upgrade. On 28 December, direct USB/RS485 Broadcasting at 115200 baud 8N1 was verified for more than 51 minutes: 3,090 new JK frames accepted by the integrity gate, 12,378 newly observed Modbus polls, and both BMS identities received. No new discarded bytes, checksum/CRC errors, rejected frames, incorrect BMS identities or restarts were observed in the measured TCP and USB sessions; MQTT remained connected after initialization. The intervening configuration-change restarts were deliberate USB setup attempts.

**Scope:** physical Active Polling and CAN were not requalified in this cycle. Physical USB/RS485 validation was limited to Broadcasting on AMD64 HAOS. Native ARM64 build and runtime tests are not a claim of physical RS485 validation on ARM64. The real installation was not intentionally disconnected to test recovery, and shared HA dashboard integration was disabled in the field LAB. The existing dummy serial port startup warning (before applying transport configuration) is unchanged. Issue #201 (Balance_Action on V19) is outside this release's correction scope.

## Upgrade and rollback

Back up Home Assistant before the upgrade. Upgrade the existing stable app in place; preserve its settings. After startup check your actual BMS identities, live values, MQTT and Premium status. If a regression appears, stop the app and restore the previous version with its corresponding HAOS backup; verify your automations and live BMS data afterward. Never run a separate LAB app and the stable app simultaneously.

Thank you to the community for the reports and testing in #202, #203 and #205.
