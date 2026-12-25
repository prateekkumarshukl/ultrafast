#!/usr/bin/env bash
set -euo pipefail
python3 -m pip install --user --upgrade 'yt-dlp[default]'
yt-dlp --version
