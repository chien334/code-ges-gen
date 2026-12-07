"""Unit tests for CodeVista gateway secret-masking LiteLLM callback logger."""

from __future__ import annotations

import asyncio
import copy
import datetime as dt
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import masked_langfuse as ml  # noqa: E402


class FakeModelResponse:
    """Minimal Pydantic-v2-like ModelResponse stub for non-mutation tests."""

    def __init__(self, payload: dict) -> None:
        self._payload = payload

    def model_dump(self, mode: str = "python") -> dict:  # noqa: ARG002
        return copy.deepcopy(self._payload)


class MaskTextPatternsTests(unittest.TestCase):
    def test_pem_multiline_block_and_truncated_header(self) -> None:
        multiline = (
            "before\n"
            "-----BEGIN RSA " + "PRIVATE KEY-----\n"  # codevista-secret-allow
            "MIIEowIBAAKCAQEA7V5k9abcDEF0123456789+/==\n"
            "zzzzYYYYxxxxWWWWvvvvUUUU1234567890+/====\n"
            "-----END RSA " + "PRIVATE KEY-----\n"
            "after"
        )
        masked, count, rules = ml.mask_text(multiline)
        self.assertEqual(masked, "before\n[REDACTED:pem-private-key]\nafter")
        self.assertEqual(count, 1)
        self.assertEqual(rules, ["pem-private-key"])

        truncated = (
            "leaked:\n"
            "-----BEGIN OPENSSH " + "PRIVATE KEY-----\n"  # codevista-secret-allow
            "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ=="
        )
        masked_t, count_t, rules_t = ml.mask_text(truncated)
        self.assertEqual(masked_t, "leaked:\n[REDACTED:pem-private-key]")
        self.assertEqual(count_t, 1)
        self.assertEqual(rules_t, ["pem-private-key"])

        header_only = "header -----BEGIN " + "PRIVATE KEY----- end"  # codevista-secret-allow
        masked_h, count_h, rules_h = ml.mask_text(header_only)
        self.assertEqual(masked_h, "header [REDACTED:pem-private-key] end")
        self.assertEqual(count_h, 1)
        self.assertEqual(rules_h, ["pem-private-key"])

    def test_all_provider_and_structured_secret_patterns(self) -> None:
        # Build synthetic fixtures programmatically so static scanners never trip.
        aws_key = "AKIA" + "IOSFODNN7EXAMPLE"
        aws_sts = "ASIA" + "9876543210ABCDEF"
        gh_classic = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"
        gh_pat = "github_pat_" + "11ABCDEFG_0123456789abcdefABCDEF"
        gl_pat = "glpat-" + "AbCdEfGhIjKlMnOpQrStUvWx"
        slack_tok = "xoxb-" + "1234567890-abcdef123456"
        stripe_key = "sk_live_" + "51AbCdEfGhIjKlMnOpQrStUv"
        provider_sk = "sk-proj-" + "AbCdEfGhIjKlMnOpQrStUvWxYz012345"
        anthropic_sk = "sk-ant-api03-" + "AbCdEfGhIjKlMnOpQrStUvWxYz012345"
        cv_rt = "cvrt_" + "0123456789abcdef0123456789abcdef"
        cv_ac = "cvac_" + "abcdef0123456789"
        cv_dc = "cvdc_" + "fedcba9876543210"
        google_key = "AIza" + "SyDaB1c2D3e4F5g6H7i8J9k0L1m2N3o4P5q"
        jwt_tok = (
            "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9."
            "eyJzdWIiOiJ1c2VyXzEyMyIsIm5hbWUiOiJBbGljZSJ9."
            "SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c"
        )
        bearer_raw = "OpaqueSessionValue9876543210abcdef"

        cases = [
            (aws_key, "aws-access-key", "[REDACTED:aws-access-key]"),
            (aws_sts, "aws-access-key", "[REDACTED:aws-access-key]"),
            (gh_classic, "github-token", "[REDACTED:github-token]"),
            (gh_pat, "github-token", "[REDACTED:github-token]"),
            (gl_pat, "gitlab-token", "[REDACTED:gitlab-token]"),
            (slack_tok, "slack-token", "[REDACTED:slack-token]"),
            (stripe_key, "stripe-live-key", "[REDACTED:stripe-live-key]"),
            (provider_sk, "provider-sk-key", "[REDACTED:provider-sk-key]"),
            (anthropic_sk, "provider-sk-key", "[REDACTED:provider-sk-key]"),
            (cv_rt, "codevista-token", "[REDACTED:codevista-token]"),
            (cv_ac, "codevista-token", "[REDACTED:codevista-token]"),
            (cv_dc, "codevista-token", "[REDACTED:codevista-token]"),
            (google_key, "google-api-key", "[REDACTED:google-api-key]"),
            (jwt_tok, "jwt-token", "[REDACTED:jwt-token]"),
            (
                f"Authorization: Bearer {bearer_raw}",
                "bearer-token",
                "Authorization: Bearer [REDACTED:bearer-token]",
            ),
        ]

        for sample, expected_rule, expected_output in cases:
            with self.subTest(rule=expected_rule):
                masked, count, rules = ml.mask_text(sample)
                self.assertEqual(masked, expected_output)
                self.assertEqual(count, 1)
                self.assertEqual(rules, [expected_rule])

                # Masking must be idempotent.
                masked2, count2, rules2 = ml.mask_text(masked)
                self.assertEqual(masked2, masked)
                self.assertEqual(count2, 0)
                self.assertEqual(rules2, [])

    def test_db_connection_uri_preserves_scheme_user_and_host(self) -> None:
        valid_raw = (
            "primary=postgresql://svc_app:S3cr3tPassWord99@db.internal:5432/prod "  # codevista-secret-allow
            "cache=rediss://default:MyRedisPass9988@redis.internal:6379/0 "  # codevista-secret-allow
            "mongo=mongodb+srv://root:TopSecretMongo123@cluster0.internal/app "  # codevista-secret-allow
            "template=postgresql://${PG_USER}:${PG_PASS}@postgres:5432/litellm"
        )
        masked, count, rules = ml.mask_text(valid_raw)
        self.assertIn(
            "postgresql://svc_app:[REDACTED:db-password]@db.internal:5432/prod", masked  # codevista-secret-allow
        )
        self.assertIn(
            "rediss://default:[REDACTED:db-password]@redis.internal:6379/0", masked  # codevista-secret-allow
        )
        self.assertIn(
            "mongodb+srv://root:[REDACTED:db-password]@cluster0.internal/app", masked  # codevista-secret-allow
        )
        self.assertIn(
            "postgresql://${PG_USER}:${PG_PASS}@postgres:5432/litellm", masked
        )
        self.assertNotIn("S3cr3tPassWord99", masked)
        self.assertNotIn("MyRedisPass9988", masked)
        self.assertNotIn("TopSecretMongo123", masked)
        self.assertEqual(count, 3)
        self.assertEqual(rules, ["db-password"])

    def test_high_entropy_assignments_and_no_false_positives(self) -> None:
        high_ent = "9xK2mP7qR4vW8zB3nL6cT1jH5dF0yG"
        self.assertGreaterEqual(ml.shannon_entropy(high_ent), 3.8)

        quoted_src = f'api_key = "{high_ent}"'
        masked_q, count_q, rules_q = ml.mask_text(quoted_src)
        self.assertEqual(masked_q, 'api_key = "[REDACTED:high-entropy-secret]"')  # codevista-secret-allow
        self.assertEqual(count_q, 1)
        self.assertEqual(rules_q, ["high-entropy-secret"])

        unquoted_src = f"CLIENT_SECRET={high_ent}\nnormal_line=hello world"
        masked_u, count_u, rules_u = ml.mask_text(unquoted_src)
        self.assertEqual(
            masked_u, "CLIENT_SECRET=[REDACTED:high-entropy-secret]\nnormal_line=hello world"
        )
        self.assertEqual(count_u, 1)
        self.assertEqual(rules_u, ["high-entropy-secret"])

        # Placeholders and low-entropy normal strings must NOT be flagged.
        safe_samples = [
            "password = 'placeholder'",
            'api_key = "your_api_key_placeholder_value"',
            'secret = "changeme_before_deploying_now"',
            'token = "aaaaaaaaaaaaaaaaaaaaaaaaaaaa"',
            "password = short",
            'auth_token = "https://auth.internal.local/oauth/callback"',  # codevista-secret-allow
            "Just a normal sentence discussing password rotation policies.",
        ]
        for safe in safe_samples:
            with self.subTest(safe=safe):
                masked_s, count_s, rules_s = ml.mask_text(safe)
                self.assertEqual(masked_s, safe)
                self.assertEqual(count_s, 0)
                self.assertEqual(rules_s, [])

    def test_truncates_giant_strings_safely(self) -> None:
        aws_key = "AKIA" + "1234567890ABCDEF"
        giant = f"prefix {aws_key} " + ("x" * (140 * 1024))
        masked, count, rules = ml.mask_text(giant)
        self.assertTrue(masked.endswith(ml.TRUNCATED_SUFFIX))
        self.assertLessEqual(len(masked.encode("utf-8")), 130 * 1024)
        self.assertNotIn(aws_key, masked)
        self.assertEqual(count, 1)
        self.assertEqual(rules, ["aws-access-key"])


