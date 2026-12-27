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

## Stage 2: receive-only Broadcast framing module

The preceding candidate subsequently passed the regression job and all four
CI image builds (HA and standalone, amd64 and arm64). This iteration moves the
existing Broadcast stream scanner into `community/broadcast-framer.cjs`. Its
input is the concatenated buffer and previous poll identity; its output is
frames, retained bytes, poll identifiers and diagnostic counts. A small
Node-RED adapter preserves the original context keys, warnings and telemetry.
Both build paths inline the same tested code; no new runtime dependency,
MQTT topic, route, address rule or configuration value is introduced.

The 96-test local suite passes. Regression coverage compares the generated
Function against the immutable upstream Function at every split of a
multi-BMS stream, across malformed/truncated frames and buffer trimming, and
in seeded multi-call streams. An optional `PREVIOUS_EFFECTIVE_FLOW` comparison
also verified all diagnostic state/counters and log output against the previous
generated flow. The pristine source and all downstream nodes are unchanged.

This is structural parity, **not** a claim that the inherited framing is
correct for every TCP segmentation. In particular, the original code can
discard an unfinished JK header (fewer than four bytes) or short poll prefix
when no full delimiter is available. The final JK reply also waits for the
next delimiter. These behaviors remain unchanged here; improving them requires
a separate deliberate regression-tested change and representative real frame
captures. All traffic remains passive in Broadcast mode. Neither the live
add-on nor any Premium feature was touched.

## Stage 3: preserve incomplete Broadcast delimiters

Stage 2 passed all five CI jobs (regression and four image builds). The
existing DEV166.5 regression even documented that splitting a valid 11-byte
Modbus request caused all 11 bytes to be discarded by the old framer.

The receive-only scanner now retains a possible final delimiter across
TCP/serial chunks: at most three JK header bytes or ten bytes of a valid poll
prefix. Partial polls must match the existing complete poll grammar; the
CRC low byte is checked as soon as it arrives, and the complete CRC is still
mandatory. If subsequent bytes falsify a prefix, the normal scanner discards
noise and resynchronizes. No partial candidate is emitted. Entire incomplete
JK replies continue to wait for the next delimiter, as before, and the
existing 16 KiB trim / 4 KiB retained-tail bound is unchanged. No writes,
identity-gate changes, MQTT changes, or new Node-RED routes are introduced.

98 local tests pass. Old differential tests now compare every split of the
same stream against an intact upstream stream, because exact equivalence with
the old fragmented case would perpetuate the defect. Tests exercise every
split of a multi-BMS stream, bytewise input, both poll registers and all
addresses 1–15, every proper poll prefix, invalid CRCs, false prefixes, noise,
buffer trimming, and seeded multi-call streams. Accounting still conserves
input, emitted, discarded, and retained bytes. The pristine source and other
generated nodes remain byte-identical to the preceding implementation.
These are synthetic tests, not evidence from physical BMS hardware. Preserve
the requirement to inspect representative real captures before deployment;
transport-session reset and last-frame flushing are separate concerns.

## Stage 4: shared Broadcast MQTT identity gate

Stage 3 passed regression and all four image builds (HA and standalone on
amd64 and arm64). This small, behavior-preserving iteration extracts the
existing repeated Broadcast BMS ID checks into
`community/broadcast-mqtt-identity.cjs`. Its pure function maps the existing
`master` alias and accepted 0–15 identifiers to numeric values, or returns
null when the original gate would reject them. The original type checks and
regex are retained exactly; this is not a new identity policy. The distinct
Active Polling gate still requires the verified ACK identity (1–15).

The generator inlines the same tested function in the four existing
Broadcast DATA, SETUP, alarm extraction and alarm publication nodes, with
exact anchors checked against the original #166 patches. All downstream
MQTT builders, discovery/control keys, IDs, routes, warnings and context
side effects retain their previous behavior, including the existing
SETUP identity observation. The immutable reference flow and #166 original
patched bodies remain untouched as comparison oracles.

