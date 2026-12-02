# Label pages served by the bridge: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The bridge serves its label pages, opens the one that suits the loaded roll at `/`, and keeps designs,
stocks and settings in a new storage partition.

**Architecture:** Label pages are separate HTML files gzipped into the firmware and served under `/labels/`, with a
shared script (the kit) for navigation, printer facts, the store and printing. A LittleFS partition behind a small
HTTP store API holds everything the pages save. The bridge records which page was printed from on each label
length, and `/` redirects by the cached `^HH` reading.

**Tech stack:** ESP-IDF 6.1 (esp32c6), `esp_http_server`, `joltwallet/littlefs`, NVS; plain HTML and JavaScript
(no drawing library: the Designer's own pointer handling); host tests in C under ASan and UBSan; `node --check` and `node --test` for page scripts.

**Spec:** `design.md` and `proposal.md` in this folder, and the deltas under `specs/`. Read `design.md` first. The
deltas are the acceptance criteria: each task names the requirements it must satisfy. `AGENTS.md` and
`openspec/config.yaml` hold the house rules.

## Global constraints

- NVS stays at 0x9000, size 0x6000. Nothing in this change erases or reformats it.
- App slots are 0x1A0000 bytes; `storage` is at 0x360000, 0xA0000 bytes.
- Warnings are errors. The build log must hold no `warning:` line.
- No handler waits on the printer except those that already do. No large buffers on the 8192-byte handler stack;
  stream in chunks of at most `STORE_CHUNK` (1024) bytes from a heap buffer.
- Printing never depends on the store.
- No timers in label pages.
- Nothing belonging to a particular business in the repository: no JazzJuno design, logo or "Price tag with tail"
  preset.
- Numbers come from named defines, cited in the spec's Source lines. Names used in the deltas' Source lines are the
  names to use in the code.
- Host test expected values come from the rules in the specs or from Zebra's manuals, never from running the code.
- House style: plain English, British/Australian spelling, metric, no exclamation marks, in code comments, page
  text and commit messages. Commit messages are one plain sentence naming the area, with no type prefix and no
  attribution or session lines.
- Commit with explicit pathspecs (`git commit -m "..." -- <paths>`). Never commit `firmware/build/`,
  `firmware/sdkconfig` or `firmware/managed_components/`.
- Before any bench test, delete `firmware/build/zebserial.bin`, build, and match the version on the bridge's Status
  page to the commit built.
- The bench steps need the bridge on USB and the GX430t. They are for a session with the hardware; a worker without
  it stops at that step and reports.

## Review focus

Each line is pinned by a test or bench step in the task named.

1. **Store names used as paths.** `..`, `/`, `%2e%2e`, an empty id, a 33-character id and a name with a dot must
   all be refused before the filesystem is touched. Task 1.3.
2. **An upload that fails part way, or does not fit.** The earlier item must survive, and no temporary file may be
   listed or left after a restart. Tasks 1.4 and 1.5.
3. **`/` with no printer, a non-ZPL printer or a stale reading.** It must redirect at once to the Designer or the
   remembered page, and must never hold the server task. Task 2.4.
4. **A bridge updated over the air but never reflashed.** Pages open and print, saving is off with the right
   notice, and nothing restarts. Tasks 1.4 and 2.7.
5. **A design file that is malformed or of the other resolution.** Opening it must change nothing in the store;
   printing at the wrong resolution must be refused with both figures named. Task 3.3.

---

## Stage 1: flash layout and the label store

### Task 1.1: LittleFS builds cleanly

**Files:** Modify `firmware/main/idf_component.yml`, `firmware/main/CMakeLists.txt`, `firmware/dependencies.lock`.

- [x] 1.1.1 Add `joltwallet/littlefs` (latest 1.x release that declares ESP-IDF 6 support) to the manifest and
      `littlefs` to `PRIV_REQUIRES`.
- [x] 1.1.2 `cd firmware && rm -f build/zebserial.bin && idf.py build 2>&1 | tee build.log`. Expected: builds, and
      `grep -E '(^|[^-])[Ww]arning:' build.log` prints nothing.
- [x] 1.1.3 If it cannot build without warnings, stop and report. The fallback (ESP-IDF FAT with wear levelling
      behind the same `store.h`) is the owner's decision to take, since it changes a recorded design call.
- [x] 1.1.4 Commit: "Label store: add the LittleFS component".

### Task 1.2: New partition table

**Files:** Modify `firmware/partitions.csv`, `.github/workflows/ci.yml` (App image size step), `AGENTS.md` (Safety),
`openspec/config.yaml` (Constraints, and the `CONFIG_COMPILER_OPTIMIZATION_SIZE` note).

**Satisfies:** ota-updates "Two OTA app slots with bootloader rollback"; label-store "Storage partition".

- [x] 1.2.1 `partitions.csv`: `ota_0` 0x20000 size 0x1A0000; `ota_1` 0x1C0000 size 0x1A0000; new line
      `storage, data, littlefs, 0x360000, 0xA0000`. Update the file's comment to say why the slots shrank.
- [x] 1.2.2 Replace every 0x1E0000 and 1,966,080 outside `openspec/specs/` and `openspec/changes/archive/` with
      0x1A0000 and 1,703,936. Check: `grep -rn '1E0000\|1966080\|1,966,080' . --include='*.md' --include='*.yml'
      --include='*.yaml' --include='*.csv' | grep -v 'archive\|openspec/specs\|/build/'` prints nothing.
- [x] 1.2.3 Build. Expected: the partition size check passes and reports the app against 0x1A0000.
- [x] 1.2.4 Commit: "Flash layout: 0x1A0000 app slots and a 0xA0000 storage partition for the label store".

### Task 1.3: Store names (pure, host tested)

**Files:** Create `firmware/main/store_name.h`, `firmware/main/store_name.c`. Modify
`firmware/test_host/test_main.c`, `firmware/test_host/Makefile` (SRCS and header list), `firmware/main/CMakeLists.txt`.

**Satisfies:** label-store "Item names".

**Produces:**

```c
#define STORE_NAME_MAX 16
#define STORE_ID_MAX   32
bool store_collection_ok(const char *s);   /* 1..16 of a-z 0-9 - */
bool store_id_ok(const char *s);           /* 1..32 of A-Z a-z 0-9 _ - */
/* path is what follows "/api/store/", query already removed. Fills id with "" for a collection path.
   False for anything else, including a trailing slash, a third segment and any '%'. */
bool store_split_path(const char *path, char coll[STORE_NAME_MAX + 1], char id[STORE_ID_MAX + 1]);
```

- [x] 1.3.1 Write `test_store_names()` and call it from `main()`:

```c
CHECK(store_collection_ok("designs"));
CHECK(store_collection_ok("page-cable"));
CHECK(store_collection_ok("abcdefghijklmnop"));        /* 16 */
CHECK(!store_collection_ok("abcdefghijklmnopq"));      /* 17 */
CHECK(!store_collection_ok(""));
CHECK(!store_collection_ok("Designs"));
CHECK(!store_collection_ok("a.b"));
CHECK(store_id_ok("d-notsticky_2"));
CHECK(store_id_ok("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef"));    /* 32 */
CHECK(!store_id_ok("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefg"));  /* 33 */
CHECK(!store_id_ok(""));
CHECK(!store_id_ok(".."));
CHECK(!store_id_ok("a/b"));
CHECK(!store_id_ok("a.tmp"));
char c[STORE_NAME_MAX + 1], i[STORE_ID_MAX + 1];
CHECK(store_split_path("designs", c, i) && !strcmp(c, "designs") && !strcmp(i, ""));
CHECK(store_split_path("designs/d1", c, i) && !strcmp(c, "designs") && !strcmp(i, "d1"));
CHECK(!store_split_path("", c, i));
CHECK(!store_split_path("designs/", c, i));
CHECK(!store_split_path("designs/d1/x", c, i));
CHECK(!store_split_path("designs/..", c, i));
CHECK(!store_split_path("designs/%2e%2e", c, i));
CHECK(!store_split_path("../nvs", c, i));
```

- [x] 1.3.2 `make -C firmware/test_host`. Expected: fails to compile (functions not defined).
- [x] 1.3.3 Implement the three functions.
- [x] 1.3.4 `make -C firmware/test_host`. Expected: ends "N checks, 0 failures".
- [x] 1.3.5 Commit: "Label store: item name rules, with host tests".

### Task 1.4: The store module

**Files:** Create `firmware/main/store.h`, `firmware/main/store.c`. Modify `firmware/main/main.c`,
`firmware/main/CMakeLists.txt`.

**Satisfies:** label-store "Storage partition", "First format and mount failures", the temporary file sweep of
"Safe writes and limits".

**Consumes:** `store_name.h`.

**Produces:**

```c
#define STORE_MOUNT      "/store"
#define STORE_PARTITION  "storage"
#define STORE_ITEM_MAX   (256 * 1024)
#define STORE_TMP_SUFFIX ".tmp"            /* '.' is not an id character, so it cannot collide */
#define STORE_FLAG_KEY   "store_fmt"       /* u8 in the settings NVS namespace */
typedef enum { STORE_ABSENT, STORE_FAILED, STORE_READY } store_state_t;
void store_init(void);                     /* never fails the boot; logs the outcome */
store_state_t store_state(void);
esp_err_t store_erase(void);               /* format, mount, set the flag */
bool store_usage(size_t *total, size_t *used);
/* Fills path with STORE_MOUNT/<coll>/<id>, or .../<id>.tmp when tmp. Creates the collection directory when mk. */
bool store_path(char *path, size_t len, const char *coll, const char *id, bool tmp, bool mk);
```

- [x] 1.4.1 Implement. `store_init()`: find the partition (none: `STORE_ABSENT`); read the flag; flag absent:
      format, mount, set the flag; flag set: mount with `format_if_mount_failed = false`, failure gives
      `STORE_FAILED`. After a good mount, delete every `*.tmp` in every collection directory.
- [x] 1.4.2 Call `store_init()` in `app_main()` after `settings_init()` and `remote_log_init()`, so its log lines
      reach the remote log. It must not be wrapped in `ESP_ERROR_CHECK`.
- [x] 1.4.3 Build with no warnings.
- [x] 1.4.4 Commit: "Label store: mount LittleFS on the storage partition, formatting only on first use".

### Task 1.5: Store API, erase control and server limits

**Files:** Modify `firmware/main/web.c`.

**Satisfies:** label-store "Store API", "Safe writes and limits", "Store guards", "Store unavailable", "Erase label
storage"; web-ui "HTTP server configuration" (limit 32, wildcard matcher). The route table requirement is completed
in stage 2.

**Consumes:** `store.h`, `store_name.h`; existing `on_ap()`, `to_setup_page()`, `host_allowed()`, `same_origin()`,
`cross_site()`, `fail()`, `redirect_to()`.

**Produces:** handlers `store_get`, `store_put`, `store_delete` on `/api/store/*`; `store_erase_post` on
`/store_erase`; `store_unavailable(req)`; `send_store_section(req)` on the Bridge page; `#define STORE_CHUNK 1024`.

- [x] 1.5.1 In `web_start()`: `cfg.max_uri_handlers = 32; cfg.uri_match_fn = httpd_uri_match_wildcard;
      cfg.max_open_sockets = 8; cfg.keep_alive_enable = true; cfg.keep_alive_idle = 30;
      cfg.keep_alive_interval = 5; cfg.keep_alive_count = 3;`, and `CONFIG_LWIP_MAX_SOCKETS=20` in `sdkconfig.defaults` (delete
      `firmware/sdkconfig` so the default takes effect). Build, flash by OTA to the bench bridge and confirm
      `GET /printerx` is still 404 and every existing page still loads.
- [x] 1.5.1a Bench: read `heap` from `/api/status` when idle, then run eight clients loading pages at once
      (`for i in 1 2 3 4 5 6 7 8; do (for j in 1 2 3 4 5 6; do for u in / /printer /bridge /api/printer_config; do
      curl -s -m 10 -o /dev/null $B$u; done; done) & done; wait`) and read it again. Baseline with four
      connections on 76249bd: 232 KB free, lowest 194 KB. Expected: `heap.min` stays above 100 KB. If it does not,
      set the limit to 6 and say so.
- [x] 1.5.2 `store_get`: guard order `on_ap`, `host_allowed`, store state (503), name check (400). A collection
      path lists `{"items":[{"id","size"}],"free","total"}` skipping `*.tmp`; an item path streams the file with
      `Cache-Control: no-store` and `application/octet-stream`, or 404.
- [x] 1.5.3 `store_put`: guards as above plus `same_origin`. `content_len > STORE_ITEM_MAX` gives 413 before
      reading; `content_len` greater than free space gives 507. Receive into a heap buffer of `STORE_CHUNK` bytes,
      write to the temporary path, `fclose`, then `rename` over the item. Any receive or write error removes the
      temporary file and replies 500 (507 on `ENOSPC`). Reply 204.
- [x] 1.5.4 `store_delete`: guards as PUT; 204, or 404 when absent.
- [x] 1.5.5 `store_erase_post` and `send_store_section()`: the Bridge page shows "Label storage" with the state
      ("ready, N KB free of M KB", "not present: flash the bridge once over USB", "damaged") and an "Erase label
      storage" button whose text warns that every saved design is lost.
- [x] 1.5.6 Register the four routes. `python3 tools/check_page_js.py`. Build with no warnings.
- [x] 1.5.7 Commit: "Label store: HTTP API under /api/store, and an erase control on the Bridge page".

### Task 1.6: USB flash, documents and the bench check

**Files:** Modify `README.md` (new section "Label storage: one flash over USB" near the OTA section; say what is
kept, the command, and never to use `erase-flash`).

- [x] 1.6.1 Write the README section.
- [x] 1.6.2 Bench, bridge still on the old table, firmware from this branch by OTA: Bridge page shows "not
      present"; `curl -i http://zebserial.local/api/store/designs` is 503; a `/pstprnt` job prints. (Review focus 4.)
- [ ] 1.6.3 Bench: note the hostname and Wi-Fi network, `idf.py -p <port> flash`, confirm the bridge rejoins the
      same network with the same hostname and settings, and the Bridge page shows the store ready and empty.
      Waits for: the bridge on this Mac's USB for its one-off flash (it is not connected here).
- [ ] 1.6.4 Bench, with `B=http://zebserial.local`:
      - `curl -i -X PUT --data-binary @README.md $B/api/store/test/a` gives 204, and
        `curl -s $B/api/store/test/a | cmp - README.md` is silent.
      - `curl -s $B/api/store/test` lists `a` with the file's size.
      - `curl -i $B/api/store/test/..` and `.../test/%2e%2e` give 400.
      - `curl -i -X PUT -H 'Origin: http://evil.example' --data x $B/api/store/test/b` gives 403.
      - `head -c 300000 /dev/zero | curl -i -X PUT --data-binary @- $B/api/store/test/big` gives 413.
      - Start `curl -X PUT --limit-rate 2k --data-binary @<200 KB file> $B/api/store/test/a`, kill it part way,
        then `curl -s $B/api/store/test/a | cmp - README.md` is still silent and the listing shows no `.tmp`.
        (Review focus 2.)
      - Fill the store with 200 KB items until a PUT gives 507; the item written before it still reads back.
      - Take an OTA update of the same build; `test/a` is still there.
      - `curl -X DELETE` each test item; the listing is empty.
      Waits for: the USB flash of 1.6.3, because every check needs the store ready.
- [x] 1.6.5 Commit: "README: the one-off USB flash for label storage". Push the branch. Stage 1 is releasable.

---

## Stage 2: page serving, the kit, `/` and the cable page

### Task 2.1: Last-used memory (pure, host tested)

**Files:** Create `firmware/main/label_last.h`, `firmware/main/label_last.c`. Modify the host test files and
`CMakeLists.txt` as in 1.3.

**Satisfies:** label-pages "Label length as the stock's identity", "Last-used memory".

**Produces:**

```c
#define LABEL_SLUG_MAX  15
#define LAST_MAX        16
#define STOCK_MATCH_DMM 20                 /* 2 mm, in tenths of a millimetre */
typedef struct { uint16_t len_dmm; char slug[LABEL_SLUG_MAX + 1]; } label_last_entry_t;
typedef struct { uint8_t n; label_last_entry_t e[LAST_MAX]; } label_last_t;   /* e[0] is the most recent */
int label_len_dmm(int length_dots, int dpmm);          /* lround(10 * zpl_dots_to_mm()); 0 if either is <= 0 */
const char *label_last_match(const label_last_t *t, int len_dmm);            /* NULL when none */
void label_last_record(label_last_t *t, int len_dmm, const char *slug);
```

- [x] 2.1.1 Write `test_label_last()`:

```c
CHECK(label_len_dmm(237, 12) == 201);      /* 237 x 25.4 / 300 = 20.07 mm */
CHECK(label_len_dmm(480, 8) == 600);       /* 480 / 8 = 60.0 mm */
CHECK(label_len_dmm(0, 12) == 0);
label_last_t t = {0};
CHECK(label_last_match(&t, 201) == NULL);
label_last_record(&t, 201, "cable");
CHECK(!strcmp(label_last_match(&t, 201), "cable"));
CHECK(!strcmp(label_last_match(&t, 221), "cable"));    /* 2.0 mm away: inside */
CHECK(label_last_match(&t, 222) == NULL);              /* 2.1 mm away: outside */
CHECK(label_last_match(&t, 180) == NULL);
label_last_record(&t, 606, "designer");
CHECK(t.n == 2 && !strcmp(t.e[0].slug, "designer"));
CHECK(!strcmp(label_last_match(&t, 600), "designer"));
label_last_record(&t, 200, "designer");                /* same stock as 201: replaces it */
CHECK(t.n == 2 && t.e[0].len_dmm == 200);
CHECK(!strcmp(label_last_match(&t, 201), "designer"));
label_last_t n = {0};                                  /* nearest wins over most recent */
label_last_record(&n, 300, "cable");
label_last_record(&n, 330, "designer");
CHECK(!strcmp(label_last_match(&n, 312), "cable"));
CHECK(!strcmp(label_last_match(&n, 315), "designer")); /* tie: the more recent */
label_last_t f = {0};                                  /* full table drops the oldest */
for (int i = 0; i < LAST_MAX + 1; i++) label_last_record(&f, 100 + 50 * i, "cable");
CHECK(f.n == LAST_MAX);
CHECK(label_last_match(&f, 100) == NULL);
CHECK(label_last_match(&f, 150) != NULL);
CHECK(label_last_match(&t, 0) == NULL);                /* no reading never matches */
```

- [x] 2.1.2 Run: fails to compile. 2.1.3 Implement. 2.1.4 Run: "N checks, 0 failures".
- [x] 2.1.5 Commit: "Label pages: last page per label length, with host tests".

### Task 2.2: The link task reads the configuration itself

**Files:** Modify `firmware/main/printer_link.c`, `firmware/main/printer_link.h`.

**Satisfies:** printer-link "Configuration reads by the link task".

**Produces:** `void printer_link_request_config(void);` and `#define CFG_SETTLE_MS 5000`.

- [x] 2.2.1 Add a `s_cfg_wanted` flag and a "read not before" time. Set them after detection succeeds, on a
      head-open to head-closed change between two `~HS` replies (not before now + `CFG_SETTLE_MS`), and in
      `printer_link_request_config()`. `link_task()` calls `printer_link_refresh_config()` when the flag is set, the
      time has come and no output is queued, then clears the flag whatever the result.
- [x] 2.2.2 Build with no warnings.
- [x] 2.2.3 Bench: restart the bridge with no browser open, wait for detection, then
      `curl -s $B/api/printer_config` shows `age_ms` well above 0 (the reading predates the request). Open and
      close the head; within 10 s `age_ms` is small again without `refresh=1`.
- [x] 2.2.4 Commit: "Printer link: read the configuration after detection, after the head closes and on request".

### Task 2.3: Page table and page serving

**Files:** Create `firmware/main/label_pages.h`, `firmware/main/label_pages.c`, `firmware/main/pages/` with
placeholder `designer.html` and the real `kit.js` skeleton (Fabric.js was dropped in 3.1.0, so there is no
`fabric.min.js`). Modify
`firmware/main/CMakeLists.txt`, `firmware/main/web.c`, `tools/check_page_js.py`, `AGENTS.md`,
`.github/workflows/ci.yml` if it names the page path.

**Satisfies:** label-pages "Page table", "Serving page files", "Caching of page files".

**Produces:**

```c
typedef struct { const char *slug; const char *title; bool general; } label_page_t;
const label_page_t *label_pages(size_t *n);
const label_page_t *label_page_find(const char *slug);
const label_page_t *label_page_general(void);
bool label_last_get(label_last_t *out);                /* NVS blob "lbl_last"; false when none */
void label_last_put(const label_last_t *t);
```

- [x] 2.3.1 CMake: for each file in `pages/`, a custom command runs `python3 -c` with `gzip.compress(data, 9,
      mtime=0)` into the build directory as `<name>.gz`, and `EMBED_FILES` embeds the gzipped files. A changed page
      must rebuild its `.gz` (declare the dependency).
- [x] 2.3.2 `labels_get` on `/labels/*`: `on_ap`, `host_allowed`, then look the name up in
      `s_label_files[] = {name, start, end, content type, is_html}`. HTML names carry no extension (`designer`,
      `cable`). Send headers as the delta says, in chunks.
- [x] 2.3.3 `check_page_js.py`: check the inline scripts of every `firmware/main/pages/*.html` and the whole of
      `kit.js`; drop `tools/cable-labels.html` from the default (it goes in 2.6).
- [x] 2.3.4 Build; the size report shows the image well inside 0x1A0000. OTA to the bench;
      `curl -sI $B/labels/kit.js` shows gzip and the long max-age; `curl -sI $B/labels/nothing` is 404.
- [x] 2.3.5 Commit: "Label pages: page table, and gzipped page files served under /labels/".

### Task 2.4: `/api/labels`, the root redirect and `/status`

**Files:** Modify `firmware/main/web.c`.

**Satisfies:** label-pages "Labels API", "Recording a used page", "Page chosen for the root address"; web-ui "Route
table", "Status page contents".

**Consumes:** `label_pages.h`, `label_last.h`, `printer_link_get_config()`, `printer_link_request_config()`,
`store_state()`.

**Produces:** `GET /api/labels` JSON, exactly these fields:

```json
{"version":"<app version>","store":"ready|absent|failed","refreshing":false,
 "pages":[{"slug":"designer","title":"Designer","general":true},{"slug":"cable","title":"Cable flags","general":false}],
 "printer":{"age_ms":1234,"dpmm":12,"true_dpmm":11.811,"width_dots":1280,"length_dots":237,"length_dmm":201,"media":"Y"},
 "home":"cable"}
```

`printer` is `null` with no reading. `home` is the slug `/` would choose now.

- [x] 2.4.1 Add one helper, `static const label_page_t *home_page(int *len_dmm)`, used by `root_get`,
      `labels_api_get` and `labels_api_post`, so the three cannot disagree.
- [x] 2.4.2 `root_get`: on the access point unchanged; else Host guard, then 302 with `no-store` to
      `/labels/<home>`. No call that can block.
- [x] 2.4.3 Move the Status page to `status_get_page` on `/status`. Re-point everything that meant "the Status
      page" by `/`: `fail(..., "/")` back links off the access point, `redirect_to(req, "/")` after `/forget`, and
      the navigation in `send_page_start()`, which gains a first link "Labels" to `/`. The setup page's own links
      stay.
- [x] 2.4.4 `labels_api_post`: `same_origin`, read the form with `read_form()`, `used=` must name a page (else
      400), record against the cached length when there is one, reply 200 with no body.
- [x] 2.4.5 Register `/status`, `/api/labels` GET and POST. The table now has 30 handlers. Build with no warnings.
- [x] 2.4.6 Bench (review focus 3), each with `curl -s -o /dev/null -w '%{http_code} %{redirect_url} %{time_total}\n' $B/`:
      - printer switched off since a restart: 302 to `/labels/designer` in under 0.5 s;
      - printer on, nothing recorded: `/labels/designer`;
      - after `curl -X POST -d used=cable $B/api/labels`: `/labels/cable`;
      - `curl -i -X POST -d used=nothing $B/api/labels` is 400;
      - on the setup access point `/` still serves the setup page.
- [x] 2.4.7 Commit: "Root address opens the label page for the loaded roll; Status moves to /status".

### Task 2.5: The kit

**Files:** Modify `firmware/main/pages/kit.js`. Create `tools/test_kit.mjs`. Modify `.github/workflows/ci.yml` (run
`node --test tools/test_kit.mjs` in the page JavaScript job) and `AGENTS.md` (checks table).

**Satisfies:** label-pages "Shared kit", "When the kit asks the bridge", "Printing through the kit", "Store not
ready notice", "Stock presets", "Print settings sent with the job", "Stock changed notice".

**Produces:** one global, `Kit`. Pure functions are also exported when `module` is defined, for the node test.

```js
Kit.init({ slug })                    // -> Promise<void>; draws the nav, first refresh
Kit.refresh({ force })                // -> Promise<state>; force adds a ^HH re-read via /api/printer_config?refresh=1
Kit.state                             // { version, store, pages, printer|null, status|null, home }
Kit.onChange(fn)                      // called after every refresh
Kit.dpmm()                            // true dots per mm, or null with no reading
Kit.store.get(coll, id)               // -> Promise<any|null> (JSON)
Kit.store.put(coll, id, value)        // -> Promise<void>; rejects with a sentence when the store is not ready or full
Kit.store.del(coll, id)               // -> Promise<void>
Kit.store.list(coll)                  // -> Promise<{items, free, total}>
Kit.stocks.list() / .save(s) / .remove(id)     // the `stocks` collection, one item `all`
Kit.loadedStock()                     // preset or null
Kit.settingsZpl(settings, override)   // pure -> string
Kit.print(zpl, { settings, override })// -> Promise<{ ok, status, text }>; prepends settingsZpl, reports used on 2xx
Kit.notice(kind, html)                // one notice area under the nav
```

A stock preset is `{ id, name, wMm, lMm, pitchMm, offsetMm, settings }`; `settings` is
`{ darkness, speed, method, tracking }` with `null` for unset, `method` `"D"` or `"T"`, `tracking` `"Y"`, `"M"` or
`"N"`.

- [x] 2.5.1 Write `tools/test_kit.mjs` (`node:test`, `node:assert/strict`), expected strings from the ZPL manual's
      command forms:

```js
eq(settingsZpl({ darkness: 9, speed: 4, method: 'D', tracking: 'M' }), '~SD09^XA^MTD^MNM^PR4^XZ');
eq(settingsZpl({ darkness: 18, speed: null, method: 'T', tracking: null }), '~SD18^XA^MTT^XZ');
eq(settingsZpl({ darkness: null, speed: null, method: null, tracking: null }), '');
eq(settingsZpl({ darkness: 18, speed: null, method: null, tracking: null }), '~SD18');
eq(settingsZpl({ darkness: null, speed: 2, method: null, tracking: null }), '^XA^PR2^XZ');
eq(settingsZpl({ darkness: 10, speed: 2, method: null, tracking: null }, { darkness: 25, speed: null }), '~SD25^XA^PR2^XZ');
eq(settingsZpl({ darkness: 31, speed: null, method: 'X', tracking: 'Q' }), '');   // out of range or unknown: not sent
eq(settingsZpl(null), '');
// matchStock(presets, lengthMm): nearest within 2 mm of pitchMm, or of lMm when pitchMm is not set
eq(matchStock([{ id: 'a', lMm: 20 }, { id: 'b', lMm: 27, pitchMm: 60.6 }], 60.0).id, 'b');
eq(matchStock([{ id: 'a', lMm: 20 }, { id: 'b', lMm: 27, pitchMm: 60.6 }], 21.9).id, 'a');
eq(matchStock([{ id: 'a', lMm: 20 }], 22.1), null);
eq(matchStock([], 20), null);
eq(matchStock([{ id: 'a', lMm: 20 }], null), null);
```

- [x] 2.5.2 `node --test tools/test_kit.mjs`: fails. 2.5.3 Implement the kit. 2.5.4 Passes, and
      `python3 tools/check_page_js.py` passes.
- [x] 2.5.5 Requests: page load, `focus`, before `Kit.print`, and the "check again" control only. One re-ask after
      `KIT_RECHECK_MS` (3000) when `refreshing` is true. Grep the file: no `setInterval`.
- [x] 2.5.6 Commit: "Label pages: the shared kit (navigation, printer facts, store, stock presets, printing)".

### Task 2.6: Cable flags moves to the bridge

**Files:** Move `tools/cable-labels.html` to `firmware/main/pages/cable.html` (`git mv`). Modify it,
`firmware/main/CMakeLists.txt`, `firmware/main/web.c` (`s_label_files[]`), `README.md`, `AGENTS.md`,
`openspec/config.yaml`.

**Satisfies:** every cable-label-page delta. The layout, fitting, fonts, fold marks, bitmap and ZPL requirements
that the delta does not touch must behave as before.

- [x] 2.6.1 Remove the address field, the connection test, the "open bridge" link, `addr()` and the Local Network
      text. Include `kit.js?v=` and call `Kit.init({ slug: 'cable' })`.
- [x] 2.6.2 `mm2d()` uses `Kit.dpmm()`, falling back to 300 / 25.4 with a notice. Re-render on `Kit.onChange`.
- [x] 2.6.3 Settings and rows: `Kit.store` items `page-cable/settings` and `page-cable/rows`, saved on change
      (debounced 500 ms). No `localStorage`. With the store not ready, nothing is saved.
- [x] 2.6.4 Print through `Kit.print(zpl, { settings: Kit.loadedStock()?.settings })`, with the three messages of
      the delta.
- [x] 2.6.5 Documents: README's cable page paragraph (it is now on the bridge's Labels menu), `AGENTS.md`
      repository map and checks table, `openspec/config.yaml` layout and quality gate lines.
