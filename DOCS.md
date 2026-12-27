# JK-BMS wired management — gaszu fork

Community add-on maintained by **Adam Gasz (gaszu)**, based on the original work of **Jean-Luc Martinelli / SmartPhoton**. [Original project](https://github.com/jean-luc1203/jkbms-rs485-addon).

This is an unofficial, non-commercial fork. See [README](README.md), [changelog](CHANGELOG.md) and [license](LICENSE). Premium features remain subject to their [original separate license](PREMIUM_LICENSE.md).

Development focuses on the community communication and data acquisition layer: RS485 and TCP gateway reliability, protocol decoding, MQTT and Home Assistant integration. Premium dashboards, paid features, activation keys and license validation are outside this project's development scope; they are neither included in the fork's development roadmap nor modified or bypassed.

## Installing

1. Open the Home Assistant add-on store and add the repository `https://github.com/gaszu/jkbms-rs485-addon`.
2. Select **JK-BMS wired management** and install.
3. Configure the serial adapter or TCP gateway, the BMS count, communication mode and MQTT broker for your installation.
4. Start the add-on and inspect its logs and MQTT entities.

When migrating from another copy, back up your configuration and stop the previous add-on before starting the fork. Do not have two add-ons simultaneously drive the same RS485 bus or publish conflicting MQTT data. If YamBMS or another controller is the RS485 master, do not introduce a second active master. Verify the wiring and communication mode against the actual installation. Hardware-level protections must remain enabled.

## Documentation

- [Original installation, wiring and hardware compatibility guide](https://github.com/jean-luc1203/jkbms-rs485-addon/blob/main/DOCS.md)
- [Original project documentation](https://github.com/jean-luc1203/jkbms-rs485-addon/tree/main/Documentation)
- [Safety notes](SAFETY.md)
- [Fork changes](CHANGELOG.md)

## Informacja o projekcie

Wersja Adama Gasza rozwijana na podstawie kodu Jean-Luca Martinellego. Rozwój dotyczy komunikacji i integracji, nie funkcji Premium ani aktywacji. Nie jest oficjalnym wydaniem SmartPhoton. Oryginalna licencja, autorstwo i odrębne warunki Premium pozostają w mocy.