The 102-test local suite passes, including exact differential comparisons
of complete generated Function outputs, mutated messages, log traces and
context values for valid and invalid identifier inputs. Sequential tests
exercise the master and all 15 slave identities, repeat/change behavior and
forced setup republishing; discovery topics remain distinct. The entire
locally generated flow comparison changed only the four intended Function
bodies, with every other node byte-identical and no changes even to those
nodes' routing or metadata. No runtime config, live device, transport or
Premium logic was modified. These offline tests are not physical field
evidence; the real capture verification and publishing approval requirements
from earlier stages still apply.

## Stage 5: offline Broadcast capture replay

Stage 4 passed all five CI jobs. This validation-only iteration adds an
offline replay helper; no production flow, Docker image configuration or
protocol behavior is changed. The actual generated framer adapter is compared
with the tested standalone scanner on each receive chunk, including frame
order, poll identity and retained bytes. The generated decoder's strict gate
counters are checked against the standalone integrity verdict for each
completed JK reply, including rejection reason and absence of routed output
for rejected frames. Routed DATA/SETUP identities are checked for the allowed
range; the report contains only aggregate counts, never raw payloads or
battery identity values.

For authorized, previously archived receive chunks, use a local file
outside the checkout (or named `*.capture.json`, which is ignored by git).
The format is a JSON array containing one non-empty even-length hexadecimal
string per original receive chunk, with no timestamps, credentials or other
metadata. Do not copy raw device data into source control.

```sh
node tests/helpers/broadcast-capture-replay.cjs /private/archive.capture.json
```

The report differentiates a matching comparison, a mismatch, and insufficient
data (including a final frame still awaiting its next delimiter). Capture
input is bounded at 16 MiB. Only a matching comparison has a zero exit code.
A match does NOT certify physical origin or correct battery measurements,
the complete downstream MQTT flow, real transport reconnect behavior or the
live installation; it simply checks the specified framing and gate paths.
The CLI does not start Node-RED, open a socket, read HA, or send commands.

Gaszu.xyz reported the installed fork 4.1.15-gaszu.1 as running, but read-only
add-on log access failed. The reference flow's optional
`/config/temp/broadcast-serial.txt` file-output node is disabled; we did not
enable it, change debug options, or connect a second TCP client. No real raw
capture was available for this iteration. All 105 local tests, including
the new offline replay comparisons, malformed/incomplete input handling and
CLI privacy checks, use synthetic input. Real archived frames remain a
deployment prerequisite.

## Stage 6: common address resolution for Broadcast DATA routing and pairing

Stage 5 passed regression and all four image builds. The direct DATA route
and passive pairing observer previously contained independent copies of the
308-byte Modbus ACK address/checksum reader. Both now use the same verified
ACK address helper in `community/protocol-integrity.cjs` with the already
shared CRC16 primitive. The two policies remain distinct: direct DATA's
standalone helper verifies only the ACK (the actual decoder has already
passed the strict JK body gate); the pairing observer independently checks
the JK body checksum and retains its legacy ability to observe SETUP-vs-ACK
mismatches. Neither acceptance, pending DATA lifetime, routing, nor diagnostic
state is changed.

The original reference snippets remain untouched. Two differential tests
compare 34,044 isolated decisions and 212 full generated decoder calls
against the original functions, including master/slaves, invalid addresses,
single-byte mutations, ACK CRC recomputed over malformed shapes, missing
ACK, stale/restored DATA, backwards clock, and rejection before MQTT.
The old decoder reconstructed from the immutable snippets matched the
previous generated decoder byte-for-byte; all 108 tests passed locally.
The whole generated flow changes only the intended router Function body.
No routes, discovery IDs, network settings, Premium features, or hardware
are changed. These are offline synthetic results; physical capture evidence
and separate release/deployment approval remain required.

### Version and file inventory

The new `community-versions.json` records development-stage versions and
SHA-256 fingerprints for changed community modules, the generator and replay
tools/tests. A regression test verifies the fingerprints and file coverage.
The package version remains 4.1.15-gaszu.1; stage 6 is an unreleased candidate,
not a new package or a modification of a published release.