- [x] 2.6.6 `python3 tools/check_page_js.py`; build with no warnings.
- [x] 2.6.7 Commit: "Cable page: served by the bridge, with settings kept in the label store".

### Task 2.7: Stage 2 on the bench

- [ ] 2.7.1 Before flashing, print one batch of two rows from the stand-alone page at commit `b86efda` and keep
      the labels as the reference.
      Waits for: the USB flash. Stage 2 was run on the old table only (pages, `/` and one printed label through the kit); the steps that need the store follow it.
- [ ] 2.7.2 OTA this build. Open `http://zebserial.local/`: the Designer placeholder. Labels menu, Cable flags,
      enter the same two rows, print. The labels match the reference in size and placement (hold them together
      against a light).
      Waits for: the USB flash, so that the rows are kept in the store. Printing alone was checked on the old table.
- [ ] 2.7.3 Reload `/`: Cable flags. Open it from a second device: the same rows and settings.
      Waits for: the USB flash (needs the store to keep rows and settings).
- [ ] 2.7.4 Change the roll to a different length, close the head, wait 10 s, focus the cable page: the stock
      changed notice, rows kept. `/` now opens the Designer placeholder.
      Waits for: the USB flash and a roll change by hand at the printer.
- [ ] 2.7.5 Leave the cable page open for 10 minutes with the remote log tailing
      (`~/Library/Logs/iot-log-receiver/iot_log.log`) and the browser's network panel open: no requests.
      Waits for: the USB flash, so that the page is run with the store ready.
