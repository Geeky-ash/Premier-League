"""Sends account emails (password reset, goal alerts).

Two ways to send, checked in this order:
- Resend's HTTP API: RESEND_API_KEY, plus EMAIL_FROM such as "PlayerStats <alerts@yourdomain.com>".
  Without a verified domain Resend only delivers to the Resend account's own address.
- SMTP, the same settings the foul alerts use: SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS,
  and optionally EMAIL_FROM (defaults to SMTP_USER). Works with Gmail app passwords or Brevo.

With neither set, email_configured() is False and nothing is sent.
"""

from email.message import EmailMessage
import logging
import os
import smtplib

import requests

logger = logging.getLogger(__name__)

RESEND_URL = "https://api.resend.com/emails"


def _env(name: str) -> str:
    return os.getenv(name, "").strip()


def email_configured() -> bool:
    return bool(_env("RESEND_API_KEY")) or bool(_env("SMTP_HOST") and _env("SMTP_USER"))


def send_email(to: str, subject: str, text: str) -> bool:
    """Sends a plain-text email; True when the provider accepted it. Never raises."""
    if _env("RESEND_API_KEY"):
        sender = _env("EMAIL_FROM") or "PlayerStats <onboarding@resend.dev>"
        try:
            resp = requests.post(
                RESEND_URL,
                headers={"Authorization": f"Bearer {_env('RESEND_API_KEY')}"},
                json={"from": sender, "to": [to], "subject": subject, "text": text},
                timeout=10,
            )
        except requests.RequestException as exc:
            logger.error("Resend request failed: %s", exc)
            return False
        if resp.status_code >= 300:
            logger.error("Resend refused the email: HTTP %s %s", resp.status_code, resp.text[:200])
            return False
        return True

    host, user = _env("SMTP_HOST"), _env("SMTP_USER")
    if host and user:
        msg = EmailMessage()
        msg["From"] = _env("EMAIL_FROM") or user
        msg["To"] = to
        msg["Subject"] = subject
        msg.set_content(text)
        try:
            port = int(_env("SMTP_PORT") or 587)
            with smtplib.SMTP(host, port, timeout=15) as server:
                server.starttls()
                server.login(user, os.getenv("SMTP_PASS", ""))
                server.send_message(msg)
            return True
        except Exception as exc:
            logger.error("SMTP send failed: %s", exc)
            return False

    logger.warning("Email not sent: no RESEND_API_KEY or SMTP_HOST/SMTP_USER configured.")
    return False
