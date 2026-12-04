"""Regression tests for source-independent verification of the same BTIH."""
import asyncio
import base64
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import torrent_archive as ta

HEX = "0123456789abcdef0123456789abcdef01234567"
B32 = base64.b32encode(bytes.fromhex(HEX)).decode("ascii")


class VerifiedSourceCompatibilityTest(unittest.TestCase):
    def test_hash_encodings(self):
        for value in (HEX, HEX.upper(), B32, B32.lower()):
            self.assertEqual(ta.normalize_btih(value), HEX)
        for value in ("", "z" * 40, "1" * 32, None):
            self.assertIsNone(ta.normalize_btih(value))

    def test_known_source_regardless_of_encoding_or_discovery_site(self):
        src = SimpleNamespace(license="CC BY 4.0", origin="https://example.test/official", torrent_url="")
        for key in (HEX, B32.lower()):
            http = AsyncMock()
            result = asyncio.run(ta.verify_rights(http, B32, "https://example.test/mirror.torrent", {key: src}))
            self.assertEqual(result["origin"], src.origin)
            http.get.assert_not_awaited()

    def test_official_link_first(self):
        http = AsyncMock()
        rights = {"license": "CC BY 4.0", "origin": "https://archive.org/details/official"}
        with patch.object(ta, "_archive_rights", new_callable=AsyncMock) as verify:
            verify.return_value = rights
            result = asyncio.run(ta.verify_rights(http, B32, "https://archive.org/download/official/official_archive.torrent"))
            self.assertEqual(result, rights)
            verify.assert_awaited_once_with(http, "official", HEX)
            http.get.assert_not_awaited()

    def test_unverified_source_is_not_accepted(self):
        http = AsyncMock()
        http.get.return_value = SimpleNamespace(status_code=404)
        self.assertIsNone(asyncio.run(ta.verify_rights(http, B32, "https://example.test/unknown.torrent")))
        self.assertIsNone(asyncio.run(ta.verify_rights(http, "invalid", "https://example.test/unknown.torrent")))


if __name__ == "__main__":
    unittest.main()