- [ ] 2.7.6 Report results as observed. Push. Stage 2 is releasable.
      Waits for: the steps above.

---

## Stage 3: the Designer

The source is the owner's stand-alone page, `label-printer_3.html`. It is not in the repository and must not be
committed as it is, because it holds the JazzJuno design and logo. The owner supplies the file; ask for it if the
session does not have it.

### Task 3.1: Bring the page in, without the business content

**Files:** Replace `firmware/main/pages/designer.html`.

**Satisfies:** label-designer-page "Designer page", "Starter design".

- [x] 3.1.0 Assess replacing Fabric.js. It is used only for invisible proxy rectangles that are selected, dragged
      and resized; it is 313 KB of the page's 475 KB. List every Fabric call the `Editor` makes and what each gives
      the user (selection, multi-select, handles, rotation, snapping, keyboard). Report the list and an estimate to
      the lead before changing anything. The lead ruled: replace it with the page's own pointer
      handling, so `fabric.min.js` never entered `pages/`, `s_label_files[]` or the specs.
- [x] 3.1.1 Ruling after 3.1.0: Fabric.js is replaced. Copy the page in without line 628 (Fabric.js); load
      `kit.js?v=`; the `Editor` selects, drags and resizes with its own Pointer Events code. No `fabric.min.js`.
