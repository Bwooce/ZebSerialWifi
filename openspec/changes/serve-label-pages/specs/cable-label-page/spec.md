## ADDED Requirements

### Requirement: Served by the bridge
The cable flag page SHALL be `firmware/main/pages/cable.html`, served at `/labels/cable` (see label-pages), and
SHALL use the shared kit for navigation, printer facts, the store and printing. It SHALL hold no bridge address.

**Source**: `firmware/main/pages/cable.html`; `firmware/main/pages/kit.js`

#### Scenario: Opened from the Labels menu
- **WHEN** the user picks Cable flags in the Labels menu
- **THEN** the page SHALL open and print with no address to set

### Requirement: Resolution from the printer
The page SHALL convert millimetres to dots at the true pitch the kit reports, rounded to whole dots. With no
reading it SHALL use 300 / 25.4 dots per mm and say that the printer's resolution is not known.

**Source**: `firmware/main/pages/cable.html` `dpmm()`, `mm2d()`

#### Scenario: Default label size at 300 dpi
- **WHEN** the printer reports 12 dots/mm (300 dpi, 11.811 true dots/mm) and the label is 60 x 20 mm
- **THEN** the bitmap SHALL be 709 dots wide and 236 dots high

#### Scenario: 203 dpi printer
- **WHEN** the printer reports 8 dots/mm and the label is 60 x 20 mm
- **THEN** the bitmap SHALL be 480 dots wide and 160 dots high

## MODIFIED Requirements

### Requirement: Default label and layout settings
The page SHALL start from these defaults: label 60 x 20 mm, cable diameter 3 mm, end margin 2.5 mm, margin by the
wrap 1 mm, top and bottom margin 1.5 mm, largest letters 5 mm, font DIN Condensed, bold on, same size on, fold
marks off, rotate 180° off. Changed settings and the rows SHALL be kept on the bridge, in the `page-cable`
collection of the label store, and SHALL NOT be kept when the store is not ready.

**Source**: `firmware/main/pages/cable.html` `DEFAULTS`, `saveSettings()` (item `settings`), `saveRows()` (item `rows`)

#### Scenario: First visit
- **WHEN** the page opens with nothing saved in `page-cable`
- **THEN** it SHALL lay out a 60 x 20 mm label for a 3 mm cable

#### Scenario: Settings kept between visits
- **WHEN** the user changes the cable diameter and reopens the page
- **THEN** the page SHALL use the saved diameter

#### Scenario: Settings kept between devices
- **WHEN** the user changes the cable diameter on one device and opens the page on another
- **THEN** the page SHALL use the saved diameter

### Requirement: Print through the bridge's /pstprnt
The page SHALL send the whole batch as one job through the kit (see label-pages, Printing through the kit), with
the loaded stock preset's print settings at its head. A 2xx reply SHALL show "Sent <n> labels at <time>." with the
bridge's reply text; any other status SHALL show "The bridge said: <reply>". A request that fails or times out
SHALL show "Couldn't reach the bridge. Check it is switched on."

**Source**: `firmware/main/pages/cable.html` print button handler, `showStatus()`; `firmware/main/pages/kit.js` `Kit.print()`

#### Scenario: Job accepted
- **WHEN** the bridge replies 200 "Sent <bytes> bytes to the printer."
- **THEN** the page SHALL show the sent message with that text

#### Scenario: Long batch
- **WHEN** a batch takes the bridge more than 120 s to pass to the printer (the bridge replies only after the job has drained)
- **THEN** the page SHALL show the "Couldn't reach" message, although the bridge may go on printing

#### Scenario: Printer busy
- **WHEN** the bridge replies 503
- **THEN** the page SHALL show "The bridge said: The printer is busy with another job. Try again."

## REMOVED Requirements

### Requirement: Fixed 300 dpi
**Reason**: The page is served by the bridge, which knows the printer's resolution.
**Migration**: See "Resolution from the printer".

### Requirement: Unreachable bridge
**Reason**: The page comes from the bridge, so the address and the macOS Local Network hint no longer apply.
**Migration**: The failure message is in "Print through the bridge's /pstprnt".

### Requirement: Bridge address and connection test
**Reason**: The page prints to its own origin and has no address to set or test.
**Migration**: None. A page kept on a computer can still print through `POST /pstprnt` (see http-print).
