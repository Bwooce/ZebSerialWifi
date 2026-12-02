## ADDED Requirements

### Requirement: Configuration reads by the link task
The link task SHALL read the printer's configuration with `printer_link_refresh_config()` without a web request,
after each of the events in "Events that ask for a configuration read". A read that fails SHALL NOT be retried until
the next event, except that a read refused because the link was busy counts as not yet tried.
`printer_link_request_config()` MUST return at once and MUST NOT take the link itself.

**Source**: `firmware/main/printer_link.c` `link_task()`, `printer_link_request_config()`, `s_cfg_wanted`

#### Scenario: Reading after detection
- **WHEN** detection finishes with a ZPL printer
- **THEN** a configuration reading SHALL be cached without any page being open

#### Scenario: Requested from a web handler
- **WHEN** a handler calls `printer_link_request_config()`
- **THEN** the call SHALL return without waiting and the link task SHALL read the configuration when the link is next free

#### Scenario: Print job in progress
- **WHEN** a read is wanted while a client holds the link
- **THEN** the job SHALL NOT be delayed, and the read SHALL happen once the link is free

### Requirement: Events that ask for a configuration read
A read SHALL be asked for: when a printer is detected; when a postponed setup of the printer completes; when
`printer_link_request_config()` is called; and, `CFG_SETTLE_MS` (5000 ms) later, when the printer answers `~HS`
again after silence, when it reports the head closed after open, and when the bridge has sent it a command with
`printer_link_send_zpl()`. Only a request MAY wake a printer that sleeps.

**Source**: `firmware/main/printer_link.c` `poll_once()`, `probe_hs()`, `detect()`, `printer_link_send_zpl()`, `printer_link_request_config()`, `CFG_SETTLE_MS`

#### Scenario: Roll changed
- **GIVEN** the printer stopped answering `~HS` while its head was open (a Zebra with its head open does not answer)
- **WHEN** it answers again
- **THEN** the link task SHALL read the configuration 5000 ms later, so a calibration on head close has finished

#### Scenario: Calibration from the Printer page
- **WHEN** the Printer page sends a calibrate command
- **THEN** the configuration SHALL be read again 5000 ms later without a page asking

#### Scenario: Detected while in a fault
- **GIVEN** the printer was detected with its head open and the read after detection failed
- **WHEN** the head is closed and the printer answers `~HS`
- **THEN** the configuration SHALL be read

### Requirement: A settle time is kept
An event that asks for a read while one is already asked for MUST NOT bring it forward: the read SHALL wait for the
later of the two times.

**Source**: `firmware/main/printer_link.c` `cfg_ask()`, `CFG_SETTLE_MS`

#### Scenario: Setup finished during a settle time
- **GIVEN** the printer answered again and a read is asked for 5000 ms later
- **WHEN** a postponed setup completes in the same poll and asks for a read at once
- **THEN** the read SHALL still wait until the 5000 ms have passed
