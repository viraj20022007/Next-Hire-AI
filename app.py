import os
import uuid
import io
import json
import re
from datetime import datetime, timezone, timedelta

from dotenv import load_dotenv
from flask import Flask, request, jsonify
from flask_cors import CORS
from openai import OpenAI
from flask import send_from_directory

# Firebase
import firebase_admin
from firebase_admin import credentials, firestore, auth

# PDF / DOCX
from pypdf import PdfReader
from docx import Document

# Randomized question selection (Coding Practice + Mock Interview)
import question_engine


# =========================================================
# LOAD ENVIRONMENT VARIABLES
# =========================================================

load_dotenv()


# =========================================================
# FLASK SETUP
# =========================================================

app = Flask(__name__)
CORS(app, resources={r"/*": {"origins": "*"}}, supports_credentials=False)


# =========================================================
# NVIDIA AI SETUP
# =========================================================

api_key = os.getenv("NVIDIA_API_KEY")

if not api_key:

    raise RuntimeError(
        "NVIDIA_API_KEY is not set. "
        "Create a .env file and add your NVIDIA API key."
    )


# Keep separate clients so a slow ATS request does not interfere with chatbot requests.
chat_client = OpenAI(
    base_url="https://integrate.api.nvidia.com/v1",
    api_key=api_key,
    timeout=60.0
)

ats_client = OpenAI(
    base_url="https://integrate.api.nvidia.com/v1",
    api_key=api_key,
    timeout=20.0
)


MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b"


# =========================================================
# FIREBASE SETUP
# =========================================================

db = None


firebase_credentials = os.getenv(
    "FIREBASE_CREDENTIALS_PATH",
    "firebase-service-account.json"
)


try:

    if os.path.exists(firebase_credentials):

        if not firebase_admin._apps:

            cred = credentials.Certificate(
                firebase_credentials
            )

            firebase_admin.initialize_app(
                cred
            )

        db = firestore.client()

        print(
            "Firebase connected successfully."
        )

    else:

        print(
            "Firebase credentials not found."
            " Resume saving will be disabled until Firebase is configured."
        )


except Exception as error:

    print(
        "Firebase initialization failed:",
        error
    )

    db = None


# =========================================================
# FIREBASE AUTHENTICATION / USER PROFILES
# =========================================================

ADMIN_EMAILS = {
    email.strip().lower()
    for email in os.getenv("ADMIN_EMAILS", "").split(",")
    if email.strip()
}

DEFAULT_TRACK = os.getenv(
    "DEFAULT_TRACK",
    "Software Engineering Track"
)
DEFAULT_BATCH = os.getenv(
    "DEFAULT_BATCH",
    "2026"
)


def _verify_bearer_token():
    """Verify Firebase ID token from Authorization: Bearer <token>."""
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        raise PermissionError("Authentication required.")

    token = header.split(" ", 1)[1].strip()
    if not token:
        raise PermissionError("Authentication token is missing.")

    try:
        return auth.verify_id_token(token)
    except Exception as error:
        # Log the reason for debugging, but never log the token itself.
        print(
            "Firebase token verification failed:",
            type(error).__name__,
            str(error)[:500]
        )
        raise PermissionError("Invalid or expired authentication token.")


def _require_auth():
    try:
        decoded = _verify_bearer_token()
        return decoded
    except PermissionError as error:
        return jsonify({"error": str(error)}), 401


def _timestamp_to_iso(value):
    if value is None:
        return None
    try:
        if hasattr(value, "timestamp"):
            return datetime.fromtimestamp(value.timestamp(), tz=timezone.utc).isoformat()
        if isinstance(value, (int, float)):
            seconds = value / 1000 if value > 10_000_000_000 else value
            return datetime.fromtimestamp(seconds, tz=timezone.utc).isoformat()
        return str(value)
    except Exception:
        return str(value)


def _make_candidate_id(batch=None):
    import random
    year = str(batch or DEFAULT_BATCH)
    return f"NHA-{year}-{random.randint(1000, 9999)}"


def _ensure_user_profile(decoded, payload=None):
    """
    Create/repair users/{uid}. Role is decided server-side only.
    The frontend can never submit a role.
    """
    if db is None:
        raise RuntimeError("Firebase is not configured.")

    payload = payload or {}
    uid = decoded["uid"]
    email = (decoded.get("email") or "").lower().strip()

    ref = db.collection("users").document(uid)
    snap = ref.get()
    existing = snap.to_dict() if snap.exists else {}

    # Existing admin role remains admin. Otherwise only server-side
    # ADMIN_EMAILS can become admin.
    existing_role = existing.get("role")
    if existing_role == "admin":
        role = "admin"
    elif email in ADMIN_EMAILS:
        role = "admin"
    else:
        role = "user"

    name = (
        payload.get("name")
        or existing.get("name")
        or decoded.get("name")
        or email.split("@")[0]
        or "User"
    ).strip()

    batch = str(
        payload.get("batch")
        or existing.get("batch")
        or DEFAULT_BATCH
    ).strip()

    track = str(
        payload.get("track")
        or existing.get("track")
        or DEFAULT_TRACK
    ).strip()

    update = {
        "uid": uid,
        "name": name,
        "email": email or existing.get("email", ""),
        "role": role,
        "track": track,
        "batch": batch,
        "college": str(
            payload.get("college")
            or existing.get("college")
            or ""
        ).strip(),
        "branch": str(
            payload.get("branch")
            or existing.get("branch")
            or ""
        ).strip(),
        "updatedAt": firestore.SERVER_TIMESTAMP,
    }

    if not existing:
        update.update({
            "candidateId": _make_candidate_id(batch),
            "createdAt": firestore.SERVER_TIMESTAMP,
            "resumeScore": 0,
            "codingScore": 0,
            "interviewScore": 0,
            "scoreHistory": {
                "resume": [],
                "coding": [],
                "interview": []
            },
            "stats": {
                "mockInterviews": 0,
                "codingAttempts": 0
            }
        })
    else:
        if "candidateId" not in existing:
            update["candidateId"] = _make_candidate_id(batch)
        if "createdAt" not in existing:
            update["createdAt"] = firestore.SERVER_TIMESTAMP
        if "scoreHistory" not in existing:
            update["scoreHistory"] = {
                "resume": [],
                "coding": [],
                "interview": []
            }
        if "stats" not in existing:
            update["stats"] = {
                "mockInterviews": 0,
                "codingAttempts": 0
            }

    ref.set(update, merge=True)
    merged = dict(existing)
    merged.update(update)

    # Server timestamps may still be sentinel values immediately after write.
    if merged.get("createdAt") is None or str(
        merged.get("createdAt")
    ).startswith("<"):
        merged["createdAt"] = None

    return _serialize_user_profile(merged)


def _week_delta(history):
    """Return current-vs-roughly-7-day-ago score delta."""
    if not isinstance(history, list) or not history:
        return 0

    parsed = []
    for item in history:
        if not isinstance(item, dict):
            continue
        try:
            score = float(item.get("score", 0))
            date_value = item.get("date")
            if not date_value:
                continue
            dt = datetime.fromisoformat(
                str(date_value).replace("Z", "+00:00")
            )
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            parsed.append((dt, score))
        except Exception:
            continue

    if not parsed:
        return 0

    parsed.sort(key=lambda x: x[0])
    latest_date, latest_score = parsed[-1]
    cutoff = latest_date - timedelta(days=7)

    prior = None
    for dt, score in parsed:
        if dt <= cutoff:
            prior = score

    if prior is None:
        return 0

    return round(latest_score - prior)


