"""Browser export timing tests for the classic shot timeline (index.html, localShotTimeline).

Runs the real export code in local Chrome against synthetic clips made with ffmpeg, then measures
each MP4 frame by frame. Nothing leaves this machine: the page is served from localhost and any
other request fails the run.

Needs: ffmpeg/ffprobe, Python 3 with numpy and playwright, and Chrome (CHROME=/path, default
/usr/bin/google-chrome). Not part of CI (GitHub Actions minutes are kept low); run it by hand:

    python3 tests/export/run_export_tests.py            # full matrix
    python3 tests/export/run_export_tests.py one three  # selected cases
"""
import base64, hashlib, http.server, json, os, pathlib, subprocess, sys, tempfile, threading
import numpy as np
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
CHROME = os.environ.get("CHROME", "/usr/bin/google-chrome")
FRAME = 1 / 30
OUTSIDE = []  # any request that is not this local test page
COLOURS = ["red", "green", "blue", "yellow", "cyan", "magenta", "white", "orange", "purple", "pink"]


def ff(*args):
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *args], check=True)


def make_fixtures(d: pathlib.Path):
    for i, colour in enumerate(COLOURS, 1):
        ff("-f", "lavfi", "-i", f"color=c={colour}:s=1080x1920:r=30:d=1", "-f", "lavfi", "-i", f"sine=f={300 + 50 * i}:d=1",
           "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(d / f"c{i:02d}.mp4"))
    ff("-f", "lavfi", "-i", "color=c=red:s=1080x1920:r=60:d=1", "-f", "lavfi", "-i", "sine=f=500:d=1",
       "-vf", "select='not(mod(n,3))+not(mod(n,5))'", "-fps_mode", "vfr", "-c:v", "libx264", "-pix_fmt", "yuv420p",
       "-c:a", "aac", "-t", "1", str(d / "vfr.mp4"))
    ff("-f", "lavfi", "-i", "color=c=green:s=1920x1080:r=30:d=1", "-f", "lavfi", "-i", "sine=f=600:d=1",
       "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(d / "rot_src.mp4"))
    ff("-display_rotation", "90", "-i", str(d / "rot_src.mp4"), "-c", "copy", str(d / "rotated.mp4"))
    ff("-f", "lavfi", "-i", "color=c=blue:s=1080x1920:r=30:d=1", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
       "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-t", "1", str(d / "silent.mp4"))
    ff("-f", "lavfi", "-i", "color=c=yellow:s=1080x1920:r=30:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-an",
       str(d / "noaudio.mp4"))


def build_harness(d: pathlib.Path):
    src = (ROOT / "index.html").read_text()
    lines = src.split("\n")
    start = next(i for i, l in enumerate(lines) if 'id="shot-timeline"' in l)
    end = next(i for i in range(start, len(lines)) if 'id="shot-status"' in lines[i]) + 1
    a = src.index("(function localShotTimeline(){")
    b = src.index("function upSong()", a)
    (d / "harness.html").write_text(
        "<!doctype html><html><head><meta charset=utf-8></head><body><input type=file id=up-file><input id=up-title>\n"
        + "\n".join(lines[start:end + 1])
        + "\n<script>var videos=[];function $(id){return document.getElementById(id)}</script>\n<script>"
        + src[a:b] + "</script></body></html>")


def measure(path):
    info = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
                                               "format=duration:stream=codec_type,duration", "-of", "json", str(path)]))
    pts = [float(x) for x in subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries",
                                                      "frame=pts_time", "-of", "csv=p=0", str(path)]).split()]
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-vf", "scale=4:4", "-f", "rawvideo", "-pix_fmt", "rgb24",
                          "-fps_mode", "passthrough", "-"], capture_output=True).stdout
    colours = np.frombuffer(raw, np.uint8).reshape(-1, 16, 3).mean(1)
    starts, prev = [], None
    for t, c in zip(pts, colours):
        key = tuple((c > 100).astype(int))
        if key != prev:
            starts.append(round(t, 3)); prev = key
    streams = {s["codec_type"]: float(s.get("duration") or 0) for s in info["streams"]}
    return {"container": float(info["format"]["duration"]), "frames": len(pts), "video": streams.get("video"),
            "audio": streams.get("audio"), "shot_starts": starts}


class Page:
    def __init__(self, browser, base):
        self.pg = browser.new_page(viewport={"width": 390, "height": 844})
        self.pg.on("request", lambda r: None if r.url.startswith((base, "blob:", "data:")) else OUTSIDE.append(r.url))
        self.pg.goto(base + "/harness.html")
        self.pg.evaluate("document.getElementById('shot-timeline').open=true")

    def load(self, files):
        self.pg.set_input_files("#shot-files", [str(f) for f in files])
        self.pg.wait_for_function("!document.getElementById('shot-build').disabled", timeout=30000)

    def status(self):
        return self.pg.inner_text("#shot-status")

    def build(self, timeout=180000):
        self.pg.click("#shot-build")
        self.pg.wait_for_function("document.getElementById('shot-cancel').hidden", timeout=timeout)
        return self.status()

    def output(self, path):
        data = self.pg.evaluate("""async()=>{const v=document.getElementById('shot-preview');if(!v.src||v.hidden)return null;
          const b=new Uint8Array(await (await fetch(v.src)).arrayBuffer());let s='';
          for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)}""")
        if data is None:
            return None
        path.write_bytes(base64.b64decode(data)); return path


