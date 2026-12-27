#!/usr/bin/env python3
"""Настройка Gmail для FreightFlow. Запуск из каталога с рабочим .env."""
import getpass
import os
from pathlib import Path
import re
import smtplib
import ssl
import sys
import tempfile


def settings(source, address, password):
    fields = {
        "FF_SMTP_HOST": "smtp.gmail.com",
        "FF_SMTP_PORT": "587",
        "FF_SMTP_USER": address,
        "FF_SMTP_PASSWORD": password,
        "FF_SMTP_FROM": f"FreightFlow <{address}>",
    }
    lines = source.splitlines(keepends=True)
    for i, line in enumerate(lines):
        match = re.match(r"^\s*(?:export\s+)?(FF_SMTP_\w+)\s*=", line)
        if not match:
            continue
        key = match[1]
        if key not in fields:
            raise ValueError("Повторяющийся или неизвестный параметр SMTP")
        lines[i] = f"{key}={fields.pop(key)}\n"
    if fields:
        raise ValueError("В .env отсутствуют параметры SMTP из env.example")
    return "".join(lines)


def save(path, old, updated):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as tmp:
        name = Path(tmp.name)
        try:
            tmp.write(updated)
            tmp.flush()
            os.fsync(tmp.fileno())
            if path.read_text() != old:
                raise ValueError("Файл .env изменился, повторите настройку")
            os.replace(name, path)
        finally:
            name.unlink(missing_ok=True)


def main():
    if not sys.stdin.isatty() or not sys.stderr.isatty():
        raise ValueError("Для ввода нужен интерактивный терминал")
    path = Path(".env")
    if path.is_symlink() or not path.is_file() or path.stat().st_uid != os.getuid():
        raise ValueError("Запустите программу от владельца файла .env")
    old = path.read_text()
    print("FreightFlow · подключение Gmail. Введите только пароль приложения.")
    print("После проверки будут сохранены настройки SMTP в .env. Письма не отправляются.")
    password = "".join(getpass.getpass("Пароль приложения Google (ввод скрыт): ").split())
    if not re.fullmatch(r"[a-zA-Z0-9]{16}", password):
        raise ValueError("В пароле приложения должно быть 16 символов")
    address = input("Адрес отправителя Gmail полностью: ").strip()
    if not re.fullmatch(r"[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", address):
        raise ValueError("Проверьте адрес отправителя")
    updated = settings(old, address, password)
    with smtplib.SMTP("smtp.gmail.com", 587, timeout=15) as client:
        client.starttls(context=ssl.create_default_context())
        client.login(address, password)
    save(path, old, updated)
    print("Gmail подключён. Чтобы применить настройки, пересоздайте app и worker.")


if __name__ == "__main__":
    try:
        main()
    except smtplib.SMTPAuthenticationError:
        sys.exit("Google отклонил вход. Проверьте ящик и пароль приложения.")
    except (OSError, smtplib.SMTPException):
        sys.exit("Не удалось проверить SMTP или сохранить настройки.")
    except ValueError as exc:
        sys.exit(str(exc))
    except (EOFError, KeyboardInterrupt):
        sys.exit("Ввод отменён.")
