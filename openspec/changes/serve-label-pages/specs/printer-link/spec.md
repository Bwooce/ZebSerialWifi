## ADDED Requirements

### Requirement: Configuration reads by the link task
The link task SHALL read the printer's configuration with `printer_link_refresh_config()` without a web request:
once after a printer is detected; `CFG_SETTLE_MS` (5000 ms) after a `~HS` reply shows the head closed where the
reply before showed it open; and when `printer_link_request_config()` has been called. A read that fails SHALL NOT
be retried until the next of these events. `printer_link_request_config()` MUST return at once and MUST NOT take
the link itself.

**Source**: `firmware/main/printer_link.c` `link_task()`, `printer_link_request_config()`, `CFG_SETTLE_MS`, `s_cfg_wanted`

#### Scenario: Reading after detection
- **WHEN** detection finishes with a ZPL printer
- **THEN** a configuration reading SHALL be cached without any page being open

#### Scenario: Roll changed
- **GIVEN** the head was reported open
- **WHEN** a later `~HS` reply reports it closed
- **THEN** the link task SHALL read the configuration 5000 ms later, so a calibration on head close has finished

#### Scenario: Requested from a web handler
- **WHEN** a handler calls `printer_link_request_config()`
- **THEN** the call SHALL return without waiting and the link task SHALL read the configuration when the link is next free