def sha(files):
    return {f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in files}


def main(selected):
    results, failures = [], []
    with tempfile.TemporaryDirectory() as tmp:
        d = pathlib.Path(tmp)
        make_fixtures(d); build_harness(d)
        clips = sorted(d.glob("c*.mp4"))
        before = sha(d.glob("*.mp4"))
        handler = lambda *a, **k: http.server.SimpleHTTPRequestHandler(*a, directory=str(d), **k)
        http.server.SimpleHTTPRequestHandler.log_message = lambda *a: None
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_address[1]}"
        cases = {"one": [clips[0]], "three": clips[:3], "ten": clips, "vfr": [d / "vfr.mp4"], "rotated": [d / "rotated.mp4"],
                 "silent": [d / "silent.mp4"], "noaudio": [d / "noaudio.mp4"]}
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox", "--autoplay-policy=no-user-gesture-required"])

            def check(name, ok, detail):
                results.append((name, ok, detail))
                if not ok: failures.append(name)

            for name, files in cases.items():
                if selected and name not in selected: continue
                page = Page(browser, base); page.load(files)
                status = page.build(); out = page.output(d / f"out_{name}.mp4")
                if out is None:
                    check(name, False, status); continue
                m = measure(out)
                expected = len(files) * 1.0
                drift = m["container"] - expected
                labelled = "approximate timing" in status
                # Within one frame, or honestly labelled approximate. Never a silent miss.
                check(name, abs(drift) <= FRAME + 0.001 or labelled, f"drift {drift:+.3f}s frames {m['frames']} audio {m['audio']} "
                      f"shot starts {m['shot_starts'][:4]} | {status}")
                if name == "three":
                    gaps = [round(b - a, 3) for a, b in zip(m["shot_starts"], m["shot_starts"][1:])]
                    check("three: shots in order, each about 1 s", len(m["shot_starts"]) == 3 and all(abs(g - 1) <= 2 * FRAME for g in gaps),
                          f"shot starts {m['shot_starts']}")
                page.pg.close()

            if not selected or "split" in selected:
                page = Page(browser, base); page.load([clips[0]])
                page.pg.get_by_text("Waveform and trim").click()
                page.pg.wait_for_selector("#shot-list input[type=range]", timeout=30000)
                page.pg.evaluate("""()=>{const r=document.querySelector('#shot-list input[type=range]');r.value='0.01';r.dispatchEvent(new Event('input',{bubbles:true}))}""")
                page.pg.get_by_role("button", name="Split at marker").click()
                check("split: refuses a part shorter than one frame", "at least one frame" in page.status(), page.status())
                page.pg.evaluate("""()=>{const r=document.querySelector('#shot-list input[type=range]');r.value='0.1';r.dispatchEvent(new Event('input',{bubbles:true}))}""")
                page.pg.get_by_role("button", name="Split at marker").click()
                status = page.build(); out = page.output(d / "out_split.mp4")
                m = measure(out) if out else {}
                check("split: 0.1 s + 0.9 s parts export", bool(out) and (abs(m["container"] - 1) <= FRAME + 0.001 or "approximate" in status),
                      f"{m} | {status}")
                page.pg.close()

            if not selected or "cancel" in selected:
                page = Page(browser, base); page.load(clips[:3])
                page.pg.click("#shot-build"); page.pg.wait_for_timeout(1200)
                page.pg.click("#shot-cancel")
                page.pg.wait_for_function("document.getElementById('shot-cancel').hidden", timeout=20000)
                st = page.status()
                ok = "stopped" in st and page.pg.evaluate("document.getElementById('shot-use').hidden") and \
                     not page.pg.evaluate("document.getElementById('shot-files').disabled")
                check("cancel: stops, no sequence offered, picker usable again", ok, st)
                page.pg.close()

            browser.close()
        check("no requests leave localhost", not OUTSIDE, ", ".join(OUTSIDE[:5]) or "none")
        server.shutdown()
        check_hashes = sha(f for f in d.glob("*.mp4") if not f.name.startswith("out_"))
        results.append(("source clips unchanged (sha256)", check_hashes == before, f"{len(before)} files"))
        if check_hashes != before: failures.append("hashes")
    for name, ok, detail in results:
        print(("PASS " if ok else "FAIL ") + name + " — " + detail)
    print(f"\n{len(results) - len(failures)} passed, {len(failures)} failed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(set(sys.argv[1:])))
