## MODIFIED Requirements

### Requirement: HTTP server configuration
The bridge SHALL start one ESP-IDF HTTP server from `HTTPD_DEFAULT_CONFIG()` with these changes: `max_open_sockets` 8, TCP keep-alive on
(`keep_alive_idle` 30 s, `keep_alive_interval` 5 s, `keep_alive_count` 3, so a client that vanished is dropped
after about 45 s),
`stack_size` 8192 bytes, `lru_purge_enable` true, `max_uri_handlers` 32 and `uri_match_fn` set to
`httpd_uri_match_wildcard`. All other fields keep the ESP-IDF defaults (as read in ESP-IDF 6.1), so the server
listens on TCP port 80. `CONFIG_LWIP_MAX_SOCKETS` SHALL be 20, to leave room for the server's connections and its
three internal sockets beside the bridge's other sockets. If `httpd_start` fails the bridge MUST log "HTTP server failed to start" and register no
handlers.

**Source**: `firmware/main/web.c` `web_start()`; `firmware/sdkconfig.defaults` `CONFIG_LWIP_MAX_SOCKETS`; `HTTPD_DEFAULT_CONFIG` in ESP-IDF's `esp_http_server.h` (in 6.1: `.server_port = 80`, `.stack_size = 4096`, `.task_priority = tskIDLE_PRIORITY+5`)

#### Scenario: Fifth connection
- **GIVEN** eight clients hold open connections to port 80, the limit
- **WHEN** one more client connects
- **THEN** the server SHALL close the least recently used of the eight (LRU purge) and serve the new one

#### Scenario: Handler registration fails
- **WHEN** `httpd_register_uri_handler` fails for one route
- **THEN** the bridge SHALL log "cannot register" with the URI and error name and SHALL go on registering the rest

#### Scenario: Exact routes stay exact
- **WHEN** a client requests `GET /printerx`
- **THEN** the bridge SHALL reply 404, because a route without `*` matches only its own URI

### Requirement: Route table
The bridge SHALL register exactly the 30 URI handlers listed in the route table in Notes, and a 404 error handler.
Beyond the earlier 22 these are `GET /status`, `GET /labels/*`, `GET`, `PUT` and `DELETE` on `/api/store/*`, `GET`
and `POST` on `/api/labels`, and `POST /store_erase`. A request for any other URI off the setup access point MUST
get HTTP 404 with the text "not found".

**Source**: `firmware/main/web.c` `web_start()` `uris[]`, `not_found()`

#### Scenario: Unknown URL on the LAN
- **WHEN** a client on the station network requests `GET /nothing`
- **THEN** the bridge SHALL reply 404 "not found"

#### Scenario: Wrong method
- **WHEN** a client sends `GET /printer_config` (registered only for POST)
- **THEN** the bridge SHALL NOT run the POST handler

### Requirement: Status page contents
`GET /status` off the access point SHALL serve the Status page: a Printer table (Printer, Language, Status, Serial
link), a Bridge table (Wi-Fi, Access point, Address, IPv6, Print client, Jobs, Bytes, Remote log, Chip temperature,
Memory, Uptime, Firmware), and the printer configuration. It MUST offer no setting changes; its only button re-reads the
configuration with `?refresh=1`. `GET /` is specified in label-pages (Page chosen for the root address). The
navigation of the Status, Printer and Bridge pages SHALL start with a Labels link to `/`.

**Source**: `firmware/main/web.c` `status_get_page()`, `send_page_start()`, `STATUS_HTML`, `STATUS_SCRIPT` `upd()`, `cfg()`

#### Scenario: Printer not detected
- **WHEN** `printer.detected` is false and the link is at 9600 baud
- **THEN** the Printer row SHALL read "not detected (trying 9600 baud)"

#### Scenario: Printer silent
- **WHEN** the printer is detected but not answering
- **THEN** the Printer row SHALL say for how long and suggest paper or ribbon out, head open, or switched off

#### Scenario: Old bookmark
- **WHEN** a browser on the station network opens `/`
- **THEN** it SHALL be sent to a label page, and the Status page SHALL be one click away in the navigation