- [x] 3.1.2 Delete `LOGO_SRC`, `defaultDesign()`'s price tag, the `s-pricetag` seed and `upgradeDefault()`. Add
      `starterDesign()` with `STARTER_W_MM = 50`, `STARTER_L_MM = 25`.
      Check: `grep -c 'JazzJuno\|NotSticky\|pricetag\|Label LIVE\|iVBORw0KGgo' firmware/main/pages/designer.html`
      prints 0.
- [x] 3.1.3 `python3 tools/check_page_js.py`; build; the image fits 0x1A0000.
- [x] 3.1.4 Commit: "Designer: the general label designer, with a neutral starter design".

### Task 3.2: Printer facts and state from the kit

**Satisfies:** label-designer-page "Design resolution", "Check before printing"; label-pages "When the kit asks the
bridge".

- [x] 3.2.1 Remove the `Printer` object, the address, status port, test connection, manual "stock loaded" and
      "printer resolution" controls, `refreshLive()`'s `setInterval`, and `detectStock()` (the kit's
      `Kit.loadedStock()` replaces it). `checkFit()` reads `Kit.state`.
- [x] 3.2.2 Printer resolution: 8 dots/mm is 203 dpi, 12 is 300 dpi, anything else is "not supported" and blocks
      printing.
- [x] 3.2.3 `grep -c 'setInterval\|localStorage\|8080\|no-cors' designer.html` prints 0 by the end of 3.3.
- [x] 3.2.4 Commit: "Designer: printer facts, state and printing through the kit".

