#!/usr/bin/env python3
"""
Encrypt every _private-notes/*.md file into private/data/*.bin for the blog's Private page.

    pip install cryptography
    python3 _private-notes/lock.py              # asks for the password twice
    python3 _private-notes/lock.py --rotate     # new salt: signs out every remembered device

Run it after every edit to your notes, then render and push (private/data/ is published).
Never commit _private-notes/private.md; .gitignore keeps it out.
"""
import argparse
import getpass
import json
import os
import secrets
import struct
import sys
from pathlib import Path

try:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
except ImportError:
    sys.exit("Install the 'cryptography' package first:  pip install cryptography")

ROOT = Path(__file__).resolve().parent.parent
NOTES = ROOT / "_private-notes"
DATA = ROOT / "private" / "data"
CONFIG = NOTES / "lock-config.json"
MAGIC = b"PNB1"
ITERATIONS = 600_000  # PBKDF2-SHA256; raise it if unlocking still feels instant


def load_config(rotate: bool) -> dict:
    if CONFIG.exists() and not rotate:
        return json.loads(CONFIG.read_text())
    cfg = {"salt": secrets.token_hex(16), "iterations": ITERATIONS}
    CONFIG.write_text(json.dumps(cfg, indent=2) + "\n")
    print(f"{'Rotated' if rotate else 'Created'} salt in {CONFIG.name}")
    return cfg


def get_password() -> str:
    env = os.environ.get("LOCK_PASSWORD")
    if env:
        return env
    pw = getpass.getpass("Password: ")
    if pw != getpass.getpass("Same password again: "):
        sys.exit("The two passwords don't match. Nothing was changed.")
    if len(pw) < 14:
        print("\nThis password is short. Anyone can download the encrypted files and guess offline,")
        print("so a long passphrase (4+ random words) is what actually protects your notes.")
        if input("Use it anyway? [y/N] ").strip().lower() != "y":
            sys.exit("Nothing was changed.")
    return pw


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--rotate", action="store_true", help="generate a new salt (forces every device to re-enter the password)")
    args = ap.parse_args()

    sources = sorted(NOTES.glob("*.md"))
    if not sources:
        sys.exit(f"No .md files in {NOTES}. Add your notes there first.")

    cfg = load_config(args.rotate)
    salt, iters = bytes.fromhex(cfg["salt"]), int(cfg["iterations"])
    password = get_password()

    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=iters).derive(password.encode("utf-8"))
    aes = AESGCM(key)

    DATA.mkdir(exist_ok=True)
    written = set()
    for src in sources:
        iv = secrets.token_bytes(12)
        ct = aes.encrypt(iv, src.read_bytes(), None)
        out = DATA / f"{src.stem}.bin"
        out.write_bytes(MAGIC + struct.pack(">I", iters) + salt + iv + ct)
        written.add(out.name)
        print(f"  locked  _private-notes/{src.name}  ->  private/data/{out.name}")

    for old in DATA.glob("*.bin"):
        if old.name not in written:
            old.unlink()
            print(f"  removed private/data/{old.name} (its note no longer exists)")

    print("\nDone. Render and push; private/data/ is published, _private-notes/private.md never is.")


if __name__ == "__main__":
    main()