def _serialize_user_profile(data):
    data = dict(data or {})
    data["createdAt"] = _timestamp_to_iso(data.get("createdAt"))
    data["updatedAt"] = _timestamp_to_iso(data.get("updatedAt"))

    history = data.get("scoreHistory") or {}
    data["scoreHistory"] = {
        "resume": history.get("resume", []) or [],
        "coding": history.get("coding", []) or [],
        "interview": history.get("interview", []) or []
    }

    data["trends"] = {
        "resume": _week_delta(data["scoreHistory"]["resume"]),
        "coding": _week_delta(data["scoreHistory"]["coding"]),
        "interview": _week_delta(data["scoreHistory"]["interview"])
    }

    return data


@app.route("/firebase-config", methods=["GET"])
def firebase_config():
    """
    Returns only the Firebase Web SDK configuration.
    The Web API key is not a service-account secret, but it must be
    supplied through .env rather than hard-coded into the source.
    """
    project_id = os.getenv("FIREBASE_PROJECT_ID", "")
    if not project_id:
        try:
            with open(firebase_credentials, "r", encoding="utf-8") as f:
                service_data = json.load(f)
            project_id = service_data.get("project_id", "")
        except Exception:
            project_id = ""

    api_key = os.getenv("FIREBASE_WEB_API_KEY", "")
    if not api_key or not project_id:
        return jsonify({
            "configured": False,
            "error": (
                "Firebase Web Auth is not configured. Add "
                "FIREBASE_WEB_API_KEY and FIREBASE_PROJECT_ID to .env."
            )
        }), 503

    return jsonify({
        "configured": True,
        "config": {
            "apiKey": api_key,
            "authDomain": os.getenv(
                "FIREBASE_AUTH_DOMAIN",
                f"{project_id}.firebaseapp.com"
            ),
            "projectId": project_id,
            "storageBucket": os.getenv(
                "FIREBASE_STORAGE_BUCKET",
                f"{project_id}.appspot.com"
            ),
            "messagingSenderId": os.getenv(
                "FIREBASE_MESSAGING_SENDER_ID",
                ""
            ),
            "appId": os.getenv("FIREBASE_APP_ID", "")
        }
    })


@app.route("/auth/profile", methods=["GET", "POST"])
def auth_profile():
    decoded_or_response = _require_auth()
    if isinstance(decoded_or_response, tuple):
        return decoded_or_response
    decoded = decoded_or_response

    if db is None:
        return jsonify({
            "error": "Firebase is not configured."
        }), 503

    payload = request.get_json(silent=True) or {}
    try:
        profile = _ensure_user_profile(decoded, payload)
        if db is not None:
            auth_time = decoded.get("auth_time")
            last_login = None
            if auth_time:
                last_login = datetime.fromtimestamp(int(auth_time), tz=timezone.utc).isoformat()
            db.collection("users").document(decoded["uid"]).set({
                "lastLoginAt": last_login,
                "updatedAt": firestore.SERVER_TIMESTAMP
            }, merge=True)
            profile["lastLoginAt"] = last_login
        return jsonify({
            "success": True,
            "user": profile
        })
    except Exception as error:
        print("Auth profile error:", error)
        return jsonify({
            "error": "Unable to load or create your user profile."
        }), 500


@app.route("/auth/signout", methods=["POST"])
def auth_signout():
    # Firebase client handles actual session persistence/sign-out.
    # This endpoint exists as a clear API boundary if server-side sessions
    # are added later.
    return jsonify({"success": True})


def _admin_only():
    decoded_or_response = _require_auth()
    if isinstance(decoded_or_response, tuple):
        return decoded_or_response, None

    decoded = decoded_or_response
    uid = decoded["uid"]

    if db is None:
        return jsonify({"error": "Firebase is not configured."}), 503

    snap = db.collection("users").document(uid).get()
    profile = snap.to_dict() if snap.exists else {}

    if profile.get("role") != "admin":
        return jsonify({"error": "Admin access required."}), 403

    return None, profile


@app.route("/admin/dashboard", methods=["GET"])
def admin_dashboard():
    error_response, admin_profile = _admin_only()
    if error_response is not None:
        return error_response

    try:
        # Firestore profiles are the source for names, roles, scores and batches.
        profile_map = {}
        for snap in db.collection("users").stream():
            data = snap.to_dict() or {}
            profile_map[snap.id] = data

        # Firebase Auth is the authoritative source for accounts and last login.
        auth_users = []
        page = auth.list_users()
        while page:
            for record in page.users:
                uid = record.uid
                profile = profile_map.get(uid, {})
                auth_users.append({
                    "uid": uid,
                    "name": profile.get("name") or record.display_name or (record.email or "User").split("@")[0],
                    "email": record.email or profile.get("email", ""),
                    "role": profile.get("role", "user"),
                    "candidateId": profile.get("candidateId", ""),
                    "batch": profile.get("batch", ""),
                    "track": profile.get("track", ""),
                    "createdAt": _timestamp_to_iso(record.user_metadata.creation_timestamp),
                    "lastLogin": _timestamp_to_iso(record.user_metadata.last_sign_in_timestamp),
                    "resumeScore": profile.get("resumeScore", 0),
                    "codingScore": profile.get("codingScore", 0),
                    "interviewScore": profile.get("interviewScore", 0),
                    "stats": profile.get("stats") or {}
                })
            page = page.get_next_page()

        # Coding attempts are kept as a separate activity collection so the
        # admin can see exactly what was practiced and when.
        coding_activity = []
        by_user = {}
        total_coding_attempts = 0
        total_coding_solved = 0

        for snap in db.collection("coding_attempts").stream():
            item = snap.to_dict() or {}
            uid = str(item.get("userId", ""))
            profile = profile_map.get(uid, {})
            correct = bool(item.get("correct", False))
            total_coding_attempts += 1
            total_coding_solved += 1 if correct else 0
            activity = {
                "id": snap.id,
                "userId": uid,
                "name": profile.get("name", "Unknown user"),
                "email": profile.get("email", ""),
                "questionId": str(item.get("questionId", "")),
                "questionTitle": item.get("questionTitle", ""),
                "language": item.get("language", ""),
                "difficulty": item.get("difficulty", ""),
                "correct": correct,
                "date": _timestamp_to_iso(item.get("date") or item.get("createdAt"))
            }
            coding_activity.append(activity)
            bucket = by_user.setdefault(uid, {"attempted": 0, "solved": 0, "lastActivity": None})
            bucket["attempted"] += 1
            bucket["solved"] += 1 if correct else 0
            if activity["date"] and (not bucket["lastActivity"] or activity["date"] > bucket["lastActivity"]):
                bucket["lastActivity"] = activity["date"]

        for user in auth_users:
            activity = by_user.get(user["uid"], {"attempted": 0, "solved": 0, "lastActivity": None})
            user["codingAttempted"] = activity["attempted"]
            user["codingSolved"] = activity["solved"]
            user["lastCodingActivity"] = activity["lastActivity"]
            combined = (
                0.30 * float(user["resumeScore"] or 0)
                + 0.35 * float(user["codingScore"] or 0)
                + 0.35 * float(user["interviewScore"] or 0)
            )
            user["combinedScore"] = round(combined)

        auth_users.sort(key=lambda item: item["combinedScore"], reverse=True)
        for rank, item in enumerate(auth_users, start=1):
            item["rank"] = rank

        coding_activity.sort(key=lambda item: item.get("date") or "", reverse=True)

        return jsonify({
            "success": True,
            "admin": {
                "uid": admin_profile.get("uid"),
                "name": admin_profile.get("name"),
                "email": admin_profile.get("email")
            },
            "stats": {
                "totalUsers": len(auth_users),
                "totalMockInterviews": sum(int((u.get("stats") or {}).get("mockInterviews", 0) or 0) for u in auth_users),
                "totalCodingAttempts": total_coding_attempts,
                "totalCodingSolved": total_coding_solved
            },
            "users": auth_users,
            "codingActivity": coding_activity[:500]
        })

    except Exception as error:
        print("Admin dashboard error:", error)
        return jsonify({"error": "Unable to load admin dashboard."}), 500


