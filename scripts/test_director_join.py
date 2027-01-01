#!/usr/bin/env python3
"""Joining several uploaded clips into one source (owner, 2026-12-19)."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ["DIRECTOR_RENDER_URL"] = "https://example.invalid/functions/v1/aob-director-render"
os.environ["DIRECTOR_RENDER_TOKEN"] = "synthetic-test-token"

import director_join  # noqa: E402
import render_director_jobs as worker  # noqa: E402


def make(path, size, seconds, audio=True, rotate=None):
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc=size={size}:rate=24:duration={seconds}"]
    if audio:
        cmd += ["-f", "lavfi", "-i", f"sine=frequency=330:duration={seconds}"]
    cmd += ["-c:v", "libx264", "-pix_fmt", "yuv420p"]
    if audio:
        cmd += ["-c:a", "aac"]
    if rotate is None:
        subprocess.run(cmd + [path], check=True)
        return
    raw = path + ".raw.mov"  # a phone clip: stored sideways, shown upright by its rotation flag
    subprocess.run(cmd + [raw], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-display_rotation", str(rotate), "-i", raw, "-c", "copy", path], check=True)
    os.remove(raw)


def probe(path):
    return json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height,avg_frame_rate,nb_frames:format=duration",
        "-of", "json", path], text=True))


def main():
    with tempfile.TemporaryDirectory() as td:
        a = os.path.join(td, "a.mov")
        b = os.path.join(td, "b.mp4")
        c = os.path.join(td, "c.mov")
        make(a, "540x960", 2)                  # vertical with sound: sets the size
        make(b, "1280x720", 1.5, audio=False)  # sideways, no sound: padded, silent track added
        make(c, "960x540", 1, rotate=90)       # phone rotation flag
        out = director_join.join_clips([a, b, c], os.path.join(td, "joined.mp4"), td)
        info = probe(out)
        video = next(s for s in info["streams"] if s["codec_type"] == "video")
        audio = [s for s in info["streams"] if s["codec_type"] == "audio"]
        duration = float(info["format"]["duration"])
        assert (video["width"], video["height"]) == (540, 960), video
        num, den = (int(x) for x in video["avg_frame_rate"].split("/"))
        assert 29.5 <= num / den <= 30.5, video
        assert abs(int(video["nb_frames"]) - 135) <= 3, video  # 4.5 s at 30 fps
        assert len(audio) == 1, "joined clip must keep one audio track"
        assert abs(duration - 4.5) < 0.35, duration
        assert sorted(os.listdir(td)) == ["a.mov", "b.mp4", "c.mov", "joined-parts.txt", "joined.mp4", "joined.mp4.clips.json"], os.listdir(td)
        spots = director_join.clips_of(out)
        assert len(spots) == 3 and spots[0]["start"] == 0 and spots[1]["start"] == spots[0]["end"] and abs(spots[2]["end"] - duration) < 0.2, spots
        assert director_join.clips_of(None) == [] == director_join.clips_of(a)
        print(f"join_clips: 3 clips -> 540x960 @30fps, {duration:.2f}s, audio kept")

        # Long videos: the copies share one budget, and each upload goes as soon as it is converted.
        real, seen = director_join.seconds_of, []
        try:
            director_join.seconds_of = lambda path: 1.0
            top = lambda total: int(director_join.work_rate(a, total)[1][:-1])
            assert top(0) == top(30) == 16 and top(272) == 11 and top(5000) == 8, [top(n) for n in (0, 30, 272, 5000)]
        finally:
            director_join.seconds_of = real
        work = tempfile.mkdtemp(dir=td)
        whole = director_join.normalize
        director_join.normalize = lambda *args: (whole(*args), seen.append(sorted(f for f in os.listdir(work) if f.startswith("part-"))))
        try:
            director_join.join_from_urls([a, b, c], work, shutil.copyfile)
        finally:
            director_join.normalize = whole
        assert seen == [["part-01"], ["part-02"], ["part-03"]], seen  # fetched one at a time
        assert sorted(os.listdir(work)) == ["joined-parts.txt", "joined-source.mp4", "joined-source.mp4.clips.json"], os.listdir(work)
        shutil.rmtree(work)
        print("long joins: one size budget, uploads deleted as they are converted")

        # A clip too big to keep here is converted straight from its address, and the others are fetched as always.
        import http.server
        import re
        import threading

        class Files(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                data = open(os.path.join(td, self.path[1:]), "rb").read()
                span = re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range") or "")
                first, last = (int(span[1]), int(span[2] or len(data) - 1)) if span else (0, len(data) - 1)
                self.send_response(206 if span else 200)
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Length", str(last - first + 1))
                if span:
                    self.send_header("Content-Range", f"bytes {first}-{last}/{len(data)}")
                self.end_headers()
                try:
                    self.wfile.write(data[first:last + 1])
                except OSError:
                    pass

            def log_message(self, *args):
                pass
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Files)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        urls = [f"http://127.0.0.1:{server.server_port}/{name}" for name in ("a.mov", "b.mp4", "c.mov")]
        limit, fetched, work = director_join.HUGE_MB, [], tempfile.mkdtemp(dir=td)
        try:
            assert not director_join.huge(urls[0]) and not director_join.huge(a)
            director_join.HUGE_MB = (os.path.getsize(a) - 1) / 1_000_000  # only the first is too big
            assert [director_join.huge(u) for u in urls] == [os.path.getsize(x) >= os.path.getsize(a) for x in (a, b, c)]
            get = lambda url, target: (fetched.append(url), worker.download(url, target))
            joined_far = director_join.join_from_urls(urls, work, get)
        finally:
            director_join.HUGE_MB = limit
            server.shutdown()
        assert urls[0] not in fetched and abs(float(probe(joined_far)["format"]["duration"]) - 4.5) < 0.35, fetched
        assert not [f for f in os.listdir(work) if f.startswith("part-")], os.listdir(work)
        shutil.rmtree(work)
        print("a very large clip is converted as it arrives, never kept")

        assert director_join.display_size(c) == (540, 960), director_join.display_size(c)
        try:
            director_join.join_clips([a], os.path.join(td, "x.mp4"), td)
            raise AssertionError("one clip must be refused")
        except ValueError:
            pass

        # The worker joins once per video, uploads the joined file, and reuses it for the other versions.
        uploads, downloads = [], []
        real_download, real_upload = worker.download, worker.upload
        try:
            worker.download = lambda url, target: (downloads.append(url), shutil.copyfile(url, target))
            worker.upload = lambda url, path: uploads.append((url, os.path.getsize(path)))
            joined, join_dir = {}, tempfile.mkdtemp(dir=td)
            job = {"content_video_id": "v1", "source": {"url": None, "join": {"parts": [a, b], "uploadUrl": "slot"}}}
            first, second = os.path.join(td, "s1.mp4"), os.path.join(td, "s2.mp4")
            worker.get_source(job, first, joined, join_dir)
            worker.get_source(job, second, joined, join_dir)
            assert downloads == [a, b], downloads
            assert len(uploads) == 1 and uploads[0][0] == "slot" and uploads[0][1] > 0, uploads
            assert os.path.getsize(first) == os.path.getsize(second) > 0
            # Saving the joined file failed once: the next version saves it with its own link, without joining again.
            again, calls = {"content_video_id": "v3", "source": {"url": None, "join": {"parts": [a, b], "uploadUrl": "old"}}}, len(downloads)
            keep = worker.upload

            def refuse(url, path):
                raise RuntimeError("link expired")
            worker.upload = refuse
            try:
                worker.get_source(again, first, joined, join_dir)
                raise AssertionError("a file that was not saved must be reported")
            except RuntimeError:
                pass
            worker.upload = keep
            again["source"]["join"]["uploadUrl"] = "new"
            worker.get_source(again, second, joined, join_dir)
            assert len(downloads) == calls + 2, "the clips were joined a second time"
            assert len(uploads) == 2 and uploads[-1][0] == "new", uploads
            # Once it is saved the queue sends its address. The copy still here is used: two would be twice the memory.
            saved, calls = {"content_video_id": "v3", "source": {"url": "https://x.test/object/new?token=2"}}, len(downloads)
            os.remove(second)
            worker.get_source(saved, second, joined, join_dir)
            assert len(downloads) == calls and os.path.samefile(second, joined["v3"]), downloads
            try:  # another file, such as a graded copy, is fetched
                worker.get_source({**saved, "source": {"url": "/nowhere/graded-1.mp4"}}, os.path.join(td, "s4.mp4"), joined, join_dir)
                raise AssertionError("another file was taken for the one that is here")
            except OSError:
                assert len(downloads) == calls + 1
            plain = os.path.join(td, "s3.mp4")
            worker.get_source({"content_video_id": "v2", "source": {"url": a}}, plain, joined, join_dir)
            assert downloads[-1] == a and len(uploads) == 2
        finally:
            worker.download, worker.upload = real_download, real_upload
        # One very large clip gets a lighter copy at its own frame rate, made once; a failure keeps the clip.
        big, limit, fetched = os.path.join(td, "big.mp4"), director_join.WORK_MB, []
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=2160x3840:r=24:d=2,noise=alls=40:allf=t", "-f", "lavfi", "-i",
                        "sine=d=2", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "10", "-pix_fmt", "yuv420p", "-c:a", "aac", big], check=True)
        director_join.WORK_MB, download, normalize = 1, worker.download, director_join.normalize
        worker.download = lambda url, target: (fetched.append(url), shutil.copyfile(url, target))
        try:
            paths = [os.path.join(td, f"light{n}.mp4") for n in range(3)]
            for path in paths[:2]:
                worker.get_source({"content_video_id": "v9", "source": {"url": big}}, path, joined, join_dir)
            assert fetched == [big] and os.path.getsize(paths[0]) == os.path.getsize(paths[1]) < os.path.getsize(big), fetched
            assert director_join.display_size(paths[0]) == (1080, 1920) and worker.output_rate(paths[0], 1.0) == 24
            assert abs(director_join.seconds_of(paths[0]) - 2) < 0.1 and director_join.has_audio(paths[0])
            def broken(*args):
                raise subprocess.CalledProcessError(1, "ffmpeg", stderr="no")
            director_join.normalize = broken
            worker.get_source({"content_video_id": "v10", "source": {"url": big}}, paths[2], joined, join_dir)
            assert os.path.getsize(paths[2]) == os.path.getsize(big)
        finally:
            director_join.WORK_MB, worker.download, director_join.normalize = limit, download, normalize
        print("get_source: joins once, uploads the joined clip once, reuses it; single clips unchanged")
    print("OK test_director_join")


if __name__ == "__main__":
    main()
