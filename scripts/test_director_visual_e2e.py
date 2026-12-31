#!/usr/bin/env python3
"""Synthetic upload-to-export for Cinematic visual timing.
Actual localhost HTTP transfers, worker render and final caption receipts.
The speech and Director answers are fixtures; no live data or paid generation.
"""
import os, sys, json, pathlib, subprocess, hashlib, threading, tempfile, base64
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
import numpy as np
root = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(root))
work = tempfile.TemporaryDirectory(prefix='aob-visual-e2e-')
run = pathlib.Path(work.name)
storage = run / 'storage'
storage.mkdir()
os.environ.update(DIRECTOR_ANALYSIS='0', DIRECTOR_SUBJECT_FRAMING='0', DIRECTOR_FINAL_PRESET='ultrafast', DIRECTOR_RENDER_TOKEN='fixture-token')
words = [{'start': 2 * i + 0.25, 'end': 2 * i + 0.75, 'text': v} for i, v in enumerate(['Alpha.', 'Bravo.', 'Charlie.'])]
orders = [[0, 1, 2], [2, 0, 1], [1, 2, 0]]
x = np.linspace(0, 1, 33)
b, g, r = np.meshgrid(x, x, x, indexing='ij')
table = np.stack([r, g, b], axis=-1).reshape(-1, 3)
look = base64.b64encode(np.rint(table * 65535).astype('<u2').tobytes()).decode()
actions = []
writes = []
reads = []
errors = []
maps = {}

class Handler(BaseHTTPRequestHandler):

    def log_message(self, *_):
        pass

    def send(self, b, status=200, ct='application/json'):
        self.send_response(status)
        self.send_header('Content-Type', ct)
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def name(self):
        p = self.path.removeprefix('/media/')
        assert self.path.startswith('/media/') and '/' not in p and (p not in ('.', '..'))
        return p

    def do_PUT(self):
        try:
            n = self.name()
            (storage / n).write_bytes(self.rfile.read(int(self.headers['Content-Length'])))
            writes.append(n)
            self.send(b'{}')
        except Exception as e:
            errors.append(str(e))
            self.send(b'{}', 500)

    def do_GET(self):
        try:
            n = self.name()
            reads.append(n)
            self.send((storage / n).read_bytes(), ct='video/mp4')
        except Exception as e:
            errors.append(str(e))
            self.send(b'{}', 500)

    def do_POST(self):
        try:
            assert self.headers['Authorization'] == 'Bearer fixture-token'
            d = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            a = d['action']
            jid = d['jobId']
            actions.append((jid, a, d.get('stage')))
            reply = {'ok': True}
            if a == 'color':
                reply.update(camera=None, look=look, log=False)
            if a == 'cut':
                assert self.path.endswith('room-cut') and len(d['clips']) == 3 and (d['words'] == words) and (abs(d['duration'] - 6) < 0.2) and (len(d['stills']) >= 3)
                if jid == 'missing':
                    reply['plan'] = None
                else:
                    order = orders[int(jid)]
                    reply['plan'] = {'room': 'qa-fictional', 'clipColor': {'camera': '', 'look': 'fixture-neutral', 'log': False}, 'archetype': 'cinematic', 'renderFamily': 'cinematic', 'color': 'original', 'sound': 'voice clarity', 'recipe': {'look': 'natural', 'frame': 'full', 'captions': 'lower-clean', 'captionSize': 'medium', 'captionColor': 'white', 'pace': 'calm', 'camera': 'steady', 'transition': 'cut'}, 'rows': [{'start': 2 * i + 0.1, 'end': 2 * i + 1.3, 'picture': -1, 'move': 'cut'} for i in order], 'visualRows': [{'beatIndex': i, 'beatKey': str(i), 'at': n * 1.2, 'sourceStart': 2 * i + 0.1, 'seconds': 1.2} for n, i in enumerate(order)], 'hookWord': '', 'hookFx': '', 'fixes': [], 'moments': [], 'edits': [], 'animations': [], 'visuals': []}
            if a == 'complete':
                assert (storage / d['outputPath']).is_file() and jid != 'missing'
                maps[jid] = d.get('captionMap')
            if a == 'fail':
                assert jid == 'missing', d
            self.send(json.dumps(reply).encode())
        except Exception as e:
            errors.append(repr(e))
            self.send(b'{}', 500)
server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
base = f'http://127.0.0.1:{server.server_port}'
os.environ['DIRECTOR_RENDER_URL'] = base + '/functions/v1/aob-director-render'
threading.Thread(target=server.serve_forever, daemon=True).start()
import render_director_jobs as w
import director_transcription as dt
dt.transcribe_audio = lambda *_a, **_k: {'transcript': 'Alpha. Bravo. Charlie.', 'words': words, 'cues': [], 'signals': {}}

def probe(p):
    return json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,codec_name,width,height,nb_read_frames,color_space,color_primaries,color_transfer:format=duration', '-of', 'json', str(p)]))

def original_tone(p, at):
    # Each uploaded fixture has its own tone. Decode the final AAC and prove that
    # reordering the speech beats moved their original audible audio, not just pictures.
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-ss', str(at), '-i', str(p), '-t', '0.45', '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 'f32le', '-'])
    audio = np.frombuffer(raw, dtype='<f4')
    assert len(audio) >= 3200 and np.sqrt(np.mean(audio ** 2)) > 0.005, 'original tone must be audible'
    t = np.arange(len(audio)) / 8000
    strengths = [abs(np.mean(audio * np.exp(-2j * np.pi * f * t))) for f in (300, 400, 500)]
    winner = int(np.argmax(strengths))
    assert strengths[winner] > 4 * max(s for n, s in enumerate(strengths) if n != winner), strengths
    return winner

