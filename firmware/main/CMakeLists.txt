idf_component_register(
    SRCS "main.c" "board.c" "settings.c" "zpl_status.c" "urlcodec.c" "netcfg.c"
         "printer_link.c" "bridge.c" "wifi_prov.c" "dns_hijack.c" "web.c"
         "log_line.c" "remote_log.c" "test_label.c" "ota.c" "temp_alarm.c" "temp_mon.c"
         "store_name.c" "store.c" "label_last.c" "label_pages.c"
    INCLUDE_DIRS "."
    EMBED_FILES "icons/favicon.ico" "icons/apple-touch-icon.png"
    PRIV_REQUIRES esp_driver_gpio esp_driver_uart esp_driver_tsens nvs_flash esp_wifi esp_netif esp_event
                  esp_http_server esp_timer esp_app_format lwip esp_ringbuf app_update bootloader_support
                  littlefs esp_partition
)

# Label pages: each file in pages/ is gzipped at build time (reproducible: no timestamp, fixed level) and embedded.
# The embedded symbol names come from the file name, e.g. _binary_kit_js_gz_start.
set(PAGE_SOURCES designer.html kit.js)
set(PAGE_GZ "")
foreach(page ${PAGE_SOURCES})
    set(src "${CMAKE_CURRENT_SOURCE_DIR}/pages/${page}")
    set(gz "${CMAKE_CURRENT_BINARY_DIR}/${page}.gz")
    add_custom_command(
        OUTPUT "${gz}"
        COMMAND ${PYTHON} -c "import gzip,sys; open(sys.argv[2],'wb').write(gzip.compress(open(sys.argv[1],'rb').read(), 9, mtime=0))" "${src}" "${gz}"
        DEPENDS "${src}"
        VERBATIM)
    target_add_binary_data(${COMPONENT_LIB} "${gz}" BINARY DEPENDS "${gz}")
    list(APPEND PAGE_GZ "${gz}")
endforeach()
set_property(DIRECTORY APPEND PROPERTY ADDITIONAL_CLEAN_FILES ${PAGE_GZ})
