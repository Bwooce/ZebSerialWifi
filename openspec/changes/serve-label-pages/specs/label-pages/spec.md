## ADDED Requirements

### Requirement: Page table
The bridge SHALL keep one table of label pages, each with a slug, a title and a `general` flag. It SHALL hold
`designer` ("Designer", general) and `cable` ("Cable flags"). Exactly one page is general. A slug is 1 to
`LABEL_SLUG_MAX` (15) characters from `a-z`, `0-9` and `-`.

**Source**: `firmware/main/label_pages.c` `s_pages[]`, `label_pages()`, `label_page_find()`, `label_page_general()`; `firmware/main/label_pages.h` `LABEL_SLUG_MAX`

#### Scenario: Unknown page
- **WHEN** `label_page_find("nothing")` is called
- **THEN** it SHALL return NULL

### Requirement: Serving page files
`GET /labels/<name>` SHALL serve the files embedded from `firmware/main/pages/`: `designer` and `cable` (HTML),
`kit.js` and `fabric.min.js`. Each is gzipped at build time and sent with `Content-Encoding: gzip`. Any other name
MUST get 404. The route SHALL pass the Host header guard and SHALL redirect to the setup page over the setup access
point.

**Source**: `firmware/main/web.c` `labels_get()`, `s_label_files[]`; `firmware/main/CMakeLists.txt` (gzip step, `EMBED_FILES`)

#### Scenario: Page request
- **WHEN** a browser requests `GET /labels/cable`
- **THEN** the bridge SHALL reply 200 `text/html` with `Content-Encoding: gzip`

#### Scenario: Unknown file
- **WHEN** a browser requests `GET /labels/nothing`
- **THEN** the bridge SHALL reply 404

### Requirement: Caching of page files
HTML SHALL be sent with `Cache-Control: no-cache`. Scripts SHALL be sent with
`Cache-Control: max-age=31536000, immutable`, and pages SHALL request them with the firmware version in the query.

**Source**: `firmware/main/web.c` `labels_get()`; `firmware/main/pages/kit.js` `Kit.version`

#### Scenario: Script after an update
- **WHEN** new firmware is running and a page requests `/labels/kit.js?v=<new version>`
- **THEN** the browser SHALL fetch the new script, because the address differs from the cached one

### Requirement: Label length as the stock's identity
The bridge SHALL identify the loaded stock by the `LABEL LENGTH` of the cached configuration reading, converted to
tenths of a millimetre at the true pitch (see web-ui, True dots per millimetre) and rounded. Print width is a
setting and SHALL NOT take part.

**Source**: `firmware/main/label_last.c` `label_len_dmm()`; `firmware/main/zpl_units.h` `zpl_dots_to_mm()`

#### Scenario: GX430t cable stock
- **WHEN** the printer reports a label length of 237 dots at 12 dots/mm
- **THEN** the length SHALL be 201 tenths of a millimetre (237 x 25.4 / 300 = 20.07 mm)

### Requirement: Last-used memory
The bridge SHALL keep, in NVS, up to `LAST_MAX` (16) entries of a label length and a page slug, most recent first.
Recording a page for a length SHALL remove every entry within `STOCK_MATCH_DMM` (20, that is 2 mm) of that length,
put the new entry first, and drop the last entry when the table is full. A lookup SHALL return the slug of the
entry nearest the length and within the tolerance, the more recent one on a tie, or nothing.

**Source**: `firmware/main/label_last.c` `label_last_record()`, `label_last_match()`; `firmware/main/label_last.h` `LAST_MAX`, `STOCK_MATCH_DMM`; `firmware/main/label_pages.c` `last_load()`, `last_save()`

#### Scenario: Within the tolerance
- **GIVEN** `cable` is recorded at 20.1 mm
- **WHEN** the printer reports 21.9 mm
- **THEN** the lookup SHALL return `cable`

#### Scenario: Outside the tolerance
- **GIVEN** `cable` is recorded at 20.1 mm
- **WHEN** the printer reports 22.2 mm
- **THEN** the lookup SHALL return nothing

#### Scenario: A stock changes its page
- **GIVEN** `cable` is recorded at 20.1 mm
- **WHEN** `designer` is recorded at 20.0 mm
- **THEN** the table SHALL hold one entry for that stock, `designer`

### Requirement: Labels API
`GET /api/labels` SHALL return, with `no-store`, the page table, the firmware version, whether the store is ready,
and the printer facts from the cached reading (`null` when there is none): its age in ms, reported dots per mm, true
dots per mm, print width and label length in dots, and media type. The handler MUST NOT wait for the printer. When
the reading is absent or older than `CFG_MAX_AGE_MS` it SHALL call `printer_link_request_config()` and say so in a
`refreshing` flag.

**Source**: `firmware/main/web.c` `labels_api_get()`; `firmware/main/printer_link.c` `printer_link_request_config()`

#### Scenario: Just booted
- **WHEN** a page asks before any reading exists
- **THEN** the reply SHALL arrive at once with `printer` null and `refreshing` true

### Requirement: Recording a used page
`POST /api/labels` with form field `used=<slug>` SHALL record that page against the label length of the cached
reading. An unknown slug MUST get 400. With no cached reading nothing SHALL be recorded and the reply SHALL still be
200. The route SHALL pass the cross-site POST guard.

**Source**: `firmware/main/web.c` `labels_api_post()`

#### Scenario: Print from the cable page
- **GIVEN** the cached reading has a label length of 20.1 mm
- **WHEN** the cable page reports itself used
- **THEN** a later `GET /` with the same roll SHALL go to `/labels/cable`

