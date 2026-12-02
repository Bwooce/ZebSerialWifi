## ADDED Requirements

### Requirement: Page table
The bridge SHALL keep one table of label pages, each with a slug, a title and a `general` flag. It SHALL hold
`designer` ("Designer", general) and `cable` ("Cable flags"). Exactly one page is general. A slug is 1 to
`LABEL_SLUG_MAX` (15) characters from `a-z`, `0-9` and `-`.

**Source**: `firmware/main/label_pages.c` `s_pages[]`, `label_pages()`, `label_page_find()`, `label_page_general()`; `firmware/main/label_last.h` `LABEL_SLUG_MAX`

#### Scenario: Unknown page
- **WHEN** `label_page_find("nothing")` is called
- **THEN** it SHALL return NULL

### Requirement: Serving page files
`GET /labels/<name>` SHALL serve the files embedded from `firmware/main/pages/`: `designer` and `cable` (HTML)
and `kit.js`. Each is gzipped at build time and sent with `Content-Encoding: gzip`. Any other name
MUST get 404. The route SHALL pass the Host header guard and SHALL redirect to the setup page over the setup access
point.

**Source**: `firmware/main/web.c` `labels_get()`, `s_label_files[]`; `firmware/main/CMakeLists.txt` (`PAGE_SOURCES`, the gzip step, `EMBED_FILES`)

#### Scenario: Page request
- **WHEN** a browser requests `GET /labels/cable`
- **THEN** the bridge SHALL reply 200 `text/html` with `Content-Encoding: gzip`

#### Scenario: Unknown file
- **WHEN** a browser requests `GET /labels/nothing`
- **THEN** the bridge SHALL reply 404

### Requirement: Kit version token
Each HTML page SHALL load the kit as `/labels/kit.js?v=@KIT_V@`. At build time `@KIT_V@` SHALL become the first 8
hex characters of the SHA-256 of `kit.js`, and the build MUST fail when an HTML page lacks the token.

**Source**: `firmware/main/CMakeLists.txt` (the gzip step over `PAGE_SOURCES`); `firmware/main/pages/cable.html`; `firmware/main/pages/designer.html`

#### Scenario: Page without the token
- **WHEN** a page in `PAGE_SOURCES` does not contain `@KIT_V@`
- **THEN** the build SHALL fail and name the page

### Requirement: Only served pages are offered
`GET /api/labels`, `GET /` and `POST /api/labels` SHALL know only pages that are in the page table and whose file is
embedded and served. A slug in the table with no file SHALL NOT be listed, chosen as home or recorded.

**Source**: `firmware/main/web.c` `label_page_served()`, `home_page_for()`, `labels_api_get()`, `labels_api_post()`

#### Scenario: Recorded slug with no file
- **GIVEN** the last-used memory names a page whose file is not embedded
- **WHEN** a client requests `GET /`
- **THEN** the bridge SHALL redirect to the general page

### Requirement: Caching of page files
HTML SHALL be sent with `Cache-Control: no-cache`. Scripts SHALL be sent with
`Cache-Control: max-age=31536000, immutable`, and pages SHALL request the kit with its content hash in the query (Kit version token).

**Source**: `firmware/main/web.c` `labels_get()`, `label_file_t.is_html`; the `@KIT_V@` token (Kit version token)

#### Scenario: Script after an update
- **WHEN** new firmware is running and a page requests `/labels/kit.js?v=<new hash>`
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

**Source**: `firmware/main/label_last.c` `label_last_record()`, `label_last_match()`; `firmware/main/label_last.h` `LAST_MAX`, `STOCK_MATCH_DMM`; `firmware/main/label_pages.c` `label_last_get()`, `label_last_put()`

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
`GET /api/labels` SHALL return, with `no-store`, the served pages, the firmware version, the store state (`ready`,
`absent` or `failed`), `home` and the printer facts from the cached reading (`null` when none): age, dots per mm
reported and true, width and length in dots, length in tenths of a mm, media. It MUST NOT wait for the printer. When
the reading is absent or older than `CFG_MAX_AGE_MS` it SHALL call `printer_link_request_config()` and set `refreshing`.