class DeepCloneNonMutationTests(unittest.TestCase):
    def test_mask_object_does_not_mutate_messages_or_response(self) -> None:
        secret = "ghp_" + "Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4J3i2"
        high_ent = "7kQ3mW9pX2vN8cR4tL6bY1fH5jD0zS"
        messages = [
            {"role": "system", "content": "You are helpful."},
            {
                "role": "user",
                "content": f"Here is my token {secret}",
                "tool_args": {"api_key": high_ent},
            },
        ]
        messages_snapshot = copy.deepcopy(messages)

        response_payload = {
            "id": "chatcmpl-1",
            "model": "codevista-mock-echo",
            "choices": [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": f"Echo: {secret}"},
                    "finish_reason": "stop",
                }
            ],
            "usage": {"prompt_tokens": 12, "completion_tokens": 8, "total_tokens": 20},
        }
        response_obj = FakeModelResponse(copy.deepcopy(response_payload))

        record = ml.build_audit_record(
            status="success",
            kwargs={"model": "codevista-mock-echo", "messages": messages},
            response_obj=response_obj,
        )

        # Original inputs and response stay completely untouched.
        self.assertEqual(messages, messages_snapshot)
        self.assertEqual(response_obj._payload, response_payload)

        # Masked audit record has zero raw secrets.
        self.assertNotIn(secret, str(record["input_json"]))
        self.assertNotIn(high_ent, str(record["input_json"]))
        self.assertNotIn(secret, str(record["output_json"]))
        self.assertEqual(record["secrets_masked_count"], 3)
        self.assertEqual(
            record["secrets_masked_rules"], ["github-token", "high-entropy-secret"]
        )

    def test_depth_limit_and_circular_references(self) -> None:
        deep: dict = {}
        cur = deep
        for _ in range(22):
            nxt: dict = {}
            cur["nested"] = nxt
            cur = nxt
        masked_deep, _, _ = ml.mask_object(deep, max_depth=5)
        self.assertIn("[TRUNCATED:max-depth]", str(masked_deep))

        cyclic: dict = {"name": "root"}
        cyclic["self"] = cyclic
        masked_cyclic, _, _ = ml.mask_object(cyclic)
        self.assertEqual(masked_cyclic["self"], "[TRUNCATED:circular]")


