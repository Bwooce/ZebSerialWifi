## ADDED Requirements

### Requirement: Designer page
The bridge SHALL serve a general label designer at `/labels/designer`: a design is a set of text, image, line and
box elements on a label, rendered in the browser to a 1-bit image and printed as ZPL through the kit. Selecting,
dragging and resizing SHALL be the page's own pointer handling, with no drawing library. What the editor shows
SHALL be drawn by the renderer that prints.

**Source**: `firmware/main/pages/designer.html` `Editor`, `renderBits()`, `labelZpl()`, `labelBody()`; `firmware/main/pages/kit.js` `gfa()`

#### Scenario: Editor and print agree
- **WHEN** an element is moved in the editor and the label is printed
- **THEN** the printed position SHALL be the one the editor showed

### Requirement: Designs on the bridge
Designs SHALL be kept in the `designs` collection of the label store, one item per design, with an index item that
holds each design's name, resolution, label size, stock preset, last-used time and last-saved time. The page SHALL
show the store's free space. The index SHALL be read and merged by id before it is written, and rebuilt when it
disagrees with the collection listing. A failed read MUST NOT lead to a rebuild.

**Source**: `firmware/main/pages/designer.html` `Designs`, `applyIndexChanges()`, `planIndexWrite()`, `rebuildIndex()`, `editConflict()`

#### Scenario: Second device
- **WHEN** a design is saved from a laptop and the Designer is opened on a phone
- **THEN** the phone SHALL list that design

#### Scenario: Saved on two devices
- **GIVEN** a design was saved on another device after this page loaded it
- **WHEN** the user saves it here
- **THEN** the page SHALL ask before overwriting and offer to save a copy

#### Scenario: Index could not be read
- **WHEN** the index read fails and a design is then saved
- **THEN** the stored index SHALL keep its other entries

### Requirement: Deliberate saving
The Designer SHALL write a design to the bridge only on Save, and, when it has unsaved changes, on leaving the
editor view and before a print. It SHALL show an "unsaved" mark between saves. An untouched starter or new design
SHALL NOT be stored. A save that is refused or fails MUST keep the work in the page, say why and offer to try again.

**Source**: `firmware/main/pages/designer.html` `saveDesign()`, `doSave()`, `saveWanted()`, `beforePrint()`, `updateUnsaved()`

#### Scenario: Dragging an element
- **WHEN** the user drags an element across the label
- **THEN** the page SHALL send the bridge no requests until the design is saved

#### Scenario: Bridge busy printing
- **WHEN** a save times out because the bridge is passing a job to the printer
- **THEN** the page SHALL keep the design, show that it is unsaved, say "The bridge did not answer in time." and offer
  to save again

### Requirement: Images stored at print size
An imported image SHALL be scaled down, before it is stored, to no more than `IMG_SS` (8) samples per printer dot
of the box it is placed in. An image already smaller SHALL be stored as it is.

**Source**: `firmware/main/pages/designer.html` `Editor.loadImageFile()`, `shrinkImage()`, `imageTarget()`, `IMG_SS`

#### Scenario: Large logo
- **WHEN** a 4000 pixel wide image is placed in a box 150 dots wide
- **THEN** the stored image SHALL be no more than 1200 pixels wide

### Requirement: Design opened first
On opening, the Designer SHALL open the most recently used design that uses the loaded stock preset, else one
whose length is within `OPEN_FIRST_MM` (2 mm) of that preset's printable length, else one within `OPEN_FIRST_MM` of the
reported label length, else the starter design. With no reading it SHALL open the most recently used design.

**Source**: `firmware/main/pages/designer.html` `openFirst()`, `pickFirst()`, `OPEN_FIRST_MM`; `tools/test_designer.mjs`

#### Scenario: Roll with a known design
- **GIVEN** design P was last used on the 60.6 mm stock
- **WHEN** the Designer opens with that stock loaded
- **THEN** it SHALL open P

### Requirement: Starter design
The starter design SHALL be one text element on the label the printer reports, in the printer's own dots, when it
reports 8 or 12 dots/mm and a label size. Otherwise it SHALL be `STARTER_W_MM` x `STARTER_L_MM` (50 x 25 mm) at the
true pitch of the reported resolution: 300 dpi when the printer reports 12 dots/mm, else 203 dpi. The page SHALL hold
no built-in design, image or stock preset that belongs to a particular business.

**Source**: `firmware/main/pages/designer.html` `starterDesign()`, `newStock()`, `STARTER_W_MM`, `STARTER_L_MM`; `tools/test_designer.mjs`

#### Scenario: Fresh bridge
- **WHEN** the Designer opens with an empty store and no reading
- **THEN** it SHALL show a 50 x 25 mm label at 203 dpi (400 x 200 dots) with one text element