Reviewed all 149 tracked paths at stage 5 for accidentally tracked build,
dist, backup, temporary and identical file artifacts. No safe deletion was
identified: identical logo/icon assets are required by the HA add-on layout,
and identical S6 service files and zero-byte dependency markers serve distinct
runtime service paths. Original snippets are independent differential oracles.
No files are deleted in this stage. Future removals require reference and build
validation.

## Stage 7: Broadcast gateway watchdog recovery (#202)

Stage 6 passed all five CI jobs. As an additional independent offline
reference, inspect upstream LAB RC2 commit
`682f8a99bb22409f39b44dd166b183c89571b4f6`. Its complete reference flow is NOT
merged, committed or deployed; the existing pristine source stays unchanged.
The optional tests verify the SHA-256 of that file
`5ac0426a59b7949f7260927a27dea80b3d0370dc724982fdf359db7c21eb29a3`.
The actual generated fork and RC2 framer/router gave identical ordered output
and retained bytes/identity in 2,491 comparisons (each split and bytewise of
a synthetic 2,489-byte stream with valid/invalid, 300/308-byte replies).

Confirmed in a deterministic simulator: the stage 6 watchdog could never
retry if no byte arrived after startup. After a later outage it reset
`lastDataTs` to zero, hence could not retry again if reconnection failed.
Its delayed connect also read the current endpoint unconditionally, even
if the relevant mode or endpoint changed during those two seconds.

The new independent `community/broadcast-watchdog.cjs` module separates
retry time from actual receive time. It arms after a cold start, retries
no faster than once per 120 s when no bytes arrive, retains the actual
`lastDataTs`, and verifies mode and configured endpoint before sending the
delayed connect action. At initialization only watchdog timing is reset,
not BMS data or configuration. The existing 30 s tick, 2 s delay, tcp-client2
close/connect actions, transport mode, routes and Active Polling watchdog
remain unchanged. The two intentionally corrected legacy assertions now
assert the captured endpoint on delayed connect and preservation of the
actual last-data timestamp instead of requiring the known bug.

All 113 local tests passed with the optional pinned RC2 oracle; standard
regression has 111 passes and two explicitly skipped external-reference tests.
Watchdog and delayed connect outputs, state and warnings matched RC2 in 16
deterministic lifecycle comparisons, including no data, retries, endpoint
changes and clock rollback. The generated flow retains all 591 nodes, with
only the intended watchdog Function/initialize and delayed-connect Function
changed. The test corpus is synthetic; it is not proof of actual TCP
reconnects, field captures or deployed behavior. No live HA changes, new BMS
commands, Premium changes, releases or file deletions. Updated module/generator
and test revision hashes are in the version manifest.

Optional offline reference validation (use only a previously retrieved,
authorized local file; never invoke a live gateway client):

```sh
PINNED_RC2_FLOW=/private/rc2-flow-reference.json npm test
```

## Stage 8: isolated Multi-Pack compatibility audit and integration plan