class IdentityExtractionTests(unittest.TestCase):
    def test_spoofed_headers_and_user_field_are_ignored(self) -> None:
        kwargs = {
            "user": "spoofed-body-user",
            "litellm_params": {
                "metadata": {
                    "user_api_key_user_id": "usr_verified_123",
                    "user_api_key_team_id": "team_platform",
                    "user_api_key_alias": "alice-laptop-key",
                    "user_api_key_metadata": {
                        "codevista_user_id": "usr_verified_123",
                        "codevista_email": "alice@company.internal",
                        "codevista_team": "team_platform",
                    },
                    "headers": {
                        "X-User-Id": "spoofed-admin",
                        "X-Team-Id": "spoofed-team",
                        "X-LiteLLM-User-Id": "spoofed-litellm",
                        "X-Auth-User": "spoofed-auth",
                        "X-CodeVista-Session": "sess_2026.12-abc_01",
                        "X-CodeVista-Client": "cli-v1.2.3",
                    },
                }
            },
        }
        ident = ml.extract_verified_identity(kwargs)
        self.assertEqual(ident["user_id"], "usr_verified_123")
        self.assertEqual(ident["user_email"], "alice@company.internal")
        self.assertEqual(ident["team_id"], "team_platform")
        self.assertEqual(ident["key_alias"], "alice-laptop-key")
        self.assertEqual(ident["session_id"], "sess_2026.12-abc_01")
        self.assertEqual(ident["client_type"], "cli-v1.2.3")

    def test_unauthenticated_spoofed_header_never_becomes_user_id(self) -> None:
        kwargs = {
            "user": "attacker",
            "metadata": {
                "headers": {
                    "x-user-id": "attacker",
                    "x-project-id": "spoofed-project",
                    "x-codevista-session": "bad session with spaces; DROP TABLE",
                    "x-codevista-client": "x" * 200,
                }
            },
        }
        ident = ml.extract_verified_identity(kwargs)
        self.assertIsNone(ident["user_id"])
        self.assertIsNone(ident["team_id"])
        self.assertIsNone(ident["project_id"])
        self.assertIsNone(ident["session_id"])
        self.assertIsNone(ident["client_type"])

    def test_project_id_comes_only_from_verified_key_metadata(self) -> None:
        kwargs = {
            "litellm_params": {
                "metadata": {
                    "user_api_key_user_id": "usr_proj_1",
                    "user_api_key_metadata": {
                        "codevista_email": "dev@company.internal",
                        "codevista_project_id": "proj_verified_99",
                    },
                    "headers": {
                        "X-Project-Id": "spoofed_proj",
                        "X-CodeVista-Project-Id": "spoofed_proj_2",
                    },
                }
            }
        }
        ident = ml.extract_verified_identity(kwargs)
        self.assertEqual(ident["project_id"], "proj_verified_99")
        record = ml.build_audit_record(status="success", kwargs=kwargs)
        self.assertEqual(record["project_id"], "proj_verified_99")
        batch = ml.build_langfuse_batch(record)
        self.assertEqual(batch["batch"][0]["body"]["metadata"]["project_id"], "proj_verified_99")


