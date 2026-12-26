"""
Development tool: joins a few stretches of recorded clips into one webcam-shaped video
(4:3, head and shoulders), to be played through the app with THREE_YAWNS_CLIP.

    python3 tools/take/build_clip.py <spec.json> <out.mp4>

Each stretch is cropped around the face so that it is framed the way a laptop camera would
frame it: eyes a bit above the middle, shoulders and some chest in view. Where the face is
comes from the SDK's own landmarks for that clip (tools/sdk-landmarks.cjs). Nothing is sped
up, slowed down or retouched: only cropped, scaled and joined with plain cuts.

spec.json:
{
  "size": [960, 720],
  "eye_share": 0.13,          outer eye corner to outer eye corner, as a share of the picture's width
  "eyes_at": 0.38,            how far down the picture the eyes sit
  "segments": [
    { "file": "clip.mp4", "landmarks": "clip.jsonl", "from": 2.0, "to": 12.5, "note": "yawn" }
  ]
}

Writes <out.mp4> and <out>.json (where each stretch starts in the joined video, and its crop).
"""
import json
import statistics
import subprocess
import sys
import tempfile
from pathlib import Path

FFMPEG = "/opt/homebrew/bin/ffmpeg"
FFPROBE = "/opt/homebrew/bin/ffprobe"
LEFT_EYE, RIGHT_EYE = "33", "263"


def size_of(path: str) -> tuple[int, int]:
    out = subprocess.run(
        [FFPROBE, "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", path],
        capture_output=True, text=True, check=True,
    ).stdout.strip()
    w, h = out.split(",")[:2]
    return int(w), int(h)


def face_box(landmarks: str, start: float, end: float) -> tuple[float, float, float]:
    """Median eye centre (x, y) and eye-corner distance, in the clip's own pixels."""
    xs, ys, ds = [], [], []
    for line in Path(landmarks).read_text().splitlines():
        if not line:
            continue
        row = json.loads(line)
        if not row.get("p") or not (start * 1000 <= row["t"] <= end * 1000):
            continue
        (lx, ly), (rx, ry) = row["p"][LEFT_EYE], row["p"][RIGHT_EYE]
        xs.append((lx + rx) / 2)
        ys.append((ly + ry) / 2)
        ds.append(((lx - rx) ** 2 + (ly - ry) ** 2) ** 0.5)
    if len(ds) < 10:
        raise SystemExit(f"{landmarks}: fewer than 10 face frames between {start} and {end} s")
    return statistics.median(xs), statistics.median(ys), statistics.median(ds)


def main() -> None:
    spec_path, out = sys.argv[1], sys.argv[2]
    spec = json.loads(Path(spec_path).read_text())
    out_w, out_h = spec.get("size", [960, 720])
    eye_share = spec.get("eye_share", 0.13)
    eyes_at = spec.get("eyes_at", 0.38)
    parts, report, at = [], [], 0.0
    with tempfile.TemporaryDirectory() as tmp:
        for i, seg in enumerate(spec["segments"]):
            src_w, src_h = size_of(seg["file"])
            cx, cy, d = face_box(seg["landmarks"], seg["from"], seg["to"])
            w = min(d / seg.get("eye_share", eye_share), src_w, src_h * out_w / out_h)
            h = w * out_h / out_w
            x = min(max(cx - w / 2, 0), src_w - w)
            y = min(max(cy - seg.get("eyes_at", eyes_at) * h, 0), src_h - h)
            crop = [int(round(v / 2) * 2) for v in (w, h, x, y)]
            part = str(Path(tmp) / f"part{i}.mp4")
            subprocess.run(
                [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-ss", str(seg["from"]), "-to", str(seg["to"]), "-i", seg["file"],
                 "-vf", f"crop={crop[0]}:{crop[1]}:{crop[2]}:{crop[3]},scale={out_w}:{out_h}:flags=lanczos,fps=30,format=yuv420p",
                 "-an", "-c:v", "libx264", "-crf", "14", "-preset", "medium", part],
                check=True,
            )
            length = seg["to"] - seg["from"]
            report.append({
                "file": Path(seg["file"]).name, "note": seg.get("note", ""), "from": seg["from"], "to": seg["to"],
                "starts_at": round(at, 3), "length": round(length, 3), "crop": crop,
                "eye_share": round(d / crop[0], 3), "upscaled": round(out_w / crop[0], 2),
            })
            at += length
            parts.append(part)
        listing = Path(tmp) / "parts.txt"
        listing.write_text("".join(f"file '{p}'\n" for p in parts))
        subprocess.run(
            [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(listing),
             "-c:v", "libx264", "-crf", "14", "-preset", "medium", "-pix_fmt", "yuv420p", "-r", "30", "-movflags", "+faststart", out],
            check=True,
        )
    Path(out).with_suffix(".json").write_text(json.dumps({"seconds": round(at, 3), "size": [out_w, out_h], "segments": report}, indent=1))
    for r in report:
        print(f"{r['starts_at']:6.1f}s  {r['length']:5.1f}s  {r['file']}  crop {r['crop']}  eyes {r['eye_share']:.3f} of width  upscaled x{r['upscaled']}  {r['note']}")
    print(f"wrote {out}: {at:.1f} s")


if __name__ == "__main__":
    main()
