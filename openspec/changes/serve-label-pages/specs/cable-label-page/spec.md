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

### Requirement: Stored settings are checked
The page SHALL save nothing until it has read the stored values, and a failed read SHALL say so and leave the page
unsaved until a later read succeeds. A stored setting SHALL be used only when its type matches the default and, for
a number, it is at least the input's minimum and at most `STORED_MAX_MM` (500); a font must be in the list. At
most `STORED_MAX_ROWS` (200) stored rows SHALL be used. A setting the user changed first SHALL not be replaced.

**Source**: `firmware/main/pages/cable.html` `storedSetting()`, `applyStored()`, `loadStored()`, `STORED_MAX_MM`, `STORED_MAX_ROWS`, `touched`

#### Scenario: Failed read
- **WHEN** the read of `page-cable` fails
- **THEN** the page SHALL show that changes are not saved and SHALL write nothing

#### Scenario: Stored value out of range
- **WHEN** the stored cable diameter is 9000
- **THEN** the page SHALL use the default 3 mm

## MODIFIED Requirements

### Requirement: Default label and layout settings
The page SHALL start from these defaults: label 60 x 20 mm, cable diameter 3 mm, end margin 2.5 mm, margin by the
wrap 1 mm, top and bottom margin 1.5 mm, largest letters 5 mm, font DIN Condensed, bold on, same size on, fold
marks off, rotate 180° off. Changed settings and the rows SHALL be kept on the bridge, in the `page-cable`
collection of the label store, 500 ms (`SAVE_MS`) after the last change, never two saves at once (a save ends when
both its writes have), and SHALL NOT be kept when the store is not ready.

**Source**: `firmware/main/pages/cable.html` `DEFAULTS`, `COLL`, `SAVE_MS`, `saveNow()`, `scheduleSave()`, `flushSave()` (items `settings` and `rows`)

#### Scenario: First visit
- **WHEN** the page opens with nothing saved in `page-cable`
- **THEN** it SHALL lay out a 60 x 20 mm label for a 3 mm cable

#### Scenario: Settings kept between visits
- **WHEN** the user changes the cable diameter and reopens the page
- **THEN** the page SHALL use the saved diameter

#### Scenario: Settings kept between devices
- **WHEN** the user changes the cable diameter on one device and opens the page on another
- **THEN** the page SHALL use the saved diameter

#### Scenario: Page closed within the save delay
- **WHEN** the user changes a row and closes the page before `SAVE_MS` has passed
- **THEN** the page SHALL send the `settings` and `rows` writes at once with `keepalive`, when the two bodies together
  are no larger than `Kit.KEEPALIVE_MAX` (64 KB), and without it otherwise

### Requirement: Rows, quantities and pasting
The page SHALL hold rows of Line 1, Line 2 and a quantity of at least 1, kept on the bridge in `page-cable`, item
`rows`, and SHALL skip rows with both lines empty. With no saved rows it SHALL start with one row,
"NAS → SW1 port 12". Removing the last row SHALL leave one empty row.

**Source**: `firmware/main/pages/cable.html` `readRows()`, `jobs()`, `applyStored()`, `rows` paste handler, `addRow()`

#### Scenario: Last row removed
- **WHEN** the user removes the only row
- **THEN** one empty row SHALL remain

### Requirement: ZPL with ASCII-compressed ^GFA
Each row SHALL become one format
`^XA^PO<N|I>^PW<width>^LH0,0<tracking><length>^FO0,0^GFA,<bytes>,<bytes>,<row bytes>,<data>^FS^PQ<qty>,0,1,Y^XZ`,
with `I` when rotate 180° is on. `<tracking>` SHALL be `^MNY` when no stock preset is loaded and empty when one is
(label-pages, Media tracking in the label body). `<length>` SHALL be `^LL` with the label's length in dots for a
continuous preset, else empty (label-pages, Label length for continuous stock). `<data>` SHALL be the kit's
compressed form (label-pages, Compressed bitmaps).

**Source**: `firmware/main/pages/cable.html` `labelZpl()`; `firmware/main/pages/kit.js` `gfa()`, `bodyTracking()`, `bodyLength()`

#### Scenario: Blank row of the bitmap
- **WHEN** a bitmap row is all zero and the row before it is not
- **THEN** it SHALL be encoded as ","

#### Scenario: Second blank row
- **WHEN** two all-zero rows follow each other
- **THEN** the second SHALL be encoded as ":"

#### Scenario: Row same as the one before
- **WHEN** a bitmap row equals the previous row
- **THEN** it SHALL be encoded as ":"

#### Scenario: Compressed data in the format
- **GIVEN** no stock preset is loaded and a bitmap whose rows are `FF00` and `00FF`
- **WHEN** the page builds its format
- **THEN** the format SHALL hold `^LH0,0^MNY^FO0,0^GFA,4,4,2,HF,H0HF^FS`

#### Scenario: No preset loaded
- **WHEN** no stock preset matches the loaded labels
- **THEN** the format SHALL hold `^MNY`

#### Scenario: Preset loaded
- **WHEN** a stock preset matches the loaded labels
- **THEN** the format SHALL hold no `^MN` command, and the preset's own tracking, if set, SHALL be at the head of the job

#### Scenario: Continuous preset loaded
- **GIVEN** a loaded preset with continuous tracking and a 20 mm label at 300 dpi (236 dots)
- **WHEN** the page prints
- **THEN** the format SHALL hold `^LH0,0^LL236^FO0,0` and no `^MN` command

### Requirement: Print through the bridge's /pstprnt
The page SHALL send the whole batch as one job through the kit (label-pages, Printing through the kit), with the
loaded stock preset's print settings at its head. By the result's `kind`: `sent` SHALL show "Sent <n> labels at
<time>." with the bridge's reply text; `timeout` SHALL show the kit's sentence, which says the job may still be
printing; `unreachable` SHALL show "Couldn't reach the bridge. Check it is switched on."; `refused` and `blocked`
SHALL show "The bridge said: <text>".

**Source**: `firmware/main/pages/cable.html` print button handler, `showStatus()`; `firmware/main/pages/kit.js` `Kit.print()`

#### Scenario: Job accepted
- **WHEN** the bridge replies 200 "Sent <bytes> bytes to the printer."
- **THEN** the page SHALL show the sent message with that text

#### Scenario: Long batch
- **WHEN** a batch takes the bridge longer than the kit's limit to pass to the printer (the bridge replies only after the job has drained)
- **THEN** the page SHALL show the sentence that the job may still be printing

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
