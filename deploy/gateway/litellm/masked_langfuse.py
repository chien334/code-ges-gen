"""Secret-masking LiteLLM callback logger for CodeVista AI Gateway.

Deep-clones and redacts secrets from LLM request/response payloads without ever
mutating live LiteLLM objects, then forwards the masked audit record to:
  1. Self-hosted Langfuse v3 (`POST ${LANGFUSE_HOST}/api/public/ingestion`)
  2. CodeVista Auth Broker PostgreSQL (`codevista_broker.masked_io_logs`)

Designed to import cleanly even without `litellm`, `httpx`, `asyncpg`, or
`psycopg` installed so unit tests can run with Python's standard library.
"""

from __future__ import annotations

import asyncio
import dataclasses
import datetime as dt
import json
import logging
import math
import os
import re
import uuid
from typing import Any, Mapping, Sequence

try:
    from litellm.integrations.custom_logger import CustomLogger  # type: ignore[import-not-found]
except ImportError:  # pragma: no cover - standalone unit test mode

    class CustomLogger:  # type: ignore[no-redef]
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            pass


try:
    import httpx  # type: ignore[import-not-found]
except ImportError:  # pragma: no cover
    httpx = None  # type: ignore[assignment]

try:
    import asyncpg  # type: ignore[import-not-found]
except ImportError:  # pragma: no cover
    asyncpg = None  # type: ignore[assignment]

try:
    import psycopg  # type: ignore[import-not-found]
except ImportError:  # pragma: no cover
    psycopg = None  # type: ignore[assignment]


logger = logging.getLogger("codevista.masked_langfuse")

MAX_DEPTH = 16
MAX_STRING_BYTES = 128 * 1024
TRUNCATED_SUFFIX = "...[TRUNCATED]"
SHANNON_THRESHOLD = 3.8
MIN_HIGH_ENTROPY_LEN = 20
SAFE_HEADER_TOKEN_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")

# Patterns aligned with packages/core/src/plugin/workflow/secret-scan.ts
PEM_BLOCK_RE = re.compile(
    r"-----BEGIN (?:(?:RSA|EC|OPENSSH|DSA|PGP|ENCRYPTED) )?PRIVATE KEY-----"
    r"[\s\S]*?"
    r"-----END (?:(?:RSA|EC|OPENSSH|DSA|PGP|ENCRYPTED) )?PRIVATE KEY-----"
)
PEM_TRUNCATED_RE = re.compile(
    r"-----BEGIN (?:(?:RSA|EC|OPENSSH|DSA|PGP|ENCRYPTED) )?PRIVATE KEY-----"
    r"(?:[ \t]*\r?\n[A-Za-z0-9+/=]{16,})*"
)

DB_PASSWORD_RE = re.compile(
    r"\b(postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|rediss)://"
    r"([^:\s/@]+):([^\s\"'`@]+)@"
    r"(?=[A-Za-z0-9.\[\]-]+(?::\d+)?(?:[/\"'`?\s]|$))",
    re.IGNORECASE,
)

TEMPLATE_VAR_RE = re.compile(r"^(?:\$\{[A-Za-z0-9_.:-]+\}|<[A-Za-z0-9_.-]+>)$")

# Order matters: more specific structured secrets run before generic patterns.
STRUCTURED_SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("aws-access-key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    (
        "github-token",
        re.compile(r"\b(?:gh[pous]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{22,})\b"),
    ),
    ("gitlab-token", re.compile(r"\bglpat-[A-Za-z0-9_-]{20,}\b")),
    ("slack-token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b")),
    ("stripe-live-key", re.compile(r"\bsk_live_[A-Za-z0-9]{16,}\b")),
    (
        "provider-sk-key",
        re.compile(r"\bsk-(?:proj-|svcacct-|ant-api\d+-)?[A-Za-z0-9_-]{20,}\b"),
    ),
    ("codevista-token", re.compile(r"\b(?:cvrt|cvac|cvdc)_[A-Za-z0-9_-]{12,}\b")),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z_-]{35,}\b")),
    (
        "jwt-token",
        re.compile(
            r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b"
        ),
    ),
)

BEARER_RE = re.compile(
    r"\b(Bearer[ \t]+)([A-Za-z0-9._~+/=-]{20,})\b",
    re.IGNORECASE,
)

_SECRET_FIELD_EXPR = (
    r"(?:api_?key|secret|password|passwd|token|"
    r"private_?key|access_?key|client_?secret|auth_?token)"
)

HIGH_ENTROPY_QUOTED_RE = re.compile(
    rf"({_SECRET_FIELD_EXPR}\b[^=\r\n:]{{0,24}}[=:]\s*(['\"`]))"
    r"((?:\\.|[^\\\r\n])*?)"
    r"(\2)",
    re.IGNORECASE,
)

HIGH_ENTROPY_UNQUOTED_RE = re.compile(
    rf"({_SECRET_FIELD_EXPR}\b[^=\r\n:]{{0,24}}[=:]\s*)"
    r"([^\s'\"`,;}\])#]{20,})",
    re.IGNORECASE,
)

SECRET_DICT_KEY_RE = re.compile(rf"(?:^|[._-]){_SECRET_FIELD_EXPR}$", re.IGNORECASE)

BLOCKING_SECRET_RULES: frozenset[str] = frozenset(
    {
        "pem-private-key",
        "aws-access-key",
        "github-token",
        "gitlab-token",
        "slack-token",
        "stripe-live-key",
        "provider-sk-key",
        "codevista-token",
        "google-api-key",
    }
)

