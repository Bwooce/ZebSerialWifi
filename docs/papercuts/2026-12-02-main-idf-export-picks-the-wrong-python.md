# The ESP-IDF export script fails, then picks a different Python from the build folder's

- Date: 2026-12-02
- Agent: main
- Seen before: no

What happened: on Shed-Air, `. ~/esp/esp-idf-v6.1/export.sh` failed with "Python 3.10+ is not installed" because the
tool shell's `python3` is `/usr/bin/python3` (3.9.6). With `/opt/homebrew/bin` first on PATH it chose Python 3.15,
and `idf.py build` then refused: the build folder had been configured with the `idf6.1_py3.14_env` environment.
Workaround: `export PATH=/opt/homebrew/bin:$PATH IDF_PYTHON_ENV_PATH=$HOME/.espressif/python_env/idf6.1_py3.14_env`
before sourcing `export.sh`.
Suggested fix: say this beside the export line in AGENTS.md, or remove the unused 3.15 environment, or reconfigure
the build folder once with the Python that Homebrew now makes the default.
