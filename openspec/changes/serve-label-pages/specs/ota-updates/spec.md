## MODIFIED Requirements

### Requirement: Two OTA app slots with bootloader rollback
The bridge's flash SHALL hold two app slots, `ota_0` at 0x20000 and `ota_1` at 0x1C0000, each 0x1A0000 bytes, plus an
`otadata` partition, and the bootloader SHALL be built with app rollback enabled. Anti-rollback (version-based
refusal) is not enabled. The `storage` partition that follows `ota_1` is specified in label-store.

**Source**: `firmware/partitions.csv`; `firmware/sdkconfig.defaults` `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE=y`; `firmware/sdkconfig` `# CONFIG_BOOTLOADER_APP_ANTI_ROLLBACK is not set`

#### Scenario: Image too large for a slot
- **WHEN** a build produces an app image larger than 0x1A0000 bytes
- **THEN** `idf.py build` SHALL fail its partition size check, so no such image can be flashed or uploaded

#### Scenario: Settings survive the first OTA-layout flash
- **GIVEN** a bridge flashed with the earlier single-app layout
- **WHEN** this partition table is flashed over USB
- **THEN** the settings SHALL still load, because `nvs` stays at offset 0x9000 with size 0x6000

#### Scenario: Settings survive the move to smaller slots
- **GIVEN** a bridge on the earlier table with two 0x1E0000 slots
- **WHEN** this partition table is flashed over USB with `idf.py flash`
- **THEN** the Wi-Fi network and bridge settings SHALL still load, and the bridge SHALL boot from `ota_0`

#### Scenario: Update over the air on the earlier table
- **GIVEN** a bridge still on the table with two 0x1E0000 slots
- **WHEN** it takes this firmware through `/update`
- **THEN** the firmware SHALL run, with the label store absent (see label-store, First format and mount failures)