**Source**: `firmware/main/web.c` `labels_api_get()`, `CFG_MAX_AGE_MS`; `firmware/main/printer_link.c` `printer_link_request_config()`

#### Scenario: Just booted
- **WHEN** a page asks before any reading exists
- **THEN** the reply SHALL arrive at once with `printer` null and `refreshing` true

### Requirement: Recording a used page
`POST /api/labels` with form field `used=<slug>` SHALL record that page against the label length of the cached
reading. An unknown or unserved slug MUST get 400. With no cached reading nothing SHALL be recorded and the reply SHALL still be
200. A failed read of the stored table MUST get 500 and leave it unwritten. The route SHALL pass the cross-site POST guard.

**Source**: `firmware/main/web.c` `labels_api_post()`, `label_page_served()`

#### Scenario: Print from the cable page
- **GIVEN** the cached reading has a label length of 20.1 mm
- **WHEN** the cable page reports itself used
- **THEN** a later `GET /` with the same roll SHALL go to `/labels/cable`

### Requirement: Page chosen for the root address
`GET /` off the setup access point, after the Host header guard, SHALL reply `302 Found` with `no-store` to the
label page recorded for the cached label length, or to the general page when there is no reading or no matching
entry. It SHALL use the cached reading whatever its age and MUST NOT wait for the printer. Over the setup access
point `GET /` SHALL serve the setup page as before.

**Source**: `firmware/main/web.c` `root_get()`, `home_page_for()`; `firmware/main/printer_link.c` `printer_link_send_zpl()`; `firmware/main/label_last.c` `label_last_match()`; `firmware/main/label_pages.c` `label_page_general()`

#### Scenario: Unseen stock
- **WHEN** the printer reports a length with no entry within 2 mm
- **THEN** the bridge SHALL redirect to `/labels/designer`

#### Scenario: Just after a printer command
- **GIVEN** the Printer page has sent a command, which discards the cached reading (`printer_link_send_zpl()`)
- **WHEN** a client requests `GET /` before the next configuration read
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

**Source**: `firmware/main/pages/kit.js` `Kit.init()`, `drawNav()`

#### Scenario: A page added later
- **WHEN** a third page is added to the page table
- **THEN** the Labels menu of every label page SHALL list it with no change to those pages

### Requirement: When the kit asks the bridge
The kit SHALL ask the bridge on page load, when the window regains focus, before a print and when the user asks,
and MUST NOT ask on a timer. When `refreshing` is true it SHALL ask once more after `KIT_RECHECK_MS` (6000 ms),
longer than the bridge's settle time before a read (`CFG_SETTLE_MS`, 5000 ms).

**Source**: `firmware/main/pages/kit.js` `Kit.refresh()`, `KIT_RECHECK_MS`; `firmware/main/printer_link.h` `CFG_SETTLE_MS`

#### Scenario: Tab left open
- **WHEN** a label page stays open and untouched for an hour
- **THEN** it SHALL send the bridge no requests in that hour

### Requirement: Printing through the kit
`Kit.print(zpl, opts)` SHALL refresh the printer state first (unless `opts.fresh`), then `POST /pstprnt` to its own
origin with the print settings ahead of the body. The limit SHALL be `KIT_PRINT_MS` (120 s) plus `KIT_PRINT_KB_MS`
(1500 ms) per KB of body, at most `KIT_PRINT_MAX_MS` (600 s). On a 2xx reply it SHALL report the page as used
(`POST /api/labels`). Printing MUST work when the store is not ready.

