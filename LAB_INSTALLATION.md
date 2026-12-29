# HAOS LAB channel — 4.1.16-rc1 — not a stable release

Existing Home Assistant repository URL: `https://github.com/jean-luc1203/jkbms-rs485-addon#lab-legacy-4.1.15`. Keep the same repository and installed LAB slug `smartphoton_jkbms_lab415`; only the display name and version change.

The candidate is based on the exact released 4.1.15 canonical flow and incorporates the five-node balance-action fix in PR #208 by @mussyro (issue #201). Flow blob `43de8ed6a3dd9e4f59ff77a17d7390ecbe1a9f93`; SHA-256 `837c61e93a9700054deea5dcc623794dd9f275fb07642098db987f39ca9cd371`. No runtime or Docker build patch. No additional Active Polling timeout fix (#174), no Balance_Phase entity, no production release.

Isolation: distinct slug, private addon_config and /data, telemetry disabled by default, dashboard synchronization disabled. MQTT state/Discovery topics and the TCP/USB/CAN interface are intentionally unchanged: **stop stable before starting LAB**. Never run both at once. Port 1891 unchanged. Back up HAOS, retain the previous LAB version, configuration and license. No changes to BMS settings or forced balancing are required. If reverting, stop LAB and start stable after verifying its configuration and relevant automations. Stable remains v4.1.15.

Upgrade only after this LAB commit's five CI jobs succeed. Check the version, both BMS identities, MQTT, the dashboards, and Balance_Action compared with the BMS's own live state (not Switch_Balance or Balance_courant). Test using ordinary operation; do not modify thresholds, BMS addressing, or charging settings solely to trigger balancing. An actual naturally occurring active state on the hardware is required to qualify the correction. Ask the PR author to verify on their V19 as well.