@app.route("/leaderboard", methods=["GET"])
def leaderboard():
    decoded_or_response = _require_auth()
    if isinstance(decoded_or_response, tuple):
        return decoded_or_response

    if db is None:
        return jsonify({"error": "Firebase is not configured."}), 503

    try:
        rows = []
        for snap in db.collection("users").stream():
            data = snap.to_dict() or {}
            score = round(
                0.30 * float(data.get("resumeScore", 0) or 0)
                + 0.35 * float(data.get("codingScore", 0) or 0)
                + 0.35 * float(data.get("interviewScore", 0) or 0)
            )
            rows.append({
                "uid": data.get("uid", snap.id),
                "name": data.get("name", "User"),
                "batch": data.get("batch", ""),
                "track": data.get("track", ""),
                "score": score
            })

        rows.sort(key=lambda item: item["score"], reverse=True)
        for rank, row in enumerate(rows, start=1):
            row["rank"] = rank

        return jsonify({
            "success": True,
            "leaderboard": rows
        })
    except Exception as error:
        print("Leaderboard error:", error)
        return jsonify({
            "error": "Unable to load leaderboard."
        }), 500


@app.route("/score/update", methods=["POST"])
def update_score():
    decoded_or_response = _require_auth()
    if isinstance(decoded_or_response, tuple):
        return decoded_or_response
    decoded = decoded_or_response

    if db is None:
        return jsonify({"error": "Firebase is not configured."}), 503

    payload = request.get_json(silent=True) or {}
    score_type = str(payload.get("type", "")).lower().strip()
    allowed = {"resume", "coding", "interview"}

    if score_type not in allowed:
        return jsonify({
            "error": "Score type must be resume, coding, or interview."
        }), 400

    try:
        score = max(0, min(100, int(float(payload.get("score", 0)))))
    except (TypeError, ValueError):
        return jsonify({"error": "Score must be a number from 0 to 100."}), 400

    uid = decoded["uid"]
    now = datetime.now(timezone.utc).isoformat()

    ref = db.collection("users").document(uid)
    snap = ref.get()
    if not snap.exists:
        try:
            profile = _ensure_user_profile(decoded)
        except Exception:
            return jsonify({"error": "User profile does not exist."}), 404

    field = f"{score_type}Score"
    history_field = f"scoreHistory.{score_type}"

    entry = {
        "score": score,
        "date": now
    }

    stats_increment = {}
    # Individual coding/interview activity is recorded by their dedicated
    # attempt/evaluation endpoints. Keeping score updates separate prevents
    # dashboard counts from being inflated when a final score is submitted.
    stats_increment = {}

    update = {
        field: score,
        history_field: firestore.ArrayUnion([entry]),
        "updatedAt": firestore.SERVER_TIMESTAMP,
        **stats_increment
    }

    ref.set(update, merge=True)

    fresh = ref.get().to_dict() or {}
    return jsonify({
        "success": True,
        "type": score_type,
        "score": score,
        "user": _serialize_user_profile(fresh)
    })


# =========================================================
# CODING / MOCK ACTIVITY + LEARNING PROGRESS
# =========================================================

@app.route("/coding-practice/attempt", methods=["POST"])
def coding_practice_attempt():
    decoded_or_response = _require_auth()
    if isinstance(decoded_or_response, tuple):
        return decoded_or_response
    decoded = decoded_or_response

    if db is None:
        return jsonify({"error": "Firebase is not configured."}), 503

    data = request.get_json(silent=True) or {}
    uid = decoded["uid"]
    correct = bool(data.get("correct", False))

    try:
        ref = db.collection("coding_attempts").document()
        ref.set({
            "userId": uid,
            "questionId": str(data.get("questionId", "")),
            "questionTitle": str(data.get("questionTitle", "")),
            "language": str(data.get("language", "")),
            "difficulty": str(data.get("difficulty", "")),
            "correct": correct,
            "score": 1 if correct else 0,
            "date": firestore.SERVER_TIMESTAMP,
            "createdAt": firestore.SERVER_TIMESTAMP
        })

        db.collection("users").document(uid).set({
            "stats.codingAttempts": firestore.Increment(1),
            "stats.codingSolved": firestore.Increment(1 if correct else 0),
            "updatedAt": firestore.SERVER_TIMESTAMP
        }, merge=True)

        return jsonify({"success": True, "attemptId": ref.id})
    except Exception as error:
        print("Coding attempt save error:", error)
        return jsonify({"error": "Unable to save coding attempt."}), 500