**Source**: `firmware/main/pages/kit.js` `Kit.print()`, `printLimitMs()`, `KIT_PRINT_MS`, `KIT_PRINT_KB_MS`, `KIT_PRINT_MAX_MS`; `tools/test_kit.mjs`

#### Scenario: Printer busy
- **WHEN** the bridge replies 503
- **THEN** the page SHALL show the bridge's sentence and SHALL NOT report itself used

### Requirement: Print result kinds
`Kit.print` SHALL resolve `{ ok, status, text, kind }` with `kind` one of `sent` (2xx), `refused` (the bridge
answered with an error status), `blocked` (not sent), `timeout` (no answer in time: the job may still be printing) or
`unreachable` (no connection). Status 0 means nothing was sent or no answer came.

**Source**: `firmware/main/pages/kit.js` `Kit.print()`, `netText()`; `tools/test_kit.mjs`

#### Scenario: Slow job
- **WHEN** the bridge does not answer within the limit
- **THEN** the kind SHALL be `timeout` and the text SHALL say the job may still be printing

### Requirement: Print blocked on a fresh printer state
`Kit.print` SHALL NOT send, and SHALL return kind `blocked`, when the printer state is no older than
`KIT_STATUS_FRESH_MS` (5000 ms) and shows head open, labels out or paused. An older or unread state, or a printer
not detected, SHALL NOT block. `opts.force` SHALL send anyway.

**Source**: `firmware/main/pages/kit.js` `printBlock()`, `KIT_STATUS_FRESH_MS`, `Kit.print()`; `tools/test_kit.mjs`

#### Scenario: Head open
- **GIVEN** a printer state aged 1 s with the head open
- **WHEN** a page prints
- **THEN** nothing SHALL be sent and the text SHALL say the head is open

#### Scenario: Stale state
- **GIVEN** a printer state aged 10 s with the head open
- **WHEN** a page prints
- **THEN** the job SHALL be sent

### Requirement: Store not ready notice
When the store is not ready, the kit SHALL show one notice that saving is off, with the reason: the bridge needs
its one-off USB flash (store absent), or label storage is damaged and can be erased on the Bridge page (mount
failed). A page's save SHALL then keep the work only in the page and say so, and pages SHALL NOT fall back to the
browser's own storage.

**Source**: `firmware/main/pages/kit.js` `storeNotice()`; `firmware/main/pages/designer.html` `saveDesign()`; `firmware/main/pages/cable.html` `canSave()`

#### Scenario: Updated over the air only
- **WHEN** a label page opens on a bridge with no `storage` partition
- **THEN** it SHALL show the USB flash notice and still print

### Requirement: Stock presets
A stock preset SHALL hold a name, the printable width and length in mm, the pitch (gap to gap) in mm, the offset of
the printable area, and print settings. Presets live in one stored array, `stocks/all`. The kit SHALL name as loaded
the preset whose pitch (or length, when no pitch is set) is within `STOCK_MATCH_MM` (2 mm) of the reported label
length, nearest first, or none.

**Source**: `firmware/main/pages/kit.js` `Kit.stocks`, `Kit.loadedStock()`, `matchStock()`, `STOCK_MATCH_MM`, `STOCK_COLL`, `STOCK_ITEM`; `tools/test_kit.mjs`

#### Scenario: No preset matches
- **WHEN** the printer reports 40 mm and the presets are 20 mm and 60.6 mm
- **THEN** no preset SHALL be named as loaded

### Requirement: Stock presets are rebuilt from known keys
The kit SHALL rebuild each stored preset from known keys into a new object (`cleanStock()`): a size is a positive
number up to `STOCK_MM_MAX` (1500 mm) else null, the offset is from `STOCK_OFFSET_MIN_MM` (-2) to
`STOCK_OFFSET_MAX_MM` (20) else 0, a setting outside its range is null. A preset without an id the store accepts, or
with a reserved key as id, SHALL be dropped, as SHALL a repeated id.

