#include "label_pages.h"

#include <string.h>
#include "esp_log.h"
#include "nvs.h"
#include "settings.h"

#define LAST_KEY "lbl_last"

static const char *TAG = "label_pages";

static const label_page_t s_pages[] = {
    {.slug = "designer", .title = "Designer", .general = true},
    {.slug = "cable", .title = "Cable flags", .general = false},
};

const label_page_t *label_pages(size_t *n)
{
    *n = sizeof(s_pages) / sizeof(s_pages[0]);
    return s_pages;
}

const label_page_t *label_page_find(const char *slug)
{
    if (!slug) {
        return NULL;
    }
    for (size_t i = 0; i < sizeof(s_pages) / sizeof(s_pages[0]); i++) {
        if (strcmp(s_pages[i].slug, slug) == 0) {
            return &s_pages[i];
        }
    }
    return NULL;
}

const label_page_t *label_page_general(void)
{
    for (size_t i = 0; i < sizeof(s_pages) / sizeof(s_pages[0]); i++) {
        if (s_pages[i].general) {
            return &s_pages[i];
        }
    }
    return &s_pages[0];
}

esp_err_t label_last_get(label_last_t *out)
{
    label_last_t t;
    size_t len = sizeof(t);
    memset(out, 0, sizeof(*out));
    /* The stored bytes are not trusted: a wrong size is rejected, and n and the slugs are forced into range. */
    esp_err_t err = settings_read_blob(LAST_KEY, &t, &len);
    if (err == ESP_ERR_NVS_NOT_FOUND || (err == ESP_ERR_NVS_INVALID_LENGTH) || (err == ESP_OK && len != sizeof(t))) {
        return ESP_ERR_NOT_FOUND;
    }
    if (err != ESP_OK) {
        return err;
    }
    if (t.n > LAST_MAX) {
        t.n = LAST_MAX;
    }
    for (int i = 0; i < LAST_MAX; i++) {
        t.e[i].slug[LABEL_SLUG_MAX] = '\0';
    }
    *out = t;
    return ESP_OK;
}

void label_last_put(const label_last_t *t)
{
    esp_err_t err = settings_write_blob(LAST_KEY, t, sizeof(*t));
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "cannot save the last-used table: %s", esp_err_to_name(err));
    }
}
