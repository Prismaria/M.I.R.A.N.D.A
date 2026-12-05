import html
import os
import subprocess
import time
from pathlib import Path

import soundfile as sf

project = Path(__file__).resolve().parents[1]
root = Path(os.environ["LOCALAPPDATA"]) / "MIRANDA" / "chatterbox"
out = root / "audition"
out.mkdir(parents=True, exist_ok=True)
os.environ["HF_HOME"] = str(root / "hf-cache")
os.environ["HF_HUB_DISABLE_XET"] = "1"

kokoro_python = project / ".venv-tts" / "Scripts" / "python.exe"
kokoro_model = project / "models" / "kokoro" / "kokoro-v1.0.onnx"
kokoro_voices = project / "models" / "kokoro" / "voices-v1.0.bin"

reference_text = (
    "Hi there. I was just going over a few things for today, and I thought I'd "
    "check in. There's plenty of time, so let's take it one step at a time. "
    "I'll be right here when you're ready."
)
reference_synthesis = """
import soundfile as sf, sys
from kokoro_onnx import Kokoro
tts = Kokoro(sys.argv[1], sys.argv[2])
audio, rate = tts.create(sys.argv[3], voice=sys.argv[4], speed=1.0, lang=sys.argv[5])
sf.write(sys.argv[6], audio, rate)
"""
profiles = [
    {
        "id": "a-us",
        "name": "A · American",
        "style": "Young adult-sounding · bright and easygoing",
        "source": "Synthetic Kokoro Bella reference · en-US",
        "kokoro": "af_bella",
        "lang": "en-us",
    },
    {
        "id": "b-uk",
        "name": "B · British",
        "style": "Middle-aged-sounding · warm and composed",
        "source": "Synthetic Kokoro Emma reference · en-GB",
        "kokoro": "bf_emma",
        "lang": "en-gb",
    },
]

for profile in profiles:
    reference = out / f"{profile['id']}-reference.wav"
    if not reference.is_file():
        subprocess.run(
            [
                str(kokoro_python),
                "-c",
                reference_synthesis,
                str(kokoro_model),
                str(kokoro_voices),
                reference_text,
                profile["kokoro"],
                profile["lang"],
                str(reference),
            ],
            check=True,
        )
    info = sf.info(reference)
    duration = info.frames / info.samplerate
    if duration <= 5:
        raise RuntimeError(
            f"{profile['name']} reference must exceed Nano's 5-second minimum."
        )
    print(f"Reference ready: {profile['name']} ({duration:.1f}s)", flush=True)

import torch
import torchaudio
from chatterbox.tts_turbo import ChatterboxTurboTTS

torch.set_num_threads(max(1, torch.get_num_threads() // 2))
torch.set_num_interop_threads(4)
started = time.perf_counter()
model = ChatterboxTurboTTS.from_pretrained(device="cpu", nano=True)
print(f"Nano loaded on CPU in {time.perf_counter() - started:.1f}s", flush=True)

script = (
    "Hey, I'm really glad we got a minute to catch up. [chuckle] Okay, that "
    "came out more awkward than I meant. [sigh] I've been trying to figure "
    "out what to do next. [gasp] Oh! That's actually a great idea. [laugh] "
    "Yeah, let's do that."
)
temperature = 0.7
top_p = 0.9
seed = 314159
for profile in profiles:
    torch.manual_seed(seed)
    started = time.perf_counter()
    audio = model.generate(
        script,
        audio_prompt_path=str(out / f"{profile['id']}-reference.wav"),
        temperature=temperature,
        top_p=top_p,
        top_k=1000,
        repetition_penalty=1.2,
    )
    duration = audio.shape[-1] / model.sr
    target = out / f"{profile['id']}.wav"
    torchaudio.save(str(target), audio.detach().cpu(), model.sr)
    profile["audio"] = target.name
    profile["duration"] = f"{duration:.1f}"
    profile["rtf"] = f"{(time.perf_counter() - started) / duration:.2f}x"
    print(
        f"Generated {profile['name']}: {duration:.1f}s audio in "
        f"{time.perf_counter() - started:.1f}s at temperature {temperature}",
        flush=True,
    )

cards = []
for profile in profiles:
    cards.append(
        f"""<article>
          <div class="letter">{html.escape(profile["name"])}</div>
          <h2>{html.escape(profile["style"])}</h2>
          <p class="source">{html.escape(profile["source"])}</p>
          <audio controls preload="metadata" src="{html.escape(profile["audio"])}"></audio>
          <p class="meta">Chatterbox Nano · CPU · temperature {temperature} · {profile["duration"]}s · {profile["rtf"]} generation/audio</p>
        </article>"""
    )

page = f"""<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>M.I.R.A.N.D.A. · Voice audition</title>
<style>
*{{box-sizing:border-box}}body{{margin:0;min-height:100vh;background:radial-gradient(ellipse at 10% 0,#23434d,transparent 48%),linear-gradient(145deg,#111e2a,#080e17);color:#eaf7fb;font:16px "Segoe UI",sans-serif;padding:40px}}
main{{max-width:940px;margin:auto}}header{{margin-bottom:30px}}.eyebrow{{color:#a8f2e6;letter-spacing:.2em;font-size:11px}}h1{{font-size:32px;letter-spacing:-.04em;font-weight:500;margin:10px 0}}header p{{color:#b6c9d1;line-height:1.6}}
section{{display:grid;grid-template-columns:1fr 1fr;gap:14px}}article{{background:linear-gradient(140deg,#72949b25,#bbd6ff0d);border:1px solid #d4f0fa38;border-radius:18px 10px 18px 10px;padding:24px;box-shadow:inset 0 1px #ffffff14}}.letter{{color:#b5f4e9;font-size:11px;letter-spacing:.16em}}h2{{font-size:20px;font-weight:500;margin:12px 0 4px}}.source,.meta,.note{{color:#aec3ce;font-size:12px;line-height:1.6}}audio{{width:100%;margin:22px 0 8px;accent-color:#8de4d6}}.script{{margin-top:18px;padding:16px 19px;border-left:2px solid #a5f0e4;color:#d7e5eb;line-height:1.7;background:#07121c61;border-radius:4px 10px 10px 4px}}.note{{margin-top:20px}}@media(max-width:680px){{body{{padding:22px}}section{{grid-template-columns:1fr}}h1{{font-size:27px}}}}
</style>
<main><header><div class="eyebrow">M.I.R.A.N.D.A. · LOCAL VOICE AUDITION</div><h1>Two voices, one scene.</h1><p>Play each take to compare the speaker, accent, and vocal reactions. Both use the same script, sampling temperature of {temperature}, and random seed, with synthetic Kokoro reference audio.</p></header>
<section>{"".join(cards)}</section><div class="script"><b>Shared script</b><br>{html.escape(script)}</div><p class="note">Age labels describe the intended sound, not real speakers. Both speaker references are synthetic Kokoro presets; Chatterbox generated the takes locally. The model supports the audible cues <code>[chuckle]</code>, <code>[sigh]</code>, <code>[gasp]</code>, and <code>[laugh]</code>. After listening, reply here with A or B.</p></main>"""
(out / "index.html").write_text(page, encoding="utf-8")
print(f"Audition ready: {out / 'index.html'}", flush=True)
