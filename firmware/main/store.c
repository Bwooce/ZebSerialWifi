/* The label store: LittleFS on the "storage" partition. See store.h. */
#include "store.h"
#include <dirent.h>
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include "esp_littlefs.h"
#include "esp_log.h"
#include "esp_partition.h"
#include "nvs.h"
#include "settings.h"
#include "store_boot.h"
#include "store_name.h"

static const char *TAG = "store";
static store_state_t s_state = STORE_ABSENT;

static bool partition_present(void)
{
    return esp_partition_find_first(ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_ANY, STORE_PARTITION) != NULL;
}

static esp_err_t mount_store(void)
{
    esp_vfs_littlefs_conf_t conf = {
        .base_path = STORE_MOUNT,
        .partition_label = STORE_PARTITION,
        .format_if_mount_failed = false,
    };
    return esp_vfs_littlefs_register(&conf);
}

/* Deletes every *.tmp in every collection directory: leftovers of an upload that never finished. */
static int sweep_tmp(void)
{
    int removed = 0;
    DIR *root = opendir(STORE_MOUNT);
    if (!root) {
        return 0;
    }
    const size_t suffix_len = strlen(STORE_TMP_SUFFIX);
    struct dirent *c;
    while ((c = readdir(root)) != NULL) {
        if (c->d_type != DT_DIR || !store_collection_ok(c->d_name)) {
            continue;
        }
        char dir[sizeof(STORE_MOUNT) + STORE_NAME_MAX + 1];
        snprintf(dir, sizeof(dir), STORE_MOUNT "/%.*s", STORE_NAME_MAX, c->d_name);
        DIR *d = opendir(dir);
        if (!d) {
            continue;
        }
        struct dirent *e;
        while ((e = readdir(d)) != NULL) {
            size_t n = strlen(e->d_name);
            if (n <= suffix_len || n > STORE_ID_MAX + suffix_len ||
                strcmp(e->d_name + n - suffix_len, STORE_TMP_SUFFIX) != 0) {
                continue;
            }
            char file[sizeof(STORE_MOUNT) + STORE_NAME_MAX + STORE_ID_MAX + sizeof(STORE_TMP_SUFFIX) + 1];
            snprintf(file, sizeof(file), "%s/%.*s", dir, STORE_ID_MAX + (int)suffix_len, e->d_name);
            if (unlink(file) == 0) {
                removed++;
            }
        }
        closedir(d);
    }
    closedir(root);
    return removed;
}

/* Formats the (unmounted) partition, mounts it and sets the flag. Logs one warning on failure. */
static esp_err_t format_mount_flag(void)
{
    esp_err_t err = esp_littlefs_format(STORE_PARTITION);
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "format failed: %s", esp_err_to_name(err));
        return err;
    }
    err = mount_store();
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "mount after format failed: %s", esp_err_to_name(err));
        return err;
    }
    err = settings_set_flag(STORE_FLAG_KEY, true);
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "could not save the format flag: %s", esp_err_to_name(err));
    }
    return err;
}

static void log_ready(const char *what)
{
    size_t total = 0;
    size_t used = 0;
    esp_littlefs_info(STORE_PARTITION, &total, &used);
    ESP_LOGI(TAG, "%s at %s, %u of %u bytes used", what, STORE_MOUNT, (unsigned)used, (unsigned)total);
}

/* The flag as read from NVS: any stored value counts as present. */
static store_flag_t read_flag(esp_err_t *err)
{
    bool flag = false;
    *err = settings_read_flag(STORE_FLAG_KEY, &flag);
    if (*err == ESP_OK) {
        return flag ? STORE_FLAG_ON : STORE_FLAG_OFF;
    }
    return *err == ESP_ERR_NVS_NOT_FOUND ? STORE_FLAG_ABSENT : STORE_FLAG_UNREADABLE;
}