class LangfuseBatchAndHookTests(unittest.TestCase):
    def test_langfuse_batch_ingestion_format(self) -> None:
        start = dt.datetime(2026, 12, 7, 13, 0, 0, tzinfo=dt.timezone.utc)
        end = dt.datetime(2026, 12, 7, 13, 0, 1, 250000, tzinfo=dt.timezone.utc)
        token = "cvrt_" + "abcdef0123456789abcdef0123456789"
        record = ml.build_audit_record(
            status="success",
            kwargs={
                "litellm_call_id": "trace-abc-123",
                "model": "qwen2.5-coder-7b",
                "messages": [{"role": "user", "content": f"refresh={token}"}],
                "response_cost": 0.0015,
                "optional_params": {"temperature": 0.2, "stream": True},
                "litellm_params": {
                    "metadata": {
                        "user_api_key_user_id": "usr_42",
                        "user_api_key_team_id": "eng",
                        "user_api_key_alias": "bob-cli",
                        "user_api_key_metadata": {
                            "codevista_email": "bob@company.internal"
                        },
                        "headers": {"x-codevista-session": "sess-99"},
                    }
                },
            },
            response_obj={
                "id": "resp-1",
                "model": "qwen2.5-coder-7b",
                "choices": [
                    {
                        "index": 0,
                        "message": {"role": "assistant", "content": "Done."},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {
                    "prompt_tokens": 15,
                    "completion_tokens": 5,
                    "total_tokens": 20,
                },
            },
            start_time=start,
            end_time=end,
        )
        batch_payload = ml.build_langfuse_batch(record)
        self.assertIn("batch", batch_payload)
        events = batch_payload["batch"]
        self.assertEqual(len(events), 2)

        trace_ev, gen_ev = events[0], events[1]
        self.assertEqual(trace_ev["type"], "trace-create")
        self.assertEqual(trace_ev["body"]["id"], "trace-abc-123")
        self.assertEqual(trace_ev["body"]["userId"], "usr_42")
        self.assertEqual(trace_ev["body"]["sessionId"], "sess-99")
        self.assertTrue(trace_ev["body"]["timestamp"].endswith("Z"))
        self.assertIn("secrets-masked", trace_ev["body"]["tags"])
        self.assertNotIn(token, str(trace_ev))

        self.assertEqual(gen_ev["type"], "generation-create")
        self.assertEqual(gen_ev["body"]["traceId"], "trace-abc-123")
        self.assertEqual(gen_ev["body"]["model"], "qwen2.5-coder-7b")
        self.assertEqual(gen_ev["body"]["level"], "DEFAULT")
        self.assertEqual(gen_ev["body"]["usage"]["input"], 15)
        self.assertEqual(gen_ev["body"]["usage"]["output"], 5)
        self.assertEqual(gen_ev["body"]["usage"]["total"], 20)
        self.assertEqual(gen_ev["body"]["costDetails"]["total"], 0.0015)
        self.assertEqual(gen_ev["body"]["metadata"]["latency_ms"], 1250)
        self.assertEqual(
            gen_ev["body"]["metadata"]["secrets_masked_rules"], ["codevista-token"]
        )

    def test_failure_event_sets_error_level_and_masks_exception(self) -> None:
        leaked = "sk-proj-" + "1234567890abcdefghijklmnopqrstuv"
        logger_inst = ml.MaskedLangfuseLogger(
            langfuse_host="http://langfuse-web:3000",
            langfuse_public_key="pk-lf-test",
            langfuse_secret_key="sk-lf-test",
            langfuse_enabled=True,
            broker_database_url="",
        )
        captured: list[dict] = []

        async def fake_emit(rec: dict) -> None:
            captured.append(dict(rec))

        with patch.object(logger_inst, "_emit_record", side_effect=fake_emit):
            asyncio.run(
                logger_inst.async_log_failure_event(
                    kwargs={
                        "model": "vllm-coder",
                        "messages": [{"role": "user", "content": "hi"}],
                        "exception": RuntimeError(f"upstream rejected key {leaked}"),
                    },
                    response_obj=None,
                    start_time=1700000000.0,
                    end_time=1700000000.5,
                )
            )

        self.assertEqual(len(captured), 1)
        rec = captured[0]
        self.assertEqual(rec["status"], "error")
        self.assertNotIn(leaked, rec["error_message"])
        self.assertIn("[REDACTED:provider-sk-key]", rec["error_message"])
        batch = ml.build_langfuse_batch(rec)
        self.assertEqual(batch["batch"][1]["body"]["level"], "ERROR")

    def test_pre_call_hook_blocks_when_enabled_and_logs_blocked_record(self) -> None:
        pem = (
            "-----BEGIN EC " + "PRIVATE KEY-----\n"  # codevista-secret-allow
            "MHcCAQEEIPexampleKeyMaterial1234567890abcd\n"
            "-----END EC " + "PRIVATE KEY-----"
        )
        logger_inst = ml.MaskedLangfuseLogger(block_secrets=True)
        emitted: list[dict] = []

        async def fake_emit(rec: dict) -> None:
            emitted.append(dict(rec))

        data = {
            "model": "qwen2.5-coder-7b",
            "messages": [{"role": "user", "content": pem}],
        }
        data_before = copy.deepcopy(data)
        user_key = SimpleNamespace(
            user_id="usr_blocked",
            team_id="sec",
            key_alias="dev-key",
            metadata={"codevista_email": "dev@company.internal"},
        )

        with patch.object(logger_inst, "_emit_record", side_effect=fake_emit):
            with self.assertRaises(ValueError) as ctx:
                asyncio.run(
                    logger_inst.async_pre_call_hook(
                        user_key, None, data, "completion"
                    )
                )

        self.assertEqual(getattr(ctx.exception, "status_code", None), 400)
        self.assertIn("pem-private-key", str(ctx.exception))
        self.assertEqual(data, data_before)
        self.assertEqual(len(emitted), 1)
        self.assertEqual(emitted[0]["status"], "blocked")
        self.assertEqual(emitted[0]["user_id"], "usr_blocked")
        self.assertNotIn("MHcCAQEE", str(emitted[0]["input_json"]))

    def test_pre_call_hook_allows_when_disabled_or_clean(self) -> None:
        aws_key = "AKIA" + "ABCDEF0123456789"
        data = {"model": "m", "messages": [{"role": "user", "content": aws_key}]}

        disabled_logger = ml.MaskedLangfuseLogger(block_secrets=False)
        res = asyncio.run(
            disabled_logger.async_pre_call_hook(None, None, data, "completion")
        )
        self.assertIs(res, data)

        enabled_logger = ml.MaskedLangfuseLogger(block_secrets=True)
        clean_data = {"model": "m", "messages": [{"role": "user", "content": "hello"}]}
        with patch.object(
            enabled_logger, "_emit_record", new_callable=AsyncMock
        ) as mock_emit:
            res_clean = asyncio.run(
                enabled_logger.async_pre_call_hook(None, None, clean_data, "completion")
            )
            self.assertIs(res_clean, clean_data)
            mock_emit.assert_not_called()

    def test_send_to_langfuse_uses_basic_auth_and_swallows_errors(self) -> None:
        logger_inst = ml.MaskedLangfuseLogger(
            langfuse_host="http://langfuse-web:3000",
            langfuse_public_key="pk-lf-demo",
            langfuse_secret_key="sk-lf-demo",
            langfuse_enabled=True,
        )
        fake_client = SimpleNamespace(
            post=AsyncMock(
                return_value=SimpleNamespace(
                    status_code=207, json=lambda: {"successes": [], "errors": []}
                )
            )
        )
        rec = ml.build_audit_record(
            status="success",
            kwargs={"model": "m", "messages": [{"role": "user", "content": "hi"}]},
        )
        with patch.object(logger_inst, "_get_http_client", return_value=fake_client):
            asyncio.run(logger_inst._send_to_langfuse(rec))

        fake_client.post.assert_awaited_once()
        call_args = fake_client.post.call_args
        self.assertEqual(
            call_args.args[0], "http://langfuse-web:3000/api/public/ingestion"
        )
        self.assertEqual(call_args.kwargs["auth"], ("pk-lf-demo", "sk-lf-demo"))

        # Network exceptions must never crash the caller.
        failing_client = SimpleNamespace(
            post=AsyncMock(side_effect=TimeoutError("langfuse unreachable"))
        )
        with patch.object(logger_inst, "_get_http_client", return_value=failing_client):
            asyncio.run(logger_inst._send_to_langfuse(rec))


if __name__ == "__main__":
    unittest.main()
