"""Transcribe local audio as text. Does not send audio or results anywhere."""
import argparse
from pathlib import Path
from faster_whisper import WhisperModel

parser = argparse.ArgumentParser()
parser.add_argument("--cache", required=True)
parser.add_argument("--model", choices=("tiny", "base", "small"), default="base")
parser.add_argument("--audio", type=Path)
parser.add_argument("--offline", action="store_true")
parser.add_argument("--language", choices=("es", "en"), default="es")
args = parser.parse_args()
if args.audio is not None and not args.audio.is_file():
    parser.error("Audio inexistente")
model = WhisperModel(args.model, download_root=args.cache, device="cpu",
                     compute_type="int8", cpu_threads=2, local_files_only=args.offline)
if args.audio is None:
    print("Modelo de voz cargado localmente.")
else:
    segments, _ = model.transcribe(str(args.audio), language=args.language, beam_size=1)
    print(" ".join(segment.text.strip() for segment in segments).strip())
