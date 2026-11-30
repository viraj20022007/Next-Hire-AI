"""
question_engine.py

Randomized, diversity-aware question selection for NextHire AI.

Used by:
  - /coding-practice/session  (C / C++ / Java MCQ practice)
  - /mock-interview/session   (broad topic mock interview)

Design goals (per product spec):
  1. Every session is freshly randomized and shuffled.
  2. Selection favors topic + algorithm diversity over dumping the same
     cluster of questions together.
  3. Per-user history is tracked (file-backed, Firestore-backed if available)
     so recently-seen questions are avoided where the pool allows it.
  4. No single point of failure: if history storage is unavailable for any
     reason, selection still works -- it just can't personalize by history.
"""

import os
import json
import math
import random
import threading

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
HISTORY_FILE = os.path.join(DATA_DIR, "practice_history.json")

_lock = threading.Lock()
_bank_cache = {}


# =========================================================
# QUESTION BANK LOADING (cached per file path)
# =========================================================

def load_bank(path):
    """Load and cache a JSON question bank (list of question dicts)."""
    mtime = os.path.getmtime(path) if os.path.isfile(path) else None

    cached = _bank_cache.get(path)
    if cached and cached[0] == mtime:
        return cached[1]

    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)

    if not isinstance(data, list):
        raise ValueError("Question bank must be a JSON array.")

    _bank_cache[path] = (mtime, data)
    return data


# =========================================================
# USER IDENTIFICATION
# =========================================================

def resolve_user_id(payload):
    """
    Resolve a stable identifier for the requester.
    Falls back to a generic bucket if the client sends nothing, so the
    app keeps working even before a real auth/localStorage id is wired up.
    """
    if not payload:
        return "anonymous"

    user_id = payload.get("userId") or payload.get("user_id")

    if not user_id or not isinstance(user_id, str):
        return "anonymous"

    return user_id.strip()[:120] or "anonymous"


# =========================================================
# HISTORY STORAGE (local JSON file, best-effort)
# =========================================================

def _ensure_data_dir():
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
    except Exception as error:
        print("question_engine: could not create data dir:", error)


def _load_history_file():
    _ensure_data_dir()

    if not os.path.isfile(HISTORY_FILE):
        return {}

    try:
        with open(HISTORY_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception as error:
        print("question_engine: history file unreadable, resetting:", error)
        return {}


def _save_history_file(history):
    _ensure_data_dir()

    try:
        tmp_path = HISTORY_FILE + ".tmp"
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(history, f)
        os.replace(tmp_path, HISTORY_FILE)
    except Exception as error:
        print("question_engine: could not persist history:", error)


def get_recent_ids(user_id, bank_key, limit=400):
    """Return the set of question ids this user has recently seen for a bank."""
    with _lock:
        history = _load_history_file()
        bucket = history.get(user_id, {}).get(bank_key, {})
        return set(bucket.get("recent_ids", [])[-limit:])


def record_session(user_id, bank_key, question_ids, keep_last=400, db=None,
                    firestore_module=None):
    """Append this session's question ids to the user's history."""
    if not question_ids:
        return

    with _lock:
        history = _load_history_file()
        user_bucket = history.setdefault(user_id, {})
        bank_bucket = user_bucket.setdefault(bank_key, {"recent_ids": []})

        recent = bank_bucket.get("recent_ids", [])
        recent.extend(question_ids)
        # Keep the most recent N ids, de-duplicated, order preserved.
        seen = set()
        trimmed = []
        for qid in reversed(recent):
            if qid in seen:
                continue
            seen.add(qid)
            trimmed.append(qid)
            if len(trimmed) >= keep_last:
                break
        trimmed.reverse()

        bank_bucket["recent_ids"] = trimmed
        _save_history_file(history)

    # Best-effort mirror to Firestore if configured; never blocks or raises.
    if db is not None:
        try:
            db.collection("practice_history").document(user_id).collection(
                "banks"
            ).document(bank_key).set(
                {
                    "recent_ids": trimmed[-keep_last:],
                    "updated_at": (
                        firestore_module.SERVER_TIMESTAMP
                        if firestore_module else None
                    ),
                },
                merge=True,
            )
        except Exception as error:
            print("question_engine: Firestore mirror failed (non-fatal):", error)


# =========================================================
# DIVERSE RANDOM SELECTION
# =========================================================

def select_session(pool, count, exclude_ids=None):
    """
    Pick `count` questions from `pool`, favoring:
      - freshness (questions not in exclude_ids first)
      - topic diversity (round-robin across topics)
      - algorithm diversity (soft cap on repeats of the same algorithm/tag)
    Falls back gracefully to a fully random selection if the pool is small
    or too homogeneous to satisfy diversity constraints.
    """
    if not pool:
        return []

    exclude_ids = exclude_ids or set()
    count = min(count, len(pool))

    working = list(pool)
    random.shuffle(working)

    fresh = [q for q in working if q.get("id") not in exclude_ids]
    seen = [q for q in working if q.get("id") in exclude_ids]

    # Prefer fresh questions; top off with previously-seen ones only if the
    # fresh pool can't fill the requested count.
    ordered_candidates = fresh + seen

    by_topic = {}
    topic_order = []
    for q in ordered_candidates:
        topic = q.get("topic", "General")
        if topic not in by_topic:
            by_topic[topic] = []
            topic_order.append(topic)
        by_topic[topic].append(q)

    random.shuffle(topic_order)

    num_topics = max(1, len(topic_order))
    max_per_algorithm = max(2, math.ceil(count / num_topics) + 1)

    selected = []
    selected_ids = set()
    algo_counts = {}

    cursor = {t: 0 for t in topic_order}

    progress = True
    while len(selected) < count and progress:
        progress = False
        for topic in topic_order:
            if len(selected) >= count:
                break
            bucket = by_topic[topic]
            idx = cursor[topic]
            while idx < len(bucket):
                candidate = bucket[idx]
                idx += 1
                cid = candidate.get("id")
                if cid in selected_ids:
                    continue
                algo = candidate.get("algorithm") or candidate.get("topic", "General")
                if algo_counts.get(algo, 0) >= max_per_algorithm:
                    continue
                selected.append(candidate)
                selected_ids.add(cid)
                algo_counts[algo] = algo_counts.get(algo, 0) + 1
                progress = True
                break
            cursor[topic] = idx

    # Relax the algorithm cap if diversity constraints left us short.
    if len(selected) < count:
        for q in ordered_candidates:
            if len(selected) >= count:
                break
            if q.get("id") in selected_ids:
                continue
            selected.append(q)
            selected_ids.add(q.get("id"))

    random.shuffle(selected)
    return selected[:count]


def build_session(pool, count, user_id, bank_key, difficulty=None, db=None,
                   firestore_module=None):
    """
    High-level helper: filter by difficulty (if given), pull recent history,
    select a diverse random session, record it, and return the questions.
    """
    filtered = pool
    if difficulty:
        difficulty_lower = str(difficulty).lower()
        filtered = [
            q for q in pool
            if str(q.get("difficulty", "")).lower() == difficulty_lower
        ]

    exclude_ids = get_recent_ids(user_id, bank_key)
    selected = select_session(filtered, count, exclude_ids=exclude_ids)

    record_session(
        user_id,
        bank_key,
        [q.get("id") for q in selected if q.get("id") is not None],
        db=db,
        firestore_module=firestore_module,
    )

    return selected