**Source**: `firmware/main/pages/kit.js` `cleanStock()`, `STOCK_NAME_MAX`, `RESERVED_KEYS`; `tools/test_kit.mjs`

#### Scenario: Hostile preset
- **WHEN** a stored entry has id `__proto__` or a width of 1e9
- **THEN** the id SHALL be refused, or the width SHALL read as null

### Requirement: Stock presets are written read-modify-write
A save or delete SHALL read the stored array, change the one entry, and write the array back with every other entry
as stored. An entry the kit cannot use (unreadable, or from a newer page) SHALL be kept, SHALL be listed by
`Kit.stocks.entries()` with a null preset, and SHALL go only by `Kit.stocks.removeAt()` with its signature. A new
preset without an id SHALL get one made from its name that the store accepts and no preset holds.

**Source**: `firmware/main/pages/kit.js` `Kit.stocks`, `readRaw()`, `putStocks()`, `makeStockId()`; `tools/test_kit.mjs`

#### Scenario: Unreadable entry kept
- **GIVEN** the stored array holds one preset the kit cannot use
- **WHEN** another preset is saved
- **THEN** the written array SHALL still hold the unusable entry as it was

### Requirement: Print settings sent with the job
A preset's print settings are darkness (`DARKNESS_MIN` 0 to `DARKNESS_MAX` 30), print speed (`SPEED_MIN` 2 to
`SPEED_MAX` 14 as stored), print method (direct thermal or thermal transfer) and media tracking (gap or notch,
mark, continuous); each may be unset. The kit SHALL put the set ones at the head of every job for that stock and
send nothing for an unset one. It MUST NOT send `^JUS`. A page MAY pass overriding darkness and speed for one design.

**Source**: `firmware/main/pages/kit.js` `Kit.settingsZpl()`, `planSettings()`; `tools/test_kit.mjs`; Zebra ZPL II Programming Guide (`~SD`, `^MT`, `^MN`, `^PR`)

#### Scenario: Order and form of the commands
- **WHEN** every setting is set: darkness 9, direct thermal, mark tracking, speed 4
- **THEN** the job SHALL start with `~SD09^XA^MTD^MNM^PR4^XZ`

#### Scenario: Darkness and method set
- **WHEN** a preset has darkness 18 and thermal transfer, with speed and tracking unset
- **THEN** the job SHALL start with `~SD18^XA^MTT^XZ`

#### Scenario: Nothing set
- **WHEN** every setting is unset
- **THEN** the kit SHALL add nothing to the job

### Requirement: Speed held to the printer's range at print
A print SHALL leave `^PR` out when the speed is outside the range of the printer as last read: `SPEED_MIN` to
`PRINT_SPEED_MAX` (6), or to `PRINT_SPEED_MAX_12DPMM` (4) at 12 dots/mm, and 6 when the printer has not been read.
The printer's own speed then stands, and the result SHALL say so. Stored presets keep their own range.

**Source**: `firmware/main/pages/kit.js` `settingsPlan()`, `printSpeedMax()`, `PRINT_SPEED_MAX`, `PRINT_SPEED_MAX_12DPMM`; `tools/test_kit.mjs`; web-ui, Printer setting ranges

#### Scenario: Fast preset on a 300 dpi printer
- **GIVEN** a preset with speed 8 and a printer reporting 12 dots/mm
- **WHEN** a page prints
- **THEN** the job head SHALL hold no `^PR` and the plan SHALL carry a sentence naming speed 8

### Requirement: Media tracking in the label body
`Kit.bodyTracking(stock)` SHALL return `^MNY` when no stock preset is loaded and nothing when one is, so that a
body's tracking never undoes a preset's own tracking (`^MNM`, `^MNN`) or the printer's setting for an unset one.

**Source**: `firmware/main/pages/kit.js` `bodyTracking()`; `tools/test_kit.mjs`

