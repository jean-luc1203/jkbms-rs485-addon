# Community rebuild: first verified iteration

This is a development branch, not a released add-on or a live installation update.
The existing add-on slug, schema, MQTT discovery IDs and topics remain unchanged.
The original reference flow remains byte-identical; its checksum is guarded by
the upstream #166 generator. The original #192 build patch is kept intact and
is not part of this fork's development scope.

## Build and communication architecture

- Both Dockerfiles install the exact npm dependency tree with `npm ci`.
  Standalone uses Node 24 because the pinned Node-RED 5 release requires at
  least Node 22.9. The base HA images remain as declared in `build.yaml`;
  OS package/base image reproducibility and both platforms require CI evidence.
- The checked-in `rootfs/etc/node-red/flows.json` is actually the pristine
  4.1.12 baseline (SHA-256 recorded in the upstream generator). Previously the
  startup comment claimed #166 was already present, and no build step applied
  it. Both production build paths now materialize the upstream community
  corrections exactly once. HA subsequently applies its existing #192 step;
  startup copies the resulting image flow without patching it again.
- `rootfs/etc/node-red/community/protocol-integrity.cjs` owns the pure
  community checksum and strict identity gates. The builder embeds their
  source in the existing Node-RED Function nodes to avoid introducing a new
  runtime plugin or changing any routes, node IDs or configuration keys.
  Further separation of framing, reconnect handling and MQTT publishing should
  use the same test-driven approach, rather than rewriting the entire flow.
- Consolidated obsolete release-specific and duplicate FAQ workflows into
  ordinary validation and a single manual FAQ workflow. CI builds HA and
  standalone for amd64/arm64 without uploading container images or publishing
  a release.

## Evidence and limits

Local baseline: 13/87 tests passed; the pristine file lacked the expected
community corrections. Generated flow: all 92 tests passed (including
integration, upgrade, original upstream regression and direct checksum
tests). A differential check of 1,600 pure gate verdicts against the original
source returned identical results. Locked `npm ci`, native serialport
source rebuild on Linux x64 and loading Node-RED 5.0.12 succeeded locally.

Activating #166 restores its existing checksum/identity behavior: broadcast
JK 300/308-byte profiles, rejection of unqualified 310-byte replies, active
polling JK 308-byte replies and 9-byte alarm replies. These rules were
already written upstream, but were absent from the bundled baseline. This
changes effective frame acceptance compared with the current unpatched image;
real frame captures from the target installation must be checked before
deployment. Never create a competing master on YamBMS RS485.

No live hardware, HA configuration, credentials or application state was
changed. The local environment lacks Docker, so the matrix image builds and
ARM64/native Alpine runtime still need verification on a runner.
No new release/package will be distributed without checking the separate
licensing rights for any restricted components and obtaining Adam's approval.