_MODEL_PARAM_ALLOWLIST: tuple[str, ...] = (
    "temperature",
    "top_p",
    "max_tokens",
    "max_completion_tokens",
    "presence_penalty",
    "frequency_penalty",
    "seed",
    "stream",
    "stop",
    "response_format",
)

_INSERT_AUDIT_SQL_ASYNCPG = """
INSERT INTO masked_io_logs (
    id,
    created_at,
    trace_id,
    status,
    user_id,
    user_email,
    team_id,
    project_id,
    key_alias,
    session_id,
    client_type,
    model,
    prompt_tokens,
    completion_tokens,
    total_tokens,
    cost_usd,
    latency_ms,
    secrets_masked_count,
    secrets_masked_rules,
    input_json,
    output_json,
    error_message
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
    $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22
)
"""

_INSERT_AUDIT_SQL_PSYCOPG = """
INSERT INTO masked_io_logs (
    id,
    created_at,
    trace_id,
    status,
    user_id,
    user_email,
    team_id,
    project_id,
    key_alias,
    session_id,
    client_type,
    model,
    prompt_tokens,
    completion_tokens,
    total_tokens,
    cost_usd,
    latency_ms,
    secrets_masked_count,
    secrets_masked_rules,
    input_json,
    output_json,
    error_message
) VALUES (
    %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
    %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
)
"""


class SecretBlockedError(ValueError):
    """Raised by `async_pre_call_hook` when `CODEVISTA_BLOCK_SECRETS=true`."""

    status_code = 400


