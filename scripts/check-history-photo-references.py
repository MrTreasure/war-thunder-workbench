"""Regression checks for photo identity matching; no network or image generation."""
import importlib.util
from pathlib import Path
import unittest

path = Path(__file__).with_name("collect-history-photo-references.py")
spec = importlib.util.spec_from_file_location("history_references", path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ReferenceIdentityTests(unittest.TestCase):
    def test_short_name_does_not_match_crew_or_weapon_images(self):
        text = "[[Файл:Экипаж Т-28.jpg|crew]]\n[[File:Other Т-28.jpg|unrelated]]\n[[File:Т-28.jpg|actual tank]]"
        refs, _ = module.find_image_references(text, {"т-28.jpg"})
        self.assertEqual(refs["т-28.jpg"], ["[[File:Т-28.jpg|actual tank]]"])

    def test_underscore_identity_and_bare_unicode_gallery(self):
        text = '<gallery>\nТанк_Т-35.jpg|caption\nImage:TANK_2.PNG|caption\n</gallery>'
        refs, _ = module.find_image_references(text, {"танк т-35.jpg", "tank 2.png"})
        self.assertEqual(set(refs), {"танк т-35.jpg", "tank 2.png"})

    def test_comment_and_nowiki_examples_are_not_photo_references(self):
        text = "<!-- [[File:T-28.jpg|comment]] -->\n<nowiki>[[File:T-28.jpg|example]]</nowiki>"
        refs, _ = module.find_image_references(text, {"t-28.jpg"})
        self.assertFalse(refs)

    def test_similar_sherman_variants_stay_separate(self):
        text = "[[File:M4A3.jpg|other variant]]\n[[File:M4.jpg|selected variant]]"
        refs, _ = module.find_image_references(text, {"m4.jpg"})
        self.assertEqual(refs["m4.jpg"], ["[[File:M4.jpg|selected variant]]"])


if __name__ == "__main__":
    unittest.main()