@app.route("/mock-interview/evaluate", methods=["POST"])
def evaluate_mock_answer():
    decoded_or_response = _require_auth()
    if isinstance(decoded_or_response, tuple):
        return decoded_or_response
    decoded = decoded_or_response

    if db is None:
        return jsonify({"error": "Firebase is not configured."}), 503

    data = request.get_json(silent=True) or {}
    question = str(data.get("question", "")).strip()
    answer = str(data.get("answer", "")).strip()
    difficulty = str(data.get("difficulty", "easy")).lower().strip()
    expected = str(data.get("expectedAnswer", "")).strip()
    explanation = str(data.get("explanation", "")).strip()
    session_id = str(data.get("sessionId", "")).strip() or str(uuid.uuid4())

    if not question or not answer:
        return jsonify({"error": "Question and answer are required."}), 400

    prompt = f"""
Evaluate this candidate answer to a software-engineering interview question.
Difficulty: {difficulty}
Question: {question}
Candidate answer: {answer}
Reference answer: {expected}
Reference explanation: {explanation}

Return ONLY valid JSON with exactly these keys:
score (integer 0-10), strengths (array of 2-4 short strings),
areas_to_improve (array of 2-4 short strings), ideal_answer (short answer).
Score based on correctness, relevance, technical accuracy and clarity.
Do not reward an answer merely for being long. Be fair to a college student.
"""

    try:
        completion = chat_client.chat.completions.create(
            model=MODEL,
            messages=[
                {"role": "system", "content": "You are a strict but constructive technical interviewer. Return JSON only."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.1,
            max_tokens=500,
            extra_body={"chat_template_kwargs": {"enable_thinking": False}}
        )
        result = parse_ai_json(completion.choices[0].message.content or "")
    except Exception as ai_error:
        print("Mock evaluation AI error:", ai_error)
        return jsonify({"error": "AI evaluation failed. Please try again."}), 502

    try:
        score = max(0, min(10, int(float(result.get("score", 0)))))
    except (TypeError, ValueError):
        score = 0

    strengths = result.get("strengths", [])
    improvements = result.get("areas_to_improve", result.get("areasToImprove", []))
    if not isinstance(strengths, list):
        strengths = [str(strengths)]
    if not isinstance(improvements, list):
        improvements = [str(improvements)]

    cleaned = {
        "score": score,
        "strengths": [str(x) for x in strengths[:4]],
        "areas_to_improve": [str(x) for x in improvements[:4]],
        "ideal_answer": str(result.get("ideal_answer", "")).strip()
    }

    uid = decoded["uid"]
    now = datetime.now(timezone.utc).isoformat()
    record = {
        "userId": uid,
        "questionId": str(data.get("questionId", "")),
        "question": question,
        "answer": answer,
        "score": score,
        "scorePercent": score * 10,
        "difficulty": difficulty,
        "sessionId": session_id,
        "feedback": cleaned,
        "date": firestore.SERVER_TIMESTAMP,
        "createdAt": firestore.SERVER_TIMESTAMP
    }

    try:
        top_ref = db.collection("mock_interviews").document()
        top_ref.set(record)
        db.collection("users").document(uid).collection("mock_interviews").document(top_ref.id).set(record)

        user_ref = db.collection("users").document(uid)
        user_snap = user_ref.get()
        existing = user_snap.to_dict() or {}
        history = (existing.get("scoreHistory") or {}).get("interview", []) or []
        history = history[-49:] + [{"score": score * 10, "date": now}]
        user_ref.set({
            "interviewScore": score * 10,
            "scoreHistory.interview": history,
            "stats.mockInterviews": firestore.Increment(1),
            "updatedAt": firestore.SERVER_TIMESTAMP
        }, merge=True)

        return jsonify({"success": True, "evaluation": cleaned, "attemptId": top_ref.id})
    except Exception as error:
        print("Mock evaluation save error:", error)
        return jsonify({"error": "Evaluation was generated but could not be saved."}), 500


@app.route("/dashboard/progress", methods=["GET"])
def dashboard_progress():
    decoded_or_response = _require_auth()
    if isinstance(decoded_or_response, tuple):
        return decoded_or_response

    if db is None:
        return jsonify({"error": "Firebase is not configured."}), 503

    uid = decoded_or_response["uid"]
    try:
        profile_snap = db.collection("users").document(uid).get()
        profile = profile_snap.to_dict() or {}

        attempts = []
        for snap in db.collection("coding_attempts").where("userId", "==", uid).stream():
            item = snap.to_dict() or {}
            item["id"] = snap.id
            attempts.append(item)

        solved = sum(1 for x in attempts if x.get("correct") is True)
        attempted = len(attempts)

        mock_scores = []
        for snap in db.collection("users").document(uid).collection("mock_interviews").stream():
            item = snap.to_dict() or {}
            try:
                mock_scores.append(float(item.get("score", 0)))
            except (TypeError, ValueError):
                pass

        lesson_docs = list(db.collection("users").document(uid).collection("lesson_progress").stream())
        lesson_total = len(lesson_docs)
        lesson_completed = sum(1 for snap in lesson_docs if (snap.to_dict() or {}).get("completed") is True)

        lesson_percent = round((lesson_completed / lesson_total) * 100) if lesson_total else 0
        coding_percent = round((solved / attempted) * 100) if attempted else 0
        interview_percent = round((sum(mock_scores) / len(mock_scores)) * 10) if mock_scores else 0

        return jsonify({
            "success": True,
            "lessons": {"completed": lesson_completed, "total": lesson_total, "percent": lesson_percent},
            "coding": {"solved": solved, "attempted": attempted, "percent": coding_percent},
            "interview": {"evaluated": len(mock_scores), "percent": interview_percent},
            "message": "Start practicing to build your progress." if not (lesson_total or attempted or mock_scores) else "Keep going — your preparation is being tracked."
        })
    except Exception as error:
        print("Progress load error:", error)
        return jsonify({"error": "Unable to load learning progress."}), 500


# =========================================================
# C CODING PRACTICE QUESTIONS
# =========================================================

@app.route("/c-questions", methods=["GET"])
def get_c_questions():

    try:

        questions_file = os.path.join(
            os.path.dirname(__file__),
            "questions",
            "cquestions.json"
        )

        if not os.path.exists(questions_file):

            return jsonify({
                "error": "cquestions.json not found."
            }), 404

        return send_from_directory(
            os.path.dirname(questions_file),
            "cquestions.json"
        )

    except Exception as error:

        print("C questions error:", error)

        return jsonify({
            "error": "Unable to load C questions."
        }), 500    


# =========================================================
# AI CHATBOT
# =========================================================

@app.route(
    "/ask",
    methods=["POST"]
)
def ask():

    try:

        data = request.get_json(
            silent=True
        ) or {}


        question = str(
            data.get(
                "question",
                ""
            )
        ).strip()


        if not question:

            return jsonify({
                "error":
                    "Please enter a question."
            }), 400


        completion = chat_client.chat.completions.create(

            model=MODEL,

            messages=[

                {
                    "role": "system",

                    "content": (
                        "You are NextHire AI, "
                        "a helpful career assistant "
                        "for college students. "

                        "Answer directly with only "
                        "the final answer. "

                        "Never show reasoning, "
                        "analysis, thinking steps, "
                        "internal instructions, "
                        "drafts, or hidden thoughts. "

                        "Keep answers concise and "
                        "easy to understand. "

                        "If the user asks for "
                        "bullet points, use bullet points. "

                        "If the user asks for a "
                        "specific number of points, "
                        "give exactly that number."
                    )
                },

                {
                    "role": "user",

                    "content":
                        question
                }

            ],

            temperature=0.2,

            max_tokens=250,

            extra_body={

                "chat_template_kwargs": {

                    "enable_thinking":
                        False
                }
            },

            timeout=60
        )


        answer = (

            completion
            .choices[0]
            .message
            .content

            or ""
        )


        return jsonify({

            "answer":
                answer.strip()

        })


    except Exception as error:

        print(
            "Chatbot error:",
            error
        )


        return jsonify({

            "error":
                f"AI request failed: {str(error)}"

        }), 500


# =========================================================
# ATS CHECKER
# =========================================================

ALLOWED_ATS_EXTENSIONS = {

    ".pdf",
    ".docx",
    ".txt"

}


MAX_ATS_FILE_SIZE = (
    5 * 1024 * 1024
)


MAX_RESUME_TEXT = 7000


# =========================================================
# EXTRACT RESUME TEXT
# =========================================================

def extract_resume_text(
    file_storage
):

    filename = (
        file_storage.filename
        or ""
    ).strip()


    extension = os.path.splitext(
        filename
    )[1].lower()


    if extension not in ALLOWED_ATS_EXTENSIONS:

        raise ValueError(
            "Only PDF, DOCX and TXT "
            "files are supported."
        )


    raw = file_storage.read()


    if len(raw) > MAX_ATS_FILE_SIZE:

        raise ValueError(
            "Resume file is too large. "
            "Maximum size is 5 MB."
        )


    if not raw:

        raise ValueError(
            "The uploaded resume is empty."
        )


    # -----------------------------------------------------
    # TXT
    # -----------------------------------------------------

    if extension == ".txt":

        text = raw.decode(
            "utf-8",
            errors="ignore"
        )


    # -----------------------------------------------------
    # PDF
    # -----------------------------------------------------

    elif extension == ".pdf":

        reader = PdfReader(
            io.BytesIO(raw)
        )


        pages = []


        for page in reader.pages:

            pages.append(
                page.extract_text()
                or ""
            )


        text = "\n".join(
            pages
        )


    # -----------------------------------------------------
    # DOCX
    # -----------------------------------------------------

    else:

        document = Document(
            io.BytesIO(raw)
        )


        paragraphs = [

            p.text

            for p in document.paragraphs

            if p.text.strip()

        ]


        table_text = []


        for table in document.tables:

            for row in table.rows:

                table_text.append(

                    " | ".join(

                        cell.text.strip()

                        for cell in row.cells

                    )

                )


        text = "\n".join(

            paragraphs +
            table_text

        )


    # -----------------------------------------------------
    # CLEAN TEXT
    # -----------------------------------------------------

    text = re.sub(
        r"\r\n?",
        "\n",
        text
    )


    text = re.sub(
        r"[ \t]+",
        " ",
        text
    )


    text = re.sub(
        r"\n{3,}",
        "\n\n",
        text
    ).strip()


    if not text:

        raise ValueError(

            "No readable text was found "
            "in the resume. "

            "If it is a scanned/image-only PDF, "
            "please use a text-based PDF or DOCX."
        )


    return text[
        :MAX_RESUME_TEXT
    ]


# =========================================================
# PARSE AI JSON
# =========================================================

def parse_ai_json(
    content
):

    content = (
        content or ""
    ).strip()


    # Remove markdown code fences

    if content.startswith("```"):

        content = re.sub(

            r"^```(?:json)?\s*",

            "",

            content,

            flags=re.I

        )


        content = re.sub(

            r"\s*```$",

            "",

            content

        ).strip()


    try:

        return json.loads(
            content
        )


    except json.JSONDecodeError:

        match = re.search(

            r"\{.*\}",

            content,

            flags=re.S

        )


        if match:

            return json.loads(
                match.group(0)
            )


        raise ValueError(
            "AI returned an invalid ATS result."
        )


# =========================================================
# CLEAN LIST
# =========================================================

def clean_list(
    value
):

    if not isinstance(
        value,
        list
    ):

        return []


    return [

        str(item).strip()

        for item in value

        if str(item).strip()

    ]


# =========================================================
# FAST LOCAL ATS FALLBACK
# =========================================================

COMMON_SKILLS = {
    "python", "java", "javascript", "typescript", "c", "c++", "c#",
    "html", "css", "sql", "mysql", "postgresql", "mongodb", "firebase",
    "flask", "django", "react", "node", "node.js", "git", "github",
    "docker", "aws", "azure", "gcp", "machine learning", "deep learning",
    "data science", "pandas", "numpy", "scikit-learn", "tensorflow",
    "pytorch", "rest api", "api", "oop", "dsa", "data structures",
    "algorithms", "linux", "excel", "power bi", "communication"
}

ROLE_SKILLS = {
    "software developer": {"python", "java", "c++", "javascript", "sql", "git", "api", "dsa", "oop", "data structures", "algorithms"},
    "software engineer": {"python", "java", "c++", "javascript", "sql", "git", "api", "dsa", "oop", "data structures", "algorithms"},
    "web developer": {"html", "css", "javascript", "react", "node.js", "sql", "git", "api"},
    "frontend developer": {"html", "css", "javascript", "react", "typescript", "git"},
    "backend developer": {"python", "java", "node.js", "flask", "django", "sql", "api", "git"},
    "data analyst": {"python", "sql", "excel", "power bi", "pandas", "numpy"},
    "data scientist": {"python", "sql", "pandas", "numpy", "scikit-learn", "machine learning", "statistics"},
    "machine learning engineer": {"python", "machine learning", "scikit-learn", "tensorflow", "pytorch", "pandas", "numpy"},
    "java developer": {"java", "sql", "oop", "spring", "git", "api"},
    "python developer": {"python", "flask", "django", "sql", "git", "api"},
}

def local_ats_analysis(job_role, resume_text):
    """Fast deterministic ATS result used when the AI service is slow/unavailable."""
    text = resume_text.lower()
    role = job_role.lower()

    required = set()
    for role_name, skills in ROLE_SKILLS.items():
        if role_name in role or any(word in role for word in role_name.split() if len(word) > 3):
            required.update(skills)

    # Add explicitly mentioned technical terms from the job role.
    for skill in COMMON_SKILLS:
        if skill in role:
            required.add(skill)

    if not required:
        required = set(COMMON_SKILLS)

    matched = sorted([s for s in required if s in text])
    missing = sorted([s for s in required if s not in text])

    sections = {
        "education": bool(re.search(r"\beducation\b|\bacademic\b|\bdegree\b", text)),
        "skills": bool(re.search(r"\bskills?\b|\btechnical skills?\b", text)),
        "projects": bool(re.search(r"\bprojects?\b", text)),
        "experience": bool(re.search(r"\bexperience\b|\binternship\b|\bwork history\b", text)),
        "contact": bool(re.search(r"@|\bphone\b|\bmobile\b|\blinkedin\b|\bgithub\b", text)),
    }

    score = 40
    score += min(35, int((len(matched) / max(1, len(required))) * 35))
    score += sum(4 for present in sections.values() if present)
    if len(resume_text) >= 700:
        score += 5
    score = max(0, min(100, score))

    strengths = []
    if matched:
        strengths.append("Resume contains relevant keywords: " + ", ".join(matched[:8]) + ".")
    if sections["projects"]:
        strengths.append("Projects section is present.")
    if sections["experience"]:
        strengths.append("Experience or internship information is present.")
    if sections["education"]:
        strengths.append("Education section is present.")
    if not strengths:
        strengths.append("Resume text was readable and could be analyzed.")

    formatting_issues = []
    if not sections["contact"]:
        formatting_issues.append("Add clear contact details such as email, phone, LinkedIn or GitHub.")
    if not sections["skills"]:
        formatting_issues.append("Add a clearly labelled Skills section.")
    if not sections["education"]:
        formatting_issues.append("Add a clearly labelled Education section.")
    if not sections["projects"]:
        formatting_issues.append("Add a Projects section if you have relevant projects.")

    suggestions = []
    if missing:
        suggestions.append("Consider adding relevant skills/keywords that you genuinely have: " + ", ".join(missing[:8]) + ".")
    suggestions.append("Use clear section headings and simple ATS-readable formatting.")
    suggestions.append("Tailor the professional summary and project descriptions to the target role.")
    suggestions.append("Do not add skills or experience that you do not actually have.")

    return {
        "score": score,
        "summary": (
            f"Local ATS analysis completed for the '{job_role}' role. "
            f"The resume matched {len(matched)} of {len(required)} role-relevant keywords."
        ),
        "matched_keywords": matched[:12],
        "missing_keywords": missing[:12],
        "strengths": strengths[:6],
        "formatting_issues": formatting_issues[:6],
        "suggestions": suggestions[:6],
        "source": "local_fallback"
    }


# =========================================================
# ATS ANALYZE
# =========================================================

@app.route(
    "/ats-analyze",
    methods=["POST"]
)
def ats_analyze():

    try:

        # -------------------------------------------------
        # JOB ROLE
        # -------------------------------------------------

        job_role = str(

            request.form.get(
                "jobRole",
                ""
            )

        ).strip()


        # -------------------------------------------------
        # RESUME
        # -------------------------------------------------

        resume_file = (
            request.files.get(
                "resume"
            )
        )


        if not job_role:

            return jsonify({

                "error":
                    "Please enter your target job role."

            }), 400


        if (
            not resume_file
            or not resume_file.filename
        ):

            return jsonify({

                "error":
                    "Please upload your resume."

            }), 400


        # -------------------------------------------------
        # EXTRACT RESUME
        # -------------------------------------------------

        resume_text = extract_resume_text(
            resume_file
        )


        # -------------------------------------------------
        # ATS PROMPT
        # -------------------------------------------------

        prompt = f"""

Analyze this resume for the target job role:

{job_role}

Return ONLY valid JSON.

Do not use markdown.

Do not include explanations outside JSON.

Use exactly these keys:

"score": integer from 0 to 100,

"summary": short string,

"matched_keywords": array of strings,

"missing_keywords": array of strings,

"strengths": array of strings,

"formatting_issues": array of strings,

"suggestions": array of strings.

Evaluate:

1. Keyword relevance
2. Technical skills
3. Experience
4. Education
5. Projects
6. Resume formatting
7. ATS readability
8. Overall compatibility with the target job role

Do not invent experience or skills
that are not present in the resume.

RESUME:

{resume_text}

"""


# -------------------------------------------------
        # ATS ANALYSIS
        # -------------------------------------------------
        # Local ATS is the default so ATS stays independent from the
        # NVIDIA chatbot API/rate limit. Set USE_AI_ATS=true in .env
        # only if NVIDIA AI enhancement for ATS is specifically needed.
        use_ai_ats = os.getenv("USE_AI_ATS", "false").strip().lower() == "true"

        if use_ai_ats:
            try:
                completion = ats_client.chat.completions.create(
                    model=MODEL,
                    messages=[
                        {
                            "role": "system",
                            "content": (
                                "You are an ATS resume analyzer. "
                                "Return only valid JSON with exactly the requested keys. "
                                "No markdown and no reasoning."
                            )
                        },
                        {
                            "role": "user",
                            "content": prompt
                        }
                    ],
                    temperature=0.1,
                    max_tokens=650,
                    extra_body={
                        "chat_template_kwargs": {
                            "enable_thinking": False
                        }
                    }
                )
                ai_content = completion.choices[0].message.content or ""
                result = parse_ai_json(ai_content)
                result["source"] = "ai"
            except Exception as ai_error:
                print("ATS AI unavailable, using local ATS:", ai_error)
                result = local_ats_analysis(job_role, resume_text)
        else:
            result = local_ats_analysis(job_role, resume_text)

        # SCORE
        # -------------------------------------------------

        try:

            score = int(

                result.get(
                    "score",
                    0
                )

            )

        except (
            TypeError,
            ValueError
        ):

            score = 0


        score = max(
            0,
            min(
                100,
                score
            )
        )


        # -------------------------------------------------
        # CLEAN RESULT
        # -------------------------------------------------

        cleaned_result = {

            "score":
                score,

            "summary":
                str(

                    result.get(
                        "summary",
                        ""
                    )

                ).strip(),

            "matched_keywords":
                clean_list(

                    result.get(
                        "matched_keywords"
                    )

                ),

            "missing_keywords":
                clean_list(

                    result.get(
                        "missing_keywords"
                    )

                ),

            "strengths":
                clean_list(

                    result.get(
                        "strengths"
                    )

                ),

            "formatting_issues":
                clean_list(

                    result.get(
                        "formatting_issues"
                    )

                ),

            "suggestions":
                clean_list(

                    result.get(
                        "suggestions"
                    )

                )
        }


        # -------------------------------------------------
        # RESPONSE
        # -------------------------------------------------

        return jsonify({

            "success":
                True,

            "filename":
                resume_file.filename,

            "jobRole":
                job_role,

            "result":
                cleaned_result
        })


    except ValueError as error:

        print(
            "ATS validation error:",
            error
        )


        return jsonify({

            "error":
                str(error)

        }), 400


    except Exception as error:

        print(
            "ATS analysis error:",
            error
        )


        return jsonify({

            "error":
                f"ATS analysis failed: {str(error)}"

        }), 500


# =========================================================
# SAVE RESUME
# =========================================================

@app.route(
    "/save-resume",
    methods=["POST"]
)
def save_resume():

    try:

        if db is None:

            return jsonify({

                "error": (
                    "Firebase is not configured. "
                    "Please add firebase-service-account.json."
                )

            }), 503


        decoded_or_response = _require_auth()
        if isinstance(decoded_or_response, tuple):
            return decoded_or_response
        decoded = decoded_or_response

        data = request.get_json(
            silent=True
        ) or {}


        resume = data.get(
            "resume"
        )


        if not resume:

            return jsonify({

                "error":
                    "No resume data received."

            }), 400


        user_id = decoded["uid"]


        resume_id = str(

            data.get(
                "resumeId",
                ""
            )

        ).strip()


        if not resume_id:

            resume_id = str(
                uuid.uuid4()
            )


        resume_data = {

            "userId":
                user_id,

            "resumeId":
                resume_id,

            "resume":
                resume,

            "updatedAt":
                firestore.SERVER_TIMESTAMP
        }


        db.collection(
            "users"
        ) \
        .document(
            user_id
        ) \
        .collection(
            "resumes"
        ) \
        .document(
            resume_id
        ) \
        .set(
            resume_data,
            merge=True
        )


        return jsonify({

            "success":
                True,

            "message":
                "Resume saved successfully.",

            "resumeId":
                resume_id
        })


    except Exception as error:

        print(
            "Resume save error:",
            error
        )


        return jsonify({

            "error":
                "Unable to save resume."

        }), 500


# =========================================================
# GET SAVED RESUME
# =========================================================

@app.route(
    "/get-resume/<user_id>/<resume_id>",
    methods=["GET"]
)
def get_resume(
    user_id,
    resume_id
):

    try:

        decoded_or_response = _require_auth()
        if isinstance(decoded_or_response, tuple):
            return decoded_or_response
        decoded = decoded_or_response

        if decoded["uid"] != user_id:
            return jsonify({"error": "You can only access your own resume."}), 403

        if db is None:

            return jsonify({

                "error":
                    "Firebase is not configured."

            }), 503


        document = (

            db.collection(
                "users"
            )

            .document(
                user_id
            )

            .collection(
                "resumes"
            )

            .document(
                resume_id
            )

            .get()

        )


        if not document.exists:

            return jsonify({

                "error":
                    "Resume not found."

            }), 404


        return jsonify({

            "success":
                True,

            "resume":
                document.to_dict()

        })


    except Exception as error:

        print(
            "Get resume error:",
            error
        )


        return jsonify({

            "error":
                "Unable to load resume."

        }), 500


# =========================================================
# FIREBASE TEST
# =========================================================

@app.route(
    "/test-firebase",
    methods=["GET"]
)
def test_firebase():

    if db is None:

        return jsonify({

            "success":
                False,

            "message":
                "Firebase is not configured."

        }), 503


    return jsonify({

        "success":
            True,

        "message":
            "Firebase connection is working."

    })


# =========================================================
# HEALTH CHECK
# =========================================================

@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "ok": True,
        "nvidia_key_loaded": bool(api_key),
        "firebase_connected": db is not None,
        "ats_mode": "ai" if os.getenv("USE_AI_ATS", "false").strip().lower() == "true" else "local"
    })


