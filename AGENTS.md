# Development rules — JK-BMS wired management (gaszu fork)

These are the project standards agreed with Adam Gasz. Apply them to every change, whether made by a human or an automated coding assistant.

## Scope and authorship
- Develop the non-commercial community communication and data-acquisition layer: RS485, TCP gateways, protocol decoding, MQTT and Home Assistant integration.
- Preserve the original copyright, license texts, required notices and credit to Jean-Luc Martinelli / SmartPhoton. Link to the [upstream project](https://github.com/jean-luc1203/jkbms-rs485-addon).
- Premium dashboards, paid features, activation, license keys and license validation are outside this project's development scope. Do not modify, bypass, rebrand or redistribute restricted Premium components. Respect the separate Premium and commercial licenses; review distribution rights before publishing any new package.
- Keep this fork's documentation independent and honest about what is inherited, changed and actually verified.

## Maintain integrity
- Inspect the existing original files, current versions, runtime entry points and actual configuration before proposing a change. Never blindly replace working code or assume that different installations are identical.
- Make small, reviewable, reversible changes. Preserve existing behavior, add-on slug, configuration keys, MQTT topics, discovery identifiers and existing integrations unless a deliberate migration is agreed. Document migration and rollback before any incompatible change.
- Explain assumptions, limits and safeguards to Adam before introducing them. Never silently add restrictions or remove protection mechanisms. Give meaningful comments in the program source explaining non-obvious decisions.
- Avoid new parallel implementations or redundant files; identify the authoritative runtime source and document how generated files are produced. Do not hand-edit a generated file and its source independently.
- Keep YamBMS as the master wherever it is already in use. A passive RS485 listener must stay passive; never add a competing active master or issue speculative writes. Keep hardware protections independent of this add-on. Do not change live battery/inverter settings or deploy firmware without explicit authorization.

## Incremental technical roadmap
1. Establish a reproducible build: inventory dependencies and their compatibility, replace uncontrolled wildcard versions with validated versions and a reviewed lockfile, and test the Home Assistant and standalone builds on supported architectures. Preserve existing behavior.
2. Consolidate duplicate workflows and obsolete release-specific automation into one understandable, version-aware process; make tests and build checks run before publication.
3. Identify the effective Node-RED flow after all build/startup patches. Extract community communication, frame decoding and MQTT logic into small, reusable, testable modules one mechanism at a time. Preserve existing interfaces and compare old/new behavior with captured or synthetic frames. Do not do a wholesale rewrite.
4. Only after a validated change, extend functionality. Keep documentation and source comments aligned with actual behavior.

## Validation and release
- Run targeted regression and integration tests for affected code and full applicable tests before release. Include normal operation, invalid/stale inputs, reconnects, multi-BMS identities, passive listening, upgrades and recovery from failures where relevant.
- Separate local/automated test evidence from field evidence. Report what passed, what was not verified and any known risk. Never claim a successful real installation based only on a build.
- Keep fork versions distinct with the agreed `-gaszu.N` suffix. Keep changelog, metadata and packages consistent. Preserve prior source history and compatibility; do not overwrite published versions.
- Publishing a release or deploying to a live HA instance requires Adam's explicit approval. A source change, test or approval of a design is not approval for deployment.
- Work economically: reuse existing tooling and tests, avoid unnecessary full builds or separate Codex jobs, and do not spend extra credits on unrequested work. Safety and necessary validation are not optional.

## GASZU repository mark (documentation only)

- This copy is a fork/mirror of [jean-luc1203/jkbms-rs485-addon](https://github.com/jean-luc1203/jkbms-rs485-addon). Retain upstream authorship, copyright, licenses and notices without substitution; do not identify upstream software as original GASZU work.
- The approved repository-level mark is `assets/branding/gaszu-logo.svg` (SHA-256 `a7c1d000036cb26e21572c5a7808e05659916b3d6f637021ad19d974a82ff0d5`) and its approved preview `assets/branding/gaszu-logo-128.png` (SHA-256 `03c12f18257d61575f66fd20a4ad0c29c22a5f583e1c46bb9f3f19beb2a9a034`). Keep these exact assets, colours, proportions and wording; no independent redesign.
- The mark labels this fork repository only. Do not change upstream application logos, runtime identifiers, integrations, code, license, author attribution, tags or release metadata for repository-level branding. Obtain separate approval before publication or deployment.
- No use of the mark in SmartPhoton Premium, paid features, restricted assets or activation/validation. Keep the existing Legacy reconstruction frozen; this branch is documentation-only branding.
