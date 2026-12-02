## Why

Label pages are what the bridge is used for day to day, yet they live outside it. The cable flag page is a file
opened from disk, and the label designer is a file that was never in this repository. Each needs the bridge's address
typed in, each keeps its settings in one browser on one computer, and a Mac browser needs Local Network access to
reach the bridge at all. Meanwhile the bridge's own address opens on Status, a page that is rarely the reason for the
visit.

Serving the label pages from the bridge removes the address, the cross-origin limits and the per-browser memory. It
also lets the bridge open the page that suits the labels loaded in the printer, because it already reads the
printer's measured label length.

## What Changes

- The bridge serves label pages itself, under `/labels/`. Two to start with: the Designer (general purpose) and Cable
  flags (a specialty page). More specialty pages are expected later; adding one is one HTML file and one line in a
  page table.
- On a configured bridge, `GET /` goes to a label page: the page last printed from on the label stock the printer
  reports, or the Designer when that stock has not been seen or the printer has not answered. The Status page moves
  to `/status`. On the setup access point `/` still shows the Wi-Fi setup page.
- Designs, stock presets, per-page settings and the "last page per stock" memory are kept on the bridge, so every
  device that opens the bridge sees the same thing.
- **BREAKING (flash layout):** the partition table changes to two 0x1A0000 app slots and a 0xA0000 `storage`
  partition. Each bridge needs one USB flash to take it. NVS keeps its offset and size, so the Wi-Fi network and the
  bridge settings survive. A bridge that takes this firmware over the air without the USB flash keeps working, with
  saving switched off.
- The Designer starts with a neutral starter design. No shop's price tag or logo is built in.
- `tools/cable-labels.html` moves into the firmware's page folder and is no longer a file opened from disk.
  `POST /pstprnt` stays open to pages from any site, so a page kept on a computer can still print.
- Label pages arrive with the firmware image, so a new or changed page is an ordinary OTA update.

## Impact

- Firmware: `partitions.csv`, `sdkconfig.defaults`, `main/CMakeLists.txt`, `main/idf_component.yml`, `web.c`,
  `printer_link.c` (reading the printer's configuration without a web request), new modules for the store, the page table and the last-used memory, new `main/pages/` folder. New host tests for the
  pure parts.
- Tools and CI: `tools/check_page_js.py` and `.github/workflows/ci.yml` (page paths, the slot size in the size
  report).
- Documents: `README.md` (label pages, the one-off USB flash), `AGENTS.md` and `openspec/config.yaml` (slot size,
  repository map, components).
- Specs:
  - `web-ui`: route table and handler limit, `/` and `/status`, navigation.
  - `ota-updates`: slot offsets and size, first flash over USB.
  - `printer-link`: when the printer's configuration is read.
  - `cable-label-page`: served by the bridge, no address field, resolution from the printer, settings on the bridge.
  - New `label-pages`: the page table, the shared kit, choosing the page for `/`, the last-used memory.
  - New `label-store`: the storage partition and the store API.
  - New `label-designer-page`: the Designer.