### Task 3.3: Designs, files and dots

**Satisfies:** label-designer-page "Designs on the bridge", "Design opened first", "Dots are the design's unit",
"Design files".

- [x] 3.3.1 `Designs` over `Kit.store`: items `designs/<id>` and `designs/index`
      (`[{ id, name, dpi, W, H, presetId, lastUsed, saved }]`). Rebuild the index when its ids differ from the listing. No cap of 12.
      Opening the Designer reads the index and one design body, no more.
- [x] 3.3.1a Saving is deliberate: a design is written to the bridge on Save, on leaving the editor view and before a
      print, never on each edit. Between saves the page shows an "unsaved" mark and keeps the work in memory. A
      refused or failed save (bridge busy, store full) keeps the work, says why in one sentence and offers to try
      again; `beforeunload` warns while there is unsaved work.
- [x] 3.3.1b An imported image is scaled down to the size it prints at (its box in dots, times the 8 samples per
      dot the renderer uses) before it is stored, so a design never carries more pixels than the printer can use.
- [x] 3.3.2 `normaliseDesign()`: a design with no `stock.W`/`stock.H` gets them from the nominal rule
      (`wMm * (dpi === 300 ? 12 : 8)`), and they are kept from then on. `labelDots()` returns the stored dots.
      New designs and presets size with `Kit.dpmm()`.