#### Scenario: Preset loaded
- **GIVEN** a loaded preset with continuous tracking
- **WHEN** a page builds a label body
- **THEN** the body SHALL hold no `^MN` command

### Requirement: Label length for continuous stock
`Kit.bodyLength(stock, dots)` SHALL return `^LL<dots>` when the loaded preset's tracking is continuous (`N`) and
`dots` is 1 to `LABEL_LENGTH_MAX` (32000), else nothing. Both pages SHALL put it in every label body, after `^LH`,
with the label's full length in dots, because on continuous media the printer cannot find the end of a label.

**Source**: `firmware/main/pages/kit.js` `bodyLength()`, `LABEL_LENGTH_MAX`; `firmware/main/pages/cable.html` `labelZpl()`; `firmware/main/pages/designer.html` `labelBody()`; `tools/test_kit.mjs`

#### Scenario: Continuous preset
- **GIVEN** a loaded preset with tracking `N` and a design 300 dots long
- **WHEN** a page builds a label body
- **THEN** the body SHALL hold `^LL300`

#### Scenario: Gap stock
- **WHEN** the loaded preset's tracking is `Y`, `M` or unset, or no preset is loaded
- **THEN** the body SHALL hold no `^LL`

### Requirement: Compressed bitmaps
Both pages SHALL send a label's bitmap as `^GFA` data in ZPL's ASCII compression, from `Kit.gfa()`: repeat counts
G..Y (1 to 19) and g..z (20 to 400 in steps of 20), added together, before a hex digit; "," for zeros to the end of a
row; ":" for a row the same as the one before. The byte counts of `^GFA` SHALL stay those of the bitmap.

**Source**: `firmware/main/pages/kit.js` `gfa()`, `compressRow()`, `repeatCode()`; `tools/test_kit.mjs`; Zebra ZPL II Programming Guide (`^GF`, data compression)

#### Scenario: Zeros to the end of a row
- **WHEN** a row is `FFFF00`
- **THEN** it SHALL be encoded as `JF,` (four F, then the comma)

#### Scenario: A run of 50
- **WHEN** a row is 50 hex digits `A`
- **THEN** it SHALL be encoded as `hPA` (40 and 10)

### Requirement: Store requests from the kit
`Kit.store` SHALL turn a request that fails to connect or runs out of time into the kit's sentence ("The bridge could
not be reached." or "The bridge did not answer in time."), for `get`, `put`, `del` and `list`, and SHALL pass on the
bridge's own sentence for a refusal. A write's limit SHALL be `KIT_STORE_MS` (8000 ms) plus `KIT_STORE_KB_MS`
(100 ms) per KB of body, at most `KIT_STORE_MAX_MS` (65000 ms), past the bridge's `STORE_PUT_MAX_MS`.

**Source**: `firmware/main/pages/kit.js` `Kit.store`, `netText()`, `storeLimitMs()`, `KIT_STORE_MS`, `KIT_STORE_KB_MS`, `KIT_STORE_MAX_MS`; `tools/test_kit.mjs`

#### Scenario: Save while the bridge is busy
- **WHEN** a store write gets no answer within its limit
- **THEN** it SHALL reject with "The bridge did not answer in time."

#### Scenario: Largest item
- **WHEN** a page writes a 256 KB item
- **THEN** the limit SHALL be 33600 ms

### Requirement: Stock changed notice
When a fresh reading names a different loaded stock from the one the page is working with, and the bridge's `home`
(the page `/` would open) is not this page, the kit SHALL show a notice naming the reported length, with a link to
`/`. It MUST NOT navigate by itself.

**Source**: `firmware/main/pages/kit.js` `stockNotice()`, `stockChanged()`; `tools/test_kit.mjs`

#### Scenario: Roll swapped under an open page
- **GIVEN** the cable page is open on 20 mm stock
- **WHEN** the window regains focus and the printer now reports 60.6 mm
- **THEN** the page SHALL show the notice and keep its rows
