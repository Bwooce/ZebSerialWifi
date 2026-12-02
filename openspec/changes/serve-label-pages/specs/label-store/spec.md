## ADDED Requirements

### Requirement: Storage partition
The bridge's flash SHALL hold a data partition named `storage` at 0x360000, 0xA0000 bytes long, ending at the end of
the 4 MB flash. The label store SHALL be a LittleFS filesystem on it, mounted at `STORE_MOUNT` (`/store`).

**Source**: `firmware/partitions.csv`; `firmware/main/store.c` `store_init()`, `STORE_MOUNT`, `STORE_PARTITION`

#### Scenario: Partition present
- **WHEN** the bridge boots on the new partition table
- **THEN** it SHALL find `storage` and mount the store

### Requirement: First format and mount failures
The bridge SHALL first try to mount the store without formatting. It SHALL format the store only when that mount
fails and the NVS flag `STORE_FLAG_KEY` is known to be absent, and SHALL set the flag once a store mounts. With the
flag set, or when the flag cannot be read, a failed mount MUST leave the partition untouched and the store
unavailable. A missing partition or a failed mount SHALL be logged and MUST NOT restart the bridge.

**Source**: `firmware/main/store_boot.c` `store_boot_action()`; `firmware/main/store.c` `store_init()`, `read_flag()`, `store_state()`, `STORE_FLAG_KEY`

#### Scenario: First boot after the USB flash
- **GIVEN** the partition holds old app image bytes and the flag is absent
- **WHEN** the bridge boots
- **THEN** it SHALL format the partition, mount it and set the flag

#### Scenario: Settings erased, designs kept
- **GIVEN** the store holds designs and NVS has been erased, so the flag is absent
- **WHEN** the bridge boots
- **THEN** the store SHALL mount with its designs, nothing SHALL be formatted, and the flag SHALL be set again

#### Scenario: Flag cannot be read
- **WHEN** reading the flag fails with an error other than "not found" and the mount fails
- **THEN** `store_state()` SHALL be `STORE_FAILED` and nothing SHALL be formatted

#### Scenario: Damaged store
- **GIVEN** the flag is set
- **WHEN** the mount fails
- **THEN** `store_state()` SHALL be `STORE_FAILED` and nothing SHALL be formatted

#### Scenario: Flag stored as zero
- **GIVEN** the flag is present with the value 0
- **WHEN** the mount fails
- **THEN** `store_state()` SHALL be `STORE_FAILED` and nothing SHALL be formatted

#### Scenario: Old partition table
- **WHEN** the firmware runs from a table with no `storage` partition
- **THEN** `store_state()` SHALL be `STORE_ABSENT` and the bridge SHALL go on to start its other services

### Requirement: Item names
A store item SHALL be addressed by a collection and an id. A collection is 1 to `STORE_NAME_MAX` (16) characters
from `a-z`, `0-9` and `-`. An id is 1 to `STORE_ID_MAX` (32) characters from `A-Z`, `a-z`, `0-9`, `_` and `-`. Any
other name MUST be refused with 400 before the filesystem is touched.

**Source**: `firmware/main/store_name.c` `store_collection_ok()`, `store_id_ok()`, `store_split_path()`; `firmware/main/store_name.h` `STORE_NAME_MAX`, `STORE_ID_MAX`

#### Scenario: Path traversal
- **WHEN** a client requests `GET /api/store/designs/..`
- **THEN** the bridge SHALL reply 400

#### Scenario: Longest id
- **WHEN** a client stores an item with a 32-character id of letters
- **THEN** the bridge SHALL accept it, and SHALL refuse a 33-character id

### Requirement: Store API
The bridge SHALL serve the store under `/api/store/`:
`GET /api/store/<collection>` returns `{"items":[{"id":text,"size":n},...],"free":n,"total":n}`;
`GET /api/store/<collection>/<id>` returns the item's bytes with `no-store`, or 404;
`PUT /api/store/<collection>/<id>` makes the request body the item;
`DELETE /api/store/<collection>/<id>` removes it. The server SHALL NOT interpret item contents.

**Source**: `firmware/main/web.c` `store_get()`, `store_put()`, `store_delete()`

#### Scenario: Round trip
- **WHEN** a client PUTs 1000 bytes to `/api/store/designs/d1` and then GETs it
- **THEN** it SHALL receive the same 1000 bytes

#### Scenario: Empty collection
- **WHEN** a client lists a collection that holds nothing
- **THEN** `items` SHALL be an empty array

