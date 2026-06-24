"""
Lecture-to-Notes Generator - Flask Backend (Stable Version)
Uses google-generativeai (stable) for AI summarization.
"""

import os
import json
import re
import uuid
import tempfile
import mimetypes
from pathlib import Path

from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from dotenv import load_dotenv

# ── Load .env ────────────────────────────────────────────────────
load_dotenv(override=True)

# ── App setup ────────────────────────────────────────────────────
FRONTEND_DIR = str(Path(__file__).parent.parent / "frontend")
app = Flask(__name__, static_folder=FRONTEND_DIR, static_url_path="")
CORS(app, resources={r"/api/*": {"origins": "*"}})

# ── Upload folder ────────────────────────────────────────────────
UPLOAD_FOLDER = Path(tempfile.gettempdir()) / "lecture_notes_uploads"
UPLOAD_FOLDER.mkdir(parents=True, exist_ok=True)

MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", 50))
app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD_MB * 1024 * 1024

# ── Allowed file types ───────────────────────────────────────────
ALLOWED_EXTENSIONS = {
    "mp3", "wav", "ogg", "flac", "m4a", "aac", "wma",
    "mp4", "webm", "mov", "avi", "mkv",
}

# ── Gemini setup (Stable Library) ────────────────────────────────
GEMINI_API_KEY  = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL    = "models/gemini-2.5-flash" # Verified working model for this key
gemini_model    = None

if GEMINI_API_KEY:
    try:
        import google.generativeai as genai
        genai.configure(api_key=GEMINI_API_KEY)
        gemini_model = genai.GenerativeModel(GEMINI_MODEL)
        # Smoke test
        gemini_model.generate_content("test")
        print(f"[INFO] Gemini API configured (Model: {GEMINI_MODEL} OK)")
    except Exception as e:
        print(f"[ERROR] Gemini key/model test failed: {e}")
        gemini_model = None # Force demo mode if test fails
else:
    print("[WARN] GEMINI_API_KEY not set - running in Demo Mode")


# ════════════════════════════════════════════════════════════════
#  HELPERS
# ════════════════════════════════════════════════════════════════

def allowed_file(filename: str) -> bool:
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


def strip_json_fences(text: str) -> str:
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    return text.strip()


# ── AI helpers ───────────────────────────────────────────────────

def gemini_generate_text(prompt: str) -> str:
    """Call Gemini text generation."""
    response = gemini_model.generate_content(prompt)
    return response.text


def gemini_generate_with_audio(audio_bytes: bytes, mime_type: str, prompt: str) -> str:
    """Call Gemini with audio data."""
    # Note: Legacy library handles parts as a list
    response = gemini_model.generate_content([
        {'mime_type': mime_type, 'data': audio_bytes},
        prompt
    ])
    return response.text


# ── Transcription ────────────────────────────────────────────────

def transcribe_with_gemini(file_path: Path) -> str:
    """Upload file to Gemini for transcription."""
    suffix = file_path.suffix.lower().lstrip(".")
    mime, _ = mimetypes.guess_type(str(file_path))
    if not mime:
        mime = f"audio/{suffix}" if suffix in {"mp3","wav","ogg","flac","m4a","aac"} else f"video/{suffix}"

    with open(file_path, "rb") as f:
        audio_bytes = f.read()

    prompt = (
        "Transcribe this audio/video lecture recording accurately. "
        "Return ONLY the verbatim transcript as plain text. "
        "No timestamps, no commentary, no formatting."
    )
    return gemini_generate_with_audio(audio_bytes, mime, prompt)


def transcribe_with_speech_recognition(file_path: Path) -> str:
    """Lightweight fallback transcription using SpeechRecognition library."""
    try:
        import speech_recognition as sr
        recognizer = sr.Recognizer()

        if file_path.suffix.lower() != ".wav":
            from pydub import AudioSegment
            audio = AudioSegment.from_file(str(file_path))
            wav_path = file_path.with_suffix(".wav")
            audio.export(str(wav_path), format="wav")
            file_path = wav_path

        with sr.AudioFile(str(file_path)) as source:
            audio_data = recognizer.record(source)
        return recognizer.recognize_google(audio_data)
    except Exception as e:
        print(f"[WARN] SpeechRecognition failed: {e}")
        return ""


def transcribe_file(file_path: Path) -> dict:
    """Main transcription dispatcher. Returns dict with transcript + method."""
    if gemini_model:
        try:
            text = transcribe_with_gemini(file_path)
            if text:
                return {"transcript": text, "method": "gemini"}
        except Exception as e:
            print(f"[WARN] Gemini transcription failed: {e}")

    text = transcribe_with_speech_recognition(file_path)
    if text:
        return {"transcript": text, "method": "speech_recognition"}

    return {
        "transcript": "Demo transcript - check API key.",
        "method": "demo",
    }