# SERVE FRONTEND
# =========================================================

@app.route("/", methods=["GET"])
def serve_index():
    return send_from_directory(
        os.path.dirname(os.path.abspath(__file__)),
        "index.html"
    )


@app.route("/<path:filename>", methods=["GET"])
def serve_frontend_file(filename):
    # Serve only known frontend files; API routes above remain unchanged.
    allowed = {"index.html", "style.css", "script.js"}
    if filename in allowed:
        return send_from_directory(
            os.path.dirname(os.path.abspath(__file__)),
            filename
        )
    return jsonify({"error": "Not found."}), 404


# =========================================================
# RUN SERVER
# =========================================================



# =========================================================
# PROGRAMMING NOTES AND QUESTION BANK
# =========================================================

PROGRAMMING_ROOT = os.path.join(
    os.path.dirname(os.path.abspath(__file__))
)

LANGUAGE_CONFIG = {
    "c": {
        "name": "C",
        "notes_dir": os.path.join(PROGRAMMING_ROOT, "c", "c"),
        "questions_file": os.path.join(PROGRAMMING_ROOT, "questions", "c_questions.json"),
        "topics": {
            "01-introduction.md": "Introduction to C",
            "02-structure-of-c-program.md": "Structure of C Program",
            "03-variables-and-constants.md": "Variables and Constants",
            "04-data-types.md": "Data Types",
            "05-input-output.md": "Input / Output",
            "06-operators.md": "Operators",
            "07-conditional-statements.md": "Conditional Statements",
            "08-loops.md": "Loops",
            "09-functions.md": "Functions",
            "10-arrays.md": "Arrays",
            "11-strings.md": "Strings",
            "12-pointers.md": "Pointers",
            "13-structures-and-unions.md": "Structures and Unions",
            "14-enum-and-typedef.md": "Enum and Typedef",
            "15-storage-classes.md": "Storage Classes",
            "18-preprocessor.md": "Preprocessor",
            "command-line-arguments.md": "Command-Line Arguments",
            "common-programs.md": "Common C Programs",
            "dynamic-memory-allocation.md": "Dynamic Memory Allocation",
            "file-handling.md": "File Handling"
        }
    },
    "cpp": {
        "name": "C++",
        "notes_dir": os.path.join(PROGRAMMING_ROOT, "cpp", "cpp"),
        "questions_file": os.path.join(PROGRAMMING_ROOT, "questions", "cpp_questions.json")
    },
    "java": {
        "name": "Java",
        "notes_dir": os.path.join(PROGRAMMING_ROOT, "java", "java"),
        "questions_file": os.path.join(PROGRAMMING_ROOT, "questions", "java_questions.json")
    }
}

