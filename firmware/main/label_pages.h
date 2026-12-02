#pragma once
/*
 * The table of label pages, and the last-used memory kept in NVS. The pages themselves are files embedded from
 * pages/ and served by web.c.
 */
#include <stdbool.h>
#include <stddef.h>
#include "label_last.h"

typedef struct {
    const char *slug;  /* 1 to LABEL_SLUG_MAX characters from a-z, 0-9 and - */
    const char *title;
    bool general;      /* the page for stock the bridge has not seen; exactly one */
} label_page_t;

const label_page_t *label_pages(size_t *n);

/* The page with this slug, or NULL */
const label_page_t *label_page_find(const char *slug);

/* The one general page */
const label_page_t *label_page_general(void);

/* Loads the last-used table from NVS (key "lbl_last"). False, with *out empty, when none is stored or the stored
 * blob is not a table of this size. A loaded table is clamped: n to LAST_MAX, every slug terminated. */
bool label_last_get(label_last_t *out);

/* Stores the table; a failure is logged and otherwise ignored */
void label_last_put(const label_last_t *t);
