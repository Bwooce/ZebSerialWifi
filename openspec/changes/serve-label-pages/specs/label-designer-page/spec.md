## ADDED Requirements

### Requirement: Designer page
The bridge SHALL serve a general label designer at `/labels/designer`: a design is a set of text, image, line and
box elements on a label, rendered in the browser to a 1-bit image and printed as ZPL through the kit. Selecting,
dragging and resizing SHALL be the page's own pointer handling, with no drawing library. What the editor shows
SHALL be drawn by the renderer that prints.

**Source**: `firmware/main/pages/designer.html` `Editor`, `renderBits()`, `labelZpl()`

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
- **THEN** the page SHALL keep the design, show that it is unsaved and offer to save again

### Requirement: Images stored at print size
An imported image SHALL be scaled down, before it is stored, to no more than `IMG_SS` (8) samples per printer dot
of the box it is placed in. An image already smaller SHALL be stored as it is.

**Source**: `firmware/main/pages/designer.html` `Editor.loadImageFile()`, `shrinkImage()`, `imageTarget()`, `IMG_SS`

#### Scenario: Large logo
- **WHEN** a 4000 pixel wide image is placed in a box 150 dots wide
- **THEN** the stored image SHALL be no more than 1200 pixels wide

### Requirement: Design opened first
On opening, the Designer SHALL open the most recently used design that uses the loaded stock preset, else one
whose length is within 2 mm of that preset's printable length, else one within 2 mm of the reported label length,
else the starter design. With no reading it SHALL open the most recently used design.

**Source**: `firmware/main/pages/designer.html` `openFirst()`, `pickFirst()`

#### Scenario: Roll with a known design
- **GIVEN** design P was last used on the 60.6 mm stock
- **WHEN** the Designer opens with that stock loaded
- **THEN** it SHALL open P

### Requirement: Starter design
The starter design SHALL be one text element on the label the printer reports, or on `STARTER_W_MM` x
`STARTER_L_MM` (50 x 25 mm) at 203 dpi when nothing is reported. The page SHALL hold no built-in design, image or
stock preset that belongs to a particular business.

**Source**: `firmware/main/pages/designer.html` `starterDesign()`, `STARTER_W_MM`, `STARTER_L_MM`

#### Scenario: Fresh bridge
- **WHEN** the Designer opens with an empty store and no reading
- **THEN** it SHALL show a 50 x 25 mm label with one text element

### Requirement: Design resolution
Every design SHALL record the resolution it was drawn at, 203 or 300 dpi, and its label size in dots. The design
list SHALL show the resolution. Printing a design on a printer of the other resolution MUST be refused with a
sentence that names both. On a printer that is neither 203 nor 300 dpi the page SHALL say the resolution is not
supported and SHALL NOT print.

**Source**: `firmware/main/pages/designer.html` `fitCheck()`, `checkFit()`, `normaliseDesign()`

#### Scenario: 203 dpi design on the GX430t
- **WHEN** a 203 dpi design is printed to a 300 dpi printer
- **THEN** the page SHALL refuse, saying the design is 203 dpi and the printer is 300 dpi

### Requirement: Dots are the design's unit
Element positions and sizes SHALL be in dots. A design file made by the stand-alone page SHALL keep its label size
in dots as that page computed it (8 dots/mm at 203 dpi, 12 at 300), so it prints dot for dot as before. The true
pitch from the kit SHALL be used for showing millimetres, matching stocks and sizing new designs and presets.

**Source**: `firmware/main/pages/designer.html` `normaliseDesign()`, `labelDots()`

#### Scenario: Old 300 dpi file
- **WHEN** a file with a 24 mm wide label at 300 dpi and no size in dots is opened
- **THEN** its label SHALL be 288 dots wide (24 x 12), as the stand-alone page printed it

### Requirement: Design files
The page SHALL download a design as one JSON file holding its elements, embedded images, resolution, label size in
dots and print setting overrides, and SHALL open such a file as a new or replaced design. A file that is not a
design MUST be refused with a sentence and MUST leave the store unchanged.

**Source**: `firmware/main/pages/designer.html` `downloadDesign()`, `designFile()`, `openDesignFile()`, `parseDesignFile()`, `normaliseDesign()`

#### Scenario: Not a design
- **WHEN** the user opens a JSON file with no `elements` array
- **THEN** the page SHALL say "Not a label design file" and save nothing

### Requirement: Managing stock presets
The Designer SHALL create, edit and delete stock presets, including their print settings. When the printer reports
a length no preset matches, it SHALL offer to create one from the reported print width and label length. A design
MAY override darkness and speed.

**Source**: `firmware/main/pages/designer.html` `openPresetEditor()`, `presetCheck()`, `presetFromPrinter()`; `firmware/main/pages/kit.js` `Kit.stocks`, `cleanStock()`

#### Scenario: New roll
- **WHEN** the printer reports 40 mm and no preset matches
- **THEN** the page SHALL offer a new preset filled in with the reported width and 40 mm

### Requirement: Check before printing
Before printing the Designer SHALL refuse, with the reasons, when the design does not fit the loaded stock, when
the resolutions differ, or when the printer state shows the head open, media out or paused. With no reading it
SHALL print after saying the stock could not be checked.

**Source**: `firmware/main/pages/designer.html` `fitCheck()`, `checkFit()`, `FIT_TOL_MM`; `firmware/main/pages/kit.js` `Kit.refresh()`

#### Scenario: Design too long
- **WHEN** a 60 mm long design is printed with a 27 mm printable stock loaded
- **THEN** the page SHALL refuse and name both lengths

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

