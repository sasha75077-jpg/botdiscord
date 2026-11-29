"""Синхронизация контрактов из локальной bot.db в панель.

Адрес панели берётся из PANEL_API_URL: сейчас это локальный API на этом же
компьютере, поэтому данные не уходят в облако и не тратят лимиты D1.
Работает fire-and-forget: ошибки сети логируются и НЕ роняют бота.
Отключается пустым PANEL_SYNC_SECRET в .env.
"""
import asyncio
import os

from services.api_http import api_post

API_URL = os.getenv("PANEL_API_URL", "https://melancholia-api.sasha75077.workers.dev").rstrip("/")
SYNC_SECRET = os.getenv("PANEL_SYNC_SECRET", "")


def _post(path: str, payload: dict, method: str = "POST"):
    try:
        api_post(path, payload, method=method)
    except Exception as e:
        print(f"[api_sync] warn: {e}")


def queue_sync(path: str, payload: dict, method: str = "POST"):
    """Общая постановка синка в очередь (не блокирует бота)."""
    if not SYNC_SECRET or not payload:
        return
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    loop.create_task(asyncio.to_thread(_post, path, payload, method))


def queue_contract_sync(guild_id, ts, discord_id, contract_type,
                        price=0, nickname=None, status="PENDING", static=None,
                        claimed_by=None, claimed_at=None, attachments=None):
    """Поставить синхронизацию контракта в очередь (не блокирует бота)."""
    if not guild_id or not ts or not discord_id or not contract_type:
        return
    queue_sync(f"/guilds/{guild_id}/contracts/sync", {
        "ts": str(ts),
        "discord_id": str(discord_id),
        "contract_type": str(contract_type),
        "price": price or 0,
        "nickname": str(nickname) if nickname else None,
        "status": status or "PENDING",
        "static": str(static) if static else None,
        "claimed_by": str(claimed_by) if claimed_by else None,
        "claimed_at": str(claimed_at) if claimed_at else None,
        "attachments": attachments or None,
    })


def queue_application_sync(guild_id, app_id, discord_id, status="PENDING", reason=None,
                           claimed_by=None, decided_by=None, thread_id=None,
                           log_channel_id=None, log_message_id=None, answers=None,
                           kick=None):
    """Синхронизация заявки (external_id = uuid бота).

    kick — результат проверки кика после отклонения:
    {"result": "kicked"|"protected"|"failed"|..., "detail": "...", "at": ISO-время}.
    """
    if not guild_id or not app_id or not discord_id:
        return
    kick = kick or {}
    queue_sync(f"/guilds/{guild_id}/applications/sync", {
        "external_id": str(app_id),
        "discord_id": str(discord_id),
        "status": status or "PENDING",
        "reason": reason,
        "claimed_by": str(claimed_by) if claimed_by else None,
        "decided_by": str(decided_by) if decided_by else None,
        "thread_id": str(thread_id) if thread_id else None,
        "log_channel_id": str(log_channel_id) if log_channel_id else None,
        "log_message_id": str(log_message_id) if log_message_id else None,
        "answers": answers or None,
        "kick_result": kick.get("result"),
        "kick_detail": kick.get("detail"),
        "kick_attempted_at": kick.get("at"),
    })


def queue_bonus_sync(guild_id, report_id, discord_id, amount=0, status="NEW", reason=None,
                     external_id=None, week_start=None, week_end=None):
    """Синхронизация премии. external_id по умолчанию = report_id бота;
    для строк-зеркал с сайта - 'site:<id>'."""
    if not guild_id or not report_id or not discord_id:
        return
    queue_sync(f"/guilds/{guild_id}/bonus-reports/sync", {
        "external_id": str(external_id) if external_id else str(report_id),
        "discord_id": str(discord_id),
        "amount": amount or 0,
        "status": status or "NEW",
        "reason": reason,
        "week_start": week_start,
        "week_end": week_end,
    })


def queue_promo_sync(guild_id, report_id, discord_id, from_rank=None, to_rank=None,
                     status="NEW", reason=None, system_type=None, taken_by=None,
                     reviewed_by=None, reviewed_at=None, have_family=None, need_family=None,
                     have_personal=None, need_personal=None, contracts_json=None):
    """Синхронизация повышения (external_id = report_id бота)."""
    if not guild_id or not report_id or not discord_id:
        return
    queue_sync(f"/guilds/{guild_id}/promotion-reports/sync", {
        "external_id": str(report_id),
        "discord_id": str(discord_id),
        "from_rank": str(from_rank) if from_rank is not None else None,
        "to_rank": str(to_rank) if to_rank is not None else None,
        "from_rank_id": from_rank,
        "to_rank_id": to_rank,
        "system_type": system_type,
        "status": status or "NEW",
        "reason": reason,
        "taken_by": str(taken_by) if taken_by is not None else None,
        "reviewed_by": str(reviewed_by) if reviewed_by is not None else None,
        "reviewed_at": reviewed_at,
        "have_family": have_family,
        "need_family": need_family,
        "have_personal": have_personal,
        "need_personal": need_personal,
        "contracts_json": contracts_json,
    })


def queue_promo_credits_sync(guild_id, credits):
    """Пачка засчитанных в повышение контрактов из bot.db → D1."""
    if not guild_id or not credits:
        return
    queue_sync(f"/guilds/{guild_id}/promo-credits/sync", {"credits": credits})


def queue_user_progress_sync(guild_id, discord_id, current_rank_id=None,
                             family_total=None, tuning_total=None, surname_changed=None):
    """Синхронизация прогресса ранга (счётчики bot.db — источник истины)."""
    if not guild_id or not discord_id:
        return
    queue_sync(f"/guilds/{guild_id}/users/sync", {"users": [{
        "discord_id": str(discord_id),
        "current_rank_id": current_rank_id,
        "family_total": family_total,
        "tuning_total": tuning_total,
        "surname_changed": surname_changed,
    }]})


def queue_app_message(guild_id, external_id, author_id, content):
    """Сообщение из Discord-треда в чат сайта."""
    if not guild_id or not external_id or not author_id or not (content or "").strip():
        return
    queue_sync(f"/guilds/{guild_id}/applications-messages/sync", {
        "external_id": str(external_id),
        "author_discord_id": str(author_id),
        "content": str(content)[:2000],
    })
