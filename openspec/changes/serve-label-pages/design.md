# Design: label pages served by the bridge

Status: built, 2 December 2026, and still open: the change is archived after the bridge has had its one-off USB flash
and the store has been tested on real hardware. Lines marked "(call)" are choices made while writing this up, not
things the owner asked for; they are open to correction. Where this document and the code disagree, the code wins.

## Intent

Opening the bridge's address should put the user in front of the right label page for the roll that is in the
printer, on any device, with their designs there. The label pages are the product; Status, Printer and Bridge are
the back room.

## Goals

- `http://zebserial.local/` on a configured bridge opens a label page, not Status.
- The page chosen follows the label stock in the printer: the page last printed from on that stock, else the
  Designer.
- Specialty pages are first-class and cheap to add. Cable flags is the first; more will follow, slowly.
- Designs, stocks and settings are the same on every device, because they live on the bridge.
- Existing Wi-Fi and bridge settings survive the change of flash layout.
- Pages update with the firmware over the air.

## Non-goals

- Uploading or editing pages on the bridge without a firmware build.
- User accounts, or protecting designs from other people on the network. Port 9100 and `/pstprnt` are already open
  to the network.
- Merging the contents of a design edited on two devices at once. The Designer asks before it saves over a change
  made elsewhere, and a later save wins. The index of designs is merged by id, so two devices do not lose each
  other's entries.
- Bulk backup and restore of the store. The Designer's existing "download design" and "open design file" stay and
  are the way to keep a copy.
- Label pages for EPL, CPCL or line-print printers. The pages produce ZPL only, as the bridge does.
- Moving the Status, Printer and Bridge pages out of `web.c`.

## Anti-goals

- A bridge that will not boot, or loses its Wi-Fi network or settings, after the update or the USB flash.
- A label page that cannot print because storage is missing, full or corrupt. Printing never depends on the store.
- A label page that keeps the printer awake by polling it, or that holds the single HTTP server task for long.
- A specialty page bent to fit the Designer's structure. Each page stays its own page.
- Anything belonging to a particular business (the JazzJuno price tag and logo) in the repository or the firmware.

## Constraints

- 4 MB flash. The app image was 1,088,160 bytes before this change and is 0x12d750 (1,230,672) bytes as built, 28 % of
  the 0x1A0000 slot free. The pages add 93 KB gzipped: `designer.html` 67.7 KB, `cable.html` 15.9 KB, `kit.js`
  9.8 KB (Fabric.js, 87 KB gzipped, was dropped: see the Designer section).
- The partition table changes only over USB. NVS must stay at 0x9000, size 0x6000.
- One HTTP server task runs every handler; eight open sockets; 30 of 32 handlers; 8192-byte handler stack; no large buffers on the
  stack. A handler must not wait on the printer except where one already does.
- The printer's configuration (`^HH`) is cached for `CFG_MAX_AGE_MS`; reading it wakes the printer and takes the
  link.
- House rules: warnings are errors; every requirement cites a source; numbers come from named defines; host test
  expectations do not come from this code's own output.

## Approaches

**A. Separate pages with a small shared kit (chosen).** Each label page is its own HTML file in the repository,
gzipped into the firmware at build time and listed in one table. A shared script served by the bridge gives every
page the navigation, the loaded stock, the store and printing. Adding a page is one file and one table line. Cost:
the two existing pages each have their storage and printer code replaced with the kit.

**B. One app, with cable flags as a mode of the Designer.** One renderer and one look. Cost: a large rewrite of two
working pages, and every later specialty has to fit the Designer's structure, which the cable page's wrap-zone
geometry does not.

**C. Pages kept in the storage partition.** Pages could change without a firmware build. Cost: a second upload
path, pages and firmware that can drift apart, and a wiped partition takes the user interface with it.

The owner chose A: the cable page is valuable because it is specific, the same will be true of later specialty
pages, changes will be rare, and OTA already delivers them.

## Decisions made with the owner

- A configured bridge shows a label page at `/`. The setup access point is unchanged.
- "Last used" is per label stock: when the labels in the printer change, go to the page last used with that stock,
  and to the general Designer when there is none.
