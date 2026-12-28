"""Writes api/.env: asks for a tagger password and generates the other secrets."""

import getpass
import os
import secrets
import sys

from overclock.auth import hash_password
from overclock.settings import ENV_FILE

MIN_LENGTH = 12


def main() -> None:
    values: dict[str, str] = {}
    if ENV_FILE.exists():
        lines = [x for x in ENV_FILE.read_text().splitlines() if "=" in x and x[0] != "#"]
        values = dict(line.split("=", 1) for line in lines)
        print("api/.env exists. This changes the tagger password and keeps everything else.")
    password = getpass.getpass(f"Choose a tagger password (at least {MIN_LENGTH} characters): ")
    if len(password) < MIN_LENGTH:
        sys.exit("Too short. Nothing was changed.")
    if getpass.getpass("Type it again: ") != password:
        sys.exit("The two did not match. Nothing was changed.")

    values["OVERCLOCK_PASSWORD_HASH"] = hash_password(password)
    values.setdefault("OVERCLOCK_SECRET_KEY", secrets.token_hex(32))
    values.setdefault("POSTGRES_PASSWORD", secrets.token_hex(24))
    # Cookies marked "secure" need https, which a local server does not have.
    values.setdefault("OVERCLOCK_COOKIE_SECURE", "false")
    # Readable by this user only, from the moment it exists.
    fd = os.open(ENV_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as file:
        file.write("# Private. Never commit this file.\n")
        file.writelines(f"{k}={v}\n" for k, v in values.items())
    print("Saved to api/.env. Restart the API if it is running.")


if __name__ == "__main__":
    main()
