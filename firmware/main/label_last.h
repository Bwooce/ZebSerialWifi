#pragma once
/*
 * Last-used memory: which label page was last used with each label length. Pure functions, no ESP-IDF, so the host
 * tests cover them. The table holds no pointers, so it can be stored as one blob.
 */
#include <stdint.h>

#define LABEL_SLUG_MAX 15
#define LAST_MAX 16
#define STOCK_MATCH_DMM 20 /* 2 mm, in tenths of a millimetre */

typedef struct {
    uint16_t len_dmm;
    char slug[LABEL_SLUG_MAX + 1];
} label_last_entry_t;

typedef struct {
    uint8_t n;
    label_last_entry_t e[LAST_MAX]; /* e[0] is the most recent */
} label_last_t;

/* Label length in tenths of a millimetre; 0 if either argument is 0 or less */
int label_len_dmm(int length_dots, int dpmm);

/* Slug of the entry nearest len_dmm and within STOCK_MATCH_DMM, the more recent on a tie; NULL when none */
const char *label_last_match(const label_last_t *t, int len_dmm);

/* Replace every entry within STOCK_MATCH_DMM of len_dmm by one new first entry; drop the last when full.
 * A NULL, empty or over-long slug, or a length of 0 or less, is ignored. */
void label_last_record(label_last_t *t, int len_dmm, const char *slug);