- There is a list of specialty pages beside the Designer.
- Everything is stored on the bridge, and the flash is repartitioned to make room. Current settings are kept.
- The Designer ships with a generic starter design.
- Pages are delivered by OTA with the firmware.

## The design

### 1. Flash layout

| Name | Offset | Size | Change |
|---|---|---|---|
| nvs | 0x9000 | 0x6000 | none |
| otadata | 0xF000 | 0x2000 | none |
| phy_init | 0x11000 | 0x1000 | none |
| ota_0 | 0x20000 | 0x1A0000 (1,703,936 bytes) | smaller |
| ota_1 | 0x1C0000 | 0x1A0000 | moved, smaller |
| storage | 0x360000 | 0xA0000 (655,360 bytes) | new, data, ends at 0x400000 |

The build already fails when the image does not fit the smallest app slot, so no image too big for the new layout
can be released. Every place that names 0x1E0000 or 1,966,080 changes with the table: `ota-updates` spec,
`openspec/config.yaml`, `AGENTS.md`, the size report in `ci.yml`.

Taking the layout: `idf.py flash` over USB writes the bootloader, the table, `otadata` and the app in `ota_0`. It
does not touch NVS. The README gets a short section for this, with the warning not to use `erase-flash`.

A bridge still on the old table can take this firmware by OTA (the old slots are larger). It then has no `storage`
partition. That state is supported: see section 3.

### 2. The store

- Filesystem: LittleFS on `storage`, through the `joltwallet/littlefs` managed component (call). It survives power
  loss mid-write and has real file names. The first task of the plan confirms it builds without warnings on ESP-IDF
  6.1. If it does not, the fallback is ESP-IDF's FAT with wear levelling, behind the same module interface.
- Mounting. After the USB flash the partition holds old app bytes, and a filesystem cannot tell that from a
  corrupt store. So an NVS flag records that the store has been formatted. (call)
  - Always try a plain mount first. If it succeeds the store is used as it is and the flag is set, whatever the flag
    said. So erasing NVS (which `settings_init()` does by itself when NVS has no free pages) never costs the designs.
  - Mount failed and the flag is known to be absent: format, mount, set the flag. This is the first boot on the new
    layout.
  - Mount failed and the flag cannot be read: leave the store unavailable. An NVS read error must not cause a format.
  - Flag present and the mount fails: leave the store unavailable and log it. Nothing is formatted, so a damaged
    store is never wiped silently. The Bridge page then offers "Erase label storage" (`POST /store_erase`, guarded
    like the other forms), which formats and mounts.
  - A mount failure is never a reason to restart.
- A new module (`store.c`) owns it. Items are opaque bytes, addressed by collection and id.
  - collection: 1 to `STORE_NAME_MAX` (16) characters of `a-z 0-9 -`
  - id: 1 to `STORE_ID_MAX` (32) characters of `A-Z a-z 0-9 _ -`
  - item size: at most `STORE_ITEM_MAX` (256 KB) (call; a design with a full-label image is the large case); an
    upload not finished within `STORE_PUT_MAX_MS` (60 s) is abandoned
  - Name checking is a pure function with host tests.
- API, all under one wildcard route per method:
  - `GET /api/store/<collection>`: JSON list of `{id, size}`, plus `free` and `total` bytes.
  - `GET /api/store/<collection>/<id>`: the item, `no-store`; 404 when absent.
  - `PUT /api/store/<collection>/<id>`: the body becomes the item. Written to a temporary file in chunks and
    renamed into place, so a failed upload leaves the old item. 413 over the size limit, 507 when it does not fit.
  - `DELETE /api/store/<collection>/<id>`.
- Guards: reads pass the Host guard; `PUT` and `DELETE` pass the Host guard and the same-origin guard, as the
  existing forms do. On the setup access point every store route redirects to the setup page like other routes.
- Collections in use at the start: `designs`, `stocks`, and `page-<name>` for a page's own settings and rows. The
  server does not interpret them.
- The Designer's list gets names and last-used times from an `index` item in `designs`, kept by the page (label-designer-page,
  Designs on the bridge). The id `index` is reserved.