def pix(p, at):
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-ss', str(at), '-i', str(p), '-frames:v', '1', '-vf', 'crop=150:150:430:580,scale=1:1,format=rgb24', '-f', 'rawvideo', '-'])
    return list(raw[:3])
try:
    hashes = []
    for i, col in enumerate(['0xC52323', '0x23C523', '0x2323C5']):
        p = run / f'raw-{i}.mp4'
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', f'color={col}:s=180x320:r=30:d=2', '-f', 'lavfi', '-i', f'sine=frequency={300 + 100 * i}:sample_rate=48000:duration=2', '-c:v', 'libx264', '-threads', '2', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-t', '2', str(p)], check=True)
        hashes.append(hashlib.sha256(p.read_bytes()).hexdigest())
        w.upload(base + f'/media/raw-{i}.mp4', str(p))

    def job(jid):
        return {'id': jid, 'content_video_id': 'qa-video', 'version_index': 0 if jid == 'missing' else int(jid), 'workerToken': 'fixture-token', 'source': {'title': 'Synthetic clips', 'join': {'parts': [base + f'/media/raw-{i}.mp4' for i in range(3)], 'uploadUrl': base + '/media/join.mp4', 'grade': {'by': 'room-color', 'parts': [{}, {}, {}]}}}, 'plan_snapshot': {'room': 'qa-fictional', 'clipColor': {'camera': '', 'look': 'fixture-neutral', 'log': False}}, 'output': {'uploadUrl': base + f'/media/export-{jid}.mp4', 'path': f'export-{jid}.mp4'}}
    jobs = [job(str(i)) for i in range(3)]
    settled = set()
    joined = {}
    analyses = {}
    w._render_each(jobs, settled, set(), analyses, joined, str(run))
    assert settled == {'0', '1', '2'}
    result = []
    for i, j in enumerate(jobs):
        p = storage / f'export-{i}.mp4'
        info = probe(p)
        v = next((s for s in info['streams'] if s['codec_type'] == 'video'))
        a = next((s for s in info['streams'] if s['codec_type'] == 'audio'))
        dur = float(info['format']['duration'])
        samples = [pix(p, t) for t in (0.3, 1.5, 2.7)]
        observed = [s.index(max(s)) for s in samples]
        assert (v['width'], v['height'], v['codec_name'], a['codec_name']) == (1080, 1920, 'h264', 'aac')
        assert abs(dur - 3.6) < 0.16 and abs(int(v['nb_read_frames']) - 108) <= 2 and (observed == orders[i]), (info, samples, observed)
        audible = [original_tone(p, n * 1.2 + 0.3) for n in range(3)]
        assert audible == orders[i], ('audible original source order', audible, orders[i])
        assert all(v.get(k) == 'bt709' for k in ('color_space', 'color_primaries', 'color_transfer')), ('final SDR metadata', v)
        caps = [c['text'] for c in j['plan_snapshot']['captionCues']]
        assert caps == [['Alpha.', 'Bravo.', 'Charlie.'][n] for n in orders[i]], caps
        subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-f', 'null', '-'], check=True)
        receipt = maps[str(i)]
        assert receipt and abs(receipt['duration'] - dur) < 0.12 and (len(receipt['cues']) == 3), (receipt, caps)
        assert [c['text'] for c in receipt['cues']] == caps, receipt
        assert all((abs(c['start'] - (0.15 + n * 1.2)) < 0.12 and abs(c['end'] - (0.65 + n * 1.2)) < 0.12 for n, c in enumerate(receipt['cues']))), receipt
        result.append({'captionMap': receipt, 'version': i, 'duration': dur, 'frames': int(v['nb_read_frames']), 'width': v['width'], 'height': v['height'], 'pictureOrder': observed, 'audioOrder': audible, 'captions': caps, 'video': v['codec_name'], 'audio': a['codec_name'], 'colorTags': {k: v.get(k, 'unknown') for k in ('color_space', 'color_primaries', 'color_transfer')}})
        print('Independently decoded export', result[-1], flush=True)
    try:
        w._render_each([job('missing')], settled, set(), analyses, joined, str(run))
        raise AssertionError('no-cut response was accepted')
    except RuntimeError:
        pass
    assert not (storage / 'export-missing.mp4').exists() and ('missing', 'fail', None) in actions
    assert writes == ['raw-0.mp4', 'raw-1.mp4', 'raw-2.mp4', 'join.mp4', 'export-0.mp4', 'export-1.mp4', 'export-2.mp4'], writes
    assert [hashlib.sha256((storage / f'raw-{i}.mp4').read_bytes()).hexdigest() for i in range(3)] == hashes
    assert {n for n in reads if n.startswith('raw-')} == {'raw-0.mp4', 'raw-1.mp4', 'raw-2.mp4'}, reads
    assert not errors, errors
    for i in range(3):
        stages = [s for j, a, s in actions if j == str(i) and a == 'stage']
        assert stages == ['analyzing', 'transcribing', 'directing', 'cutting', 'rendering', 'uploading'], stages
    print('visual_e2e: three decoded 1080x1920 exports, original audio order, checksums, Rec.709 and caption receipts verified; missing cut rejected.', flush=True)
finally:
    server.shutdown()
    server.server_close()
    work.cleanup()
