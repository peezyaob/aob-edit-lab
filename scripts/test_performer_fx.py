"""Offline integration test. Synthetic media, stub provider and no credentials."""
import pathlib
import subprocess
import tempfile
from types import SimpleNamespace
from unittest.mock import Mock, patch
import director_cloud as dc
from aob_worker import paid_fx

model = "test/video-edit"
prompt = "Add warm lighting.\n\nRequired source rules: Edit the supplied footage only. Keep the original performer visible throughout. Preserve face, skin tone, tattoos, build, wardrobe, movements, lip sync, timing and original audio. No new people, face swaps, duplicates, stock shots, text or cutaways. If the performer is absent or unclear, skip generation."

def probe(file, kind):
    return subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", kind,
        "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(file)]).strip()

with tempfile.TemporaryDirectory() as tmp:
    source = str(pathlib.Path(tmp) / "src.mp4")
    sent = pathlib.Path(tmp) / "segment.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
        "color=black:s=180x320:d=3,drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='gte(t,1)'",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-c:v", "libx264", source], check=True)
    job = dict(provider="higgsfield", model=model, prompt=prompt, seconds=1, start_seconds=1,
               workerToken="offline", id="fixture", quote_usd=0, source={"url": source},
               output={"path":"test", "uploadUrl":"offline"})
    events = []
    def request(payload, *args):
        events.append(payload)
        return {"jobs":[job]}
    slot = {"upload_url":"https://example.invalid/put","public_url":"https://example.invalid/clip",
            "upload_headers":{"Content-Type":"video/mp4"}}
    def put(url, **kw):
        assert kw["headers"] == slot["upload_headers"]
        sent.write_bytes(kw["data"])
        return SimpleNamespace(status_code=200)
    def output(url, path):
        assert probe(path,"a") == b"audio"
        dc._check_video(path,1)
    sdk = Mock()
    sdk.subscribe.return_value = {"request_id":"mock","video":{"url":sent.as_uri()}}
    with patch.dict("os.environ", HF_KEY="dummy", HF_VIDEO_EDIT_MODEL=model), \
         patch.dict("sys.modules", higgsfield_client=sdk), \
         patch.object(paid_fx.requests, "post", return_value=Mock(json=lambda:slot)), \
         patch.object(paid_fx.requests, "put", side_effect=put):
        dc.run_fx_batch(request, output)
        assert events[-1]["action"] == "fx-complete", events
        assert not probe(sent,"a")
        pixel = subprocess.check_output(["ffmpeg","-v","error","-i",str(sent),"-frames:v","1",
            "-vf","scale=1:1","-pix_fmt","gray","-f","rawvideo","-"])
        assert pixel[0] > 200
        sdk.subscribe.assert_called_once_with(model, arguments={"video_url":slot["public_url"],
            "prompt":prompt,"duration":1})
        job["model"] = "still"
        dc.run_fx_batch(request, output)
        assert events[-1]["action"] == "fx-fail" and not events[-1]["charged"]
        job.update(model=model, start_seconds=2.8)
        dc.run_fx_batch(request, output)
        assert events[-1]["action"] == "fx-fail" and not events[-1]["charged"]
        assert sdk.subscribe.call_count == 1
        # The provider finished but saving failed: say it may be charged and keep its number.
        job.update(start_seconds=1)
        def lost(url, path):
            raise RuntimeError("PUT https://private.invalid/?token=secret failed")
        dc.run_fx_batch(request, lost)
        end = events[-1]
        assert end["action"] == "fx-fail" and end["charged"] and end["providerTask"] == "mock", end
        assert "save the result" in end["error"] and "mock" in end["error"] and "secret" not in end["error"], end
        # A clip that can't be read never puts its private link in the error, for any provider.
        job.update(provider="runway", model="aleph2", source={"url": "file:///missing.mp4?token=secret"})
        dc.run_fx_batch(request, output)
        end = events[-1]
        assert not end["charged"] and end["error"] == "Could not read the clip.", end
