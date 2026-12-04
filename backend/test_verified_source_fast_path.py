"""Regression tests for the verified-source fast path (no external network)."""
import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import torrent_sources as ts


def source(magnet="magnet-a", enabled=True):
    return SimpleNamespace(magnet=magnet, enabled=enabled,
                           public=lambda: {"magnet": magnet})


class VerifiedSourceFastPathTest(unittest.TestCase):
    def lookup(self, providers):
        with patch.object(ts, "PROVIDERS", providers):
            return asyncio.run(ts.find_sources("movie", 42))

    def test_registered_source_skips_external_discovery(self):
        local = SimpleNamespace(name="verified", lookup=Mock(return_value=[source()]))
        remote = SimpleNamespace(name="remote", lookup_async=AsyncMock(return_value=[source("magnet-b")]))
        self.assertEqual(self.lookup([local, remote]), [{"magnet": "magnet-a", "provider": "verified"}])
        remote.lookup_async.assert_not_awaited()

    def test_no_local_source_falls_back_to_existing_remote_provider(self):
        local = SimpleNamespace(name="verified", lookup=Mock(return_value=[]))
        remote = SimpleNamespace(name="remote", lookup_async=AsyncMock(return_value=[source("magnet-b")]))
        self.assertEqual(self.lookup([local, remote]), [{"magnet": "magnet-b", "provider": "remote"}])
        remote.lookup_async.assert_awaited_once_with("movie", 42, None, None)

    def test_disabled_duplicate_and_failed_providers(self):
        first = SimpleNamespace(name="first", lookup=Mock(return_value=[source(), source("disabled", False)]))
        broken = SimpleNamespace(name="broken", lookup=Mock(side_effect=RuntimeError("test")))
        last = SimpleNamespace(name="last", lookup=Mock(return_value=[source(), source("magnet-b")]))
        remote = SimpleNamespace(name="remote", lookup_async=AsyncMock(return_value=[]))
        self.assertEqual(self.lookup([remote, first, broken, last]), [
            {"magnet": "magnet-a", "provider": "first"},
            {"magnet": "magnet-b", "provider": "last"},
        ])
        remote.lookup_async.assert_not_awaited()

    def test_disabled_local_does_not_prevent_fallback(self):
        local = SimpleNamespace(name="verified", lookup=Mock(return_value=[source(enabled=False)]))
        remote = SimpleNamespace(name="remote", lookup_async=AsyncMock(return_value=[source("magnet-b")]))
        self.assertEqual(self.lookup([local, remote]), [{"magnet": "magnet-b", "provider": "remote"}])


if __name__ == "__main__":
    unittest.main()