### Requirement: Safe writes and limits
A `PUT` SHALL be written in chunks to a temporary file and renamed over the item only when the whole body has
arrived and been written, so a failed upload leaves the earlier item. A body longer than `STORE_ITEM_MAX` (256 KB)
MUST get 413 without being read. Temporary files SHALL NOT appear in listings and SHALL be removed at mount.

**Source**: `firmware/main/web.c` `store_put()`; `firmware/main/store.c` `store_init()` (temporary file sweep), `STORE_ITEM_MAX`, `STORE_TMP_SUFFIX`

#### Scenario: Upload cut off
- **GIVEN** `designs/d1` holds version A
- **WHEN** a PUT of version B loses its connection half way
- **THEN** a later GET SHALL return version A

#### Scenario: Store full
- **WHEN** a PUT is larger than the free space
- **THEN** the bridge SHALL reply 507 and the earlier item, if any, SHALL be unchanged

### Requirement: Full store and slow uploads
A body that does not fit the free space MUST get 507, and the bridge SHALL read the rest of that body so the client
receives the reply. An upload not finished within `STORE_PUT_MAX_MS` (60000 ms) SHALL be abandoned with 408, leaving
the earlier item.

**Source**: `firmware/main/web.c` `store_put()`, `STORE_PUT_MAX_MS`

#### Scenario: Browser saving to a full store
- **WHEN** a page PUTs a design larger than the free space
- **THEN** the page SHALL receive the 507 reply, not a network error

#### Scenario: Stalled upload
- **WHEN** a client sends a few bytes at a time and is not finished after 60 s
- **THEN** the bridge SHALL reply 408, remove the temporary file and serve other clients again

### Requirement: Refused uploads
Every refused `PUT` (a bad name, the guards, the store not ready, no room, a write that failed) SHALL get its reply
with `Connection: close`. The bridge SHALL then read and drop the rest of the body, so the client receives the reply,
and close the connection. That reading MUST stop `STORE_PUT_MAX_MS` after the request started, and a body over
`STORE_ITEM_MAX` is not read. A `PUT` with no `Content-Length` header MUST get 411, with the connection closed.

**Source**: `firmware/main/web.c` `store_put()`, `store_put_refuse()`, `store_put_drain()`, `STORE_PUT_MAX_MS`

#### Scenario: Slow client refused
- **WHEN** a client sends a slow `PUT` to a name the store refuses
- **THEN** the bridge SHALL reply 400 at once and close the connection no later than 60 s after the request started

#### Scenario: Upload with no length
- **WHEN** a client sends `PUT /api/store/designs/d1` with a chunked body and no `Content-Length`
- **THEN** the bridge SHALL reply 411, close the connection and leave `designs/d1` as it was

### Requirement: Store guards
Store routes SHALL pass the Host header guard. `PUT` and `DELETE` SHALL also pass the cross-site POST guard (see
web-ui). Over the setup access point every store route SHALL redirect to the setup page.

**Source**: `firmware/main/web.c` `store_get()`, `store_put()`, `store_delete()`, `host_allowed()`, `same_origin()`, `on_ap()`

#### Scenario: Cross-site write
- **WHEN** a page from another origin sends `PUT /api/store/designs/d1`
- **THEN** the bridge SHALL reply 403 "cross-site request refused" and store nothing

### Requirement: Store unavailable
While `store_state()` is not `STORE_READY`, every store route SHALL reply 503 with a plain sentence that says label
storage is not available, and nothing else on the bridge SHALL depend on the store.

**Source**: `firmware/main/web.c` `store_unavailable()`

#### Scenario: Printing without a store
- **GIVEN** the store is absent
- **WHEN** a client posts a job to `/pstprnt`
- **THEN** the job SHALL print as usual

### Requirement: Erase label storage
`POST /store_erase` SHALL format the store, mount it and set the flag, then redirect to the Bridge page. It SHALL
pass the cross-site POST guard. The Bridge page SHALL show the store's state and free space, and SHALL offer the
erase button with a warning that every saved design is lost, except when the `storage` partition is absent, where
there is nothing to erase.

**Source**: `firmware/main/web.c` `store_erase_post()`, `send_store_section()`; `firmware/main/store.c` `store_erase()`

#### Scenario: Recovering a damaged store
- **GIVEN** the store state is `STORE_FAILED`
- **WHEN** the user presses "Erase label storage"
- **THEN** the store SHALL become `STORE_READY` and empty