MOCK_INTERVIEW_QUESTIONS_FILE = os.path.join(
    PROGRAMMING_ROOT, "questions", "mock_interview_questions.json"
)

MOCK_INTERVIEW_COUNTS = {
    "easy": 20,
    "moderate": 35,
    "hard": 50
}

# Default number of questions handed out per Coding Practice session.
# Kept well below the full bank per language/difficulty so different users
# (and different sessions for the same user) see meaningfully different sets.
CODING_PRACTICE_DEFAULT_COUNT = 15
CODING_PRACTICE_MAX_COUNT = 40

for language in ("cpp", "java"):
    topic_map = {}
    directory = LANGUAGE_CONFIG[language]["notes_dir"]

    if os.path.isdir(directory):
        for filename in sorted(os.listdir(directory)):
            if filename.lower().endswith(".md"):
                title = os.path.splitext(filename)[0]
                title = re.sub(r"^\d+-", "", title)
                title = title.replace("-", " ").replace("_", " ")
                topic_map[filename] = title.title()

    LANGUAGE_CONFIG[language]["topics"] = topic_map


@app.route("/notes/<language>/topics", methods=["GET"])
def programming_topics(language):

    language = language.lower()

    config = LANGUAGE_CONFIG.get(language)

    if not config:
        return jsonify({
            "error": "Unsupported programming language."
        }), 404

    try:

        if not os.path.isdir(config["notes_dir"]):
            return jsonify({
                "error": f"{config['name']} notes folder was not found."
            }), 404

        topics = []

        for filename, title in config["topics"].items():

            path = os.path.join(
                config["notes_dir"],
                filename
            )

            if os.path.isfile(path):

                topics.append({
                    "filename": filename,
                    "title": title
                })

        return jsonify({
            "success": True,
            "language": config["name"],
            "topics": topics
        })

    except Exception as error:

        print("Programming topics error:", error)

        return jsonify({
            "error": "Unable to load programming topics."
        }), 500


