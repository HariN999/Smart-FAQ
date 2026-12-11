import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from setup_admin import save_password


class LocalSettingsTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        for name in ("auth.py", "settings.py", "database.py"):
            shutil.copy(Path(__file__).resolve().parents[1] / name, self.root)
        self.path = self.root / ".env"

    def run_python(self, code, **overrides):
        env = os.environ.copy()
        for name in ("ADMIN_USERNAME", "ADMIN_PASSWORD_HASH", "JWT_SECRET_KEY", "MONGODB_URI"):
            env.pop(name, None)
        return subprocess.run([sys.executable, "-c", code], cwd=self.root, env={**env, **overrides},
                              capture_output=True, text=True, timeout=15)

    def test_fresh_shell_and_password_change(self):
        self.path.write_text("ADMIN_USERNAME=operator\nMONGODB_URI=mongodb://localhost/example\n")
        save_password("first password", self.path)
        if os.name == "posix":
            self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        first = self.run_python("import auth; assert auth.valid_credentials('operator', 'first password')")
        self.assertEqual(first.returncode, 0, first.stderr)
        key = next(line for line in self.path.read_text().splitlines() if line.startswith("JWT_SECRET_KEY="))
        save_password("second password", self.path)
        self.assertIn(key, self.path.read_text().splitlines())
        second = self.run_python("""
import auth, database
assert database.db.name == 'example'
database.client.close()
assert auth.valid_credentials('operator', 'second password')
assert not auth.valid_credentials('operator', 'first password')
""")
        self.assertEqual(second.returncode, 0, second.stderr)
        override = self.run_python("import auth; assert auth.ADMIN_USERNAME == 'host'", ADMIN_USERNAME="host")
        self.assertEqual(override.returncode, 0, override.stderr)

    def test_missing_and_blank_settings(self):
        result = self.run_python("import auth")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("setup_admin.py", result.stderr)
        with self.assertRaises(ValueError):
            save_password("   ", self.path)
        self.assertFalse(self.path.exists())
