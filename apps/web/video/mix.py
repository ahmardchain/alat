"""
Mix the voice-over into the recorded video and write captions.

  python3 apps/web/video/mix.py durations <audio-dir>            -> <audio-dir>/durations.json
  python3 apps/web/video/mix.py mix <audio-dir> <out-dir> <out.mp4>

Audio files are <audio-dir>/<line id>.mp3 (l01.mp3 ...). timeline.json comes from record.mjs.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg

FF = imageio_ffmpeg.get_ffmpeg_exe()


def duration(path: Path) -> float:
    out = subprocess.run([FF, "-hide_banner", "-i", str(path)], capture_output=True, text=True).stderr
    h, m, s = re.search(r"Duration: (\d+):(\d+):([\d.]+)", out).groups()
    return int(h) * 3600 + int(m) * 60 + float(s)


def srt_time(t: float) -> str:
    ms = int(round(t * 1000))
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"


def cmd_durations(audio: Path) -> None:
    d = {p.stem: round(duration(p), 3) for p in sorted(audio.glob("l*.mp3"))}
    (audio / "durations.json").write_text(json.dumps(d, indent=2))
    print(json.dumps(d), "total", round(sum(d.values()), 1))


def cmd_mix(audio: Path, out_dir: Path, out_mp4: Path) -> None:
    tl = json.loads((out_dir / "timeline.json").read_text())
    lines = tl["lines"]
    inputs = ["-i", tl["video"]]
    parts = []
    for n, l in enumerate(lines, start=1):
        inputs += ["-i", str(audio / f"{l['id']}.mp3")]
        delay = int(l["start"] * 1000)
        parts.append(f"[{n}:a]adelay={delay}|{delay},aformat=channel_layouts=stereo[a{n}]")
    mix = "".join(f"[a{n}]" for n in range(1, len(lines) + 1))
    graph = ";".join(parts) + f";{mix}amix=inputs={len(lines)}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=44100[aout]"
    subprocess.run(
        [FF, "-y", "-hide_banner", "-loglevel", "error", *inputs, "-filter_complex", graph,
         "-map", "0:v", "-map", "[aout]", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
         "-r", "30", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-shortest", str(out_mp4)],
        check=True,
    )
    srt = []
    for n, l in enumerate(lines, start=1):
        srt += [str(n), f"{srt_time(l['start'])} --> {srt_time(l['start'] + l['duration'])}", l["text"], ""]
    out_mp4.with_suffix(".srt").write_text("\n".join(srt))
    print("wrote", out_mp4, "and", out_mp4.with_suffix(".srt"), "length", round(duration(out_mp4), 1), "s")


if __name__ == "__main__":
    if sys.argv[1] == "durations":
        cmd_durations(Path(sys.argv[2]))
    else:
        cmd_mix(Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4]))