@app.route("/notes/<language>/note/<path:filename>", methods=["GET"])
def programming_note(language, filename):

    language = language.lower()

    config = LANGUAGE_CONFIG.get(language)

    if not config:
        return jsonify({
            "error": "Unsupported programming language."
        }), 404

    try:

        # Only allow files known by the topic map.
        if filename not in config["topics"]:
            return jsonify({
                "error": "Note not found."
            }), 404

        path = os.path.join(
            config["notes_dir"],
            filename
        )

        if not os.path.isfile(path):
            return jsonify({
                "error": "Note file is missing."
            }), 404

        with open(
            path,
            "r",
            encoding="utf-8"
        ) as file:

            content = file.read()

        return jsonify({
            "success": True,
            "language": config["name"],
            "filename": filename,
            "title": config["topics"][filename],
            "content": content
        })

    except UnicodeDecodeError:

        return jsonify({
            "error": "This note could not be read as UTF-8 text."
        }), 500

    except Exception as error:

        print("Programming note error:", error)

        return jsonify({
            "error": "Unable to load this note."
        }), 500


@app.route("/questions/<language>", methods=["GET"])
def programming_questions(language):

    language = language.lower()

    config = LANGUAGE_CONFIG.get(language)

    if not config:
        return jsonify({
            "error": "Unsupported programming language."
        }), 404

    try:

        if not os.path.isfile(
            config["questions_file"]
        ):
            return jsonify({
                "error": f"{config['name']} question bank was not found."
            }), 404

        with open(
            config["questions_file"],
            "r",
            encoding="utf-8"
        ) as file:

            questions = json.load(file)

        if not isinstance(questions, list):
            raise ValueError(
                "Question bank must contain a JSON array."
            )

        return jsonify({
            "success": True,
            "language": config["name"],
            "total": len(questions),
            "questions": questions
        })

    except json.JSONDecodeError:

        return jsonify({
            "error": f"{config['name']} question bank contains invalid JSON."
        }), 500

    except Exception as error:

        print("Programming questions error:", error)

        return jsonify({
            "error": "Unable to load question bank."
        }), 500


# =========================================================
# CODING PRACTICE - RANDOMIZED SESSION
# =========================================================
# Instead of always returning the full, fixed-order question bank for a
# language/difficulty, this returns a freshly randomized, topic-diverse
# subset sized for one practice session, and avoids repeating questions
# the same user saw recently.

