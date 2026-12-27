# JK-BMS wired management — gaszu fork

An independently maintained, non-commercial Home Assistant add-on fork by **Adam Gasz (gaszu)**, developed from the original code by **Jean-Luc Martinelli / SmartPhoton**.

**Original project:** [jean-luc1203/jkbms-rs485-addon](https://github.com/jean-luc1203/jkbms-rs485-addon).

## Purpose

This fork is intended for private battery monitoring and integration with Home Assistant. It retains the upstream RS485, TCP gateway, CAN and MQTT interfaces. The first gaszu iteration addresses npm compatibility during add-on builds on recent Home Assistant OS versions.

## Installation and documentation

- Add `https://github.com/gaszu/jkbms-rs485-addon` as a custom repository in the Home Assistant add-on store and select **JK-BMS wired management**.
- See [fork setup notes](DOCS.md) and [version history](CHANGELOG.md).
- For the original hardware compatibility, wiring, protocol and operating instructions, consult the [upstream documentation](https://github.com/jean-luc1203/jkbms-rs485-addon/blob/main/DOCS.md).
- Read the [safety notes](SAFETY.md) before connecting to a battery system.

## Versioning

The `-gaszu.N` suffix distinguishes this fork's iterations from the original author's releases. The original add-on identifier and configuration schema are retained for compatibility.

## Licensing and attribution

Original copyright (c) 2026 Simply Home Energy / Jean-Luc Martinelli. This is a derivative fork, not an official SmartPhoton release.

The community source remains subject to [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) and the original [LICENSE](LICENSE). Commercial use requires separate authorization. Premium components are subject to the separate [Premium license](PREMIUM_LICENSE.md); nothing in this fork grants additional rights to redistribute, rebrand or bypass licensing of those components. See also [licensing overview](LICENSING.md) and [commercial license](COMMERCIAL_LICENSE.md).

## Po polsku

To niezależna, niekomercyjna wersja dodatku rozwijana przez Adama Gasza na podstawie kodu Jean-Luca Martinellego. Zachowuje zgodność z dotychczasową konfiguracją Home Assistant i MQTT. Oryginalny projekt oraz warunki licencji znajdują się w linkach powyżej.