COMBINED_PROMPT = """You are an expert academic assistant.
1. Transcribe the following audio/video lecture recording verbatim.
2. Analyze the transcript and generate structured study notes.

Return your response ONLY as a JSON object with this exact structure:
{
  "transcript": "The full verbatim transcript text here",
  "notes": {
    "title": "Concise descriptive title",
    "summary": "3-5 sentence summary",
    "key_points": ["Point 1", "Point 2", ...],
    "definitions": [{"term": "Term", "definition": "Definition"}],
    "important_concepts": ["Concept 1", "Concept 2"],
    "study_questions": ["Question 1?", "Question 2?"],
    "action_items": ["Next step 1", "Next step 2"]
  }
}

Return ONLY the JSON."""

def process_file_oneshot(file_path: Path) -> dict:
    """Combines transcription and note generation."""
    suffix = file_path.suffix.lower().lstrip(".")
    mime, _ = mimetypes.guess_type(str(file_path))
    if not mime:
        mime = f"audio/{suffix}" if suffix in {"mp3","wav","ogg","flac","m4a","aac"} else f"video/{suffix}"

    with open(file_path, "rb") as f:
        audio_bytes = f.read()

    try:
        raw_response = gemini_generate_with_audio(audio_bytes, mime, COMBINED_PROMPT)
        return json.loads(strip_json_fences(raw_response))
    except Exception as e:
        print(f"[ERROR] One-shot processing failed: {e}")
        transcription = transcribe_file(file_path)
        notes = generate_notes(transcription["transcript"])
        return {
            "transcript": transcription["transcript"],
            "notes": notes,
            "method": transcription["method"]
        }


# ── Note Generation ──────────────────────────────────────────────

NOTES_PROMPT = """You are an expert academic note-taker and educator.

Analyze the following lecture transcript and produce structured study notes.

Return a JSON object with EXACTLY this structure (no markdown, no extra text):
{{
  "title": "Concise descriptive lecture title",
  "summary": "Comprehensive 3-5 sentence paragraph summarizing the entire lecture",
  "key_points": ["Key point 1", "Key point 2", "Key point 3"],
  "definitions": [{{"term": "Term", "definition": "Clear definition"}}],
  "important_concepts": ["Concept 1", "Concept 2"],
  "study_questions": ["Question 1?", "Question 2?", "Question 3?"],
  "action_items": ["Next step 1", "Next step 2"]
}}

TRANSCRIPT:
{transcript}

Return ONLY the JSON object."""


def generate_notes_ai(transcript: str) -> dict:
    raw = gemini_generate_text(NOTES_PROMPT.format(transcript=transcript))
    return json.loads(strip_json_fences(raw))


def generate_notes_demo(transcript: str) -> dict:
    words     = len(transcript.split())
    sentences = len([s for s in transcript.split(".") if s.strip()])
    return {
        "title"             : "Lecture Notes (Demo Mode)",
        "summary"           : (
            f"This lecture contains approximately {words} words across {sentences} sentences. "
            "Demo mode is active. Check API key."
        ),
        "key_points"        : ["Demo mode active"],
        "definitions"       : [],
        "important_concepts": [],
        "study_questions"   : [],
        "action_items"      : [],
    }


def generate_notes(transcript: str) -> dict:
    if not gemini_model:
        return generate_notes_demo(transcript)
    try:
        return generate_notes_ai(transcript)
    except Exception as e:
        print(f"[WARN] Note generation error: {e}")
        return generate_notes_demo(transcript)


# ════════════════════════════════════════════════════════════════
#  ROUTES
# ════════════════════════════════════════════════════════════════

@app.route("/")
def index():
    return send_from_directory(app.static_folder, "index.html")

@app.route("/api/status", methods=["GET"])
def api_status():
    return jsonify({
        "status"        : "ok",
        "api_configured": bool(GEMINI_API_KEY),
        "mode"          : "AI Mode" if GEMINI_API_KEY else "Demo Mode",
    })

@app.route("/api/generate-notes", methods=["POST"])
def api_generate_notes():
    data = request.get_json(silent=True) or {}
    transcript = data.get("transcript", "").strip()
    if not transcript:
        return jsonify({"error": "No transcript"}), 400
    return jsonify(generate_notes(transcript))

@app.route("/api/process-file", methods=["POST"])
def api_process_file():
    if "file" not in request.files:
        return jsonify({"error": "No file"}), 400
    f = request.files["file"]
    ext      = f.filename.rsplit(".", 1)[1].lower()
    tmp_path = UPLOAD_FOLDER / f"{uuid.uuid4()}.{ext}"
    try:
        f.save(str(tmp_path))
        return jsonify(process_file_oneshot(tmp_path))
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    finally:
        if tmp_path.exists(): tmp_path.unlink()

if __name__ == "__main__":
    app.run(debug=True, host="0.0.0.0", port=5001)
