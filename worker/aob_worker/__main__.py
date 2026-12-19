"""python -m aob_worker <command> ...   (run with --help for the list)"""
import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent


def main(argv=None):
    ap = argparse.ArgumentParser(prog="aob_worker")
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("analyze", help="Read a clip: faces, cuts, pauses, beats, loudness")
    a.add_argument("clip"); a.add_argument("-o", "--out", default="out")
    b = sub.add_parser("behind", help="Big word truly behind the head")
    b.add_argument("clip"); b.add_argument("word"); b.add_argument("-o", "--out", default="out/behind.mp4")
    b.add_argument("--start", type=float, default=0.0); b.add_argument("--end", type=float, default=3.0)
    r = sub.add_parser("resolve", help="DaVinci Resolve timeline (FCPXML) with pauses cut and markers")
    r.add_argument("clip"); r.add_argument("-o", "--out", default="out/timeline.fcpxml")
    r.add_argument("--hook", default=None)
    t = sub.add_parser("title3d", help="Blender 3D hook title as a see-through .mov")
    t.add_argument("text"); t.add_argument("-o", "--out", default="out/title3d.mov")
    q = sub.add_parser("fx-quote", help="Price of a paid effect (spends nothing)")
    q.add_argument("provider", choices=["runway", "higgsfield"]); q.add_argument("model")
    q.add_argument("seconds", type=float); q.add_argument("prompt"); q.add_argument("--source")
    args = ap.parse_args(argv)

    if args.cmd == "analyze":
        from .analyze import analyze
        res = analyze(args.clip, args.out)
        print(json.dumps({k: res[k] for k in ("video", "captionZone", "hints", "tools")}, indent=2))
    elif args.cmd == "behind":
        from .behind import behind_the_head
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        print(behind_the_head(args.clip, args.word, args.out, args.start, args.end))
    elif args.cmd == "resolve":
        from .analyze import analyze
        from .resolve_export import write_fcpxml
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        print(write_fcpxml(analyze(args.clip), args.clip, args.out, hook=args.hook))
    elif args.cmd == "title3d":
        exe = shutil.which("blender")
        if not exe:
            sys.exit("Blender isn't installed on this machine.")
        frames = Path(args.out).with_suffix("") / "f_"
        frames.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run([exe, "-b", "-P", str(HERE / "blender" / "title3d.py"), "--", "--text", args.text,
                        "--out", str(frames)], check=True)
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-framerate", "30", "-i", f"{frames}%04d.png",
                        "-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le", args.out], check=True)
        print(args.out)
    elif args.cmd == "fx-quote":
        from .paid_fx import quote
        print(json.dumps(quote(args.provider, args.model, args.seconds, args.prompt, args.source), indent=2))


if __name__ == "__main__":
    main()
