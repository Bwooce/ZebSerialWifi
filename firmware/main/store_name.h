#pragma once
/*
 * Names in the label store: a collection name and an item id. Pure functions, no ESP-IDF, so the host tests cover them.
 * The rules keep a name from ever reaching outside its collection (no '.', '/' or '%').
 */
#include <stdbool.h>

#define STORE_NAME_MAX 16
#define STORE_ID_MAX 32

/* 1..STORE_NAME_MAX of a-z 0-9 - */
bool store_collection_ok(const char *s);

/* 1..STORE_ID_MAX of A-Z a-z 0-9 _ - */
bool store_id_ok(const char *s);

/* path is what follows "/api/store/", with the query already removed. Fills id with "" for a collection path.
 * False for anything else, including a trailing slash, a third segment and any '%'. */
bool store_split_path(const char *path, char coll[STORE_NAME_MAX + 1], char id[STORE_ID_MAX + 1]);