- [x] 3.3.3 `openFirst()`: most recently used design whose `H` is within 2 mm of the loaded length at its own
      resolution, else the starter.
- [ ] 3.3.4 Bench (review focus 5), with the owner's price tag file:
      - open it: label 192 x 216 dots (24 x 27 mm at 8 dots/mm), listed as 203 dpi;
      - print on the GX430t: refused, naming 203 and 300 dpi;
      - open a JSON file with no `elements`: "Not a label design file", and the design list is unchanged;
      - open a truncated copy of a design file: refused, list unchanged;
      - download a design, delete it, open the file: identical on screen.
      Waits for: the USB flash (designs and the index live in the store) and the owner's price tag file.
- [x] 3.3.5 Commit: "Designer: designs kept on the bridge, design files, and dot sizes fixed on import".

### Task 3.4: Stock presets and print settings

**Satisfies:** label-designer-page "Managing stock presets"; label-pages "Stock presets", "Print settings sent with
the job".

- [x] 3.4.1 The preset editor edits `Kit.stocks`, with the four print settings (each with a "printer's setting"
      choice) held to the web-ui "Printer setting ranges".
- [x] 3.4.2 `presetFromPrinter()`: offered when `Kit.loadedStock()` is null and there is a reading.
- [x] 3.4.3 Per-design override of darkness and speed, saved in the design and in its file.
- [ ] 3.4.4 Bench: set darkness on a preset, print, and read DARKNESS on the Status page: it shows the preset's
      value. Print from the cable page on the same roll: same darkness. Switch the printer off and on: DARKNESS is
      back to the saved value (nothing was written with `^JUS`).
      Waits for: the USB flash (stock presets live in the store).
