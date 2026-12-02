#pragma once
/*
 * What the label store does at boot: use the store, format it or leave it alone. A pure function, no ESP-IDF, so the
 * host tests cover every case. store.c gathers the three facts and acts on the answer.
 */
#include <stdbool.h>

/* The NVS flag STORE_FLAG_KEY as read: present with a non-zero or a zero value, known to be absent, or not readable. */
typedef enum { STORE_FLAG_ON, STORE_FLAG_OFF, STORE_FLAG_ABSENT, STORE_FLAG_UNREADABLE } store_flag_t;

typedef enum {
    STORE_BOOT_ABSENT,        /* no storage partition: label storage is off */
    STORE_BOOT_USE,           /* the store mounted and the flag is set */
    STORE_BOOT_USE_SET_FLAG,  /* the store mounted; set the flag */
    STORE_BOOT_FORMAT,        /* the mount failed and the flag is known to be absent: format, mount, set the flag */
    STORE_BOOT_LEAVE_FAILED,  /* the mount failed and the flag is present (any value) or unreadable: touch nothing */
} store_boot_t;

/* partition: the storage partition exists; mounted: the store mounted without formatting. */
store_boot_t store_boot_action(bool partition, bool mounted, store_flag_t flag);
