> ![GASZU repository mark](assets/branding/gaszu-logo-128.png)
>
> **GASZU fork / mirror** — this repository copy is hosted under [gaszu](https://github.com/gaszu). The original project and its authorship remain with [jean-luc1203/jkbms-rs485-addon](https://github.com/jean-luc1203/jkbms-rs485-addon). This is a repository-level mark only; it does not rebrand the upstream application, claim its authorship, or imply endorsement.
>
> The mark does not apply to SmartPhoton Premium dashboards, assets, activation, or commercial components. All original license terms remain in place.

# JK-BMS wired management — gaszu fork

An independently maintained, non-commercial Home Assistant add-on fork by **Adam Gasz (gaszu)**, developed from the original code by **Jean-Luc Martinelli / SmartPhoton**.

**Original project:** [jean-luc1203/jkbms-rs485-addon](https://github.com/jean-luc1203/jkbms-rs485-addon).

## Purpose

This fork is intended for private battery monitoring and integration with Home Assistant. It retains the upstream RS485, TCP gateway, CAN and MQTT interfaces. The first gaszu iteration addresses npm compatibility during add-on builds on recent Home Assistant OS versions.

Development focuses on the community communication and data acquisition layer: RS485 and TCP gateway reliability, protocol decoding, MQTT and Home Assistant integration. Premium dashboards, paid features, activation keys and license validation are outside this project's development scope; they are neither included in the fork's development roadmap nor modified or bypassed.

## Installation and documentation

- Add `https://github.com/gaszu/jkbms-rs485-addon` as a custom repository in the Home Assistant add-on store and select **JK-BMS wired management**.
- See [fork setup notes](DOCS.md) and [version history](CHANGELOG.md).
- For the original hardware compatibility, wiring, protocol and operating instructions, consult the [upstream documentation](https://github.com/jean-luc1203/jkbms-rs485-addon/blob/main/DOCS.md).
- Read the [safety notes](SAFETY.md) before connecting to a battery system.

## Development standards

See [AGENTS.md](AGENTS.md) for the agreed development roadmap, compatibility, testing and release rules.

## Versioning

The `-gaszu.N` suffix distinguishes this fork's iterations from the original author's releases. The original add-on identifier and configuration schema are retained for compatibility.

## Licensing and attribution

Original copyright (c) 2026 Simply Home Energy / Jean-Luc Martinelli. This is a derivative fork, not an official SmartPhoton release.

The community source remains subject to [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) and the original [LICENSE](LICENSE). Commercial use requires separate authorization. Premium components are subject to the separate [Premium license](PREMIUM_LICENSE.md); nothing in this fork grants additional rights to redistribute, rebrand or bypass licensing of those components. See also [licensing overview](LICENSING.md) and [commercial license](COMMERCIAL_LICENSE.md).

## Po polsku

To niezależna, niekomercyjna wersja dodatku rozwijana przez Adama Gasza na podstawie kodu Jean-Luca Martinellego. Rozwijamy mechanizmy komunikacji, odczytów, diagnostyki i integracji z Home Assistant oraz MQTT. Funkcje Premium, klucze i aktywacja pozostają poza zakresem rozwoju. Zachowujemy zgodność z dotychczasową konfiguracją. Oryginalny projekt oraz warunki licencji znajdują się w linkach powyżej.