- [x] 3.4.5 Commit: "Stock presets carry print settings, sent at the head of each job".

### Task 3.5: Specs, documents and archive

- [ ] 3.5.1 Bench, the whole flow: fresh store, new roll, "create preset from printer", new design, print, reload
      `/` (Designer, that design), swap to the cable roll (`/` gives Cable flags), swap back (`/` gives the
      Designer with that design).
      Waits for: the USB flash, then the store tested on the real bridge and the GX430t.
- [ ] 3.5.2 Archive the change (`openspec archive serve-label-pages`). Then, in the merged specs:
      - web-ui Notes: rewrite the route table for 30 handlers, and every mention of `/` as the Status page.
      - cable-label-page: change every remaining `tools/cable-labels.html` Source to
        `firmware/main/pages/cable.html`, and rewrite the Purpose.
      - ota-updates and any Note that names 0x1E0000.
      - Add a Known deviations bullet, with file:line, for anything a delta requires that the code does not do.
      Waits for: 3.5.1. Archiving declares the specs as built, which is not so until the store has run on hardware. At archive also move the Known deviations of `design.md` into the specs' Notes.
- [x] 3.5.3 `openspec/config.yaml`: components (LittleFS, observed version), layout, constraints (30 of 32
      handlers), reference artefacts (`firmware/main/pages/`, the node tests; no Fabric.js), and the "as built"
      date line.
