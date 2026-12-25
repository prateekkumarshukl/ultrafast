# Test media fixture

`fixtures/sample-av.mkv` is a three-second synthetic test clip generated from FFmpeg's `testsrc` and `sine` sources. It contains H.264 video (640x360) and AAC audio. It is included for local FFmpeg/FFprobe smoke testing and does not contain third-party copyrighted footage.

To inspect:
```bash
ffprobe -v error -show_streams tests/fixtures/sample-av.mkv
```

To verify stream-copy remux:
```bash
ffmpeg -hide_banner -loglevel error -y -i tests/fixtures/sample-av.mkv -map 0:v? -map 0:a? -c copy -f matroska /tmp/remux-check.mkv
ffprobe -v error -show_entries stream=codec_type -of csv=p=0 /tmp/remux-check.mkv
```
