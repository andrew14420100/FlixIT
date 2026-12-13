import unittest

from services.authorized_series_manifest import preview_manifest


def sample():
    return {
        "tmdb_id": 123, "title": "Serie dimostrativa",
        "rights_reference": "Licenza esempio (solo test)",
        "episodes": [
            {"season": 2, "episode": 1, "title": "Due",
             "url": "https://media.example.org/2.mp4"},
            {"season": 1, "episode": 1, "title": "Uno",
             "url": "https://media.example.org/1.mkv"},
        ],
    }


class ManifestTests(unittest.TestCase):
    def test_preview_sorted_no_uploads(self):
        plan = preview_manifest(sample(), "media.example.org")
        self.assertEqual(plan["total"], 2)
        self.assertEqual(plan["episodes"][0]["season"], 1)
        self.assertEqual(plan["uploads_started"], 0)
        self.assertFalse(plan["rights_verified"])
        self.assertNotIn("url", plan["episodes"][0])

    def test_duplicate(self):
        data = sample()
        data["episodes"].append(data["episodes"][0])
        with self.assertRaisesRegex(ValueError, "duplicato"):
            preview_manifest(data, "media.example.org")

    def test_blocked_urls(self):
        for url in [
            "http://media.example.org/a.mp4",
            "https://other.example.org/a.mp4",
            "https://media.example.org.evil.example/a.mp4",
            "https://media.example.org/a.m3u8",
            "https://media.example.org/a.mp4?token=secret",
            "https://user:pass@media.example.org/a.mp4",
            "https://media.example.org:8080/a.mp4",
            "https://media.example.org/series",
        ]:
            with self.subTest(url=url):
                data = sample()
                data["episodes"][0]["url"] = url
                with self.assertRaises(ValueError):
                    preview_manifest(data, "media.example.org")

    def test_require_rights_reference_and_allowlist(self):
        with self.assertRaises(ValueError):
            preview_manifest(sample(), "")
        data = sample()
        del data["rights_reference"]
        with self.assertRaises(ValueError):
            preview_manifest(data, "media.example.org")


if __name__ == "__main__":
    unittest.main()