- [x] 3.5.4 README: the label pages (Designer, Cable flags, how `/` chooses), stock presets and print settings,
      design files as the way to keep copies.
- [ ] 3.5.5 All gates: `npx -y @fission-ai/openspec@1.16.0 validate --all --strict`; `make -C firmware/test_host`;
      `idf.py build` with no warnings; `python3 tools/check_page_js.py`; `node --test tools/test_kit.mjs`.
      Waits for: the lead, after the last change. The OpenSpec, page JavaScript and node test gates were run with each document commit; the host tests and the firmware build were not (the documents change no code).
- [ ] 3.5.6 Commit: "Label pages: specs, README and project context as built". Push.
      Waits for: 3.5.1 and 3.5.2. The documents were committed on their own, in "Label pages proposal: the deltas, design and task list follow the code as built" and "Label pages: README and project context as built"; push with the next push of the branch.

### After the USB flash: checks from the final review

These came from the whole-branch review and wait for the bridge on the new partition table.

- [ ] F.1 First boot logs "first use, formatting storage", then "formatted and mounted", with no panic; the second
      boot says "mounted". Record the "main stack" line of the first boot (under about 1 KB unused: raise
      `CONFIG_ESP_MAIN_TASK_STACK_SIZE`).
- [ ] F.2 Wi-Fi and settings kept; storage reads ready with about 630 KB free.
- [ ] F.3 curl: PUT, GET, list, DELETE; a 33-character id, `designs/..` and `designs/%2e%2e` give 400; a chunked
      PUT gives 411; over 256 KB gives 413; a full store gives 507 and the earlier item is intact.
- [ ] F.4 A PUT cut half way leaves the old item; a slow PUT to a bad name is closed within about 65 s.
- [ ] F.5 Time a 200 KB save (against `KIT_STORE_KB_MS`) while a port 9100 job runs; note the lowest heap.
- [ ] F.6 Erase from the Bridge page: time it. Power cut during a save and during an erase: the bridge boots.
- [ ] F.7 OTA after the flash keeps the designs; "Go back" works.
- [ ] F.8 A preset with darkness, speed, method and tracking: no blank label first; a power cycle restores the
      printer's own values. Mark, Gap and Continuous tracking each print (Continuous: see Known deviations).
- [ ] F.9 A 10-row Designer batch while the cable page is used from a second device.
- [ ] F.10 The same design edited on two devices asks before overwriting; the cable page on two devices (Known
      deviations).
- [ ] F.11 Touch: drag, corner resize and marquee on a tablet.
- [ ] F.12 Nudge across at -8 (does `^LH` take a negative x), and a bitmap over 99,999 bytes.