### Requirement: Page chosen for the root address
`GET /` off the setup access point, after the Host header guard, SHALL reply `302 Found` with `no-store` to the
label page recorded for the cached label length, or to the general page when there is no reading or no matching
entry. It SHALL use the cached reading whatever its age and MUST NOT wait for the printer. Over the setup access
point `GET /` SHALL serve the setup page as before.

**Source**: `firmware/main/web.c` `root_get()`; `firmware/main/label_last.c` `label_last_match()`; `firmware/main/label_pages.c` `label_page_general()`

#### Scenario: Unseen stock
- **WHEN** the printer reports a length with no entry within 2 mm
- **THEN** the bridge SHALL redirect to `/labels/designer`

#### Scenario: Printer switched off since boot
- **WHEN** no reading has been taken
- **THEN** the bridge SHALL redirect to `/labels/designer` without delay

#### Scenario: Setup network
- **WHEN** a phone on the setup network requests `GET /`
- **THEN** the bridge SHALL serve the Wi-Fi setup page

### Requirement: Shared kit
Every label page SHALL include `/labels/kit.js`, which provides: a navigation bar with a Labels menu built from the
page table and links to Status, Printer and Bridge; the printer facts and store state from `GET /api/labels`; the
printer state (head open, media out, paused) from `GET /api/status`; the store operations; stock presets; and
printing.

**Source**: `firmware/main/pages/kit.js` `Kit.init()`, `Kit.nav()`

#### Scenario: A page added later
- **WHEN** a third page is added to the page table
- **THEN** the Labels menu of every label page SHALL list it with no change to those pages

### Requirement: When the kit asks the bridge
The kit SHALL ask the bridge on page load, when the window regains focus, before a print and when the user asks,
and MUST NOT ask on a timer. When `refreshing` is true it SHALL ask once more after `KIT_RECHECK_MS` (3000 ms).

**Source**: `firmware/main/pages/kit.js` `Kit.refresh()`, `KIT_RECHECK_MS`

#### Scenario: Tab left open
- **WHEN** a label page stays open and untouched for an hour
- **THEN** it SHALL send the bridge no requests in that hour

### Requirement: Printing through the kit
The kit SHALL print by `POST /pstprnt` to its own origin with a 120 s limit and SHALL report the bridge's reply. On
a 2xx reply it SHALL report the page as used (`POST /api/labels`). Printing MUST work when the store is not ready.

**Source**: `firmware/main/pages/kit.js` `Kit.print()`

#### Scenario: Printer busy
- **WHEN** the bridge replies 503
- **THEN** the page SHALL show the bridge's sentence and SHALL NOT report itself used

### Requirement: Store not ready notice
When the store is not ready, the kit SHALL show one notice that saving is off, with the reason: the bridge needs
its one-off USB flash (store absent), or label storage is damaged and can be erased on the Bridge page (mount
failed). Pages SHALL disable their save controls and SHALL NOT fall back to the browser's own storage.

**Source**: `firmware/main/pages/kit.js` `Kit.storeNotice()`

#### Scenario: Updated over the air only
- **WHEN** a label page opens on a bridge with no `storage` partition
- **THEN** it SHALL show the USB flash notice and still print

### Requirement: Stock presets
A stock preset SHALL hold a name, the printable width and length in mm, the pitch (gap to gap) in mm, the offset of
the printable area, and print settings. Presets live in the `stocks` collection. The kit SHALL name as loaded the
preset whose pitch (or length, when no pitch is set) is within 2 mm of the reported label length, nearest first,
or none.

**Source**: `firmware/main/pages/kit.js` `Kit.stocks`, `Kit.loadedStock()`, `STOCK_MATCH_MM`

#### Scenario: No preset matches
- **WHEN** the printer reports 40 mm and the presets are 20 mm and 60.6 mm
- **THEN** no preset SHALL be named as loaded

### Requirement: Print settings sent with the job
A preset's print settings are darkness (0 to 30), print speed, print method (direct thermal or thermal transfer)
and media tracking (gap or notch, mark, continuous); each may be unset. The kit SHALL put the set ones at the head
of every job for that stock and SHALL send nothing for an unset one. It MUST NOT send `^JUS`. A page MAY pass
overriding darkness and speed for one design. Values SHALL be held to the ranges of web-ui, Printer setting ranges.

**Source**: `firmware/main/pages/kit.js` `Kit.settingsZpl()`; `tools/test_kit.mjs`; Zebra ZPL II Programming Guide (`~SD`, `^MT`, `^MN`, `^PR`)

#### Scenario: Order and form of the commands
- **WHEN** every setting is set: darkness 9, direct thermal, mark tracking, speed 4
- **THEN** the job SHALL start with `~SD09^XA^MTD^MNM^PR4^XZ`

#### Scenario: Darkness and method set
- **WHEN** a preset has darkness 18 and thermal transfer, with speed and tracking unset
- **THEN** the job SHALL start with `~SD18^XA^MTT^XZ`

#### Scenario: Nothing set
- **WHEN** every setting is unset
- **THEN** the kit SHALL add nothing to the job

### Requirement: Stock changed notice
When a fresh reading names a different loaded stock from the one the page is working with, the kit SHALL show a
notice naming the reported length, with a link to `/`. It MUST NOT navigate by itself.

**Source**: `firmware/main/pages/kit.js` `Kit.stockNotice()`

#### Scenario: Roll swapped under an open page
- **GIVEN** the cable page is open on 20 mm stock
- **WHEN** the window regains focus and the printer now reports 60.6 mm
- **THEN** the page SHALL show the notice and keep its rows
