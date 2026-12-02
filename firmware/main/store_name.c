#include "store_name.h"

#include <string.h>

static bool is_lower_digit_dash(char ch)
{
    return (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == '-';
}

static bool is_id_char(char ch)
{
    return is_lower_digit_dash(ch) || (ch >= 'A' && ch <= 'Z') || ch == '_';
}

static bool collection_n(const char *s, size_t n)
{
    if (n < 1 || n > STORE_NAME_MAX) {
        return false;
    }
    for (size_t k = 0; k < n; k++) {
        if (!is_lower_digit_dash(s[k])) {
            return false;
        }
    }
    return true;
}

static bool id_n(const char *s, size_t n)
{
    if (n < 1 || n > STORE_ID_MAX) {
        return false;
    }
    for (size_t k = 0; k < n; k++) {
        if (!is_id_char(s[k])) {
            return false;
        }
    }
    return true;
}

bool store_collection_ok(const char *s)
{
    return s != NULL && collection_n(s, strlen(s));
}

bool store_id_ok(const char *s)
{
    return s != NULL && id_n(s, strlen(s));
}

bool store_split_path(const char *path, char coll[STORE_NAME_MAX + 1], char id[STORE_ID_MAX + 1])
{
    if (path == NULL) {
        return false;
    }
    const char *slash = strchr(path, '/');
    size_t clen = slash ? (size_t)(slash - path) : strlen(path);
    if (!collection_n(path, clen)) {
        return false;
    }
    size_t ilen = 0;
    if (slash) {
        ilen = strlen(slash + 1);
        if (!id_n(slash + 1, ilen)) {
            return false; /* also rejects a third segment, as '/' is not an id character */
        }
    }
    memcpy(coll, path, clen);
    coll[clen] = '\0';
    if (slash) {
        memcpy(id, slash + 1, ilen);
    }
    id[ilen] = '\0';
    return true;
}