Stage 7 passed all five CI jobs. This stage is validation and planning only.
Compare the separate experimental project
[Multi-Pack DEV81.1](https://github.com/jean-luc1203/jkbms-rs485-addon-DEVeloppment/tree/fix/dev81-1-issue166-broadcast-integrity)
at pinned commit `730c881039f2b6f0e647777804409c1573f54359`; its
`rootfs/etc/node-red/flows.json` SHA-256 is
`d9c9c89dcc620d6b1d177866b0ada6e686a4129f041eae7b52f6daed5a437bda`.
It has 449 nodes, a separate add-on slug, shared port 1891 and a distinct
`multi_pack_packs` configuration, with different MQTT and active-polling
architecture. Do not run that package alongside the current Legacy service
or import its settings into this fork. It is an experimental checkpoint,
not a stable release; its own test-first isolation plan explicitly lists
known open hazards and RED tests intended to detect them.

### Reproduced in synthetic Function-node simulation only

- Multi-Pack Framer `3328d11cbeec411c` (Broadcast RS485 Framer) scopes retained
  bytes by pack and bus but supplies a default `pack_1` for missing origin.
  The synthetic 310-byte input consisting of a valid 308-byte body plus two
  trailing bytes produces a 308-byte candidate when split exactly there.
  Unsplit, it waits and emits the full 310 only after another delimiter. The
  fork's strict gate rejects the latter. This demonstrates segmentation
  ambiguity, not evidence that a 310-byte hardware variant exists.
- Decoder `86a0f48a516a10b6` (Type trames + adresse modbus) still retains
  DATA per pack and labels it by the next SETUP. A valid DATA with ACK address
  2 followed by SETUP address 4 on the same pack yielded DATA labelled 4;
  a SETUP with deliberately corrupted CRC was emitted. Conflicting inner and
  outer pack IDs selected the inner ID, and absent origin fell back to
  `pack_1`. Its own
  `tests/dev81-1-issue166-identity-integrity-negative.test.cjs` describes
  these unresolved strict validation/provenance cases. Our optional audit
  tests reproduce the pinned behavior rather than declaring it acceptable.
- Pack watchdogs `0827976bdeec2605`, `282f1551407bb515`,
  `66af48c19b32364d`, `b1ae45ba3d9b5c2a`, and `36e8d8ebac3a4ede`
  scope close actions correctly to their respective configured TCP packs,
  but on all five, no first traffic means no retry, and after one timeout
  they reset the last-data timestamp to zero and do not retry again.
  Their existing `tests/dev81-1-issue166-watchdog.test.cjs` expects both
  no recovery before the first byte and resetting the timestamp; those
  expectations would need to be updated alongside a deliberate repair.

### Proposed sharing boundary (not an implementation of Multi-Pack)

1. Keep Legacy and experimental Multi-Pack package identities, config
   schemas and integration namespaces separate. Share only the isolated
   community protocol primitives and maintain one reviewed source for CRC,
   strict address validation, framing and watchdog timing. Pin the source
   version and verify each generated entry point.
2. Build an explicit Multi-Pack receive adapter around these primitives.
   Resolve pack ID and bus from the configured transport; reject missing,
   inconsistent or unknown provenance rather than guessing `pack_1`.
   Every mutable buffer, pending request, timer, detection and diagnostic
   state must be keyed by that verified transport identity. Session resets
   and reconnect boundaries require separate qualification before deployment.
3. Do not reuse the Legacy fallback that pairs a 300-byte DATA response
   without independent address evidence to the next SETUP. That weaker
   Legacy compatibility rule is retained unchanged here; Multi-Pack must
   quarantine an unattributed DATA while legitimate device formats are
   investigated. Require body checksum, ACK CRC/address/type/register and
   SETUP consistency for standard 308-byte replies. Do not import an
   unconditional 308-byte shortcut without testing framing/format ambiguity.
4. Only after transport/provenance validation, design distinct MQTT discovery
   and state identity for each verified pack + BMS pair. The existing actual
   Legacy MQTT publisher intentionally produces the same topics for the
   same BMS ID, regardless of synthetic pack metadata; changing this in
   Legacy would break existing users. The Multi-Pack namespace is a
   proposal requiring its own migration plan, not a Legacy change.
5. The experimental `active-polling.js` is a distinct implementation with
   live transport and control functionality. Do not import, initialize or
   run it for this work. Preserve passive YamBMS behavior, Premium files and
   licenses. Only an approved, isolated test installation with qualified
   hardware captures can justify a subsequent release.

The two new standard tests exercise five independent Legacy sessions with
interleaved streams (same BMS IDs, separate state), independent watchdog
decisions and the existing Legacy MQTT topic collision with synthetic pack
metadata. Two optional external-reference tests reproduce the pinned
experimental cases above. Both upstream flow files are external, local
read-only references, not copied into the fork.

```sh
PINNED_RC2_FLOW=/private/rc2-flow-reference.json \
PINNED_MULTIPACK_FLOW=/private/multipack-flow-reference.json npm test
```

All 117 tests pass with both local references; default CI runs 113 tests
and explicitly skips four optional reference comparisons. No production
module or runtime flow changes in stage 8. Manifest tracks the new test
file's revision and fingerprint. No deletions: legacy reference files and
existing tests remain necessary. No live HA/BMS, real transport traffic,
deployment, release, or upstream repository edits were performed.

## Stage 9: isolate TCP Broadcast receive sessions

Stage 8 passed all five CI jobs. Inspection of the pinned
`node-red-contrib-tcp-client2@1.2.0` shows binary receive messages contain
only `payload` (no socket/session ID). It emits yellow-dot
"Connecting to …" immediately before opening a socket, green-dot
"Connected to …" after connection, blue-ring "closed" on explicit closure,
and red-ring "Maximum retries reached …" on terminal failure. The previous
effective flow had no scoped status observer for this TCP client. An
automatic reconnect could therefore preserve `rs485_buffer`,
`last_modbus_slave_broadcast`, and the decoder's 12-second pending DATA.

The previous generated Function simulation reproduces two problems on
synthetic messages: an old full 308-byte DATA awaiting its next delimiter
is emitted when the new connection's first frame arrives; a pending 300-byte
DATA from address 2 is relabelled as address 4 by a SETUP arriving after a
three-second gap across the unobserved reconnect. Both are now prevented
at the observed TCP boundary, without changing ordinary Legacy 300-byte
pairing within one connection.

The generated graph adds only a status node scoped to the existing
TCP client `ca2e41c5da775228`. In Broadcast-over-gateway mode, the Framer
observes those connection-boundary statuses, increments an internal epoch,
clears the retained tail and poll identity and accounts abandoned bytes in
existing framing diagnostics. It accepts actual connected status separately.
The existing TCP ingress tags received messages with the epoch and drops
new raw chunks while a previously observed connection is closed/connecting.
The decoder rejects queued framed messages with obsolete epochs and
invalidates pending DATA from another connection; the internal epoch is
removed before decoded payloads are emitted. First TCP input after an
upgrade cannot concatenate an old untagged retained tail. Serial and Active
Polling paths are not intentionally changed. Reconnect commands, timing,
MQTT topics, BMS addressing rules, configuration and Premium remain unchanged.

This is protection at **observed** connection boundaries, not a guarantee
that the third-party TCP node identifies all old-socket bytes delivered late
after a new connection is established. The transport does not provide a
socket ID on incoming binary messages. The test corpus does not establish
all serial/TCP mode-switch or firmware behavior; representative hardware
captures remain required.

Validation now includes deterministic synthetic Function-node tests of
the old bug and the new epoch isolation, pending DATA, queued raw/framed
messages, ready-state guard, serial/Active exemption, unchanged same-session
fallback and byte conservation. The optional previous flow comparison uses
`PREVIOUS_SESSION_EFFECTIVE_FLOW` with the locally generated stage-8 flow.

A separate actual Node-RED loopback regression runs with the integrity-locked
npm dependencies. It constructs a deliberately minimal isolated flow only on
127.0.0.1, with the original TCP client, actual scoped status node, ingress,
Framer and decoder, and a synthetic TCP server. It forces two automatic
reconnects (the original client retry interval is unchanged) and observes
only the new DATA marker 22 and new SETUP marker 34, never stale markers 11
or 31. This passed twice locally. It is not a physical BMS/network test:
there is no MQTT broker, HA API, production flow or BMS command in the harness.
CI enables it explicitly after npm ci.

```sh
RUN_PINNED_TCP_LOOPBACK=1 npm test
```

All 123 tests passed locally with both pinned upstream references, the
previous stage-8 effective flow and real local loopback enabled. Standard CI
runs 118 tests and explicitly skips the five external/previous-source
comparisons. The whole generated flow changes only the intended three Function
bodies plus one scoped status node (591 to 592 nodes), with existing wiring
and metadata unchanged. All prior standard tests retained; updated manifest
fingerprints cover the new session module, generator, tests and CI workflow. No obsolete runtime or
reference files were deleted. No live HA changes or release publication.

## Stage 10: lock the exact generated community artifact

Stage 9 passed local synthetic and actual loopback validation. The generator
already pinned the pristine input flow but not the generated output. Packaging
could silently produce different runtime content if a snippet or generator
changed without reviewing its effect.

The development manifest now records both input SHA-256 and the exact
generated graph SHA-256, with its node count. The current reviewed community
output is 592 nodes and SHA-256
`992a846d4a17eee429aa0903b9fa4690857831f1abd262ac9fd70586af4094fd`.
Stage 10 output is byte-identical to stage 9. The original source SHA-256
and all generated Function code, identities and wiring are unchanged.

HA and standalone Dockerfiles pass the very same manifest to the common
generator, and `npm run build:flow` (CI) and the regression flow helper do
likewise. A mismatched digest, original-source SHA, node count, malformed
manifest, or invalid CLI argument fails before writing the destination.
The HA verification is BEFORE the existing independent upstream #192
patch; its purpose is to pin the community graph, not to change or validate
Premium behavior. The manifest's temporary build copies are removed via
the existing build cleanup paths. No new runtime dependency or installed
manifest requirement is introduced.

To deliberately change a community runtime module, generate a draft offline
with the same generator (omit `--manifest` only for review), compare its graph
with the last candidate, and update the output digest/node count in the
manifest after reviewing the diff. Production builds and CI must use
`--manifest`; they must never calculate and accept a new expected digest
automatically. Source file revision hashes also need updating. This is
integrity/version consistency, not a cryptographic signature or proof of
real hardware behavior.

Three new tests verify the byte-identical generated artifact at two
output paths, negative manifest/argument cases that preserve an existing
destination, and both production builders plus CI wiring to the manifest.
All previous tests preserved. No production graph, upstream patch,
configuration, device, license or Premium edits, and no new publication.
No obsolete tracked files were found; temporary manifest copies are cleaned
during both image builds.

## Stage 11: safe and repeatable Legacy HA startup

Stage 10 passed all five CI jobs. The existing
`rootfs/etc/s6-overlay/s6-rc.d/init-nodered/run` copied the packaged flow
twice when an upgrade version changed. Its unconditional second rotation
discarded the real previous-version backup and replaced it with a copy of
the new factory flow. The version marker also remained the old version.
If a copy failed after moving the live file away, the active flow could
be absent. A test of the previous effective script reproduces the first
two defects in an isolated fake configuration directory.

The new single installation path stages and structurally validates the
packaged JSON in the same user directory, stages a backup of any genuinely
different installed graph, and atomically renames the staged factory flow
into place. It preserves the existing factory-flow restoration policy:
the canonical package still wins on boot, but an identical or merely
reformatted graph no longer replaces the useful previous backup. Genuine
local flow changes are backed up. No old flow is moved away before the
replacement is known to be available. The version file is staged and only
committed after successful installation; a failed version rename can be
retried at the next boot. Missing settings can recover from an interrupted
first installation; existing settings, credentials and installed local
files are never modified. The duplicate fresh-install/every-boot copies
and ineffective transient ID substitution are removed.

This is atomic same-filesystem file replacement, not a simultaneous
multi-file transaction or power-loss durability guarantee. It performs
a structural JSON check at startup, not another cryptographic signature
verification of the post-#192 image; stage 10 already pins the pre-#192
community graph at build time. It does not change the existing upstream
#192 patch, any Premium component, standalone startup, or the generated
592-node flow. The actual HAOS installation remains untested.

The existing synthetic fresh/upgrade integration checks are retained,
with the two intentional defect expectations updated (version marker and
backup). New fault-injection tests cover malformed/missing-node structure,
failed package/backup copy, failed final flow rename, failed version
rename and retry, and canonical formatting drift versus genuine user
edits. The optional old-script oracle is supplied with
`PREVIOUS_STARTUP_SCRIPT` pointing to an authorized local copy of the
previous init script. All seven startup comparisons pass, including the
optional old oracle. The full local suite passed all 131 tests with both
pinned reference flows, the previous effective sources, and the actual
local TCP loopback enabled. Standard CI runs 125 checks with six explicit
external/previous-source skips. Version manifest includes the changed startup script
and tests. No tracked sources or license files deleted; temporary staged
files are cleaned on normal and handled-failure exits.

No live HA configuration, installation, firmware, upstream repo, Premium
component or public release changed.
