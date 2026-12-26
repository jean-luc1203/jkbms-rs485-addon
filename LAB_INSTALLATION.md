# HAOS LAB channel — not a release

Git repository URL for Home Assistant: `https://github.com/jean-luc1203/jkbms-rs485-addon#lab-legacy-4.1.15`.

This channel contains the exact qualified production-candidate flows.json from f559ddab49c3 (blob fa876cc0872d2ff9412aa9571e51d35774e74d8c; SHA-256 90ec0708b05e4d9395b15f19f628d62ff9df8fbfe9f726ae49847a6b24752005). No external flow patching.

Isolation: distinct slug and app name, addon_config mapped to private /config, independent /data, telemetry disabled by default, dashboard synchronization disabled. MQTT state/Discovery topics and TCP/USB/CAN transport are intentionally unchanged: **stop the stable add-on before starting LAB**. Do not start both at once. Port 1891 is unchanged. Existing license may require a dedicated LAB install ID. Do not delete retained MQTT topics. Back up HAOS and preserve your stable app. Do not perform forced network outages remotely or modify BMS DIP switches when off-site. To revert, stop LAB and start stable. Check automations that depend on BMS data before switching.

The LAB channel follows the draft development candidate, not main. Updating LAB will never update the stable app. Production dashboard integration must be tested separately on an authorized HAOS installation.

RC1.1 packaging-only update: removed obsolete npm `--unsafe-perm` option rejected by the current arm64 HAOS base. Canonical flow remains the exact RC1 blob. Same repository URL and isolated app namespace.