#### Scenario: Printer read, no label size
- **WHEN** the printer reports 12 dots/mm and no label length
- **THEN** the starter SHALL be 50 x 25 mm at 300 dpi (591 x 295 dots)

### Requirement: Design resolution
Every design SHALL record the resolution it was drawn at, 203 or 300 dpi, and its label size in dots. The design
list SHALL show the resolution. Printing on a printer of the other resolution MUST be refused with a sentence that
names both. On a printer that is neither, the page SHALL say so and SHALL NOT print. Millimetres SHALL use the true
dots per mm of the resolution: 8 at 203 dpi, 300 / 25.4 at 300 dpi (`trueDpmm()`).

**Source**: `firmware/main/pages/designer.html` `fitCheck()`, `checkFit()`, `trueDpmm()`, `dotsToMm()`, `mmToDots()`, `cleanDesign()`; `tools/test_designer.mjs`

#### Scenario: 203 dpi design on the GX430t
- **WHEN** a 203 dpi design is printed to a 300 dpi printer
- **THEN** the page SHALL refuse, saying the design is 203 dpi and the printer is 300 dpi

#### Scenario: Printer of another resolution
- **WHEN** the printer reports 24 dots/mm
- **THEN** the page SHALL say that resolution is not supported and SHALL NOT print

### Requirement: Dots are the design's unit
Element positions and sizes SHALL be in dots. A design file made by the stand-alone page SHALL keep its label size
in dots as that page computed it (8 dots/mm at 203 dpi, 12 at 300), so it prints dot for dot as before. The true
pitch from the kit SHALL be used for showing millimetres, matching stocks and sizing new designs and presets.

**Source**: `firmware/main/pages/designer.html` `cleanDesign()`, `nominalDots()`, `labelDots()`, `trueDpmm()`

#### Scenario: Old 300 dpi file
- **WHEN** a file with a 24 mm wide label at 300 dpi and no size in dots is opened
- **THEN** its label SHALL be 288 dots wide (24 x 12), as the stand-alone page printed it

### Requirement: Design files
"Download design" SHALL save a design as one JSON file: a format marker (`DESIGN_FORMAT`), `fileVersion`
(`DESIGN_FILE_VERSION`) and the design. "Open design file" SHALL open a file as a new, unsaved design with a new id. A
file of another format, a newer `fileVersion`, over `DESIGN_FILE_MAX` (16 MB) or not a design MUST be refused with a
sentence and leave the store unchanged. A file with no marker, from the stand-alone page, SHALL open.

**Source**: `firmware/main/pages/designer.html` `downloadDesign()`, `designFile()`, `openDesignFile()`, `parseDesignFile()`, `cleanDesign()`, `DESIGN_FORMAT`, `DESIGN_FILE_VERSION`, `DESIGN_FILE_MAX`, `NOT_A_DESIGN`; `tools/test_designer.mjs`

#### Scenario: Not a design
- **WHEN** the user opens a JSON file with no `elements` array
- **THEN** the page SHALL say "Not a label design file" and save nothing

#### Scenario: File from a newer page
- **WHEN** a file has a `fileVersion` above `DESIGN_FILE_VERSION`
- **THEN** the page SHALL refuse it, saying it is from a newer page

#### Scenario: Round trip
- **WHEN** a design is downloaded and the file is opened
- **THEN** the new design SHALL hold the same elements, label size and overrides under a new id

### Requirement: Managing stock presets
The Designer SHALL create, edit and delete stock presets, including their print settings, each field checked as it
is entered: a name; printable width and length from `PRESET_MM_MIN` (1) to `PRESET_MM_MAX` (1500) mm; a blank pitch or
one not under the length; a start from `PRESET_OFFSET_MIN_MM` (-2) to `PRESET_OFFSET_MAX_MM` (20) mm; darkness 0 to
30; print speed from 2 to the printer's range (`speedMax()`); and the method and tracking from lists. A blank
setting is the printer's own.

**Source**: `firmware/main/pages/designer.html` `openPresetEditor()`, `presetCheck()`, `speedMax()`, `PRESET_MM_MIN`, `PRESET_MM_MAX`, `PRESET_OFFSET_MIN_MM`, `PRESET_OFFSET_MAX_MM`; `firmware/main/pages/kit.js` `Kit.stocks`, `cleanStock()`; `tools/test_designer.mjs`

#### Scenario: Speed too fast
- **WHEN** a preset form holds speed 6 and the printer reports 12 dots/mm
- **THEN** the page SHALL refuse it, naming the range 2 to 4

### Requirement: Preset from the printer
When the printer reports a label length and no preset matches, the Designer SHALL offer to create one. The offer SHALL
need only the length: a missing width leaves the width for the user to fill in. The form SHALL hold millimetres to
0.01 that give the reported dots back, no pitch, a start of 0 and every setting the printer's. Saved, the preset
SHALL be the loaded stock and the open design SHALL be linked to it when their sizes match.

