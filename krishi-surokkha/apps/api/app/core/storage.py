"""File storage for uploads. Local disk in development; the same two functions
are the seam for S3/MinIO in deployment (architecture §3)."""
import secrets
from pathlib import Path

from app.core.config import get_settings
from app.core.errors import AppError

IMAGES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
AUDIO = {"audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/ogg": "ogg", "audio/webm": "webm", "audio/mp4": "m4a"}
ALLOWED = IMAGES


def _root() -> Path:
    root = Path(get_settings().media_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def save(prefix: str, data: bytes, content_type: str, kind: str = "image") -> str:
    content_type = content_type.split(";")[0].strip()
    if kind == "audio":
        return _save_audio(prefix, data, content_type)
    if content_type not in ALLOWED:
        raise AppError(422, "bad_file", "শুধু JPG, PNG বা WEBP ছবি দেওয়া যাবে।", "Only JPG, PNG or WEBP images are accepted.", {"file": "Only JPG, PNG or WEBP images are accepted."})
    if len(data) > get_settings().max_upload_mb * 1024 * 1024:
        raise AppError(413, "too_large", "ছবিটি অনেক বড়।", "The image is too large.", {"file": "The image is too large."})
    sniff = {b"\xff\xd8\xff": "image/jpeg", b"\x89PNG": "image/png", b"RIFF": "image/webp"}
    if not any(data.startswith(sig) and ct == content_type for sig, ct in sniff.items()):
        raise AppError(422, "bad_file", "ফাইলটি সঠিক ছবি নয়।", "The file is not a valid image.", {"file": "The file is not a valid image."})
    key = f"{prefix}/{secrets.token_hex(16)}.{ALLOWED[content_type]}"
    path = _root() / key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return key


def path_for(key: str) -> Path:
    path = (_root() / key).resolve()
    if _root() not in path.parents:
        raise AppError(404, "not_found", "তথ্য পাওয়া যায়নি।", "Not found.")
    return path


def _save_audio(prefix: str, data: bytes, content_type: str) -> str:
    if content_type not in AUDIO:
        raise AppError(422, "bad_file", "শুধু MP3, WAV, OGG, WEBM বা M4A অডিও দেওয়া যাবে।", "Only MP3, WAV, OGG, WEBM or M4A audio is accepted.", {"file": "Only MP3, WAV, OGG, WEBM or M4A audio is accepted."})
    if len(data) > 20 * 1024 * 1024:
        raise AppError(413, "too_large", "অডিওটি অনেক বড় (সর্বোচ্চ ২০ MB)।", "The audio is too large (20 MB max).", {"file": "The audio is too large (20 MB max)."})
    heads = (b"ID3", b"\xff\xfb", b"\xff\xf3", b"\xff\xf2", b"RIFF", b"OggS", b"\x1a\x45\xdf\xa3")
    if not (data.startswith(heads) or data[4:8] == b"ftyp"):
        raise AppError(422, "bad_file", "ফাইলটি সঠিক অডিও নয়।", "The file is not valid audio.", {"file": "The file is not valid audio."})
    key = f"{prefix}/{secrets.token_hex(16)}.{AUDIO[content_type]}"
    path = _root() / key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return key
