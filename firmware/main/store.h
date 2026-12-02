#pragma once
/* The label store: a LittleFS filesystem on the "storage" partition, mounted at STORE_MOUNT. */
#include <stdbool.h>
#include <stddef.h>
#include "esp_err.h"

#define STORE_MOUNT      "/store"
#define STORE_PARTITION  "storage"
#define STORE_ITEM_MAX   (256 * 1024)
#define STORE_TMP_SUFFIX ".tmp"            /* '.' is not an id character, so it cannot collide */
#define STORE_FLAG_KEY   "store_fmt"       /* u8 in the settings NVS namespace */

typedef enum { STORE_ABSENT, STORE_FAILED, STORE_READY } store_state_t;

/* Mounts the store, formatting it only when the mount fails and the flag is known to be absent (store_boot_action()).
 * Never fails the boot; logs the outcome. */
void store_init(void);

store_state_t store_state(void);

/* Format, mount, set the flag. Works from STORE_FAILED and STORE_READY. ESP_ERR_NOT_FOUND when the partition is absent. */
esp_err_t store_erase(void);

/* Total and used bytes of the mounted store; false when it is not mounted. */
bool store_usage(size_t *total, size_t *used);

/* Fills path with STORE_MOUNT/<coll>/<id>, or .../<id>.tmp when tmp. Creates the collection directory when mk.
 * False for a bad name, a path that does not fit len, or a directory that cannot be made. */
bool store_path(char *path, size_t len, const char *coll, const char *id, bool tmp, bool mk);