def _parse_bool_env(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _parse_int_env(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        return int(raw.strip())
    except ValueError:
        return default


def shannon_entropy(text: str) -> float:
    """Compute base-2 Shannon entropy matching CodeVista's secret-scan.ts."""
    if not text:
        return 0.0
    counts: dict[str, int] = {}
    for ch in text:
        counts[ch] = counts.get(ch, 0) + 1
    length = len(text)
    entropy = 0.0
    for count in counts.values():
        probability = count / length
        entropy -= probability * math.log2(probability)
    return entropy


def is_placeholder(value: str) -> bool:
    """Return True for obvious non-secret placeholder literals."""
    lower = value.lower().strip()
    if not lower:
        return True
    if any(
        marker in lower
        for marker in (
            "changeme",
            "example",
            "placeholder",
            "dummy",
            "xxxx",
            "process.env",
        )
    ):
        return True
    if lower.startswith(("test_", "your_")):
        return True
    if lower.startswith("<") and lower.endswith(">"):
        return True
    if "${" in lower:
        return True
    if len(set(lower)) <= 3:
        return True
    return False


def _truncate_utf8(text: str, max_bytes: int = MAX_STRING_BYTES) -> tuple[str, bool]:
    # Fast path: max 4 UTF-8 bytes per Unicode code point.
    if len(text) * 4 <= max_bytes:
        return text, False
    encoded = text.encode("utf-8")
    if len(encoded) <= max_bytes:
        return text, False
    return encoded[:max_bytes].decode("utf-8", errors="ignore"), True


def mask_text(
    text: str, *, max_bytes: int = MAX_STRING_BYTES
) -> tuple[str, int, list[str]]:
    """Redact secrets inside a string without altering surrounding structure.

    Returns `(masked_text, replacement_count, sorted_unique_rules)`.
    """
    if not text:
        return text, 0, []

    working, truncated = _truncate_utf8(text, max_bytes=max_bytes)
    total_count = 0
    rules: set[str] = set()

    def _record(rule: str, count: int) -> None:
        nonlocal total_count
        if count > 0:
            total_count += count
            rules.add(rule)

    # 1. PEM private key blocks and truncated headers.
    working, n = PEM_BLOCK_RE.subn("[REDACTED:pem-private-key]", working)
    _record("pem-private-key", n)
    working, n = PEM_TRUNCATED_RE.subn("[REDACTED:pem-private-key]", working)
    _record("pem-private-key", n)

    # 2. Database connection URI passwords (preserve scheme, user, host).
    def _replace_db_password(match: re.Match[str]) -> str:
        scheme, user, password = match.group(1), match.group(2), match.group(3)
        if "[REDACTED:" in password or TEMPLATE_VAR_RE.match(password):
            return match.group(0)
        _record("db-password", 1)
        return f"{scheme}://{user}:[REDACTED:db-password]@"

    working = DB_PASSWORD_RE.sub(_replace_db_password, working)

    # 3. Provider tokens, CodeVista tokens, Google API keys, JWTs.
    for rule, pattern in STRUCTURED_SECRET_PATTERNS:
        working, n = pattern.subn(f"[REDACTED:{rule}]", working)
        _record(rule, n)

    # 4. Generic Bearer tokens (preserve "Bearer " prefix).
    def _replace_bearer(match: re.Match[str]) -> str:
        prefix, token = match.group(1), match.group(2)
        if "[REDACTED:" in token:
            return match.group(0)
        _record("bearer-token", 1)
        return f"{prefix}[REDACTED:bearer-token]"

    working = BEARER_RE.sub(_replace_bearer, working)

    # 5. High-entropy quoted secret assignments.
    def _replace_quoted_secret(match: re.Match[str]) -> str:
        prefix, value, quote = match.group(1), match.group(3), match.group(4)
        if (
            len(value) >= MIN_HIGH_ENTROPY_LEN
            and "[REDACTED:" not in value
            and not value.startswith(("http://", "https://", "file://", "/"))
            and not is_placeholder(value)
            and shannon_entropy(value) >= SHANNON_THRESHOLD
        ):
            _record("high-entropy-secret", 1)
            return f"{prefix}[REDACTED:high-entropy-secret]{quote}"
        return match.group(0)

    working = HIGH_ENTROPY_QUOTED_RE.sub(_replace_quoted_secret, working)

    # 6. High-entropy unquoted secret assignments (e.g. .env / YAML lines).
    def _replace_unquoted_secret(match: re.Match[str]) -> str:
        prefix, value = match.group(1), match.group(2)
        if (
            len(value) >= MIN_HIGH_ENTROPY_LEN
            and "[REDACTED:" not in value
            and not value.startswith(("http://", "https://", "file://", "/"))
            and not is_placeholder(value)
            and shannon_entropy(value) >= SHANNON_THRESHOLD
        ):
            _record("high-entropy-secret", 1)
            return f"{prefix}[REDACTED:high-entropy-secret]"
        return match.group(0)

    working = HIGH_ENTROPY_UNQUOTED_RE.sub(_replace_unquoted_secret, working)

    if truncated:
        working = f"{working}{TRUNCATED_SUFFIX}"

    return working, total_count, sorted(rules)


def _to_plain_value(value: Any) -> Any:
    """Safely detach Pydantic/dataclass instances into plain Python copies."""
    if hasattr(value, "model_dump") and callable(value.model_dump):
        try:
            return value.model_dump(mode="python")
        except TypeError:
            return value.model_dump()
        except Exception:
            pass
    if hasattr(value, "dict") and callable(value.dict) and not isinstance(value, Mapping):
        try:
            return value.dict()
        except Exception:
            pass
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return {
            field.name: getattr(value, field.name)
            for field in dataclasses.fields(value)
        }
    return value


def mask_object(
    value: Any,
    *,
    max_depth: int = MAX_DEPTH,
    max_string_bytes: int = MAX_STRING_BYTES,
) -> tuple[Any, int, list[str]]:
    """Deep-clone and mask any nested structure without mutating the input.

    Returns `(masked_copy, total_secret_count, sorted_unique_rules)`.
    """
    total_count = 0
    rules: set[str] = set()
    seen: set[int] = set()

    def _walk(node: Any, depth: int) -> Any:
        nonlocal total_count

        if node is None or isinstance(node, (bool, int, float)):
            return node

        if isinstance(node, (dt.datetime, dt.date)):
            return _format_iso_utc(node) if isinstance(node, dt.datetime) else node.isoformat()

        if isinstance(node, uuid.UUID):
            return str(node)

        if isinstance(node, (bytes, bytearray)):
            decoded = bytes(node).decode("utf-8", errors="replace")
            masked, count, found = mask_text(decoded, max_bytes=max_string_bytes)
            total_count += count
            rules.update(found)
            return masked

        if isinstance(node, str):
            masked, count, found = mask_text(node, max_bytes=max_string_bytes)
            total_count += count
            rules.update(found)
            return masked

        if depth > max_depth:
            return "[TRUNCATED:max-depth]"

        obj_id = id(node)
        if obj_id in seen:
            return "[TRUNCATED:circular]"

        seen.add(obj_id)
        try:
            plain = _to_plain_value(node)

            if isinstance(plain, Mapping):
                out: dict[str, Any] = {}
                for raw_key, raw_val in plain.items():
                    key_str = str(raw_key)
                    masked_key, k_count, k_rules = mask_text(
                        key_str, max_bytes=max_string_bytes
                    )
                    total_count += k_count
                    rules.update(k_rules)

                    if isinstance(raw_val, str):
                        masked_val, v_count, v_rules = mask_text(
                            raw_val, max_bytes=max_string_bytes
                        )
                        if (
                            v_count == 0
                            and SECRET_DICT_KEY_RE.search(key_str)
                            and len(masked_val) >= MIN_HIGH_ENTROPY_LEN
                            and "[REDACTED:" not in masked_val
                            and not masked_val.startswith(
                                ("http://", "https://", "file://", "/")
                            )
                            and not is_placeholder(masked_val)
                            and shannon_entropy(masked_val) >= SHANNON_THRESHOLD
                        ):
                            masked_val = "[REDACTED:high-entropy-secret]"
                            v_count = 1
                            v_rules = ["high-entropy-secret"]
                        total_count += v_count
                        rules.update(v_rules)
                        out[masked_key] = masked_val
                    else:
                        out[masked_key] = _walk(raw_val, depth + 1)
                return out

            if isinstance(plain, (list, tuple, set, frozenset)):
                return [_walk(item, depth + 1) for item in plain]

            # Fallback for unknown objects: stringify and mask.
            masked_repr, r_count, r_rules = mask_text(
                str(plain), max_bytes=max_string_bytes
            )
            total_count += r_count
            rules.update(r_rules)
            return masked_repr
        finally:
            seen.discard(obj_id)

    cloned = _walk(value, 0)
    return cloned, total_count, sorted(rules)


def sanitize_header_token(value: Any) -> str | None:
    """Validate optional client telemetry header (`^[A-Za-z0-9._-]{1,128}$`)."""
    if not isinstance(value, str):
        return None
    stripped = value.strip()
    if not stripped or not SAFE_HEADER_TOKEN_RE.match(stripped):
        return None
    return stripped


def _as_optional_str(value: Any) -> str | None:
    if isinstance(value, str):
        trimmed = value.strip()
        return trimmed or None
    return None


def _get_header_ci(headers: Any, target: str) -> Any:
    if not isinstance(headers, Mapping):
        return None
    target_lower = target.lower()
    for key, val in headers.items():
        if isinstance(key, str) and key.lower() == target_lower:
            return val
    return None


def _read_attr_or_key(obj: Any, name: str) -> Any:
    if obj is None:
        return None
    if isinstance(obj, Mapping):
        return obj.get(name)
    return getattr(obj, name, None)


def extract_verified_identity(
    kwargs: Mapping[str, Any] | None,
    user_api_key_dict: Any = None,
) -> dict[str, str | None]:
    """Extract server-verified identity from LiteLLM auth metadata ONLY.

    Explicitly ignores spoofable client-supplied fields such as `kwargs["user"]`,
    `x-user-id`, `x-team-id`, `x-litellm-user-id`, and `x-auth-user`.
    """
    kw = kwargs if isinstance(kwargs, Mapping) else {}
    litellm_params = kw.get("litellm_params")
    lp_meta = (
        litellm_params.get("metadata")
        if isinstance(litellm_params, Mapping)
        else None
    )
    top_meta = kw.get("metadata")

    merged_meta: dict[str, Any] = {}
    if isinstance(top_meta, Mapping):
        merged_meta.update(top_meta)
    if isinstance(lp_meta, Mapping):
        # `litellm_params.metadata` is populated by LiteLLM proxy middleware.
        merged_meta.update(lp_meta)

    key_meta_raw = merged_meta.get("user_api_key_metadata")
    if not isinstance(key_meta_raw, Mapping) and user_api_key_dict is not None:
        candidate = _read_attr_or_key(user_api_key_dict, "metadata")
        if isinstance(candidate, Mapping):
            key_meta_raw = candidate
    key_meta = key_meta_raw if isinstance(key_meta_raw, Mapping) else {}

    user_id = (
        _as_optional_str(merged_meta.get("user_api_key_user_id"))
        or _as_optional_str(_read_attr_or_key(user_api_key_dict, "user_id"))
        or _as_optional_str(key_meta.get("codevista_user_id"))
    )
    team_id = (
        _as_optional_str(merged_meta.get("user_api_key_team_id"))
        or _as_optional_str(_read_attr_or_key(user_api_key_dict, "team_id"))
        or _as_optional_str(key_meta.get("codevista_team"))
    )
    key_alias = _as_optional_str(
        merged_meta.get("user_api_key_alias")
    ) or _as_optional_str(_read_attr_or_key(user_api_key_dict, "key_alias"))
    user_email = _as_optional_str(key_meta.get("codevista_email"))
    project_id = _as_optional_str(key_meta.get("codevista_project_id"))

    # Only non-identity correlation headers are read from incoming HTTP headers.
    header_sources: list[Any] = [merged_meta.get("headers")]
    proxy_req = kw.get("proxy_server_request")
    if isinstance(proxy_req, Mapping):
        header_sources.append(proxy_req.get("headers"))
    if isinstance(litellm_params, Mapping):
        lp_proxy_req = litellm_params.get("proxy_server_request")
        if isinstance(lp_proxy_req, Mapping):
            header_sources.append(lp_proxy_req.get("headers"))

    raw_session = None
    raw_client = None
    for headers in header_sources:
        if raw_session is None:
            raw_session = _get_header_ci(headers, "x-codevista-session")
        if raw_client is None:
            raw_client = _get_header_ci(headers, "x-codevista-client")

    return {
        "user_id": user_id,
        "user_email": user_email,
        "team_id": team_id,
        "project_id": project_id,
        "key_alias": key_alias,
        "session_id": sanitize_header_token(raw_session),
        "client_type": sanitize_header_token(raw_client),
    }


def _to_utc_datetime(value: Any, fallback: dt.datetime | None = None) -> dt.datetime:
    if isinstance(value, dt.datetime):
        if value.tzinfo is None:
            return value.replace(tzinfo=dt.timezone.utc)
        return value.astimezone(dt.timezone.utc)
    if isinstance(value, (int, float)):
        return dt.datetime.fromtimestamp(float(value), tz=dt.timezone.utc)
    return fallback if fallback is not None else dt.datetime.now(dt.timezone.utc)


def _format_iso_utc(value: dt.datetime) -> str:
    utc_dt = _to_utc_datetime(value)
    return utc_dt.isoformat().replace("+00:00", "Z")


def _safe_int(value: Any, default: int = 0) -> int:
    if isinstance(value, bool):
        return default
    if isinstance(value, int):
        return max(0, value)
    if isinstance(value, float):
        return max(0, int(value))
    return default


def _safe_float(value: Any, default: float = 0.0) -> float:
    if isinstance(value, bool):
        return default
    if isinstance(value, (int, float)) and math.isfinite(float(value)):
        return max(0.0, float(value))
    return default


def _extract_request_input(kwargs: Mapping[str, Any]) -> Any:
    for key in ("messages", "input", "prompt"):
        if key in kwargs and kwargs[key] is not None:
            return kwargs[key]
    proxy_req = kwargs.get("proxy_server_request")
    if isinstance(proxy_req, Mapping):
        body = proxy_req.get("body")
        if isinstance(body, Mapping):
            for key in ("messages", "input", "prompt"):
                if key in body and body[key] is not None:
                    return body[key]
    return None


def _extract_model_parameters(kwargs: Mapping[str, Any]) -> dict[str, Any]:
    params: dict[str, Any] = {}
    optional_params = kwargs.get("optional_params")
    sources = (optional_params, kwargs)
    for source in sources:
        if not isinstance(source, Mapping):
            continue
        for key in _MODEL_PARAM_ALLOWLIST:
            if key in source and source[key] is not None and key not in params:
                params[key] = source[key]
    return params


def _extract_response_output_and_usage(
    kwargs: Mapping[str, Any], response_obj: Any
) -> tuple[Any, int, int, int, float]:
    candidate = response_obj
    if candidate is None:
        candidate = kwargs.get("complete_streaming_response")

    plain = _to_plain_value(candidate) if candidate is not None else None
    slo = kwargs.get("standard_logging_object")
    slo_map = slo if isinstance(slo, Mapping) else {}

    usage_raw = None
    if isinstance(plain, Mapping):
        usage_raw = plain.get("usage")
    elif candidate is not None:
        usage_raw = _read_attr_or_key(candidate, "usage")
    usage = _to_plain_value(usage_raw) if usage_raw is not None else {}
    usage_map = usage if isinstance(usage, Mapping) else {}

    prompt_tokens = _safe_int(
        usage_map.get("prompt_tokens")
        if usage_map.get("prompt_tokens") is not None
        else usage_map.get("input_tokens")
    )
    completion_tokens = _safe_int(
        usage_map.get("completion_tokens")
        if usage_map.get("completion_tokens") is not None
        else usage_map.get("output_tokens")
    )
    total_tokens = _safe_int(usage_map.get("total_tokens"))

    if prompt_tokens == 0 and slo_map.get("prompt_tokens") is not None:
        prompt_tokens = _safe_int(slo_map.get("prompt_tokens"))
    if completion_tokens == 0 and slo_map.get("completion_tokens") is not None:
        completion_tokens = _safe_int(slo_map.get("completion_tokens"))
    if total_tokens == 0:
        if slo_map.get("total_tokens") is not None:
            total_tokens = _safe_int(slo_map.get("total_tokens"))
        else:
            total_tokens = prompt_tokens + completion_tokens

    cost_usd = _safe_float(
        kwargs.get("response_cost")
        if kwargs.get("response_cost") is not None
        else slo_map.get("response_cost")
    )

    output: Any = None
    if isinstance(plain, Mapping):
        choices = plain.get("choices")
        if isinstance(choices, Sequence) and not isinstance(choices, (str, bytes)):
            extracted_choices: list[Any] = []
            for choice in choices:
                choice_plain = _to_plain_value(choice)
                if isinstance(choice_plain, Mapping):
                    if "message" in choice_plain:
                        extracted_choices.append(
                            {
                                "index": choice_plain.get("index", 0),
                                "message": choice_plain.get("message"),
                                "finish_reason": choice_plain.get("finish_reason"),
                            }
                        )
                    elif "text" in choice_plain:
                        extracted_choices.append(
                            {
                                "index": choice_plain.get("index", 0),
                                "text": choice_plain.get("text"),
                                "finish_reason": choice_plain.get("finish_reason"),
                            }
                        )
                    else:
                        extracted_choices.append(choice_plain)
                else:
                    extracted_choices.append(choice_plain)
            output = {
                "id": plain.get("id"),
                "model": plain.get("model"),
                "choices": extracted_choices,
            }
        elif "output" in plain:
            output = plain.get("output")
        elif "data" in plain:
            # Embeddings response — avoid logging giant float vectors verbatim.
            data_items = plain.get("data")
            count = len(data_items) if isinstance(data_items, Sequence) else 0
            output = {"object": plain.get("object", "list"), "count": count}
        else:
            output = plain
    elif plain is not None:
        output = plain

    return output, prompt_tokens, completion_tokens, total_tokens, cost_usd


def build_langfuse_batch(record: Mapping[str, Any]) -> dict[str, Any]:
    """Build a Langfuse v3 `/api/public/ingestion` batch payload from a masked record."""
    now_iso = _format_iso_utc(dt.datetime.now(dt.timezone.utc))
    start_iso = record["start_time_iso"]
    end_iso = record["end_time_iso"]
    trace_id = record["trace_id"]
    generation_id = record.get("generation_id") or str(uuid.uuid4())
    status = record["status"]
    model = record["model"] or "unknown"
    masked_count = int(record["secrets_masked_count"])
    masked_rules = list(record["secrets_masked_rules"])

    shared_metadata = {
        "user_email": record["user_email"],
        "team_id": record["team_id"],
        "project_id": record.get("project_id"),
        "key_alias": record["key_alias"],
        "client_type": record["client_type"],
        "status": status,
        "latency_ms": record["latency_ms"],
        "secrets_masked_count": masked_count,
        "secrets_masked_rules": masked_rules,
    }

    tags = ["codevista-gateway", f"status:{status}"]
    if masked_count > 0:
        tags.append("secrets-masked")

    level = "ERROR" if status in {"error", "blocked"} else "DEFAULT"

    trace_event = {
        "id": str(uuid.uuid4()),
        "type": "trace-create",
        "timestamp": now_iso,
        "body": {
            "id": trace_id,
            "timestamp": start_iso,
            "name": f"litellm:{model}",
            "userId": record["user_id"],
            "sessionId": record["session_id"],
            "input": record["input_json"],
            "output": record["output_json"],
            "metadata": shared_metadata,
            "tags": tags,
        },
    }

    generation_event = {
        "id": str(uuid.uuid4()),
        "type": "generation-create",
        "timestamp": now_iso,
        "body": {
            "id": generation_id,
            "traceId": trace_id,
            "name": "llm-generation",
            "startTime": start_iso,
            "endTime": end_iso,
            "model": model,
            "modelParameters": record.get("model_parameters") or {},
            "input": record["input_json"],
            "output": record["output_json"],
            "usage": {
                "input": record["prompt_tokens"],
                "output": record["completion_tokens"],
                "total": record["total_tokens"],
                "unit": "TOKENS",
            },
            "costDetails": {
                "total": record["cost_usd"],
            },
            "level": level,
            "statusMessage": record["error_message"],
            "metadata": shared_metadata,
        },
    }

    return {
        "batch": [trace_event, generation_event],
        "metadata": {
            "sdk_integration": "codevista-masked-litellm",
            "sdk_name": "codevista-gateway",
        },
    }


def build_audit_record(
    *,
    status: str,
    kwargs: Mapping[str, Any] | None,
    response_obj: Any = None,
    start_time: Any = None,
    end_time: Any = None,
    error_message: str | None = None,
    user_api_key_dict: Any = None,
) -> dict[str, Any]:
    """Assemble a fully masked, non-mutating audit record for Langfuse + Postgres."""
    kw = kwargs if isinstance(kwargs, Mapping) else {}
    now = dt.datetime.now(dt.timezone.utc)
    start_dt = _to_utc_datetime(start_time, fallback=now)
    end_dt = _to_utc_datetime(end_time, fallback=now)
    latency_ms = max(0, int(round((end_dt - start_dt).total_seconds() * 1000)))

    identity = extract_verified_identity(kw, user_api_key_dict=user_api_key_dict)

    trace_id = _as_optional_str(kw.get("litellm_call_id")) or str(uuid.uuid4())
    model = (
        _as_optional_str(kw.get("model"))
        or _as_optional_str(
            kw.get("litellm_params", {}).get("model")
            if isinstance(kw.get("litellm_params"), Mapping)
            else None
        )
        or "unknown"
    )

    raw_input = _extract_request_input(kw)
    masked_input, in_count, in_rules = mask_object(raw_input)

    raw_params = _extract_model_parameters(kw)
    masked_params, p_count, p_rules = mask_object(raw_params)

    raw_output, prompt_tokens, completion_tokens, total_tokens, cost_usd = (
        _extract_response_output_and_usage(kw, response_obj)
        if status == "success"
        else (None, 0, 0, 0, 0.0)
    )
    masked_output, out_count, out_rules = mask_object(raw_output)

    masked_error: str | None = None
    err_count = 0
    err_rules: list[str] = []
    if error_message is not None:
        masked_error, err_count, err_rules = mask_text(error_message)

    total_masked_count = in_count + p_count + out_count + err_count
    all_rules = sorted(set(in_rules) | set(p_rules) | set(out_rules) | set(err_rules))

    return {
        "id": str(uuid.uuid4()),
        "created_at": end_dt,
        "start_time_iso": _format_iso_utc(start_dt),
        "end_time_iso": _format_iso_utc(end_dt),
        "trace_id": trace_id,
        "generation_id": str(uuid.uuid4()),
        "status": status,
        "user_id": identity["user_id"],
        "user_email": identity["user_email"],
        "team_id": identity["team_id"],
        "project_id": identity["project_id"],
        "key_alias": identity["key_alias"],
        "session_id": identity["session_id"],
        "client_type": identity["client_type"],
        "model": model,
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "total_tokens": total_tokens,
        "cost_usd": cost_usd,
        "latency_ms": latency_ms,
        "secrets_masked_count": total_masked_count,
        "secrets_masked_rules": all_rules,
        "input_json": masked_input,
        "output_json": masked_output,
        "model_parameters": masked_params,
        "error_message": masked_error,
    }


class MaskedLangfuseLogger(CustomLogger):
    """LiteLLM CustomLogger writing masked traces to Langfuse v3 & Postgres."""

    def __init__(
        self,
        *,
        langfuse_host: str | None = None,
        langfuse_public_key: str | None = None,
        langfuse_secret_key: str | None = None,
        langfuse_enabled: bool | None = None,
        broker_database_url: str | None = None,
        block_secrets: bool | None = None,
        audit_retention_days: int | None = None,
        http_timeout_seconds: float = 5.0,
    ) -> None:
        super().__init__()
        self._langfuse_host_override = langfuse_host
        self._langfuse_pk_override = langfuse_public_key
        self._langfuse_sk_override = langfuse_secret_key
        self._langfuse_enabled_override = langfuse_enabled
        self._broker_db_url_override = broker_database_url
        self._block_secrets_override = block_secrets
        self.audit_retention_days = (
            audit_retention_days
            if audit_retention_days is not None
            else _parse_int_env("AUDIT_RETENTION_DAYS", 30)
        )
        self.http_timeout_seconds = http_timeout_seconds

        self._http_client: Any = None
        self._http_client_loop_id: int | None = None
        self._pg_pool: Any = None
        self._pg_pool_loop_id: int | None = None
        self._pg_lock: asyncio.Lock | None = None
        self._pg_lock_loop_id: int | None = None
        self._pg_rules_is_array: bool | None = None
        self._pg_driver_warned = False
        self._httpx_warned = False

    @property
    def langfuse_host(self) -> str:
        raw = (
            self._langfuse_host_override
            if self._langfuse_host_override is not None
            else os.getenv("LANGFUSE_HOST", "")
        )
        return raw.rstrip("/")

    @property
    def langfuse_public_key(self) -> str:
        if self._langfuse_pk_override is not None:
            return self._langfuse_pk_override
        return os.getenv("LANGFUSE_PUBLIC_KEY", "")

    @property
    def langfuse_secret_key(self) -> str:
        if self._langfuse_sk_override is not None:
            return self._langfuse_sk_override
        return os.getenv("LANGFUSE_SECRET_KEY", "")

    @property
    def langfuse_enabled(self) -> bool:
        if self._langfuse_enabled_override is not None:
            return self._langfuse_enabled_override
        return _parse_bool_env("LANGFUSE_ENABLED", default=True)

    @property
    def broker_database_url(self) -> str:
        if self._broker_db_url_override is not None:
            return self._broker_db_url_override
        return os.getenv("BROKER_DATABASE_URL", "")

    @property
    def block_secrets(self) -> bool:
        if self._block_secrets_override is not None:
            return self._block_secrets_override
        return _parse_bool_env("CODEVISTA_BLOCK_SECRETS", default=False)

    def _get_http_client(self) -> Any:
        if httpx is None:
            if not self._httpx_warned:
                self._httpx_warned = True
                logger.warning(
                    "httpx is not installed; skipping Langfuse HTTP ingestion."
                )
            return None
        loop_id = id(asyncio.get_running_loop())
        if self._http_client is None or self._http_client_loop_id != loop_id:
            self._http_client = httpx.AsyncClient(
                timeout=self.http_timeout_seconds,
                headers={"Content-Type": "application/json"},
            )
            self._http_client_loop_id = loop_id
        return self._http_client

    def _get_pg_lock(self) -> asyncio.Lock:
        loop_id = id(asyncio.get_running_loop())
        if self._pg_lock is None or self._pg_lock_loop_id != loop_id:
            self._pg_lock = asyncio.Lock()
            self._pg_lock_loop_id = loop_id
        return self._pg_lock

    async def _send_to_langfuse(self, record: Mapping[str, Any]) -> None:
        if not self.langfuse_enabled:
            return
        host = self.langfuse_host
        pk = self.langfuse_public_key
        sk = self.langfuse_secret_key
        if not host or not pk or not sk:
            return

        client = self._get_http_client()
        if client is None:
            return

        payload = build_langfuse_batch(record)
        url = f"{host}/api/public/ingestion"
        try:
            response = await client.post(url, json=payload, auth=(pk, sk))
            if response.status_code == 207:
                try:
                    body = response.json()
                    errors = body.get("errors") if isinstance(body, Mapping) else None
                    if errors:
                        logger.warning(
                            "Langfuse ingestion returned partial errors (trace_id=%s): %s",
                            record["trace_id"],
                            str(errors)[:500],
                        )
                except Exception:
                    pass
            elif response.status_code >= 300:
                logger.warning(
                    "Langfuse ingestion failed with HTTP %s (trace_id=%s)",
                    response.status_code,
                    record["trace_id"],
                )
        except Exception as exc:
            logger.warning(
                "Langfuse ingestion error (trace_id=%s): %s",
                record["trace_id"],
                type(exc).__name__,
            )

    async def _ensure_asyncpg_pool(self, dsn: str) -> Any:
        loop_id = id(asyncio.get_running_loop())
        if self._pg_pool is not None and self._pg_pool_loop_id == loop_id:
            return self._pg_pool
        async with self._get_pg_lock():
            if self._pg_pool is not None and self._pg_pool_loop_id == loop_id:
                return self._pg_pool
            pool = await asyncpg.create_pool(
                dsn=dsn,
                min_size=1,
                max_size=4,
                command_timeout=5.0,
                timeout=5.0,
            )
            self._pg_pool = pool
            self._pg_pool_loop_id = loop_id
            try:
                async with pool.acquire() as conn:
                    col_type = await conn.fetchval(
                        """
                        SELECT data_type
                        FROM information_schema.columns
                        WHERE table_name = 'masked_io_logs'
                          AND column_name = 'secrets_masked_rules'
                        LIMIT 1
                        """
                    )
                    if col_type is not None:
                        self._pg_rules_is_array = str(col_type).upper() == "ARRAY"
            except Exception:
                self._pg_rules_is_array = None
            return pool

    async def _write_to_postgres(self, record: Mapping[str, Any]) -> None:
        dsn = self.broker_database_url
        if not dsn:
            return

        input_serialized = (
            json.dumps(record["input_json"], ensure_ascii=False, default=str)
            if record["input_json"] is not None
            else None
        )
        output_serialized = (
            json.dumps(record["output_json"], ensure_ascii=False, default=str)
            if record["output_json"] is not None
            else None
        )
        rules_list = list(record["secrets_masked_rules"])

        if asyncpg is not None:
            try:
                pool = await self._ensure_asyncpg_pool(dsn)
                rules_value: Any = (
                    rules_list
                    if self._pg_rules_is_array is True
                    else json.dumps(rules_list)
                )
                async with pool.acquire() as conn:
                    await conn.execute(
                        _INSERT_AUDIT_SQL_ASYNCPG,
                        record["id"],
                        record["created_at"],
                        record["trace_id"],
                        record["status"],
                        record["user_id"],
                        record["user_email"],
                        record["team_id"],
                        record.get("project_id"),
                        record["key_alias"],
                        record["session_id"],
                        record["client_type"],
                        record["model"],
                        record["prompt_tokens"],
                        record["completion_tokens"],
                        record["total_tokens"],
                        record["cost_usd"],
                        record["latency_ms"],
                        record["secrets_masked_count"],
                        rules_value,
                        input_serialized,
                        output_serialized,
                        record["error_message"],
                    )
                return
            except Exception as exc:
                logger.warning(
                    "Postgres (asyncpg) audit write failed (trace_id=%s): %s",
                    record["trace_id"],
                    exc,
                )
                return

        if psycopg is not None:
            try:
                async with await psycopg.AsyncConnection.connect(
                    dsn, connect_timeout=5
                ) as conn:
                    if self._pg_rules_is_array is None:
                        async with conn.cursor() as cur:
                            await cur.execute(
                                """
                                SELECT data_type
                                FROM information_schema.columns
                                WHERE table_name = 'masked_io_logs'
                                  AND column_name = 'secrets_masked_rules'
                                LIMIT 1
                                """
                            )
                            row = await cur.fetchone()
                            if row:
                                self._pg_rules_is_array = str(row[0]).upper() == "ARRAY"
                    rules_value = (
                        rules_list
                        if self._pg_rules_is_array is True
                        else json.dumps(rules_list)
                    )
                    async with conn.cursor() as cur:
                        await cur.execute(
                            _INSERT_AUDIT_SQL_PSYCOPG,
                            (
                                record["id"],
                                record["created_at"],
                                record["trace_id"],
                                record["status"],
                                record["user_id"],
                                record["user_email"],
                                record["team_id"],
                                record.get("project_id"),
                                record["key_alias"],
                                record["session_id"],
                                record["client_type"],
                                record["model"],
                                record["prompt_tokens"],
                                record["completion_tokens"],
                                record["total_tokens"],
                                record["cost_usd"],
                                record["latency_ms"],
                                record["secrets_masked_count"],
                                rules_value,
                                input_serialized,
                                output_serialized,
                                record["error_message"],
                            ),
                        )
                    await conn.commit()
                return
            except Exception as exc:
                logger.warning(
                    "Postgres (psycopg) audit write failed (trace_id=%s): %s",
                    record["trace_id"],
                    exc,
                )
                return

        if not self._pg_driver_warned:
            self._pg_driver_warned = True
            logger.warning(
                "Neither asyncpg nor psycopg is installed; skipping masked_io_logs writes."
            )

    async def _emit_record(self, record: Mapping[str, Any]) -> None:
        try:
            await asyncio.gather(
                self._send_to_langfuse(record),
                self._write_to_postgres(record),
                return_exceptions=True,
            )
        except Exception as exc:  # pragma: no cover - defensive guard
            logger.warning("Unexpected error emitting masked audit record: %s", exc)

    async def async_pre_call_hook(
        self,
        user_api_key_dict: Any,
        cache: Any,
        data: dict[str, Any],
        call_type: Any,
    ) -> dict[str, Any]:
        """Optionally block requests containing PEM private keys or provider tokens."""
        del cache, call_type  # Unused.
        if not self.block_secrets or not isinstance(data, Mapping):
            return data

        raw_input = _extract_request_input(data)
        if raw_input is None:
            return data

        _, _, rules = mask_object(raw_input)
        blocking_rules = sorted(r for r in rules if r in BLOCKING_SECRET_RULES)
        if not blocking_rules:
            return data

        reason = (
            "Request blocked by CodeVista gateway secret policy "
            f"(detected: {', '.join(blocking_rules)})."
        )
        now = dt.datetime.now(dt.timezone.utc)
        record = build_audit_record(
            status="blocked",
            kwargs=data,
            response_obj=None,
            start_time=now,
            end_time=now,
            error_message=reason,
            user_api_key_dict=user_api_key_dict,
        )
        await self._emit_record(record)
        raise SecretBlockedError(reason)

    async def async_log_success_event(
        self,
        kwargs: Mapping[str, Any],
        response_obj: Any,
        start_time: Any,
        end_time: Any,
    ) -> None:
        """Log completed non-streaming and reassembled streaming LLM responses."""
        try:
            record = build_audit_record(
                status="success",
                kwargs=kwargs,
                response_obj=response_obj,
                start_time=start_time,
                end_time=end_time,
            )
            await self._emit_record(record)
        except Exception as exc:
            logger.warning("Failed inside async_log_success_event: %s", exc)

    async def async_log_failure_event(
        self,
        kwargs: Mapping[str, Any],
        response_obj: Any,
        start_time: Any,
        end_time: Any,
    ) -> None:
        """Log failed LLM requests with masked input and masked error messages."""
        try:
            exc_obj = kwargs.get("exception") if isinstance(kwargs, Mapping) else None
            if exc_obj is not None:
                raw_error = f"{type(exc_obj).__name__}: {exc_obj}"
            elif response_obj is not None:
                raw_error = str(response_obj)
            else:
                raw_error = "LLM request failed"

            record = build_audit_record(
                status="error",
                kwargs=kwargs,
                response_obj=None,
                start_time=start_time,
                end_time=end_time,
                error_message=raw_error,
            )
            await self._emit_record(record)
        except Exception as exc:
            logger.warning("Failed inside async_log_failure_event: %s", exc)


handler = MaskedLangfuseLogger()
