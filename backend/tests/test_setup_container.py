import os
import secrets
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import setup_admin
import setup_container


class SetupContainerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.config = self.root / "config"
        self.mongo_data = self.root / "mongo-data"
        self.backups = self.root / "backups"
        self.mongo_data.mkdir()
        env = patch.dict(os.environ, {}, clear=True)
        env.start()
        self.addCleanup(env.stop)

    def _init(self, install_root=None, **kwargs):
        return setup_container.run_init(
            self.config,
            install_root=install_root,
            mongo_data_dir=self.mongo_data,
            backups_dir=self.backups,
            username=kwargs.pop("username", "operator"),
            password=kwargs.pop("password", "first-secure-password"),
            **kwargs,
        )

    def test_fresh_install_and_repeated_setup_preserves_secrets(self):
        install_root = self.root / "install"
        install_root.mkdir()
        res = self._init(install_root=install_root)
        self.assertTrue(res.startswith("initialized:intellifaq-"), res)
        install_id = res.split(":", 1)[1]
        self.assertEqual((self.config / "install-id").read_text().strip(), install_id)
        self.assertEqual((install_root / ".env").read_text().strip(), f"COMPOSE_PROJECT_NAME={install_id}")
        admin_env = self.config / "admin" / "admin.env"
        mongo_env = self.config / "mongo" / "mongo.env"
        self.assertEqual(admin_env.stat().st_mode & 0o777, 0o600)
        self.assertEqual(mongo_env.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.backups.stat().st_mode & 0o777, 0o700)
        admin_before = admin_env.read_text()
        mongo_before = mongo_env.read_text()
        self.assertNotIn("first-secure-password", admin_before)
        self.assertIn("MONGODB_URI=mongodb://intellifaq:", admin_before)
        self.assertIn("MONGO_INITDB_ROOT_PASSWORD=", mongo_before)

        # Repeated setup refuses to overwrite credentials and restores missing .env using install-id.
        (install_root / ".env").unlink()
        self.assertEqual(self._init(install_root=install_root, password="different-password-123"), "already_configured:operator")
        self.assertEqual((install_root / ".env").read_text().strip(), f"COMPOSE_PROJECT_NAME={install_id}")
        self.assertEqual(admin_env.read_text(), admin_before)
        self.assertEqual(mongo_env.read_text(), mongo_before)

        # Mismatched .env is refused.
        (install_root / ".env").write_text("COMPOSE_PROJECT_NAME=wrong-other-id\n")
        with self.assertRaises(setup_container.ContainerSetupError):
            self._init(install_root=install_root)

        info = setup_container.run_status(self.config, install_root=install_root)
        self.assertTrue(info["admin_configured"])
        self.assertTrue(info["mongo_configured"])
        self.assertEqual(info["admin_username"], "operator")
        self.assertEqual(info["install_id"], install_id)

    def test_two_installations_receive_unique_secrets(self):
        self._init()
        other = self.root / "config2"
        setup_container.run_init(
            other,
            mongo_data_dir=self.root / "mongo2",
            backups_dir=self.root / "backups2",
            username="admin",
            password="first-secure-password",
        )
        self.assertNotEqual(
            (self.config / "mongo" / "mongo.env").read_text(),
            (other / "mongo" / "mongo.env").read_text(),
        )
        _, a = setup_admin.parse_file(self.config / "admin" / "admin.env")
        _, b = setup_admin.parse_file(other / "admin" / "admin.env")
        self.assertNotEqual(a["JWT_SECRET_KEY"], b["JWT_SECRET_KEY"])
        self.assertNotEqual(a["ADMIN_PASSWORD_HASH"], b["ADMIN_PASSWORD_HASH"])

    def test_partial_mongo_only_resumes_without_regenerating_mongo_secret(self):
        mongo_dir = self.config / "mongo"
        mongo_dir.mkdir(parents=True)
        mongo_env = mongo_dir / "mongo.env"
        pw = secrets.token_hex(16)
        original_mongo = (
            "MONGO_INITDB_ROOT_USERNAME=intellifaq\n"
            f"MONGO_INITDB_ROOT_PASSWORD={pw}\n"
        )
        mongo_env.write_text(original_mongo)
        self.assertTrue(self._init().startswith("initialized:"))
        mongo_after = mongo_env.read_text()
        self.assertIn("MONGO_INITDB_ROOT_USERNAME=intellifaq", mongo_after)
        self.assertIn(f"MONGO_INITDB_ROOT_PASSWORD={pw}", mongo_after)
        self.assertIn("INTELLIFAQ_INSTALL_ID=intellifaq-", mongo_after)
        self.assertIn(pw, (self.config / "admin" / "admin.env").read_text())

    def test_partial_admin_only_refuses_reinit(self):
        admin_dir = self.config / "admin"
        admin_dir.mkdir(parents=True)
        admin_env = admin_dir / "admin.env"
        setup_admin.change(admin_env, "init", username="operator", password="first-secure-password")
        with self.assertRaises(setup_container.ContainerSetupError):
            self._init()
        self.assertFalse((self.config / "mongo" / "mongo.env").exists())

    def test_existing_db_volume_without_config_refuses_init(self):
        (self.mongo_data / "WiredTiger").write_bytes(b"existing-db")
        with self.assertRaises(setup_container.ContainerSetupError):
            self._init()
        self.assertFalse((self.config / "mongo" / "mongo.env").exists())

    def test_concurrent_setup_has_single_winner_or_lock_rejection(self):
        barrier = threading.Barrier(2, timeout=10)

        def attempt():
            barrier.wait()
            try:
                return self._init()
            except setup_container.ContainerSetupError:
                return "locked"

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = sorted(f.result(timeout=15) for f in (pool.submit(attempt), pool.submit(attempt)))
        self.assertEqual(sum(1 for r in results if r.startswith("initialized:")), 1)
        self.assertTrue(setup_container.run_status(self.config)["admin_configured"])

    def test_symlink_and_malformed_files_rejected(self):
        mongo_dir = self.config / "mongo"
        mongo_dir.mkdir(parents=True)
        target = self.root / "decoy"
        target.write_text("keep")
        (mongo_dir / "mongo.env").symlink_to(target)
        with self.assertRaises(setup_container.ContainerSetupError):
            self._init()
        self.assertEqual(target.read_text(), "keep")

        (mongo_dir / "mongo.env").unlink()
        (mongo_dir / "mongo.env").write_text("malformed line\n")
        with self.assertRaises(setup_container.ContainerSetupError):
            self._init()

    def test_password_recovery_and_external_mode(self):
        self._init()
        admin_env = self.config / "admin" / "admin.env"
        _, before = setup_admin.parse_file(admin_env)
        before_uri = [l for l in admin_env.read_text().splitlines() if l.startswith("MONGODB_URI=")][0]
        with patch("builtins.input", return_value="yes"), patch(
            "setup_admin.hidden_password", return_value="second-secure-password"
        ):
            setup_container.run_admin_action(self.config, "reset-password")
        _, after = setup_admin.parse_file(admin_env)
        self.assertNotEqual(before["JWT_SECRET_KEY"], after["JWT_SECRET_KEY"])
        self.assertIn(before_uri, admin_env.read_text().splitlines())

        ext_cfg = self.root / "ext-config"
        self.assertTrue(
            setup_container.run_init(
                ext_cfg,
                external=True,
                username="extadmin",
                password="external-secure-password",
                external_uri="mongodb://user:pass@ext-mongo:27017/intellifaq?authSource=admin",
            ).startswith("initialized:")
        )
        self.assertFalse((ext_cfg / "mongo" / "mongo.env").exists())
        self.assertIn("ext-mongo:27017", (ext_cfg / "admin" / "admin.env").read_text())


if __name__ == "__main__":
    unittest.main()