### 3. When there is no store

No `storage` partition (old table), or a failed mount (section 2):

- `GET /api/labels` reports `"store": "absent"` (no partition) or `"failed"` (mount failed), and `"ready"` otherwise.
- Store routes reply 503 with a plain sentence.
- Label pages open and print as normal. Saving is switched off, with one notice that says the bridge needs its
  one-off USB flash and links to the README section. (call: no fallback to the browser's own storage, to avoid two
  places where designs might be.)
- `/` goes to the Designer.

### 4. Pages in the firmware

- Sources in `firmware/main/pages/`: `designer.html`, `cable.html`, `kit.js`. Fabric.js is not shipped: the stand-alone
  page used it only for selecting, dragging and resizing whole-dot, unrotated boxes, which the Designer now does
  with about 300 lines of its own Pointer Events code (assessed 2 December 2026: 313 KB, 87.5 KB gzipped).
- The build gzips each file and embeds it (`EMBED_FILES`). Gzipping is a build step in CMake using Python, which
  ESP-IDF already requires.
- One wildcard handler, `GET /labels/*`, serves them from a table: name, embedded data, content type. Replies carry
  `Content-Encoding: gzip`. HTML is sent `no-cache`. Each page loads `kit.js?v=@KIT_V@`, where the build replaces `@KIT_V@` by the
  first 8 hex characters of the SHA-256 of `kit.js` (the build fails when a page lacks the token), and the script is
  sent with a long `max-age`, `immutable`. A page whose file is not embedded is not listed, recorded or chosen
  (`label_page_served()`).
- The page table (`label_pages.c`) is the single list of label pages: `{slug, title, general}`. `general` is true
  for the Designer only. `GET /api/labels` returns it, and the kit builds the Labels menu from it. Adding a page is a
  file in `pages/`, a line in `CMakeLists.txt` and a line in this table.