**Source**: `firmware/main/pages/designer.html` `presetFromPrinter()`, `offerPreset()`, `mmForDots()`, `afterPresetSave()`; `tools/test_designer.mjs`

#### Scenario: New roll
- **WHEN** the printer reports 40 mm and no preset matches
- **THEN** the page SHALL offer a new preset filled in with the reported width and 40 mm

### Requirement: Design overrides
A design MAY override darkness and speed for itself. The override SHALL replace the stock's value for that design's
prints only. A speed override outside the range of the design's resolution MUST be refused in a file and reset when
the design's resolution changes.

**Source**: `firmware/main/pages/designer.html` `cleanDesign()` (`override`), `overrideAtDpi()`, `settingsLine()`; `tools/test_designer.mjs`

#### Scenario: Override wins
- **GIVEN** a stock with darkness 18 and a design with darkness 24
- **WHEN** the design is printed
- **THEN** the job SHALL start with `~SD24`

### Requirement: What a print sends is shown
Beside the Print button the Designer SHALL say what a print sends, from `Kit.settingsPlan()`: each setting and
whether it comes from the design or the stock, any speed left out for being outside the printer's range, that each
label sets `^MNY` when no preset is loaded, and its `^LL` length for a continuous preset. With nothing set it SHALL
say that the printer's own settings are used.

**Source**: `firmware/main/pages/designer.html` `settingsLine()`, `refreshPrintGate()`; `firmware/main/pages/kit.js` `settingsPlan()`, `bodyTracking()`, `bodyLength()`; `tools/test_designer.mjs`

#### Scenario: No preset loaded
- **WHEN** no stock preset matches the loaded labels
- **THEN** the line SHALL say that each label also sets `^MNY`

#### Scenario: Continuous preset loaded
- **GIVEN** a continuous preset and a design 300 dots long
- **THEN** the line SHALL say that each label also sets its length, `^LL300`

### Requirement: Check before printing
Before printing the Designer SHALL refresh the reading and refuse, with the reasons, when the resolutions differ or
the design does not fit. Fit SHALL be judged in mm: a side may exceed the smaller of the reported label side and the
loaded stock's printable side by at most `FIT_TOL_MM` (1 mm). A head open, labels out or paused state refuses the
print through the kit (label-pages, Print blocked on a fresh printer state). With no reading it SHALL print after
saying the stock could not be checked.

**Source**: `firmware/main/pages/designer.html` `fitCheck()`, `checkFit()`, `refreshPrintGate()`, `FIT_TOL_MM`, `mmPair()`; `firmware/main/pages/kit.js` `Kit.print()`; `tools/test_designer.mjs`

#### Scenario: Design too long
- **WHEN** a 60 mm long design is printed with a 27 mm printable stock loaded
- **THEN** the page SHALL refuse and name both lengths

#### Scenario: Older file a little over the label
- **GIVEN** a 60 x 40 mm design at 300 dpi from an older file, 720 x 480 dots (60.96 x 40.64 mm at 11.811 dots/mm)
- **WHEN** it is printed on a label read as 709 x 472 dots (60.03 x 39.96 mm)
- **THEN** the page SHALL print, because it is over by 11 dots (0.93 mm) across and 8 dots (0.68 mm) down, both inside
  `FIT_TOL_MM`

### Requirement: Designs are rebuilt from known fields
A design read from a file or from the store SHALL be rebuilt from its known fields only, each checked by type and
limit: true/false fields, finite numbers inside named limits, capped text, known element types and choices, and
images that are `data:image/` raster data. Anything else MUST be refused or dropped before the design is drawn or
stored. Text from a design MUST NOT reach the page as markup.

**Source**: `firmware/main/pages/designer.html` `cleanDesign()`, `cleanElement()`, `cleanIndex()`, `cleanRows()`, `esc()`; `tools/test_designer.mjs`

#### Scenario: Markup in a true/false field
- **WHEN** a design file gives `locked` as a string of markup
- **THEN** the design SHALL open with `locked` as a plain true or false, or be refused, and no script SHALL run

#### Scenario: Unknown keys
- **WHEN** a design file holds keys the Designer does not know, including `__proto__`
- **THEN** they SHALL NOT be kept or stored

### Requirement: Print rows kept between visits
The values and quantities typed in the print view SHALL be kept on the bridge per design, in the item
`page-designer/rows`, within `ROWS_DESIGNS_MAX` (40), `ROWS_MAX` (200) and `ROWS_ITEM_MAX` (48 KB). The item SHALL be read and
merged before it is written, and MUST NOT be written before it has been read.

**Source**: `firmware/main/pages/designer.html` `loadRows()`, `flushRows()`, `cleanRows()`

#### Scenario: Rows read failed
- **WHEN** the rows item could not be read and the user types a value
- **THEN** the stored rows SHALL be left as they are

