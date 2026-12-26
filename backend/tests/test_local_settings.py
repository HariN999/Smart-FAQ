import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import threading
import unittest
from unittest.mock import patch

from setup_admin import SetupError, change, status

PASSWORD = "first private password"
NEW_PASSWORD = "second private password"


class LocalSettingsTests(unittest.TestCase):
    def setUp(self):
        self.directory = TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.path = self.root / ".env"
        env = patch.dict(os.environ, {}, clear=True)
        env.start()
        self.addCleanup(env.stop)

    def init(self):
        change(self.path, "init", username="operator", password=PASSWORD)

    def test_initialization_and_preservation(self):
        self.path.write_text("# private\nMONGODB_URI=mongodb://example/db\nOTHER=value\n")
        self.init()
        before = self.path.read_text()
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        self.assertIn("MONGODB_URI=mongodb://example/db", before)
        self.assertIn("OTHER=value", before)
        self.assertNotIn(PASSWORD, before)
        self.assertEqual(status(self.path)["username"], "operator")
        with self.assertRaises(SetupError):
            self.init()
        self.assertEqual(self.path.read_text(), before)

    def test_concurrent_init_has_one_winner(self):
        barrier = threading.Barrier(2, timeout=10)

        def attempt():
            barrier.wait()
            try:
                self.init()
                return True
            except SetupError:
                return False

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(attempt) for _ in range(2)]
            self.assertEqual(sorted(f.result(timeout=15) for f in futures), [False, True])
        self.assertTrue(status(self.path)["configured"])

    def test_hidden_password_displays_min_length_before_prompt_and_preserves_validation(self):
        import io
        from contextlib import redirect_stdout
        from setup_admin import hidden_password

        events = []
        buf = io.StringIO()

        def fake_getpass(prompt):
            events.append((prompt, buf.getvalue()))
            return "valid-12-char-pw"

        with redirect_stdout(buf), patch("setup_admin.getpass", side_effect=fake_getpass):
            pw = hidden_password()
        self.assertEqual(pw, "valid-12-char-pw")
        self.assertEqual([p for p, _ in events], ["New admin password: ", "Confirm password: "])
        self.assertIn("12 characters", events[0][1])
        self.assertIn("hidden", events[0][1].lower())
        self.assertNotIn("valid-12-char-pw", buf.getvalue())

        with self.assertRaises(SetupError):
            change(self.path, "init", username="operator", password="short")
        self.assertFalse(self.path.exists())

    def test_recovery_rotation_and_username(self):
        self.init()
        from setup_admin import parse_file
        _, first = parse_file(self.path)
        change(self.path, "reset-password", password=NEW_PASSWORD)
        _, second = parse_file(self.path)
        self.assertNotEqual(first["JWT_SECRET_KEY"], second["JWT_SECRET_KEY"])
        change(self.path, "set-username", username="new-operator")
        _, third = parse_file(self.path)
        self.assertEqual(third["ADMIN_USERNAME"], "new-operator")
        self.assertNotEqual(second["JWT_SECRET_KEY"], third["JWT_SECRET_KEY"])
        change(self.path, "rotate-key")
        _, fourth = parse_file(self.path)
        self.assertNotEqual(third["JWT_SECRET_KEY"], fourth["JWT_SECRET_KEY"])
        self.assertEqual(third["ADMIN_PASSWORD_HASH"], fourth["ADMIN_PASSWORD_HASH"])

    def test_failed_write_and_malformed_file_do_not_replace(self):
        self.init()
        before = self.path.read_bytes()
        with patch("setup_admin.os.replace", side_effect=OSError("private detail")):
            with self.assertRaises(OSError):
                change(self.path, "rotate-key")
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(list(self.root.glob(".admin-*")), [])
        self.path.write_text("malformed secret value\n")
        with self.assertRaises(SetupError):
            change(self.path, "rotate-key")
        self.assertEqual(self.path.read_text(), "malformed secret value\n")

    def test_environment_conflict_blocks_writes(self):
        self.init()
        before = self.path.read_bytes()
        with patch.dict(os.environ, {"ADMIN_PASSWORD_HASH": "private-override"}):
            self.assertEqual(status(self.path)["environment_overrides"], ["ADMIN_PASSWORD_HASH"])
            with self.assertRaises(SetupError):
                change(self.path, "reset-password", password=NEW_PASSWORD)
        self.assertEqual(self.path.read_bytes(), before)

    def test_reload_rejects_old_token_and_accepts_new_credentials(self):
        self.init()
        backend = Path(__file__).resolve().parents[1]
        for name in ("auth.py", "settings.py", "setup_admin.py"):
            shutil.copy(backend / name, self.root)
        script = """
import importlib
import auth, settings
from setup_admin import change, ENV_FILE
old = auth.create_token('operator')
change(ENV_FILE, 'reset-password', password='second private password')
importlib.reload(settings)
importlib.reload(auth)
try:
    auth.decode_token(old)
except auth.JWTError:
    pass
else:
    raise AssertionError('Old token accepted')
assert auth.valid_credentials('operator', 'second private password')
assert not auth.valid_credentials('operator', 'first private password')
"""
        result = subprocess.run([sys.executable, "-c", script], cwd=self.root,
                                capture_output=True, timeout=20)
        self.assertEqual(result.returncode, 0, "Credential reload failed")

    def test_partial_configuration_and_symlinks_rejected(self):
        self.path.write_text("ADMIN_USERNAME=operator\n")
        with self.assertRaises(SetupError):
            self.init()
        with self.assertRaises(SetupError):
            change(self.path, "rotate-key")
        target = self.root / "other"
        target.write_text("OTHER=untouched\n")
        self.path.unlink()
        self.path.symlink_to(target)
        with self.assertRaises(SetupError):
            self.init()
        self.assertEqual(target.read_text(), "OTHER=untouched\n")