- The server's connection limit goes from 4 to 8 and `CONFIG_LWIP_MAX_SOCKETS` from 16 to 20. One browser loading
  the Designer uses four or more connections, so four let a second person in only by evicting the first. Measured
  on the bench bridge on 2 December 2026 (firmware 76249bd, the Status page's Memory row): 232 KB free when idle,
  194 KB at the lowest with four clients loading pages at once, largest free block 216 KB. Four busy connections
  cost about 38 KB, so eight leave well over 100 KB. The single server task stays: requests still run one at a
  time, and a print job still holds up other pages until it has drained. A print queue is not part of this change.
  TCP keep-alive is switched on (30 s idle, then 3 probes 5 s apart), so a client that left the network without
  closing frees its connection in about 45 s; the server has no idle timeout of its own.
- `web_start()` sets `uri_match_fn` to the wildcard matcher and raises `max_uri_handlers` from 24 to 32 (the `uris[]` table
  holds 30). Handlers
  go from 22 to 30: `/status`, `/labels/*`, three for `/api/store/*`, `GET` and `POST` on `/api/labels`, and
  `/store_erase`.
- `tools/check_page_js.py` checks the scripts in `firmware/main/pages/*.html` and `kit.js` in place of
  `tools/cable-labels.html`.

### 5. The kit (`kit.js`)

One script every label page includes. It gives the page:

- **Navigation:** a bar with the Labels menu (from the page table) and links to Status, Printer and Bridge. Label
  pages keep their own look; the kit only adds the bar.
- **Printer facts:** from `GET /api/labels`: resolution as true dots per mm (the `web-ui` "True dots per
  millimetre" rule), print width, label length, media type, the age of the reading, and whether the store works.
  Section 6 says how the reading is kept fresh.
- **Printer state:** head open, media out and paused, from the existing `GET /api/status`, for the check before
  printing. No new status fields are added to `/api/labels`.
- **When it asks:** on page load, when the window regains focus, before a print, and from a "check again" control.
  There is no timer, so a label page left open in a tab does not keep a printer with a sleep timeout awake. The
  Designer's 30-second refresh goes. (call)
- **Store:** get, put, list and delete over the store API.
- **Print:** `POST /pstprnt`, same origin, so the page learns the real outcome, as a `kind`: `sent`, `refused`,
  `blocked`, `timeout` or `unreachable`. The time limit grows with the job (`KIT_PRINT_MS`, `KIT_PRINT_KB_MS`, at most
  `KIT_PRINT_MAX_MS`). A fresh printer state (no older than `KIT_STATUS_FRESH_MS`) showing head open, labels out or
  paused blocks the print unless the caller passes `force`; a caller that has just refreshed passes `fresh`. On
  success the kit reports the page as used (section 6).
- **Stock changed notice:** if the label length the printer reports stops matching the stock the page is working
  with, the kit shows a notice with a link to the page that `/` would now choose. It does not navigate by itself,
  so work in progress is not lost. (call)

### 6. Choosing the page for `/`, and the last-used memory

- The printer measures label length at calibration and reports it in `^HH`. That length, in mm at the true pitch,
  is what identifies a stock. Width is a setting, not a measurement, so two stocks of the same length and different
  widths cannot be told apart; the later one used wins. This limit is stated in the spec.
- **Keeping the reading fresh.** As built, `^HH` is read only when a web handler asks
  (`printer_link_refresh_config()`), never at boot or after a roll change, and the cached reading never expires. So
  the printer link task gains these reads, none of them in an HTTP handler (call):
  - once after the printer is detected;
  - after a head-closed transition seen in `~HS`, and when the printer answers `~HS` again after silence (a Zebra with
    its head open does not answer), each delayed by `CFG_SETTLE_MS` so a calibration on head close has finished;
  - after a postponed setup of the printer completes;
  - `CFG_SETTLE_MS` after the bridge sends the printer a command (`printer_link_send_zpl()`), such as a calibration
    or a settings change from the Printer page;
  - when `GET /api/labels` finds the reading absent or older than `CFG_MAX_AGE_MS`: the handler returns what it has
    at once and asks the link task for a background read; the kit asks again after a short wait. Opening a label
    page therefore wakes a sleeping printer once, which is acceptable because the user is about to print.
  This changes `printer_link.c` and the `printer-link` spec.
- `GET /` trusts any reading taken since boot. If it is stale and the roll has changed, the first page may be the
  wrong one; the kit's fresh read then shows the stock changed notice (section 5).
- A small table in NVS (`label_last.c`): up to `LAST_MAX` (16) entries of `{length in 0.1 mm, page slug}`, most
  recent first. Matching is a pure function with host tests: an entry matches when its length is within
  `STOCK_MATCH_DMM` (20, that is 2 mm, the Designer's existing tolerance) of the reported one, nearest first.
- `POST /api/labels` with `used=<slug>` records the page against the current cached label length. The kit sends it
  after a successful print, since a print is the evidence that the page suits the roll. (call) An unknown slug is
  refused. With no cached reading nothing is recorded.
- `GET /` on the station network, after the Host guard, replies `302` (`no-store`) to:
  1. the page of the matching entry, if a cached reading exists and an entry matches;
  2. else the Designer.
  It uses the cached reading only and never waits for the printer, so it cannot stall the server. (call: with no
  reading at all it goes to the Designer, not to the overall last page, because "general" is the safe guess.)
- Inside the Designer, the design opened is the most recently used design whose stock matches the reported length,
  else the starter. That is the Designer's own logic over the `designs` collection.
- The old Status page is served at `/status`, unchanged apart from its address and the navigation. Links and
  redirects that pointed at `/` for Status (`fail()` back links, `redirect_to(req, "/")`) are re-pointed. The
  Status, Printer and Bridge navigation gains a Labels link to `/`.

### 7. Cable flags page

Moves to `firmware/main/pages/cable.html` with its layout logic unchanged. Differences:

- No bridge address field, reachability probe or Mac Local Network text; printing goes through the kit.
- Resolution comes from the printer through the kit; the fixed 300 dpi requirement goes. With no reading it keeps
  300 dpi and says so.
- Settings and rows are saved in `page-cable` on the bridge.
- `tools/cable-labels.html` is deleted.

### 8. Designer page

`firmware/main/pages/designer.html`, from the owner's `label-printer_3.html`. Differences:

- No drawing library: the editor's selection, marquee, handles, drag and resize are the page's own code.
- Designs and stock presets in the store, not `localStorage`. The cap of 12 remembered designs goes; space is the
  limit, and the page shows free space.
- Live status and the loaded stock from the bridge through the kit, replacing the ZBICORS status program, the
  printer address, the status port and the manual "stock loaded" and "printer resolution" choices where the bridge
  can supply them.
- Dots stay the unit of a design, and a design file from the stand-alone page prints dot for dot as it did. Its
  label size in dots is fixed on import with the old nominal rule (8 or 12 per mm), so nothing shifts. The true
  pitch from the kit is used for showing millimetres, for matching stocks and for sizing new designs and presets.
  (call)
- The Designer supports 203 and 300 dpi printers, as now. On any other resolution it opens, says the resolution is
  not supported and does not print. (call)
- The built-in `NotStickyPriceLabel` design, the `LOGO_SRC` image and the "Price tag with tail" seed stock are
  removed. The starter is one text element on the stock the printer reports, or on 50 x 25 mm (at 300 dpi when the
  printer reports 12 dots/mm and no label size, else 203 dpi). There are no seed stocks; when the printer reports a
  length no preset matches, the page offers to create a preset from the reported length and, if reported, width.
- The page is made light for a small server (added 2 December 2026 at the owner's request):
  - Saving is deliberate (Save, leaving the editor, before a print), with an "unsaved" mark between, so dragging
    an element does not write flash or queue requests. A failed save keeps the work and can be retried.
  - Opening the Designer costs nine requests with a store that is ready and a design saved, at most three at once:
    the page, the kit, `/api/labels` with `/api/status`, `stocks/all`, then `page-designer/settings`,
    `page-designer/rows` and `designs/index` together, then one design. With no index it adds the listing and a read
    of each design not in it.
  - Imported images are scaled down before they are stored, to no more than 8 pixels per printer dot each way
    (`IMG_SS`).
  - Fabric.js (two thirds of the page) is gone. It was assessed at the start of stage 3 and replaced by the page's own
    pointer handling, which the page's tests cover (`tools/test_designer.mjs`). The editor may feel different in
    overlap picking, touch marquee, proportional corner drag and 24 px touch handles; the owner's original file stays
    for comparison. (call)
- "Download design" and "open design file" stay, as the way to keep a copy, move a design between bridges and
  bring the owner's price tag across. A design file is complete in itself: elements, embedded images, the
  resolution it was drawn at, its label size in dots and its print settings (section 9).
- Every design records the resolution it was drawn at, 203 or 300 dpi, as the stand-alone page already does. The
  design list shows it. Printing a design on a printer of the other resolution is refused with a sentence that
  names both. Converting a design between resolutions is not part of this change. (call)

### 9. Print settings

A label prints well only with the settings that suit its material, so they are stored and sent with the job
instead of being left to whatever the printer was last set to.

- The settings: darkness, print speed, print method (direct thermal or thermal transfer) and media tracking (gap
  or notch, mark, continuous). Each can be left at "printer's setting", which sends nothing. (call on the list)
- They belong to the stock preset, because they describe the roll. A design may override darkness and speed, for
  artwork that needs it. (call)
- Stock presets are a kit concern, not the Designer's alone: the cable page uses the preset that matches the
  loaded roll, so its labels get the same settings. Managing presets (create, edit, delete) is done in the
  Designer.
- The kit puts the settings at the head of each job as ZPL. They are not saved in the printer (no `^JUS`), so they
  last until the printer is switched off or another job changes them, and the Printer page reads back whatever the
  last job set. Value ranges follow the `web-ui` "Printer setting ranges" requirement.
- Position on the label (the preset's offset and the existing nudge) is handled as the stand-alone Designer does
  now.
- A stored preset may hold speed 2 to 14 (`SPEED_MAX` in the kit), darkness 0 to 30. At print the kit leaves `^PR` out
  when the speed is outside the range of the printer as last read (`PRINT_SPEED_MAX` 6, `PRINT_SPEED_MAX_12DPMM` 4),
  and the page says so. The Designer's editor holds a preset to that printer range.
- Media tracking is one decision, made by `bodyTracking()`: a label body carries `^MNY` only when no stock preset is
  loaded, as the stand-alone pages did. With a preset loaded the body carries none, so it cannot undo the preset's
  `^MNM` or `^MNN`, and an unset tracking leaves the printer's own setting in force.
- Presets are kept as one array, `stocks/all`, rebuilt from known keys on every read (`cleanStock()`) and written
  read-modify-write; an entry the kit cannot use is kept and listed so that it can be deleted.

### 10. Order of work

Three stages, each leaving a working bridge that can be released:

1. Flash layout, the store and its API, host tests, documents for the USB flash.
2. Page serving, the kit, the page table, `/` and `/status`, the last-used memory, the cable page moved across.
3. The Designer.

## Left to the builder

- Module boundaries and names beyond those given, and the JSON field names of `/api/labels`.
- The kit's interface to pages, and the look of its navigation bar and notices.
- How the Designer's design list is indexed.
- The CMake step that gzips the pages.
- The exact starter design.

## Quality gates

- OpenSpec: `validate --all --strict`.
- Host tests: new checks for store name validation and last-used matching; expectations come from the rules stated
  here (character sets, lengths, the 2 mm tolerance), not from running the code.
- Firmware: `idf.py build` with no warnings, and the image within 0x1A0000.
- Page JavaScript: `tools/check_page_js.py` over the new page files, and the node tests `node --test tools/test_kit.mjs`
  and `node --test tools/test_designer.mjs`.
- On the bench bridge, with the running version matched to the commit:
  - USB flash of the new layout keeps the Wi-Fi network and bridge settings.
  - A later OTA update keeps the stored designs.
  - `/` follows a change of roll after calibration: cable stock to Cable flags, an unseen stock to the Designer.
  - Old-table bridge with this firmware: pages print, saving is off with the notice.
  - Both pages print correctly placed labels on the GX430t, checked against a label printed by the current
    stand-alone pages.

## Known deviations (to carry into the specs at archive)

OpenSpec does not carry a Notes section of a delta into the main spec, so the gaps are listed here. Each is added as
a bullet under Notes, Known deviations in the owning spec when the change is archived.

- label-designer-page, Designs on the bridge: the times that decide whether a design was changed elsewhere (`saved`,
  `lastUsed`) and that order the list are each device's own clock (`firmware/main/pages/designer.html:1822`,
  `:1842`, `:2093`), and `editConflict()` (`:997`) compares them across devices. A device with a clock that is wrong
  can miss a conflict or raise a false one.
- label-designer-page, Print rows kept between visits: on `pagehide` the page sends its merged copy of
  `page-designer/rows` in one keepalive PUT without reading it first (`designer.html:2150-2155`), so a change made on
  another device in the same seconds is overwritten. A body over `Kit.KEEPALIVE_MAX` (64 KB) is not sent at all.
- label-pages, Stock presets are written read-modify-write: two devices saving presets at once is last write wins,
  because the read and the PUT are two requests (`firmware/main/pages/kit.js:563` `readRaw()`, `:572` `putStocks()`).
- cable-label-page, Default label and layout settings: the page reads `page-cable/settings` and `rows` once
  (`firmware/main/pages/cable.html:575` `loadStored()`) and then writes whole items (`:531` `saveNow()`), with no
  read-merge-write. A tab left open on one device overwrites the rows and settings saved from another at its next
  change.
- label-pages, media tracking in the label body: with a Continuous preset both pages send `^LL` from the page's or
  design's own length (`firmware/main/pages/cable.html:799`, `designer.html:2320`), not the preset's. A label
  shorter than the preset by more than `STOCK_MATCH_MM` may leave the printer reporting a length that no longer
  matches the preset, and the next job then carries `^MNY`. Not yet tried on continuous stock.
- label-store, Bounded uploads: a refused or timed-out PUT can close up to one receive timeout (5 s) after
  `STORE_PUT_MAX_MS` (`firmware/main/web.c` `store_put()`), and `KIT_STORE_KB_MS` in `kit.js` is not yet timed
  against the real store.
