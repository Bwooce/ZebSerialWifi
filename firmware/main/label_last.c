#include "label_last.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "zpl_units.h"

int label_len_dmm(int length_dots, int dpmm)
{
    if (length_dots <= 0 || dpmm <= 0) return 0;
    return (int)lround(10.0 * zpl_dots_to_mm(length_dots, dpmm));
}

const char *label_last_match(const label_last_t *t, int len_dmm)
{
    if (len_dmm <= 0) return NULL;
    const char *best = NULL;
    int best_diff = STOCK_MATCH_DMM + 1;
    for (int i = 0; i < t->n && i < LAST_MAX; i++) {
        int d = abs((int)t->e[i].len_dmm - len_dmm);
        if (d < best_diff) {
            best_diff = d;
            best = t->e[i].slug;
        }
    }
    return best;
}

void label_last_record(label_last_t *t, int len_dmm, const char *slug)
{
    if (len_dmm <= 0 || len_dmm > UINT16_MAX || !slug || !slug[0] || strlen(slug) > LABEL_SLUG_MAX) return;
    int kept = 0;
    for (int i = 0; i < t->n && i < LAST_MAX; i++) {
        if (abs((int)t->e[i].len_dmm - len_dmm) > STOCK_MATCH_DMM) t->e[kept++] = t->e[i];
    }
    if (kept == LAST_MAX) kept--;
    memmove(&t->e[1], &t->e[0], (size_t)kept * sizeof t->e[0]);
    memset(&t->e[0], 0, sizeof t->e[0]);
    t->e[0].len_dmm = (uint16_t)len_dmm;
    strcpy(t->e[0].slug, slug);
    t->n = (uint8_t)(kept + 1);
}