@app.route("/coding-practice/session", methods=["GET"])
def coding_practice_session():

    decoded_or_response = _require_auth()
    if isinstance(decoded_or_response, tuple):
        return decoded_or_response
    decoded = decoded_or_response

    language = (request.args.get("language") or "c").lower()
    difficulty = request.args.get("difficulty")
    user_id = decoded["uid"]

    try:
        count = int(request.args.get("count", CODING_PRACTICE_DEFAULT_COUNT))
    except (TypeError, ValueError):
        count = CODING_PRACTICE_DEFAULT_COUNT

    count = max(1, min(count, CODING_PRACTICE_MAX_COUNT))

    config = LANGUAGE_CONFIG.get(language)

    if not config:
        return jsonify({
            "error": "Unsupported programming language."
        }), 404

    try:
        if not os.path.isfile(config["questions_file"]):
            return jsonify({
                "error": f"{config['name']} question bank was not found."
            }), 404

        pool = question_engine.load_bank(config["questions_file"])

        bank_key = f"coding-practice:{language}:{(difficulty or 'all').lower()}"

        selected = question_engine.build_session(
            pool,
            count,
            user_id,
            bank_key,
            difficulty=difficulty,
            db=db,
            firestore_module=firestore
        )

        return jsonify({
            "success": True,
            "language": config["name"],
            "difficulty": difficulty,
            "requested": count,
            "total": len(selected),
            "pool_size": len(pool),
            "questions": selected
        })

    except Exception as error:

        print("Coding practice session error:", error)

        return jsonify({
            "error": "Unable to build a practice session."
        }), 500


# =========================================================
# MOCK INTERVIEW - RANDOMIZED SESSION
# =========================================================
# Builds a diverse, randomized question set sized to the selected
# difficulty (Easy: 20, Moderate: 35, Hard: 50), avoiding repeats of the
# same algorithm/topic cluster and the user's recently-seen questions.
# Each question's hint is trimmed to the tier appropriate for its own
# difficulty (detailed for Easy, minimal for Hard).

@app.route("/mock-interview/session", methods=["GET", "POST"])
def mock_interview_session():

    if request.method == "POST":
        payload = request.get_json(silent=True) or {}
    else:
        payload = request.args

    decoded_or_response = _require_auth()
    if isinstance(decoded_or_response, tuple):
        return decoded_or_response
    decoded = decoded_or_response

    difficulty = str(payload.get("difficulty", "easy")).lower()

    if difficulty not in MOCK_INTERVIEW_COUNTS:
        return jsonify({
            "error": "difficulty must be one of: easy, moderate, hard"
        }), 400

    user_id = decoded["uid"]

    count = MOCK_INTERVIEW_COUNTS[difficulty]

    try:
        if not os.path.isfile(MOCK_INTERVIEW_QUESTIONS_FILE):
            return jsonify({
                "error": "Mock interview question bank was not found."
            }), 404

        pool = question_engine.load_bank(MOCK_INTERVIEW_QUESTIONS_FILE)

        bank_key = f"mock-interview:{difficulty}"

        selected = question_engine.build_session(
            pool,
            count,
            user_id,
            bank_key,
            difficulty=difficulty,
            db=db,
            firestore_module=firestore
        )

        # Only surface the hint tier matching this session's difficulty --
        # detailed for Easy, a short nudge for Moderate, a minimal
        # conceptual clue for Hard -- per the adaptive hint system.
        questions_out = []
        for q in selected:
            q_copy = dict(q)
            hints = q_copy.pop("hints", {}) or {}
            q_copy["hint"] = hints.get(difficulty, "")
            questions_out.append(q_copy)

        topics_covered = sorted({
            q.get("topic", "General") for q in selected
        })

        return jsonify({
            "success": True,
            "difficulty": difficulty,
            "requested": count,
            "total": len(questions_out),
            "pool_size": len(pool),
            "topics_covered": topics_covered,
            "questions": questions_out
        })

    except Exception as error:

        print("Mock interview session error:", error)

        return jsonify({
            "error": "Unable to build a mock interview session."
        }), 500


# =========================================================
# MOCK INTERVIEW - OPTIONAL AI-GENERATED QUESTION
# =========================================================
# Supplements the static bank with a single freshly AI-generated question,
# respecting the selected difficulty and steering away from topics already
# used in the current session to preserve diversity.

@app.route("/mock-interview/ai-question", methods=["POST"])
def mock_interview_ai_question():

    decoded_or_response = _require_auth()
    if isinstance(decoded_or_response, tuple):
        return decoded_or_response

    try:
        data = request.get_json(silent=True) or {}

        difficulty = str(data.get("difficulty", "easy")).lower()

        if difficulty not in MOCK_INTERVIEW_COUNTS:
            return jsonify({
                "error": "difficulty must be one of: easy, moderate, hard"
            }), 400

        used_topics = data.get("usedTopics", [])
        if not isinstance(used_topics, list):
            used_topics = []
        used_topics = [str(t) for t in used_topics][:40]

        language = str(data.get("language", "")).strip()

        hint_depth = {
            "easy": "a detailed, multi-sentence hint that explains the "
                    "approach and gives a small example, without revealing "
                    "the full answer",
            "moderate": "a short one-sentence hint pointing to the relevant "
                        "concept or data structure, without explaining the "
                        "full approach",
            "hard": "a minimal, one-sentence conceptual clue only"
        }[difficulty]

        avoid_line = (
            f"Avoid these topics/algorithms already used in this session: "
            f"{', '.join(used_topics)}. " if used_topics else ""
        )

        language_line = (
            f"Prefer examples relevant to {language} where natural. "
            if language else ""
        )

        prompt = (
            "Generate exactly one realistic, technically valid, solvable "
            f"{difficulty}-difficulty interview question for a "
            "software engineering mock interview. "
            f"{avoid_line}{language_line}"
            "Respond ONLY with a single JSON object (no markdown fences, "
            "no preamble, no extra text) with exactly these keys: "
            "\"topic\" (string), \"algorithm\" (string), "
            "\"question\" (string, a clear problem statement), "
            "\"expected_concepts\" (string, 1-2 sentences on what a good "
            "answer should cover), "
            f"\"hint\" (string, {hint_depth}), "
            "\"example\" (string, a short example or empty string if not "
            "applicable)."
        )

        completion = chat_client.chat.completions.create(
            model=MODEL,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are an expert technical interviewer generating "
                        "a single realistic interview question as strict "
                        "JSON. Never include reasoning, markdown, or any "
                        "text outside the JSON object."
                    )
                },
                {
                    "role": "user",
                    "content": prompt
                }
            ],
            temperature=0.7,
            max_tokens=500
        )

        raw = completion.choices[0].message.content.strip()

        # Defensive cleanup in case the model wraps the JSON in fences.
        if raw.startswith("```"):
            raw = raw.strip("`")
            if raw.lower().startswith("json"):
                raw = raw[4:]
            raw = raw.strip()

        try:
            question_data = json.loads(raw)
        except json.JSONDecodeError:
            return jsonify({
                "error": "AI response was not valid JSON. Please try again."
            }), 502

        question_data["difficulty"] = difficulty
        question_data["source"] = "ai-generated"

        return jsonify({
            "success": True,
            "question": question_data
        })

    except Exception as error:

        print("Mock interview AI question error:", error)

        return jsonify({
            "error": "Unable to generate an AI question right now."
        }), 500


if __name__ == "__main__":

    print(
        "----------------------------------------"
    )

    print(
        "       NextHire AI Backend"
    )

    print(
        "----------------------------------------"
    )

    print(
        "AI Model:",
        MODEL
    )

    print(
        "Server: http://127.0.0.1:5000"
    )

    print(
        "----------------------------------------"
    )


    app.run(

        host="127.0.0.1",

        port=5000,

        debug=True

    )   