void store_init(void)
{
    bool part = partition_present();
    /* mount first; the flag matters only to what follows (store_boot_action) */
    esp_err_t merr = part ? mount_store() : ESP_ERR_NOT_FOUND;
    esp_err_t ferr = ESP_OK;
    store_flag_t flag = part ? read_flag(&ferr) : STORE_FLAG_ABSENT;
    switch (store_boot_action(part, merr == ESP_OK, flag)) {
    case STORE_BOOT_ABSENT:
        s_state = STORE_ABSENT;
        ESP_LOGW(TAG, "no %s partition, label storage is off", STORE_PARTITION);
        return;
    case STORE_BOOT_USE:
    case STORE_BOOT_USE_SET_FLAG: {
        s_state = STORE_READY;
        int removed = sweep_tmp();
        if (flag != STORE_FLAG_ON) {
            esp_err_t err = settings_set_flag(STORE_FLAG_KEY, true);
            if (err != ESP_OK) {
                ESP_LOGW(TAG, "could not save the format flag: %s", esp_err_to_name(err));
            }
        }
        ESP_LOGI(TAG, "%d temporary files removed", removed);
        log_ready("mounted");
        return;
    }
    case STORE_BOOT_LEAVE_FAILED:
        s_state = STORE_FAILED;
        if (flag == STORE_FLAG_UNREADABLE) {
            ESP_LOGW(TAG, "mount failed: %s and the format flag could not be read: %s; nothing formatted",
                     esp_err_to_name(merr), esp_err_to_name(ferr));
        } else {
            ESP_LOGW(TAG, "mount failed: %s; label storage is off until it is erased", esp_err_to_name(merr));
        }
        return;
    case STORE_BOOT_FORMAT:
        break;
    }
    ESP_LOGI(TAG, "first use, formatting %s", STORE_PARTITION);
    if (format_mount_flag() != ESP_OK) {
        if (esp_littlefs_mounted(STORE_PARTITION)) {
            esp_vfs_littlefs_unregister(STORE_PARTITION);
        }
        s_state = STORE_FAILED;
        return;
    }
    s_state = STORE_READY;
    log_ready("formatted and mounted");
}

store_state_t store_state(void)
{
    return s_state;
}

esp_err_t store_erase(void)
{
    if (!partition_present()) {
        s_state = STORE_ABSENT;
        return ESP_ERR_NOT_FOUND;
    }
    s_state = STORE_FAILED;  /* nothing may see READY while the store is unmounted */
    if (esp_littlefs_mounted(STORE_PARTITION)) {
        esp_err_t uerr = esp_vfs_littlefs_unregister(STORE_PARTITION);
        if (uerr != ESP_OK) {
            ESP_LOGW(TAG, "unmount failed: %s", esp_err_to_name(uerr));
            return uerr;
        }
    }
    esp_err_t err = format_mount_flag();
    if (err != ESP_OK) {
        if (esp_littlefs_mounted(STORE_PARTITION)) {
            esp_vfs_littlefs_unregister(STORE_PARTITION);
        }
        return err;
    }
    s_state = STORE_READY;
    ESP_LOGI(TAG, "erased and mounted at %s", STORE_MOUNT);
    return ESP_OK;
}

bool store_usage(size_t *total, size_t *used)
{
    if (s_state != STORE_READY) {
        return false;
    }
    return esp_littlefs_info(STORE_PARTITION, total, used) == ESP_OK;
}

bool store_path(char *path, size_t len, const char *coll, const char *id, bool tmp, bool mk)
{
    if (!store_collection_ok(coll) || !store_id_ok(id)) {
        return false;
    }
    int n = snprintf(path, len, STORE_MOUNT "/%s/%s%s", coll, id, tmp ? STORE_TMP_SUFFIX : "");
    if (n < 0 || (size_t)n >= len) {
        return false;
    }
    if (mk) {
        char dir[sizeof(STORE_MOUNT) + STORE_NAME_MAX + 2];
        snprintf(dir, sizeof(dir), STORE_MOUNT "/%s", coll);
        if (mkdir(dir, 0777) != 0 && errno != EEXIST) {
            return false;
        }
    }
    return true;
}
