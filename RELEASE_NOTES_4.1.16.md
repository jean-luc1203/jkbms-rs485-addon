## 4.1.16 — December 30, 2026

> **IMPORTANT — Create a full Home Assistant backup before updating.**

### Fixes
- Fix [#201](https://github.com/jean-luc1203/jkbms-rs485-addon/issues/201): decode BalanSta without scaling in both LIVE parsers; raw 0 = OFF, 1 or 2 = ON for the existing Balance_Action binary sensor, including Master and addressed BMS.
- Correct internal dashboard recognition of both active states. Preserve MQTT identity, topics, balancing current, Switch_Balance and existing configuration.
- Thanks to @mussyro for [PR #208](https://github.com/jean-luc1203/jkbms-rs485-addon/pull/208).

### Validation
- RC1: 131 automated regression tests and five CI jobs passed, including HAOS and standalone builds on AMD64 and ARM64.
- Physical dual-BMS USB RS485 Broadcasting Master validation confirmed by the maintainer against Bluetooth.
- Active Polling and CAN were not physically requalified in this release cycle. Balance_Phase and other communication changes are out of scope.

