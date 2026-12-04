"""Unit tests for the diagnostics-only Jackett adapter (no network)."""
import asyncio
import os
import unittest
from unittest.mock import patch

import jackett_diagnostics as diag


class JackettDiagnosticsTest(unittest.TestCase):
    def status(self, env):
        with patch.dict(os.environ, env, clear=True):
            return asyncio.run(diag.connection_status())

    def test_missing_configuration(self):
        self.assertEqual(self.status({}), {"configured": False, "status": "not_configured"})

    def test_insecure_or_malformed_origin(self):
        for origin in ("http://example.test", "https://a:b@example.test",
                       "https://example.test/other", "https://example.test:444",
                       "https://example.test?x=1", "https://example.test#x"):
            with self.subTest(origin=origin):
                self.assertEqual(self.status({"FLIXIT_JACKETT_URL": origin,
                                              "FLIXIT_JACKETT_API_KEY": "fake"})["status"],
                                 "invalid_configuration")

    def test_probe_outcomes(self):
        for http_status, body, expected in (
            (200, b'<?xml version="1.0"?><caps><server/></caps>', "capabilities_reachable"),
            (200, b'<html>login</html>', "unexpected_response"),
            (200, b'<error code="100"/>', "unexpected_response"),
            (200, b'x' * (diag._MAX_BYTES + 1), "unexpected_response"),
            (302, b'', "unexpected_http_status"),
            (403, b'', "access_denied"),
            (503, b'', "unexpected_http_status"),
        ):
            with self.subTest(expected=expected), patch.object(diag.http.client, "HTTPSConnection") as factory:
                conn = factory.return_value
                response = conn.getresponse.return_value
                response.status = http_status
                response.read.return_value = body
                self.assertEqual(diag._probe("example.test", "not-a-real-key"), expected)
                conn.close.assert_called_once()
                self.assertEqual(conn.request.call_args.args[0], "GET")
                self.assertIn("t=caps", conn.request.call_args.args[1])
                self.assertNotIn("t=search", conn.request.call_args.args[1])

    def test_timeout_and_no_secret_in_output(self):
        with patch.object(diag.http.client, "HTTPSConnection") as factory:
            factory.return_value.request.side_effect = TimeoutError()
            self.assertEqual(self.status({"FLIXIT_JACKETT_URL": "https://example.test",
                                          "FLIXIT_JACKETT_API_KEY": "secret"}),
                             {"configured": True, "status": "unreachable"})


if __name__ == "__main__":
    unittest.main()
