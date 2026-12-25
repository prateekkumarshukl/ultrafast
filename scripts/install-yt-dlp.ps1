# Legacy helper retained for users managing their own global Python installation.
$ErrorActionPreference = "Stop"
python -m pip install --upgrade "yt-dlp[default]"
yt-dlp --